import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowRight, ArrowUp, CheckCircle2, Clock, Edit3, Play, Plus, Power, Save, Trash2 } from 'lucide-react';
import type { WorkflowNode, WorkflowRecord, WorkflowRunRecord } from '../types/command';
import type { createCommandApi } from '../services/api';

const NODE_TYPES: WorkflowNode['type'][] = ['trigger', 'condition', 'agent', 'tool', 'approval', 'delay', 'webhook', 'output'];

function validateNodesLocal(nodes: WorkflowNode[]) {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (nodes.length < 2) errors.push('El workflow requiere al menos 2 nodos.');
  if (nodes[0]?.type !== 'trigger') errors.push('El primer nodo debe ser de tipo "trigger".');
  if (nodes.length >= 2 && nodes[nodes.length - 1]?.type !== 'output') warnings.push('Recomendado finalizar con un nodo "output".');
  if (nodes.some((n) => n.type === 'webhook' || n.type === 'tool') && !nodes.some((n) => n.type === 'approval')) {
    warnings.push('Sin nodo "approval" (HITL A3) antes de webhook/tool.');
  }
  return { valid: errors.length === 0, errors, warnings };
}

export function AutomationStudio({
  workflows,
  runs,
  api,
  onRefresh,
  onEditWorkflow,
}: {
  workflows: WorkflowRecord[];
  runs: WorkflowRunRecord[];
  api: ReturnType<typeof createCommandApi>;
  onRefresh: () => Promise<void>;
  onEditWorkflow: (wf: WorkflowRecord) => void;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  async function toggleEnabled(wf: WorkflowRecord) {
    setBusyId(wf.workflowId);
    setNotice(null);
    try {
      await api.updateWorkflow(wf.workflowId, { enabled: !wf.enabled });
      setNotice({ ok: true, text: `Workflow "${wf.name}" ${!wf.enabled ? 'activado' : 'desactivado'}.` });
      await onRefresh();
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'Sin permisos' });
    } finally {
      setBusyId(null);
    }
  }

  async function runNow(wf: WorkflowRecord) {
    setBusyId(wf.workflowId);
    setNotice(null);
    try {
      const res = await api.runWorkflow(wf.workflowId);
      setNotice({ ok: true, text: res.run.summary });
      await onRefresh();
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'Error ejecutando workflow' });
    } finally {
      setBusyId(null);
    }
  }

  async function runSchedulerNow() {
    setBusyId('scheduler_tick');
    setNotice(null);
    try {
      const res = await api.runSchedulerTick();
      setNotice({
        ok: true,
        text: `Scheduler Tick completado: ${res.executedCount} workflow(s) programados ejecutados en Preview DRY_RUN · ${res.heartbeatsRefreshed} heartbeats actualizados en KV.`,
      });
      await onRefresh();
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'Error ejecutando scheduler' });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="cmd-panel p-3.5 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 text-[12px] text-[#929292]">
          <Clock className="w-4 h-4 text-[#E52332]" />
          <span>
            <strong className="text-[#F5F5F5]">Cron Scheduler activo:</strong> <span className="font-mono-tech">*/15 * * * *</span> (Preview DRY_RUN + KV Heartbeats)
          </span>
        </div>
        <button type="button" disabled={busyId === 'scheduler_tick'} onClick={runSchedulerNow} className="cmd-btn cmd-btn-primary !py-1.5 !text-[11.5px]">
          <Play className="w-3.5 h-3.5" /> Ejecutar Scheduler Tick
        </button>
      </div>

      {notice && (
        <div
          className={`p-3 rounded-[8px] border font-mono-tech text-[12px] ${
            notice.ok ? 'bg-[#28C781]/10 border-[#28C781]/30 text-[#6ee7b7]' : 'bg-[#EF4444]/10 border-[#EF4444]/35 text-[#fca5a5]'
          }`}
        >
          {notice.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {workflows.map((wf) => (
          <div key={wf.workflowId} className="cmd-panel p-4 flex flex-col justify-between gap-3">
            <div>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-[14px] font-semibold">{wf.name}</h3>
                  <div className="font-mono-tech text-[10.5px] text-[#929292] mt-0.5">
                    v{wf.version} · Trigger: {wf.triggerType}
                    {wf.scheduleCron ? ` · Cron: ${wf.scheduleCron}` : ''} · Retries: {wf.maxRetries ?? 2}
                  </div>
                </div>
                <span
                  className={`font-mono-tech text-[10px] font-bold px-2 py-0.5 rounded border uppercase ${
                    wf.enabled ? 'text-[#28C781] border-[#28C781]/35 bg-[#28C781]/10' : 'text-[#929292] border-white/10'
                  }`}
                >
                  {wf.enabled ? 'ENABLED' : 'DISABLED'}
                </span>
              </div>
              <p className="text-[12px] text-[#929292] mt-2">{wf.description}</p>

              <div className="mt-3 flex items-center gap-1.5 flex-wrap">
                {wf.nodes.map((n, i) => (
                  <React.Fragment key={n.id}>
                    <span className="font-mono-tech text-[10px] px-2 py-1 rounded bg-[#181818] border border-white/10 text-[#F5F5F5]">
                      <span className="text-[#E52332] uppercase mr-1">{n.type}</span>
                      {n.label}
                    </span>
                    {i < wf.nodes.length - 1 && <ArrowRight className="w-3 h-3 text-[#6E6E76]" />}
                  </React.Fragment>
                ))}
              </div>
            </div>

            <div className="pt-3 border-t border-white/[0.06] flex items-center justify-between gap-2 flex-wrap">
              <span className="font-mono-tech text-[10.5px] text-[#929292]">
                {wf.lastRunAt ? `Última ejecución: ${new Date(wf.lastRunAt).toLocaleTimeString()}` : 'Sin ejecuciones aún'}
              </span>
              <div className="flex items-center gap-1.5">
                <button type="button" onClick={() => onEditWorkflow(wf)} className="cmd-btn !py-1 !text-[11px]">
                  <Edit3 className="w-3 h-3" /> Editar
                </button>
                <button type="button" disabled={busyId === wf.workflowId} onClick={() => toggleEnabled(wf)} className="cmd-btn !py-1 !text-[11px]">
                  <Power className="w-3 h-3" /> {wf.enabled ? 'Desactivar' : 'Activar'}
                </button>
                <button
                  type="button"
                  disabled={!wf.enabled || busyId === wf.workflowId}
                  onClick={() => runNow(wf)}
                  className="cmd-btn cmd-btn-primary !py-1 !text-[11px]"
                >
                  <Play className="w-3 h-3" /> Ejecutar
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      <section className="cmd-panel p-4">
        <h3 className="text-[13px] font-semibold uppercase tracking-[0.08em] mb-3">Historial de Ejecuciones (Preview DRY_RUN)</h3>
        {runs.length === 0 ? (
          <div className="text-[12px] text-[#929292]">Ejecuta un workflow arriba para registrar su traza en D1 Preview.</div>
        ) : (
          <div className="space-y-2">
            {runs.map((r) => (
              <div key={r.runId} className="cmd-elevated p-3 flex items-center justify-between gap-2 flex-wrap font-mono-tech text-[11px]">
                <div>
                  <strong className="text-[#F5F5F5]">{r.runId}</strong> · {r.summary}
                </div>
                <span className="text-[#28C781] uppercase">{r.status}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function WorkflowBuilder({
  editingWorkflow,
  onClearEditing,
  api,
  onSaved,
}: {
  editingWorkflow: WorkflowRecord | null;
  onClearEditing: () => void;
  api: ReturnType<typeof createCommandApi>;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [triggerType, setTriggerType] = useState('manual');
  const [scheduleCron, setScheduleCron] = useState('');
  const [maxRetries, setMaxRetries] = useState(2);
  const [notifyOnFailure, setNotifyOnFailure] = useState(true);
  const [nodes, setNodes] = useState<WorkflowNode[]>([
    { id: 'n1', type: 'trigger', label: 'Trigger Manual' },
    { id: 'n2', type: 'agent', label: 'DevAgent · Verificar repositorio' },
    { id: 'n3', type: 'approval', label: 'Aprobación HITL Owner' },
    { id: 'n4', type: 'output', label: 'Registrar en D1 Auditoría' },
  ]);
  const [newNodeType, setNewNodeType] = useState<WorkflowNode['type']>('agent');
  const [newNodeLabel, setNewNodeLabel] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (editingWorkflow) {
      setName(editingWorkflow.name);
      setDescription(editingWorkflow.description);
      setTriggerType(editingWorkflow.triggerType);
      setScheduleCron(editingWorkflow.scheduleCron || '');
      setMaxRetries(editingWorkflow.maxRetries ?? 2);
      setNotifyOnFailure(editingWorkflow.notifyOnFailure !== false);
      setNodes(editingWorkflow.nodes);
    }
  }, [editingWorkflow]);

  const validation = validateNodesLocal(nodes);

  function addNode() {
    if (!newNodeLabel.trim()) return;
    setNodes((prev) => [...prev, { id: `n_${Date.now()}`, type: newNodeType, label: newNodeLabel.trim() }]);
    setNewNodeLabel('');
  }

  function moveNode(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= nodes.length) return;
    setNodes((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  }

  async function saveWorkflow(e: React.FormEvent) {
    e.preventDefault();
    if (name.trim().length < 3 || !validation.valid) return;
    setSaving(true);
    setNotice(null);
    try {
      if (editingWorkflow) {
        const res = await api.updateWorkflow(editingWorkflow.workflowId, {
          name: name.trim(),
          description: description.trim(),
          triggerType,
          scheduleCron: scheduleCron.trim() || null,
          maxRetries,
          notifyOnFailure,
          nodes,
        });
        setNotice({ ok: true, text: `Workflow actualizado a v${res.workflow.version} (${res.workflow.workflowId}).` });
        onClearEditing();
      } else {
        const res = await api.createWorkflow({
          name: name.trim(),
          description: description.trim(),
          triggerType,
          scheduleCron: scheduleCron.trim() || null,
          maxRetries,
          notifyOnFailure,
          nodes,
        });
        setNotice({ ok: true, text: `Workflow "${res.workflow.name}" guardado en D1 (${res.workflow.workflowId}).` });
      }
      setName('');
      setDescription('');
      await onSaved();
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'Error guardando workflow' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[0.9fr_1.3fr] gap-4">
      <form onSubmit={saveWorkflow} className="cmd-panel p-4 space-y-3.5 h-fit">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[13px] font-semibold uppercase tracking-[0.08em]">
            {editingWorkflow ? `Editando v${editingWorkflow.version}` : 'Nuevo Proceso Visual'}
          </h2>
          {editingWorkflow && (
            <button type="button" onClick={onClearEditing} className="cmd-btn !py-1 !text-[11px]">
              Nuevo en blanco
            </button>
          )}
        </div>

        <div>
          <label className="block text-[11px] font-mono-tech uppercase text-[#929292] mb-1">Nombre del Workflow</label>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej. Auditoría nocturna de torneos y Workers" className="cmd-input w-full px-3 py-2 text-[12.5px]" />
        </div>
        <div>
          <label className="block text-[11px] font-mono-tech uppercase text-[#929292] mb-1">Descripción</label>
          <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Qué automatiza y bajo qué política..." className="cmd-input w-full p-2.5 text-[12.5px]" />
        </div>
        <div>
          <label className="block text-[11px] font-mono-tech uppercase text-[#929292] mb-1">Disparador (Trigger)</label>
          <select value={triggerType} onChange={(e) => setTriggerType(e.target.value)} className="cmd-input w-full px-3 py-2 text-[12px] font-mono-tech">
            <option value="manual">manual</option>
            <option value="cron:*/15 * * * *">cron:*/15 * * * *</option>
            <option value="event:tournament.inscriptions_opened">event:tournament.inscriptions_opened</option>
            <option value="event:system.health_changed">event:system.health_changed</option>
            <option value="webhook:github.pull_request">webhook:github.pull_request</option>
          </select>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] font-mono-tech uppercase text-[#929292] mb-1">Horario Cron (opcional)</label>
            <input
              value={scheduleCron}
              onChange={(e) => setScheduleCron(e.target.value)}
              placeholder="Ej. */15 * * * *"
              className="cmd-input w-full px-3 py-1.5 text-[12px] font-mono-tech"
            />
          </div>
          <div>
            <label className="block text-[11px] font-mono-tech uppercase text-[#929292] mb-1">Reintentos máx.</label>
            <input
              type="number"
              min={0}
              max={5}
              value={maxRetries}
              onChange={(e) => setMaxRetries(Number(e.target.value))}
              className="cmd-input w-full px-3 py-1.5 text-[12px] font-mono-tech"
            />
          </div>
        </div>

        <label className="flex items-center gap-2 text-[12px] text-[#929292] cursor-pointer">
          <input type="checkbox" checked={notifyOnFailure} onChange={(e) => setNotifyOnFailure(e.target.checked)} className="accent-[#E52332]" />
          Emitir alerta y enviar a DLQ en caso de fallo
        </label>

        {/* Live Validation Banner */}
        <div
          className={`p-2.5 rounded border font-mono-tech text-[11px] space-y-1 ${
            !validation.valid
              ? 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#fca5a5]'
              : validation.warnings.length > 0
                ? 'border-[#F0AE43]/35 bg-[#F0AE43]/10 text-[#F0AE43]'
                : 'border-[#28C781]/35 bg-[#28C781]/10 text-[#6ee7b7]'
          }`}
        >
          <div className="flex items-center gap-1.5 font-semibold">
            {validation.valid ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
            {validation.valid ? 'Pipeline válido' : 'Errores de validación'}
          </div>
          {validation.errors.map((err) => <div key={err}>• {err}</div>)}
          {validation.warnings.map((w) => <div key={w}>! {w}</div>)}
        </div>

        <button type="submit" disabled={saving || name.trim().length < 3 || !validation.valid} className="cmd-btn cmd-btn-primary w-full py-2">
          <Save className="w-3.5 h-3.5" /> {saving ? 'Guardando...' : editingWorkflow ? `Guardar nueva versión (v${editingWorkflow.version + 1})` : 'Guardar Workflow en D1'}
        </button>

        {notice && (
          <div className={`p-2.5 rounded border font-mono-tech text-[11.5px] ${notice.ok ? 'border-[#28C781]/35 text-[#6ee7b7]' : 'border-[#EF4444]/35 text-[#fca5a5]'}`}>
            {notice.text}
          </div>
        )}
      </form>

      <section className="cmd-panel p-4 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h2 className="text-[13px] font-semibold uppercase tracking-[0.08em]">Editor Visual de Nodos (8 tipos + reordenación)</h2>
          <span className="font-mono-tech text-[10.5px] text-[#929292]">{nodes.length} nodos en pipeline</span>
        </div>

        <div className="flex gap-2 flex-wrap">
          <select value={newNodeType} onChange={(e) => setNewNodeType(e.target.value as WorkflowNode['type'])} className="cmd-input px-3 py-2 text-[12px] font-mono-tech">
            {NODE_TYPES.map((t) => (
              <option key={t} value={t}>
                {t.toUpperCase()}
              </option>
            ))}
          </select>
          <input
            value={newNodeLabel}
            onChange={(e) => setNewNodeLabel(e.target.value)}
            placeholder="Etiqueta del paso (ej. SecurityAgent · Validar A4)"
            className="cmd-input flex-1 px-3 py-2 text-[12.5px] min-w-[200px]"
          />
          <button type="button" onClick={addNode} className="cmd-btn">
            <Plus className="w-3.5 h-3.5" /> Añadir nodo
          </button>
        </div>

        <div className="bg-[#0B0B0C] border border-white/[0.06] rounded-[10px] p-4 space-y-2.5">
          {nodes.map((node, i) => (
            <div key={node.id} className="flex items-center gap-3">
              <span className="font-mono-tech text-[10.5px] text-[#6E6E76] w-5">{String(i + 1).padStart(2, '0')}</span>
              <div className="flex-1 cmd-elevated p-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="font-mono-tech text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-[#E52332]/15 text-[#E52332] border border-[#E52332]/30 shrink-0">
                    {node.type}
                  </span>
                  <span className="text-[12.5px] font-medium truncate">{node.label}</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button type="button" onClick={() => moveNode(i, -1)} disabled={i === 0} className="text-[#929292] hover:text-white disabled:opacity-30 cursor-pointer" aria-label="Subir nodo">
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button type="button" onClick={() => moveNode(i, 1)} disabled={i === nodes.length - 1} className="text-[#929292] hover:text-white disabled:opacity-30 cursor-pointer" aria-label="Bajar nodo">
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setNodes((prev) => prev.filter((n) => n.id !== node.id))}
                    className="text-[#929292] hover:text-[#EF4444] cursor-pointer ml-1"
                    aria-label="Eliminar nodo"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
