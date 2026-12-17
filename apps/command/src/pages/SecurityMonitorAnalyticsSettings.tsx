import React, { useState } from 'react';
import { Activity, AlertTriangle, Check, CheckCircle2, LogOut, RotateCcw, Shield, X } from 'lucide-react';
import type {
  AnalyticsOverviewResponse,
  DlqEventRecord,
  PreviewActor,
  SecurityAuditResponse,
  SystemEventRecord,
  SystemHealthResponse,
} from '../types/command';
import { PREVIEW_TOKENS, type createCommandApi } from '../services/api';

export function SecurityCenter({
  security,
  api,
  onRefresh,
}: {
  security: SecurityAuditResponse | null;
  api: ReturnType<typeof createCommandApi>;
  onRefresh: () => Promise<void>;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState('usr_preview_player');
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  async function decide(id: string, decision: 'approve' | 'reject') {
    setBusyId(id);
    setNotice(null);
    try {
      await api.decideApproval(id, decision, `${decision} desde Security Center Preview`);
      setNotice({ ok: true, text: `Aprobación ${id} marcada como "${decision}" (one-shot atómica en D1).` });
      await onRefresh();
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'Error decidiendo aprobación' });
    } finally {
      setBusyId(null);
    }
  }

  async function handleRevoke(e: React.FormEvent) {
    e.preventDefault();
    setBusyId('revoke');
    setNotice(null);
    try {
      const res = await api.revokeSessions(revokeTarget.trim() || 'non-owner-sessions');
      setNotice({ ok: true, text: `Revocación A4 ejecutada en Preview DRY_RUN para "${res.target}" y registrada en auditoría.` });
      await onRefresh();
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'Sin permisos A4 (solo platform_owner)' });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      {notice && (
        <div className={`p-3 rounded-[8px] border font-mono-tech text-[12px] ${notice.ok ? 'border-[#28C781]/35 text-[#6ee7b7]' : 'border-[#EF4444]/35 text-[#fca5a5]'}`}>
          {notice.text}
        </div>
      )}

      {/* Pending HITL Approvals */}
      <section className="cmd-panel p-4">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="text-[13px] font-semibold uppercase tracking-[0.08em] flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#E52332]" /> Aprobaciones Pendientes (HITL A3–A4)
          </h2>
          <span className="font-mono-tech text-[11px] text-[#F0AE43]">{security?.pendingApprovals.length ?? 0} pendientes</span>
        </div>

        {(security?.pendingApprovals || []).length === 0 ? (
          <div className="cmd-elevated p-4 text-[12px] text-[#929292]">No hay aprobaciones pendientes en cola.</div>
        ) : (
          <div className="space-y-2.5">
            {(security?.pendingApprovals || []).map((ap) => (
              <div key={ap.approvalId} className="cmd-elevated p-3.5 flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono-tech text-[10px] font-bold px-2 py-0.5 rounded bg-[#E52332]/15 text-[#E52332] border border-[#E52332]/30">
                      {ap.policyTier}
                    </span>
                    <strong className="text-[13px]">{ap.label}</strong>
                  </div>
                  <div className="font-mono-tech text-[11px] text-[#929292] mt-1">
                    {ap.approvalId} · Agente: {ap.agentId} · Tool: {ap.tool} · Solicitó: {ap.requestedBy}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" disabled={busyId === ap.approvalId} onClick={() => decide(ap.approvalId, 'approve')} className="cmd-btn cmd-btn-ok">
                    <Check className="w-3.5 h-3.5" /> Aprobar (Dry-Run)
                  </button>
                  <button type="button" disabled={busyId === ap.approvalId} onClick={() => decide(ap.approvalId, 'reject')} className="cmd-btn cmd-btn-danger">
                    <X className="w-3.5 h-3.5" /> Rechazar
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Session Revocation Control (A4) */}
      <section className="cmd-panel p-4">
        <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
          <h2 className="text-[13px] font-semibold uppercase tracking-[0.08em] flex items-center gap-2">
            <LogOut className="w-4 h-4 text-[#E52332]" /> Revocación de Sesiones (Operación A4 · Owner)
          </h2>
          <span className="font-mono-tech text-[11px] text-[#929292]">
            Revocadas en Preview: {(security?.revokedSessions || []).length}
          </span>
        </div>
        <form onSubmit={handleRevoke} className="flex gap-2 flex-wrap sm:flex-nowrap">
          <input
            value={revokeTarget}
            onChange={(e) => setRevokeTarget(e.target.value)}
            placeholder="Usuario o alcance de sesión (ej. usr_preview_player)"
            className="cmd-input flex-1 px-3 py-2 text-[12px] font-mono-tech"
          />
          <button type="submit" disabled={busyId === 'revoke'} className="cmd-btn cmd-btn-danger">
            <LogOut className="w-3.5 h-3.5" /> Revocar Sesión (A4)
          </button>
        </form>
        {(security?.revokedSessions || []).length > 0 && (
          <div className="mt-2.5 flex gap-1.5 flex-wrap font-mono-tech text-[10.5px]">
            {(security?.revokedSessions || []).map((u) => (
              <span key={u} className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#EF4444]/10 border border-[#EF4444]/30 text-[#fca5a5]">
                revoked: {u}
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await api.restoreSession(u);
                      setNotice({ ok: true, text: `Sesión "${u}" restaurada.` });
                      await onRefresh();
                    } catch (err) {
                      setNotice({ ok: false, text: err instanceof Error ? err.message : 'Error restaurando' });
                    }
                  }}
                  className="underline hover:text-white cursor-pointer"
                >
                  Restaurar
                </button>
              </span>
            ))}
          </div>
        )}
      </section>

      {/* Policy Matrix A0–A4 */}
      <section className="cmd-panel p-4 overflow-x-auto">
        <h2 className="text-[13px] font-semibold uppercase tracking-[0.08em] mb-3">Políticas Deterministas A0–A4</h2>
        <table className="w-full text-left border-collapse text-[12px]">
          <thead>
            <tr className="border-b border-white/[0.08] font-mono-tech text-[10.5px] uppercase text-[#929292]">
              <th className="p-2.5">Nivel</th>
              <th className="p-2.5">Capacidad</th>
              <th className="p-2.5">Política</th>
              <th className="p-2.5">Herramientas cubiertas</th>
            </tr>
          </thead>
          <tbody>
            {(security?.policies || []).map((pol) => (
              <tr key={pol.level} className="border-b border-white/[0.05]">
                <td className="p-2.5 font-mono-tech font-bold text-[#E52332]">{pol.level}</td>
                <td className="p-2.5 font-medium">{pol.name}</td>
                <td className="p-2.5 font-mono-tech text-[11px] text-[#929292]">{pol.policy}</td>
                <td className="p-2.5 font-mono-tech text-[11px] text-[#929292]">{pol.tools.join(', ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Immutable Audit Log */}
      <section className="cmd-panel p-4 overflow-x-auto">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-[13px] font-semibold uppercase tracking-[0.08em]">Auditoría Inmutable (preview_tool_audit)</h2>
          <span className="font-mono-tech text-[11px] text-[#EF4444]">{security?.blockedCount ?? 0} bloqueos</span>
        </div>
        <table className="w-full text-left border-collapse text-[11.5px] font-mono-tech">
          <thead>
            <tr className="border-b border-white/[0.08] text-[10px] uppercase text-[#929292]">
              <th className="p-2">Hora</th>
              <th className="p-2">Agente</th>
              <th className="p-2">Herramienta</th>
              <th className="p-2">Nivel</th>
              <th className="p-2">Decisión</th>
              <th className="p-2">Motivo</th>
            </tr>
          </thead>
          <tbody>
            {(security?.events || []).length === 0 ? (
              <tr><td colSpan={6} className="p-4 text-center text-[#929292]">Sin eventos de auditoría todavía.</td></tr>
            ) : (
              (security?.events || []).slice(0, 40).map((ev) => (
                <tr key={ev.logId} className="border-b border-white/[0.05]">
                  <td className="p-2 text-[#929292]">{new Date(ev.createdAt).toLocaleTimeString()}</td>
                  <td className="p-2">{ev.agentId}</td>
                  <td className="p-2 text-[#F5F5F5]">{ev.tool}</td>
                  <td className="p-2">{ev.policyTier}</td>
                  <td className={`p-2 uppercase ${ev.policyDecision === 'deny' || ev.policyDecision === 'error' ? 'text-[#EF4444]' : 'text-[#28C781]'}`}>
                    {ev.policyDecision}
                  </td>
                  <td className="p-2 text-[#929292]">{ev.reason}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}

export function SystemMonitor({
  health,
  liveEvents,
  dlqItems,
  sseConnected,
  api,
  onRefresh,
}: {
  health: SystemHealthResponse | null;
  liveEvents: SystemEventRecord[];
  dlqItems: DlqEventRecord[];
  sseConnected: boolean;
  api: ReturnType<typeof createCommandApi>;
  onRefresh: () => Promise<void>;
}) {
  const [notice, setNotice] = useState<string | null>(null);

  async function retryItem(dlqId: string) {
    setNotice(null);
    try {
      const res = await api.retryDlq(dlqId);
      setNotice(`Evento DLQ ${res.item.dlqId} reintentado correctamente (intento #${res.item.retryCount}).`);
      await onRefresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Error reintentando DLQ');
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {(health?.services || []).map((svc) => (
          <div key={svc.id} className="cmd-panel p-4">
            <div className="flex items-center justify-between gap-2">
              <strong className="text-[13px]">{svc.name}</strong>
              <span
                className={`font-mono-tech text-[9.5px] font-bold px-2 py-0.5 rounded border uppercase shrink-0 ${
                  svc.status === 'online'
                    ? 'text-[#28C781] border-[#28C781]/35 bg-[#28C781]/10'
                    : svc.status === 'degraded'
                      ? 'text-[#EF4444] border-[#EF4444]/35 bg-[#EF4444]/10'
                      : svc.status === 'not_configured'
                        ? 'text-[#929292] border-white/15 bg-white/5'
                        : 'text-[#F0AE43] border-[#F0AE43]/35 bg-[#F0AE43]/10'
                }`}
              >
                {svc.status === 'not_configured' ? 'N/A' : svc.status}
              </span>
            </div>
            <p className="text-[11.5px] text-[#929292] mt-1.5">{svc.detail}</p>
            <div className="mt-3 pt-2 border-t border-white/[0.06] font-mono-tech text-[10.5px] text-[#929292] flex justify-between">
              <span>LATENCIA</span>
              <span className="text-[#F5F5F5]">{svc.latencyMs === null ? 'N/A' : svc.status === 'isolated' ? 'ISOLATED' : `${svc.latencyMs}ms`}</span>
            </div>
          </div>
        ))}
      </div>

      {/* Dead-Letter Queue (DLQ) Monitor */}
      <section className="cmd-panel p-4">
        <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
          <h2 className="text-[13px] font-semibold uppercase tracking-[0.08em] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[#F0AE43]" /> Cola de Mensajes Fallidos (Dead-Letter Queue · DLQ)
          </h2>
          <span className="font-mono-tech text-[11px] text-[#929292]">
            {dlqItems.filter((d) => d.status === 'failed').length} pendientes · {dlqItems.length} totales
          </span>
        </div>
        {notice && <div className="mb-2.5 font-mono-tech text-[11.5px] text-[#28C781]">{notice}</div>}
        {dlqItems.length === 0 ? (
          <div className="cmd-elevated p-3.5 text-[12px] text-[#929292]">
            Cola DLQ limpia (0 fallos). Puedes probar la captura de fallos desde <strong>08 Integrations → Simular fallo (DLQ)</strong>.
          </div>
        ) : (
          <div className="space-y-2">
            {dlqItems.map((item) => (
              <div key={item.dlqId} className="cmd-elevated p-3 flex items-center justify-between gap-2 flex-wrap font-mono-tech text-[11px]">
                <div>
                  <strong className="text-[#F5F5F5]">{item.eventType}</strong> ({item.source}) · {item.errorReason} · retries: {item.retryCount}
                </div>
                <div className="flex items-center gap-2">
                  <span className={item.status === 'failed' ? 'text-[#EF4444]' : 'text-[#28C781]'}>{item.status.toUpperCase()}</span>
                  {item.status === 'failed' && (
                    <button type="button" onClick={() => retryItem(item.dlqId)} className="cmd-btn !py-1 !text-[10.5px]">
                      <RotateCcw className="w-3 h-3" /> Reintentar
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* SSE Event Stream */}
      <section className="cmd-panel p-4">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="text-[13px] font-semibold uppercase tracking-[0.08em] flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#E52332]" /> Stream de Eventos Operativos (/api/v1/events/stream · Last-Event-ID)
          </h2>
          <span className={`font-mono-tech text-[11px] ${sseConnected ? 'text-[#28C781]' : 'text-[#F0AE43]'}`}>
            {sseConnected ? 'SSE LIVE' : 'RECONECTANDO...'}
          </span>
        </div>

        <div className="bg-[#0B0B0C] border border-white/[0.06] rounded-[8px] p-3 font-mono-tech text-[11px] space-y-1.5 max-h-[300px] overflow-y-auto">
          {liveEvents.length === 0 ? (
            <div className="text-[#929292]">Esperando eventos en el canal SSE...</div>
          ) : (
            liveEvents.map((e) => (
              <div key={e.eventId} className="flex items-start justify-between gap-3 border-b border-white/[0.04] pb-1.5">
                <span>
                  <span className="text-[#929292]">[{new Date(e.createdAt).toLocaleTimeString()}]</span>{' '}
                  <span className="text-[#E52332]">{e.eventType}</span>{' '}
                  <span className="text-[#B5B5BD]">{JSON.stringify(e.payload)}</span>
                </span>
                <span className="text-[#6E6E76] shrink-0">{e.actorId}</span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}

export function AnalyticsView({ analytics }: { analytics: AnalyticsOverviewResponse | null }) {
  const s = analytics?.summary;
  const maxMissions = Math.max(1, ...(analytics?.byAgent || []).map((a) => a.missions));
  const polDist = analytics?.policyDistribution || { A0: 0, A1: 0, A2: 0, A3: 0, A4: 0 };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="cmd-panel p-3.5">
          <div className="text-[10.5px] font-mono-tech uppercase text-[#929292]">Completadas</div>
          <div className="mt-1 text-xl font-bold font-mono-tech text-[#28C781]">{s ? `${s.completed}/${s.totalMissions}` : '—'}</div>
        </div>
        <div className="cmd-panel p-3.5">
          <div className="text-[10.5px] font-mono-tech uppercase text-[#929292]">Tasa Éxito</div>
          <div className="mt-1 text-xl font-bold font-mono-tech">{s?.successRate !== null && s?.successRate !== undefined ? `${s.successRate}%` : 'N/A'}</div>
        </div>
        <div className="cmd-panel p-3.5">
          <div className="text-[10.5px] font-mono-tech uppercase text-[#929292]">Tiempo Medio</div>
          <div className="mt-1 text-xl font-bold font-mono-tech">{s?.avgDurationMs !== null && s?.avgDurationMs !== undefined ? `${s.avgDurationMs}ms` : 'N/A'}</div>
        </div>
        <div className="cmd-panel p-3.5">
          <div className="text-[10.5px] font-mono-tech uppercase text-[#929292]">Tokens / USD</div>
          <div className="mt-1 text-xl font-bold font-mono-tech">{s ? `${s.totalTokens} · $${s.totalCostUsd.toFixed(2)}` : '—'}</div>
        </div>
        <div className="cmd-panel p-3.5">
          <div className="text-[10.5px] font-mono-tech uppercase text-[#929292]">Reintentos</div>
          <div className="mt-1 text-xl font-bold font-mono-tech text-[#F0AE43]">{s?.totalRetries ?? 0}</div>
        </div>
        <div className="cmd-panel p-3.5">
          <div className="text-[10.5px] font-mono-tech uppercase text-[#929292]">Errores / DLQ</div>
          <div className="mt-1 text-xl font-bold font-mono-tech text-[#EF4444]">{s?.totalErrors ?? 0}</div>
        </div>
      </div>

      {/* Policy Distribution A0-A4 */}
      <section className="cmd-panel p-4">
        <h2 className="text-[13px] font-semibold uppercase tracking-[0.08em] mb-3">Distribución de Evaluaciones por Nivel A0–A4</h2>
        <div className="grid grid-cols-5 gap-2.5 font-mono-tech text-center">
          {(['A0', 'A1', 'A2', 'A3', 'A4'] as const).map((tier) => (
            <div key={tier} className="cmd-elevated p-3">
              <div className="text-[11px] font-bold text-[#E52332]">{tier}</div>
              <div className="text-xl font-bold mt-1">{polDist[tier] ?? 0}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="cmd-panel p-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-[13px] font-semibold uppercase tracking-[0.08em]">Productividad y Coste por Agente (12 Agentes · D1 Real)</h2>
          <span className="font-mono-tech text-[11px] text-[#929292]">Bloqueos totales: {s?.blockedActions ?? 0}</span>
        </div>
        <div className="space-y-2.5">
          {(analytics?.byAgent || []).map((row) => (
            <div key={row.agentId} className="cmd-elevated p-2.5">
              <div className="flex items-center justify-between font-mono-tech text-[11.5px] mb-1.5 flex-wrap gap-2">
                <span className="font-semibold text-[#F5F5F5]">
                  {row.label} {row.tier === 'new' && <span className="text-[#E52332] text-[10px]">(NEW)</span>}
                </span>
                <span className="text-[#929292]">
                  {row.missions} msn · {row.completed} ok · {row.blocked} blk · {row.errors ?? 0} err · {row.tokens} tok · ${(row.costUsd ?? 0).toFixed(2)}
                </span>
              </div>
              <div className="h-2 bg-[#0B0B0C] rounded-full overflow-hidden">
                <div className="h-full bg-[#E52332] transition-all" style={{ width: `${Math.round((row.missions / maxMissions) * 100)}%` }} />
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export function SystemSettings({
  actor,
  health,
  authMode,
  token,
  api,
  onTokenChange,
  onLogout,
  onRefresh,
}: {
  actor: PreviewActor | null;
  health: SystemHealthResponse | null;
  authMode: 'preview_fixture' | 'production_github';
  token: string;
  api: ReturnType<typeof createCommandApi>;
  onTokenChange: (t: string) => void;
  onLogout?: () => void;
  onRefresh: () => Promise<void>;
}) {
  const isProd = authMode === 'production_github' || health?.env === 'production';
  const gov = health?.governance || actor?.governance;
  const [dailyBudgetUsd, setDailyBudgetUsd] = useState(gov?.dailyBudgetUsd ?? 5);
  const [maxTokensPerMission, setMaxTokensPerMission] = useState(gov?.maxTokensPerMission ?? 12000);
  const [rateLimitRpm, setRateLimitRpm] = useState(gov?.rateLimitRpm ?? 60);
  const [approvalMode, setApprovalMode] = useState<'hitl' | 'auto_judge'>(gov?.approvalMode ?? 'hitl');
  const [savingGov, setSavingGov] = useState(false);
  const [govNotice, setGovNotice] = useState<{ ok: boolean; text: string } | null>(null);

  async function saveGovernance(e: React.FormEvent) {
    e.preventDefault();
    setSavingGov(true);
    setGovNotice(null);
    try {
      const res = await api.updateGovernance({
        dailyBudgetUsd: Number(dailyBudgetUsd),
        maxTokensPerMission: Number(maxTokensPerMission),
        rateLimitRpm: Number(rateLimitRpm),
        approvalMode,
      });
      setGovNotice({
        ok: true,
        text: `Gobernanza guardada en D1: presupuesto $${res.governance.dailyBudgetUsd}/día · ${res.governance.maxTokensPerMission} tok/misión · ${res.governance.rateLimitRpm} req/min · modo ${res.governance.approvalMode.toUpperCase()}.`,
      });
      await onRefresh();
    } catch (err) {
      setGovNotice({ ok: false, text: err instanceof Error ? err.message : 'Sin permisos para guardar gobernanza' });
    } finally {
      setSavingGov(false);
    }
  }

  const roadmap = [
    { id: 'PR-0', title: 'Preview Isolation (D1 + KV + R2 exclusivos + DRY_RUN + 0 tráfico prod)', done: true },
    { id: 'PR-1', title: 'Gateway Foundation (Auth, RBAC, Zod, RateLimit 429, A0–A4, Auditoría, Idempotencia)', done: true },
    { id: 'PR-2', title: 'Command Center UI (Sidebar 240px, Topbar 64px, Tokens/Coste, métricas reales)', done: true },
    { id: 'PR-3', title: 'Agent Control (12 agentes + DevAgent + SecurityAgent + 6 pestañas + Rollback)', done: true },
    { id: 'PR-4', title: 'Orchestrator (Planner, Dispatcher, Gemini+Retry, Mensajes, Evaluator, R2 Artifact)', done: true },
    { id: 'PR-5', title: 'Workflows + Integrations (8 nodos, Cron Scheduler, HMAC VANTS-BUS + Dedup + DLQ)', done: true },
    { id: 'PR-6', title: 'Monitoring + Security (SSE Last-Event-ID, Revocación KV A4, Budgets, Load + Playwright)', done: true },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="cmd-panel p-4 space-y-3">
          <h2 className="text-[13px] font-semibold uppercase tracking-[0.08em]">
            {isProd ? 'Entorno de Producción (Live)' : 'Entorno y Aislamiento (PR-0)'}
          </h2>
          <div className="space-y-2 font-mono-tech text-[12px]">
            <div className="cmd-elevated p-2.5 flex justify-between"><span className="text-[#929292]">MARCA VISIBLE</span><span>VANTS.AI.CC · VANTS COMMAND</span></div>
            <div className="cmd-elevated p-2.5 flex justify-between"><span className="text-[#929292]">CONSOLA ACTIVA</span><span>{isProd ? 'ai.vants.cc' : 'vants-command-preview.vants.workers.dev'}</span></div>
            <div className="cmd-elevated p-2.5 flex justify-between"><span className="text-[#929292]">GATEWAY / MCP</span><span>gateway.vants.cc/mcp</span></div>
            <div className="cmd-elevated p-2.5 flex justify-between"><span className="text-[#929292]">APP_ENV / DRY_RUN</span><span className="text-[#28C781]">{health?.env || (isProd ? 'production' : 'preview')} · {String(health?.dryRun ?? !isProd)}</span></div>
            <div className="cmd-elevated p-2.5 flex justify-between"><span className="text-[#929292]">ALMACENAMIENTO</span><span>{isProd ? 'vants-gateway-db · COMMAND_KV · COMMAND_R2' : 'vants-gateway-preview-db · PREVIEW_KV · PREVIEW_R2'}</span></div>
          </div>
        </section>

        <section className="cmd-panel p-4 space-y-3">
          <h2 className="text-[13px] font-semibold uppercase tracking-[0.08em]">
            {isProd ? 'Sesión GitHub OAuth (Zero-Trust)' : 'Control de Sesión RBAC (Preview)'}
          </h2>
          {isProd ? (
            <div className="space-y-2.5">
              <p className="text-[12px] text-[#929292]">
                Autenticado mediante <strong>Vants OAuth</strong> (GitHub OAuth 2.0 + PKCE + cookie HttpOnly firmada). Los tokens de prueba están deshabilitados en producción.
              </p>
              {actor && (
                <div className="cmd-elevated p-3 space-y-1 font-mono-tech text-[11.5px]">
                  <div>USUARIO: <strong className="text-[#F5F5F5]">@{actor.login || actor.subject}</strong></div>
                  <div>ROL: <strong className="text-[#28C781]">{actor.role}</strong> · TENANT: {actor.tenantId}</div>
                  <div className="text-[#929292]">PERMISOS: {(actor.permissions || []).join(', ')}</div>
                </div>
              )}
              {onLogout && (
                <button type="button" onClick={onLogout} className="cmd-btn cmd-btn-danger">
                  <LogOut className="w-3.5 h-3.5" /> Cerrar sesión de ai.vants.cc
                </button>
              )}
            </div>
          ) : (
            <>
              <p className="text-[12px] text-[#929292]">
                Alterna el actor activo para validar <span className="font-mono-tech">403</span>, límites A0–A4 y aprobaciones HITL en vivo sin tocar producción.
              </p>
              <div className="space-y-2">
                {PREVIEW_TOKENS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onTokenChange(t.id)}
                    className={`w-full cmd-elevated p-3 text-left flex items-center justify-between cursor-pointer ${token === t.id ? '!border-[#E52332]' : ''}`}
                  >
                    <span className="font-mono-tech text-[12px]">{t.label}</span>
                    {token === t.id && <span className="font-mono-tech text-[10px] text-[#E52332] font-bold">ACTIVO</span>}
                  </button>
                ))}
              </div>
              {actor && <div className="cmd-elevated p-3 font-mono-tech text-[11px] text-[#929292]">PERMISOS: {(actor.permissions || []).join(', ')}</div>}
            </>
          )}
        </section>
      </div>

      {/* Cost, Token Budget & Rate Limit Governance */}
      <form onSubmit={saveGovernance} className="cmd-panel p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="text-[13px] font-semibold uppercase tracking-[0.08em]">Control de Costes, Presupuesto y Rate Limits (D1 + KV)</h2>
          <span className="font-mono-tech text-[11px] text-[#929292]">Aplicado por el Gateway antes de ejecutar misiones</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-[10.5px] font-mono-tech uppercase text-[#929292] mb-1">Presupuesto diario (USD)</label>
            <input
              type="number"
              step="0.5"
              min={0}
              max={10000}
              value={dailyBudgetUsd}
              onChange={(e) => setDailyBudgetUsd(Number(e.target.value))}
              className="cmd-input w-full px-3 py-1.5 text-[12.5px] font-mono-tech"
            />
          </div>
          <div>
            <label className="block text-[10.5px] font-mono-tech uppercase text-[#929292] mb-1">Máx. Tokens / Misión</label>
            <input
              type="number"
              min={500}
              max={200000}
              value={maxTokensPerMission}
              onChange={(e) => setMaxTokensPerMission(Number(e.target.value))}
              className="cmd-input w-full px-3 py-1.5 text-[12.5px] font-mono-tech"
            />
          </div>
          <div>
            <label className="block text-[10.5px] font-mono-tech uppercase text-[#929292] mb-1">Rate Limit (req / min)</label>
            <input
              type="number"
              min={5}
              max={600}
              value={rateLimitRpm}
              onChange={(e) => setRateLimitRpm(Number(e.target.value))}
              className="cmd-input w-full px-3 py-1.5 text-[12.5px] font-mono-tech"
            />
          </div>
          <div>
            <label className="block text-[10.5px] font-mono-tech uppercase text-[#929292] mb-1">Modo Aprobación A3</label>
            <select
              value={approvalMode}
              onChange={(e) => setApprovalMode(e.target.value as 'hitl' | 'auto_judge')}
              className="cmd-input w-full px-3 py-1.5 text-[12px] font-mono-tech"
            >
              <option value="hitl">HITL Estricto (Recomendado)</option>
              <option value="auto_judge">Auto-Judge + Policy A0–A4</option>
            </select>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <button type="submit" disabled={savingGov} className="cmd-btn cmd-btn-primary">
            {savingGov ? 'Guardando...' : 'Guardar Gobernanza'}
          </button>
          {govNotice && (
            <span className={`font-mono-tech text-[11.5px] ${govNotice.ok ? 'text-[#28C781]' : 'text-[#EF4444]'}`}>{govNotice.text}</span>
          )}
        </div>
      </form>

      {/* PR-0..PR-6 Roadmap Verification */}
      <section className="cmd-panel p-4">
        <h2 className="text-[13px] font-semibold uppercase tracking-[0.08em] mb-3">Estado del Roadmap VANTS Command (PR-0 → PR-6)</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {roadmap.map((r) => (
            <div key={r.id} className="cmd-elevated p-3 flex items-center gap-2.5 text-[12px]">
              <CheckCircle2 className="w-4 h-4 text-[#28C781] shrink-0" />
              <span>
                <strong className="font-mono-tech text-[#E52332] mr-1.5">{r.id}</strong>
                {r.title}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
