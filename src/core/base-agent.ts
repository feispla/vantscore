/**
 * BaseAgent — contrato común de ejecución para los seis agentes.
 *
 * Flujo por agente: preparar herramientas autorizadas (determinístico) → pedir
 * salida estructurada al ModelGateway → validar y construir AgentResult con
 * evidencias, acciones propuestas y confianza. Si el modelo no está disponible,
 * el agente degrada a síntesis determinística en lugar de romper la misión.
 */
import type {
  AgentContext,
  AgentEvidence,
  AgentId,
  AgentResult,
  AgentToolTraceEntry,
  ProposedAction,
} from './contracts';
import { clampConfidence } from './contracts';
import { AGENT_SYSTEM_PROMPTS } from './prompts';
import { agentOutputSchema } from './schemas';
import type { ModelGateway } from './model-gateway';
import { TOOL_CATALOG, type ToolName } from './permissions';
import type { ToolExecutor } from './tool-executor';

export interface PreparedTools {
  trace: AgentToolTraceEntry[];
  data: Record<string, unknown>;
}

export abstract class BaseAgent {
  abstract readonly id: AgentId;
  abstract readonly description: string;
  abstract readonly toolPlan: { tool: ToolName; argsFrom: (context: AgentContext, input: Record<string, unknown>) => Record<string, unknown> | null }[];

  constructor(
    protected readonly model: ModelGateway,
    protected readonly tools: ToolExecutor
  ) {}

  get systemPrompt(): string {
    return AGENT_SYSTEM_PROMPTS[this.id];
  }

  get allowedToolNames(): string[] {
    return this.toolPlan.map((entry) => entry.tool);
  }

  /** Ejecuta las herramientas autorizadas del plan; registra bloqueos de permisos. */
  protected prepareTools(context: AgentContext, input: Record<string, unknown>): PreparedTools {
    const trace: AgentToolTraceEntry[] = [];
    const data: Record<string, unknown> = {};
    for (const entry of this.toolPlan) {
      const args = entry.argsFrom(context, input);
      if (!args) continue;
      const outcome = this.tools.run(this.id, entry.tool, args, context);
      trace.push(outcome.traceEntry);
      if (outcome.ok && outcome.result) {
        data[entry.tool] = outcome.result;
      } else if (outcome.blocked) {
        data[`${entry.tool}Blocked`] = outcome.blockedReason ?? 'bloqueado';
      }
    }
    return { trace, data };
  }

  /** Acciones que proponen los agentes y que exigen decisión humana. */
  protected buildProposedActions(_data: Record<string, unknown>): ProposedAction[] {
    return [];
  }

  protected buildEvidence(trace: AgentToolTraceEntry[]): AgentEvidence[] {
    const evidence: AgentEvidence[] = trace.map((entry) => ({
      source: `${entry.name} · motor interno VANTS Core`,
      description: entry.blocked
        ? `Bloqueado por permisos: ${entry.blockedReason ?? ''}`.trim()
        : `Herramienta ejecutada con argumentos ${JSON.stringify(entry.args).slice(0, 160)}`,
    }));
    return evidence;
  }

  /** Síntesis determinística cuando el modelo no está disponible (sin inventar métricas). */
  protected abstract fallbackSummary(data: Record<string, unknown>): string;

  protected buildDomainData(data: Record<string, unknown>, output: Record<string, unknown>): Record<string, unknown> {
    return { ...data, ...output };
  }

  async execute(context: AgentContext, input: Record<string, unknown>): Promise<AgentResult> {
    if (context.signal?.aborted) {
      throw new Error('ABORTED');
    }
    const start = Date.now();
    const prep = this.prepareTools(context, input);
    if (context.signal?.aborted) {
      throw new Error('ABORTED');
    }

    let output: Record<string, unknown> = {};
    let modelUsed = 'fallback-deterministic';
    let fellBack = true;
    let inputTokens: number | null = null;
    let outputTokens: number | null = null;
    try {
      const availableTools = this.toolPlan
        .map((entry) => TOOL_CATALOG[entry.tool]?.label ?? entry.tool)
        .join(', ');
      const response = await this.model.generate<Record<string, unknown>>({
        systemPrompt: this.systemPrompt,
        input: {
          orden: String(input.prompt ?? ''),
          organizationId: context.organizationId,
          language: context.language,
          game: context.game ?? null,
          availableTools,
          toolData: prep.data,
          hallazgosPrevios: (context.previousFindings ?? []).map((f) => ({
            agente: f.agentId,
            resumen: f.summary.slice(0, 800),
            confianza: f.confidence,
          })),
          memoriaPropia: (context.agentMemories ?? []).slice(0, 3),
          instrucciones:
            'Devuelve únicamente el JSON del esquema. Español latinoamericano. Usa los hallazgos previos de otros agentes para colaborar y tu memoria propia para mantener coherencia; no repitas su trabajo.',
        },
        outputSchema: agentOutputSchema(this.id),
        maxOutputTokens: 3000,
      });
      if (response.output && typeof response.output === 'object') {
        output = response.output;
        modelUsed = response.model;
        fellBack = false;
        inputTokens = response.inputTokens;
        outputTokens = response.outputTokens;
      }
    } catch {
      output = {};
      modelUsed = 'fallback-deterministic';
      fellBack = true;
    }

    const summary = String(output.summary ?? '').trim() || this.fallbackSummary(prep.data);
    const data = this.buildDomainData(prep.data, output);
    const confidence = clampConfidence(output.confidence ?? (fellBack ? 0.55 : 0.75));

    return {
      agentId: this.id,
      status: 'completed',
      summary,
      data,
      evidence: this.buildEvidence(prep.trace),
      proposedActions: this.buildProposedActions(data),
      confidence,
      elapsedMs: Date.now() - start,
      modelUsed,
      toolTrace: prep.trace,
      fellBackToDeterministic: fellBack,
      inputTokens,
      outputTokens,
    };
  }
}
