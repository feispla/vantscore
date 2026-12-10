import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Film,
  Play,
  SkipForward,
  XCircle,
} from 'lucide-react';
import {
  buildClipPublisherZipEntries,
  DEFAULT_CLIP_PUBLISHER_CONFIG,
  generateBanterDesktopMainPatchJs,
  generateBanterPreloadPatchJs,
  generateBanterUiPublishSnippetTsx,
  generateClipPublisherReadmeMd,
  generateTiktokUploaderPy,
  generateVantsClipperPatchPy,
  simulateClipPipeline,
  type ClipPublisherConfig,
  type TiktokPrivacy,
  type YoutubePrivacy,
} from '../utils/clipPublisherKitGenerator';
import { triggerZipDownload } from '../utils/zipBuilder';
import { CodeBlock } from './CodeBlock';

interface ClipPublisherViewProps {
  onDownloadCode: (code: string, filename: string) => void;
}

type ClipFileTab =
  | 'tiktok'
  | 'clipperPatch'
  | 'banterMain'
  | 'banterPreload'
  | 'banterUi'
  | 'readme';

export function ClipPublisherView({ onDownloadCode }: ClipPublisherViewProps) {
  const [config, setConfig] = useState<ClipPublisherConfig>(DEFAULT_CLIP_PUBLISHER_CONFIG);
  const [activeTab, setActiveTab] = useState<ClipFileTab>('tiktok');

  // Interactive Pipeline Simulator state
  const [simGame, setSimGame] = useState('VALORANT');
  const [simFile, setSimFile] = useState('ace_ascent_01.mp4');
  const [simFfmpeg, setSimFfmpeg] = useState(true);
  const [simYtSecret, setSimYtSecret] = useState(true);
  const [simTtSecret, setSimTtSecret] = useState(true);
  const [simQuota, setSimQuota] = useState(true);
  const [simRunCount, setSimRunCount] = useState(1);

  const simResult = useMemo(
    () =>
      simulateClipPipeline({
        game: simGame,
        filename: simFile,
        config,
        ffmpegInstalled: simFfmpeg,
        hasYoutubeSecret: simYtSecret,
        hasTiktokSecret: simTtSecret,
        hasDailyQuota: simQuota,
      }),
    [simGame, simFile, config, simFfmpeg, simYtSecret, simTtSecret, simQuota, simRunCount]
  );

  const activeFile = useMemo(() => {
    switch (activeTab) {
      case 'clipperPatch':
        return {
          filename: 'VANTS-Clipper/vants_clipper_patch.py',
          downloadName: 'vants_clipper_patch.py',
          language: 'python',
          code: generateVantsClipperPatchPy(config),
          note: 'Conecta subir_tiktok_video() justo después de subir_youtube_short() en procesar_clip() y añade --publicar-archivo para VANTS PC.',
        };
      case 'banterMain':
        return {
          filename: 'VANTS-desktop/apps/desktop/main-publish-patch.js',
          downloadName: 'main-publish-patch.js',
          language: 'javascript',
          code: generateBanterDesktopMainPatchJs(),
          note: 'Valida que el archivo pertenezca a las carpetas permitidas y ejecuta VANTS-Clipper con spawn(..., { shell: false }).',
        };
      case 'banterPreload':
        return {
          filename: 'VANTS-desktop/apps/desktop/preload-publish-patch.js',
          downloadName: 'preload-publish-patch.js',
          language: 'javascript',
          code: generateBanterPreloadPatchJs(),
          note: 'Expone publishClip() y setAutoPublish() en window.vantsDesktop manteniendo contextIsolation seguro.',
        };
      case 'banterUi':
        return {
          filename: 'VANTS-desktop/apps/web/src/App-publish-snippet.tsx',
          downloadName: 'App-publish-snippet.tsx',
          language: 'tsx',
          code: generateBanterUiPublishSnippetTsx(),
          note: 'Agrega el botón "Publicar en YT + TikTok" en tus tarjetas de clips locales y el interruptor de auto-publicación.',
        };
      case 'readme':
        return {
          filename: 'README-INTEGRACION.md',
          downloadName: 'README-INTEGRACION.md',
          language: 'markdown',
          code: generateClipPublisherReadmeMd(config),
          note: 'Guía rápida de variables de entorno, Redirect URI de TikTok Login Kit y política SELF_ONLY previa a auditoría.',
        };
      case 'tiktok':
      default:
        return {
          filename: 'VANTS-Clipper/tiktok_uploader.py',
          downloadName: 'tiktok_uploader.py',
          language: 'python',
          code: generateTiktokUploaderPy(config),
          note: 'Implementación completa OAuth 2.0 + PKCE (puerto localhost) y TikTok Content Posting API v2 (FILE_UPLOAD por chunks).',
        };
    }
  }, [activeTab, config]);

  function handleDownloadZip() {
    triggerZipDownload(
      buildClipPublisherZipEntries(config),
      'vants-clipper-youtube-tiktok-kit.zip'
    );
  }

  return (
    <div className="space-y-8">
      {/* Header & Real Audit Matrix */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-5">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
              <span>VANTSGAMES/VANTS-desktop</span>
              <span aria-hidden="true">+</span>
              <span>VANTSGAMES/VANTS-Clipper</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-slate-700">YouTube Shorts + TikTok</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Publicación automática de clips (YouTube Shorts + TikTok)
            </h1>
            <p className="text-[15px] text-slate-600 leading-relaxed">
              Auditoría real de tus repositorios <code className="px-1.5 py-0.5 text-xs font-mono bg-slate-100 text-slate-800 rounded">VANTS-desktop</code> y{' '}
              <code className="px-1.5 py-0.5 text-xs font-mono bg-slate-100 text-slate-800 rounded">VANTS-Clipper</code>, más el módulo completo que faltaba para publicar en TikTok (Content Posting API v2) y disparar la subida desde tu app PC <code className="px-1.5 py-0.5 text-xs font-mono bg-slate-100 text-slate-800 rounded">VANTS.exe</code>.
            </p>
          </div>

          <button
            type="button"
            onClick={handleDownloadZip}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#C2410C] hover:bg-[#9A3412] rounded-lg transition-colors whitespace-nowrap shrink-0 self-start cursor-pointer"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>Descargar Kit Clips YT + TikTok (.zip)</span>
          </button>
        </div>

        {/* Real Audit Status Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-4 border-t border-slate-200">
          <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
              <span>YouTube Shorts en VANTS-Clipper</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Ya implementado en <code className="font-mono">vants_clipper.py</code> (<code className="font-mono">subir_youtube_short</code> + FFmpeg 9:16 + SEO <code className="font-mono">int.vants.cc</code> + Discord <code className="font-mono">bot.vants.cc</code>). Solo requiere tu <code className="font-mono">yt_client_secret.json</code>.
            </p>
          </div>

          <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
              <span>TikTok faltaba en vants_clipper.py</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Estaba en <code className="font-mono">config.json</code> y <code className="font-mono">TIKTOK_SETUP.md</code>, pero no existía el código de subida. El archivo <code className="font-mono">tiktok_uploader.py</code> de abajo lo completa con OAuth PKCE + API v2.
            </p>
          </div>

          <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
              <span>VANTS PC (VANTS.exe) solo listaba clips</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Solo escaneaba y abría archivos locales. Los parches IPC (<code className="font-mono">main.js</code> / <code className="font-mono">preload.js</code> / <code className="font-mono">App.tsx</code>) conectan <code className="font-mono">VANTS.exe</code> con <code className="font-mono">VANTS-Clipper</code> para subir con 1 clic o en automático.
            </p>
          </div>
        </div>
      </section>

      {/* Live Configuration + Code Kit */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-slate-900">
              Parches listos para VANTS-Clipper y VANTS-desktop (6 archivos)
            </h2>
            <p className="text-xs text-slate-500">
              Ajusta privacidad y puerto OAuth abajo: el código de los 6 archivos y el paquete <code className="font-mono">.zip</code> se actualizan al instante.
            </p>
          </div>
        </div>

        {/* Live Config Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-4 rounded-lg bg-slate-50 border border-slate-200">
          <div className="space-y-1">
            <label htmlFor="yt-privacy-select" className="block text-xs font-medium text-slate-700">
              Privacidad YouTube Shorts
            </label>
            <select
              id="yt-privacy-select"
              value={config.youtubePrivacy}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, youtubePrivacy: e.target.value as YoutubePrivacy }))
              }
              className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900"
            >
              <option value="public">public (Público)</option>
              <option value="unlisted">unlisted (Oculto)</option>
              <option value="private">private (Privado)</option>
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="tt-privacy-select" className="block text-xs font-medium text-slate-700">
              Privacidad TikTok API v2
            </label>
            <select
              id="tt-privacy-select"
              value={config.tiktokPrivacy}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, tiktokPrivacy: e.target.value as TiktokPrivacy }))
              }
              className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900"
            >
              <option value="SELF_ONLY">SELF_ONLY (Borrador / Sin auditoría)</option>
              <option value="MUTUAL_FOLLOW_FRIENDS">MUTUAL_FOLLOW_FRIENDS</option>
              <option value="PUBLIC_TO_EVERYONE">PUBLIC_TO_EVERYONE (App aprobada)</option>
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="tt-port-input" className="block text-xs font-medium text-slate-700">
              Puerto OAuth TikTok (Redirect URI)
            </label>
            <input
              id="tt-port-input"
              type="number"
              min={1024}
              max={65535}
              value={config.tiktokRedirectPort}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  tiktokRedirectPort: Number(e.target.value) || 8777,
                }))
              }
              className="w-full px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900"
            />
          </div>

          <div className="flex flex-col justify-center gap-2 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={config.autoPublishOnCapture}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, autoPublishOnCapture: e.target.checked }))
                }
                className="rounded border-slate-300"
              />
              <span>Auto-publicar al capturar (5s)</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={config.notifyDiscord}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, notifyDiscord: e.target.checked }))
                }
                className="rounded border-slate-300"
              />
              <span>Notificar Discord (bot.vants.cc)</span>
            </label>
          </div>
        </div>

        {/* File Tabs */}
        <div
          role="tablist"
          aria-label="Archivos del kit de publicación de clips"
          className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3"
        >
          {(
            [
              { id: 'tiktok', label: '1. tiktok_uploader.py' },
              { id: 'clipperPatch', label: '2. vants_clipper_patch.py' },
              { id: 'banterMain', label: '3. VANTS-desktop/main.js' },
              { id: 'banterPreload', label: '4. VANTS-desktop/preload.js' },
              { id: 'banterUi', label: '5. VANTS-desktop/App.tsx' },
              { id: 'readme', label: '6. README-INTEGRACION.md' },
            ] as Array<{ id: ClipFileTab; label: string }>
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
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
          code={activeFile.code}
          filename={activeFile.filename}
          language={activeFile.language}
          onDownload={() => onDownloadCode(activeFile.code, activeFile.downloadName)}
          downloadLabel={`Descargar ${activeFile.downloadName}`}
        />

        <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 leading-relaxed">
          <strong className="font-semibold text-slate-900">Nota técnica:</strong> {activeFile.note}
        </p>
      </section>

      {/* Interactive Clip Pipeline Simulator */}
      <section
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
        data-testid="clip-pipeline-simulator"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Film className="w-4 h-4 text-[#C2410C] shrink-0" aria-hidden="true" />
              <h2 className="text-lg font-semibold text-slate-900">
                Simulador del flujo de captura y publicación
              </h2>
            </div>
            <p className="text-xs text-slate-500">
              Prueba qué pasa cuando Razer Cortex guarda un clip según tus credenciales, FFmpeg y cuota diaria.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setSimRunCount((n) => n + 1)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap self-start cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Simular captura de clip</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-5 space-y-3 border border-slate-200 rounded-lg p-4 bg-slate-50/60">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label htmlFor="sim-game-select" className="block text-xs font-medium text-slate-700">
                  Juego
                </label>
                <select
                  id="sim-game-select"
                  value={simGame}
                  onChange={(e) => setSimGame(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-900"
                >
                  <option value="VALORANT">VALORANT</option>
                  <option value="CS2">CS2</option>
                  <option value="Fortnite">Fortnite</option>
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="sim-file-input" className="block text-xs font-medium text-slate-700">
                  Archivo capturado
                </label>
                <input
                  id="sim-file-input"
                  type="text"
                  value={simFile}
                  onChange={(e) => setSimFile(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900"
                />
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-200">
              <p className="text-xs font-semibold text-slate-800">Condiciones de tu PC / cuentas</p>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={simFfmpeg}
                  onChange={(e) => setSimFfmpeg(e.target.checked)}
                />
                <span>FFmpeg instalado en PATH</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={simYtSecret}
                  onChange={(e) => setSimYtSecret(e.target.checked)}
                />
                <span>yt_client_secret.json presente (YouTube)</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={simTtSecret}
                  onChange={(e) => setSimTtSecret(e.target.checked)}
                />
                <span>TIKTOK_CLIENT_KEY + SECRET definidos</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={simQuota}
                  onChange={(e) => setSimQuota(e.target.checked)}
                />
                <span>Cuota diaria de Shorts disponible (int.vants.cc)</span>
              </label>
            </div>
          </div>

          <div className="lg:col-span-7 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900">
                Resultado de ejecución #{simRunCount}
              </span>
              <span
                className={`font-mono font-semibold ${
                  simResult.overall === 'published'
                    ? 'text-emerald-700'
                    : simResult.overall === 'blocked'
                      ? 'text-red-700'
                      : 'text-amber-700'
                }`}
              >
                {simResult.overall === 'published'
                  ? 'PUBLICADO'
                  : simResult.overall === 'blocked'
                    ? 'BLOQUEADO'
                    : 'SOLO GUARDADO 9:16 LOCAL'}
              </span>
            </div>

            <ol className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
              {simResult.steps.map((step) => (
                <li key={step.id} className="p-3 bg-white flex items-start gap-2.5 text-xs">
                  {step.status === 'ok' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : step.status === 'error' ? (
                    <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <SkipForward className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <div className="space-y-0.5 min-w-0">
                    <p className="font-semibold text-slate-900">{step.stage}</p>
                    <p className="text-slate-600 font-mono break-all">{step.detail}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>
    </div>
  );
}
