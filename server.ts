import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type, type FunctionDeclaration } from '@google/genai';
import { buildZipBytes } from './src/utils/zipBuilder';
import {
  buildClipPublisherZipEntries,
  DEFAULT_CLIP_PUBLISHER_CONFIG,
} from './src/utils/clipPublisherKitGenerator';
import {
  buildNexusOsZipEntries,
  calculateSponsorRoi,
  DEFAULT_NEXUS_REPO_CONFIG,
  evaluateHumanApprovalGuardrail,
  fetchPlayerTelemetry,
  formatDiscordAlertPreview,
  isAllowedDiscordWebhookUrl,
  type NexusAgentDomain,
  type PlayerTelemetryResult,
} from './src/utils/nexusOrchestratorKit';
import {
  ALLOWED_PROVIDERS,
  ALLOWED_ROLES,
  calculateSponsorRoi as calculateVantsSponsorRoi,
  fetchPlayerTelemetry as fetchVantsPlayerTelemetry,
  normalizeScoutingReport,
  publishDiscordAlert as simulateVantsDiscordAlert,
} from './src/utils/vantsCoreEngine';
import {
  benchmarkCompetitors,
  buildOmniSdkZipEntries,
  inspectPlatformBlueprint,
  simulateMatchupPlan,
} from './src/utils/vantsOmniEngine';
import { collectFullRepoZipEntries } from './src/utils/repoExporter';
import type {
  AgentDomain,
  MatchEventProvider,
  OrchestratorDecision,
  ScoutingReport,
  TargetPlatform,
  VantsExecutionResult,
  VantsToolTrace,
  VantsUserRole,
} from './src/types/vantsCore';
import {
  buildAssessmentEndpointUrl,
  buildCreateAssessmentPayload,
  evaluateAssessmentResponse,
  evaluateLegacySiteVerifyResponse,
  isAllowedRecaptchaAction,
  isValidRecaptchaTokenFormat,
  normalizeMinScore,
  type AssessmentEvaluation,
  type GoogleAssessmentApiResponse,
  type GoogleLegacySiteVerifyResponse,
  type RecaptchaEnterpriseAction,
} from './src/utils/recaptchaEnterprise';
import { loadGatewayConfig } from './src/server/gateway/config';
import { createGatewayRouter } from './src/server/gateway/router';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MODEL_NAME = 'gemini-4-hydrogen';

const SAMPLE_IMAGE_ALLOWLIST: Record<string, { file: string; mimeType: string }> = {
  architecture: {
    file: path.resolve(__dirname, 'src/assets/images/sample_architecture_studio_1795583890036.jpg'),
    mimeType: 'image/jpeg',
  },
  coffee: {
    file: path.resolve(__dirname, 'src/assets/images/sample_coffee_lab_1795583891348.jpg'),
    mimeType: 'image/jpeg',
  },
};

const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_BASE64_LENGTH = 8 * 1024 * 1024; // ~6MB binary

function createAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('MISSING_API_KEY');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withRetry<T>(fn: () => Promise<T>, retries = 2, baseDelayMs = 800): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      const msg = error instanceof Error ? error.message : String(error);
      const isTransient =
        msg.includes('503') ||
        msg.includes('429') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('overloaded');
      if (!isTransient || attempt === retries) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, baseDelayMs * Math.pow(2, attempt)));
    }
  }
  throw lastError;
}

function formatApiError(error: unknown): { status: number; message: string; code: string } {
  const rawMessage = error instanceof Error ? error.message : String(error);
  if (rawMessage === 'MISSING_API_KEY') {
    return {
      status: 503,
      code: 'MISSING_API_KEY',
      message: 'No se encontró la clave de API de Gemini en el entorno del servidor. Verifica la configuración en Settings > Secrets.',
    };
  }
  if (rawMessage.includes('PERMISSION_DENIED') || rawMessage.includes('API_KEY_INVALID') || rawMessage.includes('403')) {
    return {
      status: 403,
      code: 'PERMISSION_DENIED',
      message: 'Permiso denegado o clave de API inválida. Verifica la clave en Settings > Secrets.',
    };
  }
  if (rawMessage.includes('RESOURCE_EXHAUSTED') || rawMessage.includes('429')) {
    return {
      status: 429,
      code: 'RESOURCE_EXHAUSTED',
      message: 'Se alcanzó el límite de cuota temporal de la API. Espera unos segundos o revisa tu plan en Settings > Secrets.',
    };
  }
  if (rawMessage.includes('503') || rawMessage.includes('UNAVAILABLE')) {
    return {
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      message: 'El modelo presenta alta demanda temporal. Intenta ejecutar la consulta nuevamente en unos segundos.',
    };
  }
  return {
    status: 500,
    code: 'INTERNAL_ERROR',
    message: `Error al invocar el modelo: ${rawMessage}`,
  };
}

function getStructuredSchema(presetId: string) {
  switch (presetId) {
    case 'tasks':
      return {
        type: Type.OBJECT,
        properties: {
          proyecto: { type: Type.STRING, description: 'Nombre breve del proyecto o sprint' },
          resumen: { type: Type.STRING, description: 'Resumen ejecutivo en una frase' },
          tareas: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                titulo: { type: Type.STRING },
                prioridad: { type: Type.STRING, description: 'Alta, Media o Baja' },
                estimacionHoras: { type: Type.NUMBER },
                etiqueta: { type: Type.STRING },
              },
              required: ['titulo', 'prioridad', 'estimacionHoras', 'etiqueta'],
            },
          },
        },
        required: ['proyecto', 'resumen', 'tareas'],
      };
    case 'product':
      return {
        type: Type.OBJECT,
        properties: {
          nombre: { type: Type.STRING },
          categoria: { type: Type.STRING },
          publicoObjetivo: { type: Type.STRING },
          beneficiosClave: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          especificaciones: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                clave: { type: Type.STRING },
                valor: { type: Type.STRING },
              },
              required: ['clave', 'valor'],
            },
          },
        },
        required: ['nombre', 'categoria', 'publicoObjetivo', 'beneficiosClave', 'especificaciones'],
      };
    case 'recipe':
    default:
      return {
        type: Type.OBJECT,
        properties: {
          nombreReceta: { type: Type.STRING },
          tiempoMinutos: { type: Type.INTEGER },
          dificultad: { type: Type.STRING, description: 'Fácil, Media o Avanzada' },
          ingredientes: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          pasos: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: ['nombreReceta', 'tiempoMinutos', 'dificultad', 'ingredientes', 'pasos'],
      };
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  const gatewayConfig = loadGatewayConfig(process.env);
  if (gatewayConfig.enabled) {
    app.use(createGatewayRouter({ config: gatewayConfig }));
  }

  app.post('/api/ai-logic/generate', async (req, res) => {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const systemInstruction =
      typeof req.body?.systemInstruction === 'string' ? req.body.systemInstruction.trim() : '';

    if (!prompt) {
      res.status(400).json({ code: 'INVALID_ARGUMENT', message: 'Escribe un prompt antes de ejecutar la consulta.' });
      return;
    }
    if (prompt.length > 8000) {
      res.status(400).json({ code: 'INVALID_ARGUMENT', message: 'El prompt excede el límite de 8,000 caracteres.' });
      return;
    }

    const start = Date.now();
    try {
      const ai = createAiClient();
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: prompt,
          config: {
            ...(systemInstruction ? { systemInstruction } : {}),
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        })
      );

      res.json({
        text: response.text ?? '',
        elapsedMs: Date.now() - start,
        usage: response.usageMetadata ?? null,
      });
    } catch (error) {
      const formatted = formatApiError(error);
      res.status(formatted.status).json(formatted);
    }
  });

  app.post('/api/ai-logic/stream', async (req, res) => {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const systemInstruction =
      typeof req.body?.systemInstruction === 'string' ? req.body.systemInstruction.trim() : '';

    if (!prompt) {
      res.status(400).json({ code: 'INVALID_ARGUMENT', message: 'Escribe un prompt antes de iniciar el streaming.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const start = Date.now();
    let chunkIndex = 0;

    try {
      const ai = createAiClient();
      const stream = await withRetry(() =>
        ai.models.generateContentStream({
          model: MODEL_NAME,
          contents: prompt,
          config: {
            ...(systemInstruction ? { systemInstruction } : {}),
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        })
      );

      for await (const chunk of stream) {
        const text = chunk.text ?? '';
        if (text) {
          chunkIndex += 1;
          res.write(`data: ${JSON.stringify({ type: 'chunk', index: chunkIndex, text })}\n\n`);
        }
      }

      res.write(
        `data: ${JSON.stringify({
          type: 'done',
          chunkCount: chunkIndex,
          elapsedMs: Date.now() - start,
        })}\n\n`
      );
      res.end();
    } catch (error) {
      const formatted = formatApiError(error);
      res.write(`data: ${JSON.stringify({ type: 'error', ...formatted })}\n\n`);
      res.end();
    }
  });

  app.post('/api/ai-logic/chat', async (req, res) => {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    const systemInstruction =
      typeof req.body?.systemInstruction === 'string' ? req.body.systemInstruction.trim() : '';
    const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];

    if (!message) {
      res.status(400).json({ code: 'INVALID_ARGUMENT', message: 'Escribe un mensaje para continuar el chat.' });
      return;
    }

    const contents = rawHistory
      .filter(
        (item: unknown): item is { role: 'user' | 'model'; text: string } =>
          Boolean(item) &&
          typeof item === 'object' &&
          ((item as { role?: string }).role === 'user' || (item as { role?: string }).role === 'model') &&
          typeof (item as { text?: string }).text === 'string' &&
          (item as { text: string }).text.trim().length > 0
      )
      .slice(-16)
      .map((item: { role: 'user' | 'model'; text: string }) => ({
        role: item.role,
        parts: [{ text: item.text }],
      }));

    contents.push({
      role: 'user',
      parts: [{ text: message }],
    });

    const start = Date.now();
    try {
      const ai = createAiClient();
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents,
          config: {
            systemInstruction:
              systemInstruction ||
              'Eres un ingeniero experto en Firebase AI Logic para Web. Responde en español latinoamericano de forma clara, precisa y práctica.',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        })
      );

      res.json({
        reply: response.text ?? '',
        elapsedMs: Date.now() - start,
      });
    } catch (error) {
      const formatted = formatApiError(error);
      res.status(formatted.status).json(formatted);
    }
  });

  app.post('/api/ai-logic/structured', async (req, res) => {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const schemaPreset = typeof req.body?.schemaPreset === 'string' ? req.body.schemaPreset : 'recipe';

    if (!prompt) {
      res.status(400).json({ code: 'INVALID_ARGUMENT', message: 'Escribe una instrucción para generar la salida JSON.' });
      return;
    }

    const start = Date.now();
    try {
      const ai = createAiClient();
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: prompt,
          config: {
            systemInstruction: 'Responde estrictamente en español latinoamericano respetando el esquema JSON solicitado.',
            responseMimeType: 'application/json',
            responseSchema: getStructuredSchema(schemaPreset),
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        })
      );

      const rawText = (response.text ?? '{}').trim();
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = null;
      }

      res.json({
        rawText,
        parsed,
        elapsedMs: Date.now() - start,
      });
    } catch (error) {
      const formatted = formatApiError(error);
      res.status(formatted.status).json(formatted);
    }
  });

  app.post('/api/ai-logic/multimodal', async (req, res) => {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const sampleImageId = typeof req.body?.sampleImageId === 'string' ? req.body.sampleImageId : '';
    const inlineImage = req.body?.inlineImage;

    if (!prompt) {
      res.status(400).json({ code: 'INVALID_ARGUMENT', message: 'Escribe una pregunta sobre la imagen.' });
      return;
    }

    let mimeType = '';
    let base64Data = '';

    if (sampleImageId && SAMPLE_IMAGE_ALLOWLIST[sampleImageId]) {
      const sample = SAMPLE_IMAGE_ALLOWLIST[sampleImageId];
      try {
        const buffer = fs.readFileSync(sample.file);
        mimeType = sample.mimeType;
        base64Data = buffer.toString('base64');
      } catch {
        res.status(500).json({ code: 'SAMPLE_READ_ERROR', message: 'No se pudo cargar la imagen de muestra.' });
        return;
      }
    } else if (
      inlineImage &&
      typeof inlineImage.mimeType === 'string' &&
      typeof inlineImage.data === 'string'
    ) {
      if (!ALLOWED_IMAGE_MIME_TYPES.has(inlineImage.mimeType)) {
        res.status(400).json({
          code: 'INVALID_ARGUMENT',
          message: 'Formato de imagen no compatible. Usa JPEG, PNG o WebP.',
        });
        return;
      }
      if (inlineImage.data.length > MAX_BASE64_LENGTH) {
        res.status(400).json({
          code: 'INVALID_ARGUMENT',
          message: 'La imagen supera el límite permitido de 6 MB.',
        });
        return;
      }
      mimeType = inlineImage.mimeType;
      base64Data = inlineImage.data;
    } else {
      res.status(400).json({
        code: 'INVALID_ARGUMENT',
        message: 'Selecciona una imagen de muestra o sube una imagen para analizar.',
      });
      return;
    }

    const start = Date.now();
    try {
      const ai = createAiClient();
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: {
            parts: [
              { inlineData: { mimeType, data: base64Data } },
              { text: prompt },
            ],
          },
          config: {
            systemInstruction: 'Responde en español latinoamericano con observaciones visuales concretas y útiles.',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        })
      );

      res.json({
        text: response.text ?? '',
        elapsedMs: Date.now() - start,
      });
    } catch (error) {
      const formatted = formatApiError(error);
      res.status(formatted.status).json(formatted);
    }
  });

  app.post('/api/ai-logic/grounding', async (req, res) => {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    if (!prompt) {
      res.status(400).json({ code: 'INVALID_ARGUMENT', message: 'Escribe una consulta para buscar con Google Search.' });
      return;
    }

    const start = Date.now();
    try {
      const ai = createAiClient();
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: prompt,
          config: {
            systemInstruction:
              'Responde en español latinoamericano de forma precisa y concisa basándote en las fuentes consultadas.',
            tools: [{ googleSearch: {} }],
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        })
      );

      const rawChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const sources = rawChunks
        .map((chunk: { web?: { uri?: string; title?: string } }) => ({
          title: chunk.web?.title || 'Fuente web',
          uri: chunk.web?.uri || '',
        }))
        .filter((s: { uri: string }) => s.uri.startsWith('http://') || s.uri.startsWith('https://'))
        .slice(0, 6);

      res.json({
        text: response.text ?? '',
        sources,
        elapsedMs: Date.now() - start,
      });
    } catch (error) {
      const formatted = formatApiError(error);
      res.status(formatted.status).json(formatted);
    }
  });

  app.post('/api/ai-logic/function-calling', async (req, res) => {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    if (!prompt) {
      res.status(400).json({ code: 'INVALID_ARGUMENT', message: 'Escribe una solicitud para probar Function Calling.' });
      return;
    }

    const functionDeclarations: FunctionDeclaration[] = [
      {
        name: 'consultarInventario',
        description: 'Consulta el stock y precio de un producto por código SKU.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            sku: { type: Type.STRING, description: 'Código del producto, por ejemplo MOLINO-48' },
          },
          required: ['sku'],
        },
      },
      {
        name: 'calcularEnvio',
        description: 'Calcula costo estimado y días de entrega a una ciudad según peso en kilogramos.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            ciudad: { type: Type.STRING, description: 'Ciudad destino' },
            pesoKg: { type: Type.NUMBER, description: 'Peso del paquete en kilogramos' },
          },
          required: ['ciudad', 'pesoKg'],
        },
      },
      {
        name: 'consultarPedido',
        description: 'Obtiene el estado actual y fecha estimada de entrega de un pedido.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            pedidoId: { type: Type.STRING, description: 'Identificador del pedido, por ejemplo FB-2048' },
          },
          required: ['pedidoId'],
        },
      },
    ];
    const tools = [{ functionDeclarations }];

    function executeLocalTool(name: string, args: Record<string, unknown>) {
      if (name === 'consultarInventario') {
        const sku = String(args.sku ?? 'DESCONOCIDO').toUpperCase();
        return {
          sku,
          disponible: true,
          unidadesDisponibles: sku.includes('MOLINO') ? 14 : 6,
          precioUsd: sku.includes('MOLINO') ? 89 : 45,
          bodega: 'Centro Logístico Norte',
        };
      }
      if (name === 'calcularEnvio') {
        const ciudad = String(args.ciudad ?? 'Ciudad destino');
        const pesoKg = Number(args.pesoKg) || 1;
        return {
          ciudad,
          pesoKg,
          costoUsd: Number((6.5 + pesoKg * 2.2).toFixed(2)),
          diasHabiles: 2,
          transportista: 'Envío Express Certificado',
        };
      }
      if (name === 'consultarPedido') {
        const pedidoId = String(args.pedidoId ?? 'FB-2048').replace(/^#/, '');
        return {
          pedidoId,
          estado: 'En tránsito hacia centro de distribución local',
          retraso: false,
          entregaEstimada: 'Mañana entre 14:00 y 18:00',
        };
      }
      return { error: `Función ${name} no registrada.` };
    }

    const start = Date.now();
    try {
      const ai = createAiClient();
      const firstTurn = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          config: {
            systemInstruction:
              'Usa las funciones declaradas cuando el usuario pida datos de inventario, envío o pedidos. Responde siempre en español latinoamericano.',
            tools,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        })
      );

      const calls = firstTurn.functionCalls ?? [];
      if (calls.length === 0) {
        res.json({
          text: firstTurn.text ?? '',
          trace: [],
          elapsedMs: Date.now() - start,
        });
        return;
      }

      const trace = calls.map((call) => {
        const safeArgs = (call.args ?? {}) as Record<string, unknown>;
        const result = executeLocalTool(call.name ?? '', safeArgs);
        return {
          id: call.id,
          name: call.name ?? 'desconocida',
          args: safeArgs,
          result,
        };
      });

      const modelContent = firstTurn.candidates?.[0]?.content;
      const functionResponseParts = trace.map((item) => ({
        functionResponse: {
          id: item.id,
          name: item.name,
          response: item.result,
        },
      }));

      const secondTurn = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: [
            { role: 'user', parts: [{ text: prompt }] },
            ...(modelContent ? [modelContent] : []),
            { role: 'user', parts: functionResponseParts },
          ],
          config: {
            systemInstruction:
              'Sintetiza en español latinoamericano una respuesta clara y amable usando los resultados devueltos por las funciones.',
            tools,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        })
      );

      res.json({
        text: secondTurn.text ?? '',
        trace,
        elapsedMs: Date.now() - start,
      });
    } catch (error) {
      const formatted = formatApiError(error);
      res.status(formatted.status).json(formatted);
    }
  });

  // ---------------------------------------------------------------------------
  // NexusOS - Esports AI Core Multi-Agent Orchestrator
  // ---------------------------------------------------------------------------
  const TELEMETRY_CACHE_TTL_MS = 15 * 60 * 1000;
  const telemetryCache = new Map<string, { data: PlayerTelemetryResult; expiresAt: number }>();

  function getCachedPlayerTelemetry(playerTag: string, gameTitle: string, region: string) {
    const cacheKey = `${playerTag.trim().toLowerCase()}|${gameTitle.trim().toLowerCase()}|${region.trim().toLowerCase()}`;
    const now = Date.now();
    const cached = telemetryCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return {
        result: cached.data,
        cacheHit: true,
        ttlRemainingSec: Math.max(1, Math.round((cached.expiresAt - now) / 1000)),
      };
    }
    const fresh = fetchPlayerTelemetry(playerTag, gameTitle, region);
    telemetryCache.set(cacheKey, {
      data: fresh,
      expiresAt: now + TELEMETRY_CACHE_TTL_MS,
    });
    // Bound cache size to avoid unbounded memory growth
    if (telemetryCache.size > 200) {
      const oldestKey = telemetryCache.keys().next().value;
      if (oldestKey) telemetryCache.delete(oldestKey);
    }
    return {
      result: fresh,
      cacheHit: false,
      ttlRemainingSec: Math.round(TELEMETRY_CACHE_TTL_MS / 1000),
    };
  }

  async function executeNexusOrchestration(params: {
    organizationId: string;
    userRole: string;
    prompt: string;
    contextData: Record<string, unknown> | null;
  }) {
    const totalStart = Date.now();
    const ai = createAiClient();

    // Layer 2: Structured Router (OrchestratorDecision)
    const routerStart = Date.now();
    const routerInstruction =
      'Eres el enrutador central de NexusOS (corporación global de esports). ' +
      'Clasifica cada solicitud en exactamente un dominio: ' +
      "'scouting' (jugadores, tácticas, rendimiento), " +
      "'sponsorship' (marcas, ROI, contratos, ingresos) o " +
      "'community' (Discord, redes, moderación, comunicados). " +
      'Responde únicamente con el esquema JSON solicitado y en español.';

    const routerResponse = await withRetry(() =>
      ai.models.generateContent({
        model: MODEL_NAME,
        contents: `Rol del usuario: ${params.userRole}\nSolicitud: ${params.prompt}`,
        config: {
          systemInstruction: routerInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              target_agent: {
                type: Type.STRING,
                enum: ['scouting', 'sponsorship', 'community'],
                description: 'Agente especializado que debe resolver la solicitud.',
              },
              priority: {
                type: Type.INTEGER,
                description: 'Prioridad del 1 (baja) al 5 (crítica).',
              },
              reasoning: {
                type: Type.STRING,
                description: 'Motivo técnico conciso de la asignación.',
              },
            },
            required: ['target_agent', 'priority', 'reasoning'],
          },
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      })
    );
    const routerMs = Date.now() - routerStart;

    let decision: { target_agent: NexusAgentDomain; priority: number; reasoning: string } = {
      target_agent: 'scouting',
      priority: 3,
      reasoning: 'Asignación por defecto al dominio operativo detectado.',
    };
    try {
      const parsed = JSON.parse((routerResponse.text ?? '{}').trim()) as {
        target_agent?: string;
        priority?: number;
        reasoning?: string;
      };
      const validDomain: NexusAgentDomain =
        parsed.target_agent === 'sponsorship' || parsed.target_agent === 'community'
          ? parsed.target_agent
          : 'scouting';
      const clampedPriority = Math.max(1, Math.min(5, Math.round(Number(parsed.priority) || 3)));
      decision = {
        target_agent: validDomain,
        priority: clampedPriority,
        reasoning:
          typeof parsed.reasoning === 'string' && parsed.reasoning.trim()
            ? parsed.reasoning.trim()
            : decision.reasoning,
      };
    } catch {
      // Keep safe fallback decision if router JSON is malformed
    }

    // Layer 3: Least-Privilege Specialist Agent + Exclusive Tool Binding
    const contextSummary = params.contextData
      ? JSON.stringify(params.contextData)
      : 'Ninguno';
    const fullPrompt = `${params.prompt}\nContexto adicional: ${contextSummary}`;

    const scoutTool: FunctionDeclaration = {
      name: 'fetch_player_telemetry',
      description:
        'Obtiene estadísticas recientes de rendimiento de un jugador desde APIs de videojuegos (Riot/Steam/GRID).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          player_tag: { type: Type.STRING, description: 'Etiqueta del jugador, ej. ViperX#LATAM' },
          game_title: { type: Type.STRING, description: 'Título del juego, ej. Valorant' },
          region: { type: Type.STRING, description: 'Región competitiva, ej. LATAM, KR, EMEA' },
        },
        required: ['player_tag', 'game_title', 'region'],
      },
    };

    const sponsorTool: FunctionDeclaration = {
      name: 'calculate_sponsor_roi',
      description:
        'Calcula el valor mediático equivalente (EMV) y retorno estimado de un patrocinador en vivo.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          brand_name: { type: Type.STRING, description: 'Nombre de la marca patrocinadora' },
          logo_screen_seconds: { type: Type.INTEGER, description: 'Segundos de exposición de logo en pantalla' },
          avg_concurrent_viewers: { type: Type.INTEGER, description: 'Espectadores concurrentes promedio' },
          cpm_usd: { type: Type.NUMBER, description: 'CPM en USD (por defecto 18.0)' },
        },
        required: ['brand_name', 'logo_screen_seconds', 'avg_concurrent_viewers'],
      },
    };

    const communityTool: FunctionDeclaration = {
      name: 'publish_discord_alert',
      description:
        'Envía notificaciones operativas a un canal interno o comunitario de Discord.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          channel: { type: Type.STRING, description: 'Nombre del canal de Discord, ej. anuncios-torneo' },
          message: { type: Type.STRING, description: 'Texto del anuncio o alerta operativa' },
        },
        required: ['channel', 'message'],
      },
    };

    const agentConfigMap: Record<
      NexusAgentDomain,
      {
        agentLabel: string;
        systemInstruction: string;
        toolDeclaration: FunctionDeclaration;
        thinkingLevel: ThinkingLevel;
      }
    > = {
      scouting: {
        agentLabel: 'ScoutAgent',
        systemInstruction:
          'Eres el Director de Scouting y Analítica de Esports de NexusOS. ' +
          'Usa siempre la herramienta fetch_player_telemetry antes de evaluar a un jugador. ' +
          'Entrega en español un informe conciso con métricas concretas, 3 fortalezas, 2 riesgos y recomendación clara de fichaje.',
        toolDeclaration: scoutTool,
        thinkingLevel: ThinkingLevel.LOW,
      },
      sponsorship: {
        agentLabel: 'SponsorAgent',
        systemInstruction:
          'Eres el Director Comercial y de Patrocinios Globales de NexusOS. ' +
          'Calcula el valor mediático exacto usando calculate_sponsor_roi y redacta en español ' +
          'argumentos ejecutivos concisos listos para enviar a directores de marketing (CMO).',
        toolDeclaration: sponsorTool,
        thinkingLevel: ThinkingLevel.LOW,
      },
      community: {
        agentLabel: 'CommunityAgent',
        systemInstruction:
          'Eres el Director de Comunidad y Broadcast Global de NexusOS. ' +
          'Genera mensajes de alto impacto adaptados a la cultura gamer y usa publish_discord_alert ' +
          'cuando la solicitud pida notificar al equipo o fans. Responde siempre en español.',
        toolDeclaration: communityTool,
        thinkingLevel: ThinkingLevel.LOW,
      },
    };

    const selectedAgent = agentConfigMap[decision.target_agent];
    const tools = [{ functionDeclarations: [selectedAgent.toolDeclaration] }];

    const agentStart = Date.now();
    const firstTurn = await withRetry(() =>
      ai.models.generateContent({
        model: MODEL_NAME,
        contents: [{ role: 'user', parts: [{ text: fullPrompt }] }],
        config: {
          systemInstruction: selectedAgent.systemInstruction,
          tools,
          thinkingConfig: { thinkingLevel: selectedAgent.thinkingLevel },
        },
      })
    );

    const calls = firstTurn.functionCalls ?? [];
    const toolTrace: Array<{
      name: string;
      args: Record<string, unknown>;
      result: unknown;
      cacheHit?: boolean;
      ttlRemainingSec?: number;
    }> = [];

    let finalText = firstTurn.text ?? '';
    let finalUsage = firstTurn.usageMetadata ?? null;

    if (calls.length > 0) {
      const functionResponseParts: Array<{
        functionResponse: { id?: string; name: string; response: Record<string, unknown> };
      }> = [];

      for (const call of calls) {
        const callName = call.name ?? '';
        const args = (call.args ?? {}) as Record<string, unknown>;

        if (callName === 'fetch_player_telemetry' && decision.target_agent === 'scouting') {
          const cached = getCachedPlayerTelemetry(
            String(args.player_tag ?? 'ViperX#LATAM'),
            String(args.game_title ?? 'Valorant'),
            String(args.region ?? 'LATAM')
          );
          toolTrace.push({
            name: callName,
            args,
            result: cached.result,
            cacheHit: cached.cacheHit,
            ttlRemainingSec: cached.ttlRemainingSec,
          });
          functionResponseParts.push({
            functionResponse: {
              id: call.id,
              name: callName,
              response: cached.result as unknown as Record<string, unknown>,
            },
          });
        } else if (callName === 'calculate_sponsor_roi' && decision.target_agent === 'sponsorship') {
          const roi = calculateSponsorRoi({
            brandName: String(args.brand_name ?? 'Patrocinador'),
            logoScreenSeconds: Number(args.logo_screen_seconds) || 0,
            avgConcurrentViewers: Number(args.avg_concurrent_viewers) || 0,
            cpmUsd: args.cpm_usd !== undefined ? Number(args.cpm_usd) : 18.0,
          });
          toolTrace.push({ name: callName, args, result: roi });
          functionResponseParts.push({
            functionResponse: {
              id: call.id,
              name: callName,
              response: roi as unknown as Record<string, unknown>,
            },
          });
        } else if (callName === 'publish_discord_alert' && decision.target_agent === 'community') {
          const channel = String(args.channel ?? 'anuncios-oficiales');
          const message = String(args.message ?? '');
          const webhookUrl = process.env.DISCORD_WEBHOOK_URL;
          let alertResult: Record<string, unknown>;

          if (isAllowedDiscordWebhookUrl(webhookUrl)) {
            try {
              const hookRes = await fetch(webhookUrl!, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ content: `[${channel.toUpperCase()}] ${message.slice(0, 1800)}` }),
              });
              alertResult = {
                status: 'sent',
                channel,
                http_code: hookRes.status,
                payload_preview: message.slice(0, 120),
              };
            } catch {
              alertResult = formatDiscordAlertPreview(channel, message) as unknown as Record<string, unknown>;
            }
          } else {
            alertResult = formatDiscordAlertPreview(channel, message) as unknown as Record<string, unknown>;
          }

          toolTrace.push({ name: callName, args, result: alertResult });
          functionResponseParts.push({
            functionResponse: {
              id: call.id,
              name: callName,
              response: alertResult,
            },
          });
        } else {
          // Principle of least privilege: block unauthorized tool invocations
          const blocked = {
            error: `Acceso denegado: ${selectedAgent.agentLabel} no tiene privilegio para ejecutar ${callName}.`,
          };
          toolTrace.push({ name: callName, args, result: blocked });
          functionResponseParts.push({
            functionResponse: {
              id: call.id,
              name: callName,
              response: blocked,
            },
          });
        }
      }

      const modelContent = firstTurn.candidates?.[0]?.content;
      const secondTurn = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: [
            { role: 'user', parts: [{ text: fullPrompt }] },
            ...(modelContent ? [modelContent] : []),
            { role: 'user', parts: functionResponseParts },
          ],
          config: {
            systemInstruction: selectedAgent.systemInstruction,
            tools,
            thinkingConfig: { thinkingLevel: selectedAgent.thinkingLevel },
          },
        })
      );
      finalText = secondTurn.text ?? finalText;
      finalUsage = secondTurn.usageMetadata ?? finalUsage;
    }

    const agentMs = Date.now() - agentStart;
    const totalMs = Date.now() - totalStart;
    const guardrail = evaluateHumanApprovalGuardrail(
      decision.target_agent,
      params.prompt,
      toolTrace.map((t) => t.name)
    );

    return {
      organization_id: params.organizationId,
      result: {
        routed_to: decision.target_agent,
        agent_label: selectedAgent.agentLabel,
        priority: decision.priority,
        routing_reason: decision.reasoning,
        response: finalText,
        tool_trace: toolTrace,
        guardrail,
        telemetry: {
          routerMs,
          agentMs,
          totalMs,
          routerTokens: routerResponse.usageMetadata?.totalTokenCount ?? null,
          agentTokens: finalUsage?.totalTokenCount ?? null,
        },
      },
    };
  }

  app.post('/api/nexus/dispatch', async (req, res) => {
    const organizationId =
      typeof req.body?.organization_id === 'string' && req.body.organization_id.trim()
        ? req.body.organization_id.trim().slice(0, 80)
        : DEFAULT_NEXUS_REPO_CONFIG.organizationId;
    const userRole =
      typeof req.body?.user_role === 'string' && req.body.user_role.trim()
        ? req.body.user_role.trim().slice(0, 64)
        : 'head_coach';
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';

    if (!prompt) {
      res.status(400).json({
        code: 'INVALID_ARGUMENT',
        message: 'Escribe una orden operativa en el campo prompt antes de despachar.',
      });
      return;
    }
    if (prompt.length > 4000) {
      res.status(400).json({
        code: 'INVALID_ARGUMENT',
        message: 'El prompt excede el límite de 4,000 caracteres.',
      });
      return;
    }

    let safeContext: Record<string, unknown> | null = null;
    if (
      req.body?.context_data &&
      typeof req.body.context_data === 'object' &&
      !Array.isArray(req.body.context_data)
    ) {
      const serialized = JSON.stringify(req.body.context_data);
      if (serialized.length <= 10000) {
        safeContext = req.body.context_data as Record<string, unknown>;
      }
    }

    try {
      const payload = await executeNexusOrchestration({
        organizationId,
        userRole,
        prompt,
        contextData: safeContext,
      });
      res.json(payload);
    } catch (error) {
      const formatted = formatApiError(error);
      res.status(formatted.status).json(formatted);
    }
  });

  app.post('/api/nexus/webhooks/match-finished', async (req, res) => {
    const game =
      typeof req.body?.game === 'string' && req.body.game.trim()
        ? req.body.game.trim().slice(0, 60)
        : 'Valorant';
    const mvpTag =
      typeof req.body?.mvp_tag === 'string' && req.body.mvp_tag.trim()
        ? req.body.mvp_tag.trim().slice(0, 60)
        : '';
    const region =
      typeof req.body?.region === 'string' && req.body.region.trim()
        ? req.body.region.trim().slice(0, 32)
        : 'LATAM';
    const tournament =
      typeof req.body?.tournament === 'string' && req.body.tournament.trim()
        ? req.body.tournament.trim().slice(0, 80)
        : 'VCT Challengers LATAM';
    const score =
      typeof req.body?.score === 'string' && req.body.score.trim()
        ? req.body.score.trim().slice(0, 32)
        : '2-0';

    if (!mvpTag) {
      res.status(400).json({
        code: 'INVALID_ARGUMENT',
        message: 'Indica el mvp_tag del jugador clave para procesar el webhook de partida finalizada.',
      });
      return;
    }

    const prompt =
      `Partida finalizada en ${game} (${tournament}, marcador ${score}). ` +
      `Evalúa el rendimiento del jugador clave ${mvpTag} en la región ${region} ` +
      'e indica si merece seguimiento prioritario o recomendación de fichaje.';

    try {
      const payload = await executeNexusOrchestration({
        organizationId: DEFAULT_NEXUS_REPO_CONFIG.organizationId,
        userRole: 'automated_tournament_system',
        prompt,
        contextData: { game, mvp_tag: mvpTag, region, tournament, score },
      });
      res.json(payload);
    } catch (error) {
      const formatted = formatApiError(error);
      res.status(formatted.status).json(formatted);
    }
  });

  // ---------------------------------------------------------------------------
  // VANTS Core — Multi-Agent Orchestrator Gateway (Strict TypeScript Contracts)
  // ---------------------------------------------------------------------------
  const VANTS_SERVER_MODELS = [MODEL_NAME, 'gemini-3.1-flash-lite'] as const;

  async function generateVantsModel(
    ai: GoogleGenAI,
    params: Omit<Parameters<GoogleGenAI['models']['generateContent']>[0], 'model'>
  ) {
    let lastError: unknown;
    for (let i = 0; i < VANTS_SERVER_MODELS.length; i++) {
      const candidateModel = VANTS_SERVER_MODELS[i];
      try {
        return await withRetry(
          () =>
            ai.models.generateContent({
              ...params,
              model: candidateModel,
              config: {
                ...(params.config ?? {}),
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              },
            }),
          i === 0 ? 1 : 2,
          700
        );
      } catch (error) {
        lastError = error;
        const msg = error instanceof Error ? error.message : String(error);
        const shouldTryFallback =
          msg.includes('429') ||
          msg.includes('500') ||
          msg.includes('503') ||
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('UNAVAILABLE') ||
          msg.includes('high demand') ||
          msg.includes('overloaded');
        if (!shouldTryFallback || i === VANTS_SERVER_MODELS.length - 1) {
          throw error;
        }
      }
    }
    throw lastError;
  }

  async function executeVantsOrchestration(params: {
    organizationId: string;
    userRole: VantsUserRole;
    targetPlatform?: TargetPlatform;
    prompt: string;
    contextData: Record<string, unknown> | null;
  }): Promise<VantsExecutionResult> {
    const start = Date.now();
    const ai = createAiClient();
    const contextSummary = params.contextData ? JSON.stringify(params.contextData) : 'Ninguno';
    const targetPlatform: TargetPlatform =
      params.targetPlatform === 'web' ||
      params.targetPlatform === 'android' ||
      params.targetPlatform === 'desktop'
        ? params.targetPlatform
        : 'all';

    // Capa 2: VantsOrchestrator Router (strict JSON responseSchema + 6-domain routing)
    const routerRes = await generateVantsModel(ai, {
      contents:
        `Organización: ${params.organizationId}\n` +
        `Rol del usuario: ${params.userRole}\n` +
        `Plataforma objetivo: ${targetPlatform}\n` +
        `Solicitud: ${params.prompt}\n` +
        `Contexto: ${contextSummary}`,
      config: {
        systemInstruction:
          'Eres VantsOrchestrator, cerebro multi-agente de VANTS Core para la industria gaming y esports (Web, Android y Escritorio). ' +
          'Clasifica cada solicitud en exactamente un dominio: ' +
          "'scouting' (evaluación individual de jugadores, telemetría y fichajes), " +
          "'sponsorship' (marcas, ROI, EMV USD, contratos comerciales), " +
          "'community' (Discord, anuncios bilingües, redes y comunidad), " +
          "'tactics' (draft, vetos, counter-strats, meta de juegos y planes de scrims), " +
          "'platform_ops' (arquitectura, sincronización, latencia y seguridad para Web, app Android y app de Escritorio), o " +
          "'competitive_intel' (benchmark frente a competidores como Blitz/Mobalytics/Faceit, estrategia de mercado y monetización). " +
          'Asigna priority entero 1-5, explica el motivo técnico en español y extrae los argumentos de herramienta relevantes.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            targetAgent: {
              type: Type.STRING,
              enum: [
                'scouting',
                'sponsorship',
                'community',
                'tactics',
                'platform_ops',
                'competitive_intel',
              ],
            },
            priority: { type: Type.INTEGER },
            reasoning: { type: Type.STRING },
            playerTag: { type: Type.STRING },
            gameTitle: { type: Type.STRING },
            region: { type: Type.STRING },
            brandName: { type: Type.STRING },
            logoScreenSeconds: { type: Type.INTEGER },
            avgConcurrentViewers: { type: Type.INTEGER },
            cpmUsd: { type: Type.NUMBER },
            channel: { type: Type.STRING },
            mapOrMode: { type: Type.STRING },
            opponentStyle: { type: Type.STRING },
            focusArea: { type: Type.STRING },
            vertical: { type: Type.STRING },
            primaryCompetitor: { type: Type.STRING },
          },
          required: ['targetAgent', 'priority', 'reasoning'],
        },
      },
    });

    interface RouterPayload extends Partial<OrchestratorDecision> {
      playerTag?: string;
      gameTitle?: string;
      region?: string;
      brandName?: string;
      logoScreenSeconds?: number;
      avgConcurrentViewers?: number;
      cpmUsd?: number;
      channel?: string;
      mapOrMode?: string;
      opponentStyle?: string;
      focusArea?: string;
      vertical?: string;
      primaryCompetitor?: string;
    }

    let parsedRouter: RouterPayload = {};
    let decision: OrchestratorDecision = {
      targetAgent: 'scouting',
      priority: 3,
      reasoning: 'Solicitud asignada por defecto al dominio de scouting.',
    };
    const VALID_AGENTS = new Set<AgentDomain>([
      'scouting',
      'sponsorship',
      'community',
      'tactics',
      'platform_ops',
      'competitive_intel',
    ]);
    try {
      parsedRouter = JSON.parse((routerRes.text ?? '{}').trim()) as RouterPayload;
      const candidate = parsedRouter.targetAgent as AgentDomain | undefined;
      const validAgent: AgentDomain = candidate && VALID_AGENTS.has(candidate) ? candidate : 'scouting';
      decision = {
        targetAgent: validAgent,
        priority: Math.max(1, Math.min(5, Math.round(Number(parsedRouter.priority) || 3))),
        reasoning:
          typeof parsedRouter.reasoning === 'string' && parsedRouter.reasoning.trim()
            ? parsedRouter.reasoning.trim().slice(0, 600)
            : decision.reasoning,
      };
    } catch {
      // Keep safe default decision
    }

    const fullPrompt = `${params.prompt}\nPlataforma objetivo: ${targetPlatform}\nContexto adicional: ${contextSummary}`;

    // Capa 3.1: ScoutAgent (fetchPlayerTelemetry -> Structured ScoutingReport)
    if (decision.targetAgent === 'scouting') {
      const playerTag =
        (typeof parsedRouter.playerTag === 'string' && parsedRouter.playerTag.trim()) ||
        (typeof params.contextData?.playerTag === 'string' && params.contextData.playerTag) ||
        (typeof params.contextData?.mvpTag === 'string' && params.contextData.mvpTag) ||
        'ViperX#LATAM';
      const gameTitle =
        (typeof parsedRouter.gameTitle === 'string' && parsedRouter.gameTitle.trim()) ||
        (typeof params.contextData?.gameTitle === 'string' && params.contextData.gameTitle) ||
        'Valorant';
      const region =
        (typeof parsedRouter.region === 'string' && parsedRouter.region.trim()) ||
        (typeof params.contextData?.region === 'string' && params.contextData.region) ||
        'LATAM';

      const args = { playerTag, gameTitle, region };
      const telemetry = fetchVantsPlayerTelemetry(playerTag, gameTitle, region);
      const toolTrace: VantsToolTrace[] = [
        { name: 'fetchPlayerTelemetry', args, result: telemetry },
      ];

      const structuredTurn = await generateVantsModel(ai, {
        contents:
          `Solicitud original: ${fullPrompt}\n` +
          `Telemetría verificada devuelta por fetchPlayerTelemetry: ${JSON.stringify(telemetry)}\n` +
          'Genera el ScoutingReport JSON estricto en español.',
        config: {
          systemInstruction:
            'Eres ScoutAgent de VANTS Core. Evalúa objetivamente la telemetría del jugador y devuelve estrictamente el JSON ScoutingReport (performanceScore 0-100, 3 fortalezas concretas, 2-3 factores de riesgo y recomendación clara de fichaje).',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              playerTag: { type: Type.STRING },
              gameTitle: { type: Type.STRING },
              region: { type: Type.STRING },
              performanceScore: { type: Type.NUMBER },
              strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
              riskFactors: { type: Type.ARRAY, items: { type: Type.STRING } },
              recommendation: { type: Type.STRING },
            },
            required: [
              'playerTag',
              'gameTitle',
              'region',
              'performanceScore',
              'strengths',
              'riskFactors',
              'recommendation',
            ],
          },
        },
      });

      let parsedReport: Partial<ScoutingReport> | null = null;
      try {
        parsedReport = JSON.parse((structuredTurn.text ?? '{}').trim()) as Partial<ScoutingReport>;
      } catch {
        parsedReport = null;
      }

      const scoutingReport = normalizeScoutingReport(parsedReport, {
        playerTag: telemetry.playerTag,
        gameTitle: telemetry.gameTitle,
        region: telemetry.region,
      });

      return {
        decision,
        agentName: 'ScoutAgent',
        modelUsed: `${MODEL_NAME} (vía VANTS Gateway)`,
        status: 'pending_approval',
        toolTrace,
        scoutingReport,
        responseText:
          `Reporte estructurado generado para **${scoutingReport.playerTag}** (${scoutingReport.gameTitle} · ${scoutingReport.region}) ` +
          `con puntaje **${scoutingReport.performanceScore}/100**.\n\n` +
          `**Recomendación (pendiente de aprobación):** ${scoutingReport.recommendation}`,
        elapsedMs: Date.now() - start,
        engineMode: 'server_gateway',
      };
    }

    // Capa 3.2: SponsorAgent (calculateSponsorRoi -> Executive CMO Summary)
    if (decision.targetAgent === 'sponsorship') {
      const brandName =
        (typeof parsedRouter.brandName === 'string' && parsedRouter.brandName.trim()) ||
        (typeof params.contextData?.brandName === 'string' && params.contextData.brandName) ||
        'RedPulse Gaming';
      const logoScreenSeconds =
        Number(parsedRouter.logoScreenSeconds) ||
        Number(params.contextData?.logoScreenSeconds) ||
        600;
      const avgConcurrentViewers =
        Number(parsedRouter.avgConcurrentViewers) ||
        Number(params.contextData?.avgConcurrentViewers) ||
        15000;
      const cpmUsd =
        parsedRouter.cpmUsd !== undefined && Number.isFinite(Number(parsedRouter.cpmUsd))
          ? Number(parsedRouter.cpmUsd)
          : Number(params.contextData?.cpmUsd) || 18;

      const args = { brandName, logoScreenSeconds, avgConcurrentViewers, cpmUsd };
      const sponsorRoi = calculateVantsSponsorRoi(
        brandName,
        logoScreenSeconds,
        avgConcurrentViewers,
        cpmUsd
      );
      const toolTrace: VantsToolTrace[] = [
        { name: 'calculateSponsorRoi', args, result: sponsorRoi },
      ];

      const summaryTurn = await generateVantsModel(ai, {
        contents:
          `Solicitud: ${fullPrompt}\n` +
          `Cálculo EMV verificado de calculateSponsorRoi: ${JSON.stringify(sponsorRoi)}\n` +
          'Redacta un resumen ejecutivo breve en español para el CMO (máximo 2 párrafos cortos) destacando bloques de 30s, impresiones equivalentes y EMV USD.',
        config: {
          systemInstruction:
            'Eres SponsorAgent de VANTS Core. Redacta un resumen ejecutivo directo y profesional en español usando exactamente las cifras verificadas de calculateSponsorRoi.',
        },
      });

      return {
        decision,
        agentName: 'SponsorAgent',
        modelUsed: `${MODEL_NAME} (vía VANTS Gateway)`,
        status: 'pending_approval',
        toolTrace,
        sponsorRoi,
        responseText:
          summaryTurn.text?.trim() ||
          `Valor mediático estimado (EMV) para ${sponsorRoi.brandName}: $${sponsorRoi.estimatedMediaValueUsd.toFixed(2)} USD (${sponsorRoi.equivalentImpressions.toLocaleString('en-US')} impresiones equivalentes).`,
        elapsedMs: Date.now() - start,
        engineMode: 'server_gateway',
      };
    }

    // Capa 3.3: TacticsAgent (simulateMatchupPlan -> Draft & Counter-Strat Executive Brief)
    if (decision.targetAgent === 'tactics') {
      const gameTitle =
        (typeof parsedRouter.gameTitle === 'string' && parsedRouter.gameTitle.trim()) ||
        (typeof params.contextData?.gameTitle === 'string' && params.contextData.gameTitle) ||
        'Valorant';
      const mapOrMode =
        (typeof parsedRouter.mapOrMode === 'string' && parsedRouter.mapOrMode.trim()) ||
        (typeof params.contextData?.mapOrMode === 'string' && params.contextData.mapOrMode) ||
        'Ascent / Bo3';
      const opponentStyle =
        (typeof parsedRouter.opponentStyle === 'string' && parsedRouter.opponentStyle.trim()) ||
        (typeof params.contextData?.opponentStyle === 'string' && params.contextData.opponentStyle) ||
        'Agresión temprana';
      const region =
        (typeof parsedRouter.region === 'string' && parsedRouter.region.trim()) ||
        (typeof params.contextData?.region === 'string' && params.contextData.region) ||
        'LATAM';

      const tacticalPlan = simulateMatchupPlan(gameTitle, mapOrMode, opponentStyle, region);
      const toolTrace: VantsToolTrace[] = [
        {
          name: 'simulateMatchupPlan',
          args: { gameTitle, mapOrMode, opponentStyle, region },
          result: tacticalPlan,
        },
      ];

      const tacticsTurn = await generateVantsModel(ai, {
        contents:
          `Solicitud: ${fullPrompt}\n` +
          `Plan base de simulateMatchupPlan: ${JSON.stringify(tacticalPlan)}\n` +
          'Redacta un plan táctico accionable en español para el cuerpo técnico (draft/veto, counter-strats y agenda de scrims).',
        config: {
          systemInstruction:
            'Eres TacticsAgent de VANTS Core (estratega jefe de esports PC y Mobile). Redacta un plan táctico directo, concreto y aplicable en español.',
        },
      });

      return {
        decision,
        agentName: 'TacticsAgent',
        modelUsed: `${MODEL_NAME} (vía VANTS Gateway)`,
        status: 'pending_approval',
        toolTrace,
        tacticalPlan,
        responseText:
          tacticsTurn.text?.trim() ||
          `Plan táctico generado para ${tacticalPlan.gameTitle} (${tacticalPlan.mapOrMode}) con probabilidad proyectada de ${tacticalPlan.projectedWinRatePct}%.`,
        elapsedMs: Date.now() - start,
        engineMode: 'server_gateway',
      };
    }

    // Capa 3.4: PlatformOpsAgent (inspectPlatformBlueprint -> Web / Android / Desktop Sync Plan)
    if (decision.targetAgent === 'platform_ops') {
      const requestedPlatform =
        (typeof params.contextData?.platform === 'string' &&
          (['all', 'web', 'android', 'desktop'].includes(params.contextData.platform)
            ? (params.contextData.platform as TargetPlatform)
            : targetPlatform)) ||
        targetPlatform;
      const focusArea =
        (typeof parsedRouter.focusArea === 'string' && parsedRouter.focusArea.trim()) ||
        (typeof params.contextData?.focusArea === 'string' && params.contextData.focusArea) ||
        'Sincronización omnicanal Web, Android y Escritorio';

      const platformBlueprint = inspectPlatformBlueprint(requestedPlatform, focusArea);
      const toolTrace: VantsToolTrace[] = [
        {
          name: 'inspectPlatformBlueprint',
          args: { platform: requestedPlatform, focusArea },
          result: platformBlueprint,
        },
      ];

      const opsTurn = await generateVantsModel(ai, {
        contents:
          `Solicitud: ${fullPrompt}\n` +
          `Plano de plataforma inspectPlatformBlueprint: ${JSON.stringify(platformBlueprint)}\n` +
          'Redacta un plan de ingeniería y despliegue en español cubriendo arquitectura, latencia objetivo, seguridad App Check/Play Integrity y entregables inmediatos.',
        config: {
          systemInstruction:
            'Eres PlatformOpsAgent de VANTS Core (arquitecto principal para Web, Android nativo y Escritorio). Sé preciso, técnico y orientado a producción en español.',
        },
      });

      return {
        decision,
        agentName: 'PlatformOpsAgent',
        modelUsed: `${MODEL_NAME} (vía VANTS Gateway)`,
        status: 'pending_approval',
        toolTrace,
        platformBlueprint,
        responseText:
          opsTurn.text?.trim() ||
          `Plano multiplataforma (${platformBlueprint.platform.toUpperCase()}) preparado con latencia objetivo de ${platformBlueprint.targetLatencyMs} ms.`,
        elapsedMs: Date.now() - start,
        engineMode: 'server_gateway',
      };
    }

    // Capa 3.5: IntelAgent (benchmarkCompetitors -> Gaming & Esports Market Strategy)
    if (decision.targetAgent === 'competitive_intel') {
      const vertical =
        (typeof parsedRouter.vertical === 'string' && parsedRouter.vertical.trim()) ||
        (typeof params.contextData?.vertical === 'string' && params.contextData.vertical) ||
        'Organizaciones de Esports y Torneos';
      const primaryCompetitor =
        (typeof parsedRouter.primaryCompetitor === 'string' && parsedRouter.primaryCompetitor.trim()) ||
        (typeof params.contextData?.primaryCompetitor === 'string' &&
          params.contextData.primaryCompetitor) ||
        'Blitz / Mobalytics / Faceit';

      const competitiveBenchmark = benchmarkCompetitors(vertical, primaryCompetitor);
      const toolTrace: VantsToolTrace[] = [
        {
          name: 'benchmarkCompetitors',
          args: { vertical, primaryCompetitor },
          result: competitiveBenchmark,
        },
      ];

      const intelTurn = await generateVantsModel(ai, {
        contents:
          `Solicitud: ${fullPrompt}\n` +
          `Benchmark verificado de benchmarkCompetitors: ${JSON.stringify(competitiveBenchmark)}\n` +
          'Redacta una hoja de ruta ejecutiva en español explicando cómo VANTS Core supera a esos competidores en producto, retención y monetización.',
        config: {
          systemInstruction:
            'Eres IntelAgent de VANTS Core (estratega de industria gaming y esports). Entrega recomendaciones concretas, sin clichés y accionables en español.',
        },
      });

      return {
        decision,
        agentName: 'IntelAgent',
        modelUsed: `${MODEL_NAME} (vía VANTS Gateway)`,
        status: 'pending_approval',
        toolTrace,
        competitiveBenchmark,
        responseText:
          intelTurn.text?.trim() || competitiveBenchmark.vantsEdgeSummary,
        elapsedMs: Date.now() - start,
        engineMode: 'server_gateway',
      };
    }

    // Capa 3.6: CommunityAgent (Multilingual Announcement + Simulated publishDiscordAlert)
    const channel =
      (typeof parsedRouter.channel === 'string' && parsedRouter.channel.trim()) ||
      (typeof params.contextData?.channel === 'string' && params.contextData.channel) ||
      'anuncios-oficiales';

    const commTurn = await generateVantsModel(ai, {
      contents:
        `Solicitud: ${fullPrompt}\n` +
        `Canal destino en Discord: #${channel}\n` +
        'Redacta el comunicado final multilingüe breve (ES y EN) listo para revisión humana.',
      config: {
        systemInstruction:
          'Eres CommunityAgent de VANTS Core. Redacta comunicados breves y energéticos de esports en español e inglés listos para publicar en Discord tras aprobación humana.',
      },
    });

    const finalText = commTurn.text?.trim() || 'Comunicado oficial listo para revisión en cola.';
    const discordAlert = simulateVantsDiscordAlert(channel, finalText.slice(0, 420));
    const toolTrace: VantsToolTrace[] = [
      {
        name: 'publishDiscordAlert',
        args: { channel: discordAlert.channel, message: discordAlert.message },
        result: discordAlert,
      },
    ];

    return {
      decision,
      agentName: 'CommunityAgent',
      modelUsed: `${MODEL_NAME} (vía VANTS Gateway)`,
      status: 'pending_approval',
      toolTrace,
      discordAlert,
      responseText: finalText,
      elapsedMs: Date.now() - start,
      engineMode: 'server_gateway',
    };
  }

  // ---------------------------------------------------------------------------
  // reCAPTCHA Enterprise — Server-Side CreateAssessment Verification
  // ---------------------------------------------------------------------------
  function readFirebaseAppletPublicConfig(): { projectId: string; recaptchaSiteKey: string } {
    try {
      const raw = fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf8');
      const parsed = JSON.parse(raw) as { projectId?: string; recaptchaSiteKey?: string };
      return {
        projectId: parsed.projectId?.trim() || 'semiotic-ion-508913-r1',
        recaptchaSiteKey: parsed.recaptchaSiteKey?.trim() || '',
      };
    } catch {
      return {
        projectId: 'semiotic-ion-508913-r1',
        recaptchaSiteKey: '',
      };
    }
  }

  const firebasePublicConfig = readFirebaseAppletPublicConfig();
  const RECAPTCHA_PROJECT_ID =
    process.env.RECAPTCHA_ENTERPRISE_PROJECT_ID?.trim() || firebasePublicConfig.projectId;
  const RECAPTCHA_SITE_KEY =
    process.env.VITE_RECAPTCHA_SITE_KEY?.trim() || firebasePublicConfig.recaptchaSiteKey;
  const RECAPTCHA_MIN_SCORE = normalizeMinScore(process.env.RECAPTCHA_MIN_SCORE, 0.5);

  interface ServerAssessmentOutcome {
    status: 'verified' | 'rejected' | 'unconfigured' | 'upstream_error';
    allowed: boolean;
    projectId: string;
    minScore: number;
    evaluation: AssessmentEvaluation | null;
    message: string;
  }

  function resolveRecaptchaCredentials(): {
    enterpriseApiKey: string;
    legacySecretKey: string;
  } {
    const rawEnterprise = process.env.RECAPTCHA_ENTERPRISE_API_KEY?.trim() || '';
    const rawLegacy = process.env.RECAPTCHA_SECRET_KEY?.trim() || '';

    // Legacy reCAPTCHA secret keys start with "6L" (e.g. 6Le...), whereas Google Cloud API keys start with "AIza".
    // If a user placed their legacy secret in RECAPTCHA_ENTERPRISE_API_KEY, route it to siteverify automatically.
    const enterpriseIsLegacyFormat = /^6L[a-zA-Z0-9_-]{20,}$/.test(rawEnterprise);
    const enterpriseApiKey = enterpriseIsLegacyFormat ? '' : rawEnterprise;
    const legacySecretKey = rawLegacy || (enterpriseIsLegacyFormat ? rawEnterprise : '');

    return { enterpriseApiKey, legacySecretKey };
  }

  async function verifyWithLegacySiteVerify(
    legacySecretKey: string,
    token: string,
    expectedAction: RecaptchaEnterpriseAction
  ): Promise<ServerAssessmentOutcome> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const formBody = new URLSearchParams({
        secret: legacySecretKey,
        response: token.trim(),
      });
      const verifyRes = await fetch('https://www.google.com/recaptcha/api/siteverify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: formBody.toString(),
        signal: controller.signal,
      });

      if (!verifyRes.ok) {
        return {
          status: 'upstream_error',
          allowed: false,
          projectId: RECAPTCHA_PROJECT_ID,
          minScore: RECAPTCHA_MIN_SCORE,
          evaluation: null,
          message: `Google reCAPTCHA siteverify devolvió HTTP ${verifyRes.status}.`,
        };
      }

      const data = (await verifyRes.json()) as GoogleLegacySiteVerifyResponse;
      const evaluation = evaluateLegacySiteVerifyResponse(data, expectedAction, RECAPTCHA_MIN_SCORE);
      return {
        status: evaluation.allowed ? 'verified' : 'rejected',
        allowed: evaluation.allowed,
        projectId: RECAPTCHA_PROJECT_ID,
        minScore: RECAPTCHA_MIN_SCORE,
        evaluation,
        message: evaluation.message,
      };
    } catch {
      return {
        status: 'upstream_error',
        allowed: false,
        projectId: RECAPTCHA_PROJECT_ID,
        minScore: RECAPTCHA_MIN_SCORE,
        evaluation: null,
        message: 'No se pudo contactar a Google reCAPTCHA siteverify para verificar el token.',
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  async function verifyRecaptchaEnterpriseToken(
    token: unknown,
    expectedAction: RecaptchaEnterpriseAction
  ): Promise<ServerAssessmentOutcome> {
    const { enterpriseApiKey, legacySecretKey } = resolveRecaptchaCredentials();

    if (!enterpriseApiKey && !legacySecretKey) {
      return {
        status: 'unconfigured',
        allowed: true,
        projectId: RECAPTCHA_PROJECT_ID,
        minScore: RECAPTCHA_MIN_SCORE,
        evaluation: null,
        message:
          'Evaluación en servidor lista; agrega RECAPTCHA_ENTERPRISE_API_KEY o RECAPTCHA_SECRET_KEY en Settings > Secrets para activar la verificación en vivo.',
      };
    }

    if (!isValidRecaptchaTokenFormat(token)) {
      return {
        status: 'rejected',
        allowed: false,
        projectId: RECAPTCHA_PROJECT_ID,
        minScore: RECAPTCHA_MIN_SCORE,
        evaluation: null,
        message: 'Falta un token válido de reCAPTCHA para validar esta acción.',
      };
    }

    // Path 1 (Preferred): Google Cloud reCAPTCHA Enterprise CreateAssessment REST API
    if (enterpriseApiKey) {
      if (!RECAPTCHA_SITE_KEY) {
        return {
          status: 'unconfigured',
          allowed: true,
          projectId: RECAPTCHA_PROJECT_ID,
          minScore: RECAPTCHA_MIN_SCORE,
          evaluation: null,
          message: 'Falta la clave pública del sitio reCAPTCHA Enterprise.',
        };
      }

      const endpointUrl = buildAssessmentEndpointUrl(RECAPTCHA_PROJECT_ID);
      const payload = buildCreateAssessmentPayload({
        token,
        expectedAction,
        siteKey: RECAPTCHA_SITE_KEY,
      });

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      try {
        const apiRes = await fetch(endpointUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': enterpriseApiKey,
          },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });

        if (!apiRes.ok) {
          if (legacySecretKey) {
            return verifyWithLegacySiteVerify(legacySecretKey, token, expectedAction);
          }
          return {
            status: 'upstream_error',
            allowed: false,
            projectId: RECAPTCHA_PROJECT_ID,
            minScore: RECAPTCHA_MIN_SCORE,
            evaluation: null,
            message: `Google reCAPTCHA Enterprise rechazó la evaluación (HTTP ${apiRes.status}). Verifica que la API de reCAPTCHA Enterprise esté habilitada en ${RECAPTCHA_PROJECT_ID} o usa RECAPTCHA_SECRET_KEY.`,
          };
        }

        const data = (await apiRes.json()) as GoogleAssessmentApiResponse;
        const evaluation = evaluateAssessmentResponse(data, expectedAction, RECAPTCHA_MIN_SCORE);
        return {
          status: evaluation.allowed ? 'verified' : 'rejected',
          allowed: evaluation.allowed,
          projectId: RECAPTCHA_PROJECT_ID,
          minScore: RECAPTCHA_MIN_SCORE,
          evaluation,
          message: evaluation.message,
        };
      } catch {
        if (legacySecretKey) {
          return verifyWithLegacySiteVerify(legacySecretKey, token, expectedAction);
        }
        return {
          status: 'upstream_error',
          allowed: false,
          projectId: RECAPTCHA_PROJECT_ID,
          minScore: RECAPTCHA_MIN_SCORE,
          evaluation: null,
          message: 'No se pudo contactar a Google reCAPTCHA Enterprise para verificar el token.',
        };
      } finally {
        clearTimeout(timeout);
      }
    }

    // Path 2 (Fallback for third-party / legacy secret integration): Google siteverify
    return verifyWithLegacySiteVerify(legacySecretKey, token, expectedAction);
  }

  app.get('/api/recaptcha/status', (_req, res) => {
    const { enterpriseApiKey, legacySecretKey } = resolveRecaptchaCredentials();
    const enterpriseConfigured = Boolean(enterpriseApiKey);
    const legacyConfigured = Boolean(legacySecretKey);
    res.json({
      projectId: RECAPTCHA_PROJECT_ID,
      siteKeyConfigured: Boolean(RECAPTCHA_SITE_KEY),
      serverAssessmentConfigured: enterpriseConfigured || legacyConfigured,
      verificationMode: enterpriseConfigured
        ? 'enterprise_create_assessment'
        : legacyConfigured
          ? 'legacy_siteverify'
          : 'unconfigured',
      minScore: RECAPTCHA_MIN_SCORE,
      endpointTemplate: `https://recaptchaenterprise.googleapis.com/v1/projects/${RECAPTCHA_PROJECT_ID}/assessments`,
    });
  });

  app.post('/api/recaptcha/assess', async (req, res) => {
    const rawAction = req.body?.expectedAction ?? req.body?.action ?? 'USER_ACTION';
    if (!isAllowedRecaptchaAction(rawAction)) {
      res.status(400).json({
        code: 'INVALID_ARGUMENT',
        message: 'Acción de reCAPTCHA no permitida. Usa LOGIN, submit, WEBHOOK_SIMULATE o USER_ACTION.',
      });
      return;
    }

    const token =
      typeof req.body?.token === 'string'
        ? req.body.token
        : typeof req.header('x-recaptcha-token') === 'string'
          ? req.header('x-recaptcha-token')
          : '';

    const { enterpriseApiKey, legacySecretKey } = resolveRecaptchaCredentials();
    const serverConfigured = Boolean(enterpriseApiKey || legacySecretKey);
    if (serverConfigured && !isValidRecaptchaTokenFormat(token)) {
      res.status(400).json({
        code: 'INVALID_ARGUMENT',
        message: 'Proporciona un token de reCAPTCHA válido.',
      });
      return;
    }

    const outcome = await verifyRecaptchaEnterpriseToken(token, rawAction);
    const httpStatus = outcome.allowed ? 200 : outcome.status === 'upstream_error' ? 502 : 403;
    res.status(httpStatus).json(outcome);
  });

  app.post('/api/vants/dispatch', async (req, res) => {
    const recaptchaToken = req.header('x-recaptcha-token');
    const recaptchaCheck = await verifyRecaptchaEnterpriseToken(recaptchaToken, 'submit');
    if (!recaptchaCheck.allowed) {
      res.status(recaptchaCheck.status === 'upstream_error' ? 502 : 403).json({
        code: 'RECAPTCHA_VERIFICATION_FAILED',
        message: recaptchaCheck.message,
      });
      return;
    }

    const organizationId =
      typeof req.body?.organizationId === 'string' && req.body.organizationId.trim()
        ? req.body.organizationId.trim().slice(0, 80)
        : 'vants_global_hq';
    const rawRole = typeof req.body?.userRole === 'string' ? req.body.userRole.trim() : 'head_coach';
    const userRole: VantsUserRole = ALLOWED_ROLES.includes(rawRole as VantsUserRole)
      ? (rawRole as VantsUserRole)
      : 'head_coach';
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';

    if (!prompt) {
      res.status(400).json({
        code: 'INVALID_ARGUMENT',
        message: 'Escribe una orden operativa en el campo prompt antes de despachar.',
      });
      return;
    }
    if (prompt.length > 2000) {
      res.status(400).json({
        code: 'INVALID_ARGUMENT',
        message: 'El prompt excede el límite permitido de 2,000 caracteres.',
      });
      return;
    }

    let safeContext: Record<string, unknown> | null = null;
    if (
      req.body?.contextData &&
      typeof req.body.contextData === 'object' &&
      !Array.isArray(req.body.contextData)
    ) {
      const serialized = JSON.stringify(req.body.contextData);
      if (serialized.length <= 10000) {
        safeContext = req.body.contextData as Record<string, unknown>;
      }
    }

    const rawPlatform =
      typeof req.body?.targetPlatform === 'string' ? req.body.targetPlatform.trim() : 'all';
    const targetPlatform: TargetPlatform =
      rawPlatform === 'web' || rawPlatform === 'android' || rawPlatform === 'desktop'
        ? rawPlatform
        : 'all';

    try {
      const result = await executeVantsOrchestration({
        organizationId,
        userRole,
        targetPlatform,
        prompt,
        contextData: safeContext,
      });
      res.json(result);
    } catch (error) {
      const formatted = formatApiError(error);
      res.status(formatted.status).json(formatted);
    }
  });

  app.post('/api/vants/webhooks/match-finished', async (req, res) => {
    const recaptchaToken = req.header('x-recaptcha-token');
    const recaptchaCheck = await verifyRecaptchaEnterpriseToken(recaptchaToken, 'WEBHOOK_SIMULATE');
    if (!recaptchaCheck.allowed) {
      res.status(recaptchaCheck.status === 'upstream_error' ? 502 : 403).json({
        code: 'RECAPTCHA_VERIFICATION_FAILED',
        message: recaptchaCheck.message,
      });
      return;
    }

    const rawProvider = typeof req.body?.provider === 'string' ? req.body.provider.trim() : 'riot';
    const provider: MatchEventProvider = ALLOWED_PROVIDERS.includes(rawProvider as MatchEventProvider)
      ? (rawProvider as MatchEventProvider)
      : 'riot';
    const gameTitle =
      typeof req.body?.gameTitle === 'string' && req.body.gameTitle.trim()
        ? req.body.gameTitle.trim().slice(0, 64)
        : 'Valorant';
    const tournament =
      typeof req.body?.tournament === 'string' && req.body.tournament.trim()
        ? req.body.tournament.trim().slice(0, 100)
        : 'VANTS Masters Playoffs LATAM';
    const region =
      typeof req.body?.region === 'string' && req.body.region.trim()
        ? req.body.region.trim().slice(0, 32)
        : 'LATAM';
    const mvpTag =
      typeof req.body?.mvpTag === 'string' && req.body.mvpTag.trim()
        ? req.body.mvpTag.trim().slice(0, 64)
        : '';
    const score =
      typeof req.body?.score === 'string' && req.body.score.trim()
        ? req.body.score.trim().slice(0, 32)
        : '2-0';

    if (!mvpTag) {
      res.status(400).json({
        code: 'INVALID_ARGUMENT',
        message: 'Indica el mvpTag del jugador destacado para procesar el webhook.',
      });
      return;
    }

    const prompt =
      `Webhook de partida finalizada (${provider.toUpperCase()} · ${gameTitle} · ${tournament}, marcador ${score}). ` +
      `Consulta la telemetría de ${mvpTag} en la región ${region} y genera un ScoutingReport estructurado recomendando próximos pasos.`;

    try {
      const execution = await executeVantsOrchestration({
        organizationId: 'vants_global_hq',
        userRole: 'automated_tournament_system',
        prompt,
        contextData: { provider, gameTitle, tournament, region, mvpTag, score },
      });
      res.json({
        event: { provider, gameTitle, tournament, region, mvpTag, score },
        execution,
      });
    } catch (error) {
      const formatted = formatApiError(error);
      res.status(formatted.status).json(formatted);
    }
  });

  app.get('/api/kits/nexus-os.zip', (_req, res) => {
    const entries = buildNexusOsZipEntries(DEFAULT_NEXUS_REPO_CONFIG);
    const zipBytes = buildZipBytes(entries);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="nexus-os-esports-ai-core.zip"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.send(Buffer.from(zipBytes));
  });

  app.get('/api/kits/clips.zip', (_req, res) => {
    const entries = buildClipPublisherZipEntries(DEFAULT_CLIP_PUBLISHER_CONFIG);
    const zipBytes = buildZipBytes(entries);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="vants-clipper-youtube-tiktok-kit.zip"'
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.send(Buffer.from(zipBytes));
  });

  app.get('/api/kits/vants-omni-sdk.zip', (_req, res) => {
    const entries = buildOmniSdkZipEntries(RECAPTCHA_PROJECT_ID);
    const zipBytes = buildZipBytes(entries);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="vants-core-omni-sdk-web-android-desktop.zip"'
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.send(Buffer.from(zipBytes));
  });

  app.get('/api/kits/vants-core-full-repo.zip', (_req, res) => {
    try {
      const entries = collectFullRepoZipEntries(__dirname);
      const zipBytes = buildZipBytes(entries);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="vants-core-full-repo.zip"'
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.send(Buffer.from(zipBytes));
    } catch {
      res.status(500).json({
        code: 'REPO_EXPORT_ERROR',
        message: 'No fue posible empaquetar el repositorio completo de VANTS Core.',
      });
    }
  });

  app.all('/api/*', (_req, res) => {
    res.status(404).json({
      code: 'API_ROUTE_NOT_FOUND',
      message: 'Ruta API no encontrada en el servidor de VANTS Core.',
    });
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Firebase AI Logic Studio escuchando en http://localhost:${PORT}`);
  });
}

startServer();
