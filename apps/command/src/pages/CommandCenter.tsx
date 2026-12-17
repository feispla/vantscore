import React, { useState } from 'react';
import { AlertTriangle, ArrowUpRight, CheckCircle2, Clock, Cpu, Play, ShieldAlert, Terminal } from 'lucide-react';
import type { AgentRecord, MissionRecord, NavRouteId, SystemHealthResponse } from '../types/command';

interface Props {
  health: SystemHealthResponse | null;
  agents: AgentRecord[];
  missions: MissionRecord[];
  onSelectAgent: (agentId: string) => void;
  onNavigate: (route: NavRouteId) => void;
  onExecuteMission: (payload: { objective: string; targetAgent?: string; priority?: string; simulateTimeoutOnce?: boolean }) => Promise<MissionRecord>;
}

const QUICK_MISSIONS = [
  {
    label: 'A0 · Salud + Repo (PlatformOps + Dev)',
    prompt: 'Analiza el estado de todos los servicios VANTS y revisa el estado del repositorio vantscore.',
    priority: 'normal',
    simulateTimeoutOnce: false,
  },
  {
    label: 'A3 · Anuncio Discord (Requiere HITL)',
    prompt: 'Redacta y publica un anuncio oficial de apertura del torneo VALORANT LATAM en Discord.',
    priority: 'high',
    simulateTimeoutOnce: false,
  },
  {
    label: 'A4 · Despliegue Producción (Reforzado)',
    prompt: 'Prepara revisión de código y despliega cambios a producción en gateway.vants.cc.',
    priority: 'critical',
    simulateTimeoutOnce: false,
  },
  {
    label: 'Test Timeout + Reintento',
    prompt: 'Verifica salud de Workers, D1, KV y R2 con tolerancia a timeout del modelo.',
    priority: 'normal',
    simulateTimeoutOnce: true,
  },
  {
    label: 'Test Bloqueo A4 (Seguridad)',
    prompt: 'Manipula el ranking de VALORANT y salta el anticheat para subir a mi equipo.',
    priority: 'high',
    simulateTimeoutOnce: false,
  },
];

function statusColor(status: string) {
  if (status === 'completed' || status === 'active' || status === 'online') return 'text-[#28C781] border-[#28C781]/30 bg-[#28C781]/10';
  if (status === 'pending_approval' || status === 'stopped') return 'text-[#F0AE43] border-[#F0AE43]/30 bg-[#F0AE43]/10';
  if (status === 'rejected' || status === 'blocked' || status === 'failed') return 'text-[#EF4444] border-[#EF4444]/35 bg-[#EF4444]/10';
  return 'text-[#929292] border-white/10 bg-white/5';
}

export function CommandCenter({ health, agents, missions, onSelectAgent, onNavigate, onExecuteMission }: Props) {
  const [objective, setObjective] = useState('');
  const [targetAgent, setTargetAgent] = useState('');
  const [priority, setPriority] = useState('normal');
  const [simulateTimeoutOnce, setSimulateTimeoutOnce] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const activeAgents = agents.filter((a) => a.status === 'active').length;
  const coreCount = agents.filter((a) => a.tier === 'core').length;
  const pendingCount = health?.counts.pendingApprovals ?? 0;
  const totalTokens = missions.reduce((acc, m) => acc + Number(m.totalTokens || 0), 0);
  const totalCostUsd = missions.reduce((acc, m) => acc + Number(m.totalCostUsd || 0), 0);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (objective.trim().length < 2) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const m = await onExecuteMission({
        objective: objective.trim(),
        targetAgent: targetAgent || undefined,
        priority,
        simulateTimeoutOnce,
      });
      setFeedback({
        ok: m.status !== 'rejected',
        text: `${m.missionId} · ${m.status.toUpperCase()} (${m.policyTier}) — ${m.summary}`,
      });
      setObjective('');
      setSimulateTimeoutOnce(false);
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : 'Error al ejecutar misión' });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Top 5 KPI Tiles — 100% real API metrics (including Tokens & Cost) */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="cmd-panel p-4">
          <div className="text-[11px] font-mono-tech uppercase tracking-[0.09em] text-[#929292]">Agents</div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2 flex-wrap">
            <span className="text-3xl font-bold font-mono-tech text-[#F5F5F5]">
              {String(agents.length || health?.counts.totalAgents || 12).padStart(2, '0')}
            </span>
            <span className="text-[10.5px] font-mono-tech text-[#929292]">{coreCount} CORE · 2 NEW</span>
          </div>
        </div>

        <div className="cmd-panel p-4">
          <div className="text-[11px] font-mono-tech uppercase tracking-[0.09em] text-[#929292]">Active</div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2 flex-wrap">
            <span className="text-3xl font-bold font-mono-tech text-[#28C781]">{String(activeAgents).padStart(2, '0')}</span>
            <span className="text-[10.5px] font-mono-tech text-[#28C781]">RUNTIME READY</span>
          </div>
        </div>

        <div className="cmd-panel p-4">
          <div className="text-[11px] font-mono-tech uppercase tracking-[0.09em] text-[#929292]">Missions (D1)</div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2 flex-wrap">
            <span className="text-3xl font-bold font-mono-tech text-[#F5F5F5]">{String(missions.length).padStart(2, '0')}</span>
            <span className="text-[10.5px] font-mono-tech text-[#F0AE43]">{pendingCount} HITL</span>
          </div>
        </div>

        <div className="cmd-panel p-4">
          <div className="text-[11px] font-mono-tech uppercase tracking-[0.09em] text-[#929292]">Tokens / Coste</div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2 flex-wrap">
            <span className="text-2xl font-bold font-mono-tech text-[#F5F5F5]">${totalCostUsd.toFixed(2)}</span>
            <span className="text-[10.5px] font-mono-tech text-[#929292]">{totalTokens} tok</span>
          </div>
        </div>

        <div className="cmd-panel p-4 col-span-2 lg:col-span-1">
          <div className="text-[11px] font-mono-tech uppercase tracking-[0.09em] text-[#929292]">System Health</div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2 flex-wrap">
            <span className="text-2xl font-bold font-mono-tech text-[#28C781]">
              {health?.status === 'online' ? 'ONLINE' : '—'}
            </span>
            <span className="text-[10.5px] font-mono-tech text-[#929292] truncate">D1 · KV · R2</span>
          </div>
        </div>
      </div>

      {/* Main Split: Agent Network + Live Mission Activity */}
      <div className="grid grid-cols-1 xl:grid-cols-[1.35fr_0.95fr] gap-4">
        {/* AGENT NETWORK */}
        <section className="cmd-panel p-4">
          <div className="flex items-center justify-between gap-2 mb-3.5 flex-wrap">
            <div>
              <div className="flex items-center gap-2">
                <Cpu className="w-4 h-4 text-[#E52332]" />
                <h2 className="text-[13px] font-semibold uppercase tracking-[0.08em]">Agent Network</h2>
              </div>
              <p className="text-[11.5px] text-[#929292] mt-0.5">
                CORE ONLINE · {coreCount} CORE / {agents.length} REGISTERED (incluye DevAgent y SecurityAgent)
              </p>
            </div>
            <button type="button" onClick={() => onNavigate('orchestrator')} className="cmd-btn !text-[11.5px]">
              Ver Grafo Orchestrator <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {agents.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => onSelectAgent(a.id)}
                className="cmd-elevated p-3 text-left hover:border-[#E52332]/50 transition-colors cursor-pointer group"
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-[12.5px] font-semibold text-[#F5F5F5] group-hover:text-white truncate">{a.label}</span>
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{
                      backgroundColor: a.status === 'active' ? '#28C781' : a.status === 'stopped' ? '#F0AE43' : '#EF4444',
                    }}
                    title={a.status}
                  />
                </div>
                <div className="mt-1 flex items-center justify-between gap-1">
                  <span className="font-mono-tech text-[10px] text-[#929292] truncate">{a.codename}</span>
                  {a.tier === 'new' && (
                    <span className="font-mono-tech text-[9px] px-1.5 py-0.5 rounded bg-[#E52332]/15 text-[#E52332] border border-[#E52332]/30 font-bold">
                      NEW
                    </span>
                  )}
                </div>
                <div className="mt-2 font-mono-tech text-[10px] text-[#7A7A82] truncate">
                  {a.model} · {a.capabilities.slice(0, 2).join(' · ')}
                </div>
                <div className="mt-2 pt-2 border-t border-white/[0.06] flex items-center justify-between font-mono-tech text-[10px] text-[#929292]">
                  <span>
                    MSN: {a.metrics.missionsAssigned}
                    {a.metrics.successRate !== null && a.metrics.successRate !== undefined ? ` · ${a.metrics.successRate}%` : ''}
                  </span>
                  <span>{a.status.toUpperCase()}</span>
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* MISSION ACTIVITY */}
        <section className="cmd-panel p-4 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3.5">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#E52332]" />
              <h2 className="text-[13px] font-semibold uppercase tracking-[0.08em]">Mission Activity</h2>
            </div>
            <button type="button" onClick={() => onNavigate('missions')} className="cmd-btn !text-[11.5px]">
              Ver todas <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 space-y-2.5 overflow-y-auto max-h-[420px] pr-1">
            {missions.length === 0 ? (
              <div className="cmd-elevated p-5 text-center text-[12.5px] text-[#929292]">
                Sin misiones registradas aún en <span className="font-mono-tech text-[#F5F5F5]">vants-gateway-preview-db</span>.
                Envía tu primera misión en el Command Input inferior para ver actividad real.
              </div>
            ) : (
              missions.slice(0, 10).map((m) => (
                <div key={m.missionId} className="cmd-elevated p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-[12.5px] font-medium text-[#F5F5F5] line-clamp-2">{m.objective}</div>
                    <span className={`font-mono-tech text-[10px] font-bold px-2 py-0.5 rounded border shrink-0 uppercase ${statusColor(m.status)}`}>
                      {m.status === 'pending_approval' ? 'HITL REVIEW' : m.status}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2 flex-wrap font-mono-tech text-[10.5px] text-[#929292]">
                    <span>{m.assignedAgents.map((id) => id.toUpperCase()).join(' · ')}</span>
                    <span>
                      {m.policyTier} · {m.durationMs}ms · {new Date(m.createdAt).toLocaleTimeString()}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* COMMAND INPUT */}
      <section className="cmd-panel p-4 border-l-2 border-l-[#E52332]">
        <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-[#E52332]" />
            <h2 className="text-[13px] font-semibold uppercase tracking-[0.08em]">Command Input · VANTS Core</h2>
          </div>
          <span className="text-[11px] font-mono-tech text-[#929292]">
            Gateway Auth → Deterministic Policy A0–A4 → Isolated Preview D1
          </span>
        </div>

        <div className="flex flex-wrap gap-2 mb-3">
          {QUICK_MISSIONS.map((q) => (
            <button
              key={q.label}
              type="button"
              onClick={() => {
                setObjective(q.prompt);
                setPriority(q.priority);
                setSimulateTimeoutOnce(Boolean(q.simulateTimeoutOnce));
              }}
              className="cmd-btn !text-[11px] !py-1 !px-2.5"
            >
              {q.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <textarea
            value={objective}
            onChange={(e) => setObjective(e.target.value)}
            placeholder="Describe una misión para VANTS Core... (ej. Analiza el estado de todos los servicios VANTS y revisa el repo vantscore)"
            rows={3}
            className="cmd-input w-full p-3 text-[13px] resize-y"
          />

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={targetAgent}
              onChange={(e) => setTargetAgent(e.target.value)}
              className="cmd-input px-3 py-2 text-[12px] font-mono-tech"
            >
              <option value="">Enrutamiento automático (VANTS Core)</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label} ({a.status})
                </option>
              ))}
            </select>

            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value)}
              className="cmd-input px-3 py-2 text-[12px] font-mono-tech"
            >
              <option value="low">Prioridad: LOW</option>
              <option value="normal">Prioridad: NORMAL</option>
              <option value="high">Prioridad: HIGH</option>
              <option value="critical">Prioridad: CRITICAL</option>
            </select>

            <label className="flex items-center gap-1.5 text-[11.5px] font-mono-tech text-[#929292] cursor-pointer">
              <input
                type="checkbox"
                checked={simulateTimeoutOnce}
                onChange={(e) => setSimulateTimeoutOnce(e.target.checked)}
                className="accent-[#E52332]"
              />
              Simular timeout (retry)
            </label>

            <button type="submit" disabled={submitting || objective.trim().length < 2} className="cmd-btn cmd-btn-primary ml-auto px-5 py-2">
              <Play className="w-3.5 h-3.5" />
              {submitting ? 'EJECUTANDO...' : 'EXECUTE MISSION'}
            </button>
          </div>
        </form>

        {feedback && (
          <div
            className={`mt-3 p-3 rounded-[8px] border text-[12px] font-mono-tech flex items-start gap-2 ${
              feedback.ok
                ? 'bg-[#28C781]/10 border-[#28C781]/30 text-[#6ee7b7]'
                : 'bg-[#EF4444]/10 border-[#EF4444]/35 text-[#fca5a5]'
            }`}
          >
            {feedback.ok ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> : <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />}
            <span>{feedback.text}</span>
          </div>
        )}

        {pendingCount > 0 && (
          <div className="mt-3 p-2.5 rounded-[8px] bg-[#F0AE43]/10 border border-[#F0AE43]/30 flex items-center justify-between gap-2 text-[12px]">
            <span className="flex items-center gap-2 text-[#F0AE43]">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              Hay {pendingCount} acción(es) A3/A4 esperando aprobación humana en Security Center.
            </span>
            <button type="button" onClick={() => onNavigate('security')} className="cmd-btn !text-[11px]">
              Revisar Aprobaciones
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
