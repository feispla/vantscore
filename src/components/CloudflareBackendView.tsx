import { useState } from 'react';
import { Download, Play, RotateCcw, ShieldCheck } from 'lucide-react';
import {
  generateCloudflareD1Schema,
  generateCloudflareWorkerCode,
} from '../utils/unityCodeGenerator';
import {
  buildCloudflareZipEntries,
  generateCloudflareGithubWorkflow,
  generateCloudflarePackageJson,
  generateCloudflareSetupScript,
  generateConfiguredWranglerToml,
} from '../utils/deploymentKitGenerator';
import { triggerZipDownload } from '../utils/zipBuilder';
import {
  createInitialWorkerSimState,
  runWorkerSimulation,
  type SimulatedAuthState,
  type WorkerSimResponse,
  type WorkerSimState,
} from '../utils/workerSimulator';
import { CodeBlock } from './CodeBlock';

interface CloudflareBackendViewProps {
  projectId: string;
  onDownloadCode: (code: string, filename: string) => void;
}

type WorkerFileTab = 'worker' | 'schema' | 'wrangler' | 'github' | 'package' | 'setup';

const ENDPOINTS_REFERENCE = [
  { method: 'POST', route: '/v1/auth/sync', summary: 'Crea o actualiza el usuario en D1 usando el sub del JWT.' },
  { method: 'GET', route: '/v1/profile', summary: 'Devuelve perfil y progreso del usuario autenticado.' },
  { method: 'PUT', route: '/v1/profile', summary: 'Sanitiza displayName y guarda progress solo para el uid verificado.' },
  { method: 'POST', route: '/v1/score', summary: 'Valida rango anti-cheat (0–100 000) y aplica rate limit por uid/IP.' },
  { method: 'GET', route: '/v1/leaderboard?limit=50', summary: 'Top global servido desde KV caché con TTL de 60 segundos.' },
  { method: 'POST', route: '/v1/devices', summary: 'Asocia token FCM (Android/iOS) al uid autenticado en D1.' },
];

const FREE_PLAN_LIMITS = [
  { service: 'Workers', quota: '100 000 peticiones/día · 10 ms CPU por invocación', note: 'Primer cuello de botella al escalar volumen.' },
  { service: 'D1 (SQL)', quota: '5 GB almacenamiento · 5 M lecturas/día · 100 000 escrituras/día', note: 'Suficiente para usuarios, puntajes y tokens FCM.' },
  { service: 'KV (Caché)', quota: '100 000 lecturas/día · 1 000 escrituras/día', note: 'Cachear leaderboard cada 60 s y claves JWKS de Google.' },
  { service: 'Queues / R2', quota: 'Queues suele requerir Workers Paid · R2 requiere permisos aparte', note: 'Confirmar antes de añadir jobs asíncronos o replays.' },
];

export function CloudflareBackendView({
  projectId,
  onDownloadCode,
}: CloudflareBackendViewProps) {
  const [fileTab, setFileTab] = useState<WorkerFileTab>('worker');
  const [d1ProdId, setD1ProdId] = useState('');
  const [d1DevId, setD1DevId] = useState('');
  const [kvProdId, setKvProdId] = useState('');
  const [kvDevId, setKvDevId] = useState('');

  // Interactive simulator state
  const [simState, setSimState] = useState<WorkerSimState>(() => createInitialWorkerSimState());
  const [authState, setAuthState] = useState<SimulatedAuthState>('uid_vants_1');
  const [displayNameInput, setDisplayNameInput] = useState('Sofía Pro <script>');
  const [scoreInput, setScoreInput] = useState('18450');
  const [devicePlatform, setDevicePlatform] = useState<'android' | 'ios'>('android');
  const [deviceTokenInput, setDeviceTokenInput] = useState('fcm_vants_android_token_98a7c654321');
  const [lastCallLabel, setLastCallLabel] = useState<string>('Sin ejecutar todavía');
  const [lastResponse, setLastResponse] = useState<WorkerSimResponse | null>(null);

  const workerParams = {
    projectId,
    apiDomain: 'api.cc.vants.cc',
    wranglerIds: { d1ProdId, d1DevId, kvProdId, kvDevId },
  };

  function handleDownloadWorkerZip() {
    triggerZipDownload(buildCloudflareZipEntries(workerParams), 'vants-cloudflare-worker-kit.zip');
  }

  function executeEndpoint(
    label: string,
    method: 'GET' | 'POST' | 'PUT',
    path:
      | '/v1/auth/sync'
      | '/v1/profile'
      | '/v1/score'
      | '/v1/leaderboard?limit=50'
      | '/v1/devices',
    body?: Record<string, unknown>
  ) {
    const result = runWorkerSimulation(simState, { method, path, authState, body });
    setSimState(result.nextState);
    setLastResponse(result);
    setLastCallLabel(`${method} ${path}`);
  }

  function handleResetSim() {
    setSimState(createInitialWorkerSimState());
    setLastResponse(null);
    setLastCallLabel('Simulador reiniciado');
  }

  const activeFile = (() => {
    if (fileTab === 'schema') {
      return {
        filename: 'migrations/0001_init.sql',
        language: 'sql',
        code: generateCloudflareD1Schema(),
      };
    }
    if (fileTab === 'wrangler') {
      return {
        filename: 'wrangler.toml',
        language: 'toml',
        code: generateConfiguredWranglerToml(workerParams),
      };
    }
    if (fileTab === 'github') {
      return {
        filename: '.github/workflows/deploy-worker.yml',
        language: 'yaml',
        code: generateCloudflareGithubWorkflow(),
      };
    }
    if (fileTab === 'package') {
      return {
        filename: 'package.json',
        language: 'json',
        code: generateCloudflarePackageJson(),
      };
    }
    if (fileTab === 'setup') {
      return {
        filename: 'scripts/setup-cloudflare.sh',
        language: 'bash',
        code: generateCloudflareSetupScript(),
      };
    }
    return {
      filename: 'src/index.ts',
      language: 'ts',
      code: generateCloudflareWorkerCode(workerParams),
    };
  })();

  const statusTone = !lastResponse
    ? 'text-slate-500'
    : lastResponse.status >= 200 && lastResponse.status < 300
      ? 'text-emerald-700'
      : lastResponse.status === 401
        ? 'text-red-700'
        : 'text-amber-700';

  return (
    <div className="space-y-8">
      {/* Architecture Header */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div className="space-y-2 max-w-3xl">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
            <span>Cloudflare Workers + D1 + KV</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-slate-700">api.cc.vants.cc</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-slate-700">aud: {projectId}</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Backend Cloudflare Workers para Unity + Firebase
          </h1>
          <p className="text-[15px] text-slate-600 leading-relaxed">
            El cliente Unity envía el ID Token JWT de Firebase en{' '}
            <code className="px-1.5 py-0.5 text-xs font-mono bg-slate-100 text-slate-800 rounded">
              Authorization: Bearer &lt;idToken&gt;
            </code>
            . El Worker verifica la firma RS256 contra las claves públicas de Google (cacheadas en KV), extrae el{' '}
            <code className="px-1.5 py-0.5 text-xs font-mono bg-slate-100 text-slate-800 rounded">uid</code>{' '}
            desde <code className="px-1.5 py-0.5 text-xs font-mono bg-slate-100 text-slate-800 rounded">sub</code> y opera sobre D1 sin confiar nunca en un uid enviado por el cliente.
          </p>
        </div>

        {/* 3-Column Architecture Strip */}
        <div className="pt-5 border-t border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="space-y-1">
            <span className="text-xs font-mono font-semibold text-[#C2410C]">01 · Cliente Unity</span>
            <h2 className="text-sm font-semibold text-slate-900">Android + iOS (com.vants.app)</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Obtiene el JWT con <code className="font-mono">User.TokenAsync(false)</code> y lo adjunta en cada solicitud HTTPS hacia <code className="font-mono">api.cc.vants.cc</code>.
            </p>
          </div>
          <div className="space-y-1">
            <span className="text-xs font-mono font-semibold text-[#C2410C]">02 · Worker API (RS256)</span>
            <h2 className="text-sm font-semibold text-slate-900">Validación de firma y anti-cheat</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Valida <code className="font-mono">iss</code>, <code className="font-mono">aud={projectId}</code>, <code className="font-mono">exp</code> y aplica rate limiting + rango de puntaje en <code className="font-mono">/v1/score</code>.
            </p>
          </div>
          <div className="space-y-1">
            <span className="text-xs font-mono font-semibold text-[#C2410C]">03 · D1 + KV Cache</span>
            <h2 className="text-sm font-semibold text-slate-900">Persistencia SQL y Top &lt; 100 ms</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              D1 almacena <code className="font-mono">users</code>, <code className="font-mono">scores</code> y <code className="font-mono">devices</code> (FCM); KV cachea el leaderboard global por 60 s y las JWKS de Google.
            </p>
          </div>
        </div>
      </section>

      {/* Interactive Worker Endpoint & Acceptance Tester */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#C2410C]" aria-hidden="true" />
              <h2 className="text-base font-semibold text-slate-900">
                Simulador interactivo de endpoints y criterios de aceptación
              </h2>
            </div>
            <p className="text-xs text-slate-500">
              Prueba respuestas 401 sin token/expirado, sanitización de displayName, validación anti-cheat, rate limit (429) y caché KV en leaderboard.
            </p>
          </div>

          <button
            type="button"
            onClick={handleResetSim}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap self-start cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reiniciar estado D1/KV</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Request Controls */}
          <div className="lg:col-span-6 space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="sim-auth-select" className="block text-xs font-medium text-slate-600">
                Encabezado Authorization: Bearer &lt;Firebase ID Token&gt;
              </label>
              <select
                id="sim-auth-select"
                value={authState}
                onChange={(e) => setAuthState(e.target.value as SimulatedAuthState)}
                className="w-full h-9 px-3 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-orange-600"
              >
                <option value="uid_vants_1">Token RS256 válido · sub: uid_vants_1 (Sofía Vants)</option>
                <option value="uid_vants_2">Token RS256 válido · sub: uid_vants_2 (Mateo R.)</option>
                <option value="missing">Sin encabezado Authorization (espera 401)</option>
                <option value="expired">Token expirado / firma inválida (espera 401)</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => executeEndpoint('POST /v1/auth/sync', 'POST', '/v1/auth/sync')}
                className="flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg cursor-pointer"
              >
                <span className="font-mono text-slate-900">POST /v1/auth/sync</span>
                <Play className="w-3.5 h-3.5 text-[#C2410C] shrink-0" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => executeEndpoint('GET /v1/profile', 'GET', '/v1/profile')}
                className="flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg cursor-pointer"
              >
                <span className="font-mono text-slate-900">GET /v1/profile</span>
                <Play className="w-3.5 h-3.5 text-[#C2410C] shrink-0" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() =>
                  executeEndpoint(
                    'GET /v1/leaderboard?limit=50',
                    'GET',
                    '/v1/leaderboard?limit=50'
                  )
                }
                className="sm:col-span-2 flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium bg-orange-50/70 hover:bg-orange-100/70 border border-orange-200 rounded-lg cursor-pointer"
              >
                <span className="font-mono text-slate-900">
                  GET /v1/leaderboard?limit=50{' '}
                  <span className="text-slate-500">
                    ({simState.leaderboardKvCached ? 'KV HIT listo' : 'primera lectura desde D1'})
                  </span>
                </span>
                <Play className="w-3.5 h-3.5 text-[#C2410C] shrink-0" aria-hidden="true" />
              </button>
            </div>

            {/* PUT /v1/profile */}
            <div className="p-3.5 border border-slate-200 rounded-lg space-y-2">
              <label htmlFor="sim-display-name" className="block text-xs font-medium text-slate-700">
                PUT /v1/profile · displayName (prueba sanitización XSS)
              </label>
              <div className="flex gap-2">
                <input
                  id="sim-display-name"
                  type="text"
                  value={displayNameInput}
                  onChange={(e) => setDisplayNameInput(e.target.value)}
                  className="flex-1 h-9 px-3 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                />
                <button
                  type="button"
                  onClick={() =>
                    executeEndpoint('PUT /v1/profile', 'PUT', '/v1/profile', {
                      displayName: displayNameInput,
                      progress: { nivel: 8, monedas: 540 },
                    })
                  }
                  className="px-3 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap cursor-pointer"
                >
                  Guardar
                </button>
              </div>
            </div>

            {/* POST /v1/score */}
            <div className="p-3.5 border border-slate-200 rounded-lg space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="sim-score-input" className="block text-xs font-medium text-slate-700">
                  POST /v1/score · puntaje entero (0–100 000, máx. 3 envíos)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setScoreInput('999999');
                    executeEndpoint('POST /v1/score', 'POST', '/v1/score', { score: 999999 });
                  }}
                  className="text-[11px] font-medium text-amber-800 hover:underline cursor-pointer"
                >
                  Probar anti-cheat (999999)
                </button>
              </div>
              <div className="flex gap-2">
                <input
                  id="sim-score-input"
                  type="number"
                  value={scoreInput}
                  onChange={(e) => setScoreInput(e.target.value)}
                  className="flex-1 h-9 px-3 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                />
                <button
                  type="button"
                  onClick={() =>
                    executeEndpoint('POST /v1/score', 'POST', '/v1/score', {
                      score: Number(scoreInput),
                    })
                  }
                  className="px-3 py-2 text-xs font-medium text-white bg-[#C2410C] hover:bg-[#9A3412] rounded-lg whitespace-nowrap cursor-pointer"
                >
                  Enviar puntaje
                </button>
              </div>
            </div>

            {/* POST /v1/devices */}
            <div className="p-3.5 border border-slate-200 rounded-lg space-y-2">
              <label htmlFor="sim-fcm-token" className="block text-xs font-medium text-slate-700">
                POST /v1/devices · registrar token FCM del dispositivo
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <select
                  aria-label="Plataforma del token FCM"
                  value={devicePlatform}
                  onChange={(e) => setDevicePlatform(e.target.value as 'android' | 'ios')}
                  className="h-9 px-2.5 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                >
                  <option value="android">android</option>
                  <option value="ios">ios</option>
                </select>
                <input
                  id="sim-fcm-token"
                  type="text"
                  value={deviceTokenInput}
                  onChange={(e) => setDeviceTokenInput(e.target.value)}
                  className="flex-1 h-9 px-3 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                />
                <button
                  type="button"
                  onClick={() =>
                    executeEndpoint('POST /v1/devices', 'POST', '/v1/devices', {
                      token: deviceTokenInput,
                      platform: devicePlatform,
                    })
                  }
                  className="px-3 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap cursor-pointer"
                >
                  Registrar
                </button>
              </div>
            </div>
          </div>

          {/* Right: Live Response + D1/KV State */}
          <div className="lg:col-span-6 space-y-4">
            <div
              className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-2"
              data-testid="worker-sim-response"
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-mono font-semibold text-slate-900">{lastCallLabel}</span>
                <span className={`font-mono font-semibold tabular-nums ${statusTone}`}>
                  {lastResponse
                    ? `HTTP ${lastResponse.status}${lastResponse.source ? ` · ${lastResponse.source}` : ''}`
                    : 'Listo para probar'}
                </span>
              </div>
              <pre className="p-3 rounded-md bg-[#0F172A] text-slate-100 text-xs font-mono overflow-x-auto leading-relaxed">
                {lastResponse
                  ? JSON.stringify(lastResponse.body, null, 2)
                  : '// Selecciona un estado de token y ejecuta cualquier endpoint de /v1/...'}
              </pre>
            </div>

            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="p-3 rounded-lg border border-slate-200 bg-white">
                <p className="text-[11px] text-slate-500">D1 · users</p>
                <p className="text-lg font-bold font-mono tabular-nums text-slate-900">
                  {simState.users.length}
                </p>
              </div>
              <div className="p-3 rounded-lg border border-slate-200 bg-white">
                <p className="text-[11px] text-slate-500">D1 · scores</p>
                <p className="text-lg font-bold font-mono tabular-nums text-slate-900">
                  {simState.scores.length}
                </p>
              </div>
              <div className="p-3 rounded-lg border border-slate-200 bg-white">
                <p className="text-[11px] text-slate-500">D1 · devices</p>
                <p className="text-lg font-bold font-mono tabular-nums text-slate-900">
                  {simState.devices.length}
                </p>
              </div>
            </div>

            <div className="border border-slate-200 rounded-lg divide-y divide-slate-200">
              {ENDPOINTS_REFERENCE.map((ep) => (
                <div key={`${ep.method}-${ep.route}`} className="px-3.5 py-2.5 flex items-start gap-3 text-xs">
                  <span className="font-mono font-semibold text-[#C2410C] w-10 shrink-0">
                    {ep.method}
                  </span>
                  <div className="min-w-0">
                    <p className="font-mono text-slate-900 break-all">{ep.route}</p>
                    <p className="text-slate-600 mt-0.5">{ep.summary}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Deployable Cloudflare Worker Files + Live Binding Configurator */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Repositorio completo listo para desplegar en Cloudflare
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Pega opcionalmente tus IDs reales de D1 y KV abajo para inyectarlos en wrangler.toml y descargar el proyecto completo en .zip (incluye GitHub Actions CI/CD).
            </p>
          </div>

          <button
            type="button"
            onClick={handleDownloadWorkerZip}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap self-start shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Descargar Kit Worker (.zip · 8 archivos)</span>
          </button>
        </div>

        {/* Live Wrangler Resource IDs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
          <div className="space-y-1">
            <label htmlFor="wrangler-d1-prod" className="block text-[11px] font-medium text-slate-600">
              D1 Prod UUID
            </label>
            <input
              id="wrangler-d1-prod"
              type="text"
              value={d1ProdId}
              onChange={(e) => setD1ProdId(e.target.value)}
              placeholder="UUID de vants-game-db-prod"
              className="w-full h-8 px-2.5 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:border-orange-600"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="wrangler-kv-prod" className="block text-[11px] font-medium text-slate-600">
              KV Prod ID
            </label>
            <input
              id="wrangler-kv-prod"
              type="text"
              value={kvProdId}
              onChange={(e) => setKvProdId(e.target.value)}
              placeholder="ID de CACHE (prod)"
              className="w-full h-8 px-2.5 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:border-orange-600"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="wrangler-d1-dev" className="block text-[11px] font-medium text-slate-600">
              D1 Dev UUID
            </label>
            <input
              id="wrangler-d1-dev"
              type="text"
              value={d1DevId}
              onChange={(e) => setD1DevId(e.target.value)}
              placeholder="UUID de vants-game-db-dev"
              className="w-full h-8 px-2.5 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:border-orange-600"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="wrangler-kv-dev" className="block text-[11px] font-medium text-slate-600">
              KV Dev ID
            </label>
            <input
              id="wrangler-kv-dev"
              type="text"
              value={kvDevId}
              onChange={(e) => setKvDevId(e.target.value)}
              placeholder="ID de CACHE (dev)"
              className="w-full h-8 px-2.5 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:border-orange-600"
            />
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Archivos del proyecto Cloudflare Workers"
          className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3"
        >
          {(
            [
              { id: 'worker', label: 'src/index.ts' },
              { id: 'schema', label: 'migrations/0001_init.sql' },
              { id: 'wrangler', label: 'wrangler.toml' },
              { id: 'github', label: 'GitHub Actions CI/CD' },
              { id: 'package', label: 'package.json' },
              { id: 'setup', label: 'setup-cloudflare.sh' },
            ] as Array<{ id: WorkerFileTab; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={fileTab === tab.id}
              onClick={() => setFileTab(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer ${
                fileTab === tab.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <CodeBlock
          code={activeFile.code}
          filename={activeFile.filename}
          language={activeFile.language}
          onDownload={() =>
            onDownloadCode(activeFile.code, activeFile.filename.split('/').pop() || 'worker.ts')
          }
          downloadLabel={`Descargar ${activeFile.filename.split('/').pop()}`}
        />
      </section>

      {/* Free Plan Limits Reference */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">
            Límites del plan Free de Cloudflare y punto de escalado
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Si el volumen de jugadores crece, el primer cuello de botella será el límite de 10 ms de CPU por invocación y las 1 000 escrituras diarias de KV.
          </p>
        </div>
        <div className="divide-y divide-slate-200">
          {FREE_PLAN_LIMITS.map((row) => (
            <div
              key={row.service}
              className="px-6 py-3.5 grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-4 text-sm"
            >
              <div className="md:col-span-2 font-semibold text-slate-900">{row.service}</div>
              <div className="md:col-span-5 font-mono text-xs text-slate-800 md:self-center">
                {row.quota}
              </div>
              <div className="md:col-span-5 text-xs text-slate-600 md:self-center">{row.note}</div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
