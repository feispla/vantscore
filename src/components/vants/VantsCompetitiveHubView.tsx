import { useState } from 'react';
import { ArrowUpRight, Play, Trophy } from 'lucide-react';
import type { TaskRequest } from '../../types/vantsCore';
import {
  COMPETITOR_MATRIX_ROWS,
  INDUSTRY_PLAYBOOKS,
  type CompetitorMatrixRow,
  type IndustryPlaybook,
} from '../../utils/vantsOmniEngine';

interface VantsCompetitiveHubViewProps {
  isDispatching: boolean;
  onLaunchOrder: (request: TaskRequest) => void;
}

type CategoryFilter = 'all' | CompetitorMatrixRow['category'];

const CATEGORY_TABS: Array<{ id: CategoryFilter; label: string }> = [
  { id: 'all', label: 'Todas las áreas' },
  { id: 'ia', label: 'IA y Gobernanza' },
  { id: 'multiplataforma', label: 'Multiplataforma' },
  { id: 'esports', label: 'Esports' },
  { id: 'negocio', label: 'Negocio y EMV' },
];

export function VantsCompetitiveHubView({
  isDispatching,
  onLaunchOrder,
}: VantsCompetitiveHubViewProps) {
  const [category, setCategory] = useState<CategoryFilter>('all');

  const rows =
    category === 'all'
      ? COMPETITOR_MATRIX_ROWS
      : COMPETITOR_MATRIX_ROWS.filter((row) => row.category === category);

  function handleLaunchPlaybook(playbook: IndustryPlaybook) {
    onLaunchOrder({
      organizationId: 'vants_global_hq',
      userRole: playbook.role,
      targetPlatform: playbook.platform,
      prompt: playbook.prompt,
      contextData: {
        vertical: playbook.vertical,
        primaryCompetitor: playbook.primaryCompetitor,
        platform: playbook.platform,
      },
    });
  }

  return (
    <div className="space-y-6">
      {/* Header + Filter Controls */}
      <section className="rounded-lg border border-zinc-800 bg-[#111114] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <h2 className="text-base font-semibold text-zinc-100 flex items-center gap-2">
              <Trophy className="w-4 h-4 text-red-500 shrink-0" aria-hidden="true" />
              <span>Matriz Competitiva de la Industria Gaming y Esports</span>
            </h2>
            <p className="mt-1 text-xs text-zinc-400 leading-relaxed">
              Comparativa operativa directa entre el núcleo unificado de VANTS Core y las
              categorías dominantes del mercado actual.
            </p>
          </div>

          <div
            role="group"
            aria-label="Filtrar dimensiones competitivas"
            className="flex flex-wrap items-center gap-1 rounded-md border border-zinc-800 bg-[#09090B] p-1"
          >
            {CATEGORY_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategory(tab.id)}
                className={`px-2.5 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  category === tab.id
                    ? 'bg-[#DC2626] text-white'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* High-Density Comparison Table */}
        <div className="overflow-x-auto border border-zinc-800 rounded-md">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-zinc-800 bg-[#09090B] text-zinc-400 font-mono">
                <th className="py-3 px-4 font-medium">Capacidad clave</th>
                <th className="py-3 px-4 font-semibold text-red-400">VANTS Core (6 Agentes)</th>
                <th className="py-3 px-4 font-medium">Overlays PC (Blitz / Mobalytics)</th>
                <th className="py-3 px-4 font-medium">Torneos (Faceit / Challengermode)</th>
                <th className="py-3 px-4 font-medium">Bots genéricos Discord</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/80">
              {rows.map((row) => (
                <tr key={row.dimension} className="hover:bg-zinc-900/50 transition-colors">
                  <td className="py-3 px-4 font-medium text-zinc-100">{row.dimension}</td>
                  <td className="py-3 px-4 text-emerald-300 font-medium bg-emerald-950/15">
                    {row.vantsCore}
                  </td>
                  <td className="py-3 px-4 text-zinc-400">{row.overlays}</td>
                  <td className="py-3 px-4 text-zinc-400">{row.tournaments}</td>
                  <td className="py-3 px-4 text-zinc-400">{row.genericBots}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Industry Vertical Playbooks */}
      <section aria-labelledby="playbooks-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 id="playbooks-heading" className="text-sm font-semibold text-zinc-100">
              Playbooks para dominar cada vertical del ecosistema
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Ejecuta un análisis en vivo con IntelAgent o PlatformOpsAgent para trazar la hoja de
              ruta por segmento.
            </p>
          </div>
          <span className="text-xs font-mono text-zinc-500 tabular-nums">
            {INDUSTRY_PLAYBOOKS.length} verticales activas
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {INDUSTRY_PLAYBOOKS.map((playbook) => (
            <article
              key={playbook.id}
              className="rounded-lg border border-zinc-800 bg-[#111114] p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
                  <span className="font-mono text-red-400">{playbook.audience}</span>
                  <span className="font-mono text-zinc-500">
                    vs {playbook.primaryCompetitor}
                  </span>
                </div>

                <h4 className="text-base font-semibold text-zinc-100">{playbook.vertical}</h4>

                <dl className="space-y-2 text-xs">
                  <div>
                    <dt className="font-mono text-zinc-500">Objetivo</dt>
                    <dd className="text-zinc-300 mt-0.5 leading-relaxed">{playbook.objective}</dd>
                  </div>
                  <div>
                    <dt className="font-mono text-zinc-500">Mecanismo VANTS Core</dt>
                    <dd className="text-zinc-200 mt-0.5 leading-relaxed">
                      {playbook.vantsMechanism}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-mono text-zinc-500">Ventaja medible</dt>
                    <dd className="text-emerald-300 mt-0.5 leading-relaxed">
                      {playbook.measurableEdge}
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="pt-3 border-t border-zinc-800 flex items-center justify-between gap-3">
                <span className="text-xs font-mono text-zinc-500">
                  Plataforma: {playbook.platform.toUpperCase()} · Rol: {playbook.role}
                </span>
                <button
                  type="button"
                  disabled={isDispatching}
                  onClick={() => handleLaunchPlaybook(playbook)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 hover:border-red-600 hover:text-white disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-zinc-200 transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500"
                >
                  <Play className="w-3 h-3 text-red-400 shrink-0" aria-hidden="true" />
                  <span>Ejecutar análisis</span>
                  <ArrowUpRight className="w-3 h-3 shrink-0" aria-hidden="true" />
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
