import React from 'react';
import {
  Activity,
  Bot,
  Crosshair,
  DollarSign,
  Globe,
  MessageSquare,
  Radar,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import type { AiTaskRecord } from '../../types/vants';

interface SixAgentMatrixHudProps {
  tasks: AiTaskRecord[];
  reportsCount: number;
  eventsCount: number;
  engineMode: string;
  isDispatching: boolean;
  onQuickDispatch: (prompt: string) => void;
  onOpenApprovals: () => void;
}

interface AgentSpec {
  id: string;
  name: string;
  domain: string;
  role: string;
  accent: string;
  quickPrompt: string;
  icon: React.ReactNode;
}

const SIX_AGENTS: AgentSpec[] = [
  {
    id: 'scouting',
    name: 'ScoutAgent',
    domain: 'scouting',
    role: 'Telemetría, KDA, ACS y detección de talento',
    accent: 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10',
    quickPrompt: 'Evalúa telemetría de scouting para el roster principal de VALORANT y propón 2 fichajes con bajo riesgo.',
    icon: <Radar className="w-4 h-4" />,
  },
  {
    id: 'tactics',
    name: 'TacticsAgent',
    domain: 'tactics',
    role: 'Draft, vetos de mapas y counter-strats',
    accent: 'text-red-400 border-red-500/30 bg-red-500/10',
    quickPrompt: 'Diseña plan de veto de mapas y counter-strat anti-operador para el próximo BO3 competitivo.',
    icon: <Crosshair className="w-4 h-4" />,
  },
  {
    id: 'sponsor',
    name: 'SponsorAgent',
    domain: 'sponsor',
    role: 'Valoración EMV USD y activaciones comerciales',
    accent: 'text-amber-400 border-amber-500/30 bg-amber-500/10',
    quickPrompt: 'Calcula proyección de EMV USD para el torneo mensual VANTS y propone paquete de activación para sponsors.',
    icon: <DollarSign className="w-4 h-4" />,
  },
  {
    id: 'community',
    name: 'CommunityAgent',
    domain: 'community',
    role: 'Anuncios Discord ES/EN, clips y engagement',
    accent: 'text-indigo-400 border-indigo-500/30 bg-indigo-500/10',
    quickPrompt: 'Redacta anuncio bilingüe ES/EN para Discord anunciando apertura de inscripciones del circuito VANTS.',
    icon: <MessageSquare className="w-4 h-4" />,
  },
  {
    id: 'platform',
    name: 'PlatformOpsAgent',
    domain: 'platform',
    role: 'Sincronización Web · Android · Desktop Launcher',
    accent: 'text-sky-400 border-sky-500/30 bg-sky-500/10',
    quickPrompt: 'Audita estado de sincronización entre vants.cc, VANTS Launcher PC y App Android con alertas HITL.',
    icon: <Globe className="w-4 h-4" />,
  },
  {
    id: 'intel',
    name: 'IntelAgent',
    domain: 'intel',
    role: 'Ventaja competitiva, meta y rivales del circuito',
    accent: 'text-fuchsia-400 border-fuchsia-500/30 bg-fuchsia-500/10',
    quickPrompt: 'Genera informe de inteligencia competitiva sobre tendencias del meta actual y ventaja táctica VANTS.',
    icon: <Sparkles className="w-4 h-4" />,
  },
];

export const SixAgentMatrixHud: React.FC<SixAgentMatrixHudProps> = ({
  tasks,
  reportsCount,
  eventsCount,
  engineMode,
  isDispatching,
  onQuickDispatch,
  onOpenApprovals,
}) => {
  const pendingCount = tasks.filter((t) => t.status === 'pending_approval').length;
  const approvedCount = tasks.filter((t) => t.status === 'approved').length;

  return (
    <section className="mb-6 space-y-4">
      {/* Barra superior de telemetría del motor */}
      <div className="vants-glass-panel rounded-xl border border-zinc-800/90 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 shadow-lg shadow-black/40">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-red-600/15 border border-red-500/40 flex items-center justify-center">
            <Bot className="w-5 h-5 text-red-400" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold tracking-tight text-zinc-50">
                Matriz Neuronal · 6 Agentes Especializados
              </h2>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-mono font-semibold text-emerald-300">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                6/6 ONLINE
              </span>
            </div>
            <p className="text-xs text-zinc-400 mt-0.5">
              Orquestación HITL obligatoria · Motor activo:{' '}
              <span className="font-mono text-zinc-200">{engineMode}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
          <span className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900/90 border border-zinc-800 px-2.5 py-1 text-zinc-300">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            reCAPTCHA Enterprise
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900/90 border border-zinc-800 px-2.5 py-1 text-zinc-300 tabular-nums">
            <Activity className="w-3.5 h-3.5 text-sky-400" />
            {eventsCount} eventos · {reportsCount} reportes
          </span>
          <button
            type="button"
            onClick={onOpenApprovals}
            className="inline-flex items-center gap-1.5 rounded-md bg-amber-500/15 border border-amber-500/40 px-2.5 py-1 text-amber-300 hover:bg-amber-500/25 transition-colors cursor-pointer tabular-nums"
          >
            <Zap className="w-3.5 h-3.5" />
            {pendingCount} HITL pendientes · {approvedCount} aprobadas
          </button>
        </div>
      </div>

      {/* Grid táctico de los 6 agentes */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
        {SIX_AGENTS.map((agent) => {
          const agentTasks = tasks.filter(
            (t) =>
              String(t.domain || '').toLowerCase() === agent.domain ||
              String(t.assignedAgent || '').toLowerCase().includes(agent.name.toLowerCase()),
          );
          const agentPending = agentTasks.filter((t) => t.status === 'pending_approval').length;

          return (
            <div
              key={agent.id}
              className="vants-agent-card rounded-xl border border-zinc-800/90 p-3.5 flex flex-col justify-between gap-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${agent.accent}`}>
                    {agent.icon}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-zinc-100 truncate">{agent.name}</div>
                    <div className="text-[11px] text-zinc-400 line-clamp-1">{agent.role}</div>
                  </div>
                </div>
                <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-400 tabular-nums shrink-0">
                  {agentTasks.length} ops
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-800/70">
                <span className="text-[11px] font-mono text-zinc-500">
                  {agentPending > 0 ? (
                    <span className="text-amber-400">{agentPending} en espera HITL</span>
                  ) : (
                    <span className="text-emerald-400/90">Listo para orden</span>
                  )}
                </span>
                <button
                  type="button"
                  disabled={isDispatching}
                  onClick={() => onQuickDispatch(agent.quickPrompt)}
                  className="text-[11px] font-semibold px-2.5 py-1 rounded-md bg-red-600/15 border border-red-500/40 text-red-300 hover:bg-red-600/30 hover:text-white disabled:opacity-50 transition-colors cursor-pointer"
                >
                  Despachar →
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
