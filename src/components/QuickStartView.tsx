import { useState } from 'react';
import { ArrowRight, CheckSquare, ExternalLink, Square } from 'lucide-react';
import {
  ANDROID_GUIDE_STEPS,
  GUIDE_STEPS,
  IOS_GUIDE_STEPS,
  TARGET_MODELS,
  type AndroidBuildFormat,
  type BackendProvider,
  type PackageManager,
  type TargetModelId,
  type TargetPlatform,
} from '../data/presets';
import {
  generateFirebaseAiCode,
  generateInitSnippet,
  getInstallCommand,
} from '../utils/sdkGenerator';
import {
  generateAndroidAiCode,
  generateAndroidInitSnippet,
  generateIosAiCode,
  generateIosInitSnippet,
  getAndroidGradleSnippet,
  getIosInstallSnippet,
} from '../utils/mobileSdkGenerator';
import { CodeBlock } from './CodeBlock';

interface QuickStartViewProps {
  platform: TargetPlatform;
  onPlatformChange: (platform: TargetPlatform) => void;
  backend: BackendProvider;
  onBackendChange: (backend: BackendProvider) => void;
  model: TargetModelId;
  onModelChange: (model: TargetModelId) => void;
  packageManager: PackageManager;
  onPackageManagerChange: (pm: PackageManager) => void;
  projectId: string;
  onProjectIdChange: (id: string) => void;
  projectNumber?: string;
  storageBucket?: string;
  packageName?: string;
  bundleId?: string;
  reversedClientId?: string;
  completedSteps: string[];
  onToggleStep: (stepId: string) => void;
  onOpenPlayground: () => void;
}

const PLATFORM_OPTIONS: Array<{ id: TargetPlatform; label: string; docUrl: string }> = [
  {
    id: 'android',
    label: 'Android (Kotlin / Java)',
    docUrl: 'https://firebase.google.com/docs/ai-logic/get-started?platform=android&hl=es-419&api=dev#add-sdk',
  },
  {
    id: 'ios',
    label: 'iOS (Swift)',
    docUrl: 'https://firebase.google.com/docs/ai-logic/get-started?platform=ios&hl=es-419&api=dev#add-sdk',
  },
  {
    id: 'web',
    label: 'Web (TS / JS)',
    docUrl: 'https://firebase.google.com/docs/ai-logic/get-started?platform=web&hl=es-419&api=dev#add-sdk',
  },
];

const PACKAGE_MANAGERS: Array<{ id: PackageManager; label: string }> = [
  { id: 'npm', label: 'npm' },
  { id: 'yarn', label: 'yarn' },
  { id: 'pnpm', label: 'pnpm' },
  { id: 'cdn', label: 'CDN ESM' },
];

export function QuickStartView({
  platform,
  onPlatformChange,
  backend,
  onBackendChange,
  model,
  onModelChange,
  packageManager,
  onPackageManagerChange,
  projectId,
  onProjectIdChange,
  projectNumber,
  storageBucket,
  packageName = 'com.vants.app',
  bundleId = 'com.vants.app',
  reversedClientId,
  completedSteps,
  onToggleStep,
  onOpenPlayground,
}: QuickStartViewProps) {
  const [androidBuildFormat, setAndroidBuildFormat] = useState<AndroidBuildFormat>('kts');
  const [androidLang, setAndroidLang] = useState<'kotlin' | 'java'>('kotlin');

  const steps =
    platform === 'android'
      ? ANDROID_GUIDE_STEPS
      : platform === 'ios'
        ? IOS_GUIDE_STEPS
        : GUIDE_STEPS;

  const activePlatformMeta =
    PLATFORM_OPTIONS.find((opt) => opt.id === platform) ?? PLATFORM_OPTIONS[0];

  const installInfo = getInstallCommand(packageManager);
  const androidGradle = getAndroidGradleSnippet(androidBuildFormat, packageName);
  const iosInstall = getIosInstallSnippet({ bundleId, reversedClientId });

  const initSnippet =
    platform === 'android'
      ? generateAndroidInitSnippet({
          backend,
          model,
          androidLanguage: androidLang,
          packageName,
        })
      : platform === 'ios'
        ? generateIosInitSnippet({ backend, model })
        : generateInitSnippet({ backend, model, projectId, projectNumber, storageBucket });

  const firstCallSnippet =
    platform === 'android'
      ? generateAndroidAiCode({
          backend,
          model,
          pattern: 'text',
          androidLanguage: androidLang,
          packageName,
          projectId,
          storageBucket,
        })
      : platform === 'ios'
        ? generateIosAiCode({
            backend,
            model,
            pattern: 'text',
            projectId,
            storageBucket,
            bundleId,
          })
        : generateFirebaseAiCode({
            backend,
            model,
            pattern: 'text',
            language: 'ts',
            projectId,
            projectNumber,
            storageBucket,
            prompt: 'Escribe una bienvenida breve para una app web creada con Firebase AI Logic.',
          });

  const appCheckSnippet =
    platform === 'android'
      ? generateAndroidAiCode({
          backend,
          model,
          pattern: 'appcheck',
          androidLanguage: androidLang,
          packageName,
        })
      : platform === 'ios'
        ? generateIosAiCode({ backend, model, pattern: 'appcheck' })
        : generateFirebaseAiCode({
            backend,
            model,
            pattern: 'appcheck',
            language: 'ts',
            projectId,
            projectNumber,
            storageBucket,
          });

  const stepKeyPrefix = `${platform}:`;
  const completedCount = steps.filter((s) =>
    completedSteps.includes(`${stepKeyPrefix}${s.id}`) || (platform === 'web' && completedSteps.includes(s.id))
  ).length;
  const totalSteps = steps.length;
  const progressPercent = Math.round((completedCount / totalSteps) * 100);

  return (
    <div className="space-y-8">
      {/* Intro & Live SDK Configuration Strip */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
              <span>Firebase AI Logic</span>
              <span aria-hidden="true">·</span>
              <span>{activePlatformMeta.label}</span>
              <span aria-hidden="true">·</span>
              <span>
                {backend === 'googleai' ? 'Gemini Developer API (api=dev)' : 'Vertex AI Gemini API'}
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Primeros pasos con Firebase AI Logic ({platform === 'android' ? 'Android' : platform === 'ios' ? 'iOS' : 'Web'})
            </h1>
            <p className="text-[15px] text-slate-600 leading-relaxed">
              {platform === 'android'
                ? `Guía oficial #add-sdk para Android con com.google.firebase:firebase-ai, configurada con tu proyecto ${projectId} y paquete ${packageName}.`
                : platform === 'ios'
                  ? `Guía oficial #add-sdk para Apple / iOS con FirebaseAILogic (SPM), configurada con tu proyecto ${projectId} y Bundle ID ${bundleId}.`
                  : `Integra modelos Gemini en Web mediante firebase/ai (v11.7+), sincronizado con tu proyecto ${projectId}.`}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-end gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenPlayground}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#C2410C] hover:bg-[#9A3412] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600"
            >
              <span>Abrir laboratorio en vivo</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
            <a
              href={activePlatformMeta.docUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors"
            >
              <span>Documentación oficial ({platform.toUpperCase()})</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          </div>
        </div>

        {/* Platform Switcher */}
        <div className="pt-5 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div
            role="group"
            aria-label="Plataforma objetivo de Firebase AI Logic"
            className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg self-start"
          >
            {PLATFORM_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onPlatformChange(opt.id)}
                aria-pressed={platform === opt.id}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                  platform === opt.id
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {platform === 'android' && (
            <div
              role="group"
              aria-label="Lenguaje Android"
              className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start"
            >
              <button
                type="button"
                onClick={() => setAndroidLang('kotlin')}
                aria-pressed={androidLang === 'kotlin'}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  androidLang === 'kotlin' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Kotlin
              </button>
              <button
                type="button"
                onClick={() => setAndroidLang('java')}
                aria-pressed={androidLang === 'java'}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  androidLang === 'java' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Java
              </button>
            </div>
          )}
        </div>

        {/* Configuration Controls */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-600">Proveedor de backend</span>
            <div
              role="group"
              aria-label="Selector de proveedor de backend"
              className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg"
            >
              <button
                type="button"
                onClick={() => onBackendChange('googleai')}
                aria-pressed={backend === 'googleai'}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  backend === 'googleai'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                GoogleAIBackend
              </button>
              <button
                type="button"
                onClick={() => onBackendChange('vertexai')}
                aria-pressed={backend === 'vertexai'}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  backend === 'vertexai'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                VertexAIBackend
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="quickstart-model-select" className="block text-xs font-medium text-slate-600">
              Modelo en ejemplos de código
            </label>
            <select
              id="quickstart-model-select"
              value={model}
              onChange={(e) => onModelChange(e.target.value as TargetModelId)}
              className="w-full h-[38px] px-3 text-sm font-mono text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-orange-600 focus:ring-2 focus:ring-orange-600/15"
            >
              {TARGET_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="quickstart-project-id" className="block text-xs font-medium text-slate-600">
              ID de proyecto (detectado)
            </label>
            <input
              id="quickstart-project-id"
              type="text"
              value={projectId}
              onChange={(e) => onProjectIdChange(e.target.value)}
              placeholder="semiotic-ion-508913-r1"
              className="w-full h-[38px] px-3 text-sm font-mono text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-orange-600 focus:ring-2 focus:ring-orange-600/15"
            />
          </div>
        </div>

        {/* Checklist Progress Summary */}
        <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-xs text-slate-600">
            <span className="font-medium text-slate-900">Progreso ({platform.toUpperCase()})</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums" data-testid="guide-progress-count">
              {completedCount} / {totalSteps} completados
            </span>
          </div>
          <div className="w-full sm:w-56 h-2 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-[#C2410C] transition-all duration-200"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>
      </section>

      {/* Step-by-Step Interactive Guide */}
      <div className="space-y-6">
        {steps.map((step) => {
          const storageStepId = `${stepKeyPrefix}${step.id}`;
          const isDone =
            completedSteps.includes(storageStepId) ||
            (platform === 'web' && completedSteps.includes(step.id));

          return (
            <article
              key={`${platform}-${step.id}`}
              id={step.anchor}
              className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono tabular-nums font-medium text-[#C2410C]">
                      Paso {step.number}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>#{step.anchor}</span>
                    {isDone && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-emerald-700 font-medium">Completado</span>
                      </>
                    )}
                  </div>
                  <h2 className="text-lg font-semibold text-slate-900">{step.title}</h2>
                  <p className="text-sm text-slate-600 max-w-3xl leading-relaxed">{step.summary}</p>
                </div>

                <button
                  type="button"
                  onClick={() => onToggleStep(storageStepId)}
                  aria-label={
                    isDone
                      ? `Desmarcar Paso ${step.number} como completado`
                      : `Marcar Paso ${step.number} como completado`
                  }
                  aria-pressed={isDone}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600 ${
                    isDone
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {isDone ? (
                    <CheckSquare className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Square className="w-4 h-4 text-slate-400" aria-hidden="true" />
                  )}
                  <span>{isDone ? 'Completado' : 'Marcar listo'}</span>
                </button>
              </div>

              <ul className="space-y-2 text-sm text-slate-700 list-disc pl-5">
                {step.details.map((detail, idx) => (
                  <li key={idx} className="leading-relaxed">
                    {detail}
                  </li>
                ))}
              </ul>

              {step.id === 'add-sdk' && platform === 'web' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div
                      role="group"
                      aria-label="Gestor de paquetes para instalar Firebase"
                      className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
                    >
                      {PACKAGE_MANAGERS.map((pm) => (
                        <button
                          key={pm.id}
                          type="button"
                          onClick={() => onPackageManagerChange(pm.id)}
                          aria-pressed={packageManager === pm.id}
                          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                            packageManager === pm.id
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {pm.label}
                        </button>
                      ))}
                    </div>
                    <p className="text-xs text-slate-500">{installInfo.hint}</p>
                  </div>
                  <CodeBlock
                    code={installInfo.command}
                    filename={installInfo.filename}
                    language={packageManager === 'cdn' ? 'html' : 'bash'}
                    showLineNumbers={packageManager === 'cdn'}
                  />
                </div>
              )}

              {step.id === 'add-sdk' && platform === 'android' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div
                      role="group"
                      aria-label="Formato de archivo Gradle"
                      className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
                    >
                      <button
                        type="button"
                        onClick={() => setAndroidBuildFormat('kts')}
                        aria-pressed={androidBuildFormat === 'kts'}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                          androidBuildFormat === 'kts'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600'
                        }`}
                      >
                        Kotlin DSL (build.gradle.kts)
                      </button>
                      <button
                        type="button"
                        onClick={() => setAndroidBuildFormat('groovy')}
                        aria-pressed={androidBuildFormat === 'groovy'}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                          androidBuildFormat === 'groovy'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600'
                        }`}
                      >
                        Groovy (build.gradle)
                      </button>
                    </div>
                    <p className="text-xs text-slate-500">{androidGradle.hint}</p>
                  </div>
                  <CodeBlock
                    code={androidGradle.code}
                    filename={androidGradle.filename}
                    language={androidBuildFormat === 'kts' ? 'kotlin' : 'groovy'}
                  />
                </div>
              )}

              {step.id === 'add-sdk' && platform === 'ios' && (
                <div className="space-y-4">
                  <CodeBlock
                    code={iosInstall.spmCode}
                    filename="Package.swift (SPM)"
                    language="swift"
                  />
                  <CodeBlock
                    code={iosInstall.infoPlistHint}
                    filename="Info.plist (URL Scheme)"
                    language="xml"
                  />
                </div>
              )}

              {step.id === 'init-service' && (
                <CodeBlock
                  code={initSnippet}
                  filename={
                    platform === 'android'
                      ? androidLang === 'java'
                        ? 'FirebaseAiClient.java'
                        : 'FirebaseAiClient.kt'
                      : platform === 'ios'
                        ? 'VantsApp.swift'
                        : 'src/firebase/ai.ts'
                  }
                  language={
                    platform === 'android' ? androidLang : platform === 'ios' ? 'swift' : 'ts'
                  }
                />
              )}

              {step.id === 'generate-content' && (
                <CodeBlock
                  code={firstCallSnippet}
                  filename={
                    platform === 'android'
                      ? androidLang === 'java'
                        ? 'AiRepository.java'
                        : 'AiTextRepository.kt'
                      : platform === 'ios'
                        ? 'AIManager.swift'
                        : 'src/services/generate.ts'
                  }
                  language={
                    platform === 'android' ? androidLang : platform === 'ios' ? 'swift' : 'ts'
                  }
                />
              )}

              {step.id === 'app-check' && (
                <CodeBlock
                  code={appCheckSnippet}
                  filename={
                    platform === 'android'
                      ? androidLang === 'java'
                        ? 'MainApplication.java'
                        : 'VantsApplication.kt'
                      : platform === 'ios'
                        ? 'VantsAppCheck.swift'
                        : 'src/firebase/app-check.ts'
                  }
                  language={
                    platform === 'android' ? androidLang : platform === 'ios' ? 'swift' : 'ts'
                  }
                />
              )}

              {step.note && (
                <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 leading-relaxed">
                  <strong className="font-semibold text-slate-900">Nota técnica:</strong> {step.note}
                </p>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
