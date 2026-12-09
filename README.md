# VANTS Core — Esports AI Orchestrator

> **Repositorio oficial del núcleo de IA de VANTS GAMES.** Sustituye a `VANTSGAMES/VANTS-nucleoAI` (archivado / solo lectura). Se publica en **https://ai.vants.cc** (Worker `vants-ai`) con cada push a `main` mediante [`.github/workflows/deploy-vants-ai.yml`](./.github/workflows/deploy-vants-ai.yml).

Plataforma multi-agente de 4 capas para operaciones competitivas de esports construida con **React + TypeScript + Vite**, backend **Express (`Gateway Seguro`)** y servicios nativos de **Firebase** (Authentication, Cloud Firestore, App Check con reCAPTCHA Enterprise y Firebase AI Logic).

## Arquitectura del Proyecto

> 🧠 **Mapa del cerebro VANTS** (gateway + vantsbot y todos los Workers y dominios de Cloudflare): [docs/CEREBRO-VANTS.md](./docs/CEREBRO-VANTS.md)

- **Capa 1 — Seguridad y Acceso (`src/firebase.ts`, `firestore.rules`)**: Inicio de sesión con Google (Firebase Auth), protección con Firebase App Check (`ReCaptchaEnterpriseProvider`) y reglas de seguridad de Firestore con control de acceso por rol y organización.
- **Capa 2 — Router Orquestador (`src/services/vantsFirebaseAi.ts`, `server.ts`)**: Clasificación JSON estricta de órdenes operativas y enrutamiento automático al agente especializado con respaldo multi-modelo.
- **Capa 3 — Agentes y Herramientas (`ScoutAgent`, `SponsorAgent`, `CommunityAgent`)**: Consulta de telemetría competitiva, cálculo de ROI/EMV para patrocinadores y redacción bilingüe (ES/EN) con webhook opcional a Discord.
- **Capa 4 — Revisión Humana HITL (`src/App.tsx`, `src/components/vants/`)**: Toda salida generada por IA entra en estado `pending_approval` en Firestore (`ai_tasks`) hasta recibir aprobación o rechazo explícito.

## Estructura Principal

```text
├── src/
│   ├── App.tsx                       # Centro de mando, cola HITL y gestión de vistas
│   ├── firebase.ts                   # Inicialización de Auth, Firestore y App Check
│   ├── services/vantsFirebaseAi.ts   # Orquestador cliente con Firebase AI Logic + fallback
│   ├── components/vants/             # Vistas de arquitectura, aprobaciones, scouting y webhooks
│   └── utils/                        # Lógica pura y pruebas unitarias (*.test.ts)
├── server.ts                         # Backend Express (Gateway Seguro + reCAPTCHA Enterprise)
├── firestore.rules                   # Reglas de seguridad de Cloud Firestore
├── firebase-blueprint.json           # Esquema de colecciones y entidades
├── .env.example                      # Plantilla de variables de entorno (sin secretos)
└── security_spec.md                  # Especificación de seguridad del proyecto
```

## Cómo trabajar este repositorio en Antigravity

1. **Clona el repositorio** en tu entorno local o ábrelo directamente en **Antigravity**.
2. **Instala dependencias**:
   ```bash
   npm install
   ```
3. **Configura variables de entorno**:
   Copia `.env.example` a `.env` y completa tus claves privadas (nunca subas `.env` a GitHub):
   - `GEMINI_API_KEY`: clave de API para el `Gateway Seguro` en `server.ts`.
   - `RECAPTCHA_ENTERPRISE_API_KEY`: clave de servidor de Google Cloud con *reCAPTCHA Enterprise API* habilitada.
   - `RECAPTCHA_SECRET_KEY`: clave secreta opcional para respaldo `siteverify`.
   - `RECAPTCHA_MIN_SCORE`: umbral mínimo de confianza (por defecto `0.5`).
   - `VITE_RECAPTCHA_SITE_KEY`: clave pública de sitio reCAPTCHA Enterprise (opcional si ya se usa la configurada).
   - `DISCORD_WEBHOOK_URL`: opcional para enviar alertas reales desde `CommunityAgent`.
4. **Inicia el entorno de desarrollo** (frontend Vite + backend Express en el puerto `3000`):
   ```bash
   npm run dev
   ```

## Comandos Disponibles

```bash
npm run dev     # Inicia servidor Express + Vite en http://localhost:3000
npm run build   # Compila el frontend de producción en /dist
npm run start   # Ejecuta el servidor en modo producción
npm run lint    # Verifica tipos con TypeScript (tsc --noEmit)
npm test        # Ejecuta la suite de pruebas unitarias y reglas de Firestore
```

## Notas para Despliegue y Dominios Nuevos

- Si despliegas **VANTS Core** en un dominio propio (Cloud Run, Firebase Hosting, Vercel, etc.), agrega ese dominio `https://` en **Firebase Console → Authentication → Settings → Authorized domains** y en los orígenes autorizados de tu cliente OAuth en Google Cloud Console.
- Guarda siempre las claves privadas en el gestor de secretos de tu proveedor (GitHub Secrets / Cloud Run / Cloudflare Secrets) y jamás en el código fuente.


## Motor multiagente real (src/core)

La implementacion de la arquitectura hibrida de 6 agentes — contratos comunes, VantsModelGateway, AgentRegistry, orquestador hibrido, HITL por accion con transaccion, auditoria y consumo de tokens — esta documentada en [ARCHITECTURE.md](ARCHITECTURE.md). El motor vive en `src/core/`, se integra con el Centro de mando, el chat VANTS AI y la Cola de aprobaciones, y tiene su propia suite de pruebas de aceptacion (23 casos) incluida en `npm test`.
