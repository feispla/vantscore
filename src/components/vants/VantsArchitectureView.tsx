import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { Database, Layers, Lock, ShieldCheck } from 'lucide-react';
import {
  ensureVantsAppCheck,
  fetchRecaptchaServerStatus,
  type RecaptchaServerStatus,
} from '../../services/vantsFirebaseAi';
import { CodeBlock } from '../CodeBlock';
import { VantsMfaPanel } from './VantsMfaPanel';

interface VantsArchitectureViewProps {
  projectId: string;
  isSignedIn: boolean;
  userEmail: string | null;
  firebaseUser: User | null;
  onRequestSignIn: () => void;
}

const CONTRACTS_SNIPPET = `export type AgentDomain =
  | "scouting"
  | "sponsorship"
  | "community"
  | "tactics"
  | "platform_ops"
  | "competitive_intel";

export type TargetPlatform = "all" | "web" | "android" | "desktop";

export interface OrchestratorDecision {
  targetAgent: AgentDomain;
  priority: number; // 1-5
  reasoning: string;
}

export interface TaskRequest {
  organizationId: string;
  userRole:
    | "head_coach"
    | "cmo"
    | "community_manager"
    | "automated_tournament_system"
    | "esports_director"
    | "platform_architect";
  targetPlatform?: TargetPlatform;
  prompt: string;
  contextData?: Record<string, unknown>;
}`;

const APP_CHECK_SNIPPET = `// Cliente: Firebase App Check + reCAPTCHA Enterprise (clave pública)
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import { app } from "./firebase";

initializeAppCheck(app, {
  provider: new ReCaptchaEnterpriseProvider(siteKey),
  isTokenAutoRefreshEnabled: true,
});

// Servidor (POST /api/recaptcha/assess): CreateAssessment REST API
const res = await fetch(
  "https://recaptchaenterprise.googleapis.com/v1/projects/semiotic-ion-508913-r1/assessments",
  {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": process.env.RECAPTCHA_ENTERPRISE_API_KEY!,
    },
    body: JSON.stringify({ event: { token, expectedAction, siteKey } }),
  }
);`;

const LAYERS = [
  {
    layer: 'CAPA 1',
    title: 'Ingesta Multiplataforma y Webhooks',
    detail:
      'Operación sincronizada en Web, App Android (Kotlin + Play Integrity) y App de Escritorio (Tauri/Electron) junto a webhooks de Riot API, Steam, Faceit, Twitch, YouTube y Discord.',
  },
  {
    layer: 'CAPA 2',
    title: 'VantsOrchestrator (Router de 6 Dominios)',
    detail:
      'Doble motor resiliente (Gateway Seguro con gemini-4-hydrogen y Firebase AI Logic con respaldo multi-modelo) que clasifica con responseSchema estricto en 6 dominios operativos y prioridad 1–5.',
  },
  {
    layer: 'CAPA 3',
    title: '6 Agentes Especializados + Herramientas Aisladas',
    detail:
      'ScoutAgent (telemetría), TacticsAgent (draft y counter-strats), SponsorAgent (EMV USD), CommunityAgent (Discord ES/EN), PlatformOpsAgent (Web/Android/Desktop) e IntelAgent (ventaja competitiva).',
  },
  {
    layer: 'CAPA 4',
    title: 'Memoria Persistente y Seguridad (Firestore + App Check)',
    detail:
      'Colecciones ai_tasks, scouting_reports y match_events bajo reglas sincronizadas con validación de estado inicial pending_approval y bloqueo terminal tras decisión humana.',
  },
];

export function VantsArchitectureView({
  projectId,
  isSignedIn,
  userEmail,
  firebaseUser,
  onRequestSignIn,
}: VantsArchitectureViewProps) {
  const appCheck = ensureVantsAppCheck();
  const [serverRecaptcha, setServerRecaptcha] = useState<RecaptchaServerStatus | null>(null);

  useEffect(() => {
    let active = true;
    void fetchRecaptchaServerStatus().then((status) => {
      if (active && status) {
        setServerRecaptcha(status);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-6">
      <VantsMfaPanel
        firebaseUser={firebaseUser}
        projectId={projectId}
        onRequestSignIn={onRequestSignIn}
      />

      {/* 4-Layer Architecture */}
      <section
        aria-labelledby="layers-heading"
        className="rounded-lg border border-zinc-800 bg-[#111114] p-5"
      >
        <div className="pb-4 border-b border-zinc-800">
          <h2
            id="layers-heading"
            className="text-sm font-semibold uppercase tracking-wider text-zinc-100 flex items-center gap-2"
          >
            <Layers className="w-4 h-4 text-red-500 shrink-0" aria-hidden="true" />
            <span>Arquitectura de 4 capas (Firebase Native)</span>
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Proyecto conectado: <span className="font-mono text-zinc-200">{projectId}</span>
          </p>
        </div>

        <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {LAYERS.map((item) => (
            <div key={item.layer} className="rounded-md border border-zinc-800 bg-[#09090B] p-4">
              <div className="text-xs font-mono font-semibold text-red-400 uppercase">
                {item.layer}
              </div>
              <h3 className="mt-1 text-sm font-semibold text-zinc-100">{item.title}</h3>
              <p className="mt-1.5 text-xs text-zinc-400 leading-relaxed">{item.detail}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Security, App Check & Firestore Collections */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section
          aria-labelledby="appcheck-heading"
          className="rounded-lg border border-zinc-800 bg-[#111114] p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-zinc-800">
            <h2
              id="appcheck-heading"
              className="text-sm font-semibold uppercase tracking-wider text-zinc-100 flex items-center gap-2"
            >
              <ShieldCheck className="w-4 h-4 text-red-500 shrink-0" aria-hidden="true" />
              <span>Firebase App Check y aislamiento de secretos</span>
            </h2>
            <span
              className={`text-xs font-mono font-semibold uppercase ${
                appCheck.initialized ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {appCheck.initialized ? 'ACTIVO' : 'LISTO PARA ACTIVAR'}
            </span>
          </div>

          <p className="text-xs text-zinc-300 leading-relaxed">{appCheck.note}</p>

          <ul className="space-y-2 text-xs text-zinc-400">
            <li className="flex items-start gap-2">
              <Lock className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                Cero claves privadas de Riot API, Steam, Discord Webhook ni API keys de Google Cloud
                en el bundle del cliente.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <Lock className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                Proveedor cliente:{' '}
                <code className="font-mono text-zinc-200">{appCheck.provider}</code> con clave
                pública configurada.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <Lock className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                Evaluación en servidor (<code className="font-mono text-zinc-200">CreateAssessment</code>{' '}
                vía <code className="font-mono text-zinc-200">/api/recaptcha/assess</code>):{' '}
                {serverRecaptcha?.serverAssessmentConfigured
                  ? `verificación activa en ${serverRecaptcha.projectId} (umbral ≥ ${serverRecaptcha.minScore}).`
                  : `lista para activar al configurar RECAPTCHA_ENTERPRISE_API_KEY en Settings → Secrets.`}
              </span>
            </li>
          </ul>
        </section>

        <section
          aria-labelledby="firestore-collections-heading"
          className="rounded-lg border border-zinc-800 bg-[#111114] p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-zinc-800">
            <h2
              id="firestore-collections-heading"
              className="text-sm font-semibold uppercase tracking-wider text-zinc-100 flex items-center gap-2"
            >
              <Database className="w-4 h-4 text-red-500 shrink-0" aria-hidden="true" />
              <span>Colecciones de Cloud Firestore</span>
            </h2>
            <span
              className={`text-xs font-mono font-semibold uppercase ${
                isSignedIn ? 'text-emerald-400' : 'text-zinc-400'
              }`}
            >
              {isSignedIn ? `AUTH: ${userEmail ?? 'CONECTADO'}` : 'MODO LOCAL'}
            </span>
          </div>

          <div className="space-y-2.5 text-xs">
            <div className="rounded-md border border-zinc-800 bg-[#09090B] p-3">
              <div className="font-mono text-zinc-100 font-semibold">ai_tasks</div>
              <p className="text-zinc-400 mt-0.5">
                Historial de ejecuciones, agente asignado, prioridad, payload de herramienta y
                decisión HITL (pending_approval → approved | rejected).
              </p>
            </div>
            <div className="rounded-md border border-zinc-800 bg-[#09090B] p-3">
              <div className="font-mono text-zinc-100 font-semibold">scouting_reports</div>
              <p className="text-zinc-400 mt-0.5">
                Reportes validados con performanceScore (0–100), fortalezas, factores de riesgo y
                recomendación vinculados atómicamente a ai_tasks.
              </p>
            </div>
            <div className="rounded-md border border-zinc-800 bg-[#09090B] p-3">
              <div className="font-mono text-zinc-100 font-semibold">match_events</div>
              <p className="text-zinc-400 mt-0.5">
                Eventos de torneos provenientes de Riot, Steam, Faceit, Twitch, YouTube o Discord
                enlazados a su tarea de análisis.
              </p>
            </div>
          </div>
        </section>
      </div>

      {/* TypeScript Contracts & App Check Initialization Snippets */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <CodeBlock
          filename="src/types/vantsCore.ts"
          language="ts"
          code={CONTRACTS_SNIPPET}
        />
        <CodeBlock
          filename="src/services/vantsFirebaseAi.ts"
          language="ts"
          code={APP_CHECK_SNIPPET}
        />
      </div>
    </div>
  );
}
