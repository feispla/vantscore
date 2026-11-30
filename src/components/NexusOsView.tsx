import { useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Download,
  Globe,
  Layers,
  Loader2,
  Play,
  Send,
  ShieldAlert,
  Terminal,
  Webhook,
  XCircle,
} from 'lucide-react';
import {
  buildNexusOsZipEntries,
  calculateSponsorRoi,
  DEFAULT_NEXUS_REPO_CONFIG,
  fetchPlayerTelemetry,
  generateNexusAgentsCorePy,
  generateNexusEnvExample,
  generateNexusMainPy,
  generateNexusReadmeMd,
  generateNexusRequirementsTxt,
  generateNexusSchemasPy,
  generateNexusToolsPy,
  NEXUS_ARCHITECTURE_LAYERS,
  NEXUS_ASCII_DIAGRAM,
  NEXUS_DISPATCH_PRESETS,
  NEXUS_SCALE_PILLARS,
  NEXUS_TECH_STACK,
  type HumanApprovalGuardrail,
  type NexusAgentDomain,
  type NexusRepoConfig,
} from '../utils/nexusOrchestratorKit';
import { triggerZipDownload } from '../utils/zipBuilder';
import { CodeBlock } from './CodeBlock';
import { MarkdownView } from './MarkdownView';

interface NexusOsViewProps {
  onDownloadCode: (code: string, filename: string) => void;
}

type RepoFileTab =
  | 'main'
  | 'core'
  | 'schemas'
  | 'tools'
  | 'requirements'
  | 'env'
  | 'readme';

type ConsoleMode = 'dispatch' | 'webhook';

type ApprovalStatus = 'pending' | 'approved' | 'rejected';

interface ApprovalQueueItem {
  id: string;
  domain: NexusAgentDomain;
  agentLabel: string;
  organizationId: string;
  priority: number;
  proposedAction: string;
  reason: string;
  riskLevel: 'alta' | 'media' | 'baja';
  timestamp: string;
  status: ApprovalStatus;
}

interface LiveDispatchResponse {
  organization_id: string;
  result: {
    routed_to: NexusAgentDomain;
    agent_label: string;
    priority: number;
    routing_reason: string;
    response: string;
    tool_trace: Array<{
      name: string;
      args: Record<string, unknown>;
      result: unknown;
      cacheHit?: boolean;
      ttlRemainingSec?: number;
    }>;
    guardrail: HumanApprovalGuardrail;
    telemetry: {
      routerMs: number;
      agentMs: number;
      totalMs: number;
      routerTokens: number | null;
      agentTokens: number | null;
    };
  };
}

const DOMAIN_LABELS: Record<NexusAgentDomain, string> = {
  scouting: 'ScoutAgent · Scouting',
  sponsorship: 'SponsorAgent · Patrocinios',
  community: 'CommunityAgent · Comunidad',
};

const INITIAL_APPROVAL_QUEUE: ApprovalQueueItem[] = [
  {
    id: 'hitl-seed-1',
    domain: 'scouting',
    agentLabel: 'ScoutAgent',
    organizationId: 'global_esports_hq',
    priority: 4,
    proposedAction: 'Enviar oferta de prueba para Academia VCT a ViperX#LATAM (ACS 258.4, WR 64.5%).',
    reason: 'Involucra compromiso deportivo y contractual de jugador.',
    riskLevel: 'alta',
    timestamp: 'Hoy · 19:40',
    status: 'pending',
  },
];

export function NexusOsView({ onDownloadCode }: NexusOsViewProps) {
  // Architecture layer selection & ASCII topology toggle
  const [selectedLayerId, setSelectedLayerId] = useState<string>('layer2');
  const [showAsciiMap, setShowAsciiMap] = useState(false);

  // Live Multi-Agent Console state
  const [consoleMode, setConsoleMode] = useState<ConsoleMode>('dispatch');
  const [orgId, setOrgId] = useState('global_esports_hq');
  const [userRole, setUserRole] = useState('head_coach');
  const [prompt, setPrompt] = useState(NEXUS_DISPATCH_PRESETS[0].prompt);
  const [contextData, setContextData] = useState<Record<string, string | number>>(
    NEXUS_DISPATCH_PRESETS[0].contextData
  );

  // Webhook mode state
  const [whGame, setWhGame] = useState('Valorant');
  const [whMvpTag, setWhMvpTag] = useState('ViperX#LATAM');
  const [whRegion, setWhRegion] = useState('LATAM');
  const [whTournament, setWhTournament] = useState('VCT Challengers LATAM');
  const [whScore, setWhScore] = useState('2-0');

  // Execution state
  const [running, setRunning] = useState(false);
  const [dispatchError, setDispatchError] = useState<string | null>(null);
  const [liveResult, setLiveResult] = useState<LiveDispatchResponse | null>(null);

  // Human-in-the-Loop approval queue state
  const [approvalQueue, setApprovalQueue] = useState<ApprovalQueueItem[]>(INITIAL_APPROVAL_QUEUE);
  const [approvalFilter, setApprovalFilter] = useState<'all' | 'pending' | 'resolved'>('all');

  // Deterministic Esports Tools Sandbox state
  const [roiBrand, setRoiBrand] = useState('HyperGear Energy');
  const [roiSeconds, setRoiSeconds] = useState(420);
  const [roiViewers, setRoiViewers] = useState(85000);
  const [roiCpm, setRoiCpm] = useState(18);

  const [telemetryTag, setTelemetryTag] = useState('ViperX#LATAM');
  const [telemetryGame, setTelemetryGame] = useState('Valorant');
  const [telemetryRegion, setTelemetryRegion] = useState('LATAM');

  // Python Repository Generator config & file tabs
  const [repoConfig, setRepoConfig] = useState<NexusRepoConfig>(DEFAULT_NEXUS_REPO_CONFIG);
  const [activeRepoTab, setActiveRepoTab] = useState<RepoFileTab>('core');

  const activeLayer = useMemo(
    () => NEXUS_ARCHITECTURE_LAYERS.find((l) => l.id === selectedLayerId) ?? NEXUS_ARCHITECTURE_LAYERS[0],
    [selectedLayerId]
  );

  const liveRoiCalc = useMemo(
    () =>
      calculateSponsorRoi({
        brandName: roiBrand,
        logoScreenSeconds: roiSeconds,
        avgConcurrentViewers: roiViewers,
        cpmUsd: roiCpm,
      }),
    [roiBrand, roiSeconds, roiViewers, roiCpm]
  );

  const liveTelemetryLookup = useMemo(
    () => fetchPlayerTelemetry(telemetryTag, telemetryGame, telemetryRegion),
    [telemetryTag, telemetryGame, telemetryRegion]
  );

  const filteredApprovals = useMemo(() => {
    if (approvalFilter === 'pending') {
      return approvalQueue.filter((item) => item.status === 'pending');
    }
    if (approvalFilter === 'resolved') {
      return approvalQueue.filter((item) => item.status !== 'pending');
    }
    return approvalQueue;
  }, [approvalQueue, approvalFilter]);

  const pendingApprovalsCount = useMemo(
    () => approvalQueue.filter((item) => item.status === 'pending').length,
    [approvalQueue]
  );

  const activeRepoFile = useMemo(() => {
    switch (activeRepoTab) {
      case 'main':
        return {
          filename: 'nexus_os/main.py',
          downloadName: 'main.py',
          language: 'python',
          code: generateNexusMainPy(repoConfig),
          note: 'Puerta de enlace FastAPI con /v1/dispatch para órdenes operativas y /webhooks/match-finished para eventos automáticos post-partida.',
        };
      case 'schemas':
        return {
          filename: 'nexus_os/models/schemas.py',
          downloadName: 'schemas.py',
          language: 'python',
          code: generateNexusSchemasPy(),
          note: 'Contratos Pydantic v2 estrictos (AgentDomain, OrchestratorDecision, ScoutingReport y TaskRequest) para evitar alucinaciones de formato.',
        };
      case 'tools':
        return {
          filename: 'nexus_os/tools/esports_tools.py',
          downloadName: 'esports_tools.py',
          language: 'python',
          code: generateNexusToolsPy(repoConfig),
          note: 'Conectores desacoplados para Riot/Steam/GRID, cálculo EMV por bloques de 30s y publicación en Discord con fallback simulado.',
        };
      case 'requirements':
        return {
          filename: 'nexus_os/requirements.txt',
          downloadName: 'requirements.txt',
          language: 'text',
          code: generateNexusRequirementsTxt(),
          note: 'Dependencias mínimas de producción: FastAPI, Uvicorn, Pydantic v2, Google GenAI SDK oficial, python-dotenv y HTTPX.',
        };
      case 'env':
        return {
          filename: 'nexus_os/.env.example',
          downloadName: '.env.example',
          language: 'bash',
          code: generateNexusEnvExample(repoConfig),
          note: 'Plantilla sin secretos. Copia a .env en tu servidor y configura GEMINI_API_KEY, RIOT_API_KEY y DISCORD_WEBHOOK_URL.',
        };
      case 'readme':
        return {
          filename: 'nexus_os/README.md',
          downloadName: 'README.md',
          language: 'markdown',
          code: generateNexusReadmeMd(repoConfig),
          note: 'Instrucciones de arranque con uvicorn, comando curl de prueba para /v1/dispatch y guía de despliegue global.',
        };
      case 'core':
      default:
        return {
          filename: 'nexus_os/agents/core.py',
          downloadName: 'core.py',
          language: 'python',
          code: generateNexusAgentsCorePy(repoConfig),
          note: 'Enrutador NexusOrchestrator con temperatura 0.0 y agentes especialistas aislados bajo el principio de mínimo privilegio.',
        };
    }
  }, [activeRepoTab, repoConfig]);

  function handleApplyPreset(presetId: string) {
    const preset = NEXUS_DISPATCH_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setConsoleMode('dispatch');
    setOrgId(preset.organizationId);
    setUserRole(preset.userRole);
    setPrompt(preset.prompt);
    setContextData(preset.contextData);
    setDispatchError(null);
  }

  function handleDownloadZip() {
    triggerZipDownload(
      buildNexusOsZipEntries(repoConfig),
      'nexus-os-esports-ai-core.zip'
    );
  }

  async function handleRunLiveOrchestrator(event: React.FormEvent) {
    event.preventDefault();
    setDispatchError(null);

    if (consoleMode === 'dispatch' && !prompt.trim()) {
      setDispatchError('Escribe una orden operativa antes de despachar.');
      return;
    }
    if (consoleMode === 'webhook' && !whMvpTag.trim()) {
      setDispatchError('Indica el tag del jugador MVP antes de disparar el webhook.');
      return;
    }

    setRunning(true);
    try {
      const endpoint =
        consoleMode === 'dispatch'
          ? '/api/nexus/dispatch'
          : '/api/nexus/webhooks/match-finished';

      const body =
        consoleMode === 'dispatch'
          ? {
              organization_id: orgId.trim() || 'global_esports_hq',
              user_role: userRole,
              prompt: prompt.trim(),
              context_data: contextData,
            }
          : {
              game: whGame.trim() || 'Valorant',
              mvp_tag: whMvpTag.trim(),
              region: whRegion.trim() || 'LATAM',
              tournament: whTournament.trim(),
              score: whScore.trim(),
            };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      const data = await res.json();
      if (!res.ok) {
        setDispatchError(data?.message || 'No se pudo completar la orquestación.');
        return;
      }

      const typed = data as LiveDispatchResponse;
      setLiveResult(typed);

      if (typed.result.guardrail.required) {
        const timeStr = new Date().toLocaleTimeString('es-419', {
          hour: '2-digit',
          minute: '2-digit',
        });
        const newItem: ApprovalQueueItem = {
          id: `hitl-${Date.now()}`,
          domain: typed.result.routed_to,
          agentLabel: typed.result.agent_label,
          organizationId: typed.organization_id,
          priority: typed.result.priority,
          proposedAction: typed.result.guardrail.proposedAction,
          reason: typed.result.guardrail.reason,
          riskLevel: typed.result.guardrail.riskLevel,
          timestamp: `Hoy · ${timeStr}`,
          status: 'pending',
        };
        setApprovalQueue((prev) => [newItem, ...prev]);
      }
    } catch {
      setDispatchError('Error de red al conectar con el servidor de NexusOS.');
    } finally {
      setRunning(false);
    }
  }

  function handleResolveApproval(itemId: string, decision: 'approved' | 'rejected') {
    setApprovalQueue((prev) =>
      prev.map((item) => (item.id === itemId ? { ...item, status: decision } : item))
    );
  }

  return (
    <div className="space-y-8">
      {/* 1. Header & 4-Layer Decoupled Architecture Explorer */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-5">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
              <span>nexus_os/</span>
              <span aria-hidden="true">·</span>
              <span>FastAPI + Google GenAI SDK</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-slate-700">4 capas desacopladas</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              NexusOS — Esports AI Core
            </h1>
            <p className="text-[15px] text-slate-600 leading-relaxed">
              Arquitectura multi-agente para escalar operaciones de esports desde un equipo hasta cientos de torneos simultáneos: enrutamiento estructurado, agentes con mínimo privilegio, control Human-in-the-Loop y repositorio Python listo para ejecutar.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0 self-start">
            <button
              type="button"
              onClick={() => setShowAsciiMap((v) => !v)}
              aria-expanded={showAsciiMap}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Layers className="w-4 h-4" aria-hidden="true" />
              <span>{showAsciiMap ? 'Ocultar diagrama ASCII' : 'Ver diagrama ASCII'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadZip}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#C2410C] hover:bg-[#9A3412] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>Descargar nexus_os (.zip)</span>
            </button>
          </div>
        </div>

        {/* Interactive 4-Layer Strip */}
        <div className="space-y-4 pt-4 border-t border-slate-200">
          <div
            role="tablist"
            aria-label="Capas de arquitectura de NexusOS"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5"
          >
            {NEXUS_ARCHITECTURE_LAYERS.map((layer) => {
              const active = layer.id === selectedLayerId;
              return (
                <button
                  key={layer.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedLayerId(layer.id)}
                  className={`text-left p-3.5 rounded-lg border transition-colors cursor-pointer ${
                    active
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-slate-50/70 text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums">
                    <span className={active ? 'text-orange-300' : 'text-[#C2410C]'}>
                      {layer.stepNumber}
                    </span>
                    <span className={active ? 'text-slate-400' : 'text-slate-500'}>
                      {layer.components.length} módulos
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs font-semibold leading-snug">{layer.name}</p>
                  <p className={`mt-1 text-xs leading-snug ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                    {layer.shortRole}
                  </p>
                </button>
              );
            })}
          </div>

          <div
            data-testid="nexus-layer-detail"
            className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
          >
            <div className="space-y-1.5 max-w-3xl">
              <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                <span className="font-semibold text-slate-900">{activeLayer.name}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-[#C2410C]">{activeLayer.throughputTarget}</span>
              </div>
              <p className="text-sm text-slate-700 leading-relaxed">{activeLayer.responsibility}</p>
              <p className="text-xs font-mono text-slate-600">
                Componentes: {activeLayer.components.join('  |  ')}
              </p>
            </div>
          </div>

          {showAsciiMap && (
            <CodeBlock
              code={NEXUS_ASCII_DIAGRAM}
              filename="arquitectura-nexus-os.txt"
              language="plaintext"
              showLineNumbers={false}
            />
          )}
        </div>
      </section>

      {/* 2. Live Multi-Agent Orchestrator Console */}
      <section
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
        data-testid="nexus-live-orchestrator"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-[#C2410C] shrink-0" aria-hidden="true" />
              <h2 className="text-lg font-semibold text-slate-900">
                Consola en vivo de NexusOrchestrator
              </h2>
            </div>
            <p className="text-xs text-slate-500">
              Ejecuta el flujo real en dos pasos con Gemini en servidor: clasificación estructurada (OrchestratorDecision) + agente especialista con herramienta exclusiva.
            </p>
          </div>

          {/* Mode Toggle */}
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
            <button
              type="button"
              onClick={() => {
                setConsoleMode('dispatch');
                setDispatchError(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                consoleMode === 'dispatch'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              POST /v1/dispatch
            </button>
            <button
              type="button"
              onClick={() => {
                setConsoleMode('webhook');
                setDispatchError(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                consoleMode === 'webhook'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Webhook className="w-3.5 h-3.5" aria-hidden="true" />
              <span>/webhooks/match-finished</span>
            </button>
          </div>
        </div>

        {/* Scenario Presets */}
        {consoleMode === 'dispatch' && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500">Escenarios rápidos:</span>
            {NEXUS_DISPATCH_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleApplyPreset(preset.id)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Request Form */}
          <form
            onSubmit={handleRunLiveOrchestrator}
            className="lg:col-span-5 space-y-4 p-4 rounded-lg border border-slate-200 bg-slate-50/60"
          >
            {consoleMode === 'dispatch' ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="nexus-org-id" className="block text-xs font-medium text-slate-700">
                      organization_id
                    </label>
                    <input
                      id="nexus-org-id"
                      type="text"
                      value={orgId}
                      onChange={(e) => setOrgId(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="nexus-user-role" className="block text-xs font-medium text-slate-700">
                      user_role
                    </label>
                    <select
                      id="nexus-user-role"
                      value={userRole}
                      onChange={(e) => setUserRole(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900"
                    >
                      <option value="head_coach">head_coach</option>
                      <option value="cmo">cmo</option>
                      <option value="community_manager">community_manager</option>
                      <option value="gm_esports">gm_esports</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="nexus-prompt" className="block text-xs font-medium text-slate-700">
                    Orden operativa (prompt)
                  </label>
                  <textarea
                    id="nexus-prompt"
                    rows={4}
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder="Ej.: Analiza el perfil de ViperX#LATAM en Valorant y dime si debemos ficharlo para la academia."
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md text-slate-900 leading-relaxed resize-y"
                  />
                </div>
              </>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="wh-game" className="block text-xs font-medium text-slate-700">
                      game
                    </label>
                    <select
                      id="wh-game"
                      value={whGame}
                      onChange={(e) => setWhGame(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900"
                    >
                      <option value="Valorant">Valorant</option>
                      <option value="League of Legends">League of Legends</option>
                      <option value="Counter-Strike 2">Counter-Strike 2</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="wh-region" className="block text-xs font-medium text-slate-700">
                      region
                    </label>
                    <input
                      id="wh-region"
                      type="text"
                      value={whRegion}
                      onChange={(e) => setWhRegion(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="wh-mvp-tag" className="block text-xs font-medium text-slate-700">
                      mvp_tag
                    </label>
                    <input
                      id="wh-mvp-tag"
                      type="text"
                      value={whMvpTag}
                      onChange={(e) => setWhMvpTag(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="wh-score" className="block text-xs font-medium text-slate-700">
                      score
                    </label>
                    <input
                      id="wh-score"
                      type="text"
                      value={whScore}
                      onChange={(e) => setWhScore(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="wh-tournament" className="block text-xs font-medium text-slate-700">
                    tournament
                  </label>
                  <input
                    id="wh-tournament"
                    type="text"
                    value={whTournament}
                    onChange={(e) => setWhTournament(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900"
                  />
                </div>
              </>
            )}

            {dispatchError && (
              <div
                role="alert"
                className="flex items-start gap-2 p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
                <span>{dispatchError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={running}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              {running ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Orquestando agente...</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" aria-hidden="true" />
                  <span>
                    {consoleMode === 'dispatch' ? 'Despachar orden' : 'Disparar webhook post-partida'}
                  </span>
                </>
              )}
            </button>
          </form>

          {/* Orchestration Output Panel */}
          <div className="lg:col-span-7 space-y-4">
            {!liveResult && !running && (
              <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/50 p-6 space-y-2">
                <p className="text-sm font-semibold text-slate-900">
                  Listo para enrutar tu primera orden operativa
                </p>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Elige uno de los escenarios de arriba o escribe tu propia solicitud. NexusOrchestrator clasificará el dominio (<code className="font-mono">scouting</code>, <code className="font-mono">sponsorship</code> o <code className="font-mono">community</code>), ejecutará la herramienta exclusiva del agente y evaluará el guardrail Human-in-the-Loop.
                </p>
              </div>
            )}

            {running && (
              <div
                aria-live="polite"
                className="rounded-lg border border-slate-200 bg-slate-50 p-6 space-y-3"
              >
                <div className="flex items-center gap-2 text-sm font-medium text-slate-800">
                  <Loader2 className="w-4 h-4 animate-spin text-[#C2410C]" aria-hidden="true" />
                  <span>Paso 1/2: Clasificando intención y delegando al agente especialista...</span>
                </div>
                <div className="h-3 bg-slate-200 rounded w-3/4" />
                <div className="h-3 bg-slate-200 rounded w-1/2" />
              </div>
            )}

            {liveResult && !running && (
              <div className="space-y-4" data-testid="nexus-dispatch-output">
                {/* Decision Telemetry Summary */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 rounded-lg border border-slate-200 bg-slate-50/70">
                  <div>
                    <p className="text-xs text-slate-500">Agente asignado</p>
                    <p className="mt-0.5 text-sm font-semibold text-slate-900">
                      {liveResult.result.agent_label}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Prioridad</p>
                    <p className="mt-0.5 text-sm font-mono font-semibold text-slate-900 tabular-nums">
                      P{liveResult.result.priority} / 5
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Latencia router / total</p>
                    <p className="mt-0.5 text-sm font-mono font-semibold text-slate-900 tabular-nums">
                      {liveResult.result.telemetry.routerMs} ms / {liveResult.result.telemetry.totalMs} ms
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Guardrail HITL</p>
                    <p
                      className={`mt-0.5 text-sm font-semibold ${
                        liveResult.result.guardrail.required
                          ? 'text-amber-700'
                          : 'text-emerald-700'
                      }`}
                    >
                      {liveResult.result.guardrail.required ? 'En cola humana' : 'Solo lectura'}
                    </p>
                  </div>
                </div>

                {/* Routing Reason */}
                <div className="text-xs text-slate-600 px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <strong className="font-semibold text-slate-900">Motivo técnico:</strong>{' '}
                  {liveResult.result.routing_reason}
                </div>

                {/* Executed Tool Trace */}
                {liveResult.result.tool_trace.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-slate-900">
                      Traza de herramienta ejecutada (principio de mínimo privilegio)
                    </p>
                    {liveResult.result.tool_trace.map((trace, idx) => (
                      <div
                        key={`${trace.name}-${idx}`}
                        className="rounded-lg border border-slate-200 bg-[#0F172A] text-slate-100 p-3.5 text-xs font-mono space-y-1.5 overflow-x-auto"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-slate-300">
                          <span className="text-amber-300 font-semibold">{trace.name}()</span>
                          {typeof trace.cacheHit === 'boolean' && (
                            <span className="text-emerald-300 tabular-nums">
                              {trace.cacheHit
                                ? `Caché Redis HIT (TTL ${trace.ttlRemainingSec}s)`
                                : `Caché MISS -> guardado (TTL ${trace.ttlRemainingSec}s)`}
                            </span>
                          )}
                        </div>
                        <pre className="m-0 text-slate-200 whitespace-pre-wrap">
                          {JSON.stringify({ args: trace.args, result: trace.result }, null, 2)}
                        </pre>
                      </div>
                    ))}
                  </div>
                )}

                {/* Specialist Markdown Report */}
                <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-2">
                  <p className="text-xs font-semibold text-slate-500">
                    Salida ejecutiva · {DOMAIN_LABELS[liveResult.result.routed_to]}
                  </p>
                  <MarkdownView content={liveResult.result.response} />
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 3. Esports Tools Sandbox + Human-in-the-Loop Approval Queue */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Deterministic Tools (ROI Calculator + Telemetry Cache) */}
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#C2410C] shrink-0" aria-hidden="true" />
              <h2 className="text-lg font-semibold text-slate-900">
                Herramientas Esports deterministas
              </h2>
            </div>
            <p className="text-xs text-slate-500">
              Verifica localmente las fórmulas exactas de <code className="font-mono">tools/esports_tools.py</code> antes de conectar APIs externas.
            </p>
          </div>

          {/* ROI Calculator */}
          <div className="space-y-4 pt-4 border-t border-slate-200" data-testid="nexus-roi-calculator">
            <h3 className="text-sm font-semibold text-slate-900">
              01. Calculadora de ROI / EMV en vivo (calculate_sponsor_roi)
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="roi-brand" className="block text-xs font-medium text-slate-700">
                  Marca patrocinadora
                </label>
                <input
                  id="roi-brand"
                  type="text"
                  value={roiBrand}
                  onChange={(e) => setRoiBrand(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-900"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="roi-seconds" className="block text-xs font-medium text-slate-700">
                  Segundos en pantalla
                </label>
                <input
                  id="roi-seconds"
                  type="number"
                  min={0}
                  max={86400}
                  value={roiSeconds}
                  onChange={(e) => setRoiSeconds(Number(e.target.value) || 0)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-md text-slate-900"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="roi-viewers" className="block text-xs font-medium text-slate-700">
                  Viewers concurrentes
                </label>
                <input
                  id="roi-viewers"
                  type="number"
                  min={0}
                  max={50000000}
                  value={roiViewers}
                  onChange={(e) => setRoiViewers(Number(e.target.value) || 0)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-md text-slate-900"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="roi-cpm" className="block text-xs font-medium text-slate-700">
                  CPM base (USD)
                </label>
                <input
                  id="roi-cpm"
                  type="number"
                  min={0}
                  max={500}
                  step="0.5"
                  value={roiCpm}
                  onChange={(e) => setRoiCpm(Number(e.target.value) || 0)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-md text-slate-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200">
              <div>
                <p className="text-xs text-slate-500">Bloques 30s</p>
                <p className="mt-0.5 text-base font-mono font-semibold text-slate-900 tabular-nums">
                  {liveRoiCalc.exposure_blocks_30s.toLocaleString('en-US')}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Impresiones equiv.</p>
                <p
                  data-testid="roi-impressions-value"
                  className="mt-0.5 text-base font-mono font-semibold text-slate-900 tabular-nums"
                >
                  {liveRoiCalc.equivalent_impressions.toLocaleString('en-US')}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Valor EMV (USD)</p>
                <p
                  data-testid="roi-emv-value"
                  className="mt-0.5 text-base font-mono font-semibold text-[#C2410C] tabular-nums"
                >
                  ${liveRoiCalc.estimated_media_value_usd.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </p>
              </div>
            </div>
          </div>

          {/* Telemetry Lookup */}
          <div className="space-y-4 pt-4 border-t border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">
              02. Consulta de telemetría (fetch_player_telemetry)
            </h3>
            <div className="grid grid-cols-3 gap-2.5">
              <div className="space-y-1">
                <label htmlFor="tel-tag" className="block text-xs font-medium text-slate-700">
                  player_tag
                </label>
                <input
                  id="tel-tag"
                  type="text"
                  value={telemetryTag}
                  onChange={(e) => setTelemetryTag(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="tel-game" className="block text-xs font-medium text-slate-700">
                  game_title
                </label>
                <input
                  id="tel-game"
                  type="text"
                  value={telemetryGame}
                  onChange={(e) => setTelemetryGame(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-900"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="tel-region" className="block text-xs font-medium text-slate-700">
                  region
                </label>
                <input
                  id="tel-region"
                  type="text"
                  value={telemetryRegion}
                  onChange={(e) => setTelemetryRegion(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-500">Perfiles verificados:</span>
              {['ViperX#LATAM', 'Kuro#KR', 'Mila#EU', 'Rookie#BR'].map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setTelemetryTag(tag)}
                  className="px-2.5 py-1 font-mono text-slate-700 bg-slate-100 hover:bg-slate-200 rounded transition-colors cursor-pointer"
                >
                  {tag}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs">
              <div>
                <p className="text-slate-500">Partidas</p>
                <p className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                  {liveTelemetryLookup.matches_analyzed}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Win Rate</p>
                <p className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                  {liveTelemetryLookup.win_rate_pct}%
                </p>
              </div>
              <div>
                <p className="text-slate-500">KDA / ACS</p>
                <p className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                  {liveTelemetryLookup.kda_ratio} / {liveTelemetryLookup.avg_combat_score}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Origen</p>
                <p className="mt-0.5 font-mono font-medium text-slate-800">
                  {liveTelemetryLookup.source === 'verified_telemetry' ? 'Verificado' : 'Base regional'}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Right: Human-in-the-Loop Approval Queue */}
        <section
          className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
          data-testid="nexus-hitl-queue"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-[#C2410C] shrink-0" aria-hidden="true" />
                <h2 className="text-lg font-semibold text-slate-900">
                  Cola Human-in-the-Loop ({pendingApprovalsCount} pendientes)
                </h2>
              </div>
              <p className="text-xs text-slate-500">
                Ningún agente ejecuta contratos, pagos ni anuncios oficiales sin aprobación humana explícita.
              </p>
            </div>

            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
              {(
                [
                  { id: 'all', label: 'Todas' },
                  { id: 'pending', label: 'Pendientes' },
                  { id: 'resolved', label: 'Resueltas' },
                ] as Array<{ id: 'all' | 'pending' | 'resolved'; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setApprovalFilter(tab.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    approvalFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredApprovals.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/50 p-6 text-center space-y-1">
              <p className="text-sm font-medium text-slate-800">No hay elementos en esta vista</p>
              <p className="text-xs text-slate-500">
                Despacha una orden de fichaje, patrocinio o comunicado en la consola superior para generar una nueva revisión.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
              {filteredApprovals.map((item) => (
                <li key={item.id} className="p-4 bg-white space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900">{item.agentLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">P{item.priority}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.timestamp}</span>
                    </div>
                    <span
                      className={`font-semibold ${
                        item.status === 'approved'
                          ? 'text-emerald-700'
                          : item.status === 'rejected'
                            ? 'text-red-700'
                            : 'text-amber-700'
                      }`}
                    >
                      {item.status === 'approved'
                        ? 'APROBADA'
                        : item.status === 'rejected'
                          ? 'RECHAZADA'
                          : 'PENDIENTE DE REVISIÓN'}
                    </span>
                  </div>

                  <p className="text-sm text-slate-800 leading-snug">{item.proposedAction}</p>
                  <p className="text-xs text-slate-500">{item.reason}</p>

                  {item.status === 'pending' && (
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleResolveApproval(item.id, 'approved')}
                        aria-label={`Aprobar acción ${item.id}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-md transition-colors cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Aprobar</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleResolveApproval(item.id, 'rejected')}
                        aria-label={`Rechazar acción ${item.id}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Rechazar</span>
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* 4. Functional Python Repository (nexus_os/) */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-slate-900">
              Código base funcional en Python (nexus_os/)
            </h2>
            <p className="text-xs text-slate-500">
              Personaliza los parámetros abajo para regenerar los archivos del microservicio FastAPI + Google GenAI SDK y descargar el repositorio completo.
            </p>
          </div>
          <button
            type="button"
            onClick={handleDownloadZip}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap self-start cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Descargar repositorio completo (.zip)</span>
          </button>
        </div>

        {/* Repository Live Configuration Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 p-4 rounded-lg bg-slate-50 border border-slate-200">
          <div className="space-y-1">
            <label htmlFor="repo-org-id" className="block text-xs font-medium text-slate-700">
              organization_id (repositorio)
            </label>
            <input
              id="repo-org-id"
              type="text"
              value={repoConfig.organizationId}
              onChange={(e) =>
                setRepoConfig((prev) => ({
                  ...prev,
                  organizationId: e.target.value || 'global_esports_hq',
                }))
              }
              className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="repo-router-model" className="block text-xs font-medium text-slate-700">
              Modelo Router
            </label>
            <select
              id="repo-router-model"
              value={repoConfig.routerModel}
              onChange={(e) =>
                setRepoConfig((prev) => ({ ...prev, routerModel: e.target.value }))
              }
              className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900"
            >
              <option value="gemini-2.5-flash">gemini-2.5-flash</option>
              <option value="gemini-2.5-pro">gemini-2.5-pro</option>
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="repo-expert-model" className="block text-xs font-medium text-slate-700">
              Modelo Especialista
            </label>
            <select
              id="repo-expert-model"
              value={repoConfig.expertModel}
              onChange={(e) =>
                setRepoConfig((prev) => ({ ...prev, expertModel: e.target.value }))
              }
              className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900"
            >
              <option value="gemini-2.5-pro">gemini-2.5-pro</option>
              <option value="gemini-2.5-flash">gemini-2.5-flash</option>
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="repo-ttl" className="block text-xs font-medium text-slate-700">
              TTL Redis (min)
            </label>
            <input
              id="repo-ttl"
              type="number"
              min={1}
              max={120}
              value={repoConfig.redisTtlMinutes}
              onChange={(e) =>
                setRepoConfig((prev) => ({
                  ...prev,
                  redisTtlMinutes: Math.max(1, Number(e.target.value) || 15),
                }))
              }
              className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-md text-slate-900"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="repo-port" className="block text-xs font-medium text-slate-700">
              Puerto FastAPI
            </label>
            <input
              id="repo-port"
              type="number"
              min={1024}
              max={65535}
              value={repoConfig.apiPort}
              onChange={(e) =>
                setRepoConfig((prev) => ({
                  ...prev,
                  apiPort: Number(e.target.value) || 8000,
                }))
              }
              className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-md text-slate-900"
            />
          </div>
        </div>

        {/* File Tabs */}
        <div
          role="tablist"
          aria-label="Archivos del repositorio Python nexus_os"
          className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3"
        >
          {(
            [
              { id: 'core', label: 'agents/core.py' },
              { id: 'main', label: 'main.py' },
              { id: 'schemas', label: 'models/schemas.py' },
              { id: 'tools', label: 'tools/esports_tools.py' },
              { id: 'requirements', label: 'requirements.txt' },
              { id: 'env', label: '.env.example' },
              { id: 'readme', label: 'README.md' },
            ] as Array<{ id: RepoFileTab; label: string }>
          ).map((tab) => {
            const active = activeRepoTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveRepoTab(tab.id)}
                className={`px-3 py-2 text-xs font-mono font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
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
          code={activeRepoFile.code}
          filename={activeRepoFile.filename}
          language={activeRepoFile.language}
          onDownload={() => onDownloadCode(activeRepoFile.code, activeRepoFile.downloadName)}
          downloadLabel={`Descargar ${activeRepoFile.downloadName}`}
        />

        <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 leading-relaxed">
          <strong className="font-semibold text-slate-900">Responsabilidad del módulo:</strong>{' '}
          {activeRepoFile.note}
        </p>
      </section>

      {/* 5. Tech Stack Table & Planetary Scale Blueprint */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-[#C2410C] shrink-0" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-slate-900">
              Stack tecnológico y claves para escalar a nivel planetario
            </h2>
          </div>
          <p className="text-xs text-slate-500">
            Referencia operativa para llevar NexusOS de un roster local a torneos globales con latencia sub-150 ms.
          </p>
        </div>

        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2.5 px-4 font-semibold">Capa</th>
                <th className="py-2.5 px-4 font-semibold">Tecnología recomendada</th>
                <th className="py-2.5 px-4 font-semibold">Propósito en el negocio</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {NEXUS_TECH_STACK.map((row) => (
                <tr key={row.layer} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                    {row.layer}
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-800 whitespace-nowrap">
                    {row.technology}
                  </td>
                  <td className="py-3 px-4 text-slate-600 leading-relaxed">
                    {row.businessPurpose}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {NEXUS_SCALE_PILLARS.map((pillar) => (
            <div
              key={pillar.id}
              className="p-4 rounded-lg border border-slate-200 bg-slate-50/60 space-y-1.5"
            >
              <p className="text-xs font-mono font-semibold text-[#C2410C] tabular-nums">
                {pillar.metric}
              </p>
              <h3 className="text-sm font-semibold text-slate-900">{pillar.title}</h3>
              <p className="text-xs text-slate-600 leading-relaxed">{pillar.summary}</p>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200 text-xs text-slate-600">
          <div className="flex items-center gap-2 font-mono">
            <Play className="w-3.5 h-3.5 text-[#C2410C]" aria-hidden="true" />
            <span>pip install -r requirements.txt &amp;&amp; uvicorn main:app --reload --port {repoConfig.apiPort}</span>
          </div>
          <span className="text-slate-500">
            Regiones Edge sugeridas: Virginia · Fráncfort · Seúl · São Paulo
          </span>
        </div>
      </section>
    </div>
  );
}
