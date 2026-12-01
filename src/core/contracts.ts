/**
 * Contrato común de agentes de VANTS Core (Fase 1 — Infraestructura central).
 *
 * Todos los agentes implementan la misma interfaz; el modelo central (gateway)
 * propone operaciones y el ToolExecutor comprueba permisos, valida argumentos y
 * ejecuta herramientas concretas. Cambiar el proveedor de IA no reescribe agentes.
 */

/** Dominios legacy de la app (vantsCore.ts) para compatibilidad con vistas existentes. */
export type LegacyAgentDomain =
  | 'scouting'
  | 'sponsorship'
  | 'community'
  | 'tactics'
  | 'platform_ops'
  | 'competitive_intel';

export type AgentId = 'scout' | 'tactics' | 'sponsor' | 'community' | 'platform_ops' | 'intel';

export type MissionStatus =
  | 'created'
  | 'planning'
  | 'running'
  | 'aggregating'
  | 'validating'
  | 'pending_approval'
  | 'approved'
  | 'rejected'
  | 'completed'
  | 'failed';

export interface AgentEvidence {
  source: string;
  description: string;
}

/**
 * Acción propuesta por un agente. Los argumentos viajan serializados como JSON
 * para que las reglas de Firestore puedan acotar el tamaño sin validar estructuras
 * arbitrarias. Una aprobación autoriza una herramienta concreta con argumentos
 * previamente validados; jamás equivale a ejecutar código generado por el modelo.
 */
export interface ProposedAction {
  actionId: string;
  tool: string;
  label: string;
  argumentsJson: string;
  risk: 'low' | 'medium' | 'high';
  requiresApproval: boolean;
}

export interface AgentContext {
  organizationId: string;
  userId: string;
  taskId: string;
  game?: string;
  language: 'es' | 'en';
  permissions: string[];
  input: Record<string, unknown>;
  /** Acciones HITL ya aprobadas (id); habilita la ejecución autorizada de esa herramienta concreta. */
  approvedActionIds?: string[];
  /** Hallazgos de agentes que ejecutaron antes en la misma misión (colaboración híbrida). */
  previousFindings?: { agentId: AgentId; summary: string; confidence: number }[];
  /** Memoria individual del agente (últimas evaluaciones históricas relevantes). */
  agentMemories?: string[];
  /** Señal de cancelación de la misión (AbortSignal). */
  signal?: AbortSignal;
}

export interface AgentToolTraceEntry {
  name: string;
  args: Record<string, unknown>;
  result: Record<string, unknown>;
  blocked?: boolean;
  blockedReason?: string;
}

export interface AgentResult {
  agentId: AgentId;
  status: 'completed' | 'failed';
  summary: string;
  data: Record<string, unknown>;
  evidence: AgentEvidence[];
  proposedActions: ProposedAction[];
  confidence: number;
  elapsedMs: number;
  modelUsed: string;
  toolTrace: AgentToolTraceEntry[];
  fellBackToDeterministic?: boolean;
  inputTokens?: number | null;
  outputTokens?: number | null;
}

export interface AgentPlanStep {
  agentId: AgentId;
  input: Record<string, unknown>;
}

export interface MissionPlan {
  mode: 'single' | 'hybrid';
  steps: AgentPlanStep[];
  reasoning: string;
  priority: number;
  usedModel: string;
  fellBackToDeterministic: boolean;
}

export interface MissionResult {
  taskId: string;
  status: MissionStatus;
  mode: 'single' | 'hybrid';
  selectedAgents: AgentId[];
  completedAgents: AgentId[];
  failedAgents: string[];
  /** Agentes no ejecutados por cancelación o presupuesto de tokens agotado. */
  skippedAgents: string[];
  results: AgentResult[];
  consolidatedSummary: string;
  proposedActions: ProposedAction[];
  confidence: number;
  elapsedMs: number;
  reasoning: string;
  priority: number;
  fellBackToDeterministic: boolean;
  cancelled: boolean;
  tokenUsage: { inputTokens: number; outputTokens: number };
}

export const AGENT_DOMAIN_BY_ID: Record<AgentId, LegacyAgentDomain> = {
  scout: 'scouting',
  tactics: 'tactics',
  sponsor: 'sponsorship',
  community: 'community',
  platform_ops: 'platform_ops',
  intel: 'competitive_intel',
};

export const AGENT_ID_BY_DOMAIN: Record<LegacyAgentDomain, AgentId> = {
  scouting: 'scout',
  tactics: 'tactics',
  sponsorship: 'sponsor',
  community: 'community',
  platform_ops: 'platform_ops',
  competitive_intel: 'intel',
};

export const AGENT_LABEL_BY_ID: Record<AgentId, string> = {
  scout: 'ScoutAgent',
  tactics: 'TacticsAgent',
  sponsor: 'SponsorAgent',
  community: 'CommunityAgent',
  platform_ops: 'PlatformOpsAgent',
  intel: 'IntelAgent',
};

export const ALL_AGENT_IDS: AgentId[] = ['scout', 'tactics', 'sponsor', 'community', 'platform_ops', 'intel'];

export function isAgentId(value: unknown): value is AgentId {
  return typeof value === 'string' && (ALL_AGENT_IDS as string[]).includes(value);
}

export function clampConfidence(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0.5;
  return Math.max(0, Math.min(1, num));
}

/** Idempotencia: la misma orden (org + usuario + prompt) dentro de la sesión devuelve el mismo resultado. */
export function buildIdempotencyKey(organizationId: string, userId: string, prompt: string): string {
  return `${organizationId}|${userId}|${prompt.trim().toLowerCase()}`;
}

export function hashString(input: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce7e;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(13, '0').slice(0, 13);
}

export function buildActionId(tool: string, argumentsJson: string): string {
  return `action-${hashString(`${tool}|${argumentsJson}`)}`;
}
