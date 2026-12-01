/**
 * Aggregator — consolidación de resultados multiagente.
 *
 * Fusiona las salidas de los agentes en un informe ejecutivo único, deduplica
 * acciones propuestas (idempotencia por tool + argumentos) y decide si la misión
 * requiere aprobación HITL antes de considerarse completada.
 */
import {
  AGENT_LABEL_BY_ID,
  buildActionId,
  clampConfidence,
  type AgentResult,
  type MissionResult,
  type MissionStatus,
  type ProposedAction,
} from './contracts';

function dedupeActions(actions: ProposedAction[]): ProposedAction[] {
  const byId = new Map<string, ProposedAction>();
  for (const action of actions) {
    const id = action.actionId || buildActionId(action.tool, action.argumentsJson);
    if (!byId.has(id)) {
      byId.set(id, { ...action, actionId: id });
    }
  }
  return [...byId.values()].slice(0, 6);
}

function buildExecutiveSummary(results: AgentResult[], failedAgents: string[], fellBack: boolean): string {
  const sections: string[] = [];
  const completed = results.filter((r) => r.status === 'completed');
  if (completed.length === 0) {
    return 'Todos los agentes fallaron o fueron bloqueados; la misión queda registrada como failed para reintento.';
  }
  for (const result of completed) {
    const label = AGENT_LABEL_BY_ID[result.agentId];
    const modelNote = result.fellBackToDeterministic ? ' (síntesis determinística, sin modelo)' : '';
    sections.push(`【${label}】${result.summary}${modelNote}`);
  }
  if (failedAgents.length > 0) {
    sections.push(`Agentes que no completaron: ${failedAgents.join(', ')}. La misión continúa con los resultados disponibles.`);
  }
  if (fellBack) {
    sections.push('Nota: parte del análisis se generó con síntesis determinística por indisponibilidad del modelo; revisar antes de decisiones críticas.');
  }
  return sections.join('\n\n');
}

export interface AggregateOutcome {
  status: MissionStatus;
  consolidatedSummary: string;
  proposedActions: ProposedAction[];
  confidence: number;
}

export function aggregateMission(
  taskId: string,
  results: AgentResult[],
  selectedAgents: string[],
  failedAgents: string[]
): AggregateOutcome {
  const completed = results.filter((r) => r.status === 'completed');
  const rawActions = results.flatMap((r) => r.proposedActions ?? []);
  const proposedActions = dedupeActions(rawActions);
  const requiresApproval = proposedActions.some((a) => a.requiresApproval);

  // Confianza conservadora: la mínima de los agentes completados.
  const confidence = completed.length > 0
    ? Math.min(...completed.map((r) => clampConfidence(r.confidence)))
    : 0.2;

  const consolidatedSummary = buildExecutiveSummary(results, failedAgents, results.some((r) => r.fellBackToDeterministic));

  const status: MissionStatus =
    completed.length === 0 ? 'failed' : requiresApproval ? 'pending_approval' : 'completed';

  void taskId;
  void selectedAgents;
  return { status, consolidatedSummary, proposedActions, confidence };
}
