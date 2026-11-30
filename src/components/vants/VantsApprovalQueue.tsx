import { useState } from 'react';
import { CheckCircle2, Clock, Filter, Wrench, XCircle } from 'lucide-react';
import type { AgentDomain, AiTaskRecord, ApprovalStatus } from '../../types/vantsCore';

interface VantsApprovalQueueProps {
  tasks: AiTaskRecord[];
  onDecision: (taskId: string, decision: 'approved' | 'rejected') => Promise<void>;
}

type StatusFilter = 'all' | ApprovalStatus;
type DomainFilter = 'all' | AgentDomain;

function agentTitle(domain: AgentDomain): string {
  if (domain === 'scouting') return 'ScoutAgent';
  if (domain === 'sponsorship') return 'SponsorAgent';
  if (domain === 'tactics') return 'TacticsAgent';
  if (domain === 'platform_ops') return 'PlatformOpsAgent';
  if (domain === 'competitive_intel') return 'IntelAgent';
  return 'CommunityAgent';
}

export function VantsApprovalQueue({ tasks, onDecision }: VantsApprovalQueueProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [domainFilter, setDomainFilter] = useState<DomainFilter>('all');

  const filtered = tasks.filter((task) => {
    if (statusFilter !== 'all' && task.status !== statusFilter) return false;
    if (domainFilter !== 'all' && task.targetAgent !== domainFilter) return false;
    return true;
  });

  const pendingCount = tasks.filter((t) => t.status === 'pending_approval').length;

  return (
    <div className="space-y-5">
      <div className="rounded-lg border border-zinc-800 bg-[#111114] p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-zinc-100">
            Cola Human-in-the-Loop (ai_tasks)
          </h2>
          <p className="text-xs text-zinc-400 mt-0.5 tabular-nums">
            {pendingCount} pendiente{pendingCount === 1 ? '' : 's'} de revisión · {tasks.length}{' '}
            totales registradas
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-[#09090B] p-1">
            {(
              [
                ['all', 'Todas'],
                ['pending_approval', 'Pendientes'],
                ['approved', 'Aprobadas'],
                ['rejected', 'Rechazadas'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  statusFilter === key
                    ? 'bg-[#DC2626] text-white'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-[#09090B] px-2.5 py-1.5">
            <Filter className="w-3.5 h-3.5 text-zinc-500 shrink-0" aria-hidden="true" />
            <label htmlFor="queue-domain-filter" className="sr-only">
              Filtrar por agente
            </label>
            <select
              id="queue-domain-filter"
              value={domainFilter}
              onChange={(e) => setDomainFilter(e.target.value as DomainFilter)}
              className="bg-transparent text-xs text-zinc-200 focus:outline-none"
            >
              <option value="all" className="bg-zinc-900">
                Todos los agentes (6)
              </option>
              <option value="scouting" className="bg-zinc-900">
                ScoutAgent · Scouting
              </option>
              <option value="tactics" className="bg-zinc-900">
                TacticsAgent · Draft y Táctica
              </option>
              <option value="sponsorship" className="bg-zinc-900">
                SponsorAgent · EMV Comercial
              </option>
              <option value="community" className="bg-zinc-900">
                CommunityAgent · Comunidad
              </option>
              <option value="platform_ops" className="bg-zinc-900">
                PlatformOpsAgent · Web/Android/Desktop
              </option>
              <option value="competitive_intel" className="bg-zinc-900">
                IntelAgent · Competencia
              </option>
            </select>
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-lg border border-zinc-800 bg-[#111114] p-10 text-center text-sm text-zinc-400">
          No hay tareas que coincidan con el filtro seleccionado.
        </div>
      ) : (
        <div className="space-y-3.5">
          {filtered.map((task) => (
            <article
              key={task.id}
              className="rounded-lg border border-zinc-800 bg-[#111114] p-5 space-y-3.5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                    <span className="text-red-400 font-semibold uppercase">
                      {agentTitle(task.targetAgent)}
                    </span>
                    <span className="text-zinc-600">·</span>
                    <span className="text-zinc-300 tabular-nums">P{task.priority}/5</span>
                    <span className="text-zinc-600">·</span>
                    <span className="text-zinc-400">{task.userRole}</span>
                    <span className="text-zinc-600">·</span>
                    <span className="text-zinc-500">{task.createdAtLabel}</span>
                  </div>
                  <h3 className="text-sm font-medium text-zinc-100 leading-snug">{task.prompt}</h3>
                </div>

                <div className="shrink-0">
                  {task.status === 'pending_approval' && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold uppercase text-amber-400">
                      <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>PENDIENTE DE APROBACIÓN</span>
                    </span>
                  )}
                  {task.status === 'approved' && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold uppercase text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>APROBADA</span>
                    </span>
                  )}
                  {task.status === 'rejected' && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold uppercase text-red-400">
                      <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>RECHAZADA</span>
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
                <div className="rounded-md border border-zinc-800 bg-[#09090B] p-3">
                  <div className="font-mono uppercase text-zinc-500 mb-1">
                    Decisión del orquestador
                  </div>
                  <p className="text-zinc-300 leading-relaxed">{task.reasoning}</p>
                </div>
                <div className="rounded-md border border-zinc-800 bg-[#09090B] p-3">
                  <div className="font-mono uppercase text-zinc-500 mb-1 flex items-center gap-1.5">
                    <Wrench className="w-3 h-3" aria-hidden="true" />
                    <span>{task.toolName}</span>
                  </div>
                  <p className="font-mono text-zinc-300 break-words">{task.toolSummary}</p>
                </div>
              </div>

              <p className="text-sm text-zinc-300 leading-relaxed border-t border-zinc-800/80 pt-3">
                {task.responseText}
              </p>

              {task.status === 'pending_approval' && (
                <div className="pt-2 flex flex-wrap items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => void onDecision(task.id, 'rejected')}
                    aria-label={`Rechazar tarea ${task.id}`}
                    className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 hover:border-red-600 hover:text-red-300 px-3.5 py-2 text-xs font-semibold text-zinc-200 transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500"
                  >
                    <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Rechazar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDecision(task.id, 'approved')}
                    aria-label={`Aprobar tarea ${task.id}`}
                    className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Aprobar</span>
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
