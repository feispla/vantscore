import { useState } from 'react';
import {
  Check,
  Download,
  Globe,
  Layers,
  Monitor,
  Play,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import type { TargetPlatform, TaskRequest } from '../../types/vantsCore';
import { OMNI_PLATFORM_SPECS, type OmniPlatformSpec } from '../../utils/vantsOmniEngine';
import { CodeBlock } from '../CodeBlock';

interface VantsOmniPlatformViewProps {
  projectId: string;
  isDispatching: boolean;
  onLaunchOrder: (request: TaskRequest) => void;
}

function renderPlatformIcon(id: OmniPlatformSpec['id']) {
  if (id === 'web') return <Globe className="w-4 h-4 shrink-0" aria-hidden="true" />;
  if (id === 'android') return <Smartphone className="w-4 h-4 shrink-0" aria-hidden="true" />;
  return <Monitor className="w-4 h-4 shrink-0" aria-hidden="true" />;
}

export function VantsOmniPlatformView({
  projectId,
  isDispatching,
  onLaunchOrder,
}: VantsOmniPlatformViewProps) {
  const [selectedId, setSelectedId] = useState<OmniPlatformSpec['id']>('web');
  const activeSpec =
    OMNI_PLATFORM_SPECS.find((item) => item.id === selectedId) ?? OMNI_PLATFORM_SPECS[0];

  function handleAuditPlatform(spec: OmniPlatformSpec) {
    onLaunchOrder({
      organizationId: 'vants_global_hq',
      userRole: 'platform_architect',
      targetPlatform: spec.id as TargetPlatform,
      prompt: spec.auditPrompt,
      contextData: {
        platform: spec.id,
        focusArea: spec.tagline,
        projectId,
      },
    });
  }

  return (
    <div className="space-y-6">
      {/* Header Strip with Unified SDK Download */}
      <section className="rounded-lg border border-zinc-800 bg-[#111114] p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-2xl">
          <h2 className="text-base font-semibold text-zinc-100">
            Núcleo Multiplataforma VANTS Core
          </h2>
          <p className="mt-1 text-xs text-zinc-400 leading-relaxed">
            Una sola IA orquestada con paridad 1:1 entre Web, App Android nativa y App de
            Escritorio. Todas las superficies comparten contratos de los 6 agentes, seguridad App
            Check y estado en tiempo real sobre{' '}
            <span className="font-mono text-zinc-200">{projectId}</span>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <a
            href="/api/kits/vants-core-full-repo.zip"
            download="vants-core-full-repo.zip"
            className="inline-flex items-center gap-2 rounded-md bg-[#DC2626] hover:bg-[#B91C1C] px-4 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400"
          >
            <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Descargar Proyecto Completo (.zip)</span>
          </a>

          <a
            href="/api/kits/vants-omni-sdk.zip"
            download="vants-core-omni-sdk-web-android-desktop.zip"
            className="inline-flex items-center gap-2 rounded-md border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 px-3.5 py-2 text-xs font-medium text-zinc-200 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400"
          >
            <Download className="w-3.5 h-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
            <span>Kit SDK (6 archivos)</span>
          </a>
        </div>
      </section>

      {/* Surface Selector Tabs */}
      <div
        role="tablist"
        aria-label="Seleccionar superficie de VANTS Core"
        className="grid grid-cols-1 md:grid-cols-3 gap-3"
      >
        {OMNI_PLATFORM_SPECS.map((spec) => {
          const isSelected = spec.id === activeSpec.id;
          return (
            <button
              key={spec.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setSelectedId(spec.id)}
              className={`text-left rounded-lg border p-4 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500 ${
                isSelected
                  ? 'border-red-600 bg-red-950/20 text-zinc-50'
                  : 'border-zinc-800 bg-[#111114] text-zinc-300 hover:border-zinc-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-sm font-semibold">
                  <span className={isSelected ? 'text-red-500' : 'text-zinc-400'}>
                    {renderPlatformIcon(spec.id)}
                  </span>
                  <span>{spec.name}</span>
                </span>
                <span className="text-xs font-mono text-zinc-400 tabular-nums whitespace-nowrap">
                  ≤ {spec.targetLatencyMs} ms
                </span>
              </div>
              <p className="mt-2 text-xs text-zinc-400 leading-relaxed">{spec.tagline}</p>
            </button>
          );
        })}
      </div>

      {/* Selected Platform Blueprint + Production Integration Code */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-5 min-w-0 rounded-lg border border-zinc-800 bg-[#111114] p-5 space-y-4">
          <div className="pb-3.5 border-b border-zinc-800 flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">{activeSpec.name}</h3>
              <p className="mt-1 text-xs font-mono text-zinc-400">{activeSpec.runtime}</p>
            </div>
            <span className="text-xs font-mono text-emerald-400 tabular-nums whitespace-nowrap">
              {activeSpec.targetLatencyMs} ms objetivo
            </span>
          </div>

          <dl className="space-y-3 text-xs">
            <div className="border-b border-zinc-800/70 pb-3">
              <dt className="font-mono text-zinc-500 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                <span>Capa de integridad y seguridad</span>
              </dt>
              <dd className="mt-1 text-zinc-200 leading-relaxed">{activeSpec.securityLayer}</dd>
            </div>

            <div className="border-b border-zinc-800/70 pb-3">
              <dt className="font-mono text-zinc-500 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-red-400 shrink-0" aria-hidden="true" />
                <span>Sincronización con VANTS Core</span>
              </dt>
              <dd className="mt-1 text-zinc-200 leading-relaxed">{activeSpec.syncStrategy}</dd>
            </div>

            <div className="border-b border-zinc-800/70 pb-3">
              <dt className="font-mono text-zinc-500">Resiliencia sin conexión</dt>
              <dd className="mt-1 text-zinc-300 leading-relaxed">{activeSpec.offlineCapability}</dd>
            </div>
          </dl>

          <div>
            <h4 className="text-xs font-mono text-zinc-400 mb-2">
              Capacidades habilitadas en esta plataforma
            </h4>
            <ul className="space-y-2 text-xs text-zinc-300">
              {activeSpec.capabilities.map((cap) => (
                <li key={cap} className="flex items-start gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <span className="leading-relaxed">{cap}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="pt-2 border-t border-zinc-800">
            <button
              type="button"
              disabled={isDispatching}
              onClick={() => handleAuditPlatform(activeSpec)}
              className="w-full inline-flex items-center justify-center gap-2 rounded-md border border-red-600/70 bg-red-950/30 hover:bg-red-950/55 disabled:opacity-50 px-4 py-2.5 text-xs font-semibold text-zinc-100 transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500"
            >
              <Play className="w-3.5 h-3.5 text-red-400 shrink-0" aria-hidden="true" />
              <span>Generar plan técnico con PlatformOpsAgent</span>
            </button>
          </div>
        </section>

        <section className="xl:col-span-7 min-w-0 space-y-4">
          <CodeBlock
            filename={activeSpec.filename}
            language={activeSpec.language}
            code={activeSpec.codeSnippet}
          />

          <div className="rounded-lg border border-zinc-800 bg-[#111114] p-4 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <div className="font-mono text-zinc-500">Paso 1 · Captura</div>
              <p className="mt-1 text-zinc-300 leading-relaxed">
                Un evento en Escritorio o una orden desde Android entra por el mismo Gateway Seguro
                o Firebase AI Logic.
              </p>
            </div>
            <div>
              <div className="font-mono text-zinc-500">Paso 2 · Orquestación</div>
              <p className="mt-1 text-zinc-300 leading-relaxed">
                VantsOrchestrator elige el agente exacto entre 6 dominios y ejecuta su herramienta
                aislada.
              </p>
            </div>
            <div>
              <div className="font-mono text-zinc-500">Paso 3 · Aprobación HITL</div>
              <p className="mt-1 text-zinc-300 leading-relaxed">
                El resultado llega a Firestore en estado pending_approval para ser aprobado desde
                Web o Android.
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
