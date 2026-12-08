import { useEffect, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import {
  Bell,
  Bot,
  Crosshair,
  Globe,
  Layers,
  ListChecks,
  LogIn,
  LogOut,
  Menu,
  Plus,
  Radio,
  Search,
  Shield,
  Terminal,
  Trophy,
  X,
} from 'lucide-react';
import {
  auth,
  db,
  firebaseConfig,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from './firebase';
import {
  assessRecaptchaTokenOnServer,
  ensureVantsAppCheck,
  executeRecaptchaAction,
  executeRecaptchaLoginCheck,
  getRecaptchaEnterpriseSiteKey,
  vantsFirebaseAiOrchestrator,
} from './services/vantsFirebaseAi';
import type {
  AiTaskRecord,
  ApprovalStatus,
  EngineMode,
  MatchEventProvider,
  MatchEventRecord,
  ScoutingReportRecord,
  TaskRequest,
  VantsExecutionResult,
} from './types/vantsCore';
import {
  buildAiTaskFirestorePayload,
  buildFirestoreSafeId,
  buildMatchEventFirestorePayload,
  buildScoutingReportFirestorePayload,
  VANTS_SEED_EVENTS,
  VANTS_SEED_REPORTS,
  VANTS_SEED_TASKS,
} from './utils/vantsCoreEngine';
import { ErrorBoundary } from './components/ErrorBoundary';
import { VantsApprovalQueue } from './components/vants/VantsApprovalQueue';
import { VantsArchitectureView } from './components/vants/VantsArchitectureView';
import { VantsCommandCenter } from './components/vants/VantsCommandCenter';
import { SixAgentMatrixHud } from './components/vants/SixAgentMatrixHud';
import { AgentsHubView } from './components/vants/AgentsHubView';
import { VantsAiChat, type ChatSendResult } from './components/vants/VantsAiChat';
import { FirebaseAiLogicModelGateway } from './core/model-gateway';
import { VantsOrchestrator } from './core/orchestrator';
import {
  FirestoreMissionRepository,
  LocalMissionRepository,
  type AgentRunLog,
  type ApprovalDecision,
  type ApprovalRequestRecord,
  type MissionRepository,
} from './core/repository';
import { missionAgentSummaries, missionToLegacyExecution } from './core/legacy-mapper';
import { isAgentId } from './core/contracts';
import { VantsCompetitiveHubView } from './components/vants/VantsCompetitiveHubView';
import { VantsMatchEventsView } from './components/vants/VantsMatchEventsView';
import { VantsOmniPlatformView } from './components/vants/VantsOmniPlatformView';
import { VantsScoutingReportsView } from './components/vants/VantsScoutingReportsView';

type NavTab =
  | 'agentes'
  | 'command'
  | 'approvals'
  | 'scouting'
  | 'events'
  | 'platforms'
  | 'competitive'
  | 'architecture';

interface NavItem {
  id: NavTab;
  label: string;
  sectionTitle: string;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'agentes', label: 'Centro de Agentes', sectionTitle: 'VANTS AI · Centro de Agentes IA' },
  { id: 'command', label: 'Centro de mando', sectionTitle: 'Centro de mando · VantsOrchestrator' },
  { id: 'approvals', label: 'Cola de aprobaciones', sectionTitle: 'Cola Human-in-the-Loop' },
  { id: 'scouting', label: 'Scouting Reports', sectionTitle: 'Scouting Reports · ScoutAgent' },
  { id: 'events', label: 'Eventos y Webhooks', sectionTitle: 'Capa 1 · Ingesta y Webhooks' },
  {
    id: 'platforms',
    label: 'Web · Android · Desktop',
    sectionTitle: 'Ecosistema Multiplataforma · Web, Android y Escritorio',
  },
  {
    id: 'competitive',
    label: 'Ventaja competitiva',
    sectionTitle: 'Inteligencia de Industria · Gaming y Esports',
  },
  { id: 'architecture', label: 'Arquitectura y App Check', sectionTitle: 'Arquitectura Firebase Native' },
];

function formatTimestampLabel(ts: unknown): string {
  if (ts && typeof ts === 'object' && 'toDate' in ts && typeof (ts as Timestamp).toDate === 'function') {
    const date = (ts as Timestamp).toDate();
    return date.toLocaleTimeString('es-419', { hour: '2-digit', minute: '2-digit' });
  }
  return 'Ahora';
}

function getTimestampMillis(ts: unknown): number {
  if (ts && typeof ts === 'object' && 'toMillis' in ts && typeof (ts as Timestamp).toMillis === 'function') {
    return (ts as Timestamp).toMillis();
  }
  return Date.now();
}

function summarizeToolTrace(execution: VantsExecutionResult): {
  toolName: string;
  toolSummary: string;
} {
  const first = execution.toolTrace[0];
  if (!first) {
    return {
      toolName: 'none',
      toolSummary: `Ejecutado por ${execution.agentName} en ${execution.elapsedMs} ms.`,
    };
  }
  if (first.name === 'fetchPlayerTelemetry' && execution.scoutingReport) {
    return {
      toolName: 'fetchPlayerTelemetry',
      toolSummary: `${execution.scoutingReport.playerTag} · ${execution.scoutingReport.gameTitle} (${execution.scoutingReport.region}) · Score ${execution.scoutingReport.performanceScore}/100`,
    };
  }
  if (first.name === 'calculateSponsorRoi' && execution.sponsorRoi) {
    const r = execution.sponsorRoi;
    return {
      toolName: 'calculateSponsorRoi',
      toolSummary: `${r.brandName} · ${r.exposureBlocks30s} bloques de 30s · ${r.equivalentImpressions.toLocaleString('en-US')} impresiones equiv. · EMV $${r.estimatedMediaValueUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })} USD`,
    };
  }
  if (first.name === 'publishDiscordAlert' && execution.discordAlert) {
    const a = execution.discordAlert;
    return {
      toolName: 'publishDiscordAlert',
      toolSummary: `#${a.channel} (${a.status}) · ${a.payloadPreview}`,
    };
  }
  if (first.name === 'simulateMatchupPlan' && execution.tacticalPlan) {
    const t = execution.tacticalPlan;
    return {
      toolName: 'simulateMatchupPlan',
      toolSummary: `${t.gameTitle} · ${t.mapOrMode} (${t.region}) · Win Rate proyectado ${t.projectedWinRatePct}%`,
    };
  }
  if (first.name === 'inspectPlatformBlueprint' && execution.platformBlueprint) {
    const p = execution.platformBlueprint;
    return {
      toolName: 'inspectPlatformBlueprint',
      toolSummary: `Plataforma ${p.platform.toUpperCase()} · Latencia objetivo ≤ ${p.targetLatencyMs} ms · ${p.focusArea}`,
    };
  }
  if (first.name === 'benchmarkCompetitors' && execution.competitiveBenchmark) {
    const c = execution.competitiveBenchmark;
    return {
      toolName: 'benchmarkCompetitors',
      toolSummary: `${c.vertical} vs ${c.primaryCompetitor} · ${c.differentiationLevers.length} palancas clave`,
    };
  }
  return {
    toolName: first.name,
    toolSummary: JSON.stringify(first.result).slice(0, 280),
  };
}

function VantsCoreApp() {
  const [activeTab, setActiveTab] = useState<NavTab>('agentes');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatInitialAgentId, setChatInitialAgentId] = useState<string | null>(null);



  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [engineMode, setEngineMode] = useState<EngineMode>('server_gateway');
  const [isDispatching, setIsDispatching] = useState(false);
  const [dispatchError, setDispatchError] = useState<string | null>(null);

  // Local state (used seamlessly in unauthenticated preview and merged with active session details)
  const [localTasks, setLocalTasks] = useState<AiTaskRecord[]>(VANTS_SEED_TASKS);
  const [localReports, setLocalReports] = useState<ScoutingReportRecord[]>(VANTS_SEED_REPORTS);
  const [localEvents, setLocalEvents] = useState<MatchEventRecord[]>(VANTS_SEED_EVENTS);

  // Live Firestore synced collections when authenticated
  const [cloudTasks, setCloudTasks] = useState<AiTaskRecord[]>([]);
  const [cloudReports, setCloudReports] = useState<ScoutingReportRecord[]>([]);
  const [cloudEvents, setCloudEvents] = useState<MatchEventRecord[]>([]);

  // Cache rich structured payloads keyed by taskId
  const [richPayloads, setRichPayloads] = useState<
    Record<
      string,
      Pick<
        AiTaskRecord,
        | 'scoutingReport'
        | 'sponsorRoi'
        | 'discordAlert'
        | 'tacticalPlan'
        | 'platformBlueprint'
        | 'competitiveBenchmark'
      >
    >
  >({});
  const [latestTaskId, setLatestTaskId] = useState<string | null>(VANTS_SEED_TASKS[0]?.id ?? null);

  const promptInputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    ensureVantsAppCheck();
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // Motor multiagente real (Fase 1): un orquestador por sesión con su repositorio.
  const orchestratorRef = useRef<VantsOrchestrator | null>(null);
  const [missionRepo, setMissionRepo] = useState<MissionRepository | null>(null);
  const [actionRequests, setActionRequests] = useState<ApprovalRequestRecord[]>([]);
  const [agentRuns, setAgentRuns] = useState<(AgentRunLog & { id: string; timeLabel?: string })[]>([]);
  const [agentsPaused, setAgentsPaused] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [tokenStats, setTokenStats] = useState<{ total: number; lastModel: string; series: number[] }>({
    total: 0,
    lastModel: '',
    series: [],
  });
  const [memoryCount, setMemoryCount] = useState(0);
  const [appCheckConfigured] = useState(() => getRecaptchaEnterpriseSiteKey() !== '');

  useEffect(() => {
    const repo: MissionRepository = firebaseUser
      ? new FirestoreMissionRepository(firebaseUser.uid)
      : new LocalMissionRepository();
    orchestratorRef.current = new VantsOrchestrator(repo, new FirebaseAiLogicModelGateway());
    setMissionRepo(repo);
    setActionRequests([]);
    setAgentRuns([]);
    return () => {
      orchestratorRef.current = null;
    };
  }, [firebaseUser]);

  // Solicitudes HITL por acción (solo sesión autenticada; requiere desplegar
  // firestore.rules con las colecciones del motor — sin reglas nuevas queda
  // desactivado de forma segura).
  useEffect(() => {
    if (!firebaseUser) {
      setActionRequests([]);
      return;
    }
    const uid = firebaseUser.uid;
    const requestsQuery = query(collection(db, 'approval_requests'), where('ownerUid', '==', uid));
    const unsub = onSnapshot(
      requestsQuery,
      (snap) => {
        const docs = snap.docs
          .map((d) => {
            const data = d.data();
            const statusRaw = data.status === 'approved' ? 'approved' : data.status === 'rejected' ? 'rejected' : 'pending';
            return {
              id: d.id,
              taskId: String(data.taskId ?? ''),
              actionId: String(data.actionId ?? ''),
              tool: String(data.tool ?? ''),
              label: String(data.label ?? data.tool ?? 'Acción'),
              argumentsJson: String(data.argumentsJson ?? '{}'),
              risk: (
                data.risk === 'low' || data.risk === 'high' ? data.risk : 'medium'
              ) as ApprovalRequestRecord['risk'],
              status: statusRaw as ApprovalRequestRecord['status'],
              createdAtLabel: formatTimestampLabel(data.createdAt),
              decidedByUid: typeof data.decidedByUid === 'string' ? data.decidedByUid : undefined,
            } satisfies ApprovalRequestRecord;
          })
          .sort((a, b) => (a.status === 'pending' ? -1 : 1) - (b.status === 'pending' ? -1 : 1));
        setActionRequests(docs);
      },
      () => {
        // Sin las reglas nuevas desplegadas, la sección queda vacía sin romper la app.
        setActionRequests([]);
      }
    );
    return () => unsub();
  }, [firebaseUser]);

  // Historial de ejecución (agent_runs): una entrada por cada agente ejecutado.
  useEffect(() => {
    if (!firebaseUser) {
      setAgentRuns([]);
      return;
    }
    const uid = firebaseUser.uid;
    const runsQuery = query(collection(db, 'agent_runs'), where('ownerUid', '==', uid));
    const unsub = onSnapshot(
      runsQuery,
      (snap) => {
        const docs = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              taskId: String(data.taskId ?? ''),
              agentId: isAgentId(data.agentId) ? data.agentId : 'scout',
              status: data.status === 'failed' ? ('failed' as const) : ('completed' as const),
              summary: String(data.summary ?? ''),
              elapsedMs: Number(data.elapsedMs) || 0,
              modelUsed: String(data.modelUsed ?? ''),
              confidence: Number(data.confidence) || 0,
              timeLabel: formatTimestampLabel(data.createdAt),
              sortKey: getTimestampMillis(data.createdAt),
            };
          })
          .sort((a, b) => b.sortKey - a.sortKey)
          .slice(0, 15);
        setAgentRuns(docs);
      },
      () => {
        // Sin reglas desplegadas, el historial persistente queda vacío de forma segura.
        setAgentRuns([]);
      }
    );
    return () => unsub();
  }, [firebaseUser]);

  // Costes de IA (ai_usage) y memoria de agentes (agent_memory) — degradan sin reglas nuevas.
  useEffect(() => {
    if (!firebaseUser) {
      setTokenStats({ total: 0, lastModel: '', series: [] });
      setMemoryCount(0);
      return;
    }
    const uid = firebaseUser.uid;
    const usageQuery = query(collection(db, 'ai_usage'), where('ownerUid', '==', uid));
    const unsubUsage = onSnapshot(
      usageQuery,
      (snap) => {
        const entries = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              model: String(data.model ?? ''),
              tokens: (Number(data.inputTokens) || 0) + (Number(data.outputTokens) || 0),
              sortKey: getTimestampMillis(data.createdAt),
            };
          })
          .sort((a, b) => b.sortKey - a.sortKey);
        setTokenStats({
          total: entries.reduce((sum, e) => sum + e.tokens, 0),
          lastModel: entries[0]?.model ?? '',
          series: entries.slice(0, 12).map((e) => e.tokens),
        });
      },
      () => {
        setTokenStats({ total: 0, lastModel: '', series: [] });
      }
    );
    const memoryQuery = query(collection(db, 'agent_memory'), where('ownerUid', '==', uid));
    const unsubMemory = onSnapshot(
      memoryQuery,
      (snap) => setMemoryCount(snap.size),
      () => setMemoryCount(0)
    );
    return () => {
      unsubUsage();
      unsubMemory();
    };
  }, [firebaseUser]);


  useEffect(() => {
    window.scrollTo(0, 0);
  }, [activeTab]);

  // Real-time Cloud Firestore listeners (only attached once authenticated)
  useEffect(() => {
    if (!authReady || !firebaseUser) {
      setCloudTasks([]);
      setCloudReports([]);
      setCloudEvents([]);
      return;
    }

    const uid = firebaseUser.uid;

    const tasksQuery = query(collection(db, 'ai_tasks'), where('ownerUid', '==', uid));
    const unsubTasks = onSnapshot(
      tasksQuery,
      (snap) => {
        const docs = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              sortKey: getTimestampMillis(data.createdAt),
              record: {
                id: d.id,
                ownerUid: String(data.ownerUid ?? uid),
                organizationId: String(data.organizationId ?? 'vants_global_hq'),
                userRole: data.userRole ?? 'head_coach',
                prompt: String(data.prompt ?? ''),
                targetAgent: data.targetAgent ?? 'scouting',
                priority: Number(data.priority ?? 3),
                reasoning: String(data.reasoning ?? ''),
                status: (data.status ?? 'pending_approval') as ApprovalStatus,
                toolName: String(data.toolName ?? 'none'),
                toolSummary: String(data.toolSummary ?? ''),
                responseText: String(data.responseText ?? ''),
                engineMode: (data.engineMode ?? 'server_gateway') as EngineMode,
                createdAtLabel: formatTimestampLabel(data.createdAt),
              } satisfies AiTaskRecord,
            };
          })
          .sort((a, b) => b.sortKey - a.sortKey)
          .map((item) => item.record);
        setCloudTasks(docs);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'ai_tasks');
      }
    );

    const reportsQuery = query(collection(db, 'scouting_reports'), where('ownerUid', '==', uid));
    const unsubReports = onSnapshot(
      reportsQuery,
      (snap) => {
        const docs = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              sortKey: getTimestampMillis(data.createdAt),
              record: {
                id: d.id,
                ownerUid: String(data.ownerUid ?? uid),
                taskId: String(data.taskId ?? ''),
                playerTag: String(data.playerTag ?? ''),
                gameTitle: String(data.gameTitle ?? ''),
                region: String(data.region ?? ''),
                performanceScore: Number(data.performanceScore ?? 0),
                strengths: Array.isArray(data.strengths) ? data.strengths.map(String) : [],
                riskFactors: Array.isArray(data.riskFactors) ? data.riskFactors.map(String) : [],
                recommendation: String(data.recommendation ?? ''),
                status: (data.status ?? 'pending_approval') as ApprovalStatus,
                createdAtLabel: formatTimestampLabel(data.createdAt),
              } satisfies ScoutingReportRecord,
            };
          })
          .sort((a, b) => b.sortKey - a.sortKey)
          .map((item) => item.record);
        setCloudReports(docs);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'scouting_reports');
      }
    );

    const eventsQuery = query(collection(db, 'match_events'), where('ownerUid', '==', uid));
    const unsubEvents = onSnapshot(
      eventsQuery,
      (snap) => {
        const docs = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              sortKey: getTimestampMillis(data.createdAt),
              record: {
                id: d.id,
                ownerUid: String(data.ownerUid ?? uid),
                provider: data.provider ?? 'riot',
                gameTitle: String(data.gameTitle ?? 'Valorant'),
                tournament: String(data.tournament ?? ''),
                region: String(data.region ?? 'LATAM'),
                mvpTag: String(data.mvpTag ?? ''),
                score: String(data.score ?? '2-0'),
                status: data.status === 'ingested' ? 'ingested' : 'processed',
                linkedTaskId: String(data.linkedTaskId ?? ''),
                createdAtLabel: formatTimestampLabel(data.createdAt),
              } satisfies MatchEventRecord,
            };
          })
          .sort((a, b) => b.sortKey - a.sortKey)
          .map((item) => item.record);
        setCloudEvents(docs);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'match_events');
      }
    );

    return () => {
      unsubTasks();
      unsubReports();
      unsubEvents();
    };
  }, [authReady, firebaseUser]);

  const rawTasks = firebaseUser ? cloudTasks : localTasks;
  const tasks: AiTaskRecord[] = rawTasks.map((t) => {
    const rich = richPayloads[t.id];
    const matchingReport = (firebaseUser ? cloudReports : localReports).find(
      (r) => r.taskId === t.id
    );
    return {
      ...t,
      scoutingReport:
        t.scoutingReport ??
        rich?.scoutingReport ??
        (matchingReport
          ? {
              playerTag: matchingReport.playerTag,
              gameTitle: matchingReport.gameTitle,
              region: matchingReport.region,
              performanceScore: matchingReport.performanceScore,
              strengths: matchingReport.strengths,
              riskFactors: matchingReport.riskFactors,
              recommendation: matchingReport.recommendation,
            }
          : undefined),
      sponsorRoi: t.sponsorRoi ?? rich?.sponsorRoi,
      discordAlert: t.discordAlert ?? rich?.discordAlert,
      tacticalPlan: t.tacticalPlan ?? rich?.tacticalPlan,
      platformBlueprint: t.platformBlueprint ?? rich?.platformBlueprint,
      competitiveBenchmark: t.competitiveBenchmark ?? rich?.competitiveBenchmark,
    };
  });

  const reports = firebaseUser ? cloudReports : localReports;
  const events = firebaseUser ? cloudEvents : localEvents;
  const pendingCount = tasks.filter((t) => t.status === 'pending_approval').length;
  const latestTask = tasks.find((t) => t.id === latestTaskId) ?? tasks[0] ?? null;

  async function handleSignIn() {
    setAuthLoading(true);
    setAuthError(null);
    const recaptchaCheck = executeRecaptchaLoginCheck();
    try {
      await signInWithPopup(auth, googleProvider);
      const recaptchaResult = await recaptchaCheck;
      if (recaptchaResult.token) {
        void assessRecaptchaTokenOnServer(recaptchaResult.token, 'LOGIN');
      }
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'No se pudo completar el inicio de sesión con Google.'
      );
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleSignOut() {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signOut(auth);
      setLatestTaskId(localTasks[0]?.id ?? null);
    } finally {
      setAuthLoading(false);
    }
  }

  async function persistExecution(
    request: TaskRequest,
    execution: VantsExecutionResult,
    webhookMeta?: {
      provider: MatchEventProvider;
      gameTitle: string;
      tournament: string;
      region: string;
      mvpTag: string;
      score: string;
    }
  ) {
    const taskId = buildFirestoreSafeId('task');
    const reportId = execution.scoutingReport ? buildFirestoreSafeId('rep') : null;
    const eventId = webhookMeta ? buildFirestoreSafeId('evt') : null;
    const { toolName, toolSummary } = summarizeToolTrace(execution);

    setRichPayloads((prev) => ({
      ...prev,
      [taskId]: {
        scoutingReport: execution.scoutingReport,
        sponsorRoi: execution.sponsorRoi,
        discordAlert: execution.discordAlert,
        tacticalPlan: execution.tacticalPlan,
        platformBlueprint: execution.platformBlueprint,
        competitiveBenchmark: execution.competitiveBenchmark,
      },
    }));
    setLatestTaskId(taskId);

    if (firebaseUser) {
      const batch = writeBatch(db);
      const taskPayload = buildAiTaskFirestorePayload({
        ownerUid: firebaseUser.uid,
        organizationId: request.organizationId,
        userRole: request.userRole,
        prompt: request.prompt,
        targetAgent: execution.decision.targetAgent,
        priority: execution.decision.priority,
        reasoning: execution.decision.reasoning,
        toolName,
        toolSummary,
        responseText: execution.responseText,
        engineMode: execution.engineMode,
      });

      batch.set(doc(db, 'ai_tasks', taskId), {
        ...taskPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (reportId && execution.scoutingReport) {
        const reportPayload = buildScoutingReportFirestorePayload({
          ownerUid: firebaseUser.uid,
          taskId,
          report: execution.scoutingReport,
        });
        batch.set(doc(db, 'scouting_reports', reportId), {
          ...reportPayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      if (eventId && webhookMeta) {
        const eventPayload = buildMatchEventFirestorePayload({
          ownerUid: firebaseUser.uid,
          ...webhookMeta,
          linkedTaskId: taskId,
        });
        batch.set(doc(db, 'match_events', eventId), {
          ...eventPayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `ai_tasks/${taskId}`);
      }
      return;
    }

    // Unauthenticated preview session state
    const nowLabel = new Date().toLocaleTimeString('es-419', {
      hour: '2-digit',
      minute: '2-digit',
    });

    const newTask: AiTaskRecord = {
      id: taskId,
      ownerUid: 'local_preview',
      organizationId: request.organizationId,
      userRole: request.userRole,
      prompt: request.prompt,
      targetAgent: execution.decision.targetAgent,
      priority: execution.decision.priority,
      reasoning: execution.decision.reasoning,
      status: 'pending_approval',
      toolName,
      toolSummary,
      responseText: execution.responseText,
      engineMode: execution.engineMode,
      createdAtLabel: nowLabel,
      scoutingReport: execution.scoutingReport,
      sponsorRoi: execution.sponsorRoi,
      discordAlert: execution.discordAlert,
      tacticalPlan: execution.tacticalPlan,
      platformBlueprint: execution.platformBlueprint,
      competitiveBenchmark: execution.competitiveBenchmark,
    };

    setLocalTasks((prev) => [newTask, ...prev]);

    if (reportId && execution.scoutingReport) {
      const newReport: ScoutingReportRecord = {
        id: reportId,
        ownerUid: 'local_preview',
        taskId,
        ...execution.scoutingReport,
        status: 'pending_approval',
        createdAtLabel: nowLabel,
      };
      setLocalReports((prev) => [newReport, ...prev]);
    }

    if (eventId && webhookMeta) {
      const newEvent: MatchEventRecord = {
        id: eventId,
        ownerUid: 'local_preview',
        ...webhookMeta,
        status: 'processed',
        linkedTaskId: taskId,
        createdAtLabel: nowLabel,
      };
      setLocalEvents((prev) => [newEvent, ...prev]);
    }
  }

  async function parseJsonOrNull<T>(response: Response): Promise<T | null> {
    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return null;
    }
    try {
      return (await response.json()) as T;
    } catch {
      return null;
    }
  }

  async function runMissionEngine(
    request: TaskRequest
  ): Promise<{ execution: VantsExecutionResult; mission: ChatSendResult['mission'] }> {
    if (!orchestratorRef.current) {
      throw new Error('El motor multiagente se está inicializando; reintenta en unos segundos.');
    }
    const outcome = await orchestratorRef.current.executeMission({
      organizationId: request.organizationId,
      userId: firebaseUser?.uid ?? 'local_preview',
      userRole: request.userRole,
      prompt: request.prompt,
      targetPlatform: request.targetPlatform,
      contextData: request.contextData,
    });
    if (missionRepo instanceof LocalMissionRepository) {
      setActionRequests([...missionRepo.approvals]);
      setAgentRuns(
        [...missionRepo.runs]
          .slice(0, 15)
          .map((run) => ({ ...run }))
      );
      const usage = [...missionRepo.usage];
      setTokenStats({
        total: usage.reduce((sum, u) => sum + (u.inputTokens ?? 0) + (u.outputTokens ?? 0), 0),
        lastModel: usage[0]?.model ?? '',
        series: usage.slice(0, 12).map((u) => (u.inputTokens ?? 0) + (u.outputTokens ?? 0)),
      });
      setMemoryCount(missionRepo.memories.length);
    }
    return {
      execution: missionToLegacyExecution(outcome),
      mission: {
        mode: outcome.mission.mode,
        confidence: outcome.mission.confidence,
        approvalCount: outcome.approvalRequests.length,
        agents: missionAgentSummaries(outcome).map((s) => ({ label: s.label, status: s.status })),
      },
    };
  }

  async function runExecution(
    request: TaskRequest
  ): Promise<{ execution: VantsExecutionResult; mission: ChatSendResult['mission'] }> {
    if (engineMode === 'firebase_ai_logic') {
      return runMissionEngine(request);
    }
    const recaptcha = await executeRecaptchaAction('submit');
    const response = await fetch('/api/vants/dispatch', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(recaptcha.token ? { 'X-Recaptcha-Token': recaptcha.token } : {}),
      },
      body: JSON.stringify(request),
    });
    const data = await parseJsonOrNull<VantsExecutionResult & { message?: string }>(response);
    if (!data) {
      // Static hosting (e.g. Cloudflare Pages / Firebase Hosting) serves index.html for /api/*;
      // run the real multi-agent engine directly from the client (deterministic fallback included).
      return runMissionEngine(request);
    }
    if (!response.ok) {
      throw new Error(data.message ?? 'Error al despachar la solicitud en VANTS Core.');
    }
    return { execution: data, mission: undefined };
  }

  async function handleDispatchTask(request: TaskRequest) {
    if (agentsPaused) {
      setDispatchError('⛔ Agentes en pausa. Reactívalos desde el Centro de Agentes.');
      return;
    }
    setIsDispatching(true);
    setDispatchError(null);
    try {
      const { execution } = await runExecution(request);
      await persistExecution(request, execution);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'No se pudo completar la ejecución del agente.';
      setDispatchError(
        engineMode === 'firebase_ai_logic'
          ? `${message} Verifica que Firebase AI Logic esté habilitado en tu proyecto o cambia el motor a "Gateway Seguro".`
          : message
      );
    } finally {
      setIsDispatching(false);
    }
  }

  async function handleChatSend(request: TaskRequest): Promise<ChatSendResult> {
    if (agentsPaused) {
      return { ok: false, message: '⛔ Agentes en pausa. Reactívalos desde el Centro de Agentes.' };
    }
    try {
      const { execution, mission } = await runExecution(request);
      await persistExecution(request, execution);
      return { ok: true, execution, mission };
    } catch (err) {
      return {
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'No se pudo ejecutar la orden en el motor de agentes.',
      };
    }
  }

  async function handleActionDecision(
    requestId: string,
    decision: ApprovalDecision
  ): Promise<boolean> {
    const repo = missionRepo;
    if (!repo) return false;
    const result = await repo.decideApprovalRequest(requestId, decision, firebaseUser?.uid ?? 'local_preview');
    if (result.ok && repo instanceof LocalMissionRepository) {
      setActionRequests([...repo.approvals]);
    }
    return result.ok;
  }

  async function handleTriggerWebhook(payload: {
    provider: MatchEventProvider;
    gameTitle: string;
    tournament: string;
    region: string;
    mvpTag: string;
    score: string;
  }) {
    setIsDispatching(true);
    setDispatchError(null);
    try {
      const recaptcha = await executeRecaptchaAction('WEBHOOK_SIMULATE');
      const syntheticRequest: TaskRequest = {
        organizationId: 'vants_global_hq',
        userRole: 'automated_tournament_system',
        prompt: `Webhook ${payload.provider.toUpperCase()} · ${payload.tournament} (${payload.score}) · Evaluar MVP ${payload.mvpTag} (${payload.gameTitle}, ${payload.region})`,
        contextData: payload,
      };

      const response = await fetch('/api/vants/webhooks/match-finished', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(recaptcha.token ? { 'X-Recaptcha-Token': recaptcha.token } : {}),
        },
        body: JSON.stringify(payload),
      });
      const data = await parseJsonOrNull<{
        execution?: VantsExecutionResult;
        message?: string;
      }>(response);

      let execution: VantsExecutionResult;
      if (!data) {
        execution = await vantsFirebaseAiOrchestrator.execute(syntheticRequest);
      } else if (!response.ok || !data.execution) {
        throw new Error(data.message ?? 'Error al procesar el webhook de partida finalizada.');
      } else {
        execution = data.execution;
      }

      await persistExecution(syntheticRequest, execution, payload);
    } catch (err) {
      setDispatchError(
        err instanceof Error ? err.message : 'No se pudo procesar el webhook del torneo.'
      );
    } finally {
      setIsDispatching(false);
    }
  }

  async function handleTaskDecision(taskId: string, decision: 'approved' | 'rejected') {
    const linkedReport = reports.find((r) => r.taskId === taskId);

    if (firebaseUser) {
      try {
        await updateDoc(doc(db, 'ai_tasks', taskId), {
          status: decision,
          updatedAt: serverTimestamp(),
        });
        if (linkedReport && linkedReport.status === 'pending_approval') {
          await updateDoc(doc(db, 'scouting_reports', linkedReport.id), {
            status: decision,
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `ai_tasks/${taskId}`);
      }
      return;
    }

    setLocalTasks((prev) =>
      prev.map((t) =>
        t.id === taskId && t.status === 'pending_approval' ? { ...t, status: decision } : t
      )
    );
    if (linkedReport) {
      setLocalReports((prev) =>
        prev.map((r) =>
          r.id === linkedReport.id && r.status === 'pending_approval'
            ? { ...r, status: decision }
            : r
        )
      );
    }
  }

  async function handleReportDecision(
    reportId: string,
    taskId: string,
    decision: 'approved' | 'rejected'
  ) {
    if (firebaseUser) {
      try {
        await updateDoc(doc(db, 'scouting_reports', reportId), {
          status: decision,
          updatedAt: serverTimestamp(),
        });
        const parentTask = tasks.find((t) => t.id === taskId);
        if (parentTask && parentTask.status === 'pending_approval') {
          await updateDoc(doc(db, 'ai_tasks', taskId), {
            status: decision,
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `scouting_reports/${reportId}`);
      }
      return;
    }

    setLocalReports((prev) =>
      prev.map((r) =>
        r.id === reportId && r.status === 'pending_approval' ? { ...r, status: decision } : r
      )
    );
    setLocalTasks((prev) =>
      prev.map((t) =>
        t.id === taskId && t.status === 'pending_approval' ? { ...t, status: decision } : t
      )
    );
  }

  function handleFocusNewOrder() {
    setActiveTab('command');
    setMobileMenuOpen(false);
    setTimeout(() => {
      promptInputRef.current?.focus();
    }, 60);
  }

  function handleOpenChat(agentId?: string) {
    setChatInitialAgentId(agentId ?? null);
    setChatOpen(true);
    setMobileMenuOpen(false);
  }

  function handleLaunchOrderFromHub(request: TaskRequest) {
    setActiveTab('command');
    setMobileMenuOpen(false);
    void handleDispatchTask(request);
  }

  const currentNav = NAV_ITEMS.find((item) => item.id === activeTab) ?? NAV_ITEMS[0];

  function renderNavIcon(id: NavTab) {
    switch (id) {
      case 'agentes':
        return <Bot className="w-4 h-4 shrink-0" aria-hidden="true" />;
      case 'command':
        return <Terminal className="w-4 h-4 shrink-0" aria-hidden="true" />;
      case 'approvals':
        return <ListChecks className="w-4 h-4 shrink-0" aria-hidden="true" />;
      case 'scouting':
        return <Crosshair className="w-4 h-4 shrink-0" aria-hidden="true" />;
      case 'events':
        return <Radio className="w-4 h-4 shrink-0" aria-hidden="true" />;
      case 'platforms':
        return <Globe className="w-4 h-4 shrink-0" aria-hidden="true" />;
      case 'competitive':
        return <Trophy className="w-4 h-4 shrink-0" aria-hidden="true" />;
      case 'architecture':
        return <Layers className="w-4 h-4 shrink-0" aria-hidden="true" />;
    }
  }

  return (
    <div className="min-h-screen vants-tactical-bg text-zinc-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen border-r border-zinc-800/80 bg-[#0C0C10]/95 backdrop-blur-md">
        <div className="h-16 px-5 border-b border-zinc-800/80 flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-zinc-950 border border-red-500/40 p-1.5 flex items-center justify-center shrink-0 shadow-sm shadow-red-900/40">
            <img src={`${import.meta.env.BASE_URL}vants-logo.png`} alt="VANTS" className="w-full h-full object-contain" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold tracking-tight text-zinc-50 leading-none">
              VANTS Core
            </div>
            <div className="text-[11px] font-mono text-red-400/90 mt-1 truncate">
              Multi-Agent Orchestrator
            </div>
          </div>
        </div>

        <nav aria-label="Navegación principal" className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition-all whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500 ${
                  isActive
                    ? 'bg-gradient-to-r from-[#DC2626]/20 to-transparent text-zinc-50 border border-red-500/50 shadow-sm shadow-red-950/50'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900/80 border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <span className={isActive ? 'text-red-400' : 'text-zinc-500'}>
                    {renderNavIcon(item.id)}
                  </span>
                  <span className="truncate">{item.label}</span>
                  {item.id === 'agentes' && (
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse shrink-0"
                      aria-hidden="true"
                      title="Agentes en vivo"
                    />
                  )}
                </span>
                {item.id === 'approvals' && pendingCount > 0 && (
                  <span className="font-mono text-xs font-semibold text-amber-400 tabular-nums">
                    {pendingCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-zinc-800/80 space-y-2 text-xs">
          <div className="rounded-lg border border-zinc-800 bg-[#09090B] px-3 py-2.5 space-y-1">
            <div className="flex items-center gap-1.5 font-medium text-emerald-300">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" aria-hidden="true" />
              Sistema operativo
            </div>
            <div className="font-mono text-[10px] text-zinc-500">
              Última actividad: {agentRuns[0]?.timeLabel ?? tasks[0]?.createdAtLabel ?? '—'}
            </div>
          </div>
          <div className="font-mono uppercase text-zinc-500">Persistencia Firestore</div>
          <div className="font-medium text-zinc-200 truncate">
            {firebaseUser ? firebaseUser.email ?? 'Usuario autenticado' : 'Sesión local (vista previa)'}
          </div>
          <div className="font-mono text-[11px] text-zinc-500 truncate">
            {firebaseConfig.projectId}
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-72 max-w-[85vw] bg-[#0C0C10] border-r border-zinc-800 flex flex-col z-10">
            <div className="h-16 px-4 border-b border-zinc-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-zinc-950 border border-red-500/40 p-1 flex items-center justify-center">
                  <img src={`${import.meta.env.BASE_URL}vants-logo.png`} alt="VANTS" className="w-full h-full object-contain" />
                </div>
                <span className="text-sm font-bold text-zinc-50">VANTS Core</span>
              </div>
              <button
                type="button"
                aria-label="Cerrar menú"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-100 cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <nav aria-label="Navegación móvil" className="flex-1 p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 rounded-md px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      isActive
                        ? 'bg-[#DC2626]/15 text-zinc-50 border border-red-600/50'
                        : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900 border border-transparent'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <span className={isActive ? 'text-red-500' : 'text-zinc-500'}>
                        {renderNavIcon(item.id)}
                      </span>
                      <span>{item.label}</span>
                    </span>
                    {item.id === 'approvals' && pendingCount > 0 && (
                      <span className="font-mono text-xs font-semibold text-amber-400 tabular-nums">
                        {pendingCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean 3-Zone Top Bar */}
        <header className="h-16 border-b border-zinc-800 bg-[#111114] px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <button
              type="button"
              aria-label="Abrir navegación"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-1 rounded-md text-zinc-300 hover:text-white hover:bg-zinc-800 cursor-pointer"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>
            {activeTab !== 'agentes' && (
              <h1 className="text-sm sm:text-base font-semibold text-zinc-100 truncate hidden sm:block">
                {currentNav.sectionTitle}
              </h1>
            )}
            <div className="hidden md:flex items-center gap-2 rounded-md border border-zinc-800 bg-[#09090B] px-3 py-2 flex-1 max-w-md min-w-0">
              <Search className="w-3.5 h-3.5 text-zinc-500 shrink-0" aria-hidden="true" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar en VANTS Core..."
                aria-label="Buscar en VANTS Core"
                className="bg-transparent text-xs text-zinc-200 placeholder:text-zinc-600 focus:outline-none flex-1 min-w-0"
              />
              <kbd className="hidden lg:inline font-mono text-[9px] text-zinc-600 border border-zinc-800 rounded px-1">
                ⌘K
              </kbd>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('approvals')}
              aria-label={`Cola HITL: ${pendingCount} pendientes`}
              className="relative p-2 rounded-md border border-zinc-800 bg-[#09090B] text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer shrink-0"
            >
              <Bell className="w-4 h-4" aria-hidden="true" />
              {pendingCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] rounded-full bg-[#DC2626] text-white text-[9px] font-bold grid place-items-center px-1">
                  {pendingCount}
                </span>
              )}
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {firebaseUser ? (
              <button
                type="button"
                disabled={authLoading}
                onClick={() => void handleSignOut()}
                aria-label="Cerrar sesión"
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Cerrar sesión</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={authLoading}
                onClick={() => void handleSignIn()}
                aria-label="Conectar con Google"
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 hover:border-zinc-500 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500"
              >
                <LogIn className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Conectar<span className="hidden sm:inline"> Google</span></span>
              </button>
            )}

            <button
              type="button"
              onClick={handleFocusNewOrder}
              aria-label="Nueva orden"
              className="inline-flex items-center gap-1.5 rounded-md bg-[#DC2626] hover:bg-[#B91C1C] px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-white transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Nueva<span className="hidden sm:inline"> orden</span></span>
            </button>
          </div>
        </header>

        {authError && (
          <div
            role="alert"
            className="mx-4 sm:mx-6 mt-4 rounded-md border border-red-800/80 bg-red-950/40 px-4 py-2.5 text-xs text-red-200"
          >
            {authError}
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {activeTab === 'agentes' && (
            <AgentsHubView
              tasks={tasks}
              reportsCount={reports.length}
              eventsCount={events.length}
              engineMode={engineMode}
              isDispatching={isDispatching}
              agentsPaused={agentsPaused}
              onPauseToggle={() => setAgentsPaused((prev) => !prev)}
              appCheckConfigured={appCheckConfigured}
              runs={agentRuns}
              tokenStats={tokenStats}
              memoryCount={memoryCount}
              searchQuery={searchQuery}
              onQuickDispatch={(request) => void handleDispatchTask(request)}
              onOpenChat={handleOpenChat}
              onOpenTab={(tab) => {
                if (tab === 'command') {
                  handleFocusNewOrder();
                  return;
                }
                setActiveTab(tab);
              }}
            />
          )}

          {activeTab === 'command' && (
            <>
              <SixAgentMatrixHud
                tasks={tasks}
                reportsCount={reports.length}
                eventsCount={events.length}
                engineMode={engineMode}
                isDispatching={isDispatching}
                onQuickDispatch={(prompt) =>
                  void handleDispatchTask({
                    organizationId: 'vants_global_hq',
                    userRole: 'head_coach',
                    prompt,
                  })
                }
                onOpenApprovals={() => setActiveTab('approvals')}
              />
              <VantsCommandCenter
                tasks={tasks}
                reportsCount={reports.length}
                eventsCount={events.length}
                engineMode={engineMode}
                onEngineModeChange={setEngineMode}
                isDispatching={isDispatching}
                dispatchError={dispatchError}
                latestTask={latestTask}
                onDispatchTask={handleDispatchTask}
                onTriggerWebhook={handleTriggerWebhook}
                onDecision={handleTaskDecision}
                promptInputRef={promptInputRef}
              />
            </>
          )}

          {activeTab === 'approvals' && (
            <VantsApprovalQueue
              tasks={tasks}
              onDecision={handleTaskDecision}
              actionRequests={actionRequests}
              onActionDecision={handleActionDecision}
              executionRuns={agentRuns}
            />
          )}

          {activeTab === 'scouting' && (
            <VantsScoutingReportsView
              reports={reports}
              onDecision={handleReportDecision}
            />
          )}

          {activeTab === 'events' && (
            <VantsMatchEventsView
              events={events}
              isDispatching={isDispatching}
              onTriggerWebhook={handleTriggerWebhook}
            />
          )}

          {activeTab === 'platforms' && (
            <VantsOmniPlatformView
              projectId={firebaseConfig.projectId}
              isDispatching={isDispatching}
              onLaunchOrder={handleLaunchOrderFromHub}
            />
          )}

          {activeTab === 'competitive' && (
            <VantsCompetitiveHubView
              isDispatching={isDispatching}
              onLaunchOrder={handleLaunchOrderFromHub}
            />
          )}

          {activeTab === 'architecture' && (
            <VantsArchitectureView
              projectId={firebaseConfig.projectId}
              isSignedIn={Boolean(firebaseUser)}
              userEmail={firebaseUser?.email ?? null}
              firebaseUser={firebaseUser}
              onRequestSignIn={() => void handleSignIn()}
            />
          )}
        </main>
      </div>

      {/* Botón flotante del chat VANTS AI */}
      {!chatOpen && (
        <button
          type="button"
          onClick={() => handleOpenChat()}
          aria-label="Abrir chat de VANTS AI"
          className="vants-chat-fab fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full bg-[#DC2626] hover:bg-[#B91C1C] px-4 py-3 text-sm font-semibold text-white shadow-xl shadow-red-950/50 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400"
        >
          <span className="vants-fab-ring absolute inset-0 rounded-full" aria-hidden="true" />
          <Bot className="w-5 h-5" aria-hidden="true" />
          <span className="hidden sm:inline">VANTS AI</span>
        </button>
      )}

      {/* Chat VANTS AI · Guía Web + 6 agentes */}
      <VantsAiChat
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        initialAgentId={chatInitialAgentId}
        onConsumeInitialAgent={() => setChatInitialAgentId(null)}
        onSend={handleChatSend}
        onOpenApprovals={() => {
          setChatOpen(false);
          setActiveTab('approvals');
        }}
      />
    </div>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <VantsCoreApp />
    </ErrorBoundary>
  );
}

export default App;
