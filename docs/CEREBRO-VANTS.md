# Cerebro VANTS: gateway + vantsbot

> Mapa del ecosistema VANTS en Cloudflare (cuenta `8f2424e9…`, zona `vants.cc`).
> Datos leídos de la API de Cloudflare el **9 dic 2026**. Si cambias un Worker, dominio o binding, actualiza este archivo.

El **cerebro** de VANTS son dos Workers:

| Pieza | Worker | Dominio | Papel |
|---|---|---|---|
| 🧠 **Razonamiento** | `vants-ai-gateway` (repo: `feispla/vantscore` → `workers/gateway-prod`) | `gateway.vants.cc` | Decide. Planifica con Gemini, juzga con el Auto-Judge (A0–A4), ejecuta acciones y guarda todo en `vants-gateway-db`. Cron cada 5 min que escucha el bus. |
| 🗣️ **Voz y manos** | `vantsbot` (repo: `VANTSGAMES/VANTSbot-cf`) | `bot.vants.cc` | Habla con la comunidad en Discord. Recibe órdenes (`/ia`, `/scout`, `/soporte`), las envía al gateway y publica lo que el bus le pide. Cron cada minuto. |

Los dos controlan el resto a través del **bus** (`vants-bus`, eventos firmados con HMAC) y de los **service bindings**, que son llamadas internas Worker→Worker sin salir a Internet.

---

## 1. Mapa general: cerebro → Workers → dominios

```mermaid
flowchart TB
  subgraph CEREBRO["🧠 CEREBRO VANTS"]
    GW["vants-ai-gateway<br/>gateway.vants.cc<br/>Gemini + Auto-Judge<br/>cron */5"]
    BOT["vantsbot<br/>bot.vants.cc<br/>Discord · cron * * * * *"]
  end

  BUS(["vants-bus<br/>sistema nervioso · eventos HMAC<br/>cron 0 4 * * *"])
  INT["vants-integraciones<br/>int.vants.cc/*<br/>OAuth, IGDB, Riot, Epic · cron */2"]
  WEB["vants<br/>vants.cc · www · app<br/>web principal · cron * * * * *"]
  AI["vants-ai<br/>ai.vants.cc<br/>consola VANTS Command"]
  FN["vants-functions<br/>fn.vants.cc/*"]
  FACEIT["vants-faceit-webhook<br/>vants.cc/api/webhooks/faceit*"]
  REC["vants-recursos<br/>colas + Durable Objects<br/>SALA_TORNEO · TORNEO_WORKFLOW"]
  CLIPS["vants-clipper-cloud<br/>clips.vants.cc"]
  TRACK["vants-track<br/>track.vants.cc"]

  GW -- VANTS_BUS --> BUS
  GW -- VANTS_BOT --> BOT
  GW -- VANTS_INT --> INT
  GW -- "VANTS_WEB (JWKS)" --> WEB
  BOT -- VANTS_BUS_SERVICE --> BUS
  BOT -- VANTS_INT_SERVICE --> INT
  BOT -. "VANTS_GATEWAY (binding)<br/>se activa con el token" .-> GW

  AI -- VANTS_GATEWAY --> GW
  WEB -- VANTS_AI --> AI
  WEB -- VANTS_BOT --> BOT
  WEB -- VANTS_BUS --> BUS
  WEB -- VANTS_INT --> INT
  WEB -- VANTS_FN --> FN
  WEB -- VANTS_CLIPS --> CLIPS
  WEB -- TORNEOS_REALTIME --> REC
  INT -- VANTS --> WEB
  FACEIT --> BUS
  FACEIT --> INT
  REC --> BUS
  REC --> INT
  FN --> INT
  CLIPS --> INT
  TRACK --> INT

  classDef brain fill:#1a0b2e,stroke:#e11d48,stroke-width:3px,color:#fff;
  classDef bus fill:#0b1f2e,stroke:#38bdf8,stroke-width:2px,color:#fff;
  class GW,BOT brain;
  class BUS bus;
```

## 2. Cómo piensa el cerebro: flujo de una misión

```mermaid
sequenceDiagram
  autonumber
  participant U as Usuario (Discord / web / desktop)
  participant BOT as vantsbot
  participant AI as vants-ai (consola)
  participant GW as vants-ai-gateway
  participant G as Gemini
  participant J as Auto-Judge A0–A4
  participant DB as D1 vants-gateway-db
  participant BUS as vants-bus

  U->>BOT: /ia orden
  BOT->>GW: POST /api/v1/missions<br/>token de servicio + Prefer: respond-async
  GW->>DB: misión "queued"
  GW-->>BOT: 202 queued (< 1 s)
  U->>AI: orden desde ai.vants.cc
  AI->>GW: POST /api/v1/missions (JWT RS256)
  Note over GW: en segundo plano (waitUntil)
  GW->>G: planificar (JSON estricto)
  G-->>GW: agentes + acciones propuestas
  loop cada acción
    GW->>J: ¿permitida para este rol?
    J-->>GW: aprobada / rechazada + puntuación
    GW->>BUS: evento firmado (post.generated, ai.report_ready…)
    GW->>DB: aprobación + auditoría
  end
  GW->>DB: misión "completed" / "rejected"
  BUS-->>BOT: el bot publica en Discord lo que corresponda
  loop cada 5 min (cron)
    GW->>BUS: GET /events?since=cursor (ULID)
    BUS-->>GW: eventos nuevos del ecosistema
  end
```

## 3. Reglas de seguridad del cerebro

| Quién llama | Cómo se autentica | Rol máximo |
|---|---|---|
| Usuario en `ai.vants.cc` / web / desktop | JWT RS256 firmado por `vants.cc` (JWKS) | Según el token; `OWNER_EMAILS` → `platform_owner` |
| `vantsbot` (y otros Workers internos) | `GATEWAY_SERVICE_TOKEN` | `player` por defecto; `org_owner` solo si el bot verificó staff. **Nunca `platform_owner`** |
| Cron interno del gateway | — | `platform_owner`, solo para eventos de la lista permitida del bus |

- El **Auto-Judge** bloquea siempre (A4) manipular rankings, saltarse el anticheat, filtrar claves, ejecutar SQL arbitrario, etc.
- Las acciones críticas (ban, cambiar resultados, reembolsos, deploy) exigen `platform_owner` **y** evidencia (ticket, match id…).
- Cada orden lleva `Idempotency-Key`: un reintento nunca ejecuta dos veces.

## 4. Inventario completo (Cloudflare)

### Dominios

| Dominio / ruta | Worker | Tipo |
|---|---|---|
| `gateway.vants.cc` | `vants-ai-gateway` 🧠 | Custom domain |
| `bot.vants.cc/*` | `vantsbot` 🧠 | Ruta |
| `ai.vants.cc` | `vants-ai` | Custom domain |
| `vants.cc`, `www.vants.cc`, `app.vants.cc` | `vants` | Custom domain |
| `int.vants.cc/*` | `vants-integraciones` | Ruta |
| `fn.vants.cc/*` | `vants-functions` | Ruta |
| `vants.cc/api/webhooks/faceit*` | `vants-faceit-webhook` | Ruta |
| `clips.vants.cc` | `vants-clipper-cloud` | Custom domain |
| `track.vants.cc` | `vants-track` | Custom domain |
| `preview.vants.cc` | `vants-preview` (→ `vants-ai-gateway-preview`) | Custom domain |

### Bases de datos y almacenamiento

| Recurso | Usado por |
|---|---|
| D1 `vants-gateway-db` | `vants-ai-gateway` |
| D1 `vants-db` (principal) | `vants`, `vantsbot`, `vants-ai-gateway` (solo lectura, binding `VANTS_DB`: datos oficiales para la IA), `vants-integraciones`, `vants-functions`, `vants-faceit-webhook`, `vants-recursos`, `vants-clipper-cloud`, `vants-track` |
| D1 `vants-logros-db` | `vants`, `vants-integraciones` |
| D1 `vants-bus-db` | `vants-bus` |
| D1 `vants-gateway-preview-db` | `vants-ai-gateway-preview` |
| KV `CLIPS_KV` | `vants-integraciones`, `vants-clipper-cloud` |
| Cola `webhooks-faceit`, DO `SALA_TORNEO`, Workflow `TORNEO_WORKFLOW` | `vants-recursos` |

### Proyectos registrados en el bus

`faceit-webhook`, `flask-agents`, `playvants-web`, `vants-ai`, `vantsbot`, `vants-gateway`, `vants-launcher` (un secreto HMAC `SECRET_*` por proyecto en `vants-bus`).

## 5. Despliegue

| Worker | Cómo se despliega |
|---|---|
| `vants-ai-gateway` | GitHub Actions `deploy-vants-ai-gateway.yml` (vantscore, al cambiar `workers/gateway-prod/**` en `main`). Tests antes de desplegar. |
| `vants-ai` | GitHub Actions `deploy-vants-ai.yml` (vantscore, cada push a `main`). |
| `vantsbot` | **Cloudflare Workers Builds** (conectado a `VANTSGAMES/vantsbot-cf`, rama `main`, `npx wrangler deploy`). GitHub Actions solo ejecuta los tests. |

## 6. Pendientes detectados al hacer este mapa

- [x] **Fase 4 (código):** el bot ya envía `Prefer: respond-async`, `X-VANTS-Service-Role` (`staff` solo con MANAGE_GUILD) y usa el Service Binding `VANTS_GATEWAY` (rama `claude/great-edison-aypx93` de VANTSbot-cf).
- [x] **Fase 4 (activación):** token compartido puesto el 9 dic 2026 en `VANTS_GATEWAY_TOKEN` (vantsbot) y `GATEWAY_SERVICE_TOKEN` (vants-ai-gateway).
- [ ] **Fase 5:** decidir qué eventos del bus atiende el cron del gateway. Hoy el bus emite `ai.report_ready` y `tournament.dispute`, que no están en su lista permitida.
- [ ] `bus.vants.cc` aparece en `VANTS_BUS_URL` (vantsbot, vants) pero **no está enrutado a ningún Worker**. Los service bindings funcionan; las llamadas por URL no.
- [ ] `AGENTE_URL=https://vants-agent.vants.workers.dev` (vantsbot) apunta a un Worker que **no existe** en la cuenta.
- [x] La plantilla `wrangler.preview.toml.example` del bot ya apunta a la preview en Workers.
- [x] **Conocimiento de la web:** antes de responder, el gateway lee de `vants-db` los torneos, juegos, eventos, la temporada y las noticias, más una ficha oficial (membresías, precios, reglas y secciones de vants.cc). Cache de 5 min. Lo usan la web (ai.vants.cc) y `/ia` en Discord.
- [x] **Respuesta de `/ia` garantizada:** el bot reemplaza el aviso "trabajando" por la respuesta completa en el mismo canal (solo la ve el jugador, con el token de la interacción) y manda una copia por privado.
- [ ] **URGENTE: `DISCORD_BOT_TOKEN` de `vantsbot` es inválido (Discord responde 401 desde el 9 dic 2026).** El 8 dic se actualizó en `vants-integraciones` y `vants-track`, pero no en `vantsbot`. Sin él no salen los DM ni los avisos del bus a los canales (`logs`, `staff`…). Hay que pegar el token vigente en Cloudflare → Workers → vantsbot → Settings → Variables and Secrets.
