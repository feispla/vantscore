import { useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CheckSquare,
  Download,
  FileCheck2,
  Square,
  Upload,
} from 'lucide-react';
import type {
  MobileConfigParityReport,
  ParsedAndroidConfig,
  ParsedIosConfig,
} from '../utils/firebaseConfigParser';
import {
  generateUnityApiClient,
  generateUnityAuthManager,
  generateUnityFcmManager,
  generateUnityFirestoreManager,
  generateUnityFirestoreRules,
  type UnitySdkVersion,
} from '../utils/unityCodeGenerator';
import {
  buildUnityZipEntries,
  generateAndroidManifestXml,
  generateAndroidMessagingServiceJava,
  generateFirebaseCliCommands,
  generateIosPostProcessBuildCs,
  generateUnityBootstrapCs,
} from '../utils/deploymentKitGenerator';
import { triggerZipDownload } from '../utils/zipBuilder';
import type { User } from 'firebase/auth';
import { CodeBlock } from './CodeBlock';
import { FirebaseLivePanel, type CloudUserProfile } from './FirebaseLivePanel';

interface UnityHubViewProps {
  androidConfig: ParsedAndroidConfig | null;
  iosConfig: ParsedIosConfig | null;
  parityReport: MobileConfigParityReport;
  configError: string | null;
  onUploadAndroidConfig: (raw: string, filename: string) => void;
  onUploadIosConfig: (raw: string, filename: string) => void;
  checkedItems: string[];
  onToggleCheck: (id: string) => void;
  completedSteps: string[];
  activePlatform: 'web' | 'android' | 'ios';
  firebaseUser: User | null;
  authReady: boolean;
  cloudProfile: CloudUserProfile | null;
  onSyncProfileToCloud: (displayName?: string) => Promise<void>;
  syncingCloud: boolean;
  lastSyncedAt: string | null;
  onDownloadCode: (code: string, filename: string) => void;
  onGoToCloudflare: () => void;
  onGoToAiLogic: () => void;
}

type UnityScriptTab =
  | 'auth'
  | 'firestore'
  | 'rules'
  | 'fcm'
  | 'api'
  | 'bootstrap'
  | 'manifest'
  | 'fcmService'
  | 'iosPost';
type ChecklistTab = 'setup' | 'acceptance';

const UNITY_SETUP_CHECKS: Array<{ id: string; title: string; detail: string }> = [
  {
    id: 'unity-config-root',
    title: 'Archivos de Firebase en la raíz de Assets/',
    detail: 'google-services.json y GoogleService-Info.plist están en Assets/ sin renombrar y visibles en Project.',
  },
  {
    id: 'unity-app-id',
    title: 'Package Name y Bundle Identifier = com.vants.app',
    detail: 'Exactamente com.vants.app en Android e iOS, sin espacios ni mayúsculas.',
  },
  {
    id: 'unity-api-level',
    title: 'Minimum API Level ≥ 23 y Target API más alto de Play Store',
    detail: 'Android 6.0 (API 23) mínimo y Target API vigente requerido por Google Play.',
  },
  {
    id: 'unity-il2cpp',
    title: 'Scripting Backend = IL2CPP con ARM64 habilitado',
    detail: 'Configuración obligatoria para publicación en Google Play Store y rendimiento nativo.',
  },
  {
    id: 'unity-resolver',
    title: 'External Dependency Manager → Android Resolver → Force Resolve',
    detail: 'Corrió sin errores y generó los paquetes .aar de Firebase en Assets/Plugins/Android/.',
  },
  {
    id: 'unity-sha1',
    title: 'SHA-1 del keystore registrado en Firebase Console',
    detail: 'Project settings → app Android. Requerido junto al Web client ID (tipo 3) para Google Sign-In.',
  },
  {
    id: 'unity-check-deps',
    title: 'CheckAndFixDependenciesAsync() antes de usar Firebase',
    detail: 'Ningún servicio se invoca antes de confirmar DependencyStatus.Available.',
  },
];

const UNITY_ACCEPTANCE_CHECKS: Array<{ id: string; title: string; detail: string }> = [
  {
    id: 'acc-no-crash',
    title: 'Arranque limpio sin "Firebase app not registered"',
    detail: 'La app inicia correctamente en Android e iOS con ambos archivos detectados.',
  },
  {
    id: 'acc-deps-available',
    title: 'CheckAndFixDependenciesAsync devuelve Available',
    detail: 'Confirmado en Logcat (Android) y consola de Xcode (iOS).',
  },
  {
    id: 'acc-anon-persist',
    title: 'Login anónimo devuelve uid válido y persiste al reabrir',
    detail: 'AuthManager recupera Auth.CurrentUser automáticamente al reiniciar la app.',
  },
  {
    id: 'acc-email-register',
    title: 'Registro con correo/contraseña visible en Firebase Console',
    detail: 'El usuario aparece listado en Authentication → Users.',
  },
  {
    id: 'acc-firestore-rules',
    title: 'Reglas de Firestore aíslan users/{uid} por usuario',
    detail: 'Un usuario autenticado escribe su propio documento y recibe PERMISSION_DENIED en otro uid.',
  },
  {
    id: 'acc-fcm-delivery',
    title: 'Token FCM recibido y notificaciones en primer y segundo plano',
    detail: 'Incluye permiso POST_NOTIFICATIONS en Android 13+, APNs .p8 en iOS y FirebaseMessagingService.',
  },
];

const KNOWN_TRAPS = [
  'SDK 8.x devuelve AuthResult (usa result.User); SDK 7.x devuelve FirebaseUser directamente.',
  'Los errores de Auth llegan como FirebaseException envuelto en AggregateException: usa siempre e.GetBaseException().',
  'El package name de Android (com.vants.app) no se puede cambiar en Firebase una vez registrado.',
  'La API key de google-services.json es pública por diseño: restríngela en Google Cloud Console por package name + SHA-1.',
  'Nunca incluyas credenciales de servidor (service account JSON) en el repositorio ni en el build de Unity.',
];

export function UnityHubView({
  androidConfig,
  iosConfig,
  parityReport,
  configError,
  onUploadAndroidConfig,
  onUploadIosConfig,
  checkedItems,
  onToggleCheck,
  completedSteps,
  activePlatform,
  firebaseUser,
  authReady,
  cloudProfile,
  onSyncProfileToCloud,
  syncingCloud,
  lastSyncedAt,
  onDownloadCode,
  onGoToCloudflare,
  onGoToAiLogic,
}: UnityHubViewProps) {
  const [scriptTab, setScriptTab] = useState<UnityScriptTab>('auth');
  const [sdkVersion, setSdkVersion] = useState<UnitySdkVersion>('8.x');
  const [checklistTab, setChecklistTab] = useState<ChecklistTab>('setup');

  const projectId = androidConfig?.projectId || iosConfig?.projectId || 'semiotic-ion-508913-r1';
  const packageName = androidConfig?.packageName || iosConfig?.bundleId || 'com.vants.app';

  const totalChecks = UNITY_SETUP_CHECKS.length + UNITY_ACCEPTANCE_CHECKS.length;
  const completedCount = checkedItems.length;
  const progressPercent = Math.round((completedCount / totalChecks) * 100);

  function handleFileChange(platform: 'android' | 'ios', e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result ?? '');
      if (platform === 'android') {
        onUploadAndroidConfig(content, file.name);
      } else {
        onUploadIosConfig(content, file.name);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  const unityParams = {
    projectId,
    packageName,
    bundleId: iosConfig?.bundleId || packageName,
    webOAuthClientId: androidConfig?.webOAuthClientId,
    reversedClientId: iosConfig?.reversedClientId,
    apiDomain: 'api.cc.vants.cc',
    sdkVersion,
  };

  function handleDownloadUnityZip() {
    triggerZipDownload(buildUnityZipEntries(unityParams), 'vants-unity-firebase-kit.zip');
  }

  const activeScript = (() => {
    switch (scriptTab) {
      case 'firestore':
        return {
          filename: 'Assets/Scripts/FirestoreManager.cs',
          downloadName: 'FirestoreManager.cs',
          language: 'csharp',
          code: generateUnityFirestoreManager(),
          note: 'Crea la base de datos en modo nativo (no Datastore) en Firebase Console → Firestore Database.',
        };
      case 'rules':
        return {
          filename: 'firebase/firestore.rules',
          downloadName: 'firestore.rules',
          language: 'rules',
          code: generateUnityFirestoreRules(),
          note: 'Nunca dejes las reglas en modo prueba. Despliega estas reglas desde Firebase Console o CLI.',
        };
      case 'fcm':
        return {
          filename: 'Assets/Scripts/FcmManager.cs',
          downloadName: 'FcmManager.cs',
          language: 'csharp',
          code: generateUnityFcmManager(unityParams),
          note: 'En iOS sube tu APNs Auth Key (.p8) en Project settings → Cloud Messaging. En Android usa AndroidManifest.xml + VantsFirebaseMessagingService.java.',
        };
      case 'api':
        return {
          filename: 'Assets/Scripts/VantsApiClient.cs',
          downloadName: 'VantsApiClient.cs',
          language: 'csharp',
          code: generateUnityApiClient(unityParams),
          note: 'El cliente nunca envía uid en el body: envía Authorization: Bearer <idToken> y el Worker valida la firma RS256.',
        };
      case 'bootstrap':
        return {
          filename: 'Assets/Scripts/VantsBootstrap.cs',
          downloadName: 'VantsBootstrap.cs',
          language: 'csharp',
          code: generateUnityBootstrapCs(unityParams),
          note: 'Orquesta el arranque en orden seguro: AuthManager (DependencyStatus.Available) → POST /v1/auth/sync → Firestore users/{uid} → FCM → POST /v1/devices.',
        };
      case 'manifest':
        return {
          filename: 'Assets/Plugins/Android/AndroidManifest.xml',
          downloadName: 'AndroidManifest.xml',
          language: 'xml',
          code: generateAndroidManifestXml(unityParams),
          note: 'Declara POST_NOTIFICATIONS (Android 13+) y registra VantsFirebaseMessagingService para notificaciones en segundo plano.',
        };
      case 'fcmService':
        return {
          filename: 'Assets/Plugins/Android/VantsFirebaseMessagingService.java',
          downloadName: 'VantsFirebaseMessagingService.java',
          language: 'java',
          code: generateAndroidMessagingServiceJava(unityParams),
          note: 'Crea el NotificationChannel en Android 8+ (API 26+) y muestra alertas del sistema aunque el juego Unity esté cerrado.',
        };
      case 'iosPost':
        return {
          filename: 'Assets/Editor/IosPostProcessBuild.cs',
          downloadName: 'IosPostProcessBuild.cs',
          language: 'csharp',
          code: generateIosPostProcessBuildCs(unityParams),
          note: 'Inyecta automáticamente tu REVERSED_CLIENT_ID y la capacidad Push Notifications cada vez que Unity exporta el proyecto de Xcode.',
        };
      case 'auth':
      default:
        return {
          filename: 'Assets/Scripts/AuthManager.cs',
          downloadName: 'AuthManager.cs',
          language: 'csharp',
          code: generateUnityAuthManager(unityParams),
          note: 'Habilita Anónimo y Correo electrónico/Contraseña en Firebase Console → Authentication → Sign-in method antes de probar.',
        };
    }
  })();

  const cliCommands = generateFirebaseCliCommands(projectId);

  const activeChecklist = checklistTab === 'setup' ? UNITY_SETUP_CHECKS : UNITY_ACCEPTANCE_CHECKS;

  return (
    <div className="space-y-8">
      {/* Header */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
              <span>Unity Android + iOS</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-slate-700">{projectId}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-slate-700">{packageName}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Integración Firebase para Unity ({packageName})
            </h1>
            <p className="text-[15px] text-slate-600 leading-relaxed">
              Validación automática de tus archivos{' '}
              <code className="px-1.5 py-0.5 text-xs font-mono bg-slate-100 text-slate-800 rounded">
                google-services.json
              </code>{' '}
              y{' '}
              <code className="px-1.5 py-0.5 text-xs font-mono bg-slate-100 text-slate-800 rounded">
                GoogleService-Info.plist
              </code>
              , checklist de compilación Unity y scripts C# listos para Authentication, Firestore, FCM y conexión a tu API en Cloudflare.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onGoToCloudflare}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#C2410C] hover:bg-[#9A3412] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600"
            >
              <span>Backend Cloudflare (api.cc.vants.cc)</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onGoToAiLogic}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Guía AI Logic Android / iOS</span>
            </button>
          </div>
        </div>

        {/* Auto-detected Mobile Config Parity Grid */}
        <div
          className="pt-5 border-t border-slate-200 space-y-4"
          data-testid="firebase-config-inspector"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <FileCheck2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-900">
                Configuración detectada en tus archivos adjuntos
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <a
                href={`${import.meta.env.BASE_URL}assets/aistudio/google-services_4800a044.json`}
                download="google-services.json"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>google-services.json</span>
              </a>
              <a
                href={`${import.meta.env.BASE_URL}assets/aistudio/GoogleService-Info_eb81ecb8.plist`}
                download="GoogleService-Info.plist"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>GoogleService-Info.plist</span>
              </a>
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-md transition-colors cursor-pointer whitespace-nowrap">
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Cargar .json</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={(e) => handleFileChange('android', e)}
                  className="sr-only"
                />
              </label>
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-md transition-colors cursor-pointer whitespace-nowrap">
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Cargar .plist</span>
                <input
                  type="file"
                  accept=".plist,.xml,text/xml"
                  onChange={(e) => handleFileChange('ios', e)}
                  className="sr-only"
                />
              </label>
            </div>
          </div>

          {configError && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800"
            >
              {configError}
            </div>
          )}

          {/* 4 Automated Parity Checks */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {parityReport.checks.map((check) => (
              <div
                key={check.id}
                className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1"
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                  {check.ok ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" aria-hidden="true" />
                  )}
                  <span>{check.label}</span>
                </div>
                <p className="text-xs font-mono text-slate-600 break-all">{check.detail}</p>
              </div>
            ))}
          </div>

          {/* Android & iOS Extracted Metadata Side-by-Side */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="border border-slate-200 rounded-lg p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900">
                  Android · google-services.json
                </span>
                <span className="text-[11px] font-mono text-emerald-700">
                  {androidConfig ? 'Validado' : 'Sin cargar'}
                </span>
              </div>
              {androidConfig ? (
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-xs">
                  <div>
                    <dt className="text-slate-500">Package Name</dt>
                    <dd className="font-mono text-slate-900">{androidConfig.packageName}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Project Number</dt>
                    <dd className="font-mono text-slate-900 tabular-nums">{androidConfig.projectNumber}</dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-slate-500">Mobile SDK App ID</dt>
                    <dd className="font-mono text-slate-800 break-all">{androidConfig.androidAppId}</dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-slate-500">Web Client ID (tipo 3 · Google Sign-In)</dt>
                    <dd className="font-mono text-slate-800 break-all">
                      {androidConfig.webOAuthClientId || 'No detectado'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">API Key (enmascarada)</dt>
                    <dd className="font-mono text-slate-700">{androidConfig.maskedApiKey}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Ruta en Unity</dt>
                    <dd className="font-mono text-slate-900">Assets/google-services.json</dd>
                  </div>
                </dl>
              ) : (
                <p className="text-xs text-slate-500">Cargando google-services.json...</p>
              )}
            </div>

            <div className="border border-slate-200 rounded-lg p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900">
                  iOS · GoogleService-Info.plist
                </span>
                <span className="text-[11px] font-mono text-emerald-700">
                  {iosConfig ? 'Validado' : 'Sin cargar'}
                </span>
              </div>
              {iosConfig ? (
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-xs">
                  <div>
                    <dt className="text-slate-500">Bundle Identifier</dt>
                    <dd className="font-mono text-slate-900">{iosConfig.bundleId}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">GCM Sender ID</dt>
                    <dd className="font-mono text-slate-900 tabular-nums">{iosConfig.gcmSenderId}</dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-slate-500">Google App ID</dt>
                    <dd className="font-mono text-slate-800 break-all">{iosConfig.iosAppId}</dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-slate-500">REVERSED_CLIENT_ID (URL Scheme iOS)</dt>
                    <dd className="font-mono text-slate-800 break-all">{iosConfig.reversedClientId}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">API Key (enmascarada)</dt>
                    <dd className="font-mono text-slate-700">{iosConfig.maskedApiKey}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Ruta en Unity / Xcode</dt>
                    <dd className="font-mono text-slate-900">Assets/GoogleService-Info.plist</dd>
                  </div>
                </dl>
              ) : (
                <p className="text-xs text-slate-500">Cargando GoogleService-Info.plist...</p>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Live Provisioned Firebase Auth + Firestore Panel */}
      <FirebaseLivePanel
        user={firebaseUser}
        authReady={authReady}
        activePlatform={activePlatform}
        checkedItems={checkedItems}
        completedSteps={completedSteps}
        cloudProfile={cloudProfile}
        onSyncProfileToCloud={onSyncProfileToCloud}
        syncingCloud={syncingCloud}
        lastSyncedAt={lastSyncedAt}
      />

      {/* Unity C# Modules, Native Android/iOS Plugins & Firestore Rules */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-slate-900">
              Kit completo para Unity (C#, plugins Android/iOS y reglas)
            </h2>
            <p className="text-xs text-slate-500">
              Incluye todos los scripts, el manifiesto Android 13+, el servicio FCM en segundo plano y el post-procesador de Xcode listos para copiar o descargar en un solo .zip.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start shrink-0">
            {scriptTab === 'auth' && (
              <div
                role="group"
                aria-label="Versión del SDK de Firebase Unity"
                className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
              >
                <button
                  type="button"
                  onClick={() => setSdkVersion('8.x')}
                  aria-pressed={sdkVersion === '8.x'}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                    sdkVersion === '8.x'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  SDK 8.x+
                </button>
                <button
                  type="button"
                  onClick={() => setSdkVersion('7.x')}
                  aria-pressed={sdkVersion === '7.x'}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                    sdkVersion === '7.x'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  SDK 7.x
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={handleDownloadUnityZip}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Descargar Kit Unity (.zip · 10 archivos)</span>
            </button>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Archivos del kit de Unity"
          className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3"
        >
          {(
            [
              { id: 'auth', label: '1. AuthManager.cs' },
              { id: 'firestore', label: '2. FirestoreManager.cs' },
              { id: 'rules', label: '3. firestore.rules' },
              { id: 'fcm', label: '4. FcmManager.cs' },
              { id: 'api', label: '5. VantsApiClient.cs' },
              { id: 'bootstrap', label: '6. VantsBootstrap.cs' },
              { id: 'manifest', label: '7. AndroidManifest.xml' },
              { id: 'fcmService', label: '8. MessagingService.java' },
              { id: 'iosPost', label: '9. IosPostProcessBuild.cs' },
            ] as Array<{ id: UnityScriptTab; label: string }>
          ).map((tab) => {
            const active = scriptTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setScriptTab(tab.id)}
                className={`px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <CodeBlock
          code={activeScript.code}
          filename={activeScript.filename}
          language={activeScript.language}
          onDownload={() => onDownloadCode(activeScript.code, activeScript.downloadName)}
          downloadLabel={`Descargar ${activeScript.downloadName}`}
        />

        <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 leading-relaxed">
          <strong className="font-semibold text-slate-900">Nota operativa:</strong> {activeScript.note}
        </p>

        {/* SHA-1 & Firebase Rules CLI Commands */}
        <div className="pt-4 border-t border-slate-200 space-y-2.5">
          <h3 className="text-sm font-semibold text-slate-900">
            Comandos rápidos: extraer SHA-1 y desplegar firestore.rules
          </h3>
          <CodeBlock
            code={cliCommands}
            filename="terminal (SHA-1 y Firebase CLI)"
            language="bash"
            showLineNumbers={false}
          />
        </div>
      </section>

      {/* Interactive Unity Checklist + Known Traps */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Lista de verificación para Unity
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums" data-testid="unity-checklist-count">
                {completedCount} / {totalChecks} verificados ({progressPercent}%)
              </p>
            </div>

            <div
              role="group"
              aria-label="Tipo de lista de verificación"
              className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start"
            >
              <button
                type="button"
                onClick={() => setChecklistTab('setup')}
                aria-pressed={checklistTab === 'setup'}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  checklistTab === 'setup'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Configuración (7)
              </button>
              <button
                type="button"
                onClick={() => setChecklistTab('acceptance')}
                aria-pressed={checklistTab === 'acceptance'}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  checklistTab === 'acceptance'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Aceptación (6)
              </button>
            </div>
          </div>

          <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-[#C2410C] transition-all duration-200"
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
            {activeChecklist.map((item) => {
              const checked = checkedItems.includes(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onToggleCheck(item.id)}
                  aria-pressed={checked}
                  className={`w-full text-left px-4 py-3.5 flex items-start gap-3 transition-colors cursor-pointer ${
                    checked ? 'bg-emerald-50/40' : 'bg-white hover:bg-slate-50'
                  }`}
                >
                  {checked ? (
                    <CheckSquare className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <Square className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <div className="space-y-0.5">
                    <span
                      className={`block text-sm font-medium ${
                        checked ? 'text-emerald-900 line-through' : 'text-slate-900'
                      }`}
                    >
                      {item.title}
                    </span>
                    <span className="block text-xs text-slate-600 leading-relaxed">
                      {item.detail}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-900">
              Trampas conocidas en Unity + Firebase
            </h2>
          </div>
          <ul className="space-y-3 text-sm text-slate-700">
            {KNOWN_TRAPS.map((trap, idx) => (
              <li key={idx} className="flex items-start gap-2.5 leading-relaxed">
                <span className="font-mono text-xs font-semibold text-[#C2410C] tabular-nums mt-0.5">
                  0{idx + 1}
                </span>
                <span>{trap}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
