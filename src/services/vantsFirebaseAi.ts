import {
  getAI,
  getGenerativeModel,
  GoogleAIBackend,
  Schema,
  type FunctionDeclarationsTool,
  type Part,
} from 'firebase/ai';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { app, firebaseConfig } from '../firebase';
import type {
  AgentDomain,
  OrchestratorDecision,
  ScoutingReport,
  TargetPlatform,
  TaskRequest,
  VantsExecutionResult,
  VantsToolTrace,
} from '../types/vantsCore';
import {
  calculateSponsorRoi,
  fetchPlayerTelemetry,
  normalizeScoutingReport,
  publishDiscordAlert,
} from '../utils/vantsCoreEngine';
import {
  benchmarkCompetitors,
  inspectPlatformBlueprint,
  simulateMatchupPlan,
} from '../utils/vantsOmniEngine';

declare global {
  interface Window {
    grecaptcha?: {
      enterprise?: {
        ready: (callback: () => void) => void;
        execute: (siteKey: string, options: { action: string }) => Promise<string>;
      };
    };
  }
}

export interface AppCheckReadiness {
  initialized: boolean;
  siteKeyConfigured: boolean;
  provider: 'ReCaptchaEnterpriseProvider';
  note: string;
}

export interface RecaptchaActionResult {
  executed: boolean;
  action: string;
  hasToken: boolean;
  token: string | null;
}

let appCheckInitialized = false;

export function getRecaptchaEnterpriseSiteKey(): string {
  return (
    (import.meta.env.VITE_RECAPTCHA_SITE_KEY as string | undefined)?.trim() ||
    firebaseConfig.recaptchaSiteKey?.trim() ||
    ''
  );
}

/**
 * Inicializa Firebase App Check de forma segura usando únicamente la clave pública
 * reCAPTCHA Enterprise (VITE_RECAPTCHA_SITE_KEY o firebaseConfig.recaptchaSiteKey).
 * Nunca expone claves privadas de Riot API ni webhooks de Discord en el cliente.
 */
export function ensureVantsAppCheck(): AppCheckReadiness {
  const siteKey = getRecaptchaEnterpriseSiteKey();

  if (!siteKey) {
    return {
      initialized: false,
      siteKeyConfigured: false,
      provider: 'ReCaptchaEnterpriseProvider',
      note: 'Configura VITE_RECAPTCHA_SITE_KEY (clave pública reCAPTCHA Enterprise) para activar la atestación de App Check en producción.',
    };
  }

  if (!appCheckInitialized && typeof window !== 'undefined') {
    try {
      initializeAppCheck(app, {
        provider: new ReCaptchaEnterpriseProvider(siteKey),
        isTokenAutoRefreshEnabled: true,
      });
      appCheckInitialized = true;
    } catch {
      return {
        initialized: false,
        siteKeyConfigured: true,
        provider: 'ReCaptchaEnterpriseProvider',
        note: 'Clave pública reCAPTCHA Enterprise detectada; App Check quedará listo en cuanto el dominio esté autorizado en Firebase Console.',
      };
    }
  }

  return {
    initialized: appCheckInitialized,
    siteKeyConfigured: true,
    provider: 'ReCaptchaEnterpriseProvider',
    note: 'Firebase App Check activo con reCAPTCHA Enterprise y actualización automática de tokens.',
  };
}

/**
 * Ejecuta una evaluación de reCAPTCHA Enterprise para una acción específica (LOGIN o envío
 * de formularios) devolviendo el token sin bloquear la aplicación si el script no carga.
 */
export async function executeRecaptchaAction(
  action: 'LOGIN' | 'submit' | 'WEBHOOK_SIMULATE'
): Promise<RecaptchaActionResult> {
  const siteKey = getRecaptchaEnterpriseSiteKey();
  if (!siteKey || typeof window === 'undefined' || !window.grecaptcha?.enterprise) {
    return { executed: false, action, hasToken: false, token: null };
  }

  const enterprise = window.grecaptcha.enterprise;
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      resolve({ executed: false, action, hasToken: false, token: null });
    }, 1500);

    try {
      enterprise.ready(async () => {
        try {
          const token = await enterprise.execute(siteKey, { action });
          window.clearTimeout(timer);
          const validToken = typeof token === 'string' && token.length > 0 ? token : null;
          resolve({
            executed: true,
            action,
            hasToken: Boolean(validToken),
            token: validToken,
          });
        } catch {
          window.clearTimeout(timer);
          resolve({ executed: false, action, hasToken: false, token: null });
        }
      });
    } catch {
      window.clearTimeout(timer);
      resolve({ executed: false, action, hasToken: false, token: null });
    }
  });
}

export async function executeRecaptchaLoginCheck(): Promise<RecaptchaActionResult> {
  return executeRecaptchaAction('LOGIN');
}

export interface RecaptchaServerStatus {
  projectId: string;
  siteKeyConfigured: boolean;
  serverAssessmentConfigured: boolean;
  minScore: number;
  endpointTemplate: string;
}

export interface RecaptchaServerAssessment {
  status: 'verified' | 'rejected' | 'unconfigured' | 'upstream_error';
  allowed: boolean;
  projectId: string;
  minScore: number;
  message: string;
}

export async function fetchRecaptchaServerStatus(): Promise<RecaptchaServerStatus | null> {
  try {
    const res = await fetch('/api/recaptcha/status');
    if (!res.ok) return null;
    return (await res.json()) as RecaptchaServerStatus;
  } catch {
    return null;
  }
}

export async function assessRecaptchaTokenOnServer(
  token: string,
  expectedAction: 'LOGIN' | 'submit' | 'WEBHOOK_SIMULATE'
): Promise<RecaptchaServerAssessment | null> {
  try {
    const res = await fetch('/api/recaptcha/assess', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Recaptcha-Token': token,
      },
      body: JSON.stringify({ token, expectedAction }),
    });
    return (await res.json()) as RecaptchaServerAssessment;
  } catch {
    return null;
  }
}

const ORCHESTRATOR_DECISION_SCHEMA = Schema.object({
  properties: {
    targetAgent: Schema.enumString({
      enum: ['scouting', 'sponsorship', 'community'],
      description: 'Dominio exacto que debe resolver la solicitud.',
    }),
    priority: Schema.integer({
      description: 'Prioridad operativa del 1 (baja) al 5 (crítica).',
    }),
    reasoning: Schema.string({
      description: 'Motivo técnico breve de la asignación.',
    }),
  },
});

const SCOUTING_REPORT_SCHEMA = Schema.object({
  properties: {
    playerTag: Schema.string(),
    gameTitle: Schema.string(),
    region: Schema.string(),
    performanceScore: Schema.number({
      description: 'Puntaje de rendimiento normalizado de 0 a 100.',
    }),
    strengths: Schema.array({ items: Schema.string() }),
    riskFactors: Schema.array({ items: Schema.string() }),
    recommendation: Schema.string(),
  },
});

const SCOUT_TOOL: FunctionDeclarationsTool = {
  functionDeclarations: [
    {
      name: 'fetchPlayerTelemetry',
      description: 'Obtiene telemetría oficial reciente de un jugador por playerTag, gameTitle y region.',
      parameters: Schema.object({
        properties: {
          playerTag: Schema.string({ description: 'Ej. ViperX#LATAM' }),
          gameTitle: Schema.string({ description: 'Ej. Valorant' }),
          region: Schema.string({ description: 'Ej. LATAM' }),
        },
      }),
    },
  ],
};

const SPONSOR_TOOL: FunctionDeclarationsTool = {
  functionDeclarations: [
    {
      name: 'calculateSponsorRoi',
      description: 'Calcula bloques de 30s, impresiones equivalentes y valor mediático estimado (EMV) en USD.',
      parameters: Schema.object({
        properties: {
          brandName: Schema.string(),
          logoScreenSeconds: Schema.integer(),
          avgConcurrentViewers: Schema.integer(),
          cpmUsd: Schema.number(),
        },
        optionalProperties: ['cpmUsd'],
      }),
    },
  ],
};

const COMMUNITY_TOOL: FunctionDeclarationsTool = {
  functionDeclarations: [
    {
      name: 'publishDiscordAlert',
      description: 'Prepara y simula una alerta operativa para un canal de Discord (nunca expone webhooks en frontend).',
      parameters: Schema.object({
        properties: {
          channel: Schema.string(),
          message: Schema.string(),
        },
      }),
    },
  ],
};

const FIREBASE_AI_FALLBACK_MODELS = [
  'gemini-3.1-flash-lite',
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
] as const;

type FirebaseAiModelName = (typeof FIREBASE_AI_FALLBACK_MODELS)[number];

const ROUTER_WITH_PARAMS_SCHEMA = Schema.object({
  properties: {
    targetAgent: Schema.enumString({
      enum: [
        'scouting',
        'sponsorship',
        'community',
        'tactics',
        'platform_ops',
        'competitive_intel',
      ],
      description: 'Dominio exacto que debe resolver la solicitud.',
    }),
    priority: Schema.integer({
      description: 'Prioridad operativa del 1 (baja) al 5 (crítica).',
    }),
    reasoning: Schema.string({
      description: 'Motivo técnico breve de la asignación.',
    }),
    playerTag: Schema.string(),
    gameTitle: Schema.string(),
    region: Schema.string(),
    mapOrMode: Schema.string(),
    opponentStyle: Schema.string(),
    focusArea: Schema.string(),
    vertical: Schema.string(),
    primaryCompetitor: Schema.string(),
  },
  optionalProperties: [
    'playerTag',
    'gameTitle',
    'region',
    'mapOrMode',
    'opponentStyle',
    'focusArea',
    'vertical',
    'primaryCompetitor',
  ],
});

async function runWithModelFallback<T>(
  runner: (modelName: FirebaseAiModelName) => Promise<T>
): Promise<{ result: T; modelUsed: FirebaseAiModelName }> {
  let lastError: unknown;
  for (let i = 0; i < FIREBASE_AI_FALLBACK_MODELS.length; i++) {
    const modelName = FIREBASE_AI_FALLBACK_MODELS[i];
    for (let attempt = 0; attempt <= 1; attempt++) {
      try {
        const result = await runner(modelName);
        return { result, modelUsed: modelName };
      } catch (error) {
        lastError = error;
        const msg = error instanceof Error ? error.message : String(error);
        const isModelUnavailable =
          msg.includes('404') ||
          msg.includes('NOT_FOUND') ||
          msg.includes('no longer available');
        const isTransient =
          msg.includes('500') ||
          msg.includes('503') ||
          msg.includes('429') ||
          msg.includes('high demand') ||
          msg.includes('UNAVAILABLE') ||
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('overloaded');

        if (isModelUnavailable) {
          break; // Immediately move to next model in fallback chain
        }
        if (isTransient && attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 650));
          continue;
        }
        if (isTransient && i < FIREBASE_AI_FALLBACK_MODELS.length - 1) {
          break; // Try next model in fallback chain
        }
        throw error;
      }
    }
  }
  throw lastError;
}

/**
 * Capa 2 + Capa 3 (Firebase Native):
 * Orquestador multi-agente directamente sobre Firebase AI Logic SDK (GoogleAIBackend).
 */
export class VantsFirebaseAiOrchestrator {
  private aiInstance: ReturnType<typeof getAI> | null = null;

  private getAiClient() {
    if (!this.aiInstance) {
      this.aiInstance = getAI(app, { backend: new GoogleAIBackend() });
    }
    return this.aiInstance;
  }

  private async routeRequestWithParams(request: TaskRequest): Promise<{
    decision: OrchestratorDecision;
    extracted: {
      playerTag?: string;
      gameTitle?: string;
      region?: string;
      mapOrMode?: string;
      opponentStyle?: string;
      focusArea?: string;
      vertical?: string;
      primaryCompetitor?: string;
    };
    modelUsed: FirebaseAiModelName;
  }> {
    const ai = this.getAiClient();
    const { result, modelUsed } = await runWithModelFallback(async (modelName) => {
      const routerModel = getGenerativeModel(ai, {
        model: modelName,
        systemInstruction:
          'Eres VantsOrchestrator, enrutador central de VANTS Core (esports y gaming multiplataforma Web, Android y Escritorio). ' +
          "Clasifica cada solicitud en exactamente un dominio: 'scouting', 'sponsorship', 'community', 'tactics', 'platform_ops' o 'competitive_intel', " +
          'asigna prioridad 1 a 5, explica brevemente el motivo técnico en español y extrae los parámetros de herramienta si aparecen.',
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: ROUTER_WITH_PARAMS_SCHEMA,
        },
      });
      return routerModel.generateContent(
        `Organización: ${request.organizationId}\nRol: ${request.userRole}\nPlataforma: ${request.targetPlatform ?? 'all'}\nSolicitud: ${request.prompt}`
      );
    });

    const parsed = JSON.parse(result.response.text()) as Partial<OrchestratorDecision> & {
      playerTag?: string;
      gameTitle?: string;
      region?: string;
      mapOrMode?: string;
      opponentStyle?: string;
      focusArea?: string;
      vertical?: string;
      primaryCompetitor?: string;
    };
    const VALID_AGENTS = new Set<AgentDomain>([
      'scouting',
      'sponsorship',
      'community',
      'tactics',
      'platform_ops',
      'competitive_intel',
    ]);
    const targetAgent: AgentDomain =
      parsed.targetAgent && VALID_AGENTS.has(parsed.targetAgent) ? parsed.targetAgent : 'scouting';

    return {
      decision: {
        targetAgent,
        priority: Math.max(1, Math.min(5, Math.round(Number(parsed.priority) || 3))),
        reasoning:
          typeof parsed.reasoning === 'string' && parsed.reasoning.trim()
            ? parsed.reasoning.trim()
            : 'Clasificado automáticamente por VantsOrchestrator.',
      },
      extracted: {
        playerTag: parsed.playerTag?.trim() || undefined,
        gameTitle: parsed.gameTitle?.trim() || undefined,
        region: parsed.region?.trim() || undefined,
        mapOrMode: parsed.mapOrMode?.trim() || undefined,
        opponentStyle: parsed.opponentStyle?.trim() || undefined,
        focusArea: parsed.focusArea?.trim() || undefined,
        vertical: parsed.vertical?.trim() || undefined,
        primaryCompetitor: parsed.primaryCompetitor?.trim() || undefined,
      },
      modelUsed,
    };
  }

  async routeRequest(request: TaskRequest): Promise<OrchestratorDecision> {
    const { decision } = await this.routeRequestWithParams(request);
    return decision;
  }

  async execute(request: TaskRequest): Promise<VantsExecutionResult> {
    ensureVantsAppCheck();
    const start = Date.now();
    const { decision, extracted } = await this.routeRequestWithParams(request);
    const contextJson = request.contextData ? JSON.stringify(request.contextData) : 'Ninguno';
    const fullPrompt = `${request.prompt}\nPlataforma objetivo: ${request.targetPlatform ?? 'all'}\nContexto adicional: ${contextJson}`;

    if (decision.targetAgent === 'scouting') {
      return this.runScoutAgent(decision, fullPrompt, extracted, request.contextData, start);
    }
    if (decision.targetAgent === 'sponsorship') {
      return this.runSponsorAgent(decision, fullPrompt, start);
    }
    if (decision.targetAgent === 'tactics') {
      return this.runTacticsAgent(decision, fullPrompt, extracted, request.contextData, start);
    }
    if (decision.targetAgent === 'platform_ops') {
      return this.runPlatformOpsAgent(
        decision,
        fullPrompt,
        request.targetPlatform ?? 'all',
        extracted,
        request.contextData,
        start
      );
    }
    if (decision.targetAgent === 'competitive_intel') {
      return this.runIntelAgent(decision, fullPrompt, extracted, request.contextData, start);
    }
    return this.runCommunityAgent(decision, fullPrompt, start);
  }

  private async runScoutAgent(
    decision: OrchestratorDecision,
    prompt: string,
    extracted: { playerTag?: string; gameTitle?: string; region?: string },
    contextData: Record<string, unknown> | undefined,
    start: number
  ): Promise<VantsExecutionResult> {
    const ai = this.getAiClient();
    const playerTag =
      extracted.playerTag ||
      (typeof contextData?.playerTag === 'string' && contextData.playerTag) ||
      (typeof contextData?.mvpTag === 'string' && contextData.mvpTag) ||
      'ViperX#LATAM';
    const gameTitle =
      extracted.gameTitle ||
      (typeof contextData?.gameTitle === 'string' && contextData.gameTitle) ||
      'Valorant';
    const region =
      extracted.region ||
      (typeof contextData?.region === 'string' && contextData.region) ||
      'LATAM';

    const telemetry = fetchPlayerTelemetry(playerTag, gameTitle, region);
    const trace: VantsToolTrace[] = [
      {
        name: 'fetchPlayerTelemetry',
        args: { playerTag, gameTitle, region },
        result: telemetry,
      },
    ];

    const { result: structuredRes, modelUsed } = await runWithModelFallback(async (modelName) => {
      const structuredModel = getGenerativeModel(ai, {
        model: modelName,
        systemInstruction:
          'Eres ScoutAgent. Con la telemetría proporcionada, devuelve un ScoutingReport JSON estricto en español.',
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: SCOUTING_REPORT_SCHEMA,
        },
      });
      return structuredModel.generateContent(
        `Solicitud: ${prompt}\nTelemetría verificada: ${JSON.stringify(telemetry)}`
      );
    });

    const parsedReport = JSON.parse(structuredRes.response.text()) as Partial<ScoutingReport>;
    const scoutingReport = normalizeScoutingReport(parsedReport, {
      playerTag: telemetry.playerTag,
      gameTitle: telemetry.gameTitle,
      region: telemetry.region,
    });

    return {
      decision,
      agentName: 'ScoutAgent',
      modelUsed: `${modelUsed} (Firebase AI Logic)`,
      status: 'pending_approval',
      toolTrace: trace,
      scoutingReport,
      responseText: `Evaluación de ${scoutingReport.playerTag} (${scoutingReport.gameTitle} · ${scoutingReport.region}) — Puntaje ${scoutingReport.performanceScore}/100. Recomendación: ${scoutingReport.recommendation}.`,
      elapsedMs: Date.now() - start,
      engineMode: 'firebase_ai_logic',
    };
  }

  private async runSponsorAgent(
    decision: OrchestratorDecision,
    prompt: string,
    start: number
  ): Promise<VantsExecutionResult> {
    const ai = this.getAiClient();
    const { result, modelUsed } = await runWithModelFallback(async (modelName) => {
      const model = getGenerativeModel(ai, {
        model: modelName,
        systemInstruction:
          'Eres SponsorAgent de VANTS Core. Usa calculateSponsorRoi y redacta un resumen ejecutivo para marcas en español.',
        tools: [SPONSOR_TOOL],
      });

      const chat = model.startChat();
      const turn1 = await chat.sendMessage(prompt);
      const calls = turn1.response.functionCalls() ?? [];
      const trace: VantsToolTrace[] = [];
      let sponsorRoi;

      let responseText = turn1.response.text();
      if (calls.length > 0) {
        const responseParts: Part[] = [];
        for (const call of calls) {
          const args = (call.args ?? {}) as Record<string, unknown>;
          sponsorRoi = calculateSponsorRoi(
            String(args.brandName ?? 'Marca Patrocinadora'),
            Number(args.logoScreenSeconds) || 600,
            Number(args.avgConcurrentViewers) || 15000,
            args.cpmUsd !== undefined ? Number(args.cpmUsd) : 18
          );
          trace.push({ name: 'calculateSponsorRoi', args, result: sponsorRoi });
          responseParts.push({
            type: 'functionResponse',
            functionResponse: {
              name: 'calculateSponsorRoi',
              response: sponsorRoi as unknown as Record<string, unknown>,
            },
          });
        }
        const turn2 = await chat.sendMessage(responseParts);
        responseText = turn2.response.text();
      }
      return { trace, sponsorRoi, responseText };
    });

    return {
      decision,
      agentName: 'SponsorAgent',
      modelUsed: `${modelUsed} (Firebase AI Logic)`,
      status: 'pending_approval',
      toolTrace: result.trace,
      sponsorRoi: result.sponsorRoi,
      responseText: result.responseText,
      elapsedMs: Date.now() - start,
      engineMode: 'firebase_ai_logic',
    };
  }

  private async runCommunityAgent(
    decision: OrchestratorDecision,
    prompt: string,
    start: number
  ): Promise<VantsExecutionResult> {
    const ai = this.getAiClient();
    const { result, modelUsed } = await runWithModelFallback(async (modelName) => {
      const model = getGenerativeModel(ai, {
        model: modelName,
        systemInstruction:
          'Eres CommunityAgent de VANTS Core. Redacta comunicados multilingües de alto impacto y prepara payloads usando publishDiscordAlert.',
        tools: [COMMUNITY_TOOL],
      });

      const chat = model.startChat();
      const turn1 = await chat.sendMessage(prompt);
      const calls = turn1.response.functionCalls() ?? [];
      const trace: VantsToolTrace[] = [];
      let discordAlert;

      let responseText = turn1.response.text();
      if (calls.length > 0) {
        const responseParts: Part[] = [];
        for (const call of calls) {
          const args = (call.args ?? {}) as Record<string, unknown>;
          discordAlert = publishDiscordAlert(
            String(args.channel ?? 'anuncios-oficiales'),
            String(args.message ?? '')
          );
          trace.push({ name: 'publishDiscordAlert', args, result: discordAlert });
          responseParts.push({
            type: 'functionResponse',
            functionResponse: {
              name: 'publishDiscordAlert',
              response: discordAlert as unknown as Record<string, unknown>,
            },
          });
        }
        const turn2 = await chat.sendMessage(responseParts);
        responseText = turn2.response.text();
      }
      return { trace, discordAlert, responseText };
    });

    return {
      decision,
      agentName: 'CommunityAgent',
      modelUsed: `${modelUsed} (Firebase AI Logic)`,
      status: 'pending_approval',
      toolTrace: result.trace,
      discordAlert: result.discordAlert,
      responseText: result.responseText,
      elapsedMs: Date.now() - start,
      engineMode: 'firebase_ai_logic',
    };
  }

  private async runTacticsAgent(
    decision: OrchestratorDecision,
    prompt: string,
    extracted: { gameTitle?: string; mapOrMode?: string; opponentStyle?: string; region?: string },
    contextData: Record<string, unknown> | undefined,
    start: number
  ): Promise<VantsExecutionResult> {
    const ai = this.getAiClient();
    const gameTitle =
      extracted.gameTitle ||
      (typeof contextData?.gameTitle === 'string' && contextData.gameTitle) ||
      'Valorant';
    const mapOrMode =
      extracted.mapOrMode ||
      (typeof contextData?.mapOrMode === 'string' && contextData.mapOrMode) ||
      'Ascent / Bo3';
    const opponentStyle =
      extracted.opponentStyle ||
      (typeof contextData?.opponentStyle === 'string' && contextData.opponentStyle) ||
      'Agresión temprana';
    const region =
      extracted.region ||
      (typeof contextData?.region === 'string' && contextData.region) ||
      'LATAM';

    const tacticalPlan = simulateMatchupPlan(gameTitle, mapOrMode, opponentStyle, region);
    const { result, modelUsed } = await runWithModelFallback(async (modelName) => {
      const model = getGenerativeModel(ai, {
        model: modelName,
        systemInstruction:
          'Eres TacticsAgent de VANTS Core. Redacta un plan táctico y de draft claro en español basado en simulateMatchupPlan.',
      });
      return model.generateContent(
        `Solicitud: ${prompt}\nDatos tácticos: ${JSON.stringify(tacticalPlan)}`
      );
    });

    return {
      decision,
      agentName: 'TacticsAgent',
      modelUsed: `${modelUsed} (Firebase AI Logic)`,
      status: 'pending_approval',
      toolTrace: [
        {
          name: 'simulateMatchupPlan',
          args: { gameTitle, mapOrMode, opponentStyle, region },
          result: tacticalPlan,
        },
      ],
      tacticalPlan,
      responseText: result.response.text(),
      elapsedMs: Date.now() - start,
      engineMode: 'firebase_ai_logic',
    };
  }

  private async runPlatformOpsAgent(
    decision: OrchestratorDecision,
    prompt: string,
    targetPlatform: TargetPlatform,
    extracted: { focusArea?: string },
    contextData: Record<string, unknown> | undefined,
    start: number
  ): Promise<VantsExecutionResult> {
    const ai = this.getAiClient();
    const focusArea =
      extracted.focusArea ||
      (typeof contextData?.focusArea === 'string' && contextData.focusArea) ||
      'Sincronización Web, Android y Escritorio';
    const platformBlueprint = inspectPlatformBlueprint(targetPlatform, focusArea);

    const { result, modelUsed } = await runWithModelFallback(async (modelName) => {
      const model = getGenerativeModel(ai, {
        model: modelName,
        systemInstruction:
          'Eres PlatformOpsAgent de VANTS Core. Entrega un plan técnico concreto en español para Web, Android y Escritorio.',
      });
      return model.generateContent(
        `Solicitud: ${prompt}\nBlueprint: ${JSON.stringify(platformBlueprint)}`
      );
    });

    return {
      decision,
      agentName: 'PlatformOpsAgent',
      modelUsed: `${modelUsed} (Firebase AI Logic)`,
      status: 'pending_approval',
      toolTrace: [
        {
          name: 'inspectPlatformBlueprint',
          args: { platform: targetPlatform, focusArea },
          result: platformBlueprint,
        },
      ],
      platformBlueprint,
      responseText: result.response.text(),
      elapsedMs: Date.now() - start,
      engineMode: 'firebase_ai_logic',
    };
  }

  private async runIntelAgent(
    decision: OrchestratorDecision,
    prompt: string,
    extracted: { vertical?: string; primaryCompetitor?: string },
    contextData: Record<string, unknown> | undefined,
    start: number
  ): Promise<VantsExecutionResult> {
    const ai = this.getAiClient();
    const vertical =
      extracted.vertical ||
      (typeof contextData?.vertical === 'string' && contextData.vertical) ||
      'Organizaciones de Esports y Torneos';
    const primaryCompetitor =
      extracted.primaryCompetitor ||
      (typeof contextData?.primaryCompetitor === 'string' && contextData.primaryCompetitor) ||
      'Blitz / Mobalytics / Faceit';
    const competitiveBenchmark = benchmarkCompetitors(vertical, primaryCompetitor);

    const { result, modelUsed } = await runWithModelFallback(async (modelName) => {
      const model = getGenerativeModel(ai, {
        model: modelName,
        systemInstruction:
          'Eres IntelAgent de VANTS Core. Entrega una estrategia ejecutiva en español para superar a los competidores gaming y esports.',
      });
      return model.generateContent(
        `Solicitud: ${prompt}\nBenchmark: ${JSON.stringify(competitiveBenchmark)}`
      );
    });

    return {
      decision,
      agentName: 'IntelAgent',
      modelUsed: `${modelUsed} (Firebase AI Logic)`,
      status: 'pending_approval',
      toolTrace: [
        {
          name: 'benchmarkCompetitors',
          args: { vertical, primaryCompetitor },
          result: competitiveBenchmark,
        },
      ],
      competitiveBenchmark,
      responseText: result.response.text(),
      elapsedMs: Date.now() - start,
      engineMode: 'firebase_ai_logic',
    };
  }
}

export const vantsFirebaseAiOrchestrator = new VantsFirebaseAiOrchestrator();
