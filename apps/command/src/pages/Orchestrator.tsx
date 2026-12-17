import React from 'react';
import { Cpu, GitMerge } from 'lucide-react';
import type { OrchestratorGraphResponse } from '../types/command';

interface Props {
  graph: OrchestratorGraphResponse | null;
  onSelectAgent: (id: string) => void;
}

export function Orchestrator({ graph, onSelectAgent }: Props) {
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

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[1.4fr_0.85fr] gap-4">
      {/* Visual Coordination Canvas */}
      <section className="cmd-panel p-4">
        <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
          <div>
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-[#E52332]" />
              <h2 className="text-[13px] font-semibold uppercase tracking-[0.08em]">VANTS Core · Multi-Agent Coordination Canvas</h2>
            </div>
            <p className="text-[11.5px] text-[#929292] mt-0.5">
              Topología en vivo: VANTS Core en el centro + {agentNodes.length} agentes conectados por Gateway/VANTS-BUS
            </p>
          </div>
          <div className="flex items-center gap-3 font-mono-tech text-[10.5px]">
            <span className="flex items-center gap-1.5 text-[#E52332]"><span className="w-2 h-2 rounded-full bg-[#E52332]" /> Activo en última misión</span>
            <span className="flex items-center gap-1.5 text-[#28C781]"><span className="w-2 h-2 rounded-full bg-[#28C781]" /> En espera</span>
            <span className="flex items-center gap-1.5 text-[#F0AE43]"><span className="w-2 h-2 rounded-full bg-[#F0AE43]" /> Detenido</span>
          </div>
        </div>

        <div className="bg-[#0B0B0C] border border-white/[0.06] rounded-[10px] overflow-x-auto">
          <svg viewBox="0 0 680 480" className="w-full min-w-[540px] h-[440px] select-none">
            {/* Subtle orbital guide */}
            <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="none" stroke="rgba(255,255,255,0.05)" strokeDasharray="4 6" />

            {/* Edges */}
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

            {/* Center Hub: VANTS Core */}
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

            {/* 12 Agent Nodes */}
            {positioned.map(({ node, edge, x, y }) => {
              const isAct = edge?.state === 'active';
              const isDown = edge?.state === 'disconnected';
              return (
                <g
                  key={node.id}
                  transform={`translate(${x}, ${y})`}
                  onClick={() => onSelectAgent(node.id)}
                  className="cursor-pointer"
                >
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

      {/* Latest Execution Breakdown */}
      <section className="cmd-panel p-4 flex flex-col">
        <div className="flex items-center gap-2 mb-3">
          <GitMerge className="w-4 h-4 text-[#E52332]" />
          <h2 className="text-[13px] font-semibold uppercase tracking-[0.08em]">Trazabilidad de Última Misión</h2>
        </div>

        {!graph?.latestMission ? (
          <div className="cmd-elevated p-4 text-[12.5px] text-[#929292]">
            Ejecuta una misión desde <strong>Command Center</strong> para ver aquí la división de subtareas, agentes coordinados y resultados en tiempo real.
          </div>
        ) : (
          <div className="space-y-3">
            <div className="cmd-elevated p-3">
              <div className="font-mono-tech text-[10.5px] text-[#929292]">{graph.latestMission.missionId}</div>
              <div className="text-[13px] font-medium text-[#F5F5F5] mt-1">{graph.latestMission.objective}</div>
              <div className="mt-2 flex items-center gap-2 font-mono-tech text-[10.5px]">
                <span className="px-2 py-0.5 rounded bg-[#E52332]/15 text-[#E52332] border border-[#E52332]/30">
                  {graph.latestMission.policyTier}
                </span>
                <span className="text-[#929292] uppercase">{graph.latestMission.status}</span>
                <span className="text-[#929292]">{graph.latestMission.durationMs}ms</span>
              </div>
            </div>

            <div className="text-[11px] font-mono-tech uppercase text-[#929292]">Subtareas y dependencias</div>
            <div className="space-y-2">
              {graph.latestMission.steps.map((s) => (
                <div key={s.stepId} className="cmd-elevated p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-[#F5F5F5]">
                      {s.agentLabel} → <span className="font-mono-tech text-[#929292]">{s.tool}</span>
                    </span>
                    <span
                      className={`font-mono-tech text-[10px] font-bold uppercase ${
                        s.status === 'completed'
                          ? 'text-[#28C781]'
                          : s.status === 'pending_approval'
                            ? 'text-[#F0AE43]'
                            : 'text-[#EF4444]'
                      }`}
                    >
                      {s.status}
                    </span>
                  </div>
                  <p className="text-[11.5px] text-[#929292] mt-1">{s.detail}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
