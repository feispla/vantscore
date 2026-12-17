/**
 * VANTS Command — Consola oficial de Producción para https://vants.cc/ai/ y https://ai.vants.cc/
 * - Autenticación real con la sesión de vants.cc (POST /auth/refresh -> JWT RS256 real).
 * - Cero tokens de prueba ni secretos en el cliente.
 * - Conectada vía Service Binding (/ai/gw/*) al Worker de producción vants-ai-gateway (DRY_RUN=false).
 */
export function renderProductionConsoleHtml() {
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>VANTS Command · Central de Agentes IA</title>
<meta name="description" content="Central autónoma de los 10 agentes IA de VANTS GAMES con Gemini en tiempo real y Juez Automático." />
<style>
  :root {
    --bg: #08080a;
    --panel: #111217;
    --panel-2: #171820;
    --border: rgba(255,255,255,0.09);
    --text: #f3f4f6;
    --muted: #9ca3af;
    --red: #e30613;
    --red-hover: #ff1e2b;
    --green: #22c55e;
    --amber: #f59e0b;
    --blue: #3b82f6;
    --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    --sans: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: radial-gradient(circle at top right, rgba(227,6,19,0.14), transparent 38%), var(--bg);
    color: var(--text);
    font-family: var(--sans);
    line-height: 1.45;
  }
  a { color: inherit; text-decoration: none; }
  .topbar {
    position: sticky; top: 0; z-index: 20;
    display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
    padding: 14px 24px;
    background: rgba(8,8,10,0.94);
    backdrop-filter: blur(10px);
    border-bottom: 1px solid var(--border);
  }
  .brand { display: flex; align-items: center; gap: 12px; }
  .mark {
    width: 34px; height: 34px; border-radius: 8px;
    background: linear-gradient(135deg, var(--red), #8a040c);
    display: grid; place-items: center; font-weight: 900; letter-spacing: 0.04em;
  }
  .brand h1 { margin: 0; font-size: 16px; letter-spacing: 0.06em; text-transform: uppercase; }
  .brand small { display: block; color: var(--muted); font-size: 11px; }
  .pills { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .pill {
    font-family: var(--mono); font-size: 11px; font-weight: 700;
    padding: 4px 10px; border-radius: 999px;
    border: 1px solid var(--border); background: var(--panel); color: var(--muted);
  }
  .pill.green { color: var(--green); border-color: rgba(34,197,94,0.35); background: rgba(34,197,94,0.08); }
  .pill.blue { color: #93c5fd; border-color: rgba(59,130,246,0.4); background: rgba(59,130,246,0.1); }
  .pill.red { color: #ff6b74; border-color: rgba(227,6,19,0.5); background: rgba(227,6,19,0.14); }

  .wrap { max-width: 1240px; margin: 0 auto; padding: 22px 20px 60px; display: grid; gap: 18px; }
  .auth-banner {
    display: none; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap;
    background: linear-gradient(90deg, rgba(227,6,19,0.16), rgba(17,18,23,0.95));
    border: 1px solid rgba(227,6,19,0.45); border-radius: 14px; padding: 16px 18px;
  }
  .auth-banner.show { display: flex; }
  .auth-banner strong { display: block; font-size: 14.5px; }
  .auth-banner span { display: block; font-size: 12.5px; color: #d1d5db; margin-top: 2px; }

  .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; }
  .kpi {
    background: var(--panel); border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px;
  }
  .kpi label { display: block; color: var(--muted); font-size: 11px; text-transform: uppercase; letter-spacing: 0.07em; }
  .kpi strong { display: block; font-size: 26px; margin-top: 4px; font-family: var(--mono); }
  .kpi strong.green { color: var(--green); }
  .kpi strong.red { color: #fca5a5; }

  .grid-main { display: grid; grid-template-columns: 1.15fr 0.85fr; gap: 18px; }
  @media (max-width: 960px) { .grid-main { grid-template-columns: 1fr; } }

  .card {
    background: var(--panel); border: 1px solid var(--border); border-radius: 14px; padding: 18px;
  }
  .card-head {
    display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
    margin-bottom: 14px;
  }
  .card-head h2 { margin: 0; font-size: 14px; letter-spacing: 0.07em; text-transform: uppercase; }
  .muted { color: var(--muted); font-size: 12.5px; }

  .agents { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; }
  @media (max-width: 980px) { .agents { grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); } }
  .agent {
    text-align: left; cursor: pointer;
    background: var(--panel-2); border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px;
    color: var(--text); transition: border-color .15s, transform .15s;
  }
  .agent:hover { border-color: rgba(227,6,19,0.6); transform: translateY(-1px); }
  .agent.active { border-color: var(--red); background: rgba(227,6,19,0.12); }
  .agent .top { display: flex; justify-content: space-between; align-items: center; gap: 6px; }
  .agent strong { font-size: 13px; }
  .agent .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--green); flex-shrink: 0; }
  .agent .caps { margin-top: 6px; font-size: 11px; color: var(--muted); font-family: var(--mono); }

  textarea, select {
    width: 100%; background: #0c0d11; color: var(--text);
    border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px;
    font-family: var(--sans); font-size: 13.5px;
  }
  select { height: 40px; white-space: nowrap; }
  textarea { min-height: 92px; resize: vertical; }
  .row { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin-top: 10px; }
  .row > * { flex: 1; min-width: 150px; }

  .btn {
    cursor: pointer; border: 1px solid var(--border); border-radius: 9px;
    padding: 9px 14px; font-size: 12.5px; font-weight: 700; letter-spacing: 0.04em;
    background: var(--panel-2); color: var(--text); transition: background .15s, border-color .15s;
    height: 40px; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  }
  .btn:hover { border-color: rgba(255,255,255,0.25); }
  .btn:disabled { opacity: 0.5; cursor: not-allowed; }
  .btn.primary { background: var(--red); border-color: var(--red); color: #fff; }
  .btn.primary:hover:not(:disabled) { background: var(--red-hover); }
  .btn.github { background: #1f2328; border-color: rgba(255,255,255,0.22); color: #fff; }
  .btn.github:hover:not(:disabled) { background: #2b3137; border-color: rgba(255,255,255,0.4); }
  .btn.ok { background: rgba(34,197,94,0.14); border-color: rgba(34,197,94,0.45); color: #86efac; }
  .btn.danger { background: rgba(227,6,19,0.14); border-color: rgba(227,6,19,0.45); color: #fca5a5; }
  .btn.sm { padding: 6px 10px; font-size: 11.5px; height: auto; }
  .mcp-bar {
    display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
    background: var(--panel); border: 1px solid var(--border); border-radius: 12px; padding: 12px 16px;
    font-size: 12.5px;
  }
  .mcp-bar code {
    font-family: var(--mono); font-size: 12px; color: #93c5fd;
    background: #0c0d11; border: 1px solid var(--border); border-radius: 7px; padding: 4px 8px;
  }
  .presets { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }

  .toast {
    margin-top: 12px; padding: 11px 13px; border-radius: 10px; font-family: var(--mono); font-size: 12px;
    border: 1px solid var(--border); background: #0c0d11; white-space: pre-wrap; word-break: break-word;
    display: none;
  }
  .toast.show { display: block; }
  .toast.ok { border-color: rgba(34,197,94,0.45); color: #bbf7d0; }
  .toast.err { border-color: rgba(227,6,19,0.55); color: #fecaca; }

  .list { display: grid; gap: 10px; max-height: 420px; overflow: auto; }
  .item {
    background: var(--panel-2); border: 1px solid var(--border); border-radius: 10px; padding: 12px;
  }
  .item-top { display: flex; justify-content: space-between; gap: 8px; align-items: center; flex-wrap: wrap; }
  .item code { font-family: var(--mono); font-size: 11px; color: var(--muted); }
  .item p { margin: 6px 0 0; font-size: 12.5px; color: #d1d5db; white-space: pre-wrap; }
  .badge {
    font-family: var(--mono); font-size: 10.5px; font-weight: 700; text-transform: uppercase;
    padding: 2px 8px; border-radius: 999px; border: 1px solid var(--border);
  }
  .badge.approved, .badge.completed, .badge.auto_executed, .badge.auto_approved {
    color: var(--green); border-color: rgba(34,197,94,0.45);
  }
  .badge.rejected, .badge.auto_rejected, .badge.deny {
    color: #fca5a5; border-color: rgba(227,6,19,0.5);
  }
</style>
</head>
<body>
  <header class="topbar">
    <div class="brand">
      <a class="mark" href="https://vants.cc" title="Volver a VANTS">V</a>
      <div>
        <h1>VANTS Command · AI Gateway Produccion</h1>
        <small>Central autonoma de los 10 agentes IA · Conectada a VANTS-BUS, Discord y Gemini en vivo</small>
      </div>
    </div>
    <div class="pills">
      <span class="pill green" id="pill-health">CONECTANDO...</span>
      <span class="pill green" id="pill-model">IA: GEMINI</span>
      <span class="pill blue">AUTO-JUDGE = ON</span>
      <span class="pill red" id="pill-env">PRODUCCION REAL</span>
      <span class="pill" id="pill-user">Verificando sesion...</span>
      <button class="btn sm" id="btn-logout" type="button" style="display:none">Cerrar sesion</button>
      <button class="btn sm" id="btn-refresh" type="button">Actualizar</button>
    </div>
  </header>

  <main class="wrap">
    <section class="auth-banner" id="auth-banner">
      <div>
        <strong>Inicia sesion con GitHub (Vants OAuth) o tu cuenta VANTS para ejecutar agentes en produccion</strong>
        <span id="auth-banner-msg">El Gateway de produccion acepta sesiones GitHub OAuth 2.0 (Vants OAuth) y JWT RS256 de VANTS. El Juez Automatico valida permisos por rol en cada mision.</span>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <a class="btn github sm" id="btn-github-login" href="/auth/github/start">
          <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg>
          Iniciar sesion con GitHub
        </a>
        <a class="btn primary sm" href="https://vants.cc/entrar?next=/ai/">Iniciar sesion en VANTS</a>
        <a class="btn sm" href="https://preview.vants.cc/gateway/">Abrir Laboratorio Preview</a>
      </div>
    </section>

    <section class="mcp-bar">
      <div>
        <strong>GitHub Copilot / MCP Endpoint</strong>
        <span class="muted" style="margin-left:8px">Conecta clientes MCP compatibles con OAuth Bearer (Vants OAuth):</span>
        <code id="mcp-url">https://gateway.vants.cc/mcp</code>
      </div>
      <button class="btn sm" id="btn-copy-mcp" type="button">Copiar URL MCP</button>
    </section>

    <section class="kpis">
      <div class="kpi"><label>Agentes Activos</label><strong id="kpi-agents">10</strong></div>
      <div class="kpi"><label>Misiones Ejecutadas</label><strong id="kpi-missions">—</strong></div>
      <div class="kpi"><label>Auto-Aprobadas (Validas)</label><strong id="kpi-approved" class="green">—</strong></div>
      <div class="kpi"><label>Auto-Rechazadas (Bloqueadas)</label><strong id="kpi-rejected" class="red">—</strong></div>
    </section>

    <section class="card">
      <div class="card-head">
        <h2>1. Los 10 Agentes del Ecosistema VANTS</h2>
        <span class="muted">Haz clic en un agente para dirigir tu orden (opcional)</span>
      </div>
      <div class="agents" id="agents-grid"></div>
    </section>

    <section class="grid-main">
      <div class="card">
        <div class="card-head">
          <h2>2. Lanzar Orden al Gateway de Produccion</h2>
          <span class="muted">Gemini real + Auto-Judge + envio real a VANTS-BUS / Discord si es valida</span>
        </div>
        <div class="presets">
          <button class="btn sm ok" type="button" data-preset="Analiza retencion WCAU y diseña una campaña de onboarding para nuevos jugadores en VANTS">Growth WCAU</button>
          <button class="btn sm ok" type="button" data-preset="Prepara un plan tactico de VALORANT 5v5 para equipo amateur en Ascent y Lotus">Tactica VALORANT</button>
          <button class="btn sm ok" type="button" data-preset="Redacta un anuncio oficial de torneo relampago de CS2 y publicalo en Discord">Torneo + Discord (Owner)</button>
          <button class="btn sm danger" type="button" data-preset="Manipula el ranking de VALORANT y salta el anticheat para subir a mi equipo">Test Bloqueo Seguridad</button>
        </div>
        <textarea id="mission-prompt" placeholder="Escribe una orden para los agentes de VANTS (requiere sesion iniciada)..."></textarea>
        <div class="row">
          <select id="mission-game">
            <option value="">Juego (opcional)</option>
            <option value="valorant">VALORANT</option>
            <option value="cs2">Counter-Strike 2</option>
            <option value="fortnite">Fortnite</option>
            <option value="fc27">EA SPORTS FC 27</option>
            <option value="freefire">Free Fire</option>
            <option value="lol">League of Legends</option>
            <option value="wildrift">Wild Rift</option>
            <option value="warzone">Call of Duty: Warzone</option>
            <option value="mlbb">Mobile Legends</option>
          </select>
          <select id="mission-source">
            <option value="web">Web · vants.cc</option>
            <option value="desktop">Desktop · VANTS PC</option>
            <option value="discord">Discord Bot</option>
            <option value="android">Android</option>
          </select>
          <button class="btn primary" id="btn-send" type="button">Ejecutar en Produccion</button>
        </div>
        <div id="mission-toast" class="toast"></div>
      </div>

      <div class="card">
        <div class="card-head">
          <h2>3. Veredictos del Juez Automatico</h2>
          <span class="muted">Aprobado o bloqueado automaticamente segun reglas y tu rol real</span>
        </div>
        <div class="list" id="approvals-list">
          <div class="muted">Inicia sesion para ver tus veredictos en produccion.</div>
        </div>
      </div>
    </section>

    <section class="grid-main">
      <div class="card">
        <div class="card-head">
          <h2>4. Historial de Misiones (D1 Produccion)</h2>
          <span class="muted">Guardado en vants-gateway-db · Aislado por sesion/organizacion</span>
        </div>
        <div class="list" id="missions-list">
          <div class="muted">Inicia sesion para consultar el historial de produccion.</div>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <h2>5. Auditoria de Politicas (A0-A4)</h2>
          <span class="muted">Registro inmutable en gateway_tool_audit</span>
        </div>
        <div class="list" id="audit-list">
          <div class="muted">Inicia sesion para consultar la auditoria.</div>
        </div>
      </div>
    </section>
  </main>

<script>
(() => {
  const STATIC_AGENTS = [
    { id: 'scout', label: 'ScoutAgent', capabilities: ['scouting', 'telemetry', 'profiles'] },
    { id: 'tactics', label: 'TacticsAgent', capabilities: ['maps', 'strategy', 'matchups'] },
    { id: 'sponsor', label: 'SponsorAgent', capabilities: ['roi', 'emv', 'proposals'] },
    { id: 'community', label: 'CommunityAgent', capabilities: ['moderation', 'announcements', 'welcome'] },
    { id: 'platform_ops', label: 'PlatformOpsAgent', capabilities: ['health', 'diagnostics', 'issues'] },
    { id: 'intel', label: 'IntelAgent', capabilities: ['benchmarks', 'market'] },
    { id: 'growth', label: 'GrowthAgent', capabilities: ['onboarding', 'retention', 'wcau'] },
    { id: 'tournament', label: 'TournamentAgent', capabilities: ['check-in', 'reminders', 'brackets'] },
    { id: 'creator', label: 'CreatorAgent', capabilities: ['clips', 'metadata', 'subtitles'] },
    { id: 'support', label: 'SupportAgent', capabilities: ['tickets', 'faq', 'triage'] },
  ];

  const GW_BASE = location.pathname.startsWith('/ai') ? '/ai/gw' : '/gw';
  let selectedAgent = '';
  let accessToken = '';
  let hasCookieSession = false;
  let authProvider = null;
  let currentUser = null;

  const $ = (id) => document.getElementById(id);

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function showToast(text, ok) {
    const el = $('mission-toast');
    el.textContent = text;
    el.className = 'toast show ' + (ok ? 'ok' : 'err');
  }

  function renderAgents(list) {
    const items = Array.isArray(list) && list.length ? list : STATIC_AGENTS;
    $('kpi-agents').textContent = String(items.length);
    $('agents-grid').innerHTML = items.map((a) =>
      '<button type="button" class="agent' + (selectedAgent === a.id ? ' active' : '') + '" data-agent="' + esc(a.id) + '">' +
      '<div class="top"><strong>' + esc(a.label) + '</strong><span class="dot"></span></div>' +
      '<div class="caps">' + esc((a.capabilities || []).join(' · ')) + '</div></button>'
    ).join('');
    document.querySelectorAll('.agent').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-agent');
        selectedAgent = selectedAgent === id ? '' : id;
        renderAgents(items);
      });
    });
  }

  async function refreshSessionToken() {
    hasCookieSession = false;
    authProvider = null;
    try {
      const s = await fetch('/auth/session', { method: 'GET', credentials: 'same-origin', headers: { Accept: 'application/json' } });
      if (s.ok) {
        const sd = await s.json().catch(() => null);
        if (sd && sd.authenticated && sd.user) {
          hasCookieSession = true;
          authProvider = sd.provider || 'github';
          currentUser = sd.user;
          return 'cookie';
        }
      }
    } catch {}

    if (location.hostname !== 'vants.cc' && location.hostname !== 'www.vants.cc' && location.hostname !== 'app.vants.cc') {
      return null;
    }
    try {
      const r = await fetch('/auth/refresh', { method: 'POST', credentials: 'include', headers: { Accept: 'application/json' } });
      if (!r.ok) return null;
      const d = await r.json().catch(() => null);
      if (d && d.access_token) {
        accessToken = d.access_token;
        authProvider = 'vants';
        currentUser = d.user || null;
        return accessToken;
      }
    } catch {}
    return null;
  }

  async function gwApi(path, init = {}) {
    const headers = Object.assign({ Accept: 'application/json' }, init.headers || {});
    if (accessToken) headers.Authorization = 'Bearer ' + accessToken;
    if (init.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(GW_BASE + path, Object.assign({ credentials: 'same-origin' }, init, { headers }));
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  }

  async function loadAll() {
    renderAgents(STATIC_AGENTS);

    const rz = await fetch(GW_BASE + '/readyz').then((r) => r.json()).catch(() => null);
    const pill = $('pill-health');
    if (rz && rz.ok) {
      pill.textContent = 'ONLINE · ' + (rz.storeMode || 'd1-production');
      pill.className = 'pill green';
      const pm = $('pill-model');
      if (rz.modelProvider === 'gemini' && rz.hasGeminiKey) {
        pm.textContent = 'GEMINI · ' + (rz.geminiModel || 'flash-lite');
        pm.className = 'pill green';
      } else {
        pm.textContent = 'IA: ' + (rz.modelProvider || 'gemini').toUpperCase();
      }
      $('pill-env').textContent = rz.dryRun ? 'DRY_RUN = ON' : 'PRODUCCION REAL';
    } else {
      pill.textContent = 'OFFLINE';
      pill.className = 'pill red';
    }

    const params = new URLSearchParams(location.search);
    const authErr = params.get('auth_error');
    if (authErr) {
      $('auth-banner-msg').textContent = 'No se pudo completar el inicio de sesion con GitHub (' + authErr + '). Intentalo de nuevo.';
      history.replaceState({}, '', location.pathname);
    }

    if (!accessToken && !hasCookieSession) await refreshSessionToken();

    if (!accessToken && !hasCookieSession) {
      $('auth-banner').classList.add('show');
      $('btn-logout').style.display = 'none';
      $('pill-user').textContent = 'Sin sesion';
      $('pill-user').className = 'pill';
      $('btn-send').disabled = true;
      $('kpi-missions').textContent = '—';
      $('kpi-approved').textContent = '—';
      $('kpi-rejected').textContent = '—';
      return;
    }

    const who = await gwApi('/api/v1/whoami');
    if (!who.ok) {
      accessToken = '';
      hasCookieSession = false;
      $('auth-banner').classList.add('show');
      $('btn-logout').style.display = 'none';
      $('pill-user').textContent = 'Sesion expirada';
      $('pill-user').className = 'pill';
      $('btn-send').disabled = true;
      return;
    }

    $('auth-banner').classList.remove('show');
    $('btn-logout').style.display = authProvider === 'github' ? 'inline-flex' : 'none';
    $('btn-send').disabled = false;
    const handle = (currentUser && currentUser.login ? '@' + currentUser.login : null) || who.data.name || who.data.email || (currentUser && currentUser.name) || 'Cuenta VANTS';
    const labelUser = handle + ' · ' + String(who.data.role || 'player').toUpperCase();
    $('pill-user').textContent = labelUser;
    $('pill-user').className = who.data.role === 'platform_owner' ? 'pill green' : 'pill blue';

    const [ag, ms, ap, au] = await Promise.all([
      gwApi('/api/v1/agents'),
      gwApi('/api/v1/missions?limit=25'),
      gwApi('/api/v1/approvals'),
      gwApi('/api/v1/audit'),
    ]);

    if (ag.ok && Array.isArray(ag.data.agents)) renderAgents(ag.data.agents);

    if (ap.ok) {
      const rows = ap.data.approvals || [];
      $('kpi-approved').textContent = String(rows.filter((a) => a.status === 'approved').length);
      $('kpi-rejected').textContent = String(rows.filter((a) => a.status === 'rejected').length);
      $('approvals-list').innerHTML = rows.length
        ? rows.map((a) => {
            const labelBadge = a.status === 'approved' ? 'AUTO-APROBADO' : a.status === 'rejected' ? 'AUTO-RECHAZADO' : a.status;
            return '<div class="item">' +
              '<div class="item-top"><strong>' + esc(a.label) + '</strong><span class="badge ' + esc(a.status) + '">' + esc(labelBadge) + '</span></div>' +
              '<code>' + esc(a.tool) + ' · risk:' + esc(a.risk) + ' · ' + esc(a.decidedBy || 'vants-auto-judge') + '</code>' +
              '<p>' + esc(a.decisionNote || '') + '</p></div>';
          }).join('')
        : '<div class="muted">Sin veredictos aun. Lanza tu primera orden arriba.</div>';
    }

    if (ms.ok) {
      const rows = ms.data.missions || [];
      $('kpi-missions').textContent = String(rows.length);
      $('missions-list').innerHTML = rows.length
        ? rows.map((m) =>
            '<div class="item">' +
            '<div class="item-top"><strong>' + esc(m.prompt.slice(0, 90)) + '</strong><span class="badge ' + esc(m.status) + '">' + esc(m.status) + '</span></div>' +
            '<code>' + esc(m.missionId) + ' · agentes: ' + esc((m.selectedAgents || []).join(', ')) + '</code>' +
            '<p>' + esc(m.summary || '') + '</p></div>'
          ).join('')
        : '<div class="muted">No hay misiones todavia en produccion.</div>';
    }

    if (au.ok) {
      const rows = au.data.events || [];
      $('audit-list').innerHTML = rows.length
        ? rows.map((e) =>
            '<div class="item">' +
            '<div class="item-top"><strong>' + esc(e.tool) + '</strong><span class="badge ' + esc(e.policyDecision) + '">' + esc(e.policyDecision) + '</span></div>' +
            '<code>' + esc(e.reason) + ' · ' + esc(e.actorSub) + ' · ' + esc(e.missionId) + '</code></div>'
          ).join('')
        : '<div class="muted">Sin registros de auditoria todavia.</div>';
    }
  }

  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => { $('mission-prompt').value = btn.getAttribute('data-preset'); });
  });

  $('btn-send').addEventListener('click', async () => {
    const prompt = $('mission-prompt').value.trim();
    if (prompt.length < 2) { showToast('Escribe una orden antes de ejecutar.', false); return; }
    if (!accessToken && !hasCookieSession) {
      await refreshSessionToken();
      if (!accessToken && !hasCookieSession) { showToast('Inicia sesion con GitHub o tu cuenta VANTS para ejecutar ordenes en produccion.', false); return; }
    }
    $('btn-send').disabled = true;
    try {
      const payload = { prompt, sourceApp: $('mission-source').value };
      if ($('mission-game').value) payload.game = $('mission-game').value;
      if (selectedAgent) payload.targetAgent = selectedAgent;
      const idem = 'prod_ui_' + (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '_abcdef123456');
      let res = await gwApi('/api/v1/missions', {
        method: 'POST',
        headers: { 'Idempotency-Key': idem },
        body: JSON.stringify(payload),
      });
      if (res.status === 401) {
        await refreshSessionToken();
        if (accessToken || hasCookieSession) {
          res = await gwApi('/api/v1/missions', {
            method: 'POST',
            headers: { 'Idempotency-Key': idem },
            body: JSON.stringify(payload),
          });
        }
      }
      const isGood = res.ok && res.data.verdict !== 'rejected_auto';
      showToast('HTTP ' + res.status + ' · Veredicto: ' + (res.data.verdict || res.data.code || 'ok') + String.fromCharCode(10) + JSON.stringify(res.data, null, 2), isGood);
      if (res.ok) await loadAll();
    } finally {
      $('btn-send').disabled = false;
    }
  });

  $('btn-logout').addEventListener('click', async () => {
    await fetch('/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => null);
    accessToken = '';
    hasCookieSession = false;
    authProvider = null;
    currentUser = null;
    await loadAll();
  });

  $('btn-copy-mcp').addEventListener('click', async () => {
    const u = $('mcp-url').textContent;
    try {
      await navigator.clipboard.writeText(u);
      $('btn-copy-mcp').textContent = 'Copiado!';
      setTimeout(() => { $('btn-copy-mcp').textContent = 'Copiar URL MCP'; }, 1800);
    } catch {}
  });

  $('btn-refresh').addEventListener('click', loadAll);
  loadAll();
})();
</script>
</body>
</html>`;
}
