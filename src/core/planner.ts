/**
 * TaskPlanner — clasificación y planificación de misiones.
 *
 * 1) Intenta el plan con el modelo central (esquema estricto).
 * 2) Si el modelo no está disponible, cae a un planificador determinístico por
 *    palabras clave, de modo que la misión nunca se pierde por fallo del modelo.
 */
import type { MissionPlan, AgentId } from './contracts';
import { ORCHESTRATOR_PLANNER_PROMPT } from './prompts';
import { MISSION_PLAN_SCHEMA } from './schemas';
import type { ModelGateway } from './model-gateway';
import { validatePlan, normalizeAgentList } from './validator';

const DOMAIN_KEYWORDS: Record<AgentId, string[]> = {
  scout: ['jugador', 'jugadores', 'fichaje', 'scouting', 'telemetria', 'talento', 'roster', 'mvp', 'evaluar jugador', 'analisis de jugador', 'kda', 'acs'],
  tactics: ['tactica', 'tactico', 'estrategia', 'draft', 'veto', 'mapa', 'counter', 'scrim', 'composicion', 'counter-strat', 'bo3'],
  sponsor: ['sponsor', 'patrocin', 'emv', 'roi', 'marca', 'comercial', 'ingreso', 'monetiza', 'cpm', 'activacion'],
  community: ['comunidad', 'discord', 'anuncio', 'comunicado', 'publicar', 'publicacion', 'redes', 'engagement', 'twitch', 'youtube', 'comunicar'],
  platform_ops: ['plataforma', 'infraestructura', 'sincroniza', 'latencia', 'despliegue', 'deploy', 'uptime', 'android', 'desktop', 'launcher', 'produccion'],
  intel: ['competencia', 'competitiv', 'mercado', 'rival', 'meta', 'benchmark', 'tendencia', 'posicionamiento', 'intel', 'competidores'],
};

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function planDeterministic(prompt: string): MissionPlan {
  const normalized = normalize(prompt);
  const matched: AgentId[] = [];
  for (const [agentId, keywords] of Object.entries(DOMAIN_KEYWORDS) as [AgentId, string[]][]) {
    if (keywords.some((keyword) => normalized.includes(keyword))) {
      matched.push(agentId);
    }
  }

  // Combo típico del ejemplo de la especificación: evaluar un torneo y conseguir patrocinadores.
  if (normalized.includes('torneo') || normalized.includes('masters')) {
    for (const extra of ['scout', 'intel'] as AgentId[]) {
      if (!matched.includes(extra)) matched.push(extra);
    }
    if (normalized.includes('patrocin') || normalized.includes('sponsor')) {
      if (!matched.includes('sponsor')) matched.push('sponsor');
    }
    if (normalized.includes('anunci') || normalized.includes('comunicar') || normalized.includes('publicar')) {
      if (!matched.includes('community')) matched.push('community');
    }
  }

  if (matched.length === 0) {
    matched.push('scout');
  }

  // Coste controlado: máximo 4 agentes por misión en el plan determinístico.
  const agents = normalizeAgentList(matched.slice(0, 4));
  return {
    mode: agents.length > 1 ? 'hybrid' : 'single',
    steps: agents.map((agentId) => ({ agentId, input: {} })),
    reasoning:
      agents.length > 1
        ? 'Plan determinístico multiagente: la orden cubre varios ámbitos de operación.'
        : 'Plan determinístico: la orden pertenece a un único dominio operativo.',
    priority: normalized.includes('urgente') || normalized.includes('critico') ? 5 : 3,
    usedModel: 'planner-deterministico',
    fellBackToDeterministic: true,
  };
}

export interface PlannerRequest {
  prompt: string;
  organizationId: string;
  userRole: string;
  targetPlatform?: string;
}

export interface PlannerOutcome {
  plan: MissionPlan;
}

export class TaskPlanner {
  constructor(private readonly model: ModelGateway) {}

  async createPlan(request: PlannerRequest): Promise<PlannerOutcome> {
    try {
      const response = await this.model.generate<Record<string, unknown>>({
        systemPrompt: ORCHESTRATOR_PLANNER_PROMPT,
        input: {
          organizacion: request.organizationId,
          rol: request.userRole,
          plataforma: request.targetPlatform ?? 'all',
          orden: request.prompt.slice(0, 2000),
        },
        outputSchema: MISSION_PLAN_SCHEMA,
        maxOutputTokens: 800,
      });
      const validation = validatePlan({
        ...response.output,
        usedModel: response.model,
        fellBackToDeterministic: false,
      });
      if (validation.value) {
        return { plan: { ...validation.value, usedModel: response.model } };
      }
    } catch {
      // Modelo no disponible: error controlado y estado recuperable vía fallback.
    }
    return { plan: planDeterministic(request.prompt) };
  }
}
