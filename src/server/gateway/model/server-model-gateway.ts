/**
 * Server-side ModelGateway para VANTS AI Gateway (PR-1).
 * En Preview usa MockServerModelGateway por defecto (coste $0, determinista y seguro).
 */
import { GoogleGenAI } from '@google/genai';
import type { ModelGateway, ModelRequest, ModelResponse } from '../../../core/model-gateway';

export class MockServerModelGateway implements ModelGateway {
  async generate<T>(request: ModelRequest): Promise<ModelResponse<T>> {
    const started = Date.now();
    // Provoca fallback determinista limpio del VantsOrchestrator/TaskPlanner sin llamadas externas.
    const err = new Error('MOCK_PROVIDER_DETERMINISTIC_FALLBACK');
    void request;
    void started;
    throw err;
  }
}

export class GeminiServerModelGateway implements ModelGateway {
  private readonly ai: GoogleGenAI;
  private readonly modelName: string;

  constructor(apiKey: string, modelName = 'gemini-flash-lite-latest') {
    this.ai = new GoogleGenAI({ apiKey });
    this.modelName = modelName;
  }

  async generate<T>(request: ModelRequest): Promise<ModelResponse<T>> {
    const started = Date.now();
    const res = await this.ai.models.generateContent({
      model: this.modelName,
      contents: typeof request.input === 'string' ? request.input : JSON.stringify(request.input),
      config: {
        systemInstruction: request.systemPrompt,
        responseMimeType: 'application/json',
        maxOutputTokens: request.maxOutputTokens ?? 1024,
      },
    });
    const text = res.text ?? '{}';
    const output = JSON.parse(text) as T;
    return {
      output,
      inputTokens: res.usageMetadata?.promptTokenCount ?? null,
      outputTokens: res.usageMetadata?.candidatesTokenCount ?? null,
      model: this.modelName,
      elapsedMs: Date.now() - started,
    };
  }
}

export function createServerModelGateway(provider: 'mock' | 'gemini', env: NodeJS.ProcessEnv = process.env): ModelGateway {
  if (provider === 'gemini' && env.GEMINI_API_KEY) {
    return new GeminiServerModelGateway(
      env.GEMINI_API_KEY,
      env.GEMINI_MODEL || env.GATEWAY_GEMINI_MODEL || 'gemini-flash-lite-latest',
    );
  }
  return new MockServerModelGateway();
}
