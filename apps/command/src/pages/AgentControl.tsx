import React, { useEffect, useState } from 'react';
import { Bot, Brain, Database, FileText, Play, Power, RotateCcw, Save, Square, Wrench } from 'lucide-react';
import type { AgentConfigVersion, AgentRecord, AuditLogRecord, MemoryEntry, MissionRecord, ToolCatalogItem } from '../types/command';
import type { createCommandApi } from '../services/api';

type AgentTab = 'overview' | 'brain' | 'tools' | 'memory' | 'tasks' | 'logs';

interface Props {
  agents: AgentRecord[];
  selectedAgentId: string;
  onSelectAgentId: (id: string) => void;
  api: ReturnType<typeof createCommandApi>;
  onGlobalRefresh: () => Promise<void>;
}

export function AgentControl({ agents, selectedAgentId, onSelectAgentId, api, onGlobalRefresh }: Props) {
  const [tierFilter, setTierFilter] = useState<'all' | 'core' | 'registered' | 'new'>('all');
  const [tab, setTab] = useState<AgentTab>('overview');
  const [detail, setDetail] = useState<{
    agent: AgentRecord;
    availableTools: ToolCatalogItem[];
    versions: AgentConfigVersion[];
    tasks: MissionRecord[];
    logs: AuditLogRecord[];
    memories: MemoryEntry[];
  } | null>(null);
  const [modelDraft, setModelDraft] = useState('');
  const [instructionsDraft, setInstructionsDraft] = useState('');
  const [toolsDraft, setToolsDraft] = useState<string[]>([]);
  const [assignPrompt, setAssignPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; msg: string } | null>(null);

  const activeId = selectedAgentId || agents[0]?.id || 'scout';

  async function loadDetail(id: string) {
    try {
      const res = await api.getAgent(id);
      setDetail(res);
      setModelDraft(res.agent.model);
      setInstructionsDraft(res.agent.instructions);
      setToolsDraft(res.agent.tools || []);
    } catch (err) {
      setNotice({ ok: false, msg: err instanceof Error ? err.message : 'Error cargando agente' });
    }
  }

  useEffect(() => {
    if (activeId) void loadDetail(activeId);
  }, [activeId, api]);

  async function runLifecycle(action: 'start' | 'stop' | 'restart' | 'enable' | 'disable') {
    setBusy(true);
    setNotice(null);
    try {
      const res = await api.agentAction(activeId, action);
      setNotice({ ok: true, msg: `${res.agent.label}: acción "${action}" aplicada (estado: ${res.agent.status}).` });
      await Promise.all([loadDetail(activeId), onGlobalRefresh()]);
    } catch (err) {
      setNotice({ ok: false, msg: err instanceof Error ? err.message : 'Acción rechazada por RBAC' });
    } finally {
      setBusy(false);
    }
  }

  async function saveBrain(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const res = await api.updateAgent(activeId, { model: modelDraft, instructions: instructionsDraft });
      setNotice({ ok: true, msg: `Configuración guardada (v${res.agent.version} · modelo ${res.agent.model}).` });
      await Promise.all([loadDetail(activeId), onGlobalRefresh()]);
    } catch (err) {
      setNotice({ ok: false, msg: err instanceof Error ? err.message : 'Sin permisos para editar configuración' });
    } finally {
      setBusy(false);
    }
  }

  async function handleRollback(version: number) {
    setBusy(true);
    setNotice(null);
    try {
      const res = await api.rollbackAgent(activeId, version);
      setNotice({ ok: true, msg: `Configuración restaurada desde v${res.rolledBackFrom} (nueva v${res.agent.version}).` });
      await Promise.all([loadDetail(activeId), onGlobalRefresh()]);
    } catch (err) {
      setNotice({ ok: false, msg: err instanceof Error ? err.message : 'Error restaurando versión' });
    } finally {
      setBusy(false);
    }
  }

  async function saveTools() {
    if (toolsDraft.length === 0) {
      setNotice({ ok: false, msg: 'Debes mantener al menos 1 herramienta permitida.' });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const res = await api.updateAgent(activeId, { tools: toolsDraft });
      setNotice({ ok: true, msg: `Herramientas actualizadas para ${res.agent.label} (${res.agent.tools.length} activas · v${res.agent.version}).` });
      await Promise.all([loadDetail(activeId), onGlobalRefresh()]);
    } catch (err) {
      setNotice({ ok: false, msg: err instanceof Error ? err.message : 'Sin permisos para modificar herramientas' });
    } finally {
      setBusy(false);
    }
  }

  function toggleTool(toolId: string) {
    setToolsDraft((prev) => (prev.includes(toolId) ? prev.filter((t) => t !== toolId) : [...prev, toolId]));
  }

  async function assignMission(e: React.FormEvent) {
    e.preventDefault();
    if (assignPrompt.trim().length < 2) return;
    setBusy(true);
    setNotice(null);
    try {
      const m = await api.createMission({ objective: assignPrompt.trim(), targetAgent: activeId });
      setAssignPrompt('');
      setNotice({ ok: m.status !== 'rejected', msg: `Misión ${m.missionId} asignada → ${m.status.toUpperCase()} (${m.policyTier}).` });
      await Promise.all([loadDetail(activeId), onGlobalRefresh()]);
    } catch (err) {
      setNotice({ ok: false, msg: err instanceof Error ? err.message : 'Error al asignar misión' });
    } finally {
      setBusy(false);
    }
  }

  const filteredAgents = agents.filter((a) => tierFilter === 'all' || a.tier === tierFilter);
  const current = detail?.agent || agents.find((a) => a.id === activeId);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[290px_1fr] gap-4">
      {/* Left 12-agent roster */}
      <aside className="cmd-panel p-3.5 space-y-3 h-fit">
        <div className="flex items-center justify-between">
          <span className="text-[12px] font-semibold uppercase tracking-[0.08em]">12 Agentes</span>
          <span className="font-mono-tech text-[10.5px] text-[#929292]">{filteredAgents.length} mostrados</span>
        </div>

        <div className="grid grid-cols-4 gap-1 text-[10.5px] font-mono-tech">
          {(['all', 'core', 'registered', 'new'] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setTierFilter(f)}
              className={`py-1 rounded border cursor-pointer uppercase ${
                tierFilter === f
                  ? 'bg-[#E52332]/15 border-[#E52332]/50 text-[#F5F5F5]'
                  : 'bg-[#181818] border-white/[0.06] text-[#929292]'
              }`}
            >
              {f}
            </button>
          ))}
        </div>

        <div className="space-y-1.5 max-h-[620px] overflow-y-auto pr-0.5">
          {filteredAgents.map((a) => {
            const active = a.id === activeId;
            return (
              <button
                key={a.id}
                type="button"
                onClick={() => {
                  onSelectAgentId(a.id);
                  setNotice(null);
                }}
                className={`w-full p-2.5 rounded-[8px] border text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#181818] border-[#E52332]/55 text-[#F5F5F5]'
                    : 'bg-[#121214] border-white/[0.06] text-[#929292] hover:border-white/15 hover:text-[#F5F5F5]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-semibold truncate">{a.label}</span>
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{
                      backgroundColor: a.status === 'active' ? '#28C781' : a.status === 'stopped' ? '#F0AE43' : '#EF4444',
                    }}
                  />
                </div>
                <div className="mt-1 flex items-center justify-between font-mono-tech text-[10px] text-[#7A7A82]">
                  <span>{a.codename}</span>
                  <span>{a.status.toUpperCase()}</span>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Right Individual Agent Profile (6 tabs) */}
      <section className="cmd-panel p-4 space-y-4 min-w-0 overflow-hidden">
        {current && (
          <>
            <div className="flex items-start justify-between gap-3 flex-wrap pb-3.5 border-b border-white/[0.08]">
              <div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h2 className="text-[18px] font-bold text-[#F5F5F5]">{current.label}</h2>
                  <span className="font-mono-tech text-[11px] px-2 py-0.5 rounded bg-[#181818] border border-white/10 text-[#929292]">
                    {current.codename}
                  </span>
                  <span
                    className={`font-mono-tech text-[10.5px] font-bold px-2 py-0.5 rounded border uppercase ${
                      current.status === 'active'
                        ? 'text-[#28C781] border-[#28C781]/35 bg-[#28C781]/10'
                        : current.status === 'stopped'
                          ? 'text-[#F0AE43] border-[#F0AE43]/35 bg-[#F0AE43]/10'
                          : 'text-[#EF4444] border-[#EF4444]/35 bg-[#EF4444]/10'
                    }`}
                  >
                    {current.status}
                  </span>
                  {current.heartbeatAt && (
                    <span className="font-mono-tech text-[10px] text-[#28C781]">
                      KV HB: {new Date(current.heartbeatAt).toLocaleTimeString()}
                    </span>
                  )}
                </div>
                <p className="text-[12.5px] text-[#929292] mt-1">{current.role}</p>
              </div>

              {/* Lifecycle Controls */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <button type="button" disabled={busy} onClick={() => runLifecycle('start')} className="cmd-btn cmd-btn-ok !py-1.5">
                  <Play className="w-3.5 h-3.5" /> Start
                </button>
                <button type="button" disabled={busy} onClick={() => runLifecycle('stop')} className="cmd-btn !py-1.5">
                  <Square className="w-3.5 h-3.5" /> Stop
                </button>
                <button type="button" disabled={busy} onClick={() => runLifecycle('restart')} className="cmd-btn !py-1.5">
                  <RotateCcw className="w-3.5 h-3.5" /> Restart
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => runLifecycle(current.enabled ? 'disable' : 'enable')}
                  className={`cmd-btn !py-1.5 ${current.enabled ? 'cmd-btn-danger' : 'cmd-btn-ok'}`}
                >
                  <Power className="w-3.5 h-3.5" /> {current.enabled ? 'Disable' : 'Enable'}
                </button>
              </div>
            </div>

            {notice && (
              <div
                className={`p-2.5 rounded-[8px] border font-mono-tech text-[11.5px] ${
                  notice.ok
                    ? 'bg-[#28C781]/10 border-[#28C781]/30 text-[#6ee7b7]'
                    : 'bg-[#EF4444]/10 border-[#EF4444]/35 text-[#fca5a5]'
                }`}
              >
                {notice.msg}
              </div>
            )}

            {/* 6 Tabs */}
            <div className="flex items-center gap-1.5 border-b border-white/[0.08] pb-2.5 overflow-x-auto">
              {[
                { id: 'overview', label: 'Overview', icon: Bot },
                { id: 'brain', label: 'Brain', icon: Brain },
                { id: 'tools', label: 'Tools', icon: Wrench },
                { id: 'memory', label: 'Memory', icon: Database },
                { id: 'tasks', label: `Tasks (${detail?.tasks.length ?? 0})`, icon: Play },
                { id: 'logs', label: `Logs (${detail?.logs.length ?? 0})`, icon: FileText },
              ].map((t) => {
                const Icon = t.icon;
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id as AgentTab)}
                    className={`cmd-btn !py-1.5 !px-3 shrink-0 ${
                      active ? '!bg-[#E52332]/15 !border-[#E52332]/50 !text-[#F5F5F5]' : '!bg-transparent !text-[#929292]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {t.label}
                  </button>
                );
              })}
            </div>

            {/* Tab Content */}
            {tab === 'overview' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="cmd-elevated p-3">
                    <div className="text-[10.5px] font-mono-tech text-[#929292]">MODELO</div>
                    <div className="mt-1 font-mono-tech text-[12.5px] font-semibold text-[#F5F5F5]">{current.model}</div>
                  </div>
                  <div className="cmd-elevated p-3">
                    <div className="text-[10.5px] font-mono-tech text-[#929292]">MISIONES</div>
                    <div className="mt-1 font-mono-tech text-xl font-bold text-[#F5F5F5]">{current.metrics.missionsAssigned}</div>
                  </div>
                  <div className="cmd-elevated p-3">
                    <div className="text-[10.5px] font-mono-tech text-[#929292]">COMPLETADAS</div>
                    <div className="mt-1 font-mono-tech text-xl font-bold text-[#28C781]">{current.metrics.missionsCompleted}</div>
                  </div>
                  <div className="cmd-elevated p-3">
                    <div className="text-[10.5px] font-mono-tech text-[#929292]">BLOQUEADAS A0–A4</div>
                    <div className="mt-1 font-mono-tech text-xl font-bold text-[#EF4444]">{current.metrics.actionsBlocked}</div>
                  </div>
                </div>

                <div className="cmd-elevated p-3.5">
                  <div className="text-[11px] font-mono-tech uppercase text-[#929292] mb-2">Capacidades declaradas</div>
                  <div className="flex flex-wrap gap-2">
                    {current.capabilities.map((c) => (
                      <span key={c} className="font-mono-tech text-[11px] px-2.5 py-1 rounded bg-[#111111] border border-white/10">
                        {c}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Assign mission directly */}
                <form onSubmit={assignMission} className="cmd-elevated p-3.5 space-y-2.5">
                  <div className="text-[11.5px] font-mono-tech uppercase text-[#F5F5F5]">Asignar misión directa a {current.label}</div>
                  <div className="flex gap-2 flex-wrap sm:flex-nowrap">
                    <input
                      type="text"
                      value={assignPrompt}
                      onChange={(e) => setAssignPrompt(e.target.value)}
                      placeholder={`Ej. Ejecuta diagnóstico técnico usando ${current.label}...`}
                      className="cmd-input flex-1 px-3 py-2 text-[12.5px]"
                    />
                    <button type="submit" disabled={busy || assignPrompt.trim().length < 2} className="cmd-btn cmd-btn-primary">
                      <Play className="w-3.5 h-3.5" /> Assign Mission
                    </button>
                  </div>
                </form>
              </div>
            )}

            {tab === 'brain' && (
              <form onSubmit={saveBrain} className="space-y-3.5">
                <div>
                  <label className="block text-[11px] font-mono-tech uppercase text-[#929292] mb-1.5">Modelo asignado</label>
                  <select value={modelDraft} onChange={(e) => setModelDraft(e.target.value)} className="cmd-input w-full sm:w-80 px-3 py-2 text-[12.5px] font-mono-tech">
                    <option value="gemini-2.5-flash">gemini-2.5-flash</option>
                    <option value="gemini-2.5-pro">gemini-2.5-pro</option>
                    <option value="gemini-flash-lite-latest">gemini-flash-lite-latest</option>
                    <option value="deterministic">deterministic (Preview)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-mono-tech uppercase text-[#929292] mb-1.5">
                    Instrucciones del sistema (Config v{current.version})
                  </label>
                  <textarea
                    rows={5}
                    value={instructionsDraft}
                    onChange={(e) => setInstructionsDraft(e.target.value)}
                    className="cmd-input w-full p-3 text-[12.5px]"
                  />
                </div>

                <button type="submit" disabled={busy} className="cmd-btn cmd-btn-primary">
                  <Save className="w-3.5 h-3.5" /> Guardar Brain (D1 Versionado)
                </button>

                {(detail?.versions || []).length > 0 && (
                  <div className="pt-4 border-t border-white/[0.08] space-y-2">
                    <div className="text-[11px] font-mono-tech uppercase text-[#929292]">
                      Historial de Versiones y Rollback ({detail?.versions.length})
                    </div>
                    <div className="space-y-1.5 max-h-[180px] overflow-y-auto">
                      {(detail?.versions || []).map((v) => (
                        <div key={v.version} className="cmd-elevated p-2.5 flex items-center justify-between gap-2 flex-wrap font-mono-tech text-[11px]">
                          <div className="min-w-0">
                            <strong className="text-[#F5F5F5]">v{v.version}</strong> · {v.model} · {v.tools.length} tools ·{' '}
                            <span className="text-[#929292]">{v.changedBy}</span>
                          </div>
                          {v.version !== current.version && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleRollback(v.version)}
                              className="cmd-btn !py-1 !px-2 !text-[10.5px]"
                            >
                              <RotateCcw className="w-3 h-3" /> Restaurar v{v.version}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </form>
            )}

            {tab === 'tools' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="text-[12px] text-[#929292]">
                    Configura qué herramientas puede invocar <strong className="text-[#F5F5F5]">{current.label}</strong> (cada ejecución sigue sujeta a A0–A4):
                  </div>
                  <button type="button" disabled={busy || toolsDraft.length === 0} onClick={saveTools} className="cmd-btn cmd-btn-primary !py-1.5">
                    <Save className="w-3.5 h-3.5" /> Guardar Tools ({toolsDraft.length})
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(detail?.availableTools || []).map((tool) => {
                    const checked = toolsDraft.includes(tool.id);
                    return (
                      <label
                        key={tool.id}
                        className={`cmd-elevated p-2.5 flex items-start justify-between gap-2.5 cursor-pointer min-w-0 ${
                          checked ? '!border-[#E52332]/50 bg-[#1B1416]' : ''
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleTool(tool.id)}
                            className="mt-0.5 accent-[#E52332]"
                          />
                          <div className="min-w-0">
                            <div className="font-mono-tech text-[11.5px] text-[#F5F5F5] truncate">{tool.id}</div>
                            <div className="text-[11px] text-[#929292]">{tool.label}</div>
                          </div>
                        </div>
                        <span
                          className={`font-mono-tech text-[10px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${
                            tool.tier === 'A4'
                              ? 'text-[#EF4444] border-[#EF4444]/35 bg-[#EF4444]/10'
                              : tool.tier === 'A3'
                                ? 'text-[#F0AE43] border-[#F0AE43]/35 bg-[#F0AE43]/10'
                                : 'text-[#28C781] border-[#28C781]/30 bg-[#28C781]/10'
                          }`}
                        >
                          {tool.tier}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {tab === 'memory' && (
              <div className="space-y-2.5">
                {(detail?.memories || []).length === 0 ? (
                  <div className="cmd-elevated p-4 text-[12.5px] text-[#929292]">Sin entradas de memoria asociadas aún.</div>
                ) : (
                  (detail?.memories || []).map((mem) => (
                    <div key={mem.memoryId} className="cmd-elevated p-3">
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-[12.5px]">{mem.title}</strong>
                        <span className="font-mono-tech text-[10px] uppercase text-[#929292]">{mem.category}</span>
                      </div>
                      <p className="text-[12px] text-[#929292] mt-1">{mem.content}</p>
                    </div>
                  ))
                )}
              </div>
            )}

            {tab === 'tasks' && (
              <div className="space-y-2.5">
                {(detail?.tasks || []).length === 0 ? (
                  <div className="cmd-elevated p-4 text-[12.5px] text-[#929292]">Este agente aún no tiene misiones ejecutadas en Preview.</div>
                ) : (
                  (detail?.tasks || []).map((t) => (
                    <div key={t.missionId} className="cmd-elevated p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12.5px] font-medium">{t.objective}</span>
                        <span className="font-mono-tech text-[10px] uppercase px-2 py-0.5 rounded border border-white/10">{t.status}</span>
                      </div>
                      <div className="mt-1 font-mono-tech text-[10.5px] text-[#929292]">
                        {t.missionId} · {t.policyTier} · {t.durationMs}ms
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {tab === 'logs' && (
              <div className="space-y-2">
                {(detail?.logs || []).length === 0 ? (
                  <div className="cmd-elevated p-4 text-[12.5px] text-[#929292]">Sin logs de auditoría para este agente todavía.</div>
                ) : (
                  (detail?.logs || []).map((l) => (
                    <div key={l.logId} className="cmd-elevated p-2.5 font-mono-tech text-[11px] flex items-center justify-between gap-2 flex-wrap">
                      <span>
                        <strong className="text-[#F5F5F5]">{l.tool}</strong> · {l.policyTier} · {l.reason}
                      </span>
                      <span className={l.policyDecision === 'deny' ? 'text-[#EF4444]' : 'text-[#28C781]'}>{l.policyDecision.toUpperCase()}</span>
                    </div>
                  ))
                )}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
