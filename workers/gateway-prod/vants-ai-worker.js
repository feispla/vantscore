/**
 * Worker frontend `vants-ai` para https://vants.cc/ai/ y https://ai.vants.cc/
 * - Sirve la consola oficial VANTS Command (10 agentes + Gemini real + Auto-Judge).
 * - Proxea /ai/gw/* y /gw/* por Service Binding (VANTS_GATEWAY) hacia `vants-ai-gateway`
 *   preservando únicamente la cabecera Authorization (sin filtrar cookies al Gateway).
 */
import { renderProductionConsoleHtml } from './ui.js';

const GATEWAY_ORIGIN = 'https://gateway.internal';

async function proxyGateway(req, targetPath, search, binding) {
  if (!binding || typeof binding.fetch !== 'function') {
    return new Response(JSON.stringify({ ok: false, error: 'GATEWAY_BINDING_MISSING' }), {
      status: 503,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    });
  }
  const h = new Headers();
  for (const name of ['authorization', 'content-type', 'accept', 'idempotency-key', 'x-trace-id']) {
    const val = req.headers.get(name);
    if (val) h.set(name, val);
  }
  const isWrite = !['GET', 'HEAD'].includes(req.method.toUpperCase());
  const upstream = await binding.fetch(
    new Request(GATEWAY_ORIGIN + targetPath + search, {
      method: req.method,
      headers: h,
      body: isWrite ? await req.arrayBuffer() : undefined,
      redirect: 'manual',
    }),
  );
  const out = new Headers(upstream.headers);
  out.delete('set-cookie');
  out.set('cache-control', 'no-store');
  return new Response(upstream.body, { status: upstream.status, headers: out });
}

export function createVantsAiWorker() {
  return {
    async fetch(req, env = {}) {
      const url = new URL(req.url);
      const p = url.pathname;

      if (p.startsWith('/ai/gw/')) {
        return proxyGateway(req, p.slice(6), url.search, env.VANTS_GATEWAY);
      }
      if (p.startsWith('/gw/')) {
        return proxyGateway(req, p.slice(3), url.search, env.VANTS_GATEWAY);
      }

      if (p === '/ai/healthz' || p === '/healthz') {
        return new Response(JSON.stringify({ ok: true, service: 'vants-ai', gatewayBound: Boolean(env.VANTS_GATEWAY) }), {
          status: 200,
          headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
        });
      }

      if (p === '/' || p === '/ai' || p === '/ai/' || p.startsWith('/ai/')) {
        return new Response(renderProductionConsoleHtml(), {
          status: 200,
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-store',
          },
        });
      }

      return Response.redirect('https://vants.cc/ai/', 302);
    },
  };
}

export default createVantsAiWorker();
