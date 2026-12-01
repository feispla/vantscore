/**
 * Los seis agentes especializados de VANTS Core.
 * Cada uno define su plan de herramientas autorizado, sus acciones HITL y su
 * síntesis determinística de respaldo.
 */
import type { AgentContext, AgentEvidence, AgentId, AgentToolTraceEntry, ProposedAction } from './contracts';
import { buildApprovalAction, type ToolName } from './permissions';
import { BaseAgent, type PreparedTools } from './base-agent';
import type { ModelGateway } from './model-gateway';
import { ToolExecutor } from './tool-executor';

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export class ScoutAgent extends BaseAgent {
  readonly id: AgentId = 'scout';
  readonly description = 'Evalúa jugadores: telemetría Riot/Steam/FACEIT, talento emergente e informes de fichaje.';
  readonly toolPlan = [
    {
      tool: 'fetchPlayerTelemetry' as ToolName,
      argsFrom: (context: AgentContext, input: Record<string, unknown>) => ({
        playerTag: str(input.playerTag) || str(context.input.playerTag) || str(context.input.mvpTag) || 'ViperX#LATAM',
        gameTitle: str(input.gameTitle) || str(context.input.gameTitle) || context.game || 'Valorant',
        region: str(input.region) || str(context.input.region) || 'LATAM',
      }),
    },
  ];

  protected fallbackSummary(data: Record<string, unknown>): string {
    const telemetry = data.fetchPlayerTelemetry as Record<string, unknown> | undefined;
    if (!telemetry) {
      return 'ScoutAgent: la telemetría no estuvo disponible (permiso o fuente bloqueada); se requiere reintento o fuente alternativa.';
    }
    return (
      `ScoutAgent: telemetría ${str(telemetry.source) ?? 'verificada'} de ${str(telemetry.playerTag)} ` +
      `(${str(telemetry.gameTitle)} · ${str(telemetry.region)}) con ${String(telemetry.matchesAnalyzed ?? '?')} partidas analizadas. ` +
      'Evaluación determinística sin modelo: revisar KDA/ACS en el informe antes de decidir el fichaje.'
    );
  }
}

export class TacticsAgent extends BaseAgent {
  readonly id: AgentId = 'tactics';
  readonly description = 'Prepara estrategias: mapas, drafts, vetos y counter-strats con proyección estimada.';
  readonly toolPlan = [
    {
      tool: 'simulateMatchupPlan' as ToolName,
      argsFrom: (context: AgentContext, input: Record<string, unknown>) => ({
        gameTitle: str(input.gameTitle) || str(context.input.gameTitle) || 'Valorant',
        mapOrMode: str(input.mapOrMode) || str(context.input.mapOrMode) || 'Ascent / Bo3',
        opponentStyle: str(input.opponentStyle) || str(context.input.opponentStyle) || 'Agresión temprana',
        region: str(input.region) || str(context.input.region) || 'LATAM',
      }),
    },
  ];

  protected fallbackSummary(data: Record<string, unknown>): string {
    const plan = data.simulateMatchupPlan as Record<string, unknown> | undefined;
    if (!plan) {
      return 'TacticsAgent: la simulación del enfrentamiento no estuvo disponible; se requieren datos de mapas y rival.';
    }
    return (
      `TacticsAgent: plan táctico para ${str(plan.gameTitle)} en ${str(plan.mapOrMode)} ` +
      `con win rate proyectado ${String(plan.projectedWinRatePct ?? '?')}% (estimación). Prioridad de draft y counter-strats en el informe adjunto.`
    );
  }
}

export class SponsorAgent extends BaseAgent {
  readonly id: AgentId = 'sponsor';
  readonly description = 'Analiza patrocinios: EMV en USD, impresiones equivalentes y propuestas de activación.';
  readonly toolPlan = [
    {
      tool: 'calculateSponsorRoi' as ToolName,
      argsFrom: (context: AgentContext, input: Record<string, unknown>) => ({
        brandName: str(input.brandName) || str(context.input.brandName) || 'Marca Patrocinadora',
        logoScreenSeconds: Number(input.logoScreenSeconds) || 600,
        avgConcurrentViewers: Number(input.avgConcurrentViewers) || 15000,
        cpmUsd: input.cpmUsd !== undefined ? Number(input.cpmUsd) : 18,
      }),
    },
  ];

  protected fallbackSummary(data: Record<string, unknown>): string {
    const roi = data.calculateSponsorRoi as Record<string, unknown> | undefined;
    if (!roi) {
      return 'SponsorAgent: sin datos de exposición no se calcula EMV; se requieren bloques de pantalla y audiencia concurrente.';
    }
    return (
      `SponsorAgent: EMV ESTIMADO de $${String(roi.estimatedMediaValueUsd ?? '?')} USD para ${str(roi.brandName)} ` +
      `con ${String(roi.equivalentImpressions ?? '?')} impresiones equivalentes. Cifra calculada con el motor interno; es una estimación, no un resultado verificado.`
    );
  }
}

export class CommunityAgent extends BaseAgent {
  readonly id: AgentId = 'community';
  readonly description = 'Gestiona comunidad: anuncios ES/EN, alertas y engagement; publica solo con aprobación HITL.';
  readonly toolPlan = [];

  protected buildProposedActions(data: Record<string, unknown>): ProposedAction[] {
    const announcement = str(data.announcementEs) || str(data.summary);
    const channel = str(data.suggestedChannel) || 'anuncios-oficiales';
    if (!announcement) return [];
    return [
      buildApprovalAction(
        'publishDiscordAlert',
        { channel, message: announcement.slice(0, 1800) },
        'Publicar anuncio en Discord (ES/EN)'
      ),
    ];
  }

  protected fallbackSummary(): string {
    return (
      'CommunityAgent: borrador bilingüe ES/EN preparado por síntesis determinística. ' +
      'La publicación en Discord se propuso como acción pendiente de aprobación humana.'
    );
  }
}

export class PlatformOpsAgent extends BaseAgent {
  readonly id: AgentId = 'platform_ops';
  readonly description = 'Operaciones técnicas: diagnóstico, sincronización y correcciones recomendadas sin tocar producción.';
  readonly toolPlan = [
    {
      tool: 'inspectPlatformBlueprint' as ToolName,
      argsFrom: (context: AgentContext, input: Record<string, unknown>) => ({
        platform:
          str(input.targetPlatform) === 'android'
            ? 'android'
            : str(input.targetPlatform) === 'desktop'
              ? 'desktop'
              : str(input.targetPlatform) === 'web'
                ? 'web'
                : 'all',
        focusArea: str(input.focusArea) || 'Sincronización Web, Android y Escritorio',
      }),
    },
  ];

  protected fallbackSummary(data: Record<string, unknown>): string {
    const blueprint = data.inspectPlatformBlueprint as Record<string, unknown> | undefined;
    if (!blueprint) {
      return 'PlatformOpsAgent: el blueprint de plataforma no estuvo disponible; diagnóstico pendiente de reintento.';
    }
    return (
      `PlatformOpsAgent: blueprint ${String(blueprint.platform ?? 'all').toUpperCase()} con latencia objetivo ` +
      `≤ ${String(blueprint.targetLatencyMs ?? '?')} ms. Diagnóstico determinístico sin modelo; correcciones recomendadas adjuntas, sin cambios en producción.`
    );
  }
}

export class IntelAgent extends BaseAgent {
  readonly id: AgentId = 'intel';
  readonly description = 'Inteligencia competitiva: competidores, mercado, benchmarks y estrategia de posicionamiento con fuentes.';
  readonly toolPlan = [
    {
      tool: 'benchmarkCompetitors' as ToolName,
      argsFrom: (context: AgentContext, input: Record<string, unknown>) => ({
        vertical: str(input.vertical) || 'Organizaciones de Esports y Torneos',
        primaryCompetitor: str(input.primaryCompetitor) || 'Blitz / Mobalytics / Faceit',
      }),
    },
  ];

  protected buildEvidence(trace: AgentToolTraceEntry[]): AgentEvidence[] {
    const base = super.buildEvidence(trace);
    base.push({
      source: 'benchmark interno VANTS Core',
      description: `Fecha de consulta: ${new Date().toISOString().slice(0, 10)}; benchmark del motor interno con palancas de diferenciación.`,
    });
    return base;
  }

  protected fallbackSummary(data: Record<string, unknown>): string {
    const benchmark = data.benchmarkCompetitors as Record<string, unknown> | undefined;
    if (!benchmark) {
      return 'IntelAgent: el benchmark no estuvo disponible; se requiere vertical y competidor primario para el análisis.';
    }
    return (
      `IntelAgent: ${str(benchmark.vertical)} vs ${str(benchmark.primaryCompetitor)} con ` +
      `${Array.isArray(benchmark.differentiationLevers) ? benchmark.differentiationLevers.length : 0} palancas de ventaja. ` +
      'Incluye fecha de consulta del benchmark interno en las evidencias.'
    );
  }
}

export function instantiateAgents(model: ModelGateway, tools: ToolExecutor): BaseAgent[] {
  return [
    new ScoutAgent(model, tools),
    new TacticsAgent(model, tools),
    new SponsorAgent(model, tools),
    new CommunityAgent(model, tools),
    new PlatformOpsAgent(model, tools),
    new IntelAgent(model, tools),
  ];
}

export type { PreparedTools };
