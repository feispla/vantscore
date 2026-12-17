import React from 'react';
import { Cpu, GitMerge, MessageSquare } from 'lucide-react';
import type { MissionRecord, OrchestratorGraphResponse } from '../types/command';

interface Props {
  graph: OrchestratorGraphResponse | null;
  missions: MissionRecord[];
  selectedMissionId: string;
  onSelectMissionId: (id: string) => void;
  onSelectAgent: (id: string) => void;
}

export function Orchestrator({ graph, missions, selectedMissionId, onSelectMissionId, onSelectAgent }: Props) {
  const agentNodes = (graph?.nodes || []).filter((n) => n.type === 'agent');
  const edgesByTarget = new Map((graph?.edges || []).map((e) => [e.to, e]));

  const cx = 340;
  const cy = 240;
  const rx = 250;
  const ry = 185;

  const positioned = agentNodes.map((node, idx) => {
    const angle = (idx / Math.max(1, agentNodes.length)) * Math.PI * 2 - Math.PI / 2;
    return {
      node,
      edge: edgesByTarget.get(node.id),
      x: cx + Math.cos(angle) * rx,
      y: cy + Math.sin(angle) * ry,
    };
  });

  const activeMission = graph?.latestMission || null;
  const messages = graph?.messages || [];

  return (
    <div className="space-y-4">
      {/* Mission Focus Selector */}
      <div className="cmd-panel p-3.5 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <Cpu className="w-4 h-4 text-[#E52332]" />
          <span className="text-[12.5px] font-semibold uppercase tracking-[0.08em]">Inspeccionar ejecución multiagente</span>
        </div>
        <select
          value={selectedMissionId || activeMission?.missionId || ''}
          onChange={(e) => onSelectMissionId(e.target.value)}
          className="cmd-input px-3 py-1.5 text-[12px] font-mono-tech min-w-[260px]"
        >
          {missions.length === 0 ? (
            <option value="">Sin misiones ejecutadas aún</option>
          ) : (
            missions.map((m) => (
              <option key={m.missionId} value={m.missionId}>
                {m.missionId.slice(0, 14)}… · {m.status.toUpperCase()} ({m.assignedAgents.join(', ')})
              </option>
            ))
          )}
        </select>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[1.35fr_0.9fr] gap-4">
        {/* Visual Coordination Canvas */}
        <section className="cmd-panel p-4">
          <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
            <div>
              <h2 className="text-[13px] font-semibold uppercase tracking-[0.08em]">VANTS Core · Multi-Agent Coordination Canvas</h2>
              <p className="text-[11.5px] text-[#929292] mt-0.5">
                Planner → Dispatcher → Agent Runtime → Evaluator · {agentNodes.length} agentes conectados
              </p>
            </div>
            <div className="flex items-center gap-3 font-mono-tech text-[10.5px]">
              <span className="flex items-center gap-1.5 text-[#E52332]"><span className="w-2 h-2 rounded-full bg-[#E52332]" /> Activo en misión</span>
              <span className="flex items-center gap-1.5 text-[#28C781]"><span className="w-2 h-2 rounded-full bg-[#28C781]" /> En espera</span>
              <span className="flex items-center gap-1.5 text-[#F0AE43]"><span className="w-2 h-2 rounded-full bg-[#F0AE43]" /> Detenido</span>
            </div>
          </div>

          <div className="bg-[#0B0B0C] border border-white/[0.06] rounded-[10px] overflow-x-auto">
            <svg viewBox="0 0 680 480" className="w-full min-w-[540px] h-[440px] select-none">
              <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="none" stroke="rgba(255,255,255,0.05)" strokeDasharray="4 6" />

              {positioned.map(({ node, edge, x, y }) => {
                const stroke =
                  edge?.state === 'active'
                    ? '#E52332'
                    : edge?.state === 'disconnected'
                      ? '#F0AE43'
                      : 'rgba(40,199,129,0.4)';
                return (
                  <line
                    key={`edge-${node.id}`}
                    x1={cx}
                    y1={cy}
                    x2={x}
                    y2={y}
                    stroke={stroke}
                    strokeWidth={edge?.state === 'active' ? 2.4 : 1.2}
                    strokeDasharray={edge?.state === 'disconnected' ? '5 5' : undefined}
                  />
                );
              })}

              <g transform={`translate(${cx}, ${cy})`}>
                <circle r={48} fill="#181818" stroke="#E52332" strokeWidth={2.5} />
                <circle r={55} fill="none" stroke="rgba(229,35,50,0.22)" strokeWidth={1} />
                <text textAnchor="middle" y={-6} fill="#F5F5F5" fontSize={12} fontWeight={700} fontFamily="Inter, sans-serif">
                  VANTS CORE
                </text>
                <text textAnchor="middle" y={10} fill="#28C781" fontSize={9.5} fontFamily="JetBrains Mono, monospace">
                  ORCHESTRATOR
                </text>
                <text textAnchor="middle" y={24} fill="#929292" fontSize={8.5} fontFamily="JetBrains Mono, monospace">
                  POLICY A0–A4
                </text>
              </g>

              {positioned.map(({ node, edge, x, y }) => {
                const isAct = edge?.state === 'active';
                const isDown = edge?.state === 'disconnected';
                return (
                  <g key={node.id} transform={`translate(${x}, ${y})`} onClick={() => onSelectAgent(node.id)} className="cursor-pointer">
                    <rect
                      x={-58}
                      y={-21}
                      width={116}
                      height={42}
                      rx={8}
                      fill={isAct ? '#221215' : '#141416'}
                      stroke={isAct ? '#E52332' : isDown ? '#F0AE43' : 'rgba(255,255,255,0.14)'}
                      strokeWidth={isAct ? 1.8 : 1}
                    />
                    <circle cx={-44} cy={-5} r={3.5} fill={isDown ? '#F0AE43' : isAct ? '#E52332' : '#28C781'} />
                    <text x={-35} y={-2} fill="#F5F5F5" fontSize={10.5} fontWeight={600} fontFamily="Inter, sans-serif">
                      {node.label.replace('Agent', '')}
                    </text>
                    <text x={-44} y={13} fill="#929292" fontSize={8.5} fontFamily="JetBrains Mono, monospace">
                      {node.tier === 'new' ? 'NEW · ' : ''}MSN:{node.missionsCount || 0}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </section>

        {/* Subtasks + Dependencies + Inter-agent Messages */}
        <section className="cmd-panel p-4 flex flex-col gap-4">
          <div>
            <div className="flex items-center gap-2 mb-3">
              <GitMerge className="w-4 h-4 text-[#E52332]" />
              <h2 className="text-[13px] font-semibold uppercase tracking-[0.08em]">Subtareas y Dependencias</h2>
            </div>

            {!activeMission ? (
              <div className="cmd-elevated p-4 text-[12.5px] text-[#929292]">
                Ejecuta una misión desde <strong>Command Center</strong> para inspeccionar subtareas, dependencias y mensajes entre agentes.
              </div>
            ) : (
              <div className="space-y-3">
                <div className="cmd-elevated p-3">
                  <div className="font-mono-tech text-[10.5px] text-[#929292]">{activeMission.missionId}</div>
                  <div className="text-[13px] font-medium text-[#F5F5F5] mt-1">{activeMission.objective}</div>
                  <div className="mt-2 flex items-center gap-2 flex-wrap font-mono-tech text-[10.5px]">
                    <span className="px-2 py-0.5 rounded bg-[#E52332]/15 text-[#E52332] border border-[#E52332]/30">{activeMission.policyTier}</span>
                    <span className="text-[#929292] uppercase">{activeMission.status}</span>
                    {typeof activeMission.confidenceScore === 'number' && (
                      <span className="text-[#28C781]">CONF: {activeMission.confidenceScore}/100</span>
                    )}
                    <span className="text-[#929292]">{activeMission.durationMs}ms</span>
                  </div>
                </div>

                <div className="space-y-2 max-h-[200px] overflow-y-auto pr-1">
                  {activeMission.steps.map((s) => (
                    <div key={s.stepId} className="cmd-elevated p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12px] font-semibold text-[#F5F5F5]">
                          {s.stepId.toUpperCase()} · {s.agentLabel} → <span className="font-mono-tech text-[#929292]">{s.tool}</span>
                        </span>
                        <span
                          className={`font-mono-tech text-[10px] font-bold uppercase ${
                            s.status === 'completed' ? 'text-[#28C781]' : s.status === 'pending_approval' ? 'text-[#F0AE43]' : 'text-[#EF4444]'
                          }`}
                        >
                          {s.status}
                        </span>
                      </div>
                      {s.dependsOn && s.dependsOn.length > 0 && (
                        <div className="font-mono-tech text-[10px] text-[#929292] mt-0.5">dependsOn: {s.dependsOn.join(', ')}</div>
                      )}
                      <p className="text-[11.5px] text-[#929292] mt-1">{s.detail}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Inter-Agent Messages */}
          {messages.length > 0 && (
            <div className="pt-3 border-t border-white/[0.08]">
              <div className="flex items-center gap-2 mb-2">
                <MessageSquare className="w-3.5 h-3.5 text-[#E52332]" />
                <span className="text-[11.5px] font-semibold uppercase tracking-[0.08em]">Mensajes entre Agentes ({messages.length})</span>
              </div>
              <div className="space-y-1.5 max-h-[160px] overflow-y-auto pr-1 font-mono-tech text-[10.5px]">
                {messages.map((msg) => (
                  <div key={msg.messageId} className="cmd-elevated p-2">
                    <span className="text-[#E52332]">{msg.fromAgent}</span> → <span className="text-[#28C781]">{msg.toAgent}</span>{' '}
                    <span className="text-[#929292]">({msg.kind})</span>: {msg.summary}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
