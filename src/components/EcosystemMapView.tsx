import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import {
  FIREBASE_ECOSYSTEM_MODULES,
  ROADMAP_STAGES,
  type EcosystemCategory,
  type SdkPattern,
} from '../data/presets';
import { CodeBlock } from './CodeBlock';

interface EcosystemMapViewProps {
  onGoToQuickStart: () => void;
  onGoToPlayground: () => void;
  onOpenGeneratorPattern: (pattern: SdkPattern) => void;
}

const CATEGORY_FILTERS: Array<{ id: 'all' | EcosystemCategory; label: string }> = [
  { id: 'all', label: 'Todo Firebase' },
  { id: 'ai', label: 'IA Generativa' },
  { id: 'data-auth', label: 'Datos y Seguridad' },
  { id: 'scale-ops', label: 'Operación y Escala' },
];

export function EcosystemMapView({
  onGoToQuickStart,
  onGoToPlayground,
  onOpenGeneratorPattern,
}: EcosystemMapViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<'all' | EcosystemCategory>('all');
  const [selectedId, setSelectedId] = useState<string>('ai-logic');

  const visibleModules = FIREBASE_ECOSYSTEM_MODULES.filter((mod) =>
    categoryFilter === 'all' ? true : mod.category === categoryFilter
  );

  const selectedModule =
    visibleModules.find((m) => m.id === selectedId) ?? visibleModules[0] ?? FIREBASE_ECOSYSTEM_MODULES[0];

  return (
    <div className="space-y-8">
      {/* Header & Primary Entry Into Firebase AI Logic */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
              <span>Plataforma Firebase</span>
              <span aria-hidden="true">·</span>
              <span>Arquitectura completa</span>
              <span aria-hidden="true">·</span>
              <span>Punto de entrada: Firebase AI Logic</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Mapa de Firebase y ruta hacia Firebase AI Logic
            </h1>
            <p className="text-[15px] text-slate-600 leading-relaxed">
              Explora cómo encajan todos los servicios de Firebase alrededor de{' '}
              <strong className="font-semibold text-slate-900">Firebase AI Logic</strong> para pasar
              de un primer prompt en el navegador a una aplicación web completa con usuarios,
              persistencia, archivos multimedia y protección de cuotas.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onGoToQuickStart}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#C2410C] hover:bg-[#9A3412] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600"
            >
              <span>Empezar con AI Logic (#add-sdk)</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onGoToPlayground}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Probar en laboratorio</span>
            </button>
          </div>
        </div>

        {/* 3-Stage Architecture Roadmap */}
        <div className="pt-5 border-t border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-6">
          {ROADMAP_STAGES.map((stage) => (
            <div key={stage.step} className="space-y-1.5">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span className="font-mono font-semibold text-[#C2410C] tabular-nums">
                  Fase {stage.step}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-slate-700">{stage.stack}</span>
              </div>
              <h2 className="text-base font-semibold text-slate-900">{stage.title}</h2>
              <p className="text-sm text-slate-600 leading-relaxed">{stage.description}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Interactive Firebase Services Explorer */}
      <section className="space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Servicios del ecosistema Firebase
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Selecciona cualquier módulo para ver su función, cómo se conecta con Firebase AI Logic y su código de integración.
            </p>
          </div>

          <div
            role="group"
            aria-label="Filtrar servicios de Firebase por categoría"
            className="inline-flex flex-wrap sm:flex-nowrap items-center gap-1 p-1 bg-slate-100 rounded-lg self-start shrink-0"
          >
            {CATEGORY_FILTERS.map((filter) => (
              <button
                key={filter.id}
                type="button"
                onClick={() => {
                  setCategoryFilter(filter.id);
                  const firstMatch = FIREBASE_ECOSYSTEM_MODULES.find((m) =>
                    filter.id === 'all' ? true : m.category === filter.id
                  );
                  if (firstMatch) setSelectedId(firstMatch.id);
                }}
                aria-pressed={categoryFilter === filter.id}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  categoryFilter === filter.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {filter.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Module Selector List */}
          <div
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden"
            role="listbox"
            aria-label="Módulos de Firebase"
          >
            {visibleModules.map((mod) => {
              const isSelected = selectedModule.id === mod.id;
              return (
                <button
                  key={mod.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => setSelectedId(mod.id)}
                  className={`w-full text-left px-5 py-4 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-orange-600 ${
                    isSelected ? 'bg-orange-50/70' : 'bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-sm font-semibold ${
                        isSelected ? 'text-[#C2410C]' : 'text-slate-900'
                      }`}
                    >
                      {mod.name}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500 shrink-0">
                      {mod.sdkModule}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">{mod.whenToAdopt}</p>
                </button>
              );
            })}
          </div>

          {/* Right: Deep-Dive Module Detail */}
          <article
            className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
            data-testid="ecosystem-detail-panel"
          >
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                  <span>{selectedModule.categoryLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-slate-700">{selectedModule.sdkModule}</span>
                </div>
                <h3 className="text-xl font-bold text-slate-900">{selectedModule.name}</h3>
              </div>

              {selectedModule.relatedPattern && (
                <button
                  type="button"
                  onClick={() => onOpenGeneratorPattern(selectedModule.relatedPattern!)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#C2410C] bg-orange-50 hover:bg-orange-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Abrir en generador SDK</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="space-y-3 text-sm text-slate-700 leading-relaxed">
              <div>
                <h4 className="text-xs font-semibold text-slate-500 mb-1">Qué resuelve</h4>
                <p>{selectedModule.role}</p>
              </div>
              <div>
                <h4 className="text-xs font-semibold text-slate-500 mb-1">
                  Cómo se integra con Firebase AI Logic
                </h4>
                <p>{selectedModule.howItConnectsToAi}</p>
              </div>
            </div>

            <CodeBlock
              code={selectedModule.codeSnippet}
              filename={selectedModule.codeFilename}
              language={selectedModule.codeFilename === 'terminal' ? 'bash' : 'ts'}
              showLineNumbers={selectedModule.codeFilename !== 'terminal'}
            />
          </article>
        </div>
      </section>
    </div>
  );
}
