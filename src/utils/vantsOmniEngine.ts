import type {
  CompetitiveBenchmarkResult,
  PlatformBlueprintResult,
  TacticalMatchupPlan,
  TargetPlatform,
} from '../types/vantsCore';
import type { ZipFileEntry } from './zipBuilder';

export interface OmniPlatformSpec {
  id: Exclude<TargetPlatform, 'all'>;
  name: string;
  tagline: string;
  runtime: string;
  securityLayer: string;
  syncStrategy: string;
  targetLatencyMs: number;
  offlineCapability: string;
  capabilities: string[];
  filename: string;
  language: 'ts' | 'kotlin';
  codeSnippet: string;
  auditPrompt: string;
}

export interface CompetitorMatrixRow {
  dimension: string;
  category: 'ia' | 'multiplataforma' | 'esports' | 'negocio';
  vantsCore: string;
  overlays: string;
  tournaments: string;
  genericBots: string;
}

export interface IndustryPlaybook {
  id: string;
  vertical: string;
  audience: string;
  primaryCompetitor: string;
  objective: string;
  vantsMechanism: string;
  measurableEdge: string;
  prompt: string;
  role: 'esports_director' | 'head_coach' | 'platform_architect' | 'cmo';
  platform: TargetPlatform;
}

const MATCHUP_LIBRARY: Record<
  string,
  {
    baseWinRate: number;
    draftPriority: string[];
    counterActions: string[];
    scrimFocus: string;
  }
> = {
  valorant: {
    baseWinRate: 57.4,
    draftPriority: [
      'Priorizar doble controlador o iniciador de información en mapas abiertos (Ascent/Lotus).',
      'Bloquear el comfort pick de Duelist agresivo del rival en segunda rotación.',
      'Mantener economía sincronizada para ronda bonus y anti-eco con utilidad completa.',
    ],
    counterActions: [
      'Romper el tempo temprano con default pasivo de 35s y castigo de rotaciones tardías.',
      'Re-agrupar utilidad de retake en sitio débil en lugar de forzar duelos 1v1 aislados.',
      'Ajustar timings de lurking en medio cuando el rival sobrecargue el sitio A.',
    ],
    scrimFocus: 'Simular 12 rondas de post-plant 3v3 y retakes coordinados bajo economía forzada.',
  },
  'league of legends': {
    baseWinRate: 56.1,
    draftPriority: [
      'Asegurar prioridad de carril medio/bot en fase 1 para controlar primeros dragones y larvas.',
      'Reservar último pick del lado rojo para counter directo en top o soporte de disengage.',
      'Combinar escalado lateral con herramienta de iniciación confiable en peleas de Barón.',
    ],
    counterActions: [
      'Tracking de ruta de jungla nivel 1–4 con visión profunda en campamentos de salida.',
      'Forzar oleadas lentas (slow push) 45s antes de cada objetivo neutral.',
      'Evitar escaramuzas en desventaja numérica antes del segundo ítem del tirador.',
    ],
    scrimFocus: 'Practicar transiciones de minuto 14 a 22 alrededor de heraldo, torretas y visión de río.',
  },
  'counter-strike 2': {
    baseWinRate: 55.8,
    draftPriority: [
      'Forzar veto sobre el mapa con mayor porcentaje de victoria del rival en el último trimestre.',
      'Elegir mapa con fuerte estructura CT y control de utilidad en medio.',
      'Definir protocolo de compras forzadas únicamente con utilidad mínima de ejecución.',
    ],
    counterActions: [
      'Alternar agresiones tempranas de información con setups de crossfire profundos.',
      'Guardar humo/molotov para frenar ejecuciones rápidas de últimos 25 segundos.',
      'Castigar repeticiones de lurker rival con parejas de trade instantáneo.',
    ],
    scrimFocus: 'Refinar ejecuciones sincronizadas en sitio B y disciplina de trade-fragging en retakes.',
  },
  'mobile legends': {
    baseWinRate: 58.6,
    draftPriority: [
      'Bloquear junglas de alto snowball temprano y asegurar roamer con iniciación de área.',
      'Equilibrar daño mágico/físico para evitar itemización defensiva barata del rival.',
      'Priorizar tirador con movilidad propia ante composiciones de pick-off.',
    ],
    counterActions: [
      'Invadir únicamente con prioridad de línea media confirmada y control de tortuga.',
      'Proteger la jungla de escalado durante los primeros 4 minutos con visión de roamer.',
      'Cerrar partidas antes del minuto 16 forzando Lord mejorado con oleadas sincronizadas.',
    ],
    scrimFocus: 'Coordinar rotaciones de 3 jugadores en línea de oro y setups de Lord sin sobreextensión.',
  },
};

export function simulateMatchupPlan(
  gameTitle = 'Valorant',
  mapOrMode = 'Ascent / Bo3',
  opponentStyle = 'Agresión temprana',
  region = 'LATAM'
): TacticalMatchupPlan {
  const cleanGame = gameTitle.trim() || 'Valorant';
  const cleanMap = mapOrMode.trim() || 'Bo3 Competitivo';
  const cleanStyle = opponentStyle.trim() || 'Agresión temprana';
  const cleanRegion = region.trim() || 'LATAM';

  const normalizedKey = cleanGame.toLowerCase();
  const preset =
    Object.entries(MATCHUP_LIBRARY).find(([key]) => normalizedKey.includes(key))?.[1] ??
    MATCHUP_LIBRARY.valorant;

  const styleAdjustment = cleanStyle.toLowerCase().includes('macro')
    ? 1.2
    : cleanStyle.toLowerCase().includes('agres')
      ? 2.1
      : 0.8;
  const projectedWinRatePct = Number(
    Math.max(42, Math.min(78, preset.baseWinRate + styleAdjustment)).toFixed(1)
  );

  return {
    gameTitle: cleanGame,
    mapOrMode: cleanMap,
    opponentStyle: cleanStyle,
    region: cleanRegion,
    projectedWinRatePct,
    draftPriority: preset.draftPriority,
    counterActions: preset.counterActions,
    scrimFocus: preset.scrimFocus,
  };
}

export function inspectPlatformBlueprint(
  platform: TargetPlatform = 'all',
  focusArea = 'Sincronización omnicanal y baja latencia'
): PlatformBlueprintResult {
  const cleanFocus = focusArea.trim() || 'Sincronización omnicanal y baja latencia';

  if (platform === 'android') {
    return {
      platform: 'android',
      focusArea: cleanFocus,
      stackSummary:
        'Kotlin + Jetpack Compose + Firebase AI Logic Android SDK + Play Integrity App Check + Cloud Firestore offline cache',
      targetLatencyMs: 140,
      securityControls: [
        'Firebase App Check nativo con Play Integrity API para bloquear clientes alterados o emuladores abusivos.',
        'Autenticación federada con Google Sign-In y reglas Firestore aisladas por ownerUid.',
        'Cero claves privadas en BuildConfig o APK; webhooks y APIs de terceros ejecutadas en Gateway Seguro.',
      ],
      syncArchitecture: [
        'Persistencia local automática de Firestore para revisar colas HITL y Scouting Reports sin conexión.',
        'Notificaciones push FCM ante nuevas tareas pending_approval o alertas críticas de torneo.',
        'Contratos JSON compartidos con Web y Escritorio para paridad 1:1 en respuestas de los 6 agentes.',
      ],
      deliverables: [
        'Cliente Kotlin VantsCoreClient.kt listo para Jetpack Compose.',
        'Interceptor de cabecera App Check + reintento con respaldo multi-modelo.',
        'Módulo de sincronización offline-first para ai_tasks y scouting_reports.',
      ],
    };
  }

  if (platform === 'desktop') {
    return {
      platform: 'desktop',
      focusArea: cleanFocus,
      stackSummary:
        'Tauri / Electron + TypeScript Bridge + Ingesta local de partidas (Riot/Steam) + Overlay táctico de bajo consumo CPU',
      targetLatencyMs: 95,
      securityControls: [
        'Aislamiento de contexto (contextIsolation) sin exponer tokens de servidor en el renderer del overlay.',
        'Firma de eventos de partida hacia /api/vants/webhooks/match-finished con verificación reCAPTCHA y validación de esquema.',
        'Modo solo lectura sobre APIs locales oficiales del cliente de juego para cumplimiento estricto anti-cheat.',
      ],
      syncArchitecture: [
        'Bridge local que captura eventos de fin de partida y los encola con reintento exponencial al Gateway.',
        'Overlay compacto en segundo monitor para coaches y jugadores mostrando decisiones aprobadas en Firestore.',
        'Sincronización en tiempo real con Web y Android mediante el mismo proyecto Firebase.',
      ],
      deliverables: [
        'Adaptador vants-desktop-bridge.ts para Tauri/Electron.',
        'Watcher seguro de eventos post-partida con despacho automático a ScoutAgent y TacticsAgent.',
        'Perfil de bajo consumo (<2% CPU) compatible con transmisiones OBS y scrims LAN.',
      ],
    };
  }

  if (platform === 'web') {
    return {
      platform: 'web',
      focusArea: cleanFocus,
      stackSummary:
        'React 19 + TypeScript + Vite + Express Gateway Seguro + Firebase AI Logic Web SDK + App Check reCAPTCHA Enterprise',
      targetLatencyMs: 120,
      securityControls: [
        'App Check Web con ReCaptchaEnterpriseProvider + validación CreateAssessment en servidor (/api/recaptcha/assess).',
        'Fallback automático entre Gateway Seguro y Firebase AI Logic SDK con resiliencia multi-modelo.',
        'Gobernanza Human-in-the-Loop con bloqueo terminal en firestore.rules tras aprobar o rechazar.',
      ],
      syncArchitecture: [
        'Listeners en tiempo real (onSnapshot) sobre ai_tasks, scouting_reports y match_events.',
        'Rutas /api/* con respuesta JSON estricta y protección de secretos exclusivamente en variables de servidor.',
        'Panel operativo responsive listo para desktop 1440px y móvil 390px.',
      ],
      deliverables: [
        'Centro de mando omnicanal con 6 agentes especializados.',
        'Motor de respaldo automático ante picos 500/429 de modelos.',
        'Kit descargable de contratos compartidos para Web, Android y Escritorio.',
      ],
    };
  }

  return {
    platform: 'all',
    focusArea: cleanFocus,
    stackSummary:
      'Núcleo unificado VANTS Core: Web (React/Vite) + Android (Kotlin/Compose) + Escritorio (Tauri/Electron) sincronizados vía Firestore y Gateway Seguro',
    targetLatencyMs: 115,
    securityControls: [
      'Atestación nativa por plataforma: reCAPTCHA Enterprise (Web), Play Integrity (Android) y sesiones verificadas (Escritorio).',
      'Mínimo privilegio por agente: cada uno de los 6 agentes solo accede a su herramienta declarada.',
      'Cero secretos en clientes; todas las claves privadas (Gemini, Discord, Riot, reCAPTCHA) aisladas en servidor.',
    ],
    syncArchitecture: [
      'Fuente única de verdad en Cloud Firestore (ai_tasks, scouting_reports, match_events) con actualización instantánea en las 3 plataformas.',
      'Contrato TypeScript/JSON idéntico entre Web, Kotlin Android y Desktop Bridge.',
      'Cola Human-in-the-Loop compartida: un evento capturado en Escritorio puede ser aprobado desde Android o Web.',
    ],
    deliverables: [
      'SDK multiplataforma unificado (/api/kits/vants-omni-sdk.zip).',
      'Matriz de integridad de seguridad por cliente.',
      'Hoja de ruta de despliegue sincronizado para torneos, clubes y estudios gaming.',
    ],
  };
}

export function benchmarkCompetitors(
  vertical = 'Organizaciones de Esports y Torneos',
  primaryCompetitor = 'Blitz / Mobalytics / Faceit'
): CompetitiveBenchmarkResult {
  const cleanVertical = vertical.trim() || 'Organizaciones de Esports y Torneos';
  const cleanCompetitor = primaryCompetitor.trim() || 'Blitz / Mobalytics / Faceit';

  return {
    vertical: cleanVertical,
    primaryCompetitor: cleanCompetitor,
    vantsEdgeSummary:
      `VANTS Core unifica en una sola IA gobernada lo que ${cleanCompetitor} fragmentan en 4 herramientas separadas: scouting, táctica, ROI de patrocinios, comunidad y despliegue Web + Android + Escritorio.`,
    differentiationLevers: [
      'Orquestación multi-agente de 6 dominios con herramientas determinísticas (telemetría, EMV USD, draft, plataforma, mercado).',
      'Aprobación humana (HITL) auditable en Firestore con bloqueo terminal: evita errores públicos o fichajes sin validación.',
      'Paridad real Web + Android + Escritorio desde un mismo contrato y proyecto Firebase, sin depender de overlays pesados.',
      'Resiliencia automática multi-modelo y doble motor (Gateway Seguro + Firebase AI Logic) para cero caídas durante torneos en vivo.',
    ],
    competitorWeaknesses: [
      'Overlays tradicionales (Blitz/Mobalytics) se enfocan solo en estadísticas individuales de PC y carecen de gestión comercial, EMV o flujo para clubes.',
      'Plataformas de torneos (Faceit/Challengermode) gestionan brackets, pero no ofrecen IA multi-agente para coaching, patrocinios y comunidad bilingüe.',
      'Bots genéricos de Discord carecen de seguridad empresarial, memoria estructurada y control Human-in-the-Loop.',
    ],
    monetizationAngle:
      'Modelo B2B2C escalable: suscripción Pro para jugadores/coaches (Web + Android + Desktop) + licencias Enterprise para clubes, organizadores y marcas patrocinadoras basadas en reportes EMV auditables.',
  };
}

export const OMNI_PLATFORM_SPECS: OmniPlatformSpec[] = [
  {
    id: 'web',
    name: 'Web App & Centro de Mando',
    tagline: 'SPA/PWA de operaciones en vivo para coaches, CMOs y directores de esports.',
    runtime: 'React 19 · TypeScript · Vite · Express Gateway · Firebase AI Logic',
    securityLayer: 'Firebase App Check (reCAPTCHA Enterprise) + CreateAssessment en servidor',
    syncStrategy: 'onSnapshot en tiempo real + fallback automático entre Gateway y SDK cliente',
    targetLatencyMs: 120,
    offlineCapability: 'Estado optimista y caché local de cola HITL',
    capabilities: [
      'Orquestación de 6 agentes (Scout, Sponsor, Community, Tactics, PlatformOps, Intel)',
      'Aprobación Human-in-the-Loop sincronizada al instante con Firestore',
      'Panel de webhooks para Riot, Steam, Faceit, Twitch, YouTube y Discord',
      'Respaldo multi-modelo automático ante saturación 500/429',
    ],
    filename: 'web/vantsWebClient.ts',
    language: 'ts',
    codeSnippet: `export async function dispatchVantsOrder(payload: {
  organizationId: string;
  userRole: 'head_coach' | 'cmo' | 'community_manager' | 'esports_director' | 'platform_architect';
  targetPlatform: 'web' | 'android' | 'desktop' | 'all';
  prompt: string;
  recaptchaToken?: string;
}) {
  const response = await fetch('/api/vants/dispatch', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(payload.recaptchaToken ? { 'X-Recaptcha-Token': payload.recaptchaToken } : {}),
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error('Error despachando orden a VANTS Core');
  return response.json();
}`,
    auditPrompt:
      'Audita la arquitectura Web de VANTS Core (React + Vite + Gateway Seguro + Firebase App Check) y entrega un plan concreto para mantener latencia por debajo de 150ms durante transmisiones de torneos con alto tráfico.',
  },
  {
    id: 'android',
    name: 'App Android Nativa',
    tagline: 'Compañero móvil para aprobación HITL en movimiento, esports móviles y alertas push.',
    runtime: 'Kotlin · Jetpack Compose · Firebase Android SDK · Play Integrity',
    securityLayer: 'Firebase App Check con Play Integrity API + Google Sign-In',
    syncStrategy: 'Firestore Offline Persistence + FCM Push al crearse tareas pending_approval',
    targetLatencyMs: 140,
    offlineCapability: 'Lectura y revisión offline completa con sincronización al reconectar',
    capabilities: [
      'Aprobar o rechazar tareas críticas del club desde el teléfono en segundos',
      'Scouting y táctica nativa para títulos mobile (MLBB, Free Fire, Wild Rift, CODM)',
      'Protección anti-abuso vía Play Integrity enlazada al mismo proyecto Firebase',
      'Cero claves privadas compiladas en el APK/AAB',
    ],
    filename: 'android/VantsCoreClient.kt',
    language: 'kotlin',
    codeSnippet: `package com.vantscore.sdk

import com.google.firebase.Firebase
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.GenerativeBackend
import com.google.firebase.appcheck.FirebaseAppCheck
import com.google.firebase.appcheck.playintegrity.PlayIntegrityAppCheckProviderFactory

class VantsAndroidCore {
    fun initAppCheck() {
        FirebaseAppCheck.getInstance().installAppCheckProviderFactory(
            PlayIntegrityAppCheckProviderFactory.getInstance()
        )
    }

    suspend fun requestTacticalBrief(prompt: String): String {
        val model = Firebase.ai(backend = GenerativeBackend.googleAI())
            .generativeModel(modelName = "gemini-3.1-flash-lite")
        val response = model.generateContent(prompt)
        return response.text.orEmpty()
    }
}`,
    auditPrompt:
      'Diseña el plano operativo para la app Android de VANTS Core (Kotlin + Jetpack Compose + Play Integrity + Firestore offline) optimizada para esports móviles en LATAM y aprobación HITL desde móvil.',
  },
  {
    id: 'desktop',
    name: 'App de Escritorio & Companion',
    tagline: 'Cliente Windows/macOS de bajo consumo con ingesta post-partida y overlay para coaches.',
    runtime: 'Tauri / Electron · TypeScript Bridge · Ingesta local Riot/Steam/Faceit',
    securityLayer: 'Context Isolation + cumplimiento anti-cheat solo lectura + tokens verificados',
    syncStrategy: 'Cola local con reintento exponencial → Webhook VANTS Core → Firestore',
    targetLatencyMs: 95,
    offlineCapability: 'Buffer local de partidas cuando falla la red en torneos LAN',
    capabilities: [
      'Detección automática de fin de partida y disparo directo a ScoutAgent y TacticsAgent',
      'Overlay de segundo monitor para cuerpo técnico sin interferir con FPS ni OBS',
      'Sincronización inmediata con el centro de mando Web y notificaciones Android',
      'Empaquetado limpio para Windows (.exe/.msi) y macOS (.dmg)',
    ],
    filename: 'desktop/vantsDesktopBridge.ts',
    language: 'ts',
    codeSnippet: `export interface DesktopMatchFinishEvent {
  provider: 'riot' | 'steam' | 'faceit';
  gameTitle: string;
  tournament: string;
  region: string;
  mvpTag: string;
  score: string;
}

export async function forwardMatchToVantsCore(
  gatewayBaseUrl: string,
  event: DesktopMatchFinishEvent
) {
  const endpoint = \`\${gatewayBaseUrl.replace(/\\/$/, '')}/api/vants/webhooks/match-finished\`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(event),
  });
  if (!res.ok) throw new Error(\`Gateway devolvió HTTP \${res.status}\`);
  return res.json();
}`,
    auditPrompt:
      'Define la arquitectura de la app de escritorio de VANTS Core (Tauri/Electron) con ingesta segura post-partida, compatibilidad anti-cheat y sincronización en tiempo real con Web y Android.',
  },
];

export const COMPETITOR_MATRIX_ROWS: CompetitorMatrixRow[] = [
  {
    dimension: 'Orquestación multi-agente (6 dominios)',
    category: 'ia',
    vantsCore: 'Router JSON + 6 agentes con herramientas aisladas',
    overlays: 'Solo métricas individuales por partida',
    tournaments: 'Sin agentes de IA especializados',
    genericBots: 'Prompt único sin separación de privilegios',
  },
  {
    dimension: 'Cobertura Web + Android + Escritorio',
    category: 'multiplataforma',
    vantsCore: 'Núcleo unificado + SDK para Web, Kotlin y Desktop',
    overlays: 'Enfocados casi exclusivamente en PC Windows',
    tournaments: 'Web básica; experiencia móvil limitada',
    genericBots: 'Atrapados dentro de chats de Discord',
  },
  {
    dimension: 'Gobernanza Human-in-the-Loop (HITL)',
    category: 'ia',
    vantsCore: 'Aprobación obligatoria y bloqueo terminal en Firestore',
    overlays: 'No aplica',
    tournaments: 'Flujos manuales sin auditoría IA',
    genericBots: 'Publican sin revisión humana estructurada',
  },
  {
    dimension: 'Scouting + Táctica + Draft multi-juego',
    category: 'esports',
    vantsCore: 'PC y Mobile (Valorant, LoL, CS2, MLBB) estructurado',
    overlays: 'Limitado a pocos títulos PC',
    tournaments: 'Solo tablas de resultados y brackets',
    genericBots: 'Respuestas genéricas sin telemetría',
  },
  {
    dimension: 'Valoración comercial EMV y Patrocinios',
    category: 'negocio',
    vantsCore: 'Cálculo exacto de bloques 30s, impresiones y EMV USD',
    overlays: 'No incluido',
    tournaments: 'Reportes estáticos manuales',
    genericBots: 'No incluido',
  },
  {
    dimension: 'Seguridad y continuidad en torneos',
    category: 'multiplataforma',
    vantsCore: 'App Check + reCAPTCHA Enterprise + fallback multi-modelo',
    overlays: 'Dependiente de publicidad e inyección local',
    tournaments: 'Sin capa de inferencia IA resiliente',
    genericBots: 'Sin atestación de cliente ni aislamiento',
  },
];

export const INDUSTRY_PLAYBOOKS: IndustryPlaybook[] = [
  {
    id: 'pb-pro-clubs',
    vertical: 'Clubes y Organizaciones Pro',
    audience: 'Head Coaches, Directores Deportivos y Analistas',
    primaryCompetitor: 'Blitz / Mobalytics / Hojas de cálculo manuales',
    objective: 'Unificar scouting de talento, preparación de draft/veto y aprobaciones directivas en una sola consola.',
    vantsMechanism: 'ScoutAgent + TacticsAgent conectados a la cola HITL en Web y Android.',
    measurableEdge: 'Reduce el ciclo de evaluación de talento y preparación de rival de horas a minutos con trazabilidad.',
    prompt:
      'Analiza cómo VANTS Core supera a Blitz y Mobalytics para clubes profesionales de esports combinando scouting, táctica y aprobación HITL en Web, Android y Escritorio.',
    role: 'esports_director',
    platform: 'all',
  },
  {
    id: 'pb-tournaments',
    vertical: 'Organizadores de Torneos y Ligas',
    audience: 'Productores de Broadcast y Directores de Torneo',
    primaryCompetitor: 'Faceit / Challengermode / Flujos manuales',
    objective: 'Automatizar cobertura post-partida, reportes MVP, comunicados bilingües y cálculo EMV para sponsors.',
    vantsMechanism: 'Webhooks de partida → ScoutAgent + CommunityAgent + SponsorAgent en paralelo.',
    measurableEdge: 'Entrega reportes EMV auditables y anuncios ES/EN listos para aprobar segundos después de cada serie.',
    prompt:
      'Construye una estrategia competitiva para posicionar a VANTS Core por encima de Faceit y Challengermode en operación automatizada de torneos y monetización de patrocinios.',
    role: 'cmo',
    platform: 'web',
  },
  {
    id: 'pb-mobile-esports',
    vertical: 'Esports Móviles (LATAM & Global)',
    audience: 'Equipos y comunidades de MLBB, Free Fire, CODM y Wild Rift',
    primaryCompetitor: 'Herramientas solo-PC y grupos desorganizados',
    objective: 'Llevar inteligencia competitiva, scouting y aprobaciones directamente a Android nativo con soporte offline.',
    vantsMechanism: 'App Android (Kotlin + Play Integrity + Firestore) conectada al mismo VantsOrchestrator.',
    measurableEdge: 'Cubre el mercado móvil de mayor crecimiento donde los overlays tradicionales de PC no operan.',
    prompt:
      'Genera un plan táctico y de plataforma Android para dominar el segmento de esports móviles en LATAM con VANTS Core en Mobile Legends y Free Fire.',
    role: 'platform_architect',
    platform: 'android',
  },
  {
    id: 'pb-studios',
    vertical: 'Estudios Gaming y Publishers',
    audience: 'Equipos de LiveOps, Comunidad y Producto',
    primaryCompetitor: 'Bots aislados de Discord y dashboards fragmentados',
    objective: 'Operar comunidad multilingüe, eventos competitivos y analítica de creadores desde un núcleo seguro.',
    vantsMechanism: 'Gateway Seguro + App Check + CommunityAgent + IntelAgent con control HITL.',
    measurableEdge: 'Gobernanza empresarial sin exponer webhooks ni API keys en clientes Web, Android o Escritorio.',
    prompt:
      'Evalúa la ventaja competitiva de VANTS Core para estudios gaming y equipos de LiveOps frente a bots aislados de Discord y dashboards tradicionales.',
    role: 'esports_director',
    platform: 'desktop',
  },
];

export function buildOmniSdkZipEntries(projectId = 'semiotic-ion-508913-r1'): ZipFileEntry[] {
  const safeProjectId = projectId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'vants-core-project';
  const webSpec = OMNI_PLATFORM_SPECS.find((s) => s.id === 'web')!;
  const androidSpec = OMNI_PLATFORM_SPECS.find((s) => s.id === 'android')!;
  const desktopSpec = OMNI_PLATFORM_SPECS.find((s) => s.id === 'desktop')!;

  return [
    {
      path: 'vants-omni-sdk/README.md',
      content: `# VANTS Core — Kit SDK Multiplataforma (Web · Android · Escritorio)

Proyecto Firebase objetivo: \`${safeProjectId}\`

## Contenido del Kit
- \`shared/vantsContracts.ts\`: Contratos estrictos de los 6 agentes (\`scouting\`, \`sponsorship\`, \`community\`, \`tactics\`, \`platform_ops\`, \`competitive_intel\`).
- \`web/vantsWebClient.ts\`: Cliente TypeScript para la Web App y Gateway Seguro.
- \`android/VantsCoreClient.kt\`: Cliente Kotlin + Play Integrity + Firebase AI Logic para Android.
- \`desktop/vantsDesktopBridge.ts\`: Bridge Tauri/Electron de ingesta post-partida.
- \`.env.example\`: Variables requeridas (sin secretos embebidos).

## Regla de Seguridad
Nunca incrustes claves privadas (\`GEMINI_API_KEY\`, \`RECAPTCHA_ENTERPRISE_API_KEY\`, \`DISCORD_WEBHOOK_URL\`) en clientes Web, APK Android ni ejecutables de escritorio.
`,
    },
    {
      path: 'vants-omni-sdk/shared/vantsContracts.ts',
      content: `export type AgentDomain =
  | 'scouting'
  | 'sponsorship'
  | 'community'
  | 'tactics'
  | 'platform_ops'
  | 'competitive_intel';

export type TargetPlatform = 'all' | 'web' | 'android' | 'desktop';

export interface VantsDispatchRequest {
  organizationId: string;
  userRole:
    | 'head_coach'
    | 'cmo'
    | 'community_manager'
    | 'automated_tournament_system'
    | 'esports_director'
    | 'platform_architect';
  targetPlatform?: TargetPlatform;
  prompt: string;
  contextData?: Record<string, unknown>;
}
`,
    },
    {
      path: `vants-omni-sdk/${webSpec.filename}`,
      content: `${webSpec.codeSnippet}\n`,
    },
    {
      path: `vants-omni-sdk/${androidSpec.filename}`,
      content: `${androidSpec.codeSnippet}\n`,
    },
    {
      path: `vants-omni-sdk/${desktopSpec.filename}`,
      content: `${desktopSpec.codeSnippet}\n`,
    },
    {
      path: 'vants-omni-sdk/.env.example',
      content: `# Configura estas claves solo en tu servidor o gestor de secretos (nunca en clientes)
FIREBASE_PROJECT_ID="${safeProjectId}"
GEMINI_API_KEY=""
RECAPTCHA_ENTERPRISE_API_KEY=""
RECAPTCHA_MIN_SCORE="0.5"
DISCORD_WEBHOOK_URL=""
`,
    },
  ];
}
