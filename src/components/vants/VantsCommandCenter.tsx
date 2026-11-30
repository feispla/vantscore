import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cpu,
  Crosshair,
  DollarSign,
  Loader2,
  MessageSquare,
  Play,
  Send,
  ShieldAlert,
  Swords,
  Trophy,
  Wrench,
  XCircle,
  Zap,
} from 'lucide-react';
import type {
  AgentDomain,
  AiTaskRecord,
  ApprovalStatus,
  EngineMode,
  MatchEventProvider,
  TargetPlatform,
  TaskRequest,
  VantsUserRole,
} from '../../types/vantsCore';
import { VANTS_QUICK_TESTS, type QuickTestScenario } from '../../utils/vantsCoreEngine';
import { MarkdownView } from '../MarkdownView';

interface VantsCommandCenterProps {
  tasks: AiTaskRecord[];
  reportsCount: number;
  eventsCount: number;
  engineMode: EngineMode;
  onEngineModeChange: (mode: EngineMode) => void;
  isDispatching: boolean;
  dispatchError: string | null;
  latestTask: AiTaskRecord | null;
  onDispatchTask: (request: TaskRequest) => Promise<void>;
  onTriggerWebhook: (payload: {
    provider: MatchEventProvider;
    gameTitle: string;
    tournament: string;
    region: string;
    mvpTag: string;
    score: string;
  }) => Promise<void>;
  onDecision: (taskId: string, decision: 'approved' | 'rejected') => Promise<void>;
  promptInputRef?: React.RefObject<HTMLTextAreaElement | null>;
}

const ROLE_OPTIONS: Array<{ value: VantsUserRole; label: string }> = [
  { value: 'head_coach', label: 'head_coach (Coach)' },
  { value: 'esports_director', label: 'esports_director (Dirección)' },
  { value: 'platform_architect', label: 'platform_architect (Web/Android/Desktop)' },
  { value: 'cmo', label: 'cmo (Marketing / Sponsors)' },
  { value: 'community_manager', label: 'community_manager (Comunidad)' },
  { value: 'automated_tournament_system', label: 'automated_tournament_system' },
];

const PLATFORM_OPTIONS: Array<{ value: TargetPlatform; label: string }> = [
  { value: 'all', label: 'Todas' },
  { value: 'web', label: 'Web' },
  { value: 'android', label: 'Android' },
  { value: 'desktop', label: 'Escritorio' },
];

function formatDomainLabel(domain: AgentDomain): string {
  if (domain === 'scouting') return 'ScoutAgent · Scouting';
  if (domain === 'sponsorship') return 'SponsorAgent · Sponsorship';
  if (domain === 'tactics') return 'TacticsAgent · Draft y Táctica';
  if (domain === 'platform_ops') return 'PlatformOpsAgent · Multiplataforma';
  if (domain === 'competitive_intel') return 'IntelAgent · Ventaja Competitiva';
  return 'CommunityAgent · Community';
}

function StatusDisplay({ status }: { status: ApprovalStatus }) {
  if (status === 'approved') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold uppercase tracking-wide text-emerald-400">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>APROBADA</span>
      </span>
    );
  }
  if (status === 'rejected') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold uppercase tracking-wide text-red-400">
        <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>RECHAZADA</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold uppercase tracking-wide text-amber-400">
      <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>PENDIENTE DE APROBACIÓN</span>
    </span>
  );
}

export function VantsCommandCenter({
  tasks,
  reportsCount,
  eventsCount,
  engineMode,
  onEngineModeChange,
  isDispatching,
  dispatchError,
  latestTask,
  onDispatchTask,
  onTriggerWebhook,
  onDecision,
  promptInputRef,
}: VantsCommandCenterProps) {
  const [organizationId, setOrganizationId] = useState('vants_global_hq');
  const [userRole, setUserRole] = useState<VantsUserRole>('head_coach');
  const [targetPlatform, setTargetPlatform] = useState<TargetPlatform>('all');
  const [prompt, setPrompt] = useState(VANTS_QUICK_TESTS[0].request?.prompt ?? '');
  const [contextData, setContextData] = useState<Record<string, unknown> | undefined>(
    VANTS_QUICK_TESTS[0].request?.contextData
  );
  const [validationError, setValidationError] = useState<string | null>(null);
  const [activeQuickTestId, setActiveQuickTestId] = useState<string | null>(null);

  const pendingCount = tasks.filter((t) => t.status === 'pending_approval').length;
  const approvedCount = tasks.filter((t) => t.status === 'approved').length;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmedPrompt = prompt.trim();
    if (!trimmedPrompt) {
      setValidationError('Escribe una orden operativa antes de ejecutar VantsOrchestrator.');
      return;
    }
    setValidationError(null);
    setActiveQuickTestId(null);
    await onDispatchTask({
      organizationId: organizationId.trim() || 'vants_global_hq',
      userRole,
      targetPlatform,
      prompt: trimmedPrompt,
      contextData,
    });
  }

  async function handleQuickTest(scenario: QuickTestScenario) {
    if (isDispatching) return;
    setValidationError(null);
    setActiveQuickTestId(scenario.id);

    try {
      if (scenario.kind === 'webhook' && scenario.webhookPayload) {
        setUserRole('automated_tournament_system');
        setTargetPlatform('desktop');
        setPrompt(
          `Webhook ${scenario.webhookPayload.provider.toUpperCase()}: partida finalizada ${scenario.webhookPayload.tournament} (${scenario.webhookPayload.score}) · MVP ${scenario.webhookPayload.mvpTag}`
        );
        setContextData(scenario.webhookPayload);
        await onTriggerWebhook(scenario.webhookPayload);
      } else if (scenario.request) {
        setOrganizationId(scenario.request.organizationId);
        setUserRole(scenario.request.userRole);
        setTargetPlatform(scenario.request.targetPlatform ?? 'all');
        setPrompt(scenario.request.prompt);
        setContextData(scenario.request.contextData);
        await onDispatchTask(scenario.request);
      }
    } finally {
      setActiveQuickTestId(null);
    }
  }

  const displayedTask = latestTask ?? tasks[0] ?? null;

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <section aria-label="Indicadores operativos" className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-lg border border-zinc-800 bg-[#111114] p-4">
          <p className="text-xs font-mono uppercase tracking-wider text-zinc-400">Tareas en historial</p>
          <p className="mt-2 text-2xl font-semibold text-zinc-50 tabular-nums">{tasks.length}</p>
          <p className="mt-1 text-xs text-zinc-500">Colección ai_tasks</p>
        </div>

        <div className="rounded-lg border border-zinc-800 bg-[#111114] p-4">
          <p className="text-xs font-mono uppercase tracking-wider text-amber-400">
            Pendientes HITL
          </p>
          <p className="mt-2 text-2xl font-semibold text-zinc-50 tabular-nums">{pendingCount}</p>
          <p className="mt-1 text-xs text-zinc-500">Requieren aprobación humana</p>
        </div>

        <div className="rounded-lg border border-zinc-800 bg-[#111114] p-4">
          <p className="text-xs font-mono uppercase tracking-wider text-zinc-400">Scouting Reports</p>
          <p className="mt-2 text-2xl font-semibold text-zinc-50 tabular-nums">{reportsCount}</p>
          <p className="mt-1 text-xs text-zinc-500">Aprobadas: {approvedCount}</p>
        </div>

        <div className="rounded-lg border border-zinc-800 bg-[#111114] p-4">
          <p className="text-xs font-mono uppercase tracking-wider text-zinc-400">Match Events</p>
          <p className="mt-2 text-2xl font-semibold text-zinc-50 tabular-nums">{eventsCount}</p>
          <p className="mt-1 text-xs text-zinc-500">Webhooks procesados</p>
        </div>
      </section>

      {/* Panel de Pruebas Rápidas */}
      <section
        aria-labelledby="quick-tests-heading"
        className="rounded-lg border border-zinc-800 bg-[#111114] p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-zinc-800">
          <div>
            <h2
              id="quick-tests-heading"
              className="text-sm font-semibold uppercase tracking-wider text-zinc-100 flex items-center gap-2"
            >
              <Zap className="w-4 h-4 text-red-500 shrink-0" aria-hidden="true" />
              <span>Pruebas rápidas de orquestación</span>
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Ejecuta un flujo completo de 4 capas en un clic; toda salida queda en estado
              pending_approval.
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {VANTS_QUICK_TESTS.map((scenario) => {
            const isRunningThis = isDispatching && activeQuickTestId === scenario.id;
            return (
              <button
                key={scenario.id}
                type="button"
                disabled={isDispatching}
                onClick={() => void handleQuickTest(scenario)}
                className="group text-left rounded-md border border-zinc-800 bg-[#09090B] hover:border-red-600/70 hover:bg-zinc-900/80 disabled:opacity-50 disabled:cursor-not-allowed p-3.5 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-sm font-semibold text-zinc-100 group-hover:text-white leading-snug">
                    {scenario.title}
                  </span>
                  {isRunningThis ? (
                    <Loader2
                      className="w-4 h-4 text-red-500 animate-spin shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                  ) : (
                    <Play
                      className="w-3.5 h-3.5 text-red-500 shrink-0 mt-1 opacity-80 group-hover:opacity-100"
                      aria-hidden="true"
                    />
                  )}
                </div>
                <p className="mt-1.5 text-xs font-mono text-zinc-400 leading-snug">
                  {scenario.subtitle}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Main Two-Column Grid: Orchestrator Console + Live Structured Output */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: VantsOrchestrator Dispatch Console */}
        <section
          aria-labelledby="orchestrator-console-heading"
          className="xl:col-span-5 rounded-lg border border-zinc-800 bg-[#111114] p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-zinc-800">
            <div>
              <h2
                id="orchestrator-console-heading"
                className="text-sm font-semibold uppercase tracking-wider text-zinc-100"
              >
                Consola VantsOrchestrator
              </h2>
              <p className="mt-0.5 text-xs text-zinc-400">
                Capa 2 · Clasificación JSON estricta + Function Calling
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            {/* Engine Mode Selector */}
            <div>
              <span className="block text-xs font-mono uppercase tracking-wider text-zinc-400 mb-1.5">
                Motor de inferencia
              </span>
              <div
                role="radiogroup"
                aria-label="Seleccionar motor de inferencia"
                className="grid grid-cols-2 gap-2"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={engineMode === 'server_gateway'}
                  onClick={() => onEngineModeChange('server_gateway')}
                  className={`px-3 py-2 rounded-md border text-xs font-medium text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500 ${
                    engineMode === 'server_gateway'
                      ? 'border-red-600 bg-red-950/35 text-zinc-50'
                      : 'border-zinc-800 bg-[#09090B] text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <div className="font-semibold whitespace-nowrap">Gateway Seguro</div>
                  <div className="text-[11px] text-zinc-400 mt-0.5">Proxy /api/vants</div>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={engineMode === 'firebase_ai_logic'}
                  onClick={() => onEngineModeChange('firebase_ai_logic')}
                  className={`px-3 py-2 rounded-md border text-xs font-medium text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500 ${
                    engineMode === 'firebase_ai_logic'
                      ? 'border-red-600 bg-red-950/35 text-zinc-50'
                      : 'border-zinc-800 bg-[#09090B] text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <div className="font-semibold whitespace-nowrap">Firebase AI Logic</div>
                  <div className="text-[11px] text-zinc-400 mt-0.5">SDK cliente + App Check</div>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="vants-org-id"
                  className="block text-xs font-mono uppercase tracking-wider text-zinc-400 mb-1.5"
                >
                  organizationId
                </label>
                <input
                  id="vants-org-id"
                  type="text"
                  value={organizationId}
                  onChange={(e) => setOrganizationId(e.target.value)}
                  maxLength={80}
                  className="w-full rounded-md border border-zinc-800 bg-[#09090B] px-3 py-2 text-sm font-mono text-zinc-100 placeholder:text-zinc-600 focus:border-red-600 focus:outline-none"
                  placeholder="vants_global_hq"
                />
              </div>

              <div>
                <label
                  htmlFor="vants-user-role"
                  className="block text-xs font-mono uppercase tracking-wider text-zinc-400 mb-1.5"
                >
                  userRole
                </label>
                <select
                  id="vants-user-role"
                  value={userRole}
                  onChange={(e) => setUserRole(e.target.value as VantsUserRole)}
                  className="w-full rounded-md border border-zinc-800 bg-[#09090B] px-3 py-2 text-sm text-zinc-100 focus:border-red-600 focus:outline-none"
                >
                  {ROLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Target Surface Selector: Web / Android / Desktop */}
            <div>
              <span className="block text-xs font-mono uppercase tracking-wider text-zinc-400 mb-1.5">
                Superficie objetivo (Web · Android · Escritorio)
              </span>
              <div
                role="radiogroup"
                aria-label="Seleccionar superficie objetivo"
                className="grid grid-cols-4 gap-1.5"
              >
                {PLATFORM_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={targetPlatform === opt.value}
                    onClick={() => setTargetPlatform(opt.value)}
                    className={`px-2 py-1.5 rounded-md border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500 ${
                      targetPlatform === opt.value
                        ? 'border-red-600 bg-red-950/35 text-zinc-50'
                        : 'border-zinc-800 bg-[#09090B] text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="vants-prompt-input"
                className="block text-xs font-mono uppercase tracking-wider text-zinc-400 mb-1.5"
              >
                Orden operativa (prompt)
              </label>
              <textarea
                id="vants-prompt-input"
                ref={promptInputRef}
                rows={4}
                value={prompt}
                onChange={(e) => {
                  setPrompt(e.target.value);
                  setContextData(undefined);
                  if (validationError) setValidationError(null);
                }}
                maxLength={2000}
                placeholder="Ej. Analiza la telemetría de ViperX#LATAM en Valorant y entrega un ScoutingReport..."
                className="w-full rounded-md border border-zinc-800 bg-[#09090B] px-3 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-red-600 focus:outline-none resize-y"
              />
            </div>

            {validationError && (
              <div
                role="alert"
                className="rounded-md border border-red-800/80 bg-red-950/40 px-3 py-2 text-xs text-red-200 flex items-center gap-2"
              >
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" aria-hidden="true" />
                <span>{validationError}</span>
              </div>
            )}

            {dispatchError && (
              <div
                role="alert"
                className="rounded-md border border-red-800/80 bg-red-950/40 px-3 py-2.5 text-xs text-red-200 flex items-start gap-2"
              >
                <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{dispatchError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isDispatching}
              className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-60 disabled:cursor-not-allowed px-4 py-2.5 text-sm font-semibold text-white transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400"
            >
              {isDispatching ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                  <span>Orquestando agente especializado...</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Despachar con VantsOrchestrator</span>
                </>
              )}
            </button>
          </form>
        </section>

        {/* Right: Active Result & Human-in-the-Loop Review Card */}
        <section
          aria-labelledby="latest-output-heading"
          className="xl:col-span-7 rounded-lg border border-zinc-800 bg-[#111114] p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-zinc-800">
            <div>
              <h2
                id="latest-output-heading"
                className="text-sm font-semibold uppercase tracking-wider text-zinc-100"
              >
                Resultado estructurado y revisión HITL
              </h2>
              <p className="mt-0.5 text-xs text-zinc-400">
                Ninguna acción se ejecuta automáticamente sin decisión humana explícita.
              </p>
            </div>
            {displayedTask && <StatusDisplay status={displayedTask.status} />}
          </div>

          {isDispatching ? (
            <div className="py-12 flex flex-col items-center justify-center text-center">
              <Loader2 className="w-7 h-7 text-red-500 animate-spin" aria-hidden="true" />
              <p className="mt-3 text-sm font-medium text-zinc-200">
                VantsOrchestrator clasificando solicitud e invocando herramienta...
              </p>
              <p className="mt-1 text-xs font-mono text-zinc-500">
                Capa 2 (Router JSON) → Capa 3 (Function Calling) → Capa 4 (pending_approval)
              </p>
            </div>
          ) : !displayedTask ? (
            <div className="py-12 text-center text-sm text-zinc-400">
              Ejecuta una prueba rápida o despacha una orden para inspeccionar el resultado aquí.
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              {/* OrchestratorDecision bar */}
              <div className="rounded-md border border-zinc-800 bg-[#09090B] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                  <span className="text-red-400 font-semibold uppercase">
                    {formatDomainLabel(displayedTask.targetAgent)}
                  </span>
                  <div className="flex items-center gap-3 text-zinc-400 tabular-nums">
                    <span>PRIORIDAD P{displayedTask.priority}/5</span>
                    <span>·</span>
                    <span>{displayedTask.userRole}</span>
                    <span>·</span>
                    <span>{displayedTask.createdAtLabel}</span>
                  </div>
                </div>
                <p className="mt-2 text-xs text-zinc-300 leading-relaxed">
                  <span className="font-mono text-zinc-500 uppercase mr-1.5">Motivo:</span>
                  {displayedTask.reasoning}
                </p>
              </div>

              {/* Tool Trace */}
              <div className="rounded-md border border-zinc-800 bg-[#09090B] px-3.5 py-2.5 flex items-start gap-2.5">
                <Wrench className="w-4 h-4 text-zinc-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-xs font-mono text-zinc-200 font-semibold">
                    {displayedTask.toolName}
                  </div>
                  <p className="text-xs font-mono text-zinc-400 mt-0.5 break-words">
                    {displayedTask.toolSummary}
                  </p>
                </div>
              </div>

              {/* Structured Domain Payload: ScoutingReport */}
              {displayedTask.scoutingReport && (
                <div className="rounded-md border border-zinc-800 bg-[#09090B] p-4 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Crosshair className="w-4 h-4 text-red-500 shrink-0" aria-hidden="true" />
                      <span className="text-sm font-semibold text-zinc-100">
                        {displayedTask.scoutingReport.playerTag}
                      </span>
                      <span className="text-xs font-mono text-zinc-400">
                        {displayedTask.scoutingReport.gameTitle} ·{' '}
                        {displayedTask.scoutingReport.region}
                      </span>
                    </div>
                    <div className="text-sm font-mono font-semibold text-zinc-100 tabular-nums">
                      Score {displayedTask.scoutingReport.performanceScore}/100
                    </div>
                  </div>

                  {/* Score bar */}
                  <div className="h-2 w-full rounded bg-zinc-800 overflow-hidden">
                    <div
                      className="h-full bg-[#DC2626] transition-all"
                      style={{
                        width: `${Math.max(0, Math.min(100, displayedTask.scoutingReport.performanceScore))}%`,
                      }}
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    <div>
                      <h3 className="text-xs font-mono uppercase tracking-wider text-emerald-400 mb-1.5">
                        Fortalezas (strengths)
                      </h3>
                      <ul className="space-y-1 text-xs text-zinc-300 list-disc pl-4">
                        {displayedTask.scoutingReport.strengths.map((s, idx) => (
                          <li key={idx}>{s}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <h3 className="text-xs font-mono uppercase tracking-wider text-amber-400 mb-1.5">
                        Factores de riesgo (riskFactors)
                      </h3>
                      <ul className="space-y-1 text-xs text-zinc-300 list-disc pl-4">
                        {displayedTask.scoutingReport.riskFactors.map((r, idx) => (
                          <li key={idx}>{r}</li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-zinc-800/90 text-xs text-zinc-200">
                    <span className="font-mono uppercase text-zinc-500 mr-1.5">
                      Recomendación:
                    </span>
                    <span className="font-medium">{displayedTask.scoutingReport.recommendation}</span>
                  </div>
                </div>
              )}

              {/* Structured Domain Payload: SponsorRoiResult */}
              {displayedTask.sponsorRoi && (
                <div className="rounded-md border border-zinc-800 bg-[#09090B] p-4 space-y-3">
                  <div className="flex items-center gap-2">
                    <DollarSign className="w-4 h-4 text-red-500 shrink-0" aria-hidden="true" />
                    <span className="text-sm font-semibold text-zinc-100">
                      Valoración EMV — {displayedTask.sponsorRoi.brandName}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div className="rounded border border-zinc-800 bg-[#111114] p-2.5">
                      <div className="font-mono text-zinc-500 uppercase">Bloques 30s</div>
                      <div className="mt-1 text-base font-semibold text-zinc-100 tabular-nums">
                        {displayedTask.sponsorRoi.exposureBlocks30s}
                      </div>
                    </div>
                    <div className="rounded border border-zinc-800 bg-[#111114] p-2.5">
                      <div className="font-mono text-zinc-500 uppercase">Impresiones</div>
                      <div className="mt-1 text-base font-semibold text-zinc-100 tabular-nums">
                        {displayedTask.sponsorRoi.equivalentImpressions.toLocaleString('en-US')}
                      </div>
                    </div>
                    <div className="rounded border border-zinc-800 bg-[#111114] p-2.5">
                      <div className="font-mono text-zinc-500 uppercase">CPM USD</div>
                      <div className="mt-1 text-base font-semibold text-zinc-100 tabular-nums">
                        ${displayedTask.sponsorRoi.cpmUsd}
                      </div>
                    </div>
                    <div className="rounded border border-red-900/60 bg-red-950/25 p-2.5">
                      <div className="font-mono text-red-400 uppercase">EMV Estimado</div>
                      <div className="mt-1 text-base font-semibold text-zinc-50 tabular-nums">
                        $
                        {displayedTask.sponsorRoi.estimatedMediaValueUsd.toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Structured Domain Payload: DiscordAlertPayload */}
              {displayedTask.discordAlert && (
                <div className="rounded-md border border-zinc-800 bg-[#09090B] p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-mono text-zinc-200">
                      <MessageSquare className="w-4 h-4 text-red-500 shrink-0" aria-hidden="true" />
                      <span>#{displayedTask.discordAlert.channel}</span>
                    </div>
                    <span className="text-[11px] font-mono uppercase text-amber-400">
                      MODO SIMULADO · SIN WEBHOOK EXPUESTO
                    </span>
                  </div>
                  <p className="text-xs text-zinc-300 leading-relaxed whitespace-pre-wrap">
                    {displayedTask.discordAlert.message}
                  </p>
                </div>
              )}

              {/* Structured Domain Payload: TacticalMatchupPlan */}
              {displayedTask.tacticalPlan && (
                <div className="rounded-md border border-zinc-800 bg-[#09090B] p-4 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Swords className="w-4 h-4 text-red-500 shrink-0" aria-hidden="true" />
                      <span className="text-sm font-semibold text-zinc-100">
                        {displayedTask.tacticalPlan.gameTitle} · {displayedTask.tacticalPlan.mapOrMode}
                      </span>
                      <span className="text-xs font-mono text-zinc-400">
                        {displayedTask.tacticalPlan.region}
                      </span>
                    </div>
                    <span className="text-xs font-mono font-semibold text-emerald-400 tabular-nums">
                      Win Rate Proyectado {displayedTask.tacticalPlan.projectedWinRatePct}%
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    <div>
                      <h3 className="text-xs font-mono text-red-400 mb-1.5">
                        Prioridades de Draft y Veto
                      </h3>
                      <ul className="space-y-1 text-xs text-zinc-300 list-disc pl-4">
                        {displayedTask.tacticalPlan.draftPriority.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <h3 className="text-xs font-mono text-emerald-400 mb-1.5">
                        Counter-Strats en Partida
                      </h3>
                      <ul className="space-y-1 text-xs text-zinc-300 list-disc pl-4">
                        {displayedTask.tacticalPlan.counterActions.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-zinc-800/90 text-xs text-zinc-200">
                    <span className="font-mono text-zinc-500 mr-1.5">Enfoque de Scrims:</span>
                    <span>{displayedTask.tacticalPlan.scrimFocus}</span>
                  </div>
                </div>
              )}

              {/* Structured Domain Payload: PlatformBlueprintResult */}
              {displayedTask.platformBlueprint && (
                <div className="rounded-md border border-zinc-800 bg-[#09090B] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Cpu className="w-4 h-4 text-red-500 shrink-0" aria-hidden="true" />
                      <span className="text-sm font-semibold text-zinc-100">
                        Plano Multiplataforma ({displayedTask.platformBlueprint.platform.toUpperCase()})
                      </span>
                    </div>
                    <span className="text-xs font-mono text-emerald-400 tabular-nums">
                      Latencia objetivo ≤ {displayedTask.platformBlueprint.targetLatencyMs} ms
                    </span>
                  </div>
                  <p className="text-xs font-mono text-zinc-400">
                    {displayedTask.platformBlueprint.stackSummary}
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    <div>
                      <h3 className="text-xs font-mono text-emerald-400 mb-1.5">
                        Controles de Seguridad
                      </h3>
                      <ul className="space-y-1 text-xs text-zinc-300 list-disc pl-4">
                        {displayedTask.platformBlueprint.securityControls.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <h3 className="text-xs font-mono text-zinc-300 mb-1.5">
                        Sincronización y Entregables
                      </h3>
                      <ul className="space-y-1 text-xs text-zinc-300 list-disc pl-4">
                        {displayedTask.platformBlueprint.deliverables.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              )}

              {/* Structured Domain Payload: CompetitiveBenchmarkResult */}
              {displayedTask.competitiveBenchmark && (
                <div className="rounded-md border border-zinc-800 bg-[#09090B] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Trophy className="w-4 h-4 text-red-500 shrink-0" aria-hidden="true" />
                      <span className="text-sm font-semibold text-zinc-100">
                        Benchmark — {displayedTask.competitiveBenchmark.vertical}
                      </span>
                    </div>
                    <span className="text-xs font-mono text-zinc-400">
                      vs {displayedTask.competitiveBenchmark.primaryCompetitor}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-200 leading-relaxed">
                    {displayedTask.competitiveBenchmark.vantsEdgeSummary}
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    <div>
                      <h3 className="text-xs font-mono text-emerald-400 mb-1.5">
                        Palancas de Ventaja VANTS
                      </h3>
                      <ul className="space-y-1 text-xs text-zinc-300 list-disc pl-4">
                        {displayedTask.competitiveBenchmark.differentiationLevers.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <h3 className="text-xs font-mono text-amber-400 mb-1.5">
                        Brechas de Competidores
                      </h3>
                      <ul className="space-y-1 text-xs text-zinc-300 list-disc pl-4">
                        {displayedTask.competitiveBenchmark.competitorWeaknesses.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                  <div className="pt-2 border-t border-zinc-800/90 text-xs text-zinc-200">
                    <span className="font-mono text-zinc-500 mr-1.5">Monetización:</span>
                    <span>{displayedTask.competitiveBenchmark.monetizationAngle}</span>
                  </div>
                </div>
              )}

              {/* Executive Markdown Response */}
              <div className="rounded-md border border-zinc-800/80 bg-[#09090B]/60 p-4">
                <MarkdownView content={displayedTask.responseText} dark />
              </div>

              {/* Human-in-the-Loop Approve / Reject Footer */}
              <div className="pt-3 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-zinc-400">
                  {displayedTask.status === 'pending_approval'
                    ? 'Confirma la decisión operativa para cerrar esta tarea en Firestore:'
                    : 'Estado final registrado y bloqueado por reglas de seguridad.'}
                </div>

                {displayedTask.status === 'pending_approval' ? (
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => void onDecision(displayedTask.id, 'rejected')}
                      aria-label={`Rechazar tarea activa ${displayedTask.id}`}
                      className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 hover:border-red-600 hover:text-red-300 px-3.5 py-2 text-xs font-semibold text-zinc-200 transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500"
                    >
                      <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Rechazar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDecision(displayedTask.id, 'approved')}
                      aria-label={`Aprobar tarea activa ${displayedTask.id}`}
                      className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Aprobar</span>
                    </button>
                  </div>
                ) : (
                  <StatusDisplay status={displayedTask.status} />
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
