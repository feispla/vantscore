import { useState } from 'react';
import { Search } from 'lucide-react';
import {
  BACKEND_COMPARISON_ROWS,
  DIAGNOSTIC_ERRORS,
  type BackendProvider,
  type TargetModelId,
} from '../data/presets';
import { generateFirebaseAiCode } from '../utils/sdkGenerator';
import { CodeBlock } from './CodeBlock';

interface ProductionViewProps {
  backend: BackendProvider;
  model: TargetModelId;
  projectId: string;
}

export function ProductionView({ backend, model, projectId }: ProductionViewProps) {
  const [query, setQuery] = useState('');

  const filteredErrors = DIAGNOSTIC_ERRORS.filter((item) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      item.code.toLowerCase().includes(q) ||
      item.cause.toLowerCase().includes(q) ||
      item.solution.toLowerCase().includes(q)
    );
  });

  const appCheckCode = generateFirebaseAiCode({
    backend,
    model,
    pattern: 'appcheck',
    language: 'ts',
    projectId,
  });

  return (
    <div className="space-y-8">
      <section className="space-y-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
          <span>Arquitectura y seguridad</span>
          <span aria-hidden="true">·</span>
          <span>Lista de verificación para producción</span>
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Producción, App Check y comparación de proveedores
        </h1>
        <p className="text-sm text-slate-600 max-w-3xl leading-relaxed">
          Evalúa cuándo permanecer en <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">GoogleAIBackend</code>{' '}
          (Gemini Developer API) o migrar a <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">VertexAIBackend</code>,
          y asegura tus llamadas web con Firebase App Check.
        </p>
      </section>

      {/* Comparison Matrix */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">
            Comparativa técnica: GoogleAIBackend vs. VertexAIBackend
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Ambos proveedores comparten la misma interfaz de getGenerativeModel(), startChat() y Schema.
          </p>
        </div>

        {/* Mobile Stacked View */}
        <div className="md:hidden divide-y divide-slate-200">
          {BACKEND_COMPARISON_ROWS.map((row) => (
            <div key={row.criterion} className="p-4 space-y-2.5 text-sm">
              <p className="font-semibold text-slate-900">{row.criterion}</p>
              <div className="space-y-2">
                <div>
                  <span className="block text-[11px] font-medium text-slate-500">
                    GoogleAIBackend (api=dev)
                  </span>
                  <p className="text-slate-700 leading-snug">{row.googleAi}</p>
                </div>
                <div>
                  <span className="block text-[11px] font-medium text-slate-500">
                    VertexAIBackend
                  </span>
                  <p className="text-slate-700 leading-snug">{row.vertexAi}</p>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Table View */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <th className="py-3 px-6">Criterio</th>
                <th className="py-3 px-6">GoogleAIBackend (api=dev)</th>
                <th className="py-3 px-6">VertexAIBackend</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {BACKEND_COMPARISON_ROWS.map((row) => (
                <tr key={row.criterion} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-3.5 px-6 font-medium text-slate-900 whitespace-nowrap">
                    {row.criterion}
                  </td>
                  <td className="py-3.5 px-6 text-slate-700">{row.googleAi}</td>
                  <td className="py-3.5 px-6 text-slate-700">{row.vertexAi}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* App Check Configuration */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-slate-900">
            Integración de Firebase App Check en Web
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Como las aplicaciones web se ejecutan en el navegador del cliente, App Check valida que cada
            solicitud a Firebase AI Logic provenga exclusivamente de tu sitio verificado con reCAPTCHA Enterprise.
          </p>
        </div>
        <CodeBlock code={appCheckCode} filename="src/firebase/app-check.ts" language="ts" />
      </section>

      {/* Searchable Diagnostics */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Diagnóstico de errores frecuentes
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Filtra por código de error o síntoma para localizar la causa y la solución recomendada.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <label htmlFor="error-search" className="sr-only">
              Buscar código de error
            </label>
            <input
              id="error-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar error (ej. 403, quota)..."
              className="w-full h-9 pl-9 pr-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-orange-600 focus:ring-2 focus:ring-orange-600/15"
            />
          </div>
        </div>

        {filteredErrors.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No hay errores que coincidan con “{query}”.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <th className="py-3 px-6">Código</th>
                  <th className="py-3 px-6">Causa probable</th>
                  <th className="py-3 px-6">Acción recomendada</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredErrors.map((err) => (
                  <tr key={err.code} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3.5 px-6 font-mono text-xs font-medium text-red-700 whitespace-nowrap">
                      {err.code}
                    </td>
                    <td className="py-3.5 px-6 text-slate-700">{err.cause}</td>
                    <td className="py-3.5 px-6 text-slate-700">{err.solution}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
