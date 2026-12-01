/**
 * Permisos y catálogo de herramientas (least privilege).
 *
 * Cada herramienta declara qué agentes pueden invocarla, su riesgo y si exige
 * aprobación humana (HITL) antes de ejecutarse. El contexto del agente incluye
 * permisos de organización/rol; el ToolExecutor bloquea cualquier invocación
 * no autorizada y deja registro de auditoría.
 */
import type { AgentContext, AgentId, ProposedAction } from './contracts';
import { buildActionId } from './contracts';

export type ToolName =
  | 'fetchPlayerTelemetry'
  | 'simulateMatchupPlan'
  | 'calculateSponsorRoi'
  | 'publishDiscordAlert'
  | 'inspectPlatformBlueprint'
  | 'benchmarkCompetitors';

export interface ToolSpec {
  name: ToolName;
  label: string;
  description: string;
  allowedAgents: AgentId[];
  risk: 'low' | 'medium' | 'high';
  /** HITL obligatorio: la acción externa nunca se ejecuta sin decisión humana válida. */
  requiresApproval: boolean;
  /** Permiso de organización necesario además del agente autorizado. */
  requiredPermission?: string;
}

export const TOOL_CATALOG: Record<ToolName, ToolSpec> = {
  fetchPlayerTelemetry: {
    name: 'fetchPlayerTelemetry',
    label: 'Telemetría de jugador',
    description: 'Consulta telemetría verificada de Riot / Steam / FACEIT para un jugador.',
    allowedAgents: ['scout', 'intel'],
    risk: 'low',
    requiresApproval: false,
  },
  simulateMatchupPlan: {
    name: 'simulateMatchupPlan',
    label: 'Simulación táctica',
    description: 'Datos de partidas, mapas y drafts para planes tácticos y counter-strats.',
    allowedAgents: ['tactics'],
    risk: 'low',
    requiresApproval: false,
  },
  calculateSponsorRoi: {
    name: 'calculateSponsorRoi',
    label: 'Cálculo EMV / ROI',
    description: 'Calcula impresiones equivalentes y valor mediático estimado (EMV) en USD.',
    allowedAgents: ['sponsor', 'intel'],
    risk: 'low',
    requiresApproval: false,
  },
  publishDiscordAlert: {
    name: 'publishDiscordAlert',
    label: 'Publicar en Discord',
    description: 'Publica un anuncio en un canal de Discord (acción externa visible).',
    allowedAgents: ['community'],
    risk: 'high',
    requiresApproval: true,
    requiredPermission: 'org:publish',
  },
  inspectPlatformBlueprint: {
    name: 'inspectPlatformBlueprint',
    label: 'Blueprint de plataforma',
    description: 'Estado y blueprint de sincronización Web · Android · Desktop.',
    allowedAgents: ['platform_ops'],
    risk: 'low',
    requiresApproval: false,
  },
  benchmarkCompetitors: {
    name: 'benchmarkCompetitors',
    label: 'Benchmark competitivo',
    description: 'Fuentes de mercado y benchmarks frente a competidores gaming.',
    allowedAgents: ['intel', 'sponsor'],
    risk: 'low',
    requiresApproval: false,
  },
};

/**
 * Permisos por rol (mínimo privilegio). La publicación externa exige el permiso
 * org:publish y, en todos los casos, aprobación HITL explícita.
 */
export const ROLE_PERMISSIONS: Record<string, string[]> = {
  head_coach: ['tool:scouting', 'tool:tactics', 'org:read'],
  esports_director: ['tool:scouting', 'tool:tactics', 'tool:intel', 'org:publish', 'org:read'],
  cmo: ['tool:sponsorship', 'tool:intel', 'org:publish', 'org:read'],
  community_manager: ['tool:community', 'tool:intel', 'org:publish', 'org:read'],
  platform_architect: ['tool:platform_ops', 'org:read'],
  automated_tournament_system: ['tool:scouting', 'tool:intel', 'org:read'],
};

/** Todos los roles pueden leer; el catálogo define el resto por agente. */
export function permissionsForRole(userRole: string): string[] {
  return ROLE_PERMISSIONS[userRole] ?? ['org:read'];
}

export interface ToolPermissionOutcome {
  allowed: boolean;
  reason: string;
  spec: ToolSpec | null;
}

export function checkToolPermission(
  agentId: AgentId,
  toolName: string,
  context: AgentContext
): ToolPermissionOutcome {
  const spec = (TOOL_CATALOG as Record<string, ToolSpec | undefined>)[toolName];
  if (!spec) {
    return { allowed: false, reason: `Herramienta desconocida: ${toolName}`, spec: null };
  }
  if (!spec.allowedAgents.includes(agentId)) {
    return {
      allowed: false,
      reason: `Acceso denegado: el agente ${agentId} no tiene privilegio para ejecutar ${toolName}.`,
      spec,
    };
  }
  if (spec.requiredPermission && !context.permissions.includes(spec.requiredPermission)) {
    return {
      allowed: false,
      reason: `Permiso de organización requerido: ${spec.requiredPermission}.`,
      spec,
    };
  }
  return { allowed: true, reason: 'Autorizado por catálogo de herramientas y permisos de rol.', spec };
}

/**
 * Construye la acción propuesta para una herramienta que exige aprobación HITL.
 * La acción se crea SIEMPRE con requiresApproval=true; el ToolExecutor no la
 * ejecuta hasta que exista una decisión humana válida.
 */
export function buildApprovalAction(
  toolName: ToolName,
  args: Record<string, unknown>,
  labelOverride?: string
): ProposedAction {
  const spec = TOOL_CATALOG[toolName];
  const argumentsJson = JSON.stringify(args).slice(0, 2000);
  return {
    actionId: buildActionId(toolName, argumentsJson),
    tool: toolName,
    label: labelOverride ?? spec.label,
    argumentsJson,
    risk: spec.risk,
    requiresApproval: true,
  };
}
