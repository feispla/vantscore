import React, { useCallback, useEffect, useMemo, useState } from 'react';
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

export function App() {
  const [route, setRoute] = useState<NavRouteId>('command');
  const [token, setToken] = useState<string>('preview-owner-token');
  const [selectedAgentId, setSelectedAgentId] = useState<string>('scout');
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
  const [liveEvents, setLiveEvents] = useState<SystemEventRecord[]>([]);

  const api = useMemo(() => createCommandApi(token), [token]);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    try {
      const [who, sys, ag, ms, gr, wf, intg, sec, an] = await Promise.all([
        api.whoami(),
        api.systemHealth(),
        api.listAgents(),
        api.listMissions(50),
        api.orchestratorGraph(),
        api.listWorkflows(),
        api.listIntegrations(),
        api.securityAudit(),
        api.analyticsOverview(),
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
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  // Real SSE live subscription (/api/v1/events/stream)
  useEffect(() => {
    let lastConnectedAt = 0;
    const es = new EventSource(`/api/v1/events/stream?token=${encodeURIComponent(token)}`);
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
  }, [token]);

  const handleOpenAgent = (id: string) => {
    setSelectedAgentId(id);
    setRoute('agents');
  };

  const handleExecuteMission = async (payload: { objective: string; targetAgent?: string; priority?: string }) => {
    const m = await api.createMission(payload);
    await refreshAll();
    return m;
  };

  return (
    <Shell
      activeRoute={route}
      onNavigate={setRoute}
      health={health}
      actor={actor}
      token={token}
      onTokenChange={setToken}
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
      {route === 'orchestrator' && <Orchestrator graph={graph} onSelectAgent={handleOpenAgent} />}
      {route === 'missions' && <MissionControl missions={missions} api={api} onGlobalRefresh={refreshAll} />}
      {route === 'automations' && <AutomationStudio workflows={workflows} runs={wfRuns} api={api} onRefresh={refreshAll} />}
      {route === 'workflows' && (
        <WorkflowBuilder
          api={api}
          onCreated={async () => {
            await refreshAll();
            setRoute('automations');
          }}
        />
      )}
      {route === 'memory' && <MemoryCenter api={api} agents={agents} />}
      {route === 'integrations' && <IntegrationsView integrations={integrations} api={api} />}
      {route === 'security' && <SecurityCenter security={security} api={api} onRefresh={refreshAll} />}
      {route === 'monitor' && <SystemMonitor health={health} liveEvents={liveEvents} sseConnected={sseConnected} />}
      {route === 'analytics' && <AnalyticsView analytics={analytics} />}
      {route === 'settings' && <SystemSettings actor={actor} health={health} token={token} onTokenChange={setToken} />}
    </Shell>
  );
}
