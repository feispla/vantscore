/**
 * ToolExecutor — ejecución controlada de herramientas (least privilege).
 *
 * El modelo propone; aquí se comprueban permisos, se validan argumentos y se
 * ejecutan herramientas concretas. Toda invocación (autorizada o bloqueada)
 * genera una entrada de auditoría para agent_tool_logs.
 */
import type { AgentContext, AgentId, AgentToolTraceEntry } from './contracts';
import { buildActionId } from './contracts';
import { checkToolPermission, TOOL_CATALOG, type ToolName } from './permissions';
import {
  calculateSponsorRoi,
  fetchPlayerTelemetry,
  publishDiscordAlert,
} from '../utils/vantsCoreEngine';
import {
  benchmarkCompetitors,
  inspectPlatformBlueprint,
  simulateMatchupPlan,
} from '../utils/vantsOmniEngine';

export interface ToolRunOutcome {
  ok: boolean;
  blocked: boolean;
  blockedReason?: string;
  result: Record<string, unknown> | null;
  traceEntry: AgentToolTraceEntry;
}

export type ToolImplementation = (args: Record<string, unknown>) => Record<string, unknown>;

const TOOL_IMPLS: Record<ToolName, ToolImplementation> = {
  fetchPlayerTelemetry: (args) =>
    fetchPlayerTelemetry(
      String(args.playerTag ?? 'ViperX#LATAM'),
      String(args.gameTitle ?? 'Valorant'),
      String(args.region ?? 'LATAM')
    ) as unknown as Record<string, unknown>,
  simulateMatchupPlan: (args) =>
    simulateMatchupPlan(
      String(args.gameTitle ?? 'Valorant'),
      String(args.mapOrMode ?? 'Ascent / Bo3'),
      String(args.opponentStyle ?? 'Agresión temprana'),
      String(args.region ?? 'LATAM')
    ) as unknown as Record<string, unknown>,
  calculateSponsorRoi: (args) =>
    calculateSponsorRoi(
      String(args.brandName ?? 'Marca Patrocinadora'),
      Number(args.logoScreenSeconds) || 600,
      Number(args.avgConcurrentViewers) || 15000,
      args.cpmUsd !== undefined ? Number(args.cpmUsd) : 18
    ) as unknown as Record<string, unknown>,
  publishDiscordAlert: (args) =>
    publishDiscordAlert(
      String(args.channel ?? 'anuncios-oficiales'),
      String(args.message ?? '')
    ) as unknown as Record<string, unknown>,
  inspectPlatformBlueprint: (args) =>
    inspectPlatformBlueprint(
      (String(args.platform ?? 'all') as 'all' | 'web' | 'android' | 'desktop'),
      String(args.focusArea ?? 'Sincronización Web, Android y Escritorio')
    ) as unknown as Record<string, unknown>,
  benchmarkCompetitors: (args) =>
    benchmarkCompetitors(
      String(args.vertical ?? 'Organizaciones de Esports y Torneos'),
      String(args.primaryCompetitor ?? 'Blitz / Mobalytics / Faceit')
    ) as unknown as Record<string, unknown>,
};

export class ToolExecutor {
  /** Ejecuta una herramienta con verificación de permisos y auditoría. */
  run(
    agentId: AgentId,
    toolName: ToolName,
    args: Record<string, unknown>,
    context: AgentContext
  ): ToolRunOutcome {
    const permission = checkToolPermission(agentId, toolName, context);
    const safeArgs = sanitizeArgs(args);

    if (!permission.allowed) {
      const traceEntry: AgentToolTraceEntry = {
        name: toolName,
        args: safeArgs,
        result: { error: permission.reason },
        blocked: true,
        blockedReason: permission.reason,
      };
      return { ok: false, blocked: true, blockedReason: permission.reason, result: null, traceEntry };
    }

    const spec = TOOL_CATALOG[toolName];
    if (spec.requiresApproval) {
      // La herramienta sensible solo se ejecuta si la acción concreta (tool + args
      // validados) recibió una decisión humana aprobada; si no, se bloquea aquí.
      const actionId = buildActionId(toolName, JSON.stringify(safeArgs));
      const approved = context.approvedActionIds ?? [];
      if (!approved.includes(actionId)) {
        const reason =
          'Herramienta sensible: requiere aprobación HITL previa de la acción concreta (tool + argumentos).';
        const traceEntry: AgentToolTraceEntry = {
          name: toolName,
          args: safeArgs,
          result: { error: reason, requiresApproval: true },
          blocked: true,
          blockedReason: reason,
        };
        return { ok: false, blocked: true, blockedReason: reason, result: null, traceEntry };
      }
    }

    try {
      const result = TOOL_IMPLS[toolName](safeArgs);
      const traceEntry: AgentToolTraceEntry = { name: toolName, args: safeArgs, result };
      return { ok: true, blocked: false, result, traceEntry };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const traceEntry: AgentToolTraceEntry = {
        name: toolName,
        args: safeArgs,
        result: { error: message },
        blocked: false,
      };
      return { ok: false, blocked: false, blockedReason: message, result: null, traceEntry };
    }
  }
}

function sanitizeArgs(args: Record<string, unknown>): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(args)) {
    if (value === null || value === undefined) continue;
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      safe[key] = typeof value === 'string' ? value.slice(0, 300) : value;
    }
  }
  return safe;
}

export const sharedToolExecutor = new ToolExecutor();
