/**
 * VantsModelGateway — punto único de acceso al modelo de IA.
 *
 * Toda interacción con el modelo pasa por aquí: clasificación del orquestador,
 * ejecución especializada de agentes y salida estructurada validada. Cambiar el
 * proveedor (hoy Firebase AI Logic / Gemini; mañana otro) no reescribe agentes:
 * solo se implementa de nuevo ModelGateway.
 */
import {
  getAI,
  getGenerativeModel,
  GoogleAIBackend,
  Schema,
} from 'firebase/ai';
import { app } from '../firebase';
import type { VantsSchemaSpec } from './schemas';

export interface ModelRequest {
  systemPrompt: string;
  input: unknown;
  outputSchema: VantsSchemaSpec;
  maxOutputTokens?: number;
}

export interface ModelUsage {
  inputTokens: number | null;
  outputTokens: number | null;
  model: string;
  elapsedMs: number;
}

export interface ModelResponse<T> extends ModelUsage {
  output: T;
}

export interface ModelGateway {
  generate<T>(request: ModelRequest): Promise<ModelResponse<T>>;
}

/* ── Conversión de esquema neutral → Firebase AI Logic Schema ─────────────── */

function collectOptionalKeys(spec: VantsSchemaSpec): string[] {
  return Object.entries(spec.properties ?? {})
    .filter(([, child]) => child.optional)
    .map(([key]) => key);
}

export function toFirebaseSchema(spec: VantsSchemaSpec): Schema {
  switch (spec.type) {
    case 'object': {
      const properties: Record<string, Schema> = {};
      for (const [key, child] of Object.entries(spec.properties ?? {})) {
        properties[key] = toFirebaseSchema(child);
      }
      const optionalProperties = collectOptionalKeys(spec);
      return Schema.object({
        properties,
        ...(optionalProperties.length > 0 ? { optionalProperties } : {}),
      });
    }
    case 'array':
      return Schema.array({ items: toFirebaseSchema(spec.items ?? { type: 'string' }) });
    case 'enum':
      return Schema.enumString({ enum: spec.enum ?? [] });
    case 'number':
      return Schema.number(spec.description ? { description: spec.description } : undefined);
    case 'integer':
      return Schema.integer(spec.description ? { description: spec.description } : undefined);
    case 'boolean':
      return Schema.boolean();
    case 'string':
    default:
      return Schema.string(spec.description ? { description: spec.description } : undefined);
  }
}

/* ── Cadena de respaldo de modelos ─────────────────────────────────────────── */

export const MODEL_FALLBACK_CHAIN = [
  'gemini-3.1-flash-lite',
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
] as const;

type ChainModel = (typeof MODEL_FALLBACK_CHAIN)[number];

function classifyModelError(error: unknown): 'unavailable' | 'transient' | 'fatal' {
  const msg = error instanceof Error ? error.message : String(error);
  if (msg.includes('404') || msg.includes('NOT_FOUND') || msg.includes('no longer available')) {
    return 'unavailable';
  }
  if (
    msg.includes('500') ||
    msg.includes('503') ||
    msg.includes('429') ||
    msg.includes('high demand') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('overloaded')
  ) {
    return 'transient';
  }
  return 'fatal';
}

async function runWithFallback<T>(
  runner: (modelName: ChainModel) => Promise<T>
): Promise<{ result: T; modelUsed: ChainModel }> {
  let lastError: unknown;
  for (let i = 0; i < MODEL_FALLBACK_CHAIN.length; i++) {
    const modelName = MODEL_FALLBACK_CHAIN[i];
    for (let attempt = 0; attempt <= 1; attempt++) {
      try {
        return { result: await runner(modelName), modelUsed: modelName };
      } catch (error) {
        lastError = error;
        const kind = classifyModelError(error);
        if (kind === 'unavailable') break;
        if (kind === 'transient' && attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 650));
          continue;
        }
        if (kind === 'transient' && i < MODEL_FALLBACK_CHAIN.length - 1) break;
        throw error;
      }
    }
  }
  throw lastError;
}

/* ── Adaptador Firebase AI Logic (cliente) ────────────────────────────────── */

interface FirebaseAiUsageShape {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  totalTokenCount?: number;
}

interface FirebaseAiResponseLike {
  text?: string;
  usageMetadata?: FirebaseAiUsageShape;
}

function extractUsage(response: FirebaseAiResponseLike): { inputTokens: number | null; outputTokens: number | null } {
  const usage = response.usageMetadata;
  if (!usage || typeof usage !== 'object') {
    return { inputTokens: null, outputTokens: null };
  }
  const total = typeof usage.totalTokenCount === 'number' ? usage.totalTokenCount : null;
  const output = typeof usage.candidatesTokenCount === 'number' ? usage.candidatesTokenCount : null;
  if (total === null) return { inputTokens: null, outputTokens: null };
  const input = typeof usage.promptTokenCount === 'number' ? usage.promptTokenCount : total - (output ?? 0);
  return { inputTokens: input, outputTokens: output };
}

export class FirebaseAiLogicModelGateway implements ModelGateway {
  private aiInstance: ReturnType<typeof getAI> | null = null;

  private getAiClient() {
    if (!this.aiInstance) {
      this.aiInstance = getAI(app, { backend: new GoogleAIBackend() });
    }
    return this.aiInstance;
  }

  async generate<T>(request: ModelRequest): Promise<ModelResponse<T>> {
    const start = Date.now();
    const ai = this.getAiClient();
    const schema = toFirebaseSchema(request.outputSchema);
    const prompt =
      typeof request.input === 'string'
        ? request.input
        : JSON.stringify(request.input);

    const { result, modelUsed } = await runWithFallback(async (modelName) => {
      const model = getGenerativeModel(ai, {
        model: modelName,
        systemInstruction: request.systemPrompt,
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: schema,
          ...(request.maxOutputTokens ? { maxOutputTokens: request.maxOutputTokens } : {}),
        },
      });
      return model.generateContent(prompt);
    });

    const response = result.response as unknown as FirebaseAiResponseLike;
    const rawText = (response.text ?? '{}').trim();
    let output: T;
    try {
      output = JSON.parse(rawText) as T;
    } catch {
      throw new Error('La respuesta del modelo no es JSON válido para el esquema solicitado.');
    }
    const usage = extractUsage(response);
    return { output, ...usage, model: modelUsed, elapsedMs: Date.now() - start };
  }
}

/** Gateway de prueba: respuestas enlatadas por detección de prompt. */
export class MockModelGateway implements ModelGateway {
  public calls = 0;
  public failNext = 0;

  constructor(
    private readonly responder: (request: ModelRequest) => unknown,
    private readonly usage: { inputTokens: number; outputTokens: number } = {
      inputTokens: 120,
      outputTokens: 220,
    }
  ) {}

  async generate<T>(request: ModelRequest): Promise<ModelResponse<T>> {
    this.calls += 1;
    if (this.failNext > 0) {
      this.failNext -= 1;
      throw new Error('503 overloaded');
    }
    await new Promise((resolve) => setTimeout(resolve, 1));
    return {
      output: this.responder(request) as T,
      inputTokens: this.usage.inputTokens,
      outputTokens: this.usage.outputTokens,
      model: 'mock-model',
      elapsedMs: 5,
    };
  }
}
