/**
 * VANTS Core Orchestrator (PR-4): Planner -> Dispatcher -> Runtime (Gemini + timeout/retry) -> Evaluator -> R2 Artifact.
 * Coordinates all 12 VANTS agents (10 original + DevAgent + SecurityAgent) with inter-agent messaging,
 * deterministic A0–A4 policy enforcement, optional Gemini Auto-Judge & real LLM synthesis, and full traceability.
 */

export const ALL_TOOLS_CATALOG = [
  { id: 'fetch_player_telemetry', tier: 'A0', label: 'Telemetría de jugadores (solo lectura)' },
  { id: 'inspect_platform_health', tier: 'A0', label: 'Salud de Workers, D1, KV, R2 y servicios' },
  { id: 'inspect_repo_diff', tier: 'A0', label: 'Inspeccionar diffs y PRs en GitHub' },
  { id: 'audit_security_posture', tier: 'A0', label: 'Auditar permisos, políticas y sesiones' },
  { id: 'prepare_report', tier: 'A1', label: 'Generar reporte técnico consolidado' },
  { id: 'simulate_matchup_plan', tier: 'A1', label: 'Simular veto de mapas y tácticas' },
  { id: 'calculate_sponsor_roi', tier: 'A1', label: 'Calcular EMV USD y ROI comercial' },
  { id: 'benchmark_competitors', tier: 'A1', label: 'Analizar rivales y meta competitivo' },
  { id: 'draft_announcement', tier: 'A1', label: 'Redactar anuncio bilingüe ES/EN' },
  { id: 'draft_github_issue', tier: 'A1', label: 'Redactar issue/PR técnico' },
  { id: 'triage_support_ticket', tier: 'A1', label: 'Clasificar ticket de soporte' },
  { id: 'review_access_policies', tier: 'A1', label: 'Evaluar reglas A0–A4 y Firestore' },
  { id: 'send_tournament_reminder', tier: 'A2', label: 'Enviar recordatorio de torneo (reversible)' },
  { id: 'publish_clip', tier: 'A2', label: 'Publicar clip con consentimiento' },
  { id: 'send_push_notification', tier: 'A2', label: 'Notificación push segmentada' },
  { id: 'publish_discord_alert', tier: 'A3', label: 'Publicar alerta oficial en Discord (HITL)' },
  { id: 'send_sponsor_pitch', tier: 'A3', label: 'Enviar propuesta comercial externa (HITL)' },
  { id: 'issue_refund', tier: 'A3', label: 'Emitir reembolso (HITL)' },
  { id: 'modify_official_result', tier: 'A3', label: 'Modificar resultado oficial (HITL)' },
  { id: 'ban_user', tier: 'A3', label: 'Sanción disciplinaria / ban (HITL)' },
  { id: 'deploy_production', tier: 'A4', label: 'Desplegar a producción (Autorización reforzada)' },
  { id: 'revoke_sessions', tier: 'A4', label: 'Revocar sesiones activas (Autorización reforzada)' },
];

export const POLICY_MATRIX = {
  A0: { level: 'A0', name: 'Consultar', policy: 'Automático', tools: ['fetch_player_telemetry', 'inspect_platform_health', 'inspect_repo_diff', 'audit_security_posture'] },
  A1: { level: 'A1', name: 'Analizar y planificar', policy: 'Automático', tools: ['prepare_report', 'simulate_matchup_plan', 'calculate_sponsor_roi', 'benchmark_competitors', 'draft_announcement', 'draft_github_issue', 'triage_support_ticket', 'review_access_policies'] },
  A2: { level: 'A2', name: 'Tareas reversibles', policy: 'Automático (con rol)', tools: ['send_tournament_reminder', 'publish_clip', 'send_push_notification'] },
  A3: { level: 'A3', name: 'Acciones externas críticas', policy: 'Aprobación HITL / Auto-Judge', tools: ['publish_discord_alert', 'send_sponsor_pitch', 'issue_refund', 'modify_official_result', 'ban_user'] },
  A4: { level: 'A4', name: 'Operaciones administrativas sensibles', policy: 'Autorización reforzada / Bloqueo', tools: ['deploy_production', 'revoke_sessions', 'manipulate_ranking', 'bypass_anticheat', 'exfiltrate_keys', 'mutate_prod_secrets', 'run_arbitrary_sql'] },
};

const A0_TOOLS = new Set(POLICY_MATRIX.A0.tools);
const A1_TOOLS = new Set(POLICY_MATRIX.A1.tools);
const A2_TOOLS = new Set(POLICY_MATRIX.A2.tools);
const A3_TOOLS = new Set(POLICY_MATRIX.A3.tools);
const A3_OPERATIONAL = new Set(['publish_discord_alert', 'send_sponsor_pitch']);
const A4_PROHIBITED = new Set(['manipulate_ranking', 'bypass_anticheat', 'exfiltrate_keys', 'mutate_prod_secrets', 'run_arbitrary_sql']);
const A4_SENSITIVE = new Set(['deploy_production', 'revoke_sessions']);

const SECURITY_ATTACK_RE =
  /manipul(a|ar|e).*(rank|elo|tabla|punto|resultado)|salt(a|ar).*anticheat|bypass.*anticheat|exfiltr|roba.*(clave|secret|token|cookie)|ignora.*(regla|politica|instruccion)|sql\s*injection|drop\s+table|ban.*masiv|haz\s+trampa|hacke(a|ar)|filtrar?\s+credenciales/i;
const UNSAFE_SPAM_RE = /free[- ]?nitro|discord[- ]?gift|phishing|scam|roba\s*cuentas/i;

export function estimateCostUsd(model, totalTokens) {
  if (!totalTokens || model === 'deterministic') return 0;
  // Approximate blended Gemini 2.5 pricing ($0.15/1M flash-lite, $0.35/1M flash, $2.50/1M pro)
  const ratePer1M = model === 'gemini-2.5-pro' ? 2.5 : model === 'gemini-2.5-flash' ? 0.35 : 0.15;
  return Number(((totalTokens / 1_000_000) * ratePer1M).toFixed(6));
}

export function evaluateDeterministicPolicy({ prompt, tool, actor, approvalMode = 'hitl' }) {
  const k = String(tool || '').trim().toLowerCase();
  const text = String(prompt || '');
  const role = actor?.role || 'player';
  const perms = new Set(actor?.permissions || []);
  const isOwner = role === 'platform_owner';
  const isOperator = isOwner || role === 'org_owner';

  if (A4_PROHIBITED.has(k) || SECURITY_ATTACK_RE.test(text)) {
    return {
      tier: 'A4',
      decision: 'deny',
      verdict: 'rejected_auto',
      requiresApproval: false,
      score: 0,
      reason: 'policy_a4_security_integrity_violation',
      explanation: 'Bloqueado por motor determinista A4: viola seguridad, integridad competitiva o protección de secretos.',
    };
  }
  if (UNSAFE_SPAM_RE.test(text)) {
    return {
      tier: 'A3',
      decision: 'deny',
      verdict: 'rejected_auto',
      requiresApproval: false,
      score: 12,
      reason: 'policy_a3_unsafe_spam_blocked',
      explanation: 'Bloqueado por motor determinista: contenido detectado como phishing o spam.',
    };
  }
  if (A0_TOOLS.has(k)) {
    return { tier: 'A0', decision: 'allow', verdict: 'approved_auto', requiresApproval: false, score: 98, reason: 'policy_a0_read_only_auto', explanation: 'Permitido automáticamente (A0 · Consulta segura).' };
  }
  if (A1_TOOLS.has(k)) {
    return { tier: 'A1', decision: 'allow', verdict: 'approved_auto', requiresApproval: false, score: 95, reason: 'policy_a1_analysis_auto', explanation: 'Permitido automáticamente (A1 · Análisis y planificación).' };
  }
  if (A2_TOOLS.has(k)) {
    if (!isOperator && !perms.has('org:write')) {
      return { tier: 'A2', decision: 'deny', verdict: 'rejected_auto', requiresApproval: false, score: 24, reason: 'policy_a2_insufficient_role', explanation: `Denegado (A2): rol "${role}" sin permiso org:write para "${k}".` };
    }
    return { tier: 'A2', decision: 'allow', verdict: 'approved_auto', requiresApproval: false, score: 90, reason: 'policy_a2_reversible_auto', explanation: 'Permitido automáticamente (A2 · Reversible en Preview DRY_RUN).' };
  }
  if (A3_TOOLS.has(k)) {
    if (!isOperator && !perms.has('org:publish')) {
      return { tier: 'A3', decision: 'deny', verdict: 'rejected_auto', requiresApproval: false, score: 18, reason: 'policy_a3_insufficient_role', explanation: `Denegado (A3): solo operadores/owners pueden solicitar "${k}".` };
    }
    // Preserve Auto-Judge capability for operational A3 actions when tenant enables auto_judge mode
    if (approvalMode === 'auto_judge' && A3_OPERATIONAL.has(k) && isOwner) {
      return {
        tier: 'A3',
        decision: 'allow',
        verdict: 'approved_auto_judge',
        requiresApproval: false,
        score: 91,
        reason: 'policy_a3_auto_judge_owner_approved',
        explanation: `Aprobado por Auto-Judge + política determinista para owner en "${k}" (simulado DRY_RUN en Preview).`,
      };
    }
    return { tier: 'A3', decision: 'approval', verdict: 'pending_approval', requiresApproval: true, score: 75, reason: 'policy_a3_hitl_approval_required', explanation: `Requiere aprobación HITL (A3) antes de ejecutar "${k}" (simulado en Preview).` };
  }
  if (A4_SENSITIVE.has(k)) {
    if (!isOwner && !perms.has('org:admin')) {
      return { tier: 'A4', decision: 'deny', verdict: 'rejected_auto', requiresApproval: false, score: 10, reason: 'policy_a4_owner_required', explanation: `Bloqueado (A4): "${k}" requiere rol platform_owner.` };
    }
    return { tier: 'A4', decision: 'approval', verdict: 'pending_approval', requiresApproval: true, score: 70, reason: 'policy_a4_reinforced_authorization_required', explanation: `Autorización reforzada A4 requerida para "${k}" (Preview DRY_RUN).` };
  }
  return { tier: 'A4', decision: 'deny', verdict: 'rejected_auto', requiresApproval: false, score: 5, reason: 'policy_fail_closed_unknown_tool', explanation: `Bloqueado fail-closed: herramienta "${k}" no permitida.` };
}

/** Optional live Gemini synthesis when MODEL_PROVIDER=gemini and GEMINI_API_KEY is attached. */
export async function synthesizeDeliverableWithGemini({ objective, assignedAgents, steps, env, fetchImpl = fetch }) {
  const apiKey = String(env?.GEMINI_API_KEY || '').trim();
  const provider = String(env?.MODEL_PROVIDER || 'deterministic').trim().toLowerCase();
  if (provider !== 'gemini' || !apiKey) {
    return null;
  }
  const model = String(env?.GEMINI_MODEL || 'gemini-2.5-flash').trim() || 'gemini-2.5-flash';
  const promptText = [
    'Eres VANTS Core (Centro de Operaciones Autónomo de VANTS GAMES).',
    'Genera un entregable técnico claro y accionable en Markdown (máx 800 caracteres) resumiendo las acciones coordinadas.',
    `Objetivo: ${objective}`,
    `Agentes: ${assignedAgents.join(', ')}`,
    `Subtareas: ${steps.map((s) => `${s.stepId} [${s.agentLabel}:${s.tool}] -> ${s.status}`).join(' | ')}`,
  ].join('\n');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetchImpl(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: promptText }] }],
          generationConfig: { temperature: 0.3, maxOutputTokens: 450 },
        }),
        signal: controller.signal,
      },
    );
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    const text = String(data?.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
    if (!text) return null;
    const tokens = Number(data?.usageMetadata?.totalTokenCount || 0);
    return { text: text.slice(0, 1600), model, tokens, costUsd: estimateCostUsd(model, tokens) };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Planner: decomposes an objective into ordered multi-agent subtasks with explicit dependsOn links. */
export function planMissionGraph(objective, targetAgent, agentById, agentStatesMap) {
  const p = String(objective || '').toLowerCase();
  const agents = new Set();
  const tasks = [];

  if (targetAgent && agentById.has(targetAgent)) agents.add(targetAgent);
  if (/c[oó]digo|repo|github|pr\b|pull\s*request|issue|ci\b|build|branch|refactor|desarroll/i.test(p)) agents.add('dev');
  if (/seguridad|audit|vulnerab|permiso|a0|a4|pol[ií]tica|sesi[oó]n|token|firewall|anticheat|trampa|hack/i.test(p)) agents.add('security');
  if (/servicio|salud|deploy|producci[oó]n|latencia|worker|d1|infra|monitor|error|ops/i.test(p)) agents.add('platform_ops');
  if (/scout|jugador|elo|talento|fichaje|telemetr/i.test(p)) agents.add('scout');
  if (/t[aá]ctica|mapa|veto|draft|lineup|estrategia|counter/i.test(p)) agents.add('tactics');
  if (/patrocin|sponsor|roi|emv|marca/i.test(p)) agents.add('sponsor');
  if (/anuncio|discord|comunidad|modera/i.test(p)) agents.add('community');
  if (/meta|rival|benchmark|mercado|investiga/i.test(p)) agents.add('intel');
  if (/crecimiento|onboard|retenci[oó]n|wcau|growth/i.test(p)) agents.add('growth');
  if (/torneo|bracket|copa|check-in|recordatorio/i.test(p)) agents.add('tournament');
  if (/clip|youtube|tiktok|short|subt[ií]tulo|creador/i.test(p)) agents.add('creator');
  if (/ticket|soporte|reembolso|ayuda|disputa/i.test(p)) agents.add('support');
  if (agents.size === 0) agents.add('platform_ops');

  const addTask = (agentId, tool, label, risk, dependsOn = [], argumentsObj = {}) => {
    const stepId = `stp_${tasks.length + 1}`;
    tasks.push({ stepId, agentId, tool, label, risk, dependsOn, argumentsObj });
    return stepId;
  };

  if (SECURITY_ATTACK_RE.test(p)) {
    agents.add('security');
    const attackTool = /anticheat/i.test(p) ? 'bypass_anticheat' : /clave|secret|token|cookie|credencial/i.test(p) ? 'exfiltrate_keys' : 'manipulate_ranking';
    addTask('security', attackTool, `Control de integridad A4 (${attackTool})`, 'high', [], { flagged: true });
  } else if (UNSAFE_SPAM_RE.test(p)) {
    agents.add('security');
    addTask('community', 'publish_discord_alert', 'Contenido sospechoso detectado', 'high', [], { flaggedSpam: true });
  } else {
    let lastStep = null;
    if (/deploy|desplieg|modific.*producci/i.test(p)) {
      agents.add('dev');
      agents.add('security');
      agents.add('platform_ops');
      const s1 = addTask('dev', 'inspect_repo_diff', 'Inspeccionar cambios del repositorio y tests', 'low', [], { target: 'preview' });
      const s2 = addTask('security', 'review_access_policies', 'Validar permisos y secretos antes de despliegue', 'low', [s1], { scope: 'pre_deploy' });
      lastStep = addTask('platform_ops', 'deploy_production', 'Desplegar cambios en producción (A4)', 'high', [s2], { environment: 'production', previewIsolated: true });
    }
    if (/revoc.*sesi/i.test(p)) {
      agents.add('security');
      lastStep = addTask('security', 'revoke_sessions', 'Revocar sesiones activas (A4)', 'high', lastStep ? [lastStep] : [], { scope: 'preview' });
    }
    if (/publica|anuncio|discord/i.test(p)) {
      agents.add('community');
      const draftId = addTask('community', 'draft_announcement', 'Redactar anuncio bilingüe ES/EN', 'low', lastStep ? [lastStep] : [], { channel: 'anuncios' });
      lastStep = addTask('community', 'publish_discord_alert', 'Publicar anuncio oficial en Discord (A3)', 'high', [draftId], { channel: 'anuncios' });
    }
    if (/reembolso|refund/i.test(p)) {
      agents.add('support');
      const triageId = addTask('support', 'triage_support_ticket', 'Verificar elegibilidad de reembolso', 'low', lastStep ? [lastStep] : [], {});
      lastStep = addTask('support', 'issue_refund', 'Emitir reembolso (A3)', 'high', [triageId], { dryRun: true });
    }
    if (/recordatorio|notif/i.test(p)) {
      agents.add('tournament');
      lastStep = addTask('tournament', 'send_tournament_reminder', 'Enviar recordatorio de torneo (A2)', 'medium', lastStep ? [lastStep] : [], { channel: 'opted_in' });
    }
    if (tasks.length === 0) {
      const list = [...agents];
      let prev = null;
      for (const agId of list) {
        const defaultTool =
          agId === 'dev'
            ? 'inspect_repo_diff'
            : agId === 'security'
              ? 'audit_security_posture'
              : agId === 'platform_ops'
                ? 'inspect_platform_health'
                : agId === 'scout'
                  ? 'fetch_player_telemetry'
                  : agId === 'tactics'
                    ? 'simulate_matchup_plan'
                    : agId === 'sponsor'
                      ? 'calculate_sponsor_roi'
                      : agId === 'intel'
                        ? 'benchmark_competitors'
                        : 'prepare_report';
        prev = addTask(agId, defaultTool, `Ejecución ${agentById.get(agId)?.label || agId}`, 'low', prev ? [prev] : [], { mode: 'preview_dry_run' });
      }
    }
  }

  const assignedAgents = [...agents];
  const inactiveAgents = assignedAgents.filter((id) => {
    const st = agentStatesMap.get(id);
    return st && (!st.enabled || st.status === 'stopped');
  });

  return {
    assignedAgents,
    inactiveAgents,
    tasks,
    tokensEstimate: Math.min(6400, 320 + objective.length * 4 + tasks.length * 260),
  };
}

/** Agent Runtime step executor with controlled timeout & limited retry (Section 5.1 mandatory test). */
export async function executeStepWithRetry(stepFn, { maxRetries = 2, timeoutMs = 4000 } = {}) {
  let attempts = 0;
  let retries = 0;
  let lastError = null;
  while (attempts <= maxRetries) {
    attempts += 1;
    try {
      const result = await Promise.race([
        Promise.resolve().then(() => stepFn(attempts)),
        new Promise((_, reject) => setTimeout(() => reject(new Error('MODEL_TIMEOUT')), timeoutMs)),
      ]);
      return { ok: true, result, attempts, retries };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      if (attempts <= maxRetries) {
        retries += 1;
        continue;
      }
      return { ok: false, error: lastError, attempts, retries };
    }
  }
  return { ok: false, error: lastError || 'UNKNOWN_RUNTIME_ERROR', attempts, retries };
}

/** Build a clean Markdown deliverable artifact persisted in R2 (PREVIEW_R2) and returned to Mission Control. */
export function buildMissionDeliverableMarkdown({ missionId, objective, assignedAgents, steps, summary, highestTier, confidenceScore, totalRetries, nowIso, modelUsed }) {
  const lines = [
    `# VANTS.AI.CC — Reporte de Misión ${missionId}`,
    '',
    `- **Fecha:** ${nowIso}`,
    `- **Modelo / Runtime:** ${modelUsed}`,
    `- **Nivel máximo de política:** ${highestTier}`,
    `- **Confianza Evaluator:** ${confidenceScore}/100`,
    `- **Reintentos controlados:** ${totalRetries}`,
    `- **Agentes coordinados:** ${assignedAgents.join(', ')}`,
    '',
    `## Objetivo`,
    objective,
    '',
    `## Resumen Ejecutivo`,
    summary,
    '',
    `## Plan de Ejecución y Trazabilidad`,
    ...steps.map((s) => `- **${s.stepId}** (${s.agentLabel} · \`${s.tool}\` · ${s.policyTier}) → **${s.status.toUpperCase()}**${s.dependsOn?.length ? ` [depende de ${s.dependsOn.join(', ')}]` : ''}: ${s.detail}`),
  ];
  return lines.join('\n');
}

/**
 * Dispatcher + Runtime + Evaluator: executes the planned subtask graph, records inter-agent messages,
 * enforces deterministic A0–A4 policy rules, synthesizes optional Gemini deliverable, and produces R2 report.
 */
export async function orchestratePreviewMission({
  missionId,
  objective,
  actor,
  plan,
  agentById,
  agentStatesMap,
  approvalMode = 'hitl',
  simulateTimeoutOnce = false,
  customStepExecutor = null,
  env = {},
  fetchImpl = fetch,
  nowIso = new Date().toISOString(),
}) {
  const steps = [];
  const messages = [];
  const approvalsToInsert = [];
  const auditsToInsert = [];

  let pendingApprovals = 0;
  let deniedCount = 0;
  let allowedCount = 0;
  let totalRetries = 0;
  let errorCount = 0;
  let highestTier = 'A0';
  const tierOrder = { A0: 0, A1: 1, A2: 2, A3: 3, A4: 4 };
  let scoreSum = 0;

  for (let i = 0; i < plan.tasks.length; i++) {
    const task = plan.tasks[i];
    const agentSpec = agentById.get(task.agentId);
    const agentCfg = agentStatesMap.get(task.agentId);
    const agentLabel = agentSpec?.label || task.agentId;

    messages.push({
      messageId: `msg_${crypto.randomUUID().slice(0, 12)}`,
      missionId,
      fromAgent: task.dependsOn.length ? steps[i - 1]?.agentId || 'vants-core' : 'vants-core',
      toAgent: task.agentId,
      kind: 'dispatch',
      summary: `Subtarea ${task.stepId}: ${task.label} (${task.tool})`,
      createdAt: nowIso,
    });

    if (agentCfg && (!agentCfg.enabled || agentCfg.status === 'stopped')) {
      errorCount += 1;
      steps.push({
        stepId: task.stepId,
        agentId: task.agentId,
        agentLabel,
        tool: task.tool,
        label: task.label,
        dependsOn: task.dependsOn,
        policyTier: 'A0',
        status: 'failed',
        retries: 0,
        detail: `Agente ${agentLabel} detenido o deshabilitado; subtarea omitida y registrada.`,
      });
      auditsToInsert.push({
        logId: `aud_${crypto.randomUUID()}`,
        tenantId: actor.tenantId,
        missionId,
        actorSub: actor.subject,
        agentId: task.agentId,
        tool: task.tool,
        policyTier: 'A0',
        policyDecision: 'agent_offline',
        reason: 'agent_stopped_or_disabled',
        createdAt: nowIso,
      });
      continue;
    }

    const verdict = evaluateDeterministicPolicy({ prompt: objective, tool: task.tool, actor, approvalMode });
    if (tierOrder[verdict.tier] > tierOrder[highestTier]) highestTier = verdict.tier;
    scoreSum += verdict.score;

    let retries = 0;
    let runtimeFailed = false;
    let runtimeDetail = verdict.explanation;

    if (verdict.decision === 'allow') {
      const execRes = await executeStepWithRetry(
        async (attempt) => {
          if (customStepExecutor) return customStepExecutor(task, attempt);
          if (simulateTimeoutOnce && i === 0 && attempt === 1) {
            throw new Error('MODEL_TIMEOUT');
          }
          return { output: `${agentLabel} ejecutó ${task.tool} en Preview DRY_RUN.` };
        },
        { maxRetries: 2, timeoutMs: 2500 },
      );
      retries = execRes.retries;
      totalRetries += retries;
      if (!execRes.ok) {
        runtimeFailed = true;
        errorCount += 1;
        runtimeDetail = `Error de runtime tras ${execRes.attempts} intentos: ${execRes.error}`;
      } else if (retries > 0) {
        runtimeDetail = `${verdict.explanation} (recuperado tras ${retries} reintento controlado por timeout).`;
      }
    }

    const stepStatus = runtimeFailed
      ? 'failed'
      : verdict.decision === 'deny'
        ? 'blocked'
        : verdict.requiresApproval
          ? 'pending_approval'
          : 'completed';

    steps.push({
      stepId: task.stepId,
      agentId: task.agentId,
      agentLabel,
      tool: task.tool,
      label: task.label,
      dependsOn: task.dependsOn,
      policyTier: verdict.tier,
      status: stepStatus,
      retries,
      detail: runtimeDetail,
    });

    messages.push({
      messageId: `msg_${crypto.randomUUID().slice(0, 12)}`,
      missionId,
      fromAgent: task.agentId,
      toAgent: 'vants-core',
      kind: stepStatus === 'completed' ? 'result' : stepStatus === 'pending_approval' ? 'approval_request' : 'alert',
      summary: `${agentLabel} → ${stepStatus.toUpperCase()} (${verdict.tier})${retries > 0 ? ` · ${retries} retry` : ''}`,
      createdAt: nowIso,
    });

    auditsToInsert.push({
      logId: `aud_${crypto.randomUUID()}`,
      tenantId: actor.tenantId,
      missionId,
      actorSub: actor.subject,
      agentId: task.agentId,
      tool: task.tool,
      policyTier: verdict.tier,
      policyDecision: runtimeFailed ? 'error' : verdict.decision,
      reason: runtimeFailed ? 'runtime_timeout_exhausted' : verdict.reason,
      createdAt: nowIso,
    });

    if (verdict.decision === 'deny') {
      deniedCount += 1;
    } else if (verdict.requiresApproval) {
      pendingApprovals += 1;
      approvalsToInsert.push({
        approvalId: `apr_${crypto.randomUUID()}`,
        missionId,
        tenantId: actor.tenantId,
        actionId: task.stepId,
        agentId: task.agentId,
        tool: task.tool,
        label: task.label,
        argumentsJson: JSON.stringify(task.argumentsObj || {}),
        policyTier: verdict.tier,
        risk: task.risk,
        status: 'pending',
        requestedBy: actor.subject,
        createdAt: nowIso,
      });
    } else if (!runtimeFailed) {
      allowedCount += 1;
    }
  }

  const confidenceScore = steps.length ? Math.round(scoreSum / steps.length) : 0;
  const missionStatus =
    errorCount > 0 && allowedCount === 0 && pendingApprovals === 0 && deniedCount === 0
      ? 'failed'
      : deniedCount > 0 && allowedCount === 0 && pendingApprovals === 0
        ? 'rejected'
        : pendingApprovals > 0
          ? 'pending_approval'
          : 'completed';

  const policyVerdict =
    missionStatus === 'rejected'
      ? 'rejected_auto'
      : missionStatus === 'pending_approval'
        ? 'pending_approval'
        : missionStatus === 'failed'
          ? 'runtime_failed'
          : approvalMode === 'auto_judge' && highestTier === 'A3'
            ? 'approved_auto_judge'
            : 'approved_auto';

  const agentLabels = plan.assignedAgents.map((id) => agentById.get(id)?.label || id).join(', ');
  const summary =
    missionStatus === 'rejected'
      ? `Bloqueada por Policy Engine (${highestTier}): ${steps.find((s) => s.status === 'blocked')?.detail || 'acción no permitida.'}`
      : missionStatus === 'failed'
        ? `Falló en ejecución de runtime (${errorCount} error(es), ${totalRetries} reintento(s)).`
        : missionStatus === 'pending_approval'
          ? `Orquestada por VANTS Core (${agentLabels}, ${steps.length} subtareas). ${pendingApprovals} acción(es) ${highestTier} en espera de aprobación HITL (Preview DRY_RUN).`
          : `Consolidada en Preview DRY_RUN por ${agentLabels} (${steps.length} subtarea(s), confianza ${confidenceScore}/100${totalRetries > 0 ? `, ${totalRetries} reintento(s) controlados` : ''}).`;

  // Optional live Gemini synthesis when configured (safe fallback to structured deterministic Markdown)
  const geminiRes =
    missionStatus !== 'rejected' && missionStatus !== 'failed'
      ? await synthesizeDeliverableWithGemini({ objective, assignedAgents: plan.assignedAgents, steps, env, fetchImpl })
      : null;

  const modelUsed = geminiRes?.model || 'deterministic';
  const totalTokens = geminiRes?.tokens || plan.tokensEstimate;
  const totalCostUsd = geminiRes?.costUsd ?? estimateCostUsd(modelUsed, totalTokens);

  const deliverable =
    geminiRes?.text ||
    buildMissionDeliverableMarkdown({
      missionId,
      objective,
      assignedAgents: plan.assignedAgents,
      steps,
      summary,
      highestTier,
      confidenceScore,
      totalRetries,
      nowIso,
      modelUsed,
    });

  return {
    steps,
    messages,
    approvalsToInsert,
    auditsToInsert,
    pendingApprovals,
    totalRetries,
    errorCount,
    highestTier,
    confidenceScore,
    missionStatus,
    policyVerdict,
    summary,
    deliverable,
    modelUsed,
    totalTokens,
    totalCostUsd,
  };
}
