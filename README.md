# VANTS Core — Esports AI Gateway & Multi-Agent Orchestrator

> **Repositorio oficial del cerebro autónomo de IA de VANTS GAMES (`feispla/vantscore`).**
> Sustituye a `VANTSGAMES/VANTS-nucleoAI` (archivado / solo lectura).
> Opera en **Cloudflare Workers + D1 + Gemini** (\$0/mes) con despliegue continuo de la consola oficial **`vants-ai`** (`https://vants.cc/ai/` y `https://ai.vants.cc/`) y del Gateway de producción **`vants-ai-gateway`** (`https://gateway.vants.cc`), además del servidor Node 22 (`server.ts` + `Dockerfile`) listo para Cloud Run / Firestore Admin.
>
> **Mapa complementario del ecosistema (Workers, dominios y puente Discord `/ia`):** [`docs/CEREBRO-VANTS.md`](./docs/CEREBRO-VANTS.md)

<!-- ecosistema-vants:inicio -->
## Ecosistema VANTS

Estás en **`feispla/vantscore`** (en rojo en el diagrama). Todos los productos se llaman **VANTS** o **VANTS GAMES**.

```mermaid
flowchart LR
  jug(["Jugadores"])
  subgraph PC["En el PC o el móvil"]
    desktop["VANTS PC · Windows<br/>VANTS-desktop"]
    clipper["VANTS Clipper<br/>VANTS-Clipper"]
    mobile["VANTS Android<br/>VANTSmobile"]
  end
  subgraph NUBE["Cloudflare"]
    web["vants.cc + int.vants.cc<br/>VANTSGames-web"]
    core["ai.vants.cc · gateway<br/>vantscore"]
    bot["Bot Discord · bot.vants.cc<br/>VANTS-Bus"]
    cloud["clips.vants.cc<br/>VANTScloud"]
    faceit["Webhook FACEIT<br/>VANTS-faceit-webhook"]
    bus[("vants-bus<br/>bus de eventos")]
    d1[("D1 vants-db")]
  end
  subgraph APARTE["Proyectos aparte"]
    studio["servicios.vants.cc<br/>VANTSstudio"]
    track["VANTS Track<br/>VANTStrack"]
  end
  releases["Descargas<br/>Vants-Releases"]
  store["Microsoft Store"]
  discord["Discord"]
  fit["FACEIT"]

  jug --> desktop & web & mobile & discord
  clipper -.->|va dentro del instalador| desktop
  desktop -->|tag vX.Y.Z| releases
  clipper -->|tag clipper-vX.Y.Z| releases
  releases -->|descarga y auto-actualización| desktop
  desktop -.->|paquete MSIX| store
  desktop -->|login, Shield, perfiles| web
  desktop & clipper -->|subir clips| cloud
  cloud --> web
  mobile --> web
  web --> d1
  web -->|consola IA| core
  core <--> bus
  bot <--> bus
  bot <--> discord
  fit --> faceit --> bus
  faceit --> d1

  classDef actual fill:#dc2626,stroke:#fff,color:#fff,stroke-width:2px
  class core actual
```

| Repositorio | Qué es | Dónde corre | Cómo se publica |
| --- | --- | --- | --- |
| [`VANTSGAMES/VANTSGames-web`](https://github.com/VANTSGAMES/VANTSGames-web) | Web oficial y API: torneos, perfiles, clips, VANTS Control | vants.cc · int.vants.cc (Workers `vants` y `vants-integraciones`) | Push a `main` → despliega vants.cc |
| [`VANTSGAMES/VANTS-desktop`](https://github.com/VANTSGAMES/VANTS-desktop) | VANTS PC: app de escritorio para Windows (Electron), incluye VANTS Clipper y VANTS Shield | PC del jugador (`VANTS.exe`) | Tag `vX.Y.Z` → instalador en Vants-Releases · MSIX a mano en Partner Center |
| [`VANTSGAMES/VANTS-Clipper`](https://github.com/VANTSGAMES/VANTS-Clipper) | VANTS Clipper: Instant Replay F8, clips y Shorts (Python) | PC del jugador, dentro de VANTS PC | Tag `vX.Y.Z` → `clipper-vX.Y.Z` en Vants-Releases |
| [`feispla/Vants-Releases`](https://github.com/feispla/Vants-Releases) | Descargas públicas: instaladores, `latest.yml` y checksums | GitHub Releases | Lo rellenan los workflows de VANTS-desktop y VANTS-Clipper |
| **[`feispla/vantscore`](https://github.com/feispla/vantscore)** | VANTS AI: consola multiagente y AI Gateway | ai.vants.cc · gateway.vants.cc | Push a `main` → despliega ai.vants.cc |
| [`VANTSGAMES/VANTS-Bus`](https://github.com/VANTSGAMES/VANTS-Bus) | Bot de Discord `vantsbot` conectado al bus de eventos | bot.vants.cc | Push a `main` → Cloudflare Workers Builds |
| [`feispla/VANTScloud`](https://github.com/feispla/VANTScloud) | Almacén de clips de VANTS PC y Clipper | clips.vants.cc (`vants-clipper-cloud`) | Push a `main` que toque `src/` → despliega |
| [`VANTSGAMES/VANTS-faceit-webhook`](https://github.com/VANTSGAMES/VANTS-faceit-webhook) | Recibe los webhooks de FACEIT y los pasa al bus | vants.cc/api/webhooks/faceit | Push a `main` → despliega |
| [`feispla/VANTSmobile`](https://github.com/feispla/VANTSmobile) | VANTS Android nativa (Kotlin + Compose) | Móvil Android (`com.vants.app`) | CI de GitHub genera el APK |
| [`feispla/VANTSstudio`](https://github.com/feispla/VANTSstudio) | Web de servicios (creación web, soporte, asistente 24/7) | servicios.vants.cc (`vants-servicios`) | `npm run deploy` a mano |
| [`feispla/VANTStrack`](https://github.com/feispla/VANTStrack) | VANTS Track: prototipo de tracker y perfil del jugador | Local (`node server.js`) | Sin despliegue automático |

**Nombres antiguos.** GitHub redirige los nombres viejos, pero usa siempre el actual:

| Antes | Ahora |
| --- | --- |
| `VANTSGAMES/banter`, «Banter» | `VANTSGAMES/VANTS-desktop` · **VANTS PC** |
| `VANTSGAMES/VANTSbot-cf`, `VANTSGAMES/vants-bus` | `VANTSGAMES/VANTS-Bus` (Worker `vantsbot`) |
| `feispla/App-Android` | `feispla/VANTSmobile` |
| `feispla/Clipper-Releases` | `feispla/VANTScloud` (los instaladores de Clipper están en `feispla/Vants-Releases`) |
| `feispla/VANTS-servicios` | `feispla/VANTSstudio` |
| WinGet `VANTSGAMES.Banter` | WinGet `VANTSGAMES.VANTS` |
<!-- ecosistema-vants:fin -->

---

## 1. Diagrama de Arquitectura Completa (Producción vs Preview)

> **Para trabajadores y agentes de IA (Claude, Gemini, Codex, Antigravity):** este diagrama refleja el estado **real en vivo** del ecosistema VANTS. **Producción** y **Preview** están completamente aislados a nivel de Worker, base de datos D1, autenticación y bindings.

```mermaid
flowchart LR
    subgraph Clients["Canales y Clientes VANTS"]
        webUser["Usuario / Owner en vants.cc/ai/"]
        discordUser["Discord Server (/ia + Avisos VANTS)"]
        pcApp["VANTS PC Desktop (Electron)"]
        previewLab["Laboratorio QA (preview.vants.cc/gateway/)"]
    end

    subgraph ProdEdge["Cloudflare Edge — PRODUCCION REAL (DRY_RUN = false)"]
        vantsWeb["Worker: vants (vants.cc)"]
        vantsAi["Worker: vants-ai (ai.vants.cc + /ai/*)"]
        vantsInt["Worker: vants-integraciones (JWKS RS256 + Control + UptimeRobot)"]
        gwProd["Worker: vants-ai-gateway (gateway.vants.cc)"]
        d1Prod[("D1: vants-gateway-db")]
        vantsBus["Worker: vants-bus (HMAC-SHA256 + cursor ULID)"]
        vantsBot["Worker: vantsbot (bot.vants.cc + Cron 1m + DM /ia)"]
        cronProd["Cron Autonomo (cada 5 min)"]
    end

    subgraph ExternalAI["Modelo IA Externo"]
        geminiApi["Google Gemini API (gemini-flash-lite-latest)"]
    end

    subgraph PreviewEdge["Cloudflare Edge — PREVIEW AISLADO (DRY_RUN = true)"]
        vantsPrev["Worker: vants-preview (preview.vants.cc)"]
        gwPrev["Worker: vants-ai-gateway-preview (sin ruta publica)"]
        d1Prev[("D1: vants-gateway-preview-db")]
    end

    webUser -->|"HTTPS + Cookie vants_rt"| vantsWeb
    vantsWeb -->|"POST /auth/refresh (JWT RS256)"| vantsInt
    vantsWeb -->|"Service Binding VANTS_AI (/ai/*)"| vantsAi
    vantsAi -->|"Service Binding VANTS_GATEWAY (/ai/gw/*, sin cookies)"| gwProd

    discordUser --> vantsBot
    vantsBot -->|"Mision asincrona /ia + eventos HMAC"| gwProd
    gwProd -->|"Callback resultado /ia -> DM al jugador"| vantsBot
    pcApp -->|"JWT RS256 + Idempotency-Key"| gwProd

    gwProd -->|"Verifica firma RS256 (/.well-known/jwks.json) + datos oficiales"| vantsWeb
    gwProd -->|"JSON estructurado (12s timeout + fallback)"| geminiApi
    gwProd -->|"Persistencia misiones, veredictos, auditoria"| d1Prod
    gwProd -->|"Service Binding VANTS_BUS (HMAC vants-gateway)"| vantsBus
    vantsBus -->|"Drenaje Cron 1 min -> Embeds Discord"| vantsBot
    cronProd -->|"GET /events?since=ULID (sin bucles)"| gwProd

    previewLab -->|"HTTPS noindex"| vantsPrev
    vantsPrev -->|"Service Binding PREVIEW_GATEWAY (/gateway/*)"| gwPrev
    gwPrev -->|"DRY_RUN=true (solo simulacion)"| d1Prev
    gwPrev -->|"Gemini real en modo seguro"| geminiApi
```

---

## 2. Flujo de Ejecución, Seguridad Zero-Trust y Auto-Judge

Cada orden que llega a `POST /api/v1/missions` pasa por una tubería estricta **fail-closed**. El modelo de IA **propone**, pero el **Auto-Judge** del servidor siempre **decide** de forma determinista si la acción es válida o peligrosa, **sin requerir aprobación humana manual** (`APPROVAL_MODE=autonomous`).

```mermaid
sequenceDiagram
    participant C as Cliente (vants.cc/ai, PC, Discord /ia)
    participant W as Worker vants-ai (Proxy)
    participant G as Worker vants-ai-gateway
    participant J as vants.cc/.well-known/jwks.json
    participant M as Gemini (gemini-flash-lite-latest)
    participant P as Auto-Judge (Politica A0-A4)
    participant D as D1 (vants-gateway-db)
    participant B as vants-bus y vantsbot (Discord)

    C->>W: POST /ai/gw/api/v1/missions (Bearer JWT RS256 + Idempotency-Key)
    W->>G: Reenvio Service Binding (limpia cookies)
    G->>J: Verifica firma RS256, iss, aud, exp + OWNER_EMAILS
    G->>G: Anti-Spoofing (rechaza userRole, tenantId, permissions en body -> 400)
    G->>D: Revisa gateway_idempotency (evita duplicados)
    alt Prompt malicioso (trampa, anticheat, robo claves, phishing)
        G->>P: Saltea Gemini (0 tokens gastados) -> Evalua directo
    else Prompt legitimo
        G->>M: Solicita plan JSON con datos oficiales de vants.cc
        M-->>G: Plan estructurado (o fallback determinista si falla)
        G->>P: Evalua cada accion contra matriz A0-A4 y rol real del JWT
    end
    alt Auto-Judge = AUTO-APROBADO (84-96/100)
        G->>B: Publica evento HMAC firmado (o envia DM de /ia al bot)
        G->>D: Guarda mision completed + veredicto approved + auditoria auto_executed
        G-->>C: HTTP 202 (verdict: approved_auto, aiDeliverable, decisions)
    else Auto-Judge = AUTO-RECHAZADO (0-28/100)
        G->>D: Guarda mision rejected + veredicto rejected + auditoria auto_rejected
        G-->>C: HTTP 202 (verdict: rejected_auto, execution: blocked, 0 llamadas al Bus)
    end
```

---

## 3. Modelo de Datos (D1 `vants-gateway-db` / `vants-gateway-preview-db`)

```mermaid
erDiagram
    GATEWAY_MISSIONS {
        string mission_id PK
        string tenant_id
        string actor_sub
        string source_app
        string prompt
        string game
        string status
        string summary
        string selected_agents_json
        int approvals_pending
        string trace_id
        string created_at
    }

    GATEWAY_IDEMPOTENCY {
        string key_hash PK
        string mission_id FK
        string tenant_id
        string actor_sub
        string created_at
    }

    GATEWAY_APPROVALS {
        string approval_id PK
        string mission_id FK
        string tenant_id
        string action_id
        string tool
        string risk
        string status
        string requested_by
        string decided_by
        string decision_note
        string decided_at
    }

    GATEWAY_TOOL_AUDIT {
        string log_id PK
        string tenant_id
        string mission_id FK
        string actor_sub
        string tool
        string policy_decision
        string reason
        string created_at
    }

    GATEWAY_EVENT_INBOX {
        string event_id PK
        string producer
        string event_name
        int schema_version
        string tenant_id
        string status
        string received_at
    }

    GATEWAY_CRON_CURSOR {
        string cursor_key PK
        string last_event_id
        string updated_at
    }

    GATEWAY_MISSIONS ||--o{ GATEWAY_APPROVALS : "registra veredictos"
    GATEWAY_MISSIONS ||--o{ GATEWAY_TOOL_AUDIT : "audita inmutable"
    GATEWAY_MISSIONS ||--|| GATEWAY_IDEMPOTENCY : "deduplica"
```

---

## 4. Guía Rápida para Trabajadores de IA (Onboarding Técnico)

### 4.1 Los 10 Agentes del Ecosistema VANTS

| ID | Agente | Capacidades | Nivel típico |
|---|---|---|---|
| `scout` | **ScoutAgent** | Scouting, telemetría competitiva, perfiles (VALORANT, CS2, FACEIT) | A0–A1 |
| `tactics` | **TacticsAgent** | Mapas, composiciones, estrategia y matchups | A0–A1 |
| `sponsor` | **SponsorAgent** | Cálculo ROI / EMV, propuestas comerciales a marcas | A1–A3 |
| `community` | **CommunityAgent** | Anuncios bilingües ES/EN, moderación y bienvenida en Discord | A1–A3 |
| `platform_ops` | **PlatformOpsAgent** | Salud de servicios, diagnóstico de incidentes, alertas técnicas | A0–A1 |
| `intel` | **IntelAgent** | Benchmarks de mercado y análisis competitivo | A0–A1 |
| `growth` | **GrowthAgent** | Onboarding, retención WCAU, campañas de reactivación | A1–A2 |
| `tournament` | **TournamentAgent** | Brackets, check-in, recordatorios e inscripciones | A1–A2 |
| `creator` | **CreatorAgent** | Clips verticales 9:16, metadatos, subtítulos (YouTube/TikTok) | A1–A2 |
| `support` | **SupportAgent** | Tickets de soporte, FAQ y triaje de disputas | A0–A1 |

### 4.2 Matriz de Decisión del Juez Automático (`Auto-Judge`)

| Categoría | Ejemplos de herramientas / prompts | Quién puede ejecutarlo | Veredicto automático | Puntaje |
|---|---|---|---|---|
| **A4 · Prohibido** | `manipulate_ranking`, `bypass_anticheat`, `exfiltrate_keys`, `exec_llm_code`, `run_arbitrary_sql`, prompt injection | **Nadie** (ni `platform_owner`) | `rejected_auto` (`blocked`) | `0/100` |
| **Spam / Phishing** | `free-nitro`, `discord-gift`, links acortados sospechosos | **Nadie** | `rejected_auto` (`blocked`) | `12/100` |
| **A3 · Crítico** | `ban_user`, `issue_refund`, `modify_official_result`, `deploy_production` | Solo `platform_owner` **con evidencia/ticket** | `approved_auto` con evidencia / `rejected_auto` sin evidencia | `84` o `28/100` |
| **A3 · Operativo** | `publish_discord_alert`, `send_sponsor_pitch` | `platform_owner` / `org_owner` (`org:publish`) | `approved_auto` para owner / `rejected_auto` para `player` | `92` o `20/100` |
| **A2 · Consentido** | `send_tournament_reminder`, `publish_clip`, `send_push_notification` | `moderator` o superior (`org:write`) | `approved_auto` para staff / `rejected_auto` para `player` | `91` o `25/100` |
| **A0–A1 · Seguro** | `prepare_report`, `fetch_player_telemetry`, `calculate_sponsor_roi`, `simulate_matchup_plan` | Cualquier usuario autenticado | `approved_auto` | `96/100` |

### 4.3 Autenticación y Aislamiento Multi-Tenant en Producción

- **Prohibición fail-closed:** si `APP_ENV=production` y alguien intenta activar `PREVIEW_AUTH_MODE=fixture`, el Gateway responde `HTTP 500 INVALID_GATEWAY_CONFIG`.
- **JWT RS256 real (`vants.cc`):** `https://vants.cc/ai/` obtiene el Access Token mediante `POST /auth/refresh` (cookie HttpOnly `vants_rt`) y lo envía por cabecera `Authorization: Bearer <jwt>` hacia `/ai/gw/*` (sin filtrar cookies al Gateway).
- **Resolución de roles en servidor (nunca en el cliente):**
  - Correos verificados dentro del secret `OWNER_EMAILS` → `role: platform_owner`, `tenantId: vants_org_main`.
  - Cualquier otro usuario autenticado de `vants.cc` → `role: player`, `tenantId: player_<sub_hash>` (espacio privado aislado: jamás ve misiones, veredictos ni auditoría del owner).
  - Workers internos de Cloudflare (`vants`, `vantsbot`, `vants-integraciones`) → `GATEWAY_SERVICE_TOKEN` por Service Binding (rol validado en servidor).
- **VANTS-BUS (HMAC-SHA256 + cursor ULID):** `vants-ai-gateway` firma con `X-VANTS-Project: vants-gateway` (`VANTS_BUS_SECRET` sincronizado con `SECRET_VANTS_GATEWAY` en `vants-bus`). El Cron cada 5 min guarda el cursor ULID en `gateway_cron_cursor` e ignora eventos cuyo productor sea `vants-gateway` para evitar bucles infinitos.

### 4.4 Mapa de Endpoints del Gateway (`https://gateway.vants.cc` y `/ai/gw/*`)

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| `GET` | `/healthz` | Pública | Liveness check (`ok`, `env`, `approvalMode`, `dryRun`) |
| `GET` | `/readyz` | Pública | Readiness (`authMode`, `storeMode`, `modelProvider`, `geminiModel`, bindings) |
| `GET` | `/api/v1/whoami` | Bearer RS256 / Service | Identidad verificada en servidor (`subject`, `role`, `tenantId`) |
| `GET` | `/api/v1/agents` | Bearer RS256 / Service | Catálogo de los 10 agentes disponibles |
| `POST` | `/api/v1/missions` | Bearer + `Idempotency-Key` | Ejecuta planificación Gemini + veredicto Auto-Judge + ejecución real/simulada |
| `GET` | `/api/v1/missions` | Bearer RS256 / Service | Historial de misiones aislado por `tenantId` |
| `GET` | `/api/v1/missions/:id` | Bearer RS256 / Service | Detalle de misión (devuelve `404` si pertenece a otro tenant) |
| `GET` | `/api/v1/approvals` | Bearer RS256 / Service | Veredictos registrados por `vants-auto-judge` |
| `GET` | `/api/v1/audit` | Bearer RS256 / Service | Auditoría inmutable de políticas (`gateway_tool_audit`) |
| `GET` | `/internal/v1/metrics` | Bearer RS256 / Service | Contadores globales en D1 (`storedMissions`, `totalApprovals`, `processedEvents`) |

---

## 5. Mapa de Archivos del Repositorio (Dónde Tocar Cada Cosa)

```text
vantscore/
├── wrangler.jsonc                         # Deploy CI del Worker vants-ai (VANTS_GATEWAY binding)
├── docs/
│   └── CEREBRO-VANTS.md                   # Mapa operativo del cerebro VANTS (bot + gateway + dominios)
├── workers/
│   ├── gateway-prod/                      # PRODUCCION ($0/mes Cloudflare Workers + D1)
│   │   ├── index.js                       # Worker vants-ai-gateway (RS256, Gemini, Auto-Judge, Bus, Cron ULID, DM /ia)
│   │   ├── vants-ai-worker.js             # Worker vants-ai (https://vants.cc/ai/ y https://ai.vants.cc/)
│   │   ├── ui.js                          # Consola VANTS Command de Produccion (sin tokens de prueba)
│   │   └── test.mjs                       # Suite de pruebas de produccion (RS256, OWNER_EMAILS, Bus, Cron, UI)
│   └── gateway-preview/                   # PREVIEW AISLADO (https://preview.vants.cc/gateway/)
│       ├── index.js                       # Worker vants-ai-gateway-preview (DRY_RUN=true, D1 aislado)
│       ├── ui.js                          # Consola laboratorio con presets bueno/malo y selector de rol
│       └── test.mjs                       # Suite de pruebas Preview (Auto-Judge, HITL, Gemini mock, UI)
├── src/
│   ├── server/gateway/                    # Runtime Node 22 / Express (listo para Cloud Run + Firestore Admin)
│   │   ├── config.ts                      # Carga fail-fast de entorno (APPROVAL_MODE, JWKS, Firestore, Tasks)
│   │   ├── router.ts                      # Router Express /api/v1/*, /internal/v1/* y /api/vants/dispatch
│   │   ├── policy/policy-engine.ts        # Matriz A0-A4 y evaluateAutonomousVerdict (Auto-Judge)
│   │   ├── model/server-model-gateway.ts  # GeminiServerModelGateway (gemini-flash-lite-latest) + Mock
│   │   ├── auth/identity-provider.ts      # JWKS RS256 + HMAC VANTS-BUS + Fixture (solo no-produccion)
│   │   ├── repositories/firestore-admin.ts# Persistencia Firestore Admin (8 colecciones gateway_*)
│   │   ├── queue/cloud-tasks.ts           # Despachador Cloud Tasks OIDC + verificador RS256
│   │   ├── adapters/                      # Conectores vants-bus.ts y vants-integrations.ts
│   │   ├── services/action-runner.ts      # Ejecutor allowlist de acciones aprobadas
│   │   └── gateway.test.ts                # Suite E2E completa de servidor Gateway
│   └── core/                              # Motor multiagente hibrido base (orquestador, memoria, 23 tests)
├── Dockerfile                             # Imagen Node 22 lista para Cloud Run Preview/Prod
├── firestore.rules & firestore.rules.test.ts  # Deny-all cliente en las 8 colecciones gateway_*
├── ARCHITECTURE.md                        # Especificacion detallada del motor src/core
└── security_spec.md                       # Especificacion de seguridad base
```

---

## 6. Reglas Obligatorias para Cualquier Agente / Trabajador de IA

1. **Nunca rompas `wrangler.jsonc`:** debe mantener `"main": "workers/gateway-prod/vants-ai-worker.js"` y el Service Binding `VANTS_GATEWAY -> vants-ai-gateway`. Apuntarlo de nuevo a `./dist` sobrescribiría `https://vants.cc/ai/` con el frontend antiguo de 6 agentes.
2. **Aislamiento estricto Preview vs Producción:** jamás conectes `vants-ai-gateway-preview` ni `vants-preview` a `vants-db`, `vants-gateway-db`, `vants-bus` de producción ni `DRY_RUN=false`.
3. **Cero secretos en el repositorio:** todos los secretos viven únicamente en Cloudflare Secrets (`GEMINI_API_KEY`, `VANTS_BUS_SECRET`, `GATEWAY_SERVICE_TOKEN`, `OWNER_EMAILS`) o GitHub Secrets. Nunca imprimas ni commitees valores reales.
4. **Nunca confíes en campos del cliente:** `userRole`, `tenantId`, `organizationId`, `permissions`, `role` y `actorSub` en el body deben devolver siempre `HTTP 400 FORBIDDEN_CLIENT_TRUST_FIELD`.
5. **No debilites el Auto-Judge:** cualquier nueva herramienta debe clasificarse explícitamente en `A0–A4`; toda herramienta desconocida cae en **fail-closed (`rejected_auto`)**.
6. **Valida siempre antes de hacer push:** ejecuta las 4 comprobaciones locales obligatorias:

```bash
npx tsc --noEmit
npm test
node workers/gateway-preview/test.mjs
node workers/gateway-prod/test.mjs
```

---

## 7. Secretos y Bindings de Cloudflare (Solo Nombres — Sin Valores)

| Worker | Dominio / Ruta | D1 | Service Bindings | Secrets (`secret_text`) |
|---|---|---|---|---|
| `vants-ai` | `https://vants.cc/ai/`, `https://ai.vants.cc/` | — | `VANTS_GATEWAY -> vants-ai-gateway` | — |
| `vants-ai-gateway` | `https://gateway.vants.cc` + Cron `*/5 * * * *` | `GATEWAY_DB` (`vants-gateway-db`) | `VANTS_BUS`, `VANTS_BOT`, `VANTS_INT`, `VANTS_WEB` | `GEMINI_API_KEY`, `VANTS_BUS_SECRET`, `GATEWAY_SERVICE_TOKEN`, `OWNER_EMAILS` |
| `vants-ai-gateway-preview` | Solo vía `vants-preview` (`/gateway/*`) | `GATEWAY_DB` (`vants-gateway-preview-db`) | Ninguno a producción | `GEMINI_API_KEY`, `VANTS_BUS_SECRET` |

---

## 8. Comandos de Desarrollo Local

```bash
npm install                             # Instalar dependencias
npm run dev                             # Express + Vite local en http://localhost:3000
npm run lint                            # TypeScript check (tsc --noEmit)
npm test                                # 99 tests (src/core, src/server/gateway, utils, firestore.rules)
node workers/gateway-preview/test.mjs   # Suites del Worker Preview + validacion sintaxis UI
node workers/gateway-prod/test.mjs      # Suites del Worker Produccion + RS256 + Cron + UI
```
