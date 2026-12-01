import {
  Crosshair,
  DollarSign,
  Globe,
  MessageSquare,
  Radar,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import type { AgentDomain, VantsToolName } from '../types/vantsCore';

/**
 * Fuente única de verdad para los 6 agentes de VANTS Core.
 * La usan el Hub de Agentes, la Matriz HUD y el chat VANTS AI para que
 * nombres, dominios, herramientas y prompts rápidos nunca diverjan.
 */
export interface VantsAgentSpec {
  id: 'scout' | 'tactics' | 'sponsor' | 'community' | 'platform' | 'intel';
  name: string;
  codename: string;
  domain: AgentDomain;
  role: string;
  mission: string;
  capabilities: string[];
  tools: VantsToolName[];
  quickPrompt: string;
  accentHex: string;
  accentClasses: string;
  icon: LucideIcon;
}

export const VANTS_AGENTS: VantsAgentSpec[] = [
  {
    id: 'scout',
    name: 'ScoutAgent',
    codename: 'SGT-01 · RADAR',
    domain: 'scouting',
    role: 'Telemetría, KDA/ACS y detección de talento',
    mission:
      'Convierte telemetría verificada en informes de scouting con puntaje, fortalezas y factores de riesgo antes de cada fichaje.',
    capabilities: ['Telemetría KDA / ACS / HS%', 'Detección de talento LATAM', 'Factores de riesgo por jugador'],
    tools: ['fetchPlayerTelemetry'],
    quickPrompt:
      'Evalúa telemetría de scouting para el roster principal de VALORANT y propón 2 fichajes con bajo riesgo.',
    accentHex: '#34d399',
    accentClasses: 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10',
    icon: Radar,
  },
  {
    id: 'tactics',
    name: 'TacticsAgent',
    codename: 'SGT-02 · VECTOR',
    domain: 'tactics',
    role: 'Draft, vetos de mapas y counter-strats',
    mission:
      'Diseña planes de veto, prioridad de draft y counter-strats con proyección de win rate por mapa y rival.',
    capabilities: ['Vetos y prioridad de draft', 'Counter-strats anti-operador', 'Win rate proyectado por mapa'],
    tools: ['simulateMatchupPlan'],
    quickPrompt:
      'Diseña plan de veto de mapas y counter-strat anti-operador para el próximo BO3 competitivo.',
    accentHex: '#ef4444',
    accentClasses: 'text-red-400 border-red-500/30 bg-red-500/10',
    icon: Crosshair,
  },
  {
    id: 'sponsor',
    name: 'SponsorAgent',
    codename: 'SGT-03 · PRISMA',
    domain: 'sponsorship',
    role: 'Valoración EMV en USD y activaciones comerciales',
    mission:
      'Traduce exposición de marca en impresiones equivalentes y valor mediático estimado para cerrar patrocinios con números.',
    capabilities: ['EMV en USD por bloque de 30s', 'Impresiones equivalentes', 'Paquetes de activación para marcas'],
    tools: ['calculateSponsorRoi'],
    quickPrompt:
      'Calcula proyección de EMV USD para el torneo mensual VANTS y propone paquete de activación para sponsors.',
    accentHex: '#fbbf24',
    accentClasses: 'text-amber-400 border-amber-500/30 bg-amber-500/10',
    icon: DollarSign,
  },
  {
    id: 'community',
    name: 'CommunityAgent',
    codename: 'SGT-04 · ECO',
    domain: 'community',
    role: 'Anuncios ES/EN, clips y engagement',
    mission:
      'Redacta comunicados bilingües de alto impacto y prepara alertas para Discord sin exponer webhooks en el cliente.',
    capabilities: ['Comunicados bilingües ES/EN', 'Alertas seguras a Discord', 'Engagement y clips de comunidad'],
    tools: ['publishDiscordAlert'],
    quickPrompt:
      'Redacta anuncio bilingüe ES/EN para Discord anunciando apertura de inscripciones del circuito VANTS.',
    accentHex: '#818cf8',
    accentClasses: 'text-indigo-400 border-indigo-500/30 bg-indigo-500/10',
    icon: MessageSquare,
  },
  {
    id: 'platform',
    name: 'PlatformOpsAgent',
    codename: 'SGT-05 · PULSE',
    domain: 'platform_ops',
    role: 'Sincronización Web · Android · Desktop Launcher',
    mission:
      'Audita el ecosistema multiplataforma y devuelve blueprints con presupuesto de latencia y controles de seguridad.',
    capabilities: ['Blueprints Web / Android / Desktop', 'Presupuesto de latencia objetivo', 'Controles de seguridad por plataforma'],
    tools: ['inspectPlatformBlueprint'],
    quickPrompt:
      'Audita estado de sincronización entre vants.cc, VANTS Launcher PC y App Android con alertas HITL.',
    accentHex: '#38bdf8',
    accentClasses: 'text-sky-400 border-sky-500/30 bg-sky-500/10',
    icon: Globe,
  },
  {
    id: 'intel',
    name: 'IntelAgent',
    codename: 'SGT-06 · LENS',
    domain: 'competitive_intel',
    role: 'Ventaja competitiva, meta y rivales del circuito',
    mission:
      'Vigila el meta, el desempeño de competidores gaming y las palancas concretas para mantener la ventaja de VANTS.',
    capabilities: ['Benchmark contra rivales', 'Lectura del meta actual', 'Palancas de diferenciación y monetización'],
    tools: ['benchmarkCompetitors'],
    quickPrompt:
      'Genera informe de inteligencia competitiva sobre tendencias del meta actual y ventaja táctica VANTS.',
    accentHex: '#e879f9',
    accentClasses: 'text-fuchsia-400 border-fuchsia-500/30 bg-fuchsia-500/10',
    icon: Sparkles,
  },
];

export function getVantsAgentByDomain(domain: string): VantsAgentSpec | undefined {
  return VANTS_AGENTS.find((agent) => agent.domain === domain);
}

export function getVantsAgentById(id: string): VantsAgentSpec | undefined {
  return VANTS_AGENTS.find((agent) => agent.id === id);
}

/** Preguntas rápidas de la Guía Web que responde VANTS AI sin motor de IA (respuesta local). */
export interface VantsGuideFaq {
  id: string;
  question: string;
  answer: string;
  matchKeywords: string[];
}

export const VANTS_GUIDE_FAQS: VantsGuideFaq[] = [
  {
    id: 'vincular',
    question: '¿Cómo vinculo mi cuenta de FACEIT, Riot o Twitch?',
    answer:
      'Entra a vants.cc con tu sesión → Perfil → Vincular sesión. Autoriza con OAuth (FACEIT, Riot o Twitch) y tu identidad queda unida a tu cuenta VANTS. Con el vínculo activo se sincronizan estadísticas, insignias y elegibilidad para torneos; puedes revocarlo cuando quieras desde el mismo panel.',
    matchKeywords: ['vincul', 'faceit', 'riot', 'twitch', 'cuenta', 'conectar', 'sesion', 'steam'],
  },
  {
    id: 'torneos',
    question: '¿Cómo funcionan los torneos y el bracket?',
    answer:
      'Los torneos se publican en la sección Torneos de vants.cc. Al inscribir tu equipo se genera el bracket automáticamente; los resultados oficiales entran por webhooks (FACEIT / Riot) y el MVP de cada partida queda registrado para que ScoutAgent lo evalúe. Los cambios de bracket se reflejan en vivo para todos los participantes.',
    matchKeywords: ['torneo', 'bracket', 'inscripcion', 'inscribir', 'copa', 'competiti', 'partida'],
  },
  {
    id: 'clips',
    question: '¿Cómo subo mis clips y cambio mi insignia?',
    answer:
      'Sube tus clips desde la sección Clips (botón + en la web o en VANTS PC). Cuando el clip pasa revisión aparece en tu perfil y suma hacia la insignia del periodo. La insignia que se muestra públicamente se cambia en Perfil → Insignias eligiendo la que ya desbloqueaste.',
    matchKeywords: ['clip', 'insignia', 'subir', 'badge', 'video', 'highlight'],
  },
  {
    id: 'cloud',
    question: '¿Qué incluye mi perfil y cómo funciona VANTS Cloud?',
    answer:
      'Tu perfil guarda progreso, estadísticas, insignias, clips y preferencias. VANTS Cloud sincroniza tu configuración y progreso entre la web, VANTS PC (launcher de escritorio) y la app Android usando la misma cuenta, para que retomes donde quedaste en cualquier dispositivo.',
    matchKeywords: ['perfil', 'cloud', 'progreso', 'plan', 'planes', 'sincroniza', 'android', 'launcher', 'pc'],
  },
  {
    id: 'agentes',
    question: '¿Qué agentes de IA tiene VANTS?',
    answer:
      'VANTS Core opera con 6 agentes especializados: ScoutAgent (telemetría y fichajes), TacticsAgent (draft y counter-strats), SponsorAgent (EMV y activaciones), CommunityAgent (anuncios ES/EN y Discord), PlatformOpsAgent (Web · Android · Desktop) e IntelAgent (meta y rivales). Escribe una orden aquí y el VantsOrchestrator la enruta al agente correcto; toda salida queda en cola HITL hasta que la apruebes.',
    matchKeywords: ['agente', 'agentes', 'quien eres', 'que puedes', 'equipo de ia', 'ia de vants'],
  },
];

/** Verbos imperativos: si el mensaje empieza así es una orden para los agentes, no una pregunta. */
const IMPERATIVE_ORDER_VERBS = [
  'redacta',
  'evalua',
  'analiza',
  'analizar',
  'genera',
  'disena',
  'calcula',
  'publica',
  'audita',
  'crea',
  'prepara',
  'escribe',
  'planifica',
  'optimiza',
  'compara',
  'investiga',
  'despacha',
  'lanza',
  'evaluar',
  'supervisa',
];

export function matchGuideFaq(text: string): VantsGuideFaq | undefined {
  const normalized = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  // Las órdenes operativas (verbo imperativo) van SIEMPRE al motor de agentes;
  // la Guía Web solo responde preguntas de ayuda, nunca secuestra una orden.
  const firstWord = normalized.trim().split(/\s+/)[0] ?? '';
  if (IMPERATIVE_ORDER_VERBS.includes(firstWord)) {
    return undefined;
  }

  return VANTS_GUIDE_FAQS.find((faq) => faq.matchKeywords.some((kw) => normalized.includes(kw)));
}
