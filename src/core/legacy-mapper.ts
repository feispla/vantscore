/**
 * Adaptador misión → contratos legacy (VantsExecutionResult / AiTaskRecord).
 *
 * Mantiene las vistas existentes (Cola HITL, Scouting Reports, Centro de mando)
 * funcionando sobre el nuevo motor sin duplicarlas. El resultado consolidado de
 * la misión manda; los payloads estructurados se extraen de los datos de cada
 * agente cuando están disponibles.
 */
import type {
  AgentDomain,
  CompetitiveBenchmarkResult,
  PlatformBlueprintResult,
  SponsorRoiResult,
  TacticalMatchupPlan,
  VantsAgentName,
  VantsExecutionResult,
  VantsToolTrace,
} from '../types/vantsCore';
import { normalizeScoutingReport } from '../utils/vantsCoreEngine';
import {
  AGENT_DOMAIN_BY_ID,
  AGENT_LABEL_BY_ID,
  type AgentResult,
} from './contracts';
import type { MissionOutcome } from './orchestrator';

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function numeric(value: unknown): number | undefined {
  const num = Number(value);
  return Number.isFinite(num) ? num : undefined;
}

function extractDomainPayloads(results: AgentResult[]): {
  scoutingReport?: VantsExecutionResult['scoutingReport'];
  sponsorRoi?: SponsorRoiResult;
  tacticalPlan?: TacticalMatchupPlan;
  platformBlueprint?: PlatformBlueprintResult;
  competitiveBenchmark?: CompetitiveBenchmarkResult;
} {
  const payloads: ReturnType<typeof extractDomainPayloads> = {};

  for (const result of results) {
    const data = result.data;
    if (result.agentId === 'scout') {
      const telemetry = asRecord(data.fetchPlayerTelemetry);
      const score = numeric(data.performanceScore);
      payloads.scoutingReport = normalizeScoutingReport(
        {
          playerTag: typeof data.playerTag === 'string' ? data.playerTag : undefined,
          gameTitle: typeof data.gameTitle === 'string' ? data.gameTitle : undefined,
          region: typeof data.region === 'string' ? data.region : undefined,
          performanceScore: score,
          strengths: Array.isArray(data.strengths) ? data.strengths.map(String) : undefined,
          riskFactors: Array.isArray(data.riskFactors) ? data.riskFactors.map(String) : undefined,
          recommendation: typeof data.recommendation === 'string' ? data.recommendation : undefined,
        },
        {
          playerTag: String(telemetry?.playerTag ?? 'Jugador'),
          gameTitle: String(telemetry?.gameTitle ?? 'Valorant'),
          region: String(telemetry?.region ?? 'LATAM'),
        }
      );
    }
    if (result.agentId === 'sponsor') {
      const roi = asRecord(data.calculateSponsorRoi);
      if (roi) {
        payloads.sponsorRoi = {
          brandName: String(roi.brandName ?? 'Marca Patrocinadora'),
          logoScreenSeconds: numeric(roi.logoScreenSeconds) ?? 600,
          avgConcurrentViewers: numeric(roi.avgConcurrentViewers) ?? 15000,
          cpmUsd: numeric(roi.cpmUsd) ?? 18,
          exposureBlocks30s: numeric(roi.exposureBlocks30s) ?? 0,
          equivalentImpressions: numeric(roi.equivalentImpressions) ?? 0,
          estimatedMediaValueUsd: numeric(roi.estimatedMediaValueUsd) ?? 0,
        };
      }
    }
    if (result.agentId === 'tactics') {
      const plan = asRecord(data.simulateMatchupPlan);
      if (plan) {
        payloads.tacticalPlan = {
          gameTitle: String(plan.gameTitle ?? 'Valorant'),
          mapOrMode: String(plan.mapOrMode ?? 'Ascent / Bo3'),
          opponentStyle: String(plan.opponentStyle ?? 'Agresión temprana'),
          region: String(plan.region ?? 'LATAM'),
          projectedWinRatePct: numeric(plan.projectedWinRatePct) ?? 50,
          draftPriority: Array.isArray(plan.draftPriority) ? plan.draftPriority.map(String) : [],
          counterActions: Array.isArray(plan.counterActions) ? plan.counterActions.map(String) : [],
          scrimFocus: String(plan.scrimFocus ?? ''),
        };
      }
    }
    if (result.agentId === 'platform_ops') {
      const blueprint = asRecord(data.inspectPlatformBlueprint);
      if (blueprint) {
        const platformRaw = String(blueprint.platform ?? 'all');
        payloads.platformBlueprint = {
          platform: (['web', 'android', 'desktop'].includes(platformRaw)
            ? platformRaw
            : 'all') as PlatformBlueprintResult['platform'],
          focusArea: String(blueprint.focusArea ?? 'Sincronización'),
          stackSummary: String(blueprint.stackSummary ?? ''),
          targetLatencyMs: numeric(blueprint.targetLatencyMs) ?? 300,
          securityControls: Array.isArray(blueprint.securityControls) ? blueprint.securityControls.map(String) : [],
          syncArchitecture: Array.isArray(blueprint.syncArchitecture) ? blueprint.syncArchitecture.map(String) : [],
          deliverables: Array.isArray(blueprint.deliverables) ? blueprint.deliverables.map(String) : [],
        };
      }
    }
    if (result.agentId === 'intel') {
      const benchmark = asRecord(data.benchmarkCompetitors);
      if (benchmark) {
        payloads.competitiveBenchmark = {
          vertical: String(benchmark.vertical ?? 'Esports'),
          primaryCompetitor: String(benchmark.primaryCompetitor ?? 'Competidor'),
          vantsEdgeSummary: String(benchmark.vantsEdgeSummary ?? ''),
          differentiationLevers: Array.isArray(benchmark.differentiationLevers)
            ? benchmark.differentiationLevers.map(String)
            : [],
          competitorWeaknesses: Array.isArray(benchmark.competitorWeaknesses)
            ? benchmark.competitorWeaknesses.map(String)
            : [],
          monetizationAngle: String(benchmark.monetizationAngle ?? ''),
        };
      }
    }
  }

  return payloads;
}

export function missionToLegacyExecution(outcome: MissionOutcome): VantsExecutionResult {
  const mission = outcome.mission;
  const primary = mission.selectedAgents[0] ?? 'scout';
  const domain: AgentDomain = AGENT_DOMAIN_BY_ID[primary];

  const firstResult = mission.results[0];
  const firstToolEntry = firstResult?.toolTrace.find((t) => !t.blocked);
  const toolTrace: VantsToolTrace[] = firstToolEntry
    ? [{ name: firstToolEntry.name as VantsToolTrace['name'], args: firstToolEntry.args, result: firstToolEntry.result }]
    : [];

  const completedCount = mission.completedAgents.length;
  const modeNote =
    mission.mode === 'hybrid'
      ? `Misión híbrida con ${completedCount}/${mission.selectedAgents.length} agentes completados.`
      : 'Misión de agente único.';

  return {
    decision: {
      targetAgent: domain,
      priority: mission.priority,
      reasoning: `${mission.reasoning} ${modeNote}`.trim(),
    },
    agentName: AGENT_LABEL_BY_ID[primary] as VantsAgentName,
    modelUsed: firstResult?.modelUsed ?? 'planner-deterministico',
    status: 'pending_approval',
    toolTrace,
    responseText: mission.consolidatedSummary || 'Sin resumen consolidado.',
    elapsedMs: mission.elapsedMs,
    engineMode: 'firebase_ai_logic',
    ...extractDomainPayloads(mission.results),
  };
}

/** Resumen por agente para la UI (chips de misión, chat, colas). */
export function missionAgentSummaries(outcome: MissionOutcome): {
  agentId: string;
  label: string;
  status: 'completed' | 'failed' | 'missing';
  summary: string;
  modelUsed: string;
}[] {
  return outcome.mission.selectedAgents.map((agentId) => {
    const result = outcome.mission.results.find((r) => r.agentId === agentId);
    const failed = outcome.mission.failedAgents.includes(agentId);
    return {
      agentId,
      label: AGENT_LABEL_BY_ID[agentId],
      status: result ? result.status : failed ? 'failed' : 'missing',
      summary: result?.summary ?? 'El agente no llegó a ejecutarse.',
      modelUsed: result?.modelUsed ?? 'desconocido',
    };
  });
}
