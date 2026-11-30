import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Play,
  RotateCcw,
  Send,
  Square,
  Upload,
} from 'lucide-react';
import {
  FUNCTION_CALLING_PRESETS,
  GROUNDING_PRESETS,
  SAMPLE_IMAGES,
  STREAM_PROMPT_PRESETS,
  STRUCTURED_PRESETS,
  TEXT_PROMPT_PRESETS,
  type BackendProvider,
  type TargetModelId,
} from '../data/presets';
import { generateFirebaseAiCode } from '../utils/sdkGenerator';
import { CodeBlock } from './CodeBlock';
import { MarkdownView } from './MarkdownView';

type PlaygroundMode =
  | 'text'
  | 'stream'
  | 'chat'
  | 'structured'
  | 'multimodal'
  | 'grounding'
  | 'functions';
type OutputTab = 'response' | 'code';

interface GroundingSource {
  title: string;
  uri: string;
}

interface FunctionTraceItem {
  id?: string;
  name: string;
  args: Record<string, unknown>;
  result: Record<string, unknown>;
}

interface ChatMessage {
  role: 'user' | 'model';
  text: string;
}

interface PlaygroundViewProps {
  backend: BackendProvider;
  model: TargetModelId;
  projectId: string;
}

const MODES: Array<{ id: PlaygroundMode; label: string }> = [
  { id: 'text', label: 'Texto' },
  { id: 'stream', label: 'Streaming' },
  { id: 'chat', label: 'Chat' },
  { id: 'structured', label: 'JSON' },
  { id: 'multimodal', label: 'Multimodal' },
  { id: 'grounding', label: 'Google Search' },
  { id: 'functions', label: 'Function Calling' },
];

function renderStructuredValue(value: unknown): React.ReactNode {
  if (value === null || value === undefined) return <span className="text-slate-400">—</span>;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return <span className="text-slate-800">{String(value)}</span>;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return <span className="text-slate-400">Lista vacía</span>;
    const isPrimitiveArray = value.every(
      (item) => typeof item === 'string' || typeof item === 'number'
    );
    if (isPrimitiveArray) {
      return (
        <ul className="list-disc pl-5 space-y-1 text-sm text-slate-700">
          {value.map((item, idx) => (
            <li key={idx}>{String(item)}</li>
          ))}
        </ul>
      );
    }
    return (
      <div className="space-y-2.5">
        {value.map((item, idx) => (
          <div key={idx} className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-sm">
            {renderStructuredValue(item)}
          </div>
        ))}
      </div>
    );
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    return (
      <dl className="space-y-2.5">
        {entries.map(([key, val]) => (
          <div key={key} className="space-y-1">
            <dt className="text-xs font-medium text-slate-500 font-mono">{key}</dt>
            <dd className="text-sm">{renderStructuredValue(val)}</dd>
          </div>
        ))}
      </dl>
    );
  }
  return null;
}

export function PlaygroundView({ backend, model, projectId }: PlaygroundViewProps) {
  const [mode, setMode] = useState<PlaygroundMode>('text');
  const [outputTab, setOutputTab] = useState<OutputTab>('response');

  // Shared execution state
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [elapsedByMode, setElapsedByMode] = useState<Record<PlaygroundMode, number | null>>({
    text: null,
    stream: null,
    chat: null,
    structured: null,
    multimodal: null,
    grounding: null,
    functions: null,
  });

  function setModeElapsed(targetMode: PlaygroundMode, ms: number | null) {
    setElapsedByMode((prev) => ({ ...prev, [targetMode]: ms }));
  }

  const activeElapsedMs = elapsedByMode[mode];

  // Text mode state
  const [textPrompt, setTextPrompt] = useState(TEXT_PROMPT_PRESETS[0].prompt);
  const [systemInstruction, setSystemInstruction] = useState(TEXT_PROMPT_PRESETS[0].system);
  const [textOutput, setTextOutput] = useState<string>('');

  // Stream mode state
  const [streamPrompt, setStreamPrompt] = useState(STREAM_PROMPT_PRESETS[0].prompt);
  const [streamOutput, setStreamOutput] = useState<string>('');
  const [streamChunks, setStreamChunks] = useState<number>(0);
  const abortRef = useRef<AbortController | null>(null);

  // Chat mode state
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');

  // Structured JSON state
  const [structuredPresetId, setStructuredPresetId] = useState<'recipe' | 'tasks' | 'product'>('recipe');
  const [structuredPrompt, setStructuredPrompt] = useState(STRUCTURED_PRESETS[0].defaultPrompt);
  const [structuredRaw, setStructuredRaw] = useState<string>('');
  const [structuredParsed, setStructuredParsed] = useState<unknown>(null);
  const [jsonViewFormat, setJsonViewFormat] = useState<'visual' | 'raw'>('visual');

  // Multimodal state
  const [selectedSampleId, setSelectedSampleId] = useState<'architecture' | 'coffee'>('architecture');
  const [uploadedImage, setUploadedImage] = useState<{
    dataUrl: string;
    base64: string;
    mimeType: string;
    name: string;
  } | null>(null);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [multimodalPrompt, setMultimodalPrompt] = useState(SAMPLE_IMAGES[0].defaultPrompt);
  const [multimodalOutput, setMultimodalOutput] = useState<string>('');

  // Grounding state
  const [groundingPrompt, setGroundingPrompt] = useState(GROUNDING_PRESETS[0].prompt);
  const [groundingOutput, setGroundingOutput] = useState<string>('');
  const [groundingSources, setGroundingSources] = useState<GroundingSource[]>([]);

  // Function calling state
  const [functionsPrompt, setFunctionsPrompt] = useState(FUNCTION_CALLING_PRESETS[0].prompt);
  const [functionsOutput, setFunctionsOutput] = useState<string>('');
  const [functionsTrace, setFunctionsTrace] = useState<FunctionTraceItem[]>([]);

  const activePromptForSdk =
    mode === 'text'
      ? textPrompt
      : mode === 'stream'
        ? streamPrompt
        : mode === 'chat'
          ? chatInput || '¿Cómo manejo errores de cuota en Firebase AI Logic?'
          : mode === 'structured'
            ? structuredPrompt
            : mode === 'grounding'
              ? groundingPrompt
              : mode === 'functions'
                ? functionsPrompt
                : multimodalPrompt;

  const equivalentSdkCode = generateFirebaseAiCode({
    backend,
    model,
    pattern: mode,
    language: 'ts',
    projectId,
    prompt: activePromptForSdk,
    systemInstruction: mode === 'text' ? systemInstruction : undefined,
    structuredPresetId,
  });

  async function handleRunText(e: FormEvent) {
    e.preventDefault();
    if (!textPrompt.trim()) {
      setErrorMsg('Escribe un prompt antes de ejecutar la consulta.');
      return;
    }
    setIsLoading(true);
    setErrorMsg(null);
    setOutputTab('response');
    try {
      const res = await fetch('/api/ai-logic/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: textPrompt, systemInstruction }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.message || 'No se pudo completar la solicitud.');
        return;
      }
      setTextOutput(data.text || '');
      setModeElapsed('text', typeof data.elapsedMs === 'number' ? data.elapsedMs : null);
    } catch {
      setErrorMsg('Error de conexión con el servidor local.');
    } finally {
      setIsLoading(false);
    }
  }

  async function handleRunStream(e: FormEvent) {
    e.preventDefault();
    if (!streamPrompt.trim()) {
      setErrorMsg('Escribe un prompt antes de iniciar el streaming.');
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsLoading(true);
    setErrorMsg(null);
    setStreamOutput('');
    setStreamChunks(0);
    setModeElapsed('stream', null);
    setOutputTab('response');

    try {
      const res = await fetch('/api/ai-logic/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: streamPrompt }),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        setErrorMsg(data.message || 'No se pudo iniciar el streaming.');
        setIsLoading(false);
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() ?? '';

        for (const rawEvent of events) {
          const line = rawEvent.trim();
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload) continue;
          try {
            const parsed = JSON.parse(payload);
            if (parsed.type === 'chunk') {
              setStreamOutput((prev) => prev + (parsed.text ?? ''));
              setStreamChunks(parsed.index ?? 0);
            } else if (parsed.type === 'done') {
              setModeElapsed('stream', typeof parsed.elapsedMs === 'number' ? parsed.elapsedMs : null);
            } else if (parsed.type === 'error') {
              setErrorMsg(parsed.message || 'Error durante el streaming.');
            }
          } catch {
            // Ignore malformed SSE fragment
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setErrorMsg('Se interrumpió la conexión de streaming.');
      }
    } finally {
      setIsLoading(false);
      abortRef.current = null;
    }
  }

  function handleStopStream() {
    abortRef.current?.abort();
    setIsLoading(false);
  }

  async function handleSendChat(e: FormEvent) {
    e.preventDefault();
    const message = chatInput.trim();
    if (!message) {
      setErrorMsg('Escribe un mensaje para enviar al chat.');
      return;
    }

    const previousHistory = chatHistory;
    setChatHistory([...previousHistory, { role: 'user', text: message }]);
    setChatInput('');
    setIsLoading(true);
    setErrorMsg(null);
    setOutputTab('response');

    try {
      const res = await fetch('/api/ai-logic/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, history: previousHistory }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.message || 'Error al responder en el chat.');
        return;
      }
      setChatHistory((prev) => [...prev, { role: 'model', text: data.reply || '' }]);
      setModeElapsed('chat', typeof data.elapsedMs === 'number' ? data.elapsedMs : null);
    } catch {
      setErrorMsg('Error de conexión con el servidor local.');
    } finally {
      setIsLoading(false);
    }
  }

  async function handleRunStructured(e: FormEvent) {
    e.preventDefault();
    if (!structuredPrompt.trim()) {
      setErrorMsg('Escribe una instrucción para generar el JSON.');
      return;
    }
    setIsLoading(true);
    setErrorMsg(null);
    setOutputTab('response');

    try {
      const res = await fetch('/api/ai-logic/structured', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: structuredPrompt, schemaPreset: structuredPresetId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.message || 'No se pudo generar la salida JSON.');
        return;
      }
      setStructuredRaw(data.rawText || '{}');
      setStructuredParsed(data.parsed ?? null);
      setModeElapsed('structured', typeof data.elapsedMs === 'number' ? data.elapsedMs : null);
    } catch {
      setErrorMsg('Error de conexión con el servidor local.');
    } finally {
      setIsLoading(false);
    }
  }

  function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setErrorMsg('Selecciona una imagen en formato JPEG, PNG o WebP.');
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      setErrorMsg('La imagen no debe superar los 6 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = String(reader.result ?? '');
      const base64 = dataUrl.split(',')[1] ?? '';
      setUploadedImage({
        dataUrl,
        base64,
        mimeType: file.type,
        name: file.name,
      });
      setErrorMsg(null);
    };
    reader.readAsDataURL(file);
  }

  async function handleRunMultimodal(e: FormEvent) {
    e.preventDefault();
    if (!multimodalPrompt.trim()) {
      setErrorMsg('Escribe una pregunta sobre la imagen seleccionada.');
      return;
    }
    setIsLoading(true);
    setErrorMsg(null);
    setOutputTab('response');

    try {
      const body = uploadedImage
        ? {
            prompt: multimodalPrompt,
            inlineImage: { mimeType: uploadedImage.mimeType, data: uploadedImage.base64 },
          }
        : {
            prompt: multimodalPrompt,
            sampleImageId: selectedSampleId,
          };

      const res = await fetch('/api/ai-logic/multimodal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.message || 'No se pudo analizar la imagen.');
        return;
      }
      setMultimodalOutput(data.text || '');
      setModeElapsed('multimodal', typeof data.elapsedMs === 'number' ? data.elapsedMs : null);
    } catch {
      setErrorMsg('Error de conexión con el servidor local.');
    } finally {
      setIsLoading(false);
    }
  }

  async function handleRunGrounding(e: FormEvent) {
    e.preventDefault();
    if (!groundingPrompt.trim()) {
      setErrorMsg('Escribe una pregunta para buscar con Google Search.');
      return;
    }
    setIsLoading(true);
    setErrorMsg(null);
    setOutputTab('response');

    try {
      const res = await fetch('/api/ai-logic/grounding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: groundingPrompt }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.message || 'No se pudo completar la consulta con Google Search.');
        return;
      }
      setGroundingOutput(data.text || '');
      setGroundingSources(Array.isArray(data.sources) ? data.sources : []);
      setModeElapsed('grounding', typeof data.elapsedMs === 'number' ? data.elapsedMs : null);
    } catch {
      setErrorMsg('Error de conexión con el servidor local.');
    } finally {
      setIsLoading(false);
    }
  }

  async function handleRunFunctionCalling(e: FormEvent) {
    e.preventDefault();
    if (!functionsPrompt.trim()) {
      setErrorMsg('Escribe una solicitud para probar Function Calling.');
      return;
    }
    setIsLoading(true);
    setErrorMsg(null);
    setOutputTab('response');

    try {
      const res = await fetch('/api/ai-logic/function-calling', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: functionsPrompt }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.message || 'No se pudo ejecutar Function Calling.');
        return;
      }
      setFunctionsOutput(data.text || '');
      setFunctionsTrace(Array.isArray(data.trace) ? data.trace : []);
      setModeElapsed('functions', typeof data.elapsedMs === 'number' ? data.elapsedMs : null);
    } catch {
      setErrorMsg('Error de conexión con el servidor local.');
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>Laboratorio en vivo</span>
            <span aria-hidden="true">·</span>
            <span>Ejecución real con Gemini</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Prueba los flujos de Firebase AI Logic
          </h1>
        </div>

        {/* Mode Selector */}
        <div
          role="tablist"
          aria-label="Modo de prueba del laboratorio"
          className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg"
        >
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={mode === m.id}
              onClick={() => {
                setMode(m.id);
                setErrorMsg(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === m.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Split Workbench */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Input Controls */}
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          {mode === 'text' && (
            <form onSubmit={handleRunText} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900">
                  Generación de texto (generateContent)
                </h2>
                <div className="flex flex-wrap gap-1.5">
                  {TEXT_PROMPT_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        setTextPrompt(preset.prompt);
                        setSystemInstruction(preset.system);
                      }}
                      className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="text-system-input" className="block text-xs font-medium text-slate-600">
                  Instrucción de sistema (opcional)
                </label>
                <input
                  id="text-system-input"
                  type="text"
                  value={systemInstruction}
                  onChange={(e) => setSystemInstruction(e.target.value)}
                  placeholder="Define el tono o rol del modelo..."
                  className="w-full h-10 px-3 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-orange-600 focus:ring-2 focus:ring-orange-600/15"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="text-prompt-input" className="block text-xs font-medium text-slate-600">
                  Prompt
                </label>
                <textarea
                  id="text-prompt-input"
                  rows={5}
                  value={textPrompt}
                  onChange={(e) => setTextPrompt(e.target.value)}
                  placeholder="Escribe tu consulta para Gemini..."
                  className="w-full p-3 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-orange-600 focus:ring-2 focus:ring-orange-600/15 resize-y"
                />
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#C2410C] hover:bg-[#9A3412] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                {isLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Play className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{isLoading ? 'Ejecutando...' : 'Ejecutar consulta'}</span>
              </button>
            </form>
          )}

          {mode === 'stream' && (
            <form onSubmit={handleRunStream} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900">
                  Respuesta progresiva (generateContentStream)
                </h2>
                <div className="flex flex-wrap gap-1.5">
                  {STREAM_PROMPT_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => setStreamPrompt(preset.prompt)}
                      className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="stream-prompt-input" className="block text-xs font-medium text-slate-600">
                  Prompt en streaming
                </label>
                <textarea
                  id="stream-prompt-input"
                  rows={5}
                  value={streamPrompt}
                  onChange={(e) => setStreamPrompt(e.target.value)}
                  className="w-full p-3 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-orange-600 focus:ring-2 focus:ring-orange-600/15 resize-y"
                />
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="submit"
                  disabled={isLoading}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#C2410C] hover:bg-[#9A3412] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  {isLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Play className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>{isLoading ? 'Recibiendo fragmentos...' : 'Iniciar streaming'}</span>
                </button>
                {isLoading && (
                  <button
                    type="button"
                    onClick={handleStopStream}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Square className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Detener</span>
                  </button>
                )}
              </div>
            </form>
          )}

          {mode === 'chat' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900">
                  Chat multi-turno (startChat)
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setChatHistory([]);
                    setModeElapsed('chat', null);
                    setErrorMsg(null);
                  }}
                  disabled={chatHistory.length === 0}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 disabled:opacity-40 bg-slate-100 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Reiniciar chat</span>
                </button>
              </div>

              <p className="text-xs text-slate-500 leading-relaxed">
                Cada mensaje envía el historial acumulado (<code className="font-mono">history</code>) para mantener contexto entre turnos.
              </p>

              <div className="flex flex-wrap gap-1.5">
                {[
                  '¿Cómo agrego Firebase App Check a mi proyecto Vite?',
                  '¿Qué diferencia hay entre GoogleAIBackend y VertexAIBackend?',
                ].map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setChatInput(q)}
                    className="px-2.5 py-1 text-xs text-left font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
                  >
                    {q}
                  </button>
                ))}
              </div>

              <form onSubmit={handleSendChat} className="space-y-3">
                <label htmlFor="chat-message-input" className="block text-xs font-medium text-slate-600">
                  Nuevo mensaje
                </label>
                <div className="flex gap-2">
                  <input
                    id="chat-message-input"
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Pregunta sobre Firebase AI Logic..."
                    className="flex-1 h-10 px-3 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-orange-600 focus:ring-2 focus:ring-orange-600/15"
                  />
                  <button
                    type="submit"
                    disabled={isLoading}
                    className="inline-flex items-center gap-1.5 px-4 h-10 text-sm font-medium text-white bg-[#C2410C] hover:bg-[#9A3412] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {isLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Send className="w-4 h-4" aria-hidden="true" />
                    )}
                    <span>Enviar</span>
                  </button>
                </div>
              </form>
            </div>
          )}

          {mode === 'structured' && (
            <form onSubmit={handleRunStructured} className="space-y-4">
              <div className="space-y-2">
                <h2 className="text-base font-semibold text-slate-900">
                  Salida JSON estructurada (Schema)
                </h2>
                <div
                  role="group"
                  aria-label="Selector de esquema JSON"
                  className="grid grid-cols-1 sm:grid-cols-3 gap-2"
                >
                  {STRUCTURED_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setStructuredPresetId(preset.id);
                        setStructuredPrompt(preset.defaultPrompt);
                      }}
                      aria-pressed={structuredPresetId === preset.id}
                      className={`px-3 py-2 text-left rounded-lg border transition-colors cursor-pointer ${
                        structuredPresetId === preset.id
                          ? 'bg-orange-50/70 border-orange-300 text-slate-900'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span className="block text-xs font-semibold">{preset.label}</span>
                    </button>
                  ))}
                </div>
                <p className="text-xs text-slate-500">
                  {STRUCTURED_PRESETS.find((p) => p.id === structuredPresetId)?.description}
                </p>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="structured-prompt-input" className="block text-xs font-medium text-slate-600">
                  Instrucción de extracción o generación
                </label>
                <textarea
                  id="structured-prompt-input"
                  rows={4}
                  value={structuredPrompt}
                  onChange={(e) => setStructuredPrompt(e.target.value)}
                  className="w-full p-3 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-orange-600 focus:ring-2 focus:ring-orange-600/15 resize-y"
                />
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#C2410C] hover:bg-[#9A3412] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                {isLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Play className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{isLoading ? 'Generando JSON...' : 'Generar JSON tipado'}</span>
              </button>
            </form>
          )}

          {mode === 'multimodal' && (
            <form onSubmit={handleRunMultimodal} className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900">
                  Análisis multimodal (Imagen + Texto)
                </h2>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer transition-colors whitespace-nowrap">
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Subir imagen</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleFileUpload}
                    className="sr-only"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {SAMPLE_IMAGES.map((sample) => {
                  const isActive = !uploadedImage && selectedSampleId === sample.id;
                  const isBroken = brokenImages[sample.id];
                  return (
                    <button
                      key={sample.id}
                      type="button"
                      onClick={() => {
                        setUploadedImage(null);
                        setSelectedSampleId(sample.id);
                        setMultimodalPrompt(sample.defaultPrompt);
                      }}
                      aria-pressed={isActive}
                      className={`text-left rounded-lg border overflow-hidden transition-colors cursor-pointer ${
                        isActive
                          ? 'border-orange-500 ring-2 ring-orange-500/20'
                          : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="aspect-[4/3] bg-slate-100 overflow-hidden">
                        {isBroken ? (
                          <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 bg-slate-100 text-slate-500 p-3 text-center">
                            <ImageIcon className="w-5 h-5" aria-hidden="true" />
                            <span className="text-xs font-medium">{sample.title}</span>
                          </div>
                        ) : (
                          <img
                            src={sample.src}
                            alt={sample.caption}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setBrokenImages((prev) => ({ ...prev, [sample.id]: true }))
                            }
                            className="w-full h-full object-cover"
                          />
                        )}
                      </div>
                      <div className="p-2.5 bg-white">
                        <span className="block text-xs font-semibold text-slate-900">
                          {sample.title}
                        </span>
                        <span className="block text-[11px] text-slate-500 truncate">
                          {sample.caption}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {uploadedImage && (
                <div className="flex items-center justify-between gap-3 p-3 rounded-lg border border-orange-200 bg-orange-50/50">
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={uploadedImage.dataUrl}
                      alt={`Vista previa de ${uploadedImage.name}`}
                      referrerPolicy="no-referrer"
                      className="w-12 h-12 rounded object-cover shrink-0 border border-slate-200"
                    />
                    <div className="min-w-0">
                      <span className="block text-xs font-semibold text-slate-900 truncate">
                        {uploadedImage.name}
                      </span>
                      <span className="block text-[11px] text-slate-500">
                        Imagen local seleccionada
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setUploadedImage(null)}
                    className="text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap cursor-pointer"
                  >
                    Quitar
                  </button>
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="multimodal-prompt-input" className="block text-xs font-medium text-slate-600">
                  Pregunta sobre la imagen
                </label>
                <textarea
                  id="multimodal-prompt-input"
                  rows={3}
                  value={multimodalPrompt}
                  onChange={(e) => setMultimodalPrompt(e.target.value)}
                  className="w-full p-3 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-orange-600 focus:ring-2 focus:ring-orange-600/15 resize-y"
                />
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#C2410C] hover:bg-[#9A3412] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                {isLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Play className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{isLoading ? 'Analizando imagen...' : 'Analizar imagen'}</span>
              </button>
            </form>
          )}

          {mode === 'grounding' && (
            <form onSubmit={handleRunGrounding} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900">
                  Grounding con Google Search (tools: googleSearch)
                </h2>
                <div className="flex flex-wrap gap-1.5">
                  {GROUNDING_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => setGroundingPrompt(preset.prompt)}
                      className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <p className="text-xs text-slate-500 leading-relaxed">
                Conecta Gemini con resultados recientes de la web y devuelve las fuentes verificadas en{' '}
                <code className="font-mono">groundingMetadata.groundingChunks</code>.
              </p>

              <div className="space-y-1.5">
                <label htmlFor="grounding-prompt-input" className="block text-xs font-medium text-slate-600">
                  Consulta fundamentada en la web
                </label>
                <textarea
                  id="grounding-prompt-input"
                  rows={4}
                  value={groundingPrompt}
                  onChange={(e) => setGroundingPrompt(e.target.value)}
                  className="w-full p-3 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-orange-600 focus:ring-2 focus:ring-orange-600/15 resize-y"
                />
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#C2410C] hover:bg-[#9A3412] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                {isLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Play className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{isLoading ? 'Buscando y generando...' : 'Consultar con Google Search'}</span>
              </button>
            </form>
          )}

          {mode === 'functions' && (
            <form onSubmit={handleRunFunctionCalling} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900">
                  Function Calling (functionDeclarations)
                </h2>
                <div className="flex flex-wrap gap-1.5">
                  {FUNCTION_CALLING_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => setFunctionsPrompt(preset.prompt)}
                      className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <p className="text-xs text-slate-500 leading-relaxed">
                Herramientas registradas: <code className="font-mono">consultarInventario(sku)</code>,{' '}
                <code className="font-mono">calcularEnvio(ciudad, pesoKg)</code> y{' '}
                <code className="font-mono">consultarPedido(pedidoId)</code>. El modelo decide qué función llamar y sintetiza la respuesta final.
              </p>

              <div className="space-y-1.5">
                <label htmlFor="functions-prompt-input" className="block text-xs font-medium text-slate-600">
                  Solicitud del usuario
                </label>
                <textarea
                  id="functions-prompt-input"
                  rows={4}
                  value={functionsPrompt}
                  onChange={(e) => setFunctionsPrompt(e.target.value)}
                  className="w-full p-3 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-orange-600 focus:ring-2 focus:ring-orange-600/15 resize-y"
                />
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#C2410C] hover:bg-[#9A3412] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                {isLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Play className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{isLoading ? 'Ejecutando herramientas...' : 'Probar Function Calling'}</span>
              </button>
            </form>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800"
            >
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="leading-relaxed">{errorMsg}</p>
            </div>
          )}
        </section>

        {/* Right: Output / Equivalent Code Inspector */}
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
            <div
              role="tablist"
              aria-label="Vista de resultados o código SDK"
              className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
            >
              <button
                type="button"
                role="tab"
                aria-selected={outputTab === 'response'}
                onClick={() => setOutputTab('response')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  outputTab === 'response'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Respuesta en vivo
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={outputTab === 'code'}
                onClick={() => setOutputTab('code')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  outputTab === 'code'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Código firebase/ai
              </button>
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-500 font-mono tabular-nums">
              {mode === 'stream' && streamChunks > 0 && <span>{streamChunks} chunks</span>}
              {mode === 'stream' && streamChunks > 0 && activeElapsedMs !== null && (
                <span aria-hidden="true">·</span>
              )}
              {activeElapsedMs !== null && <span>{(activeElapsedMs / 1000).toFixed(2)} s</span>}
            </div>
          </div>

          <div className="p-6 min-h-[360px]" data-testid="playground-output-panel">
            {outputTab === 'code' ? (
              <CodeBlock
                code={equivalentSdkCode}
                filename={`firebase-ai-${mode}.ts`}
                language="ts"
              />
            ) : mode === 'chat' ? (
              chatHistory.length === 0 ? (
                <div className="h-[300px] flex flex-col items-center justify-center text-center space-y-2">
                  <p className="text-sm font-medium text-slate-900">Conversación vacía</p>
                  <p className="text-xs text-slate-500 max-w-xs leading-relaxed">
                    Envía un mensaje desde el panel izquierdo para probar el flujo multi-turno de{' '}
                    <code className="font-mono">model.startChat()</code>.
                  </p>
                </div>
              ) : (
                <div className="space-y-4 max-h-[460px] overflow-y-auto pr-1">
                  {chatHistory.map((msg, idx) => (
                    <div
                      key={idx}
                      className={`rounded-lg p-4 text-sm ${
                        msg.role === 'user'
                          ? 'bg-slate-100 text-slate-900 ml-6'
                          : 'bg-white border border-slate-200 mr-4'
                      }`}
                    >
                      <span className="block text-[11px] font-medium text-slate-500 mb-1.5">
                        {msg.role === 'user' ? 'Tú' : 'Modelo Gemini'}
                      </span>
                      {msg.role === 'user' ? (
                        <p className="text-slate-800">{msg.text}</p>
                      ) : (
                        <MarkdownView content={msg.text} />
                      )}
                    </div>
                  ))}
                  {isLoading && (
                    <div className="flex items-center gap-2 text-xs text-slate-500 py-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      <span>Generando respuesta...</span>
                    </div>
                  )}
                </div>
              )
            ) : mode === 'structured' ? (
              !structuredRaw && !isLoading ? (
                <div className="h-[300px] flex flex-col items-center justify-center text-center space-y-2">
                  <p className="text-sm font-medium text-slate-900">Sin salida JSON todavía</p>
                  <p className="text-xs text-slate-500 max-w-xs leading-relaxed">
                    Selecciona un esquema y haz clic en “Generar JSON tipado” para validar la estructura devuelta.
                  </p>
                </div>
              ) : isLoading ? (
                <div className="h-[300px] flex items-center justify-center gap-2.5 text-sm text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin text-[#C2410C]" aria-hidden="true" />
                  <span>Generando JSON conforme al esquema...</span>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-600">
                      Resultado estructurado válido
                    </span>
                    <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
                      <button
                        type="button"
                        onClick={() => setJsonViewFormat('visual')}
                        className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                          jsonViewFormat === 'visual'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600'
                        }`}
                      >
                        Vista estructurada
                      </button>
                      <button
                        type="button"
                        onClick={() => setJsonViewFormat('raw')}
                        className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                          jsonViewFormat === 'raw'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600'
                        }`}
                      >
                        JSON sin formato
                      </button>
                    </div>
                  </div>

                  {jsonViewFormat === 'visual' && structuredParsed ? (
                    <div className="rounded-lg border border-slate-200 p-4 bg-white">
                      {renderStructuredValue(structuredParsed)}
                    </div>
                  ) : (
                    <CodeBlock
                      code={
                        structuredParsed
                          ? JSON.stringify(structuredParsed, null, 2)
                          : structuredRaw
                      }
                      filename="response.json"
                      language="json"
                    />
                  )}
                </div>
              )
            ) : mode === 'grounding' ? (
              isLoading ? (
                <div className="h-[300px] flex items-center justify-center gap-2.5 text-sm text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin text-[#C2410C]" aria-hidden="true" />
                  <span>Consultando Google Search y sintetizando respuesta...</span>
                </div>
              ) : !groundingOutput ? (
                <div className="h-[300px] flex flex-col items-center justify-center text-center space-y-2">
                  <p className="text-sm font-medium text-slate-900">Listo para búsqueda fundamentada</p>
                  <p className="text-xs text-slate-500 max-w-xs leading-relaxed">
                    Ejecuta una consulta para obtener una respuesta con citas verificables de Google Search.
                  </p>
                </div>
              ) : (
                <div className="space-y-5">
                  <MarkdownView content={groundingOutput} />
                  {groundingSources.length > 0 && (
                    <div className="pt-4 border-t border-slate-200 space-y-2">
                      <h3 className="text-xs font-semibold text-slate-600">
                        Fuentes web citadas ({groundingSources.length})
                      </h3>
                      <ul className="space-y-1.5">
                        {groundingSources.map((src, idx) => (
                          <li key={idx}>
                            <a
                              href={src.uri}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1.5 text-xs text-[#C2410C] hover:underline break-all"
                            >
                              <span>{src.title}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                            </a>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )
            ) : mode === 'functions' ? (
              isLoading ? (
                <div className="h-[300px] flex items-center justify-center gap-2.5 text-sm text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin text-[#C2410C]" aria-hidden="true" />
                  <span>Ejecutando ciclo FunctionCall → FunctionResponse...</span>
                </div>
              ) : !functionsOutput ? (
                <div className="h-[300px] flex flex-col items-center justify-center text-center space-y-2">
                  <p className="text-sm font-medium text-slate-900">Listo para ejecutar herramientas</p>
                  <p className="text-xs text-slate-500 max-w-xs leading-relaxed">
                    Verás paso a paso qué funciones invocó el modelo, los argumentos elegidos y la respuesta final sintetizada.
                  </p>
                </div>
              ) : (
                <div className="space-y-5">
                  {functionsTrace.length > 0 && (
                    <div className="space-y-2.5">
                      <h3 className="text-xs font-semibold text-slate-600">
                        Traza de invocaciones ({functionsTrace.length})
                      </h3>
                      {functionsTrace.map((step, idx) => (
                        <div
                          key={idx}
                          className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-2 text-xs font-mono"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#C2410C]">
                              {idx + 1}. {step.name}()
                            </span>
                            <span className="text-slate-500">Turno 1 → Resultado</span>
                          </div>
                          <div className="text-slate-700 overflow-x-auto">
                            <span className="text-slate-500">args: </span>
                            {JSON.stringify(step.args)}
                          </div>
                          <div className="text-slate-700 overflow-x-auto">
                            <span className="text-slate-500">response: </span>
                            {JSON.stringify(step.result)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className={functionsTrace.length > 0 ? 'pt-4 border-t border-slate-200' : ''}>
                    <h3 className="text-xs font-semibold text-slate-600 mb-2">
                      Respuesta final al usuario
                    </h3>
                    <MarkdownView content={functionsOutput} />
                  </div>
                </div>
              )
            ) : (
              (() => {
                const activeText =
                  mode === 'text'
                    ? textOutput
                    : mode === 'stream'
                      ? streamOutput
                      : multimodalOutput;

                if (!activeText && isLoading) {
                  return (
                    <div className="h-[300px] flex items-center justify-center gap-2.5 text-sm text-slate-500">
                      <Loader2 className="w-4 h-4 animate-spin text-[#C2410C]" aria-hidden="true" />
                      <span>Esperando respuesta del modelo...</span>
                    </div>
                  );
                }

                if (!activeText) {
                  return (
                    <div className="h-[300px] flex flex-col items-center justify-center text-center space-y-2">
                      <p className="text-sm font-medium text-slate-900">Listo para ejecutar</p>
                      <p className="text-xs text-slate-500 max-w-xs leading-relaxed">
                        Ejecuta una consulta desde el panel izquierdo para ver la respuesta real del modelo y comparar el código SDK equivalente.
                      </p>
                    </div>
                  );
                }

                return <MarkdownView content={activeText} />;
              })()
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
