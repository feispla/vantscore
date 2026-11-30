export type AgentDomain =
  | 'scouting'
  | 'sponsorship'
  | 'community'
  | 'tactics'
  | 'platform_ops'
  | 'competitive_intel';

export type VantsUserRole =
  | 'head_coach'
  | 'cmo'
  | 'community_manager'
  | 'automated_tournament_system'
  | 'esports_director'
  | 'platform_architect';

export type TargetPlatform = 'all' | 'web' | 'android' | 'desktop';

export type ApprovalStatus = 'pending_approval' | 'approved' | 'rejected';

export type EngineMode = 'server_gateway' | 'firebase_ai_logic';

export type MatchEventProvider =
  | 'riot'
  | 'steam'
  | 'faceit'
  | 'twitch'
  | 'youtube'
  | 'discord';

export interface OrchestratorDecision {
  targetAgent: AgentDomain;
  priority: number; // 1-5
  reasoning: string;
}

export interface ScoutingReport {
  playerTag: string;
  gameTitle: string;
  region: string;
  performanceScore: number; // 0-100
  strengths: string[];
  riskFactors: string[];
  recommendation: string;
}

export interface TacticalMatchupPlan {
  gameTitle: string;
  mapOrMode: string;
  opponentStyle: string;
  region: string;
  projectedWinRatePct: number;
  draftPriority: string[];
  counterActions: string[];
  scrimFocus: string;
}

export interface PlatformBlueprintResult {
  platform: TargetPlatform;
  focusArea: string;
  stackSummary: string;
  targetLatencyMs: number;
  securityControls: string[];
  syncArchitecture: string[];
  deliverables: string[];
}

export interface CompetitiveBenchmarkResult {
  vertical: string;
  primaryCompetitor: string;
  vantsEdgeSummary: string;
  differentiationLevers: string[];
  competitorWeaknesses: string[];
  monetizationAngle: string;
}

export interface TaskRequest {
  organizationId: string;
  userRole: VantsUserRole;
  targetPlatform?: TargetPlatform;
  prompt: string;
  contextData?: Record<string, unknown>;
}

export interface PlayerTelemetry {
  playerTag: string;
  gameTitle: string;
  region: string;
  matchesAnalyzed: number;
  winRatePct: number;
  kdaRatio: number;
  headshotPct?: number;
  avgCombatScore: number;
  clutchWinRatePct?: number;
  source: 'verified_mock' | 'regional_fallback';
  note?: string;
}

export interface SponsorRoiResult {
  brandName: string;
  logoScreenSeconds: number;
  avgConcurrentViewers: number;
  cpmUsd: number;
  exposureBlocks30s: number;
  equivalentImpressions: number;
  estimatedMediaValueUsd: number;
}

export interface DiscordAlertPayload {
  status: 'simulated' | 'sent';
  channel: string;
  message: string;
  payloadPreview: string;
  httpCode?: number;
}

export type VantsToolName =
  | 'fetchPlayerTelemetry'
  | 'calculateSponsorRoi'
  | 'publishDiscordAlert'
  | 'simulateMatchupPlan'
  | 'inspectPlatformBlueprint'
  | 'benchmarkCompetitors';

export interface VantsToolTrace {
  name: VantsToolName;
  args: Record<string, unknown>;
  result:
    | PlayerTelemetry
    | SponsorRoiResult
    | DiscordAlertPayload
    | TacticalMatchupPlan
    | PlatformBlueprintResult
    | CompetitiveBenchmarkResult
    | Record<string, unknown>;
}

export type VantsAgentName =
  | 'ScoutAgent'
  | 'SponsorAgent'
  | 'CommunityAgent'
  | 'TacticsAgent'
  | 'PlatformOpsAgent'
  | 'IntelAgent';

export interface VantsExecutionResult {
  decision: OrchestratorDecision;
  agentName: VantsAgentName;
  modelUsed: string;
  status: 'pending_approval';
  toolTrace: VantsToolTrace[];
  responseText: string;
  scoutingReport?: ScoutingReport;
  sponsorRoi?: SponsorRoiResult;
  discordAlert?: DiscordAlertPayload;
  tacticalPlan?: TacticalMatchupPlan;
  platformBlueprint?: PlatformBlueprintResult;
  competitiveBenchmark?: CompetitiveBenchmarkResult;
  elapsedMs: number;
  engineMode: EngineMode;
}

export interface AiTaskRecord {
  id: string;
  ownerUid: string;
  organizationId: string;
  userRole: VantsUserRole;
  prompt: string;
  targetAgent: AgentDomain;
  priority: number;
  reasoning: string;
  status: ApprovalStatus;
  toolName: string;
  toolSummary: string;
  responseText: string;
  engineMode: EngineMode;
  createdAtLabel: string;
  scoutingReport?: ScoutingReport;
  sponsorRoi?: SponsorRoiResult;
  discordAlert?: DiscordAlertPayload;
  tacticalPlan?: TacticalMatchupPlan;
  platformBlueprint?: PlatformBlueprintResult;
  competitiveBenchmark?: CompetitiveBenchmarkResult;
}

export interface ScoutingReportRecord extends ScoutingReport {
  id: string;
  ownerUid: string;
  taskId: string;
  status: ApprovalStatus;
  createdAtLabel: string;
}

export interface MatchEventRecord {
  id: string;
  ownerUid: string;
  provider: MatchEventProvider;
  gameTitle: string;
  tournament: string;
  region: string;
  mvpTag: string;
  score: string;
  status: 'ingested' | 'processed';
  linkedTaskId: string;
  createdAtLabel: string;
}
