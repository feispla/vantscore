import React, { useEffect, useState } from 'react';
import { Check, Columns, Download, Eye, FileText, List, Search, X, XCircle } from 'lucide-react';
import type { AgentMessageRecord, ApprovalRecord, MissionRecord } from '../types/command';
import type { createCommandApi } from '../services/api';

interface Props {
  missions: MissionRecord[];
  api: ReturnType<typeof createCommandApi>;
  onGlobalRefresh: () => Promise<void>;
}

const KANBAN_COLS: { id: MissionRecord['status']; label: string; color: string }[] = [
  { id: 'pending_approval', label: 'HITL Pending', color: '#F0AE43' },
  { id: 'completed', label: 'Completed', color: '#28C781' },
  { id: 'rejected', label: 'Blocked / Rejected', color: '#EF4444' },
  { id: 'cancelled', label: 'Cancelled', color: '#929292' },
];

export function MissionControl({ missions, api, onGlobalRefresh }: Props) {
  const [view, setView] = useState<'table' | 'kanban' | 'detail'>('table');
  const [statusFilter, setStatusFilter] = useState('');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>(missions[0]?.missionId || '');
  const [detailMessages, setDetailMessages] = useState<AgentMessageRecord[]>([]);
  const [detailApprovals, setDetailApprovals] = useState<ApprovalRecord[]>([]);
  const [artifactText, setArtifactText] = useState<string | null>(null);
  const [artifactStorage, setArtifactStorage] = useState<string>('');
  const [notice, setNotice] = useState<string | null>(null);

  const filtered = missions.filter((m) => {
    if (statusFilter && m.status !== statusFilter) return false;
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      return m.objective.toLowerCase().includes(q) || m.missionId.toLowerCase().includes(q) || m.assignedAgents.some((a) => a.includes(q));
    }
    return true;
  });

  const selected = missions.find((m) => m.missionId === selectedId) || filtered[0] || missions[0] || null;

  useEffect(() => {
    if (view !== 'detail' || !selected) return;
    setArtifactText(null);
    let cancelled = false;
    void api
      .getMission(selected.missionId)
      .then((res) => {
        if (!cancelled) {
          setDetailMessages(res.messages || []);
          setDetailApprovals(res.approvals || []);
        }
      })
      .catch(() => null);
    return () => {
      cancelled = true;
    };
  }, [view, selected?.missionId, api]);

  async function loadArtifact(format: 'md' | 'json', download = false) {
    if (!selected) return;
    try {
      const res = await api.getMissionArtifact(selected.missionId, format);
      setArtifactText(res.text);
      setArtifactStorage(res.storage);
      if (download) {
        const blob = new Blob([res.text], { type: format === 'json' ? 'application/json' : 'text/markdown' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${selected.missionId}.${format}`;
        a.click();
        URL.revokeObjectURL(url);
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Error descargando artefacto R2');
    }
  }

  async function handleCancel(id: string) {
    setNotice(null);
    try {
      await api.cancelMission(id);
      setNotice(`Misión ${id} cancelada y auditada.`);
      await onGlobalRefresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'No se pudo cancelar la misión');
    }
  }

  async function handleApproval(approvalId: string, decision: 'approve' | 'reject') {
    setNotice(null);
    try {
      await api.decideApproval(approvalId, decision, `${decision} desde Mission Control`);
      setNotice(`Aprobación ${approvalId}: ${decision.toUpperCase()} registrada.`);
      await onGlobalRefresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Error al decidir aprobación');
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 flex-wrap">
          <button type="button" onClick={() => setView('table')} className={`cmd-btn ${view === 'table' ? '!border-[#E52332] !text-white' : ''}`}>
            <List className="w-3.5 h-3.5" /> Tabla ({filtered.length})
          </button>
          <button type="button" onClick={() => setView('kanban')} className={`cmd-btn ${view === 'kanban' ? '!border-[#E52332] !text-white' : ''}`}>
            <Columns className="w-3.5 h-3.5" /> Kanban
          </button>
          <button type="button" onClick={() => setView('detail')} className={`cmd-btn ${view === 'detail' ? '!border-[#E52332] !text-white' : ''}`}>
            <Eye className="w-3.5 h-3.5" /> Detalle de ejecución
          </button>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#929292] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filtrar misiones..."
              className="cmd-input pl-8 pr-2.5 py-1.5 text-[12px] w-48"
            />
          </div>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="cmd-input px-2.5 py-1.5 text-[11.5px] font-mono-tech">
            <option value="">Todos los estados</option>
            <option value="pending_approval">HITL Pending</option>
            <option value="completed">Completed</option>
            <option value="rejected">Rejected</option>
            <option value="cancelled">Cancelled</option>
            <option value="failed">Failed</option>
          </select>
        </div>
      </div>

      {notice && <div className="cmd-elevated p-2.5 font-mono-tech text-[11.5px] text-[#F0AE43]">{notice}</div>}

      {view === 'table' && (
        <div className="cmd-panel overflow-x-auto">
          <table className="w-full text-left border-collapse text-[12px]">
            <thead>
              <tr className="border-b border-white/[0.08] font-mono-tech text-[10.5px] uppercase text-[#929292]">
                <th className="p-3">ID</th>
                <th className="p-3">Objetivo</th>
                <th className="p-3">Agentes</th>
                <th className="p-3">Política</th>
                <th className="p-3">Estado</th>
                <th className="p-3">Tokens / Coste</th>
                <th className="p-3">Duración</th>
                <th className="p-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-6 text-center text-[#929292]">
                    No hay misiones para este filtro en D1 Preview.
                  </td>
                </tr>
              ) : (
                filtered.map((m) => (
                  <tr key={m.missionId} className="border-b border-white/[0.05] hover:bg-white/[0.02]">
                    <td className="p-3 font-mono-tech text-[11px] text-[#929292] whitespace-nowrap">{m.missionId.slice(0, 14)}…</td>
                    <td className="p-3 max-w-[320px] truncate text-[#F5F5F5]">{m.objective}</td>
                    <td className="p-3 font-mono-tech text-[11px] text-[#929292]">{m.assignedAgents.join(', ')}</td>
                    <td className="p-3 font-mono-tech text-[11px]">{m.policyTier}</td>
                    <td className="p-3 font-mono-tech text-[10.5px] uppercase">
                      <span
                        className={
                          m.status === 'completed'
                            ? 'text-[#28C781]'
                            : m.status === 'pending_approval'
                              ? 'text-[#F0AE43]'
                              : m.status === 'rejected' || m.status === 'failed'
                                ? 'text-[#EF4444]'
                                : 'text-[#929292]'
                        }
                      >
                        {m.status}
                      </span>
                    </td>
                    <td className="p-3 font-mono-tech text-[11px] text-[#929292]">
                      {m.totalTokens} · ${m.totalCostUsd.toFixed(2)}
                    </td>
                    <td className="p-3 font-mono-tech text-[11px] text-[#929292]">{m.durationMs}ms</td>
                    <td className="p-3 text-right whitespace-nowrap space-x-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedId(m.missionId);
                          setView('detail');
                        }}
                        className="cmd-btn !py-1 !px-2 !text-[11px]"
                      >
                        Ver
                      </button>
                      {m.status === 'pending_approval' && (
                        <button type="button" onClick={() => handleCancel(m.missionId)} className="cmd-btn cmd-btn-danger !py-1 !px-2 !text-[11px]">
                          Cancelar
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {view === 'kanban' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {KANBAN_COLS.map((col) => {
            const list = filtered.filter((m) => m.status === col.id);
            return (
              <div key={col.id} className="cmd-panel p-3.5 flex flex-col gap-2.5 min-h-[300px]">
                <div className="flex items-center justify-between pb-2 border-b border-white/[0.08]">
                  <span className="text-[12px] font-semibold flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: col.color }} />
                    {col.label}
                  </span>
                  <span className="font-mono-tech text-[11px] text-[#929292]">{list.length}</span>
                </div>
                {list.length === 0 ? (
                  <div className="text-[11.5px] text-[#6E6E76] p-3 text-center">Vacío</div>
                ) : (
                  list.map((m) => (
                    <button
                      key={m.missionId}
                      type="button"
                      onClick={() => {
                        setSelectedId(m.missionId);
                        setView('detail');
                      }}
                      className="cmd-elevated p-3 text-left hover:border-[#E52332]/45 cursor-pointer"
                    >
                      <div className="text-[12px] font-medium text-[#F5F5F5] line-clamp-2">{m.objective}</div>
                      <div className="mt-2 font-mono-tech text-[10px] text-[#929292] flex justify-between">
                        <span>{m.assignedAgents.join(', ')}</span>
                        <span>{m.policyTier}</span>
                      </div>
                    </button>
                  ))
                )}
              </div>
            );
          })}
        </div>
      )}

      {view === 'detail' && (
        <div className="cmd-panel p-4 space-y-4">
          {!selected ? (
            <div className="text-[12.5px] text-[#929292]">Selecciona o ejecuta una misión para inspeccionar su trazabilidad.</div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-3 flex-wrap border-b border-white/[0.08] pb-3">
                <div>
                  <div className="font-mono-tech text-[11px] text-[#929292]">
                    {selected.missionId} · TRACE: {selected.traceId}
                  </div>
                  <h3 className="text-[16px] font-semibold mt-1">{selected.objective}</h3>
                  <p className="text-[12.5px] text-[#929292] mt-1">{selected.summary}</p>
                </div>
                {selected.status === 'pending_approval' && (
                  <button type="button" onClick={() => handleCancel(selected.missionId)} className="cmd-btn cmd-btn-danger">
                    <XCircle className="w-3.5 h-3.5" /> Cancelar Misión
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 font-mono-tech text-[11px]">
                <div className="cmd-elevated p-2.5"><div className="text-[10px] text-[#929292]">SOLICITANTE</div><div className="mt-1 truncate">{selected.actorSub}</div></div>
                <div className="cmd-elevated p-2.5"><div className="text-[10px] text-[#929292]">PRIORIDAD</div><div className="mt-1 uppercase">{selected.priority}</div></div>
                <div className="cmd-elevated p-2.5"><div className="text-[10px] text-[#929292]">POLÍTICA</div><div className="mt-1">{selected.policyTier}</div></div>
                <div className="cmd-elevated p-2.5"><div className="text-[10px] text-[#929292]">TOKENS / COSTE</div><div className="mt-1">{selected.totalTokens} · ${selected.totalCostUsd.toFixed(2)}</div></div>
                <div className="cmd-elevated p-2.5"><div className="text-[10px] text-[#929292]">DURACIÓN</div><div className="mt-1">{selected.durationMs}ms</div></div>
                <div className="cmd-elevated p-2.5"><div className="text-[10px] text-[#929292]">REINTENTOS</div><div className="mt-1">{selected.retriesCount || 0}</div></div>
              </div>

              {detailApprovals.filter((a) => a.status === 'pending').length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-mono-tech uppercase text-[#F0AE43]">Aprobaciones HITL pendientes</div>
                  {detailApprovals
                    .filter((a) => a.status === 'pending')
                    .map((ap) => (
                      <div key={ap.approvalId} className="cmd-elevated p-3 flex items-center justify-between gap-2 flex-wrap border-[#F0AE43]/30">
                        <span className="text-[12px]">
                          <strong className="font-mono-tech text-[#E52332] mr-2">{ap.policyTier}</strong>
                          {ap.label} (<span className="font-mono-tech text-[#929292]">{ap.tool}</span>)
                        </span>
                        <div className="flex gap-2">
                          <button type="button" onClick={() => handleApproval(ap.approvalId, 'approve')} className="cmd-btn cmd-btn-ok !py-1">
                            <Check className="w-3.5 h-3.5" /> Aprobar (Dry-Run)
                          </button>
                          <button type="button" onClick={() => handleApproval(ap.approvalId, 'reject')} className="cmd-btn cmd-btn-danger !py-1">
                            <X className="w-3.5 h-3.5" /> Rechazar
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="text-[11px] font-mono-tech uppercase text-[#929292]">
                    Entregable Consolidado (R2 Artifact {artifactStorage ? `· ${artifactStorage}` : ''})
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button type="button" onClick={() => loadArtifact('md', false)} className="cmd-btn !py-1 !text-[11px]">
                      <FileText className="w-3 h-3" /> Leer R2 (.md)
                    </button>
                    <button type="button" onClick={() => loadArtifact('md', true)} className="cmd-btn !py-1 !text-[11px]">
                      <Download className="w-3 h-3" /> Descargar .md
                    </button>
                    <button type="button" onClick={() => loadArtifact('json', true)} className="cmd-btn !py-1 !text-[11px]">
                      <Download className="w-3 h-3" /> Descargar .json
                    </button>
                  </div>
                </div>
                {(artifactText || selected.deliverable) && (
                  <pre className="bg-[#0B0B0C] border border-white/[0.08] rounded-[8px] p-3 font-mono-tech text-[11px] text-[#D4D4D8] whitespace-pre-wrap max-h-[240px] overflow-y-auto">
                    {artifactText || selected.deliverable}
                  </pre>
                )}
              </div>

              <div className="space-y-2">
                <div className="text-[11px] font-mono-tech uppercase text-[#929292]">Subtareas y timeline de ejecución</div>
                {selected.steps.map((s) => (
                  <div key={s.stepId} className="cmd-elevated p-3 flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[12.5px] font-semibold">
                        {s.stepId.toUpperCase()} · {s.agentLabel} · <span className="font-mono-tech text-[#929292]">{s.tool}</span>
                      </div>
                      {s.dependsOn && s.dependsOn.length > 0 && (
                        <div className="font-mono-tech text-[10px] text-[#929292]">dependsOn: {s.dependsOn.join(', ')}</div>
                      )}
                      <p className="text-[12px] text-[#929292] mt-0.5">{s.detail}</p>
                    </div>
                    <span className="font-mono-tech text-[10.5px] uppercase px-2 py-0.5 rounded border border-white/10">{s.status}</span>
                  </div>
                ))}
              </div>

              {detailMessages.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-mono-tech uppercase text-[#929292]">Mensajes internos de agentes</div>
                  {detailMessages.map((msg) => (
                    <div key={msg.messageId} className="cmd-elevated p-2.5 font-mono-tech text-[11px]">
                      <span className="text-[#E52332]">{msg.fromAgent}</span> → <span className="text-[#28C781]">{msg.toAgent}</span> · {msg.summary}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
