import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Lock, Plus, Search, ShieldCheck, Trash2, Zap } from 'lucide-react';
import type { AgentRecord, IntegrationRecord, MemoryEntry } from '../types/command';
import type { createCommandApi } from '../services/api';

const CATEGORIES = [
  { id: '', label: 'Todas' },
  { id: 'agent', label: 'Individual por Agente' },
  { id: 'core', label: 'Compartida VANTS Core' },
  { id: 'project', label: 'Proyectos y Repos' },
  { id: 'mission', label: 'Operativa de Misiones' },
] as const;

export function MemoryCenter({ api, agents }: { api: ReturnType<typeof createCommandApi>; agents: AgentRecord[] }) {
  const [category, setCategory] = useState('');
  const [query, setQuery] = useState('');
  const [entries, setEntries] = useState<MemoryEntry[]>([]);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [newCat, setNewCat] = useState<'agent' | 'core' | 'project' | 'mission'>('core');
  const [accessLevel, setAccessLevel] = useState<'internal' | 'owner_only' | 'agent_private'>('internal');
  const [agentId, setAgentId] = useState('');
  const [tagsRaw, setTagsRaw] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  async function load() {
    try {
      const res = await api.searchMemory(category || undefined, query || undefined);
      setEntries(res.entries);
    } catch {}
  }

  useEffect(() => {
    void load();
  }, [category, api]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    try {
      await api.createMemory({
        category: newCat,
        agentId: agentId || null,
        title: title.trim(),
        content: content.trim(),
        accessLevel,
        tags: tagsRaw.split(',').map((t) => t.trim()).filter(Boolean),
      });
      setTitle('');
      setContent('');
      setTagsRaw('');
      setNotice('Entrada de memoria guardada en D1 Preview.');
      await load();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Error guardando memoria');
    }
  }

  async function handleDelete(memoryId: string) {
    setNotice(null);
    try {
      await api.deleteMemory(memoryId);
      setNotice(`Entrada ${memoryId} eliminada.`);
      await load();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Sin permisos para eliminar');
    }
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[1.35fr_0.85fr] gap-4">
      <section className="cmd-panel p-4 space-y-3.5">
        <div className="flex items-center gap-2 flex-wrap">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategory(c.id)}
              className={`cmd-btn !py-1 !text-[11.5px] ${category === c.id ? '!border-[#E52332] !bg-[#E52332]/15 !text-white' : ''}`}
            >
              {c.label}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void load();
          }}
          className="flex gap-2"
        >
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-[#929292] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por título, contenido o etiqueta..."
              className="cmd-input w-full pl-9 pr-3 py-2 text-[12.5px]"
            />
          </div>
          <button type="submit" className="cmd-btn">
            Buscar
          </button>
        </form>

        <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
          {entries.length === 0 ? (
            <div className="cmd-elevated p-4 text-[12px] text-[#929292]">Sin resultados para este filtro.</div>
          ) : (
            entries.map((m) => (
              <div key={m.memoryId} className="cmd-elevated p-3.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <strong className="text-[13px] text-[#F5F5F5]">{m.title}</strong>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono-tech text-[10px] uppercase px-2 py-0.5 rounded bg-[#111111] border border-white/10 text-[#929292]">
                      {m.category}
                      {m.agentId ? ` · ${m.agentId}` : ''}
                    </span>
                    <span className="font-mono-tech text-[10px] px-1.5 py-0.5 rounded bg-[#181818] border border-white/10 text-[#F0AE43] flex items-center gap-1">
                      <Lock className="w-2.5 h-2.5" /> {m.accessLevel}
                    </span>
                    <button type="button" onClick={() => handleDelete(m.memoryId)} className="text-[#929292] hover:text-[#EF4444] cursor-pointer ml-1" aria-label="Eliminar memoria">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <p className="text-[12px] text-[#B5B5BD] mt-1.5">{m.content}</p>
                <div className="mt-2.5 flex items-center justify-between gap-2 flex-wrap font-mono-tech text-[10px] text-[#7A7A82]">
                  <div className="flex gap-1.5 flex-wrap">
                    {m.tags.map((t) => (
                      <span key={t} className="px-1.5 py-0.5 rounded bg-white/[0.04] border border-white/[0.06]">
                        #{t}
                      </span>
                    ))}
                  </div>
                  <span>
                    {m.source} · {new Date(m.updatedAt).toLocaleDateString()}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      <form onSubmit={handleCreate} className="cmd-panel p-4 space-y-3 h-fit">
        <h3 className="text-[13px] font-semibold uppercase tracking-[0.08em]">Nueva Entrada de Memoria</h3>
        <div className="grid grid-cols-2 gap-2">
          <select value={newCat} onChange={(e) => setNewCat(e.target.value as 'agent' | 'core' | 'project' | 'mission')} className="cmd-input px-2.5 py-2 text-[12px] font-mono-tech">
            <option value="core">VANTS Core</option>
            <option value="agent">Agente</option>
            <option value="project">Proyecto/Repo</option>
            <option value="mission">Misión</option>
          </select>
          <select value={accessLevel} onChange={(e) => setAccessLevel(e.target.value as 'internal' | 'owner_only' | 'agent_private')} className="cmd-input px-2.5 py-2 text-[12px] font-mono-tech">
            <option value="internal">Acceso: internal</option>
            <option value="owner_only">Acceso: owner_only</option>
            <option value="agent_private">Acceso: agent_private</option>
          </select>
        </div>
        <select value={agentId} onChange={(e) => setAgentId(e.target.value)} className="cmd-input w-full px-2.5 py-2 text-[12px] font-mono-tech">
          <option value="">Global / Sin agente específico</option>
          {agents.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label}
            </option>
          ))}
        </select>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Título de conocimiento..." className="cmd-input w-full px-3 py-2 text-[12.5px]" />
        <textarea rows={4} value={content} onChange={(e) => setContent(e.target.value)} placeholder="Contexto verificado, regla o decisión operativa..." className="cmd-input w-full p-2.5 text-[12.5px]" />
        <input value={tagsRaw} onChange={(e) => setTagsRaw(e.target.value)} placeholder="Etiquetas separadas por coma (ej. policy, oauth)" className="cmd-input w-full px-3 py-2 text-[12px] font-mono-tech" />
        <button type="submit" disabled={title.trim().length < 3 || content.trim().length < 5} className="cmd-btn cmd-btn-primary w-full py-2">
          <Plus className="w-3.5 h-3.5" /> Guardar Memoria
        </button>
        {notice && <div className="font-mono-tech text-[11px] text-[#28C781]">{notice}</div>}
      </form>
    </div>
  );
}

export function IntegrationsView({
  integrations,
  api,
  onGlobalRefresh,
}: {
  integrations: IntegrationRecord[];
  api: ReturnType<typeof createCommandApi>;
  onGlobalRefresh: () => Promise<void>;
}) {
  const [testingId, setTestingId] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, { ok: boolean; msg: string }>>({});

  async function testOne(id: string, simulateError = false) {
    setTestingId(id);
    try {
      const res = await api.testIntegration(id, simulateError);
      setResults((prev) => ({ ...prev, [id]: { ok: res.ok, msg: res.message } }));
      await onGlobalRefresh();
    } catch (err) {
      setResults((prev) => ({ ...prev, [id]: { ok: false, msg: err instanceof Error ? err.message : 'Error registrado en DLQ' } }));
      await onGlobalRefresh();
    } finally {
      setTestingId(null);
    }
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {integrations.map((intg) => {
        const isIsolated = intg.status === 'isolated_dry_run';
        return (
          <div key={intg.id} className="cmd-panel p-4 flex flex-col justify-between gap-3">
            <div>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-[14px] font-semibold">{intg.name}</h3>
                  <div className="font-mono-tech text-[10.5px] text-[#929292]">{intg.category} · {intg.mode}</div>
                </div>
                <span
                  className={`font-mono-tech text-[10px] font-bold px-2 py-0.5 rounded border uppercase ${
                    isIsolated
                      ? 'text-[#F0AE43] border-[#F0AE43]/35 bg-[#F0AE43]/10'
                      : 'text-[#28C781] border-[#28C781]/35 bg-[#28C781]/10'
                  }`}
                >
                  {isIsolated ? 'ISOLATED' : 'ONLINE'}
                </span>
              </div>
              <p className="text-[12px] text-[#929292] mt-2">{intg.description}</p>
              <div className="mt-2.5 font-mono-tech text-[11px] text-[#B5B5BD] bg-[#0B0B0C] border border-white/[0.06] rounded px-2.5 py-1.5 truncate">
                {intg.endpoint}
              </div>
              <div className="mt-2 flex items-center justify-between gap-2 flex-wrap font-mono-tech text-[10px] text-[#929292]">
                <span>Errores: <strong className={intg.errorCount > 0 ? 'text-[#EF4444]' : 'text-[#28C781]'}>{intg.errorCount}</strong></span>
                <span>{intg.lastEventAt ? `Último evento: ${new Date(intg.lastEventAt).toLocaleTimeString()}` : 'Sin eventos recientes'}</span>
              </div>
              {intg.lastError && (
                <div className="mt-1.5 font-mono-tech text-[10.5px] text-[#EF4444] truncate" title={intg.lastError}>
                  Último error: {intg.lastError}
                </div>
              )}
              <div className="mt-2 flex gap-1.5 flex-wrap">
                {intg.permissions.map((perm) => (
                  <span key={perm} className="font-mono-tech text-[10px] px-1.5 py-0.5 rounded bg-[#181818] border border-white/[0.08] text-[#929292]">
                    {perm}
                  </span>
                ))}
              </div>
            </div>

            <div className="pt-3 border-t border-white/[0.06] space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-mono-tech text-[10.5px] text-[#929292] flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#28C781]" /> Server-side
                </span>
                <div className="flex items-center gap-1.5">
                  <button type="button" disabled={testingId === intg.id} onClick={() => testOne(intg.id, true)} className="cmd-btn cmd-btn-danger !py-1 !text-[11px]">
                    <AlertTriangle className="w-3 h-3" /> Simular fallo (DLQ)
                  </button>
                  <button type="button" disabled={testingId === intg.id} onClick={() => testOne(intg.id, false)} className="cmd-btn !py-1 !text-[11px]">
                    <Zap className="w-3 h-3 text-[#E52332]" /> {testingId === intg.id ? 'Probando...' : 'Probar'}
                  </button>
                </div>
              </div>
              {results[intg.id] && (
                <div className={`font-mono-tech text-[11px] flex items-start gap-1.5 ${results[intg.id].ok ? 'text-[#28C781]' : 'text-[#F0AE43]'}`}>
                  {results[intg.id].ok ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" /> : <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />}
                  <span>{results[intg.id].msg}</span>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
