import React, { useState } from 'react';
import { Activity, Check, Shield, X } from 'lucide-react';
import type {
  AnalyticsOverviewResponse,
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
                  <td className={`p-2 uppercase ${ev.policyDecision === 'deny' ? 'text-[#EF4444]' : 'text-[#28C781]'}`}>{ev.policyDecision}</td>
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
  sseConnected,
}: {
  health: SystemHealthResponse | null;
  liveEvents: SystemEventRecord[];
  sseConnected: boolean;
}) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
        {(health?.services || []).map((svc) => (
          <div key={svc.id} className="cmd-panel p-4">
            <div className="flex items-center justify-between gap-2">
              <strong className="text-[13.5px]">{svc.name}</strong>
              <span
                className={`font-mono-tech text-[10px] font-bold px-2 py-0.5 rounded border uppercase ${
                  svc.status === 'online'
                    ? 'text-[#28C781] border-[#28C781]/35 bg-[#28C781]/10'
                    : 'text-[#F0AE43] border-[#F0AE43]/35 bg-[#F0AE43]/10'
                }`}
              >
                {svc.status}
              </span>
            </div>
            <p className="text-[12px] text-[#929292] mt-1.5">{svc.detail}</p>
            <div className="mt-3 pt-2 border-t border-white/[0.06] font-mono-tech text-[11px] text-[#929292] flex justify-between">
              <span>LATENCIA ESTIMADA</span>
              <span className="text-[#F5F5F5]">{svc.status === 'isolated' ? 'ISOLATED' : `${svc.latencyMs}ms`}</span>
            </div>
          </div>
        ))}
      </div>

      <section className="cmd-panel p-4">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="text-[13px] font-semibold uppercase tracking-[0.08em] flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#E52332]" /> Stream de Eventos Operativos (/api/v1/events/stream)
          </h2>
          <span className={`font-mono-tech text-[11px] ${sseConnected ? 'text-[#28C781]' : 'text-[#F0AE43]'}`}>
            {sseConnected ? 'SSE CONECTADO' : 'RECONECTANDO...'}
          </span>
        </div>

        <div className="bg-[#0B0B0C] border border-white/[0.06] rounded-[8px] p-3 font-mono-tech text-[11px] space-y-1.5 max-h-[340px] overflow-y-auto">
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

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="cmd-panel p-4">
          <div className="text-[11px] font-mono-tech uppercase text-[#929292]">Misiones Completadas</div>
          <div className="mt-1 text-2xl font-bold font-mono-tech text-[#28C781]">
            {s ? `${s.completed} / ${s.totalMissions}` : '—'}
          </div>
        </div>
        <div className="cmd-panel p-4">
          <div className="text-[11px] font-mono-tech uppercase text-[#929292]">Tasa de Éxito</div>
          <div className="mt-1 text-2xl font-bold font-mono-tech text-[#F5F5F5]">
            {s?.successRate !== null && s?.successRate !== undefined ? `${s.successRate}%` : 'N/A'}
          </div>
        </div>
        <div className="cmd-panel p-4">
          <div className="text-[11px] font-mono-tech uppercase text-[#929292]">Tiempo Medio</div>
          <div className="mt-1 text-2xl font-bold font-mono-tech text-[#F5F5F5]">
            {s?.avgDurationMs !== null && s?.avgDurationMs !== undefined ? `${s.avgDurationMs}ms` : 'N/A'}
          </div>
        </div>
        <div className="cmd-panel p-4">
          <div className="text-[11px] font-mono-tech uppercase text-[#929292]">Tokens / Coste Preview</div>
          <div className="mt-1 text-2xl font-bold font-mono-tech text-[#F5F5F5]">
            {s ? `${s.totalTokens} · $${s.totalCostUsd.toFixed(2)}` : '—'}
          </div>
        </div>
      </div>

      <section className="cmd-panel p-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-[13px] font-semibold uppercase tracking-[0.08em]">Productividad por Agente (12 Agentes · Datos Reales D1)</h2>
          <span className="font-mono-tech text-[11px] text-[#929292]">Bloqueos totales: {s?.blockedActions ?? 0}</span>
        </div>
        <div className="space-y-2.5">
          {(analytics?.byAgent || []).map((row) => (
            <div key={row.agentId} className="cmd-elevated p-2.5">
              <div className="flex items-center justify-between font-mono-tech text-[11.5px] mb-1.5">
                <span className="font-semibold text-[#F5F5F5]">
                  {row.label} {row.tier === 'new' && <span className="text-[#E52332] text-[10px]">(NEW)</span>}
                </span>
                <span className="text-[#929292]">
                  {row.missions} msn · {row.completed} ok · {row.blocked} blk · {row.tokens} tok
                </span>
              </div>
              <div className="h-2 bg-[#0B0B0C] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#E52332] transition-all"
                  style={{ width: `${Math.round((row.missions / maxMissions) * 100)}%` }}
                />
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
  token,
  onTokenChange,
}: {
  actor: PreviewActor | null;
  health: SystemHealthResponse | null;
  token: string;
  onTokenChange: (t: string) => void;
}) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <section className="cmd-panel p-4 space-y-3">
        <h2 className="text-[13px] font-semibold uppercase tracking-[0.08em]">Entorno y Aislamiento (PR-0)</h2>
        <div className="space-y-2 font-mono-tech text-[12px]">
          <div className="cmd-elevated p-2.5 flex justify-between"><span className="text-[#929292]">MARCA VISIBLE</span><span>VANTS.AI.CC · VANTS COMMAND</span></div>
          <div className="cmd-elevated p-2.5 flex justify-between"><span className="text-[#929292]">DOMINIO PREVIEW</span><span>preview.vants.cc</span></div>
          <div className="cmd-elevated p-2.5 flex justify-between"><span className="text-[#929292]">DOMINIO PRODUCCIÓN</span><span>ai.vants.cc (intacto)</span></div>
          <div className="cmd-elevated p-2.5 flex justify-between"><span className="text-[#929292]">APP_ENV</span><span className="text-[#F0AE43]">{health?.env || 'preview'}</span></div>
          <div className="cmd-elevated p-2.5 flex justify-between"><span className="text-[#929292]">DRY_RUN</span><span className="text-[#28C781]">{String(health?.dryRun ?? true)}</span></div>
          <div className="cmd-elevated p-2.5 flex justify-between"><span className="text-[#929292]">EXTERNAL_ACTIONS_ENABLED</span><span className="text-[#28C781]">{String(health?.externalActionsEnabled ?? false)}</span></div>
          <div className="cmd-elevated p-2.5 flex justify-between"><span className="text-[#929292]">BASE D1 AISLADA</span><span>vants-gateway-preview-db</span></div>
        </div>
      </section>

      <section className="cmd-panel p-4 space-y-3">
        <h2 className="text-[13px] font-semibold uppercase tracking-[0.08em]">Control de Sesión RBAC (Preview)</h2>
        <p className="text-[12px] text-[#929292]">
          En Preview puedes alternar el rol del actor para validar en vivo los códigos <span className="font-mono-tech">403</span>, límites A0–A4 y aprobaciones HITL sin usar credenciales de producción.
        </p>
        <div className="space-y-2">
          {PREVIEW_TOKENS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onTokenChange(t.id)}
              className={`w-full cmd-elevated p-3 text-left flex items-center justify-between cursor-pointer ${
                token === t.id ? '!border-[#E52332]' : ''
              }`}
            >
              <span className="font-mono-tech text-[12px]">{t.label}</span>
              {token === t.id && <span className="font-mono-tech text-[10px] text-[#E52332] font-bold">ACTIVO</span>}
            </button>
          ))}
        </div>
        {actor && (
          <div className="cmd-elevated p-3 font-mono-tech text-[11px] text-[#929292]">
            PERMISOS: {actor.permissions.join(', ')}
          </div>
        )}
      </section>
    </div>
  );
}
