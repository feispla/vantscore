import type { CSSProperties } from 'react';
import {
  Activity,
  ArrowRight,
  Bot,
  Layers,
  ListChecks,
  MessageSquare,
  MonitorSmartphone,
  Radio,
  ShieldCheck,
  Terminal,
  Waypoints,
  Zap,
} from 'lucide-react';
import type { AiTaskRecord, EngineMode, TaskRequest } from '../../types/vantsCore';
import { VANTS_AGENTS, getVantsAgentByDomain } from '../../data/vantsAgents';

interface AgentsHubViewProps {
  tasks: AiTaskRecord[];
  reportsCount: number;
  eventsCount: number;
  engineMode: EngineMode;
  isDispatching: boolean;
  onQuickDispatch: (request: TaskRequest) => void;
  onOpenChat: (agentId?: string) => void;
  onOpenTab: (tab: 'command' | 'approvals' | 'events' | 'architecture') => void;
}

const PIPELINE_STEPS = [
  {
    layer: 'Capa 1',
    title: 'Seguridad y acceso',
    icon: ShieldCheck,
    bullets: [
      'Inicio de sesión con Google (Firebase Auth)',
      'App Check con reCAPTCHA Enterprise',
      'Reglas Firestore por rol y organización',
    ],
  },
  {
    layer: 'Capa 2',
    title: 'VantsOrchestrator',
    icon: Waypoints,
    bullets: [
      'Clasificación JSON estricta de cada orden',
      'Enruta a 1 de 6 dominios con prioridad 1-5',
      'Cadena de respaldo multi-modelo',
    ],
  },
  {
    layer: 'Capa 3',
    title: 'Agentes + herramientas',
    icon: Bot,
    bullets: [
      '6 agentes especializados en formación',
      'Telemetría, ROI, Discord, tácticas, blueprints',
      'Cada ejecución deja traza de herramienta',
    ],
  },
  {
    layer: 'Capa 4',
    title: 'Revisión humana HITL',
    icon: ListChecks,
    bullets: [
      'Toda salida entra como pending_approval',
      'Aprobación o rechazo explícito en Firestore',
      'Nada se publica sin aprobación humana',
    ],
  },
] as const;

const CONNECTED_CHANNELS = [
  {
    id: 'guide',
    icon: MessageSquare,
    name: 'VANTS AI · Guía Web',
    description: 'Chat público de ayuda sobre vants.cc: cuentas, torneos, clips, planes y VANTS Cloud.',
    status: 'ONLINE',
    actionLabel: 'Abrir chat',
    action: 'chat' as const,
  },
  {
    id: 'discord',
    icon: Bot,
    name: 'vantsbot · Discord',
    description: 'Asistente y alertas operativas del servidor oficial de Discord de VANTS.',
    status: 'ONLINE',
    actionLabel: 'Anuncios ES/EN',
    action: 'community' as const,
  },
  {
    id: 'webhooks',
    icon: Radio,
    name: 'Webhooks FACEIT · Riot · Twitch',
    description: 'Ingesta de resultados oficiales y MVP de cada partida en tiempo real.',
    status: '4 PROVIDERS',
    actionLabel: 'Ver eventos',
    action: 'events' as const,
  },
  {
    id: 'desktop',
    icon: MonitorSmartphone,
    name: 'VANTS PC · Launcher',
    description: 'App de escritorio sincronizada con VANTS Cloud y el ecosistema multiplataforma.',
    status: 'SYNC',
    actionLabel: 'Blueprint',
    action: 'blueprint' as const,
  },
] as const;

function StatusBadge({ status }: { status: AiTaskRecord['status'] }) {
  if (status === 'pending_approval') {
    return (
      <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold bg-amber-500/15 border border-amber-500/40 text-amber-300">
        <Zap className="w-2.5 h-2.5" aria-hidden="true" /> HITL
      </span>
    );
  }
  if (status === 'approved') {
    return (
      <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold bg-emerald-500/15 border border-emerald-500/40 text-emerald-300">
        <ShieldCheck className="w-2.5 h-2.5" aria-hidden="true" /> Aprobada
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold bg-zinc-500/15 border border-zinc-500/40 text-zinc-300">
      Rechazada
    </span>
  );
}

export function AgentsHubView({
  tasks,
  reportsCount,
  eventsCount,
  engineMode,
  isDispatching,
  onQuickDispatch,
  onOpenChat,
  onOpenTab,
}: AgentsHubViewProps) {
  const pendingCount = tasks.filter((t) => t.status === 'pending_approval').length;
  const approvedCount = tasks.filter((t) => t.status === 'approved').length;
  const latestTasks = tasks.slice(0, 3);

  return (
    <div className="space-y-8">
      {/* ── Hero: Central de Agentes ─────────────────────────────── */}
      <section className="vants-glass-panel rounded-2xl border border-zinc-800/90 overflow-hidden">
        <div className="grid lg:grid-cols-[1.25fr_1fr] gap-6 p-6 sm:p-8">
          <div className="flex flex-col justify-center gap-5 min-w-0">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl bg-zinc-950 border border-red-500/50 p-2 shadow-lg shadow-red-950/50">
                <img src="/vants-logo.png" alt="VANTS AI" className="w-full h-full object-contain" />
              </div>
              <div className="min-w-0">
                <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-zinc-50 vants-hero-title">
                  VANTS <span className="text-red-500">AI</span>
                </h2>
                <p className="font-mono text-[11px] text-red-400/90 mt-0.5 tracking-wider uppercase">
                  Central de Agentes · ai.vants.cc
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
                  <img src="/vants-logo.png" alt="" className="w-full h-full object-contain" />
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

      {/* ── Matriz de los 6 agentes ──────────────────────────────── */}
      <section aria-labelledby="agents-heading" className="space-y-4">
        <div className="flex items-end justify-between gap-3 flex-wrap">
          <div>
            <h3 id="agents-heading" className="text-lg font-bold text-zinc-50">
              Los 6 agentes en formación
            </h3>
            <p className="text-xs text-zinc-500 mt-1">
              Cada agente tiene dominio propio, herramientas dedicadas y su cadena de modelos con respaldo.
            </p>
          </div>
          <span className="font-mono text-[11px] text-zinc-500">FLOTA SGT-01 → SGT-06</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {VANTS_AGENTS.map((agent) => {
            const agentTasks = tasks.filter((t) => t.targetAgent === agent.domain);
            const agentPending = agentTasks.filter((t) => t.status === 'pending_approval').length;
            const AgentIcon = agent.icon;
            return (
              <article
                key={agent.id}
                className="vants-agent-card rounded-xl border border-zinc-800/90 p-4 flex flex-col gap-3"
                style={{ '--va': agent.accentHex } as CSSProperties}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 ${agent.accentClasses}`}
                    >
                      <AgentIcon className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-zinc-100 truncate">{agent.name}</div>
                      <div className="font-mono text-[10px] text-zinc-500 tracking-wider truncate">
                        {agent.codename}
                      </div>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 shrink-0 text-[10px] font-mono text-emerald-400">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    ONLINE
                  </span>
                </div>

                <p className="text-xs text-zinc-400 leading-relaxed">{agent.mission}</p>

                <div className="flex flex-wrap gap-1.5">
                  {agent.capabilities.map((cap) => (
                    <span
                      key={cap}
                      className="rounded border border-zinc-800 bg-zinc-900/80 px-1.5 py-0.5 text-[10px] text-zinc-400"
                    >
                      {cap}
                    </span>
                  ))}
                </div>

                <div className="flex flex-wrap gap-1.5 pt-1 border-t border-zinc-800/70">
                  {agent.tools.map((tool) => (
                    <code
                      key={tool}
                      className="rounded bg-black/50 border border-zinc-800 px-1.5 py-0.5 text-[10px] font-mono text-zinc-400"
                    >
                      {tool}()
                    </code>
                  ))}
                </div>

                <div className="flex items-center justify-between gap-2 mt-auto pt-2">
                  <div className="font-mono text-[11px] text-zinc-500 tabular-nums">
                    {agentTasks.length} ops
                    {agentPending > 0 && (
                      <span className="text-amber-400"> · {agentPending} HITL</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenChat(agent.id)}
                      className="text-[11px] font-semibold px-2 py-1 rounded-md border border-zinc-700 bg-zinc-900 text-zinc-300 hover:text-white hover:border-zinc-500 transition-colors cursor-pointer"
                    >
                      Chat
                    </button>
                    <button
                      type="button"
                      disabled={isDispatching}
                      onClick={() =>
                        onQuickDispatch({
                          organizationId: 'vants_global_hq',
                          userRole: 'head_coach',
                          prompt: agent.quickPrompt,
                        })
                      }
                      className="text-[11px] font-semibold px-2.5 py-1 rounded-md bg-red-600/15 border border-red-500/40 text-red-300 hover:bg-red-600/30 hover:text-white disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      Despachar →
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* ── Flujo de orquestación en 4 capas ─────────────────────── */}
      <section aria-labelledby="pipeline-heading" className="space-y-4">
        <div>
          <h3 id="pipeline-heading" className="text-lg font-bold text-zinc-50">
            Flujo de orquestación · 4 capas
          </h3>
          <p className="text-xs text-zinc-500 mt-1">
            Del prompt a la acción aprobada: seguridad, enrutamiento, ejecución con herramientas y
            decisión humana.
          </p>
        </div>

        <div className="grid md:grid-cols-4 gap-3">
          {PIPELINE_STEPS.map((step, index) => {
            const StepIcon = step.icon;
            return (
              <div key={step.layer} className="relative">
                <div className="vants-glass-panel rounded-xl border border-zinc-800/90 p-4 h-full flex flex-col gap-2.5">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-lg bg-red-600/15 border border-red-500/40 flex items-center justify-center shrink-0">
                      <StepIcon className="w-4 h-4 text-red-400" aria-hidden="true" />
                    </div>
                    <div>
                      <div className="font-mono text-[10px] text-red-400/90 uppercase tracking-wider">
                        {step.layer}
                      </div>
                      <div className="text-sm font-bold text-zinc-100 leading-tight">{step.title}</div>
                    </div>
                  </div>
                  <ul className="space-y-1.5 mt-1">
                    {step.bullets.map((bullet) => (
                      <li key={bullet} className="flex items-start gap-1.5 text-[11px] text-zinc-400">
                        <span className="mt-1.5 w-1 h-1 rounded-full bg-red-500/70 shrink-0" aria-hidden="true" />
                        {bullet}
                      </li>
                    ))}
                  </ul>
                </div>
                {index < PIPELINE_STEPS.length - 1 && (
                  <ArrowRight
                    className="hidden md:block absolute top-1/2 -right-[11px] -translate-y-1/2 w-5 h-5 text-red-500/70 z-10"
                    aria-hidden="true"
                  />
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* ── Canales y asistentes conectados ──────────────────────── */}
      <section aria-labelledby="channels-heading" className="space-y-4">
        <div>
          <h3 id="channels-heading" className="text-lg font-bold text-zinc-50">
            Asistentes y canales conectados
          </h3>
          <p className="text-xs text-zinc-500 mt-1">
            Todos los puntos de contacto de IA del ecosistema VANTS, desde la guía pública hasta la
            ingesta de torneos.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {CONNECTED_CHANNELS.map((channel) => {
            const ChannelIcon = channel.icon;
            return (
              <div
                key={channel.id}
                className="vants-glass-panel rounded-xl border border-zinc-800/90 p-4 flex flex-col gap-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="w-9 h-9 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center">
                    <ChannelIcon className="w-4.5 h-4.5 text-zinc-300" aria-hidden="true" />
                  </div>
                  <span className="font-mono text-[10px] text-emerald-400/90">{channel.status}</span>
                </div>
                <div>
                  <div className="text-sm font-semibold text-zinc-100">{channel.name}</div>
                  <p className="text-[11px] text-zinc-500 mt-1 leading-relaxed">{channel.description}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (channel.action === 'chat') onOpenChat();
                    else if (channel.action === 'events') onOpenTab('events');
                    else if (channel.action === 'blueprint') onOpenTab('command');
                    else onQuickDispatch({
                      organizationId: 'vants_global_hq',
                      userRole: 'community_manager',
                      prompt:
                        'Redacta anuncio bilingüe ES/EN para Discord con el estado operativo de VANTS Core.',
                    });
                  }}
                  className="mt-auto inline-flex items-center justify-between rounded-md border border-zinc-800 bg-zinc-900/80 hover:border-red-500/50 px-3 py-1.5 text-[11px] font-medium text-zinc-300 hover:text-white transition-colors cursor-pointer"
                >
                  {channel.actionLabel}
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* ── Últimas operaciones ──────────────────────────────────── */}
      {latestTasks.length > 0 && (
        <section aria-labelledby="latest-heading" className="space-y-4">
          <div className="flex items-end justify-between gap-3 flex-wrap">
            <div>
              <h3 id="latest-heading" className="text-lg font-bold text-zinc-50">
                Últimas operaciones
              </h3>
              <p className="text-xs text-zinc-500 mt-1">
                Salidas recientes del orquestador; las pendientes esperan tu aprobación en la cola HITL.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenTab('approvals')}
              className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20 transition-colors cursor-pointer"
            >
              <ListChecks className="w-3.5 h-3.5" aria-hidden="true" />
              Ver cola HITL ({pendingCount})
            </button>
          </div>

          <div className="vants-glass-panel rounded-xl border border-zinc-800/90 divide-y divide-zinc-800/80">
            {latestTasks.map((task) => {
              const agent = getVantsAgentByDomain(task.targetAgent);
              return (
                <div key={task.id} className="px-4 py-3 flex items-center gap-3 flex-wrap">
                  <span
                    className={`font-mono text-[10px] px-2 py-0.5 rounded border shrink-0 ${
                      agent?.accentClasses ?? 'text-zinc-400 border-zinc-700 bg-zinc-900'
                    }`}
                  >
                    {agent?.name ?? task.targetAgent}
                  </span>
                  <span className="text-xs text-zinc-300 truncate flex-1 min-w-[200px]">
                    {task.prompt}
                  </span>
                  <span className="font-mono text-[10px] text-zinc-500 shrink-0">
                    {task.createdAtLabel}
                  </span>
                  <StatusBadge status={task.status} />
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
