import blueprint from '../../firebase-blueprint.json';
import type {
  AgentDomain,
  AiTaskRecord,
  DiscordAlertPayload,
  EngineMode,
  MatchEventProvider,
  MatchEventRecord,
  PlayerTelemetry,
  ScoutingReport,
  ScoutingReportRecord,
  SponsorRoiResult,
  TaskRequest,
  VantsUserRole,
} from '../types/vantsCore';
import { isValidFirestoreId } from './firestoreSanitizer';

// Verbatim volumetric limits synchronized with firebase-blueprint.json
const AI_TASK_PROPS = blueprint.entities.AiTask.properties;
const REPORT_PROPS = blueprint.entities.ScoutingReportRecord.properties;
const EVENT_PROPS = blueprint.entities.MatchEventRecord.properties;

export const ALLOWED_DOMAINS: readonly AgentDomain[] = [
  'scouting',
  'sponsorship',
  'community',
  'tactics',
  'platform_ops',
  'competitive_intel',
];
export const ALLOWED_ROLES: readonly VantsUserRole[] = [
  'head_coach',
  'cmo',
  'community_manager',
  'automated_tournament_system',
  'esports_director',
  'platform_architect',
];
export const ALLOWED_PROVIDERS: readonly MatchEventProvider[] = [
  'riot',
  'steam',
  'faceit',
  'twitch',
  'youtube',
  'discord',
];

const MOCK_TELEMETRY_DB: Record<string, Omit<PlayerTelemetry, 'playerTag' | 'source'>> = {
  'viperx#latam': {
    gameTitle: 'Valorant',
    region: 'LATAM',
    matchesAnalyzed: 45,
    winRatePct: 64.5,
    kdaRatio: 1.48,
    headshotPct: 31.2,
    avgCombatScore: 258.4,
    clutchWinRatePct: 29.0,
  },
  'kuro#kr': {
    gameTitle: 'League of Legends',
    region: 'KR',
    matchesAnalyzed: 52,
    winRatePct: 61.5,
    kdaRatio: 4.35,
    avgCombatScore: 244.0,
    clutchWinRatePct: 24.5,
  },
  'mila#eu': {
    gameTitle: 'Counter-Strike 2',
    region: 'EMEA',
    matchesAnalyzed: 38,
    winRatePct: 58.2,
    kdaRatio: 1.32,
    headshotPct: 54.8,
    avgCombatScore: 236.9,
    clutchWinRatePct: 22.4,
  },
};

export function fetchPlayerTelemetry(
  playerTag: string,
  gameTitle = 'Valorant',
  region = 'LATAM'
): PlayerTelemetry {
  const cleanTag = playerTag.trim() || 'Jugador#LATAM';
  const key = cleanTag.toLowerCase();
  const known = MOCK_TELEMETRY_DB[key];

  if (known) {
    return {
      playerTag: cleanTag,
      ...known,
      source: 'verified_mock',
    };
  }

  return {
    playerTag: cleanTag,
    gameTitle: gameTitle.trim() || 'Valorant',
    region: region.trim() || 'LATAM',
    matchesAnalyzed: 30,
    winRatePct: 53.0,
    kdaRatio: 1.15,
    headshotPct: 24.5,
    avgCombatScore: 210.0,
    clutchWinRatePct: 18.0,
    source: 'regional_fallback',
    note: 'Perfil base recuperado desde telemetría regional genérica.',
  };
}

export function calculateSponsorRoi(
  brandName: string,
  logoScreenSeconds: number,
  avgConcurrentViewers: number,
  cpmUsd = 18
): SponsorRoiResult {
  const safeBrand = brandName.trim() || 'Marca Patrocinadora';
  const safeSeconds = Math.max(0, Math.min(86400, Math.round(Number(logoScreenSeconds) || 0)));
  const safeViewers = Math.max(
    0,
    Math.min(50_000_000, Math.round(Number(avgConcurrentViewers) || 0))
  );
  const rawCpm = Number.isFinite(Number(cpmUsd)) ? Number(cpmUsd) : 18;
  const safeCpm = Math.max(0, Math.min(500, rawCpm));

  const exposureBlocks30s = safeSeconds / 30;
  const totalImpressions = exposureBlocks30s * safeViewers;
  const estimatedMediaValueUsd = Number(((totalImpressions / 1000) * safeCpm).toFixed(2));

  return {
    brandName: safeBrand,
    logoScreenSeconds: safeSeconds,
    avgConcurrentViewers: safeViewers,
    cpmUsd: safeCpm,
    exposureBlocks30s: Number(exposureBlocks30s.toFixed(2)),
    equivalentImpressions: Math.floor(totalImpressions),
    estimatedMediaValueUsd,
  };
}

export function publishDiscordAlert(channel: string, message: string): DiscordAlertPayload {
  const safeChannel = channel.trim().replace(/^#/, '') || 'anuncios-oficiales';
  const safeMessage = message.trim() || 'Comunicado operativo preparado por VANTS Core.';
  return {
    status: 'simulated',
    channel: safeChannel,
    message: safeMessage,
    payloadPreview: safeMessage.slice(0, 140),
  };
}

export function clampText(raw: string, maxLen: number, fallback: string): string {
  const cleaned = typeof raw === 'string' ? raw.trim() : '';
  const safe = cleaned.length > 0 ? cleaned : fallback;
  return safe.slice(0, maxLen);
}

export function sanitizeBoundedStringList(
  items: unknown,
  maxItems: number,
  maxItemLen: number,
  fallback: string[]
): string[] {
  if (!Array.isArray(items)) return fallback;
  const result: string[] = [];
  for (const item of items) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, maxItemLen);
    if (trimmed && !result.includes(trimmed)) {
      result.push(trimmed);
    }
    if (result.length >= maxItems) break;
  }
  return result.length > 0 ? result : fallback;
}

export function normalizeScoutingReport(
  raw: Partial<ScoutingReport> | null | undefined,
  fallback: { playerTag: string; gameTitle: string; region: string }
): ScoutingReport {
  const rawScore = Number(raw?.performanceScore);
  const clampedScore = Number.isFinite(rawScore)
    ? Number(Math.max(0, Math.min(100, rawScore)).toFixed(1))
    : 74.0;

  return {
    playerTag: clampText(raw?.playerTag ?? '', REPORT_PROPS.playerTag.maxLength ?? 64, fallback.playerTag),
    gameTitle: clampText(raw?.gameTitle ?? '', REPORT_PROPS.gameTitle.maxLength ?? 64, fallback.gameTitle),
    region: clampText(raw?.region ?? '', REPORT_PROPS.region.maxLength ?? 32, fallback.region),
    performanceScore: clampedScore,
    strengths: sanitizeBoundedStringList(raw?.strengths, 10, 200, [
      'Consistencia en duelos de apertura y control de impacto por ronda.',
    ]),
    riskFactors: sanitizeBoundedStringList(raw?.riskFactors, 10, 200, [
      'Requiere validación en entorno LAN contra rosters Tier-1.',
    ]),
    recommendation: clampText(
      raw?.recommendation ?? '',
      REPORT_PROPS.recommendation.maxLength ?? 200,
      'Convocar a tryouts controlados bajo revisión del cuerpo técnico.'
    ),
  };
}

export function buildFirestoreSafeId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'doc';
  const rand = Math.random().toString(36).slice(2, 10);
  return `${cleanPrefix}_${Date.now()}_${rand}`;
}

export function buildAiTaskFirestorePayload(input: {
  ownerUid: string;
  organizationId: string;
  userRole: VantsUserRole;
  prompt: string;
  targetAgent: AgentDomain;
  priority: number;
  reasoning: string;
  toolName: string;
  toolSummary: string;
  responseText: string;
  engineMode: EngineMode;
}) {
  if (!isValidFirestoreId(input.ownerUid)) {
    throw new Error('UID de operador inválido para ai_tasks.');
  }
  const safeRole: VantsUserRole = ALLOWED_ROLES.includes(input.userRole)
    ? input.userRole
    : 'head_coach';
  const safeDomain: AgentDomain = ALLOWED_DOMAINS.includes(input.targetAgent)
    ? input.targetAgent
    : 'scouting';
  const safePriority = Math.max(1, Math.min(5, Math.round(Number(input.priority) || 3)));

  return {
    ownerUid: input.ownerUid,
    organizationId: clampText(
      input.organizationId,
      AI_TASK_PROPS.organizationId.maxLength ?? 80,
      'vants_global_hq'
    ),
    userRole: safeRole,
    prompt: clampText(input.prompt, AI_TASK_PROPS.prompt.maxLength ?? 2000, 'Orden operativa'),
    targetAgent: safeDomain,
    priority: safePriority,
    reasoning: clampText(
      input.reasoning,
      AI_TASK_PROPS.reasoning.maxLength ?? 600,
      'Asignado por VantsOrchestrator.'
    ),
    status: 'pending_approval' as const,
    toolName: clampText(input.toolName, AI_TASK_PROPS.toolName.maxLength ?? 64, 'none'),
    toolSummary: clampText(
      input.toolSummary,
      AI_TASK_PROPS.toolSummary.maxLength ?? 1500,
      'Ejecución completada en espera de revisión humana.'
    ),
    responseText: clampText(
      input.responseText,
      AI_TASK_PROPS.responseText.maxLength ?? 6000,
      'Sin contenido.'
    ),
    engineMode:
      input.engineMode === 'firebase_ai_logic'
        ? ('firebase_ai_logic' as const)
        : ('server_gateway' as const),
  };
}

export function buildScoutingReportFirestorePayload(input: {
  ownerUid: string;
  taskId: string;
  report: ScoutingReport;
}) {
  if (!isValidFirestoreId(input.ownerUid) || !isValidFirestoreId(input.taskId)) {
    throw new Error('Identificadores inválidos para scouting_reports.');
  }
  const normalized = normalizeScoutingReport(input.report, {
    playerTag: input.report.playerTag,
    gameTitle: input.report.gameTitle,
    region: input.report.region,
  });

  return {
    ownerUid: input.ownerUid,
    taskId: input.taskId,
    ...normalized,
    status: 'pending_approval' as const,
  };
}

export function buildMatchEventFirestorePayload(input: {
  ownerUid: string;
  provider: MatchEventProvider;
  gameTitle: string;
  tournament: string;
  region: string;
  mvpTag: string;
  score: string;
  linkedTaskId: string;
}) {
  if (!isValidFirestoreId(input.ownerUid) || !isValidFirestoreId(input.linkedTaskId)) {
    throw new Error('Identificadores inválidos para match_events.');
  }
  const safeProvider: MatchEventProvider = ALLOWED_PROVIDERS.includes(input.provider)
    ? input.provider
    : 'riot';

  return {
    ownerUid: input.ownerUid,
    provider: safeProvider,
    gameTitle: clampText(input.gameTitle, EVENT_PROPS.gameTitle.maxLength ?? 64, 'Valorant'),
    tournament: clampText(
      input.tournament,
      EVENT_PROPS.tournament.maxLength ?? 100,
      'VCT Challengers LATAM'
    ),
    region: clampText(input.region, EVENT_PROPS.region.maxLength ?? 32, 'LATAM'),
    mvpTag: clampText(input.mvpTag, EVENT_PROPS.mvpTag.maxLength ?? 64, 'ViperX#LATAM'),
    score: clampText(input.score, EVENT_PROPS.score.maxLength ?? 32, '2-0'),
    status: 'processed' as const,
    linkedTaskId: input.linkedTaskId,
  };
}

export interface QuickTestScenario {
  id: string;
  title: string;
  subtitle: string;
  kind: 'dispatch' | 'webhook';
  request?: TaskRequest;
  webhookPayload?: {
    provider: MatchEventProvider;
    gameTitle: string;
    tournament: string;
    region: string;
    mvpTag: string;
    score: string;
  };
}

export const VANTS_QUICK_TESTS: QuickTestScenario[] = [
  {
    id: 'qt-scout-viperx',
    title: 'Analizar ViperX#LATAM',
    subtitle: 'head_coach · ScoutAgent + ScoutingReport',
    kind: 'dispatch',
    request: {
      organizationId: 'vants_global_hq',
      userRole: 'head_coach',
      prompt:
        'Analiza el perfil competitivo de ViperX#LATAM en Valorant (región LATAM), consulta su telemetría oficial y entrega un ScoutingReport estructurado recomendando si debemos ficharlo para Academia o Primer Equipo.',
      contextData: {
        playerTag: 'ViperX#LATAM',
        gameTitle: 'Valorant',
        region: 'LATAM',
      },
    },
  },
  {
    id: 'qt-sponsor-roi',
    title: 'ROI Patrocinador (600s · 15k)',
    subtitle: 'cmo · SponsorAgent + EMV USD',
    kind: 'dispatch',
    request: {
      organizationId: 'vants_global_hq',
      userRole: 'cmo',
      prompt:
        'Calcula el ROI y valor mediático estimado (EMV) para RedPulse Gaming con 600 segundos de logo en pantalla y 15000 espectadores concurrentes promedio a un CPM de 18 USD, y redacta un resumen ejecutivo para renovación comercial.',
      contextData: {
        brandName: 'RedPulse Gaming',
        logoScreenSeconds: 600,
        avgConcurrentViewers: 15000,
        cpmUsd: 18,
      },
    },
  },
  {
    id: 'qt-match-webhook',
    title: 'Webhook Partida Finalizada',
    subtitle: 'Riot API · match_events + ScoutAgent',
    kind: 'webhook',
    webhookPayload: {
      provider: 'riot',
      gameTitle: 'Valorant',
      tournament: 'VANTS Masters Playoffs LATAM',
      region: 'LATAM',
      mvpTag: 'ViperX#LATAM',
      score: '2-0',
    },
  },
  {
    id: 'qt-community-discord',
    title: 'Comunicado + Alerta Discord',
    subtitle: 'community_manager · CommunityAgent (ES/EN)',
    kind: 'dispatch',
    request: {
      organizationId: 'vants_global_hq',
      userRole: 'community_manager',
      targetPlatform: 'all',
      prompt:
        'Redacta un comunicado bilingüe (español e inglés) anunciando la victoria 2-0 de VANTS en semifinales y prepara la alerta para el canal anuncios-oficiales de Discord.',
      contextData: {
        channel: 'anuncios-oficiales',
        languages: ['es', 'en'],
      },
    },
  },
  {
    id: 'qt-tactics-draft',
    title: 'Plan Táctico y Draft Bo3',
    subtitle: 'head_coach · TacticsAgent + Counter-Strat',
    kind: 'dispatch',
    request: {
      organizationId: 'vants_global_hq',
      userRole: 'head_coach',
      targetPlatform: 'desktop',
      prompt:
        'Diseña un plan táctico y prioridades de draft/veto para Valorant en Ascent (Bo3 LATAM) contra un rival de agresión temprana y define el enfoque de scrims.',
      contextData: {
        gameTitle: 'Valorant',
        mapOrMode: 'Ascent / Bo3',
        opponentStyle: 'Agresión temprana',
        region: 'LATAM',
      },
    },
  },
  {
    id: 'qt-platform-omni',
    title: 'Arquitectura Web · Android · Desktop',
    subtitle: 'platform_architect · PlatformOpsAgent',
    kind: 'dispatch',
    request: {
      organizationId: 'vants_global_hq',
      userRole: 'platform_architect',
      targetPlatform: 'all',
      prompt:
        'Genera un plano técnico unificado para sincronizar VANTS Core en Web, App Android (Kotlin + Play Integrity) y Escritorio (Tauri/Electron) con baja latencia y aprobación HITL en tiempo real.',
      contextData: {
        platform: 'all',
        focusArea: 'Sincronización Web, Android y Escritorio',
      },
    },
  },
  {
    id: 'qt-competitive-intel',
    title: 'Benchmark vs Competidores',
    subtitle: 'esports_director · IntelAgent + Estrategia',
    kind: 'dispatch',
    request: {
      organizationId: 'vants_global_hq',
      userRole: 'esports_director',
      targetPlatform: 'all',
      prompt:
        'Compara VANTS Core frente a Blitz, Mobalytics y Faceit en la industria gaming y esports, detecta sus brechas y define las palancas clave para superarlos.',
      contextData: {
        vertical: 'Organizaciones de Esports y Torneos',
        primaryCompetitor: 'Blitz / Mobalytics / Faceit',
      },
    },
  },
  {
    id: 'qt-mobile-android-mlbb',
    title: 'Esports Móvil Android (MLBB)',
    subtitle: 'head_coach · TacticsAgent + Android',
    kind: 'dispatch',
    request: {
      organizationId: 'vants_global_hq',
      userRole: 'head_coach',
      targetPlatform: 'android',
      prompt:
        'Diseña estrategia de draft, rotaciones de Lord y flujo de aprobación desde App Android para nuestro equipo de Mobile Legends en playoffs LATAM.',
      contextData: {
        gameTitle: 'Mobile Legends',
        mapOrMode: 'Bo5 Playoffs',
        opponentStyle: 'Snowball temprano',
        region: 'LATAM',
      },
    },
  },
];

export const VANTS_SEED_TASKS: AiTaskRecord[] = [
  {
    id: 'task_seed_viperx',
    ownerUid: 'local_preview',
    organizationId: 'vants_global_hq',
    userRole: 'head_coach',
    prompt:
      'Evalúa el rendimiento de ViperX#LATAM en Valorant y recomienda si debemos presentar oferta para Academia VANTS.',
    targetAgent: 'scouting',
    priority: 4,
    reasoning:
      'Solicitud de evaluación competitiva de jugador y decisión deportiva; asignada exclusivamente a ScoutAgent.',
    status: 'pending_approval',
    toolName: 'fetchPlayerTelemetry',
    toolSummary: 'ViperX#LATAM · 45 partidas · WR 64.5% · KDA 1.48 · ACS 258.4 · HS 31.2%',
    responseText:
      'ViperX#LATAM presenta un perfil de alto impacto en LATAM (ACS 258.4, WR 64.5% y 29% de clutch). Se recomienda aprobar convocatoria a prueba técnica de 14 días antes de oferta formal.',
    engineMode: 'server_gateway',
    createdAtLabel: 'Hace 12 min',
    scoutingReport: {
      playerTag: 'ViperX#LATAM',
      gameTitle: 'Valorant',
      region: 'LATAM',
      performanceScore: 88.5,
      strengths: [
        'ACS sobresaliente de 258.4 en muestra estable de 45 partidas oficiales.',
        'Alta efectividad en situaciones de presión con 29.0% de clutch win rate.',
        'Precisión mecánica élite (31.2% headshot y KDA de 1.48).',
      ],
      riskFactors: [
        'Muestra concentrada en circuito regional LATAM; falta exposición internacional LAN.',
        'Posible alta competencia de ofertas durante ventana de transferencias.',
      ],
      recommendation: 'Oferta de tryout inmediato con proyección a Primer Equipo / Academia VANTS',
    },
  },
  {
    id: 'task_seed_sponsor',
    ownerUid: 'local_preview',
    organizationId: 'vants_global_hq',
    userRole: 'cmo',
    prompt:
      'Calcula el EMV de RedPulse Gaming tras 600s en pantalla con 15,000 espectadores concurrentes (CPM $18).',
    targetAgent: 'sponsorship',
    priority: 4,
    reasoning:
      'Consulta comercial de retorno mediático y valoración de marca patrocinadora; enrutada a SponsorAgent.',
    status: 'pending_approval',
    toolName: 'calculateSponsorRoi',
    toolSummary: 'RedPulse Gaming · 20 bloques de 30s · 300,000 impresiones equiv. · EMV $5,400.00 USD',
    responseText:
      'La activación de RedPulse Gaming generó 20 bloques equivalentes de 30s y 300,000 impresiones calificadas, alcanzando un EMV de $5,400.00 USD en la transmisión evaluada. Listo para revisión del CMO.',
    engineMode: 'server_gateway',
    createdAtLabel: 'Hace 28 min',
    sponsorRoi: calculateSponsorRoi('RedPulse Gaming', 600, 15000, 18),
  },
];

export const VANTS_SEED_REPORTS: ScoutingReportRecord[] = [
  {
    id: 'rep_seed_viperx',
    ownerUid: 'local_preview',
    taskId: 'task_seed_viperx',
    playerTag: 'ViperX#LATAM',
    gameTitle: 'Valorant',
    region: 'LATAM',
    performanceScore: 88.5,
    strengths: [
      'ACS sobresaliente de 258.4 en muestra estable de 45 partidas oficiales.',
      'Alta efectividad en situaciones de presión con 29.0% de clutch win rate.',
      'Precisión mecánica élite (31.2% headshot y KDA de 1.48).',
    ],
    riskFactors: [
      'Muestra concentrada en circuito regional LATAM; falta exposición internacional LAN.',
      'Posible alta competencia de ofertas durante ventana de transferencias.',
    ],
    recommendation: 'Oferta de tryout inmediato con proyección a Primer Equipo / Academia VANTS',
    status: 'pending_approval',
    createdAtLabel: 'Hace 12 min',
  },
];

export const VANTS_SEED_EVENTS: MatchEventRecord[] = [
  {
    id: 'evt_seed_riot_1',
    ownerUid: 'local_preview',
    provider: 'riot',
    gameTitle: 'Valorant',
    tournament: 'VANTS Masters Playoffs LATAM',
    region: 'LATAM',
    mvpTag: 'ViperX#LATAM',
    score: '2-0',
    status: 'processed',
    linkedTaskId: 'task_seed_viperx',
    createdAtLabel: 'Hace 14 min',
  },
];
