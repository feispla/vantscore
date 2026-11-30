import { useState } from 'react';
import {
  TARGET_MODELS,
  type BackendProvider,
  type SdkPattern,
  type TargetModelId,
  type TargetPlatform,
} from '../data/presets';
import {
  generateFirebaseAiCode,
  getSuggestedFilename,
} from '../utils/sdkGenerator';
import {
  generateAndroidAiCode,
  generateIosAiCode,
  getMobileSuggestedFilename,
} from '../utils/mobileSdkGenerator';
import { CodeBlock } from './CodeBlock';

interface CodeGeneratorViewProps {
  platform: TargetPlatform;
  onPlatformChange: (platform: TargetPlatform) => void;
  backend: BackendProvider;
  onBackendChange: (backend: BackendProvider) => void;
  model: TargetModelId;
  onModelChange: (model: TargetModelId) => void;
  projectId: string;
  onProjectIdChange: (id: string) => void;
  projectNumber?: string;
  storageBucket?: string;
  packageName?: string;
  bundleId?: string;
  pattern: SdkPattern;
  onPatternChange: (pattern: SdkPattern) => void;
  onDownloadCode: (code: string, filename: string) => void;
}

const PATTERNS: Array<{ id: SdkPattern; label: string; description: string }> = [
  { id: 'text', label: 'Texto básico', description: 'generateContent()' },
  { id: 'stream', label: 'Streaming', description: 'generateContentStream()' },
  { id: 'chat', label: 'Chat multi-turno', description: 'startChat()' },
  { id: 'structured', label: 'JSON Estructurado', description: 'Schema + responseSchema' },
  { id: 'multimodal', label: 'Multimodal (Imagen)', description: 'Bitmap / UIImage / File' },
  { id: 'grounding', label: 'Grounding (Google Search)', description: 'googleSearch()' },
  { id: 'functions', label: 'Function Calling', description: 'FunctionDeclaration' },
  { id: 'hybrid', label: 'Inferencia Híbrida', description: 'PREFER_ON_DEVICE' },
  { id: 'templates', label: 'Server Prompt Templates', description: 'templateGenerativeModel()' },
  { id: 'storage', label: 'Cloud Storage (gs://)', description: 'fileData / FileDataPart' },
  { id: 'appcheck', label: 'Producción + App Check', description: 'Play Integrity / App Attest / reCAPTCHA' },
];

const VERTEX_LOCATIONS = ['us-central1', 'us-east4', 'europe-west4', 'asia-northeast1'];

export function CodeGeneratorView({
  platform,
  onPlatformChange,
  backend,
  onBackendChange,
  model,
  onModelChange,
  projectId,
  onProjectIdChange,
  projectNumber,
  storageBucket,
  packageName = 'com.vants.app',
  bundleId = 'com.vants.app',
  pattern,
  onPatternChange,
  onDownloadCode,
}: CodeGeneratorViewProps) {
  const [webLanguage, setWebLanguage] = useState<'ts' | 'js'>('ts');
  const [androidLanguage, setAndroidLanguage] = useState<'kotlin' | 'java'>('kotlin');
  const [vertexLocation, setVertexLocation] = useState('us-central1');
  const [customPrompt, setCustomPrompt] = useState(
    'Escribe una bienvenida breve para la app Vants construida con Firebase AI Logic.'
  );

  const generatedCode =
    platform === 'android'
      ? generateAndroidAiCode({
          backend,
          model,
          pattern,
          projectId,
          storageBucket,
          packageName,
          vertexLocation,
          prompt: customPrompt,
          androidLanguage,
        })
      : platform === 'ios'
        ? generateIosAiCode({
            backend,
            model,
            pattern,
            projectId,
            storageBucket,
            bundleId,
            vertexLocation,
            prompt: customPrompt,
          })
        : generateFirebaseAiCode({
            backend,
            model,
            pattern,
            language: webLanguage,
            projectId,
            projectNumber,
            storageBucket,
            vertexLocation,
            prompt: customPrompt,
          });

  const filename =
    platform === 'web'
      ? getSuggestedFilename(pattern, webLanguage)
      : getMobileSuggestedFilename(platform, pattern, androidLanguage);

  const codeLang =
    platform === 'android' ? androidLanguage : platform === 'ios' ? 'swift' : webLanguage;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>Generador SDK multiplataforma</span>
            <span aria-hidden="true">·</span>
            <span>Android · iOS · Web</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Generador de código para Firebase AI Logic
          </h1>
          <p className="text-sm text-slate-600 max-w-3xl">
            Genera código listo para copiar o descargar en Kotlin, Java, Swift, TypeScript o JavaScript preconfigurado con tu proyecto{' '}
            <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">{projectId}</code>.
          </p>
        </div>

        <div
          role="group"
          aria-label="Plataforma del generador de código"
          className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start shrink-0"
        >
          {(
            [
              { id: 'android', label: 'Android' },
              { id: 'ios', label: 'iOS' },
              { id: 'web', label: 'Web' },
            ] as Array<{ id: TargetPlatform; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onPlatformChange(item.id)}
              aria-pressed={platform === item.id}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                platform === item.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Controls Column */}
        <section className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div className="space-y-2">
            <span className="block text-xs font-medium text-slate-600">Patrón del SDK</span>
            <div className="space-y-1.5" role="radiogroup" aria-label="Patrón del SDK">
              {PATTERNS.map((item) => {
                const active = pattern === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => onPatternChange(item.id)}
                    className={`w-full text-left px-3.5 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                      active
                        ? 'bg-orange-50/70 border-orange-300 text-slate-900'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="block text-sm font-medium">{item.label}</span>
                    <span className="block text-xs font-mono text-slate-500 mt-0.5">
                      {item.description}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 space-y-4">
            {platform === 'web' && (
              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-slate-600">Lenguaje Web</span>
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setWebLanguage('ts')}
                    aria-pressed={webLanguage === 'ts'}
                    className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      webLanguage === 'ts'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    TypeScript
                  </button>
                  <button
                    type="button"
                    onClick={() => setWebLanguage('js')}
                    aria-pressed={webLanguage === 'js'}
                    className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      webLanguage === 'js'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    JavaScript
                  </button>
                </div>
              </div>
            )}

            {platform === 'android' && (
              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-slate-600">Lenguaje Android</span>
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setAndroidLanguage('kotlin')}
                    aria-pressed={androidLanguage === 'kotlin'}
                    className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      androidLanguage === 'kotlin'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Kotlin
                  </button>
                  <button
                    type="button"
                    onClick={() => setAndroidLanguage('java')}
                    aria-pressed={androidLanguage === 'java'}
                    className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      androidLanguage === 'java'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Java
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-slate-600">Backend</span>
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => onBackendChange('googleai')}
                  aria-pressed={backend === 'googleai'}
                  className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    backend === 'googleai'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  GoogleAI
                </button>
                <button
                  type="button"
                  onClick={() => onBackendChange('vertexai')}
                  aria-pressed={backend === 'vertexai'}
                  className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    backend === 'vertexai'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  VertexAI
                </button>
              </div>
            </div>

            {backend === 'vertexai' && (
              <div className="space-y-1.5">
                <label htmlFor="vertex-region-select" className="block text-xs font-medium text-slate-600">
                  Región de Vertex AI
                </label>
                <select
                  id="vertex-region-select"
                  value={vertexLocation}
                  onChange={(e) => setVertexLocation(e.target.value)}
                  className="w-full h-9 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-orange-600"
                >
                  {VERTEX_LOCATIONS.map((loc) => (
                    <option key={loc} value={loc}>
                      {loc}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="gen-model-select" className="block text-xs font-medium text-slate-600">
                Modelo
              </label>
              <select
                id="gen-model-select"
                value={model}
                onChange={(e) => onModelChange(e.target.value as TargetModelId)}
                className="w-full h-9 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-orange-600"
              >
                {TARGET_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="gen-project-id" className="block text-xs font-medium text-slate-600">
                ID de proyecto
              </label>
              <input
                id="gen-project-id"
                type="text"
                value={projectId}
                onChange={(e) => onProjectIdChange(e.target.value)}
                className="w-full h-9 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-orange-600"
              />
            </div>

            {(pattern === 'text' || pattern === 'stream' || pattern === 'chat' || pattern === 'structured') && (
              <div className="space-y-1.5">
                <label htmlFor="gen-prompt-input" className="block text-xs font-medium text-slate-600">
                  Prompt inicial en el código
                </label>
                <textarea
                  id="gen-prompt-input"
                  rows={2}
                  value={customPrompt}
                  onChange={(e) => setCustomPrompt(e.target.value)}
                  className="w-full p-2.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-orange-600"
                />
              </div>
            )}
          </div>
        </section>

        {/* Output Code Column */}
        <section className="lg:col-span-8">
          <CodeBlock
            code={generatedCode}
            filename={filename}
            language={codeLang}
            onDownload={() => onDownloadCode(generatedCode, filename)}
            downloadLabel={`Descargar ${filename}`}
          />
        </section>
      </div>
    </div>
  );
}
