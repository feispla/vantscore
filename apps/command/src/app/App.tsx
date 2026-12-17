import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Shield, Terminal } from 'lucide-react';
import { Shell } from '../components/layout/Shell';
import { CommandCenter } from '../pages/CommandCenter';
import { AgentControl } from '../pages/AgentControl';
import { Orchestrator } from '../pages/Orchestrator';
import { MissionControl } from '../pages/MissionControl';
import { AutomationStudio, WorkflowBuilder } from '../pages/AutomationsAndWorkflows';
import { IntegrationsView, MemoryCenter } from '../pages/MemoryAndIntegrations';
import { AnalyticsView, SecurityCenter, SystemMonitor, SystemSettings } from '../pages/SecurityMonitorAnalyticsSettings';
import { createCommandApi } from '../services/api';
import type {
  AgentRecord,
  AnalyticsOverviewResponse,
  DlqEventRecord,
  IntegrationRecord,
  MissionRecord,
  NavRouteId,
  OrchestratorGraphResponse,
  PreviewActor,
  SecurityAuditResponse,
  SystemEventRecord,
  SystemHealthResponse,
  WorkflowRecord,
  WorkflowRunRecord,
} from '../types/command';

type AuthMode = 'detecting' | 'preview_fixture' | 'production_github';

export function App() {
  const [authMode, setAuthMode] = useState<AuthMode>('detecting');
  const [prodAuthed, setProdAuthed] = useState(false);
  const [route, setRoute] = useState<NavRouteId>('command');
  const [token, setToken] = useState<string>('preview-owner-token');
  const [selectedAgentId, setSelectedAgentId] = useState<string>('scout');
  const [selectedOrchMissionId, setSelectedOrchMissionId] = useState<string>('');
  const [editingWorkflow, setEditingWorkflow] = useState<WorkflowRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [sseConnected, setSseConnected] = useState(false);

  const [actor, setActor] = useState<PreviewActor | null>(null);
  const [health, setHealth] = useState<SystemHealthResponse | null>(null);
  const [agents, setAgents] = useState<AgentRecord[]>([]);
  const [missions, setMissions] = useState<MissionRecord[]>([]);
  const [graph, setGraph] = useState<OrchestratorGraphResponse | null>(null);
  const [workflows, setWorkflows] = useState<WorkflowRecord[]>([]);
  const [wfRuns, setWfRuns] = useState<WorkflowRunRecord[]>([]);
  const [integrations, setIntegrations] = useState<IntegrationRecord[]>([]);
  const [security, setSecurity] = useState<SecurityAuditResponse | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsOverviewResponse | null>(null);
  const [dlqItems, setDlqItems] = useState<DlqEventRecord[]>([]);
  const [liveEvents, setLiveEvents] = useState<SystemEventRecord[]>([]);

  // Auto-detect Production (ai.vants.cc with real GitHub OAuth /auth/session) vs isolated Preview
  useEffect(() => {
    let alive = true;
    fetch('/auth/session', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(async (r) => {
        const ct = r.headers.get('content-type') || '';
        if (r.ok && ct.includes('application/json')) {
          const data = await r.json();
          if (typeof data?.authenticated === 'boolean') {
            if (!alive) return;
            setToken('');
            setAuthMode('production_github');
            setProdAuthed(Boolean(data.authenticated));
            return;
          }
        }
        if (alive) setAuthMode('preview_fixture');
      })
      .catch(() => {
        if (alive) setAuthMode('preview_fixture');
      });
    return () => {
      alive = false;
    };
  }, []);

  const canLoadData = authMode === 'preview_fixture' || (authMode === 'production_github' && prodAuthed);
  const effectiveToken = authMode === 'production_github' ? '' : token;
  const api = useMemo(() => createCommandApi(effectiveToken), [effectiveToken]);

  const refreshAll = useCallback(async () => {
    if (!canLoadData) return;
    setLoading(true);
    try {
      const [who, sys, ag, ms, gr, wf, intg, sec, an, dlq] = await Promise.all([
        api.whoami(),
        api.systemHealth(),
        api.listAgents(),
        api.listMissions(50),
        api.orchestratorGraph(selectedOrchMissionId || undefined),
        api.listWorkflows(),
        api.listIntegrations(),
        api.securityAudit(),
        api.analyticsOverview(),
        api.listDlq(),
      ]);
      setActor(who);
      setHealth(sys);
      setAgents(ag.agents);
      setMissions(ms.missions);
      setGraph(gr);
      setWorkflows(wf.workflows);
      setWfRuns(wf.runs);
      setIntegrations(intg.integrations);
      setSecurity(sec);
      setAnalytics(an);
      setDlqItems(dlq.items);
    } finally {
      setLoading(false);
    }
  }, [api, canLoadData, selectedOrchMissionId]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  // Real SSE live subscription (/api/v1/events/stream with automatic EventSource Last-Event-ID reconnect)
  useEffect(() => {
    if (!canLoadData) return;
    let lastConnectedAt = 0;
    const sseUrl =
      authMode === 'production_github'
        ? '/api/v1/events/stream'
        : `/api/v1/events/stream?token=${encodeURIComponent(effectiveToken)}`;
    const es = new EventSource(sseUrl, { withCredentials: true });
    es.addEventListener('connected', () => {
      lastConnectedAt = Date.now();
      setSseConnected(true);
    });
    es.addEventListener('snapshot', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data);
        if (Array.isArray(parsed?.events)) setLiveEvents(parsed.events);
      } catch {}
    });
    es.onerror = () => {
      if (Date.now() - lastConnectedAt > 12000) setSseConnected(false);
    };
    return () => {
      es.close();
      setSseConnected(false);
    };
  }, [authMode, canLoadData, effectiveToken]);

  const handleLogout = async () => {
    await fetch('/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => null);
    setProdAuthed(false);
    setActor(null);
  };

  const handleOpenAgent = (id: string) => {
    setSelectedAgentId(id);
    setRoute('agents');
  };

  const handleExecuteMission = async (payload: { objective: string; targetAgent?: string; priority?: string; simulateTimeoutOnce?: boolean }) => {
    const m = await api.createMission(payload);
    setSelectedOrchMissionId(m.missionId);
    await refreshAll();
    return m;
  };

  if (authMode === 'detecting') {
    return (
      <div className="min-h-screen bg-[#090909] text-[#F5F5F5] flex items-center justify-center font-mono-tech text-[12px] text-[#929292]">
        INICIALIZANDO VANTS.AI.CC COMMAND CENTER...
      </div>
    );
  }

  // Production Zero-Trust GitHub OAuth Sign-In Screen (ai.vants.cc)
  if (authMode === 'production_github' && !prodAuthed) {
    const authErr = new URLSearchParams(window.location.search).get('auth_error');
    return (
      <div className="min-h-screen bg-[#090909] text-[#F5F5F5] flex items-center justify-center p-6">
        <div className="cmd-panel max-w-md w-full p-6 space-y-5 border-t-2 border-t-[#E52332]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-[8px] bg-[#E52332] flex items-center justify-center font-extrabold text-white text-lg">
              V
            </div>
            <div>
              <div className="text-[15px] font-bold tracking-[0.08em]">VANTS.AI.CC</div>
              <div className="text-[11px] font-mono-tech text-[#929292]">VANTS COMMAND · AUTONOMOUS OPERATIONS</div>
            </div>
          </div>

          <div className="space-y-2 text-[13px] text-[#B5B5BD]">
            <p>
              Centro de control autónomo interno de <strong className="text-[#F5F5F5]">VANTS GAMES</strong>: 12 agentes especializados, Gemini en vivo, VANTS-BUS, Discord y motor determinista A0–A4.
            </p>
          </div>

          {authErr && (
            <div className="p-3 rounded-[8px] border border-[#EF4444]/40 bg-[#EF4444]/10 font-mono-tech text-[11.5px] text-[#fca5a5]">
              Error de autenticación OAuth: {authErr}
            </div>
          )}

          <a
            href="/auth/github/start"
            className="cmd-btn cmd-btn-primary w-full py-2.5 text-[13px] font-semibold no-underline"
          >
            <Shield className="w-4 h-4" />
            Iniciar sesión con GitHub (Vants OAuth)
          </a>

          <div className="pt-3 border-t border-white/[0.08] space-y-1.5 font-mono-tech text-[11px] text-[#929292]">
            <div className="flex items-center gap-2">
              <Terminal className="w-3.5 h-3.5 text-[#E52332]" />
              <span>MCP Streamable HTTP: https://gateway.vants.cc/mcp</span>
            </div>
            <div>OAuth 2.0 + PKCE · Cookie HttpOnly firmada · Zero-Trust</div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <Shell
      activeRoute={route}
      onNavigate={setRoute}
      health={health}
      actor={actor}
      authMode={authMode}
      token={token}
      onTokenChange={setToken}
      onLogout={authMode === 'production_github' ? handleLogout : undefined}
      sseConnected={sseConnected}
      loading={loading}
      onRefresh={() => void refreshAll()}
    >
      {route === 'command' && (
        <CommandCenter
          health={health}
          agents={agents}
          missions={missions}
          onSelectAgent={handleOpenAgent}
          onNavigate={setRoute}
          onExecuteMission={handleExecuteMission}
        />
      )}
      {route === 'agents' && (
        <AgentControl
          agents={agents}
          selectedAgentId={selectedAgentId}
          onSelectAgentId={setSelectedAgentId}
          api={api}
          onGlobalRefresh={refreshAll}
        />
      )}
      {route === 'orchestrator' && (
        <Orchestrator
          graph={graph}
          missions={missions}
          selectedMissionId={selectedOrchMissionId}
          onSelectMissionId={setSelectedOrchMissionId}
          onSelectAgent={handleOpenAgent}
        />
      )}
      {route === 'missions' && <MissionControl missions={missions} api={api} onGlobalRefresh={refreshAll} />}
      {route === 'automations' && (
        <AutomationStudio
          workflows={workflows}
          runs={wfRuns}
          api={api}
          onRefresh={refreshAll}
          onEditWorkflow={(wf) => {
            setEditingWorkflow(wf);
            setRoute('workflows');
          }}
        />
      )}
      {route === 'workflows' && (
        <WorkflowBuilder
          editingWorkflow={editingWorkflow}
          onClearEditing={() => setEditingWorkflow(null)}
          api={api}
          onSaved={async () => {
            await refreshAll();
            setRoute('automations');
          }}
        />
      )}
      {route === 'memory' && <MemoryCenter api={api} agents={agents} />}
      {route === 'integrations' && <IntegrationsView integrations={integrations} api={api} onGlobalRefresh={refreshAll} />}
      {route === 'security' && <SecurityCenter security={security} api={api} onRefresh={refreshAll} />}
      {route === 'monitor' && (
        <SystemMonitor
          health={health}
          liveEvents={liveEvents}
          dlqItems={dlqItems}
          sseConnected={sseConnected}
          api={api}
          onRefresh={refreshAll}
        />
      )}
      {route === 'analytics' && <AnalyticsView analytics={analytics} />}
      {route === 'settings' && (
        <SystemSettings
          actor={actor}
          health={health}
          authMode={authMode}
          token={token}
          api={api}
          onTokenChange={setToken}
          onLogout={authMode === 'production_github' ? handleLogout : undefined}
          onRefresh={refreshAll}
        />
      )}
    </Shell>
  );
}
