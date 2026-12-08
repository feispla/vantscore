import { useEffect, useMemo, useRef, useState } from 'react';
import { ListChecks, SendHorizontal, ShieldCheck, X } from 'lucide-react';
import type { ApprovalStatus, TaskRequest, VantsExecutionResult } from '../../types/vantsCore';
import { VANTS_AGENTS, VANTS_GUIDE_FAQS, matchGuideFaq, getVantsAgentById } from '../../data/vantsAgents';
import { MarkdownView } from '../MarkdownView';

export interface ChatMissionSummary {
  mode: string;
  confidence: number;
  approvalCount: number;
  agents: { label: string; status: string }[];
}

export interface ChatSendResult {
  ok: boolean;
  execution?: VantsExecutionResult;
  message?: string;
  mission?: ChatMissionSummary;
}

interface VantsAiChatProps {
  open: boolean;
  onClose: () => void;
  initialAgentId: string | null;
  onConsumeInitialAgent: () => void;
  onSend: (request: TaskRequest) => Promise<ChatSendResult>;
  onOpenApprovals: () => void;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  agentName?: string;
  accentHex?: string;
  mission?: ChatMissionSummary;
  routing?: {
    domain: string;
    priority: number;
    reasoning: string;
    modelUsed: string;
    elapsedMs: number;
    toolName?: string;
  };
  taskId?: string;
  status?: ApprovalStatus;
  timeLabel: string;
}

const WELCOME_TEXT =
  '¡Hola! Soy **VANTS AI**, la central de agentes de VANTS. Pregúntame cómo funciona la web, cómo vincular FACEIT/Riot/Twitch, torneos, clips, planes o VANTS Cloud. También puedes darme una orden operativa y la enruto al agente especializado que corresponda. Toda salida de agentes queda en cola hasta tu aprobación (HITL).';

let chatMessageSeq = 0;
function nextMessageId(): string {
  chatMessageSeq += 1;
  return `chat-msg-${Date.now()}-${chatMessageSeq}`;
}

function nowLabel(): string {
  return new Date().toLocaleTimeString('es-419', { hour: '2-digit', minute: '2-digit' });
}

export function VantsAiChat({
  open,
  onClose,
  initialAgentId,
  onConsumeInitialAgent,
  onSend,
  onOpenApprovals,
}: VantsAiChatProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'chat-welcome',
      role: 'assistant',
      text: WELCOME_TEXT,
      agentName: 'VANTS AI · Central de Agentes',
      timeLabel: nowLabel(),
    },
  ]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  // Auto-scroll al último mensaje
  useEffect(() => {
    const el = bodyRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, busy, open]);

  // Escape cierra + bloqueo de scroll de fondo
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  // Prellenado cuando se abre el chat desde un agente concreto
  useEffect(() => {
    if (!open || !initialAgentId) return;
    const agent = getVantsAgentById(initialAgentId);
    if (agent) {
      setInput(agent.quickPrompt);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
    onConsumeInitialAgent();
  }, [open, initialAgentId, onConsumeInitialAgent]);

  const showQuickQuestions = messages.length <= 1;

  const handleSend = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || busy) return;

    setMessages((prev) => [
      ...prev,
      { id: nextMessageId(), role: 'user', text, timeLabel: nowLabel() },
    ]);
    setInput('');

    const faq = matchGuideFaq(text);
    if (faq) {
      setBusy(true);
      await new Promise((resolve) => setTimeout(resolve, 420));
      setBusy(false);
      setMessages((prev) => [
        ...prev,
        {
          id: nextMessageId(),
          role: 'assistant',
          text: faq.answer,
          agentName: 'VANTS AI · Guía Web',
          accentHex: '#ef4444',
          timeLabel: nowLabel(),
        },
      ]);
      return;
    }

    setBusy(true);
    let result: ChatSendResult;
    try {
      result = await onSend({
        organizationId: 'vants_global_hq',
        userRole: 'head_coach',
        prompt: text,
      });
    } catch (err) {
      result = {
        ok: false,
        message: err instanceof Error ? err.message : 'Fallo inesperado del motor de agentes.',
      };
    }
    setBusy(false);

    if (!result.ok || !result.execution) {
      setMessages((prev) => [
        ...prev,
        {
          id: nextMessageId(),
          role: 'error',
          text:
            result.message ??
            'No se pudo ejecutar la orden ahora. Verifica tu conexión o inténtalo de nuevo; también puedes usar el Centro de mando.',
          timeLabel: nowLabel(),
        },
      ]);
      return;
    }

    const execution = result.execution;
    const mission = result.mission;
    const firstTool = execution.toolTrace[0];
    setMessages((prev) => [
      ...prev,
      {
        id: nextMessageId(),
        role: 'assistant',
        text: execution.responseText,
        agentName: execution.agentName,
        accentHex: '#ef4444',
        mission,
        routing: {
          domain: execution.decision.targetAgent,
          priority: execution.decision.priority,
          reasoning: execution.decision.reasoning,
          modelUsed: execution.modelUsed,
          elapsedMs: execution.elapsedMs,
          toolName: firstTool?.name,
        },
        status: execution.status,
        timeLabel: nowLabel(),
      },
    ]);
  };

  const agentRail = useMemo(
    () =>
      VANTS_AGENTS.map((agent) => {
        const AgentIcon = agent.icon;
        return (
          <button
            key={agent.id}
            type="button"
            title={`${agent.name} — ${agent.role}`}
            onClick={() => {
              setInput(agent.quickPrompt);
              inputRef.current?.focus();
            }}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[10px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${agent.accentClasses} hover:brightness-125`}
          >
            <AgentIcon className="w-3 h-3" aria-hidden="true" />
            {agent.name.replace('Agent', '')}
          </button>
        );
      }),
    []
  );

  if (!open) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-[70] flex justify-end" role="dialog" aria-label="Chat VANTS AI">
      <button
        type="button"
        aria-label="Cerrar chat"
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 bg-black/70 backdrop-blur-sm cursor-default"
      />

      <aside className="vants-chat-panel relative h-full w-full sm:max-w-[430px] bg-[#0C0C10]/98 border-l border-red-500/30 flex flex-col shadow-2xl shadow-black/60">
        {/* Cabecera */}
        <header className="h-15 shrink-0 px-4 py-3 border-b border-zinc-800 flex items-center justify-between gap-2 bg-gradient-to-r from-[#16090b] to-transparent">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-zinc-950 border border-red-500/50 p-1.5 flex items-center justify-center shrink-0">
              <img src={`${import.meta.env.BASE_URL}vants-logo.png`} alt="VANTS AI" className="w-full h-full object-contain" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-zinc-50 truncate">VANTS AI · Central de Agentes</div>
              <div className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-400 mt-0.5">
                <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                Protegido con App Check
              </div>
            </div>
          </div>
          <button
            type="button"
            aria-label="Cerrar chat"
            onClick={onClose}
            className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </header>

        {/* Hilo de mensajes */}
        <div ref={bodyRef} className="flex-1 overflow-y-auto px-3.5 py-4 space-y-3.5 vants-chat-scroll">
          {messages.map((message) => {
            if (message.role === 'user') {
              return (
                <div key={message.id} className="flex justify-end">
                  <div className="vants-bubble-user max-w-[85%] rounded-xl rounded-br-sm border border-red-500/40 bg-[#1a0c0e] px-3.5 py-2.5 text-xs text-zinc-100 leading-relaxed">
                    <p className="whitespace-pre-line">{message.text}</p>
                    <div className="mt-1 text-right font-mono text-[9px] text-zinc-500">
                      {message.timeLabel}
                    </div>
                  </div>
                </div>
              );
            }

            if (message.role === 'error') {
              return (
                <div key={message.id} className="flex justify-start">
                  <div className="max-w-[88%] rounded-xl rounded-bl-sm border border-red-800/70 bg-red-950/40 px-3.5 py-2.5 text-xs text-red-200 leading-relaxed">
                    <p>{message.text}</p>
                    <div className="mt-1 font-mono text-[9px] text-red-400/70">{message.timeLabel}</div>
                  </div>
                </div>
              );
            }

            return (
              <div key={message.id} className="flex justify-start">
                <div className="max-w-[92%] rounded-xl rounded-bl-sm border border-zinc-800 bg-[#131317] px-3.5 py-2.5 text-xs text-zinc-200 leading-relaxed">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="font-semibold text-[11px]" style={{ color: message.accentHex ?? '#ef4444' }}>
                      {message.agentName ?? 'VANTS AI'}
                    </span>
                    <span className="font-mono text-[9px] text-zinc-500">{message.timeLabel}</span>
                  </div>
                  <MarkdownView content={message.text} dark />
                  {message.mission && message.mission.agents.length > 0 && (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-sky-500/15 border border-sky-500/40 px-1.5 py-0.5 font-mono text-[9px] text-sky-300">
                        {message.mission.mode === 'hybrid' ? 'Misión híbrida' : 'Agente único'}
                      </span>
                      {message.mission.agents.map((agent) => (
                        <span
                          key={agent.label}
                          className={`rounded px-1.5 py-0.5 font-mono text-[9px] border ${
                            agent.status === 'completed'
                              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                              : 'bg-red-500/15 border-red-500/40 text-red-300'
                          }`}
                        >
                          {agent.label} {agent.status === 'completed' ? '✓' : '✗'}
                        </span>
                      ))}
                      <span className="rounded bg-zinc-800/80 border border-zinc-700 px-1.5 py-0.5 font-mono text-[9px] text-zinc-300">
                        confianza {Math.round(message.mission.confidence * 100)}%
                      </span>
                      {message.mission.approvalCount > 0 && (
                        <span className="rounded bg-amber-500/15 border border-amber-500/40 px-1.5 py-0.5 font-mono text-[9px] text-amber-300">
                          {message.mission.approvalCount} acción(es) en cola HITL
                        </span>
                      )}
                    </div>
                  )}
                  {message.routing && (
                    <div className="mt-2.5 rounded-lg border border-zinc-800 bg-black/40 px-2.5 py-2 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 font-mono text-[9px]">
                        <span className="rounded bg-red-600/15 border border-red-500/40 px-1.5 py-0.5 text-red-300">
                          Router → {message.routing.domain}
                        </span>
                        <span className="rounded bg-zinc-800/80 border border-zinc-700 px-1.5 py-0.5 text-zinc-300">
                          P{message.routing.priority}
                        </span>
                        {message.routing.toolName && (
                          <code className="rounded bg-zinc-900 border border-zinc-800 px-1.5 py-0.5 text-zinc-400">
                            {message.routing.toolName}()
                          </code>
                        )}
                        <span className="text-zinc-500">{message.routing.elapsedMs} ms</span>
                      </div>
                      <p className="text-[10px] text-zinc-500 italic leading-snug">
                        {message.routing.reasoning}
                      </p>
                      <p className="font-mono text-[9px] text-zinc-600 truncate">
                        {message.routing.modelUsed}
                      </p>
                    </div>
                  )}
                  {message.status === 'pending_approval' && (
                    <button
                      type="button"
                      onClick={onOpenApprovals}
                      className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[10px] font-semibold text-amber-300 hover:bg-amber-500/20 transition-colors cursor-pointer"
                    >
                      <ListChecks className="w-3 h-3" aria-hidden="true" />
                      Pendiente HITL · abrir cola
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {busy && (
            <div className="flex justify-start">
              <div className="rounded-xl rounded-bl-sm border border-zinc-800 bg-[#131317] px-3.5 py-2.5">
                <div className="vants-typing flex items-center gap-1" aria-label="VANTS AI está procesando">
                  <span className="w-1.5 h-1.5 rounded-full bg-red-400" />
                  <span className="w-1.5 h-1.5 rounded-full bg-red-400" />
                  <span className="w-1.5 h-1.5 rounded-full bg-red-400" />
                  <span className="ml-1.5 font-mono text-[9px] text-zinc-500">
                    orquestador en ruta…
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Accesos rápidos */}
        <div className="shrink-0 border-t border-zinc-800/80 px-3.5 py-2.5 space-y-2 bg-black/30">
          <div className="flex items-center gap-2 overflow-x-auto vants-rail-scroll pb-0.5">
            <span className="font-mono text-[9px] uppercase tracking-wider text-zinc-600 shrink-0">
              Agentes
            </span>
            {agentRail}
          </div>
          {showQuickQuestions && (
            <div className="space-y-1.5">
              <span className="font-mono text-[9px] uppercase tracking-wider text-zinc-600">
                Preguntas rápidas
              </span>
              <div className="flex flex-wrap gap-1.5">
                {VANTS_GUIDE_FAQS.slice(0, 4).map((faq) => (
                  <button
                    key={faq.id}
                    type="button"
                    onClick={() => void handleSend(faq.question)}
                    disabled={busy}
                    className="rounded-md border border-zinc-800 bg-zinc-900/90 px-2 py-1 text-[10px] text-zinc-400 hover:text-zinc-100 hover:border-zinc-600 disabled:opacity-50 transition-colors cursor-pointer text-left"
                  >
                    {faq.question}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Entrada */}
        <footer className="shrink-0 border-t border-zinc-800 px-3.5 py-3">
          <div className="flex items-end gap-2">
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend(input);
                }
              }}
              rows={2}
              placeholder="Escribe tu duda sobre VANTS o una orden para un agente…"
              aria-label="Mensaje para VANTS AI"
              className="flex-1 resize-none rounded-lg border border-zinc-700 bg-[#101014] focus:border-red-500/60 focus:outline-none px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 leading-relaxed"
            />
            <button
              type="button"
              onClick={() => void handleSend(input)}
              disabled={busy || !input.trim()}
              aria-label="Enviar mensaje"
              className="w-10 h-10 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center text-white transition-colors shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400"
            >
              <SendHorizontal className="w-4.5 h-4.5" aria-hidden="true" />
            </button>
          </div>
          <div className="mt-1.5 flex items-center justify-between font-mono text-[9px] text-zinc-600">
            <span>Enter envía · Shift+Enter salto de línea</span>
            <span>Salidas sujetas a HITL</span>
          </div>
        </footer>
      </aside>
    </div>
  );
}
