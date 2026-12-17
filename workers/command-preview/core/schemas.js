/**
 * Zod runtime validation schemas for VANTS.AI.CC Command Gateway (PR-1..PR-6).
 * Strictly validates all incoming payloads and blocks client-trust privilege escalation fields.
 */
import { z } from 'zod';

export const FORBIDDEN_CLIENT_KEYS = new Set([
  'userRole',
  'tenantId',
  'organizationId',
  'permissions',
  'role',
  'actorSub',
]);

export const ALLOWED_MODELS = ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-flash-lite-latest', 'deterministic'];
export const ALLOWED_SOURCE_APPS = ['command', 'web', 'desktop', 'android', 'discord', 'mcp', 'internal'];
export const ALLOWED_PRIORITIES = ['low', 'normal', 'high', 'critical'];
export const ALLOWED_MEMORY_CATEGORIES = ['agent', 'core', 'project', 'mission'];
export const ALLOWED_ACCESS_LEVELS = ['internal', 'owner_only', 'agent_private'];
export const ALLOWED_NODE_TYPES = ['trigger', 'condition', 'agent', 'tool', 'approval', 'delay', 'webhook', 'output'];
export const ALLOWED_APPROVAL_MODES = ['hitl', 'auto_judge'];

export const MissionCreateSchema = z
  .object({
    prompt: z.string().trim().min(2).max(4000).optional(),
    objective: z.string().trim().min(2).max(4000).optional(),
    sourceApp: z.enum(ALLOWED_SOURCE_APPS).optional().default('command'),
    targetAgent: z.string().trim().min(2).max(32).optional(),
    priority: z.enum(ALLOWED_PRIORITIES).optional().default('normal'),
    game: z.string().trim().max(64).optional(),
    language: z.enum(['es', 'en']).optional().default('es'),
    simulateTimeoutOnce: z.boolean().optional().default(false),
  })
  .strict()
  .refine((d) => Boolean(d.objective || d.prompt), {
    message: 'Either objective or prompt (2..4000 chars) is required',
  });

export const AgentPatchSchema = z
  .object({
    model: z.enum(ALLOWED_MODELS).optional(),
    instructions: z.string().trim().min(5).max(2000).optional(),
    enabled: z.boolean().optional(),
    tools: z.array(z.string().trim().min(2).max(64)).min(1).max(16).optional(),
  })
  .strict();

export const AgentActionSchema = z
  .object({
    action: z.enum(['start', 'stop', 'restart', 'enable', 'disable']),
  })
  .strict();

export const AgentRollbackSchema = z
  .object({
    version: z.number().int().min(1).max(10000),
  })
  .strict();

export const WorkflowNodeSchema = z.object({
  id: z.string().trim().min(1).max(32),
  type: z.enum(ALLOWED_NODE_TYPES),
  label: z.string().trim().min(2).max(100),
});

export const WorkflowCreateSchema = z
  .object({
    name: z.string().trim().min(3).max(120),
    description: z.string().trim().max(500).optional().default('Automatización creada en VANTS Command.'),
    triggerType: z.string().trim().min(2).max(64).optional().default('manual'),
    scheduleCron: z.string().trim().max(64).nullable().optional(),
    maxRetries: z.number().int().min(0).max(5).optional().default(2),
    notifyOnFailure: z.boolean().optional().default(true),
    nodes: z.array(WorkflowNodeSchema).min(2).max(16),
  })
  .strict();

export const WorkflowPatchSchema = z
  .object({
    name: z.string().trim().min(3).max(120).optional(),
    description: z.string().trim().max(500).optional(),
    triggerType: z.string().trim().min(2).max(64).optional(),
    scheduleCron: z.string().trim().max(64).nullable().optional(),
    maxRetries: z.number().int().min(0).max(5).optional(),
    notifyOnFailure: z.boolean().optional(),
    enabled: z.boolean().optional(),
    nodes: z.array(WorkflowNodeSchema).min(2).max(16).optional(),
  })
  .strict();

export const MemoryCreateSchema = z
  .object({
    category: z.enum(ALLOWED_MEMORY_CATEGORIES).default('core'),
    agentId: z.string().trim().max(32).nullable().optional(),
    title: z.string().trim().min(3).max(140),
    content: z.string().trim().min(5).max(2000),
    tags: z.array(z.string().trim().min(1).max(32)).max(8).optional().default([]),
    accessLevel: z.enum(ALLOWED_ACCESS_LEVELS).optional().default('internal'),
  })
  .strict();

export const ApprovalDecisionSchema = z
  .object({
    decision: z.enum(['approve', 'reject']),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export const GovernanceSettingsSchema = z
  .object({
    dailyBudgetUsd: z.number().min(0).max(10000).optional(),
    maxTokensPerMission: z.number().int().min(500).max(200000).optional(),
    rateLimitRpm: z.number().int().min(5).max(600).optional(),
    approvalMode: z.enum(ALLOWED_APPROVAL_MODES).optional(),
    alertThresholdPct: z.number().int().min(10).max(100).optional(),
  })
  .strict();

export const BusEventIngestSchema = z
  .object({
    event_id: z.string().trim().min(4).max(128),
    event_type: z.string().trim().min(3).max(80),
    timestamp: z.string().trim().optional(),
    organization_id: z.string().trim().max(64).optional(),
    correlation_id: z.string().trim().max(128).optional(),
    actor_id: z.string().trim().max(128).optional(),
    payload: z.record(z.string(), z.unknown()).optional().default({}),
    schema_version: z.number().int().min(1).max(10).optional().default(1),
    simulateFailure: z.boolean().optional().default(false),
  })
  .strict();

export function validateWorkflowPipeline(nodes) {
  const warnings = [];
  const errors = [];
  if (!Array.isArray(nodes) || nodes.length < 2) {
    errors.push('El workflow requiere al menos 2 nodos.');
    return { valid: false, errors, warnings };
  }
  if (nodes[0].type !== 'trigger') {
    errors.push('El primer nodo debe ser de tipo "trigger".');
  }
  if (nodes[nodes.length - 1].type !== 'output') {
    warnings.push('Recomendado finalizar con un nodo de tipo "output".');
  }
  const hasExternal = nodes.some((n) => n.type === 'webhook' || n.type === 'tool');
  const hasApproval = nodes.some((n) => n.type === 'approval');
  if (hasExternal && !hasApproval) {
    warnings.push('Incluye un nodo "approval" (HITL A3) antes de llamadas externas o webhooks.');
  }
  return { valid: errors.length === 0, errors, warnings };
}

export function detectForbiddenKeys(rawObj) {
  if (!rawObj || typeof rawObj !== 'object' || Array.isArray(rawObj)) return null;
  for (const k of Object.keys(rawObj)) {
    if (FORBIDDEN_CLIENT_KEYS.has(k)) return k;
  }
  return null;
}
