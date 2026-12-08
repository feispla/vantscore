/**
 * ActionRunner — Ejecutor determinista de acciones aprobadas (PR-3).
 * -----------------------------------------------------------------------------
 * - Jamás ejecuta código generado por el modelo ni herramientas fuera de allowlist.
 * - Revalida PolicyEngine y estado de aprobación antes de ejecutar.
 * - En DRY_RUN=true o EXTERNAL_ACTIONS_ENABLED=false simula y audita sin efectos externos.
 */
import crypto from 'node:crypto';
import type { GatewayPlatformRole } from '../auth/identity-provider';
import { evaluateActionPolicy } from '../policy/policy-engine';
import type { GatewayStore, StoredGatewayApproval } from '../repositories/firestore-admin';

export interface ActionExecutionResult {
  executed: boolean;
  simulated: boolean;
  tool: string;
  status: 'executed' | 'simulated_dry_run' | 'denied';
  reason: string;
}

const ALLOWED_EXECUTABLE_TOOLS = new Set([
  'publish_discord_alert',
  'send_tournament_reminder',
  'publish_clip',
  'send_sponsor_pitch',
  'draft_announcement',
]);

export interface ActionRunnerOptions {
  store: GatewayStore;
  dryRun: boolean;
  externalActionsEnabled: boolean;
  executors?: Record<string, (args: Record<string, unknown>, approval: StoredGatewayApproval) => Promise<void>>;
}

export class ActionRunner {
  private readonly store: GatewayStore;
  private readonly dryRun: boolean;
  private readonly externalActionsEnabled: boolean;
  private readonly executors: Record<
    string,
    (args: Record<string, unknown>, approval: StoredGatewayApproval) => Promise<void>
  >;

  constructor(opts: ActionRunnerOptions) {
    this.store = opts.store;
    this.dryRun = opts.dryRun;
    this.externalActionsEnabled = opts.externalActionsEnabled;
    this.executors = opts.executors ?? {};
  }

  async executeApprovedAction(params: {
    approval: StoredGatewayApproval;
    actorSub: string;
    actorRole: GatewayPlatformRole;
    actorPermissions: string[];
  }): Promise<ActionExecutionResult> {
    const { approval, actorSub, actorRole, actorPermissions } = params;
    const tool = String(approval.tool || '').trim().toLowerCase();

    const policy = evaluateActionPolicy({
      tool,
      actorRole,
      actorPermissions,
      dryRun: this.dryRun,
      externalActionsEnabled: this.externalActionsEnabled,
    });

    if (policy.decision === 'deny' || !ALLOWED_EXECUTABLE_TOOLS.has(tool)) {
      await this.store.appendAudit({
        logId: `aud_${crypto.randomUUID()}`,
        tenantId: approval.tenantId,
        missionId: approval.missionId,
        actorSub,
        tool,
        policyDecision: 'deny',
        reason: policy.decision === 'deny' ? policy.reason : 'tool_not_in_allowlist',
        createdAt: new Date().toISOString(),
      });
      return {
        executed: false,
        simulated: false,
        tool,
        status: 'denied',
        reason: policy.decision === 'deny' ? policy.reason : 'tool_not_in_allowlist',
      };
    }

    if (approval.status !== 'approved') {
      return {
        executed: false,
        simulated: false,
        tool,
        status: 'denied',
        reason: 'approval_not_granted',
      };
    }

    let parsedArgs: Record<string, unknown> = {};
    try {
      const candidate = JSON.parse(approval.argumentsJson || '{}');
      if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
        parsedArgs = candidate as Record<string, unknown>;
      }
    } catch {
      return { executed: false, simulated: false, tool, status: 'denied', reason: 'invalid_frozen_arguments' };
    }

    if (this.dryRun || !this.externalActionsEnabled || !this.executors[tool]) {
      await this.store.appendAudit({
        logId: `aud_${crypto.randomUUID()}`,
        tenantId: approval.tenantId,
        missionId: approval.missionId,
        actorSub,
        tool,
        policyDecision: 'simulated_dry_run',
        reason: this.dryRun ? 'dry_run_enabled' : 'external_actions_disabled_or_no_handler',
        createdAt: new Date().toISOString(),
      });
      return {
        executed: false,
        simulated: true,
        tool,
        status: 'simulated_dry_run',
        reason: this.dryRun ? 'dry_run_enabled' : 'external_actions_disabled_or_no_handler',
      };
    }

    await this.executors[tool](parsedArgs, approval);
    await this.store.appendAudit({
      logId: `aud_${crypto.randomUUID()}`,
      tenantId: approval.tenantId,
      missionId: approval.missionId,
      actorSub,
      tool,
      policyDecision: 'executed',
      reason: 'approved_action_executed',
      createdAt: new Date().toISOString(),
    });
    return {
      executed: true,
      simulated: false,
      tool,
      status: 'executed',
      reason: 'approved_action_executed',
    };
  }
}
