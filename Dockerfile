# VANTS AI Gateway — Cloud Run Preview / Staging Container (PR-2)
# Multi-stage Node 22 slim build · non-root runtime · zero baked secrets

FROM node:22-slim AS builder
WORKDIR /app

COPY package.json ./
RUN npm install --no-audit --no-fund --legacy-peer-deps

COPY tsconfig.json vite.config.ts index.html server.ts ./
COPY src ./src
COPY public ./public

RUN npm run lint && npm run build

FROM node:22-slim AS runner
WORKDIR /app

ENV NODE_ENV=production \
    PORT=8080 \
    APP_ENV=preview \
    DRY_RUN=true \
    EXTERNAL_ACTIONS_ENABLED=false \
    MODEL_PROVIDER=mock \
    VANTS_CORE_GATEWAY_ENABLED=true

COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund --legacy-peer-deps \
    && npm install --no-save tsx --no-audit --no-fund --legacy-peer-deps \
    && chown -R node:node /app

COPY --from=builder --chown=node:node /app/dist ./dist
COPY --from=builder --chown=node:node /app/server.ts ./server.ts
COPY --from=builder --chown=node:node /app/src ./src

USER node
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8080) + '/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["npx", "tsx", "server.ts"]
