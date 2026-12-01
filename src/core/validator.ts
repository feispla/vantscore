/**
 * Validación de resultados y planes (Structured Output validado).
 * Normaliza salidas del modelo antes de aceptarlas en la misión.
 */
import {
  ALL_AGENT_IDS,
  clampConfidence,
  isAgentId,
  type AgentId,
  type AgentResult,
  type MissionPlan,
  type ProposedAction,
} from './contracts';

export interface ValidationIssue {
  field: string;
  message: string;
}

export interface ValidationResult<T> {
  valid: boolean;
  value: T | null;
  issues: ValidationIssue[];
}

/** Deduplica y sanea la lista de agentes de un plan. */
export function normalizeAgentList(value: unknown): AgentId[] {
  const list = Array.isArray(value) ? value : [];
  const seen = new Set<AgentId>();
  const result: AgentId[] = [];
  for (const item of list) {
    if (isAgentId(item) && !seen.has(item)) {
      seen.add(item);
      result.push(item);
    }
  }
  if (result.length === 0) {
    return ['scout'];
  }
  // Orden canónico para trazabilidad determinística.
  return ALL_AGENT_IDS.filter((id) => seen.has(id));
}

export function validatePlan(raw: unknown): ValidationResult<MissionPlan> {
  const issues: ValidationIssue[] = [];
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const agents = normalizeAgentList(obj.agents);
  if (!Array.isArray(obj.agents)) {
    issues.push({ field: 'agents', message: 'Lista de agentes ausente; se normalizó.' });
  }
  const modeRaw = String(obj.mode ?? (agents.length > 1 ? 'hybrid' : 'single'));
  const mode: MissionPlan['mode'] = modeRaw === 'hybrid' || agents.length > 1 ? 'hybrid' : 'single';
  const priorityNum = Math.max(1, Math.min(5, Math.round(Number(obj.priority) || 3)));
  const reasoning = String(obj.reasoning ?? '').trim().slice(0, 600) || 'Plan asignado por el planificador determinístico.';

  return {
    valid: issues.length === 0,
    value: {
      mode,
      steps: agents.map((agentId) => ({ agentId, input: {} })),
      reasoning,
      priority: priorityNum,
      usedModel: String(obj.usedModel ?? 'planner'),
      fellBackToDeterministic: Boolean(obj.fellBackToDeterministic ?? false),
    },
    issues,
  };
}

/** Normaliza una acción propuesta; exige tool conocida y argumentos JSON acotados. */
export function normalizeProposedAction(raw: unknown): ProposedAction | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const tool = String(obj.tool ?? '');
  if (!/^[a-zA-Z][a-zA-Z0-9_]{2,63}$/.test(tool)) return null;
  const riskRaw = String(obj.risk ?? 'medium');
  const risk: ProposedAction['risk'] =
    riskRaw === 'low' || riskRaw === 'high' ? riskRaw : 'medium';
  const argumentsJson =
    typeof obj.argumentsJson === 'string'
      ? obj.argumentsJson.slice(0, 2000)
      : JSON.stringify(obj.arguments ?? {}).slice(0, 2000);
  return {
    actionId: String(obj.actionId ?? '').slice(0, 64) || `action-${tool}`,
    tool,
    label: String(obj.label ?? tool).slice(0, 120),
    argumentsJson,
    risk,
    requiresApproval: obj.requiresApproval === undefined ? true : Boolean(obj.requiresApproval),
  };
}

export function validateAgentResult(raw: unknown, expectedAgentId: AgentId): ValidationResult<AgentResult> {
  const issues: ValidationIssue[] = [];
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const agentId = isAgentId(obj.agentId) ? obj.agentId : expectedAgentId;
  if (agentId !== expectedAgentId) {
    issues.push({ field: 'agentId', message: `El resultado declaró ${agentId} pero se esperaba ${expectedAgentId}.` });
  }
  const status = obj.status === 'failed' ? 'failed' : 'completed';
  const summary = String(obj.summary ?? '').trim().slice(0, 4000);
  if (!summary) {
    issues.push({ field: 'summary', message: 'Resumen vacío.' });
  }
  const confidence = clampConfidence(obj.confidence);
  const evidence = Array.isArray(obj.evidence)
    ? obj.evidence
        .filter((e): e is { source: string; description: string } => {
          const entry = (e && typeof e === 'object' ? e : {}) as Record<string, unknown>;
          return typeof entry.source === 'string' && entry.source.length > 0;
        })
        .slice(0, 12)
        .map((e) => ({ source: String(e.source).slice(0, 160), description: String(e.description ?? '').slice(0, 400) }))
    : [];
  const proposedActions = Array.isArray(obj.proposedActions)
    ? obj.proposedActions
        .map(normalizeProposedAction)
        .filter((a): a is ProposedAction => a !== null)
        .slice(0, 6)
    : [];
  const data = (obj.data && typeof obj.data === 'object' ? obj.data : {}) as Record<string, unknown>;

  return {
    valid: issues.length === 0,
    issues,
    value: {
      agentId,
      status,
      summary: summary || 'Sin resumen del modelo; ver datos de herramientas.',
      data,
      evidence,
      proposedActions,
      confidence,
      elapsedMs: Number(obj.elapsedMs) || 0,
      modelUsed: String(obj.modelUsed ?? 'desconocido'),
      toolTrace: Array.isArray(obj.toolTrace) ? (obj.toolTrace as AgentResult['toolTrace']) : [],
      fellBackToDeterministic: Boolean(obj.fellBackToDeterministic ?? false),
    },
  };
}

export function validateResults(raw: unknown[], expectedAgentIds: AgentId[]): AgentResult[] {
  return raw
    .map((item, index) =>
      validateAgentResult(item, expectedAgentIds[index] ?? 'scout').value
    )
    .filter((result): result is AgentResult => result !== null);
}
