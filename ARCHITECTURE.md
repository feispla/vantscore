# VANTS Core — Arquitectura del motor multiagente real (implementación)

Este documento describe cómo quedó implementada la especificación
"VANTS Core — Arquitectura técnica e implementación de los 6 agentes" sobre el
repo existente (React + Vite + Firebase + Express), qué partes están activas
hoy y cuáles quedan para las fases siguientes.

## 1. Componentes implementados (`src/core/`)

| Pieza de la especificación | Archivo | Estado |
| --- | --- | --- |
| Contrato común (`AgentId`, `AgentContext`, `AgentResult`, `ProposedAction`) | `contracts.ts` | ✅ Implementado tal cual, con `evidence`, `confidence`, `proposedActions` y trazas de herramienta |
| `ModelGateway` (único punto de acceso al modelo) | `model-gateway.ts` | ✅ Interfaz `generate<T>()` + adaptador `FirebaseAiLogicModelGateway` (cliente) + `MockModelGateway` para pruebas; esquemas neutrales convertidos a `Schema` de Firebase AI Logic |
| `BaseAgent` | `base-agent.ts` | ✅ Prepara herramientas autorizadas → salida estructurada del modelo → validación y `AgentResult` |
| Seis agentes especializados | `agents.ts` | ✅ Scout, Tactics, Sponsor, Community, PlatformOps, Intel con instrucciones, herramientas y acciones propias |
| `AgentRegistry` | `agent-registry.ts` | ✅ Registro con rechazo de duplicados |
| Orquestador híbrido (planner → executor → aggregator) | `orchestrator.ts`, `planner.ts`, `aggregator.ts` | ✅ Plan con 1..N agentes, ejecución secuencial tolerante a fallos por agente, consolidación y deduplicación de acciones |
| Máquina de estados | `state-machine.ts` | ✅ `created → planning → running → aggregating → validating → pending_approval → approved/rejected → completed`, con `failed` desde cualquier fase activa |
| Timeouts por agente | `orchestrator.ts` | ✅ 45 s por defecto (configurable); el paso falla y la misión se recupera con el resto |
| Reintentos limitados | `orchestrator.ts` | ✅ 1 reintento por agente ante fallo (no abort) |
| Presupuesto de tokens | `orchestrator.ts` | ✅ 60k tokens por misión (configurable); los pasos siguientes se marcan `skipped` sin gastar más |
| Cancelación de tareas | `orchestrator.ts` | ✅ `AbortSignal` entre pasos; misión marcada `cancelled` con nota en el resumen |
| Colaboración entre agentes | `orchestrator.ts`, `base-agent.ts` | ✅ Cada agente recibe los hallazgos previos (`previousFindings`) y cada entrega queda en `agent_messages` |
| Memoria de los agentes | `repository.ts`, `base-agent.ts` | ✅ Memoria individual por agente (`agent_memory`, últimas 3) inyectada como contexto en futuras misiones |
| Permisos y catálogo de herramientas (least privilege) | `permissions.ts`, `tool-executor.ts` | ✅ Cada herramienta declara agentes autorizados, riesgo y si exige HITL; invocaciones bloqueadas quedan auditadas |
| HITL por acción | `permissions.ts`, `repository.ts`, `VantsApprovalQueue` | ✅ Publicar en Discord (y cualquier acción marcada `requiresApproval`) genera una solicitud con herramienta + argumentos exactos; la decisión se consume una sola vez (transacción en Firestore, guardia en local) |
| Persistencia del motor | `repository.ts` + `firestore.rules` | ✅ `agent_runs`, `ai_usage`, `agent_tool_logs`, `agent_messages`, `agent_memory` (create-only, owner-scoped) y `approval_requests` (transición única); `LocalMissionRepository` para vista previa sin sesión |
| Historial de ejecución visible | `VantsApprovalQueue` | ✅ Sección "Historial de ejecución · agent_runs" con agente, estado, modelo, latencia y confianza |
| Idempotencia | `orchestrator.ts` | ✅ Misma orden (org + usuario + prompt) devuelve la misma misión sin re-ejecutar; solicitudes de aprobación deduplicadas por `actionId` |
| Resiliencia | planner + agentes | ✅ Modelo caído → plan determinístico y síntesis honesta por agente; la misión nunca se pierde |

## 2. Integración con la app

- El despacho del Centro de mando y del chat VANTS AI pasa por
  `VantsOrchestrator.executeMission()` (`src/App.tsx` → `runMissionEngine`).
- Si hay un gateway de servidor desplegado (`/api/vants/dispatch` respondiendo
  JSON), su resultado se respeta; en hosting estático el motor corre en el
  cliente con Firebase AI Logic y degradación determinística.
- La Cola HITL muestra dos niveles: tareas (`ai_tasks`) y **solicitudes de
  acción** (`approval_requests`) con herramienta, riesgo y argumentos JSON.
- El chat muestra el plan de la misión: modo (único/híbrido), agentes con
  estado, confianza y cuántas acciones quedaron en cola HITL.
- Las órdenes imperativas ("Redacta…", "Evalúa…") van siempre al motor; la Guía
  Web del chat solo responde preguntas de ayuda.

## 3. Decisiones y desviaciones documentadas

1. **Ejecución en cliente mientras no haya backend desplegado.** La
   especificación exige que el modelo proponga y el backend ejecute. El
   `server.ts` ya implementa ese rol (router 6 dominios, tools con least
   privilege, guardrail HITL, reCAPTCHA Enterprise), pero hoy no está hosteado;
   en producción el worker `vants-ai` es assets-only. Por eso el motor corre en
   el cliente con App Check y herramientas simuladas/verificadas, y la
   publicación real a Discord permanece bloqueada hasta aprobarse **y** existir
   un servidor con el webhook. Siguiente paso natural: hostear el gateway
   (Cloud Run) reutilizando `src/core` con un `ModelGateway` de servidor.
2. **`ai_tasks` no cambió de forma.** Las reglas existentes tienen validadores
   `hasOnly` estrictos y bloqueo terminal; el snapshot de misión vive en las
   colecciones nuevas (`agent_runs`, etc.) y la vista legacy sigue alimentándose
   por el adaptador `legacy-mapper.ts`.
3. **Colecciones diferidas**: `organization_agent_config` queda para la fase de
   configuración por organización (Fase 6, requiere UI administrativa).

## 4. Pruebas de aceptación (`src/core/vants-core-engine.test.ts`, 23 casos)

| Prueba exigida | Resultado |
| --- | --- |
| Orden sencilla → agente correcto | ✅ |
| Orden compleja → coordina varios agentes | ✅ |
| API/modelo caído → fallo controlado sin perder la tarea | ✅ (fallback determinístico) |
| Dos decisiones simultáneas → solo una se consume | ✅ (transacción + guardia) |
| Usuario sin permisos → acción denegada | ✅ (`org:publish`, catálogo por agente) |
| Evento/acción duplicada → no duplica operaciones | ✅ (idempotencia por orden y `actionId`) |
| Acción sensible sin aprobación → bloqueada y auditada | ✅ |
| Acción aprobada → ejecuta la herramienta concreta autorizada | ✅ |
| Agente bloqueado → timeout y recuperación | ✅ (30 casos del motor en `src/core`) |

## 5. Despliegue

1. **Web (Cloudflare)**: `npm run build` + `npx wrangler deploy` con
   `wrangler.jsonc` (assets `./dist`, SPA fallback) y `CLOUDFLARE_API_TOKEN` por
   variable de entorno.
2. **Reglas de Firestore (Firebase)**: las colecciones nuevas requieren
   publicar `firestore.rules` (`firebase deploy --only firestore:rules` desde
   Firebase Console/CLI). Sin ese paso, la sección de solicitudes de acción
   queda vacía de forma segura; el resto de la app funciona igual que antes.
3. **Backend gateway (pendiente)**: hostear `server.ts` (Cloud Run) con
   `GEMINI_API_KEY` en secretos para activar ejecución server-side real de
   acciones aprobadas (Discord, Riot API).

## 6. Fases restantes de la especificación

- Fase 4 (P1): integraciones reales de CommunityAgent (Discord vía backend),
  YouTube/Twitch en SponsorAgent.
- Fase 5 (P1): SDK compartido para Android/Desktop y notificaciones en vivo.
- Fase 6 (P2): coste por agente en USD real, `organization_agent_config`,
  evaluación de calidad con casos de prueba.
