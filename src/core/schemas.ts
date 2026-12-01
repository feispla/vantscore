/**
 * Esquemas neutrales de salida estructurada.
 *
 * Se definen como especificación propia y cada adaptador del ModelGateway los
 * convierte al formato del proveedor (Firebase AI Logic Schema, @google/genai
 * Type, etc.). Así cambiar de proveedor no reescribe los seis agentes.
 */
import type { AgentId } from './contracts';

export interface VantsSchemaSpec {
  type: 'object' | 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'enum';
  description?: string;
  properties?: Record<string, VantsSchemaSpec>;
  items?: VantsSchemaSpec;
  enum?: string[];
  optional?: boolean;
}

/** Salida planificada del VantsOrchestrator (clasificación + selección de agentes). */
export const MISSION_PLAN_SCHEMA: VantsSchemaSpec = {
  type: 'object',
  properties: {
    mode: { type: 'enum', enum: ['single', 'hybrid'], description: "single = un agente; hybrid = colaboración de varios." },
    agents: {
      type: 'array',
      items: {
        type: 'enum',
        enum: ['scout', 'tactics', 'sponsor', 'community', 'platform_ops', 'intel'],
        description: 'Agentes que deben participar, sin duplicados.',
      },
      description: 'Elige solo los agentes estrictamente necesarios (1..6).',
    },
    priority: { type: 'integer', description: 'Prioridad operativa 1-5.' },
    reasoning: { type: 'string', description: 'Motivo técnico breve del plan en español.' },
  },
};

/** Bloque común a la salida de todos los agentes. */
const AGENT_OUTPUT_COMMON: Record<string, VantsSchemaSpec> = {
  summary: { type: 'string', description: 'Resumen ejecutivo en español (3-6 frases).' },
  confidence: { type: 'number', description: 'Confianza de 0 a 1 en la evaluación.' },
};

export function agentOutputSchema(agentId: AgentId): VantsSchemaSpec {
  switch (agentId) {
    case 'scout':
      return {
        type: 'object',
        properties: {
          ...AGENT_OUTPUT_COMMON,
          playerTag: { type: 'string' },
          gameTitle: { type: 'string' },
          region: { type: 'string' },
          performanceScore: { type: 'number', description: '0-100.' },
          strengths: { type: 'array', items: { type: 'string' } },
          riskFactors: { type: 'array', items: { type: 'string' } },
          recommendation: { type: 'string', description: 'Recomendación de fichaje/seguimiento.' },
        },
      };
    case 'tactics':
      return {
        type: 'object',
        properties: {
          ...AGENT_OUTPUT_COMMON,
          gameTitle: { type: 'string' },
          mapOrMode: { type: 'string' },
          draftPriority: { type: 'array', items: { type: 'string' } },
          counterActions: { type: 'array', items: { type: 'string' } },
          scrimFocus: { type: 'string' },
          projectedWinRatePct: { type: 'number', description: 'Proyección 0-100 (estimación, no resultado verificado).' },
        },
      };
    case 'sponsor':
      return {
        type: 'object',
        properties: {
          ...AGENT_OUTPUT_COMMON,
          brandName: { type: 'string' },
          estimatedMediaValueUsd: { type: 'number', description: 'EMV estimado; dejar claro que es estimación.' },
          equivalentImpressions: { type: 'integer' },
          activationProposal: { type: 'string', description: 'Propuesta de activación comercial para la marca.' },
        },
      };
    case 'community':
      return {
        type: 'object',
        properties: {
          ...AGENT_OUTPUT_COMMON,
          announcementEs: { type: 'string', description: 'Anuncio en español listo para publicar.' },
          announcementEn: { type: 'string', description: 'Anuncio en inglés listo para publicar.' },
          suggestedChannel: { type: 'string', description: 'Canal de Discord sugerido.' },
          engagementNotes: { type: 'string' },
        },
      };
    case 'platform_ops':
      return {
        type: 'object',
        properties: {
          ...AGENT_OUTPUT_COMMON,
          platformFocus: { type: 'string' },
          diagnostics: { type: 'array', items: { type: 'string' } },
          recommendedFixes: { type: 'array', items: { type: 'string' } },
          syncStatus: { type: 'string', description: 'Estado de sincronización Web/Android/Desktop.' },
        },
      };
    case 'intel':
      return {
        type: 'object',
        properties: {
          ...AGENT_OUTPUT_COMMON,
          vertical: { type: 'string' },
          primaryCompetitor: { type: 'string' },
          marketOpportunities: { type: 'array', items: { type: 'string' } },
          positioningStrategy: { type: 'string' },
          sourcesNote: { type: 'string', description: 'Fuentes y fecha de consulta del análisis.' },
        },
      };
    default:
      return {
        type: 'object',
        properties: { ...AGENT_OUTPUT_COMMON },
      };
  }
}
