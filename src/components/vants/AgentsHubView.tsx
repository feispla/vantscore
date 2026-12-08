import type { CSSProperties } from 'react';
import {
  Activity,
  Bot,
  BrainCircuit,
  Database,
  Gauge,
  Layers,
  ListChecks,
  Pause,
  Play,
  Radio,
  ShieldCheck,
  Sparkles,
  Terminal,
  Waypoints,
  Zap,
} from 'lucide-react';
import type { AiTaskRecord, EngineMode, TaskRequest } from '../../types/vantsCore';
import type { AgentRunLog } from '../../core/repository';
import { VANTS_AGENTS, getVantsAgentByDomain } from '../../data/vantsAgents';

type VantsAgentId = (typeof VANTS_AGENTS)[number]['id'];

export type HubTab = 'command' | 'approvals' | 'events' | 'architecture';

interface AgentsHubViewProps {
  tasks: AiTaskRecord[];
  reportsCount: number;
  eventsCount: number;
  engineMode: EngineMode;
  isDispatching: boolean;
  agentsPaused: boolean;
  onPauseToggle: () => void;
  appCheckConfigured: boolean;
  runs: (AgentRunLog & { id: string; timeLabel?: string })[];
  tokenStats: { total: number; lastModel: string; series: number[] };
  memoryCount: number;
  searchQuery: string;
  onQuickDispatch: (request: TaskRequest) => void;
  onOpenChat: (agentId?: string) => void;
  onOpenTab: (tab: HubTab) => void;
}

/** Etiqueta de métrica principal por agente (datos reales: operaciones ejecutadas). */
const METRIC_LABEL: Record<VantsAgentId, string> = {
  scout: 'Informes',
  tactics: 'Estrategias',
  sponsor: 'Valoraciones',
  community: 'Anuncios',
  platform: 'Blueprints',
  intel: 'Análisis',
};

/** Subtítulo corto de tarjeta, como en el mockup del Centro de Agentes IA. */
const SHORT_ROLE: Record<VantsAgentId, string> = {
  scout: 'Talento',
  tactics: 'Estrategia',
  sponsor: 'Negocio',
  community: 'Comunidad',
  platform: 'Operaciones',
  intel: 'Inteligencia',
};

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/** Sparkline SVG real: dibuja la serie que recibe (sin inventar puntos). */
function Sparkline({ values, color, height = 36 }: { values: number[]; color: string; height?: number }) {
  const width = 130;
  if (values.length < 2) {
    return (
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full" style={{ height }} aria-hidden="true">
        <line
          x1="0"
          y1={height / 2}
          x2={width}
          y2={height / 2}
          stroke={color}
          strokeWidth="1.5"
          strokeDasharray="4 4"
          opacity="0.45"
        />
      </svg>
    );
  }
  const step = width / (values.length - 1);
  const points = values
    .map((v, i) => `${(i * step).toFixed(1)},${(height - 3 - clamp01(v) * (height - 6)).toFixed(1)}`)
    .join(' ');
  const last = points.split(' ').pop()?.split(',') ?? ['0', '0'];
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full" style={{ height }} aria-hidden="true">
      <polyline points={points} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={last[0]} cy={last[1]} r="2.5" fill={color} />
    </svg>
  );
}

function formatTokens(total: number): string {
  if (total >= 1_000_000) return `${(total / 1_000_000).toFixed(1)}M`;
  if (total >= 1_000) return `${Math.round(total / 1_000)}K`;
  return String(total);
}

export function AgentsHubView({
  tasks,
  reportsCount,
  eventsCount,
  engineMode,
  isDispatching,
  agentsPaused,
  onPauseToggle,
  appCheckConfigured,
  runs,
  tokenStats,
  memoryCount,
  searchQuery,
  onQuickDispatch,
  onOpenChat,
  onOpenTab,
}: AgentsHubViewProps) {
  const pendingCount = tasks.filter((t) => t.status === 'pending_approval').length;
  const approvedCount = tasks.filter((t) => t.status === 'approved').length;
  const failedRuns = runs.filter((r) => r.status === 'failed').length;
  const avgConfidence =
    runs.length > 0 ? runs.reduce((sum, r) => sum + r.confidence, 0) / runs.length : 0;
  const avgLatency =
    runs.length > 0 ? Math.round(runs.reduce((sum, r) => sum + r.elapsedMs, 0) / runs.length) : 0;
  const successRate = runs.length > 0 ? Math.round(((runs.length - failedRuns) / runs.length) * 100) : 100;

  // Feed en tiempo real: operaciones reales del orquestador (filtra el buscador).
  const searchActive = searchQuery.trim().length > 0;
  const feed = tasks
    .filter((t) => !searchActive || matchesSearch(t, searchQuery))
    .slice(0, 8);

  const securityChecks = [
    { label: 'Firebase App Check', ok: appCheckConfigured },
    { label: 'reCAPTCHA Enterprise', ok: appCheckConfigured },
    { label: failedRuns === 0 ? 'Sin anomalías detectadas' : `${failedRuns} ejecución(es) fallida(s)`, ok: failedRuns === 0 },
    { label: runs.length > 0 ? 'Auditoría activa' : 'Auditoría en espera', ok: true },
  ];
  const allSecure = securityChecks.every((c) => c.ok);

  return (
    <div className="space-y-5">
      {/* ── Hero: Central de Agentes ─────────────────────────────── */}
      <section className="vants-glass-panel rounded-2xl border border-zinc-800/90 overflow-hidden">
        <div className="grid lg:grid-cols-[1.25fr_1fr] gap-6 p-6 sm:p-8">
          <div className="flex flex-col justify-center gap-5 min-w-0">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl bg-zinc-950 border border-red-500/50 p-2 shadow-lg shadow-red-950/50">
                <img src={`${import.meta.env.BASE_URL}vants-logo.png`} alt="VANTS AI" className="w-full h-full object-contain" />
              </div>
              <div className="min-w-0">
                <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-zinc-50 vants-hero-title">
                  VANTS <span className="text-red-500">AI</span>
                </h2>
                <p className="font-mono text-[11px] text-red-400/90 mt-0.5 tracking-wider uppercase">
                  Central de Agentes · vants.cc/ai
                </p>
              </div>
            </div>

            <p className="text-sm sm:text-[15px] text-zinc-300 leading-relaxed max-w-xl">
              Núcleo operativo de agentes de IA para esports: <strong className="text-zinc-100">6 agentes
              especializados</strong> en formación, un orquestador que clasifica y enruta cada orden,
              herramientas verificadas y <strong className="text-zinc-100">aprobación humana obligatoria
              (HITL)</strong> antes de que nada salga al público.
            </p>

            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
              <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1 text-emerald-300">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                6/6 AGENTES ONLINE
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900/90 border border-zinc-800 px-2.5 py-1 text-zinc-300">
                <Waypoints className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                Motor: <span className="text-zinc-100">{engineMode}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900/90 border border-zinc-800 px-2.5 py-1 text-zinc-300">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                App Check Enterprise
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-md bg-amber-500/10 border border-amber-500/30 px-2.5 py-1 text-amber-300">
                <ListChecks className="w-3.5 h-3.5" aria-hidden="true" />
                HITL obligatorio
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onOpenChat()}
                className="inline-flex items-center gap-2 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] px-4 py-2.5 text-sm font-semibold text-white transition-colors shadow-lg shadow-red-950/40 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400"
              >
                <Bot className="w-4 h-4" aria-hidden="true" />
                Hablar con VANTS AI
              </button>
              <button
                type="button"
                onClick={() => onOpenTab('command')}
                className="inline-flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 hover:border-zinc-500 px-4 py-2.5 text-sm font-medium text-zinc-200 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500"
              >
                <Terminal className="w-4 h-4" aria-hidden="true" />
                Nueva orden
              </button>
              <button
                type="button"
                onClick={() => onOpenTab('architecture')}
                className="inline-flex items-center gap-2 rounded-lg border border-zinc-800 bg-transparent hover:bg-zinc-900 px-4 py-2.5 text-sm font-medium text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500"
              >
                <Layers className="w-4 h-4" aria-hidden="true" />
                Arquitectura
              </button>
            </div>
          </div>

          {/* Radar de la matriz de agentes (visual puro, CSS) */}
          <div className="hidden lg:flex items-center justify-center" aria-hidden="true">
            <div className="vants-radar relative w-64 h-64 rounded-full">
              <div className="absolute inset-6 rounded-full border border-zinc-800/80" />
              <div className="absolute inset-14 rounded-full border border-zinc-800/60" />
              <div className="absolute inset-0 rounded-full border border-red-500/25" />
              <div className="vants-radar-sweep absolute inset-0 rounded-full" />
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="w-12 h-12 rounded-xl bg-zinc-950 border border-red-500/50 p-2">
                  <img src={`${import.meta.env.BASE_URL}vants-logo.png`} alt="" className="w-full h-full object-contain" />
                </div>
              </div>
              {VANTS_AGENTS.map((agent, index) => {
                const angle = (index * 60 - 90) * (Math.PI / 180);
                const x = 50 + Math.cos(angle) * 43;
                const y = 50 + Math.sin(angle) * 43;
                return (
                  <div
                    key={agent.id}
                    className="absolute -translate-x-1/2 -translate-y-1/2 group"
                    style={{ left: `${x}%`, top: `${y}%` }}
                    title={agent.name}
                  >
                    <span
                      className="block w-2.5 h-2.5 rounded-full animate-pulse"
                      style={{ backgroundColor: agent.accentHex, boxShadow: `0 0 12px ${agent.accentHex}` }}
                    />
                    <span className="absolute left-1/2 -translate-x-1/2 mt-1.5 font-mono text-[9px] text-zinc-500 whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity">
                      {agent.name.replace('Agent', '')}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Tira de KPIs operativos */}
        <div className="border-t border-zinc-800/90 grid grid-cols-2 sm:grid-cols-5 divide-x divide-y sm:divide-y-0 divide-zinc-800/80 bg-black/30">
          {[
            { label: 'Órdenes totales', value: String(tasks.length), icon: Activity },
            { label: 'Pendientes HITL', value: String(pendingCount), icon: Zap, highlight: pendingCount > 0 },
            { label: 'Aprobadas', value: String(approvedCount), icon: ShieldCheck },
            { label: 'Reportes scouting', value: String(reportsCount), icon: Bot },
            { label: 'Eventos ingestados', value: String(eventsCount), icon: Radio },
          ].map((kpi) => (
            <div key={kpi.label} className="px-4 py-3 flex items-center gap-3 min-w-0">
              <kpi.icon
                className={`w-4 h-4 shrink-0 ${kpi.highlight ? 'text-amber-400' : 'text-zinc-500'}`}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <div
                  className={`text-lg font-bold leading-none tabular-nums ${
                    kpi.highlight ? 'text-amber-300' : 'text-zinc-100'
                  }`}
                >
                  {kpi.value}
                </div>
                <div className="text-[10px] font-mono uppercase tracking-wide text-zinc-500 truncate">
                  {kpi.label}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ── Tarjetas neón de los 6 agentes ──────────────────────────── */}
      <section aria-labelledby="hub-agents-heading">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h3 id="hub-agents-heading" className="text-lg font-bold text-zinc-50">
              Estado de los 6 agentes
            </h3>
            <p className="text-xs text-zinc-500 mt-0.5">
              Métricas reales del motor: operaciones ejecutadas, confianza y última actividad por agente.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-mono ${
                agentsPaused
                  ? 'bg-amber-500/10 border-amber-500/40 text-amber-300'
                  : 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${agentsPaused ? 'bg-amber-400' : 'bg-emerald-400 animate-pulse'}`}
                aria-hidden="true"
              />
              {agentsPaused ? 'AGENTES EN PAUSA' : '6/6 AGENTES EN LÍNEA'}
            </span>
            <button
              type="button"
              onClick={onPauseToggle}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                agentsPaused
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  : 'bg-[#DC2626] hover:bg-[#B91C1C] text-white'
              }`}
            >
              {agentsPaused ? (
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Pause className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {agentsPaused ? 'Reactivar Agentes' : 'Pausar Agentes'}
            </button>
          </div>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-6 gap-3">
          {VANTS_AGENTS.map((agent) => {
            const agentRuns = runs.filter((r) => r.agentId === agent.id);
            const ops = tasks.filter((t) => t.targetAgent === agent.domain).length;
            const avgConf =
              agentRuns.length > 0
                ? agentRuns.reduce((s, r) => s + r.confidence, 0) / agentRuns.length
                : 0;
            const lastRun = agentRuns[0];
            const AgentIcon = agent.icon;
            return (
              <article
                key={agent.id}
                className="vants-neon-card rounded-xl border p-3.5 flex flex-col gap-2.5"
                style={{ '--va': agent.accentHex } as CSSProperties}
              >
                <div className="flex items-start justify-between gap-2">
                  <div
                    className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${agent.accentClasses}`}
                  >
                    <AgentIcon className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-zinc-900/90 border border-zinc-800 px-2 py-0.5 text-[9px] font-mono text-zinc-400">
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${agentsPaused ? 'bg-amber-400' : 'bg-emerald-400 animate-pulse'}`}
                      aria-hidden="true"
                    />
                    {agentsPaused ? 'PAUSA' : 'ACTIVO'}
                  </span>
                </div>

                <div>
                  <div className="text-sm font-bold text-zinc-50">{agent.name}</div>
                  <div className="text-[11px] text-zinc-500">{SHORT_ROLE[agent.id]}</div>
                </div>

                <div className="flex items-end justify-between gap-1">
                  <div className="leading-none">
                    <div className="text-2xl font-bold tabular-nums" style={{ color: agent.accentHex }}>
                      {ops}
                    </div>
                    <div className="text-[10px] font-mono text-zinc-500 mt-1">{METRIC_LABEL[agent.id]}</div>
                  </div>
                  <div className="w-[110px] shrink-0">
                    <Sparkline values={agentRuns.map((r) => r.confidence)} color={agent.accentHex} />
                  </div>
                </div>

                <div className="flex items-center gap-1.5 text-[10px] font-mono text-zinc-500 min-w-0">
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: agent.accentHex }}
                    aria-hidden="true"
                  />
                  <span className="truncate">
                    {lastRun
                      ? `${lastRun.status === 'failed' ? 'Fallo' : 'Última op'} · ${lastRun.timeLabel ?? 'sesión'}`
                      : 'En espera de órdenes'}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onOpenChat(agent.id)}
                    className="flex-1 rounded-md border border-zinc-700 bg-zinc-900/80 hover:border-zinc-500 px-2 py-1.5 text-[11px] font-semibold text-zinc-200 hover:text-white transition-colors cursor-pointer"
                  >
                    Ver detalles →
                  </button>
                  <button
                    type="button"
                    disabled={isDispatching || agentsPaused}
                    onClick={() =>
                      onQuickDispatch({
                        organizationId: 'vants_global_hq',
                        userRole: 'head_coach',
                        prompt: agent.quickPrompt,
                      })
                    }
                    title={agent.quickPrompt}
                    aria-label={`Despachar orden de ${agent.name}`}
                    className="rounded-md bg-red-600/15 border border-red-500/40 text-red-300 hover:bg-red-600/30 hover:text-white disabled:opacity-40 px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* ── Actividad en tiempo real + Arquitectura ─────────────────── */}
      <section className="grid lg:grid-cols-[1.6fr_1fr] gap-3">
        <div className="vants-glass-panel rounded-xl border border-zinc-800/90 p-4 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-zinc-800/80">
            <div className="flex items-center gap-2">
              <Radio className="w-4 h-4 text-red-400" aria-hidden="true" />
              <h3 className="text-sm font-bold text-zinc-50">Actividad en Tiempo Real</h3>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-mono text-emerald-300">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" aria-hidden="true" />
              {searchActive ? `FILTRO: ${searchQuery.toUpperCase()}` : 'ÚLTIMAS OPERACIONES'}
            </span>
          </div>

          {feed.length === 0 ? (
            <p className="text-xs text-zinc-500 py-8 text-center">
              Sin operaciones registradas aún. Despacha una orden desde cualquier tarjeta de agente.
            </p>
          ) : (
            <ol className="mt-2 space-y-0 divide-y divide-zinc-800/60">
              {feed.map((task, index) => {
                const agent = getVantsAgentByDomain(task.targetAgent);
                const accent = agent?.accentHex ?? '#ef4444';
                const FeedIcon = agent?.icon ?? Bot;
                return (
                  <li key={task.id} className="flex items-center gap-3 py-2.5">
                    <span className="font-mono text-[10px] text-zinc-600 tabular-nums shrink-0">
                      {task.createdAtLabel}
                    </span>
                    <span
                      className="w-6 h-6 rounded-md border flex items-center justify-center shrink-0"
                      style={{
                        borderColor: `${accent}55`,
                        backgroundColor: `${accent}1a`,
                      }}
                    >
                      <FeedIcon className="w-3.5 h-3.5" style={{ color: accent }} aria-hidden="true" />
                    </span>
                    <span className="text-xs text-zinc-300 truncate flex-1 min-w-0">
                      <span className="font-semibold text-zinc-100">{agent?.name ?? 'Orquestador'}:</span>{' '}
                      {task.prompt.length > 90 ? `${task.prompt.slice(0, 90)}…` : task.prompt}
                    </span>
                    <span
                      className={`shrink-0 font-mono text-[9px] uppercase px-1.5 py-0.5 rounded border ${
                        task.status === 'pending_approval'
                          ? 'bg-amber-500/10 border-amber-500/40 text-amber-300'
                          : task.status === 'approved'
                            ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
                            : 'bg-zinc-500/10 border-zinc-500/40 text-zinc-400'
                      }`}
                    >
                      {task.status === 'pending_approval' ? 'HITL' : task.status === 'approved' ? 'Aprobada' : 'Rechazada'}
                    </span>
                    {index === 0 && (
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" aria-hidden="true" />
                    )}
                  </li>
                );
              })}
            </ol>
          )}
          <button
            type="button"
            onClick={() => onOpenTab('approvals')}
            className="mt-auto pt-3 text-right text-[11px] font-semibold text-red-400 hover:text-red-300 transition-colors cursor-pointer"
          >
            Ver cola HITL ({pendingCount}) →
          </button>
        </div>

        <div className="vants-glass-panel rounded-xl border border-zinc-800/90 p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BrainCircuit className="w-4 h-4 text-red-400" aria-hidden="true" />
              <h3 className="text-sm font-bold text-zinc-50">Arquitectura de VANTS Core</h3>
            </div>
            <button
              type="button"
              onClick={() => onOpenTab('architecture')}
              className="text-[10px] font-mono text-zinc-500 hover:text-zinc-300 transition-colors cursor-pointer"
            >
              Ver arquitectura →
            </button>
          </div>

          <div className="rounded-lg border border-red-500/50 bg-red-950/30 px-3 py-2.5 text-center shadow-lg shadow-red-950/30">
            <div className="text-sm font-bold text-zinc-50">VantsOrchestrator</div>
            <div className="text-[10px] text-zinc-400">Planifica · Coordina · Ejecuta</div>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {VANTS_AGENTS.map((agent) => {
              const AgentIcon = agent.icon;
              return (
                <div
                  key={agent.id}
                  className="rounded-md border bg-zinc-950/60 px-1 py-1.5 text-center"
                  style={{ borderColor: `${agent.accentHex}44` }}
                  title={agent.name}
                >
                  <AgentIcon className="w-4 h-4 mx-auto" style={{ color: agent.accentHex }} aria-hidden="true" />
                  <div className="text-[9px] font-semibold text-zinc-300 mt-0.5 truncate">
                    {agent.name.replace('Agent', '')}
                  </div>
                  <div className="text-[8px] text-zinc-600 truncate">{SHORT_ROLE[agent.id]}</div>
                </div>
              );
            })}
          </div>

          <div className="rounded-lg border border-zinc-800 bg-black/50 px-3 py-2 text-center">
            <div className="text-xs font-semibold text-zinc-200 flex items-center justify-center gap-1.5">
              <Database className="w-3.5 h-3.5 text-red-400" aria-hidden="true" />
              Firebase + Herramientas
            </div>
            <div className="text-[9px] font-mono text-zinc-500 mt-0.5">
              Firestore · Telemetría · EMV · Discord · Tácticas · Benchmarks
            </div>
          </div>
        </div>
      </section>

      {/* ── Rendimiento · Costes · Memoria · Seguridad ──────────────── */}
      <section className="grid sm:grid-cols-2 2xl:grid-cols-4 gap-3">
        {/* Rendimiento del Motor */}
        <div className="vants-glass-panel rounded-xl border border-zinc-800/90 p-4">
          <div className="flex items-center justify-between gap-2 pb-2">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-red-400" aria-hidden="true" />
              <h3 className="text-sm font-bold text-zinc-50">Rendimiento del Motor</h3>
            </div>
            <span className="font-mono text-[9px] text-zinc-600">ÚLTIMAS 12 EJECUCIONES</span>
          </div>
          <Sparkline
            values={runs.slice(0, 12).map((r) => clamp01(1 - Math.min(r.elapsedMs / 10000, 1)))}
            color="#ef4444"
            height={44}
          />
          <div className="mt-2 grid grid-cols-3 gap-2 text-center">
            <div>
              <div className="text-sm font-bold text-zinc-100 tabular-nums">{avgLatency || '—'}</div>
              <div className="text-[9px] font-mono text-zinc-500">MS MEDIA</div>
            </div>
            <div>
              <div className="text-sm font-bold text-emerald-300 tabular-nums">{successRate}%</div>
              <div className="text-[9px] font-mono text-zinc-500">ÉXITO</div>
            </div>
            <div>
              <div className="text-sm font-bold text-zinc-100 tabular-nums">{runs.length}</div>
              <div className="text-[9px] font-mono text-zinc-500">EJECUCIONES</div>
            </div>
          </div>
        </div>

        {/* Costes de IA (tokens reales registrados) */}
        <div className="vants-glass-panel rounded-xl border border-zinc-800/90 p-4">
          <div className="flex items-center justify-between gap-2 pb-2">
            <div className="flex items-center gap-2">
              <Gauge className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              <h3 className="text-sm font-bold text-zinc-50">Costes de IA (tokens)</h3>
            </div>
            <span className="font-mono text-[9px] text-zinc-600">SESIÓN</span>
          </div>
          <div className="text-2xl font-bold text-emerald-300 tabular-nums">
            {formatTokens(tokenStats.total)}
          </div>
          <div className="text-[10px] font-mono text-zinc-500">
            Tokens registrados · sin facturación USD
          </div>
          <div className="mt-1.5">
            <Sparkline values={tokenStats.series} color="#22c55e" height={40} />
          </div>
          <div className="text-[10px] font-mono text-zinc-500 truncate">
            Modelo: {tokenStats.lastModel || 'fallback-deterministic'}
          </div>
        </div>

        {/* Memoria de Agentes */}
        <div className="vants-glass-panel rounded-xl border border-zinc-800/90 p-4">
          <div className="flex items-center justify-between gap-2 pb-2">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-purple-400" aria-hidden="true" />
              <h3 className="text-sm font-bold text-zinc-50">Memoria de Agentes</h3>
            </div>
            <span className="font-mono text-[9px] text-zinc-600">PERSISTENTE</span>
          </div>
          <div className="flex items-center gap-4">
            <div
              className="vants-donut relative w-16 h-16 rounded-full shrink-0 grid place-items-center"
              style={{
                background: `conic-gradient(#22c55e ${Math.round(clamp01(avgConfidence) * 360)}deg, #27272a 0deg)`,
              }}
              role="img"
              aria-label={`Confianza media del motor: ${Math.round(avgConfidence * 100)}%`}
            >
              <div className="w-12 h-12 rounded-full bg-[#0d0d11] grid place-items-center">
                <span className="text-xs font-bold text-emerald-300 tabular-nums">
                  {Math.round(avgConfidence * 100)}%
                </span>
              </div>
            </div>
            <ul className="space-y-1 text-[11px] text-zinc-400 min-w-0">
              <li className="flex items-center gap-1.5">
                <span className="w-1 h-1 rounded-full bg-emerald-400" aria-hidden="true" />
                Memoria de agentes: <span className="text-zinc-200 tabular-nums">{memoryCount}</span>
              </li>
              <li className="flex items-center gap-1.5">
                <span className="w-1 h-1 rounded-full bg-emerald-400" aria-hidden="true" />
                Tareas históricas: <span className="text-zinc-200 tabular-nums">{tasks.length}</span>
              </li>
              <li className="flex items-center gap-1.5">
                <span className="w-1 h-1 rounded-full bg-emerald-400" aria-hidden="true" />
                Reportes scouting: <span className="text-zinc-200 tabular-nums">{reportsCount}</span>
              </li>
              <li className="flex items-center gap-1.5">
                <span className="w-1 h-1 rounded-full bg-emerald-400" aria-hidden="true" />
                Eventos ingestados: <span className="text-zinc-200 tabular-nums">{eventsCount}</span>
              </li>
            </ul>
          </div>
        </div>

        {/* Seguridad y Salud */}
        <div className="vants-glass-panel rounded-xl border border-zinc-800/90 p-4">
          <div className="flex items-center justify-between gap-2 pb-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              <h3 className="text-sm font-bold text-zinc-50">Seguridad y Salud</h3>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[10px] font-mono font-semibold border ${
                allSecure
                  ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
                  : 'bg-amber-500/10 border-amber-500/40 text-amber-300'
              }`}
            >
              <ShieldCheck className="w-3 h-3" aria-hidden="true" />
              {allSecure ? 'Todo en orden' : 'Revisar'}
            </span>
          </div>
          <ul className="space-y-1.5">
            {securityChecks.map((check) => (
              <li key={check.label} className="flex items-center gap-2 text-[11px]">
                <span
                  className={`w-3.5 h-3.5 rounded-full grid place-items-center shrink-0 ${
                    check.ok ? 'bg-emerald-500/20' : 'bg-amber-500/20'
                  }`}
                  aria-hidden="true"
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${check.ok ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                </span>
                <span className={check.ok ? 'text-zinc-300' : 'text-amber-300'}>{check.label}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}

function matchesSearch(task: AiTaskRecord, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    task.prompt.toLowerCase().includes(q) ||
    task.targetAgent.toLowerCase().includes(q) ||
    task.toolName.toLowerCase().includes(q)
  );
}
