import { CheckCircle2, Clock, Crosshair, XCircle } from 'lucide-react';
import type { ScoutingReportRecord } from '../../types/vantsCore';

interface VantsScoutingReportsViewProps {
  reports: ScoutingReportRecord[];
  onDecision: (reportId: string, taskId: string, decision: 'approved' | 'rejected') => Promise<void>;
}

export function VantsScoutingReportsView({
  reports,
  onDecision,
}: VantsScoutingReportsViewProps) {
  return (
    <div className="space-y-5">
      <div className="rounded-lg border border-zinc-800 bg-[#111114] p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-zinc-100">
            Scouting Reports estructurados (scouting_reports)
          </h2>
          <p className="text-xs text-zinc-400 mt-0.5 tabular-nums">
            {reports.length} reporte{reports.length === 1 ? '' : 's'} generado
            {reports.length === 1 ? '' : 's'} por ScoutAgent con contrato ScoutingReport
          </p>
        </div>
      </div>

      {reports.length === 0 ? (
        <div className="rounded-lg border border-zinc-800 bg-[#111114] p-10 text-center text-sm text-zinc-400">
          Todavía no hay reportes de scouting registrados. Ejecuta &ldquo;Analizar
          ViperX#LATAM&rdquo; desde el Centro de mando.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {reports.map((report) => (
            <article
              key={report.id}
              className="rounded-lg border border-zinc-800 bg-[#111114] p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Crosshair className="w-4 h-4 text-red-500 shrink-0" aria-hidden="true" />
                      <h3 className="text-base font-semibold text-zinc-50">{report.playerTag}</h3>
                    </div>
                    <p className="mt-1 text-xs font-mono text-zinc-400">
                      {report.gameTitle} · {report.region} · {report.createdAtLabel}
                    </p>
                  </div>

                  <div className="text-right">
                    <div className="text-xl font-mono font-semibold text-zinc-50 tabular-nums">
                      {report.performanceScore}
                      <span className="text-xs text-zinc-500 font-normal">/100</span>
                    </div>
                    {report.status === 'pending_approval' && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold uppercase text-amber-400">
                        <Clock className="w-3 h-3" aria-hidden="true" />
                        <span>PENDIENTE</span>
                      </span>
                    )}
                    {report.status === 'approved' && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold uppercase text-emerald-400">
                        <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                        <span>APROBADO</span>
                      </span>
                    )}
                    {report.status === 'rejected' && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold uppercase text-red-400">
                        <XCircle className="w-3 h-3" aria-hidden="true" />
                        <span>RECHAZADO</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Performance Bar */}
                <div className="h-2 w-full rounded bg-zinc-800 overflow-hidden">
                  <div
                    className="h-full bg-[#DC2626]"
                    style={{ width: `${Math.max(0, Math.min(100, report.performanceScore))}%` }}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                  <div className="rounded-md border border-zinc-800 bg-[#09090B] p-3">
                    <h4 className="font-mono uppercase text-emerald-400 mb-1.5">Fortalezas</h4>
                    <ul className="space-y-1.5 text-zinc-300 list-disc pl-4">
                      {report.strengths.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-md border border-zinc-800 bg-[#09090B] p-3">
                    <h4 className="font-mono uppercase text-amber-400 mb-1.5">
                      Factores de riesgo
                    </h4>
                    <ul className="space-y-1.5 text-zinc-300 list-disc pl-4">
                      {report.riskFactors.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="rounded-md border border-zinc-800 bg-[#09090B] p-3 text-xs text-zinc-200">
                  <span className="font-mono uppercase text-zinc-500 block mb-1">
                    Recomendación de fichaje
                  </span>
                  <p className="font-medium leading-relaxed">{report.recommendation}</p>
                </div>
              </div>

              {report.status === 'pending_approval' && (
                <div className="pt-3 border-t border-zinc-800 flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => void onDecision(report.id, report.taskId, 'rejected')}
                    aria-label={`Rechazar reporte ${report.playerTag}`}
                    className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 hover:border-red-600 hover:text-red-300 px-3.5 py-2 text-xs font-semibold text-zinc-200 transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500"
                  >
                    <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Rechazar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDecision(report.id, report.taskId, 'approved')}
                    aria-label={`Aprobar reporte ${report.playerTag}`}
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
