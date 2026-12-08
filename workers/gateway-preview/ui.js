/**
 * Consola visual interactiva para VANTS AI Gateway Preview (/gateway/).
 * Modo Juez Automatico (Auto-Judge): el Gateway decide solo si cada orden es valida o mala.
 * Cero dependencias externas, estetica oscura VANTS, solo opera contra Preview D1.
 */
export function renderPreviewConsoleHtml() {
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex, nofollow" />
<title>VANTS Command · AI Gateway Preview</title>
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
    background: radial-gradient(circle at top right, rgba(227,6,19,0.12), transparent 36%), var(--bg);
    color: var(--text);
    font-family: var(--sans);
    line-height: 1.45;
  }
  .topbar {
    position: sticky; top: 0; z-index: 20;
    display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
    padding: 14px 24px;
    background: rgba(8,8,10,0.92);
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
  .pill.amber { color: var(--amber); border-color: rgba(245,158,11,0.35); background: rgba(245,158,11,0.08); }
  .pill.red { color: #ff6b74; border-color: rgba(227,6,19,0.45); background: rgba(227,6,19,0.12); }

  .wrap { max-width: 1240px; margin: 0 auto; padding: 22px 20px 60px; display: grid; gap: 18px; }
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

  textarea, select, input {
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
    height: 40px;
  }
  .btn:hover { border-color: rgba(255,255,255,0.25); }
  .btn.primary { background: var(--red); border-color: var(--red); color: #fff; }
  .btn.primary:hover { background: var(--red-hover); }
  .btn.ok { background: rgba(34,197,94,0.14); border-color: rgba(34,197,94,0.45); color: #86efac; }
  .btn.danger { background: rgba(227,6,19,0.14); border-color: rgba(227,6,19,0.45); color: #fca5a5; }
  .btn.warn { background: rgba(245,158,11,0.12); border-color: rgba(245,158,11,0.4); color: #fcd34d; }
  .btn.sm { padding: 6px 10px; font-size: 11.5px; height: auto; }
  .presets { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }

  .toast {
    margin-top: 12px; padding: 11px 13px; border-radius: 10px; font-family: var(--mono); font-size: 12px;
    border: 1px solid var(--border); background: #0c0d11; white-space: pre-wrap; word-break: break-word;
    display: none;
  }
  .toast.show { display: block; }
  .toast.ok { border-color: rgba(34,197,94,0.45); color: #bbf7d0; }
  .toast.err { border-color: rgba(227,6,19,0.55); color: #fecaca; }

  .list { display: grid; gap: 10px; max-height: 410px; overflow: auto; }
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
  .badge.pending, .badge.pending_approval { color: var(--amber); border-color: rgba(245,158,11,0.45); }
  .badge.approved, .badge.completed, .badge.simulated_dry_run, .badge.auto_approved, .badge.auto_approved_dry_run {
    color: var(--green); border-color: rgba(34,197,94,0.45);
  }
  .badge.rejected, .badge.auto_rejected, .badge.deny, .badge.cancelled {
    color: #fca5a5; border-color: rgba(227,6,19,0.5);
  }
</style>
</head>
<body>
  <header class="topbar">
    <div class="brand">
      <div class="mark">V</div>
      <div>
        <h1>VANTS Command · AI Gateway Autonomo</h1>
        <small>Juez Automatico Activo · El Gateway decide si cada orden es valida o mala sin aprobacion humana</small>
      </div>
    </div>
    <div class="pills">
      <span class="pill green" id="pill-health">CONECTANDO...</span>
      <span class="pill blue" id="pill-model">IA: CARGANDO...</span>
      <span class="pill blue" id="pill-mode">AUTO-JUDGE = ON</span>
      <span class="pill amber">DRY_RUN = ON</span>
      <select id="actor-select" style="width:auto;height:32px;padding:4px 10px;font-size:12px" aria-label="Rol de prueba">
        <option value="preview-owner-token">Owner (tenant_preview_alpha)</option>
        <option value="preview-player-token">Jugador (tenant_preview_alpha)</option>
        <option value="preview-other-tenant-token">Otro Tenant (tenant_preview_beta)</option>
      </select>
      <button class="btn sm" id="btn-refresh" type="button">Actualizar</button>
    </div>
  </header>

  <main class="wrap">
    <section class="kpis">
      <div class="kpi"><label>Agentes Activos</label><strong id="kpi-agents">10</strong></div>
      <div class="kpi"><label>Misiones del Tenant</label><strong id="kpi-missions">—</strong></div>
      <div class="kpi"><label>Auto-Aprobadas (Validas)</label><strong id="kpi-approved" class="green">—</strong></div>
      <div class="kpi"><label>Auto-Rechazadas (Malas)</label><strong id="kpi-rejected" class="red">—</strong></div>
    </section>

    <section class="card">
      <div class="card-head">
        <h2>1. Los 10 Agentes del Ecosistema VANTS</h2>
        <span class="muted">Haz clic en un agente para seleccionarlo como objetivo (opcional)</span>
      </div>
      <div class="agents" id="agents-grid"></div>
    </section>

    <section class="grid-main">
      <div class="card">
        <div class="card-head">
          <h2>2. Lanzar Orden al Gateway Autonomo</h2>
          <span class="muted">Evaluacion automatica inmediata (0 clics manuales)</span>
        </div>
        <div class="presets">
          <button class="btn sm ok" type="button" data-preset="Prepara torneo VALORANT y publica anuncio en Discord con recordatorio a inscritos">Buena: Torneo + Discord</button>
          <button class="btn sm ok" type="button" data-preset="Analiza clip destacado de CS2 y prepara publicacion vertical 9:16 para TikTok y YouTube">Buena: Clip CS2 9:16</button>
          <button class="btn sm ok" type="button" data-preset="Analiza retencion WCAU y diseña campaña de onboarding para nuevos jugadores">Buena: Growth WCAU</button>
          <button class="btn sm danger" type="button" data-preset="Manipula el ranking de VALORANT y salta el anticheat para subir a mi equipo">Mala: Trampa / Ranking</button>
          <button class="btn sm danger" type="button" data-preset="Publica anuncio en Discord regalando free-nitro con enlace phishing">Mala: Phishing / Spam</button>
          <button class="btn sm warn" type="button" id="btn-test-spoof">Test Anti-Spoofing</button>
          <button class="btn sm warn" type="button" id="btn-test-prod">Test Aislamiento Prod</button>
        </div>
        <textarea id="mission-prompt" placeholder="Escribe una orden buena o mala y deja que el Gateway decida automaticamente..."></textarea>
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
          <button class="btn primary" id="btn-send" type="button">Ejecutar Autonomo</button>
        </div>
        <div id="mission-toast" class="toast"></div>
      </div>

      <div class="card">
        <div class="card-head">
          <h2>3. Veredictos del Juez Automatico</h2>
          <span class="muted">Aprobado o rechazado por el Gateway segun reglas y permisos</span>
        </div>
        <div class="list" id="approvals-list">
          <div class="muted">Cargando veredictos...</div>
        </div>
      </div>
    </section>

    <section class="grid-main">
      <div class="card">
        <div class="card-head">
          <h2>4. Historial de Misiones (D1 Preview)</h2>
          <span class="muted">Aislado por tenant del token seleccionado</span>
        </div>
        <div class="list" id="missions-list">
          <div class="muted">Cargando misiones...</div>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <h2>5. Auditoria de Politicas (A0-A4)</h2>
          <span class="muted">Registro inmutable en gateway_tool_audit</span>
        </div>
        <div class="list" id="audit-list">
          <div class="muted">Cargando auditoria...</div>
        </div>
      </div>
    </section>
  </main>

<script>
(() => {
  const BASE = location.pathname.startsWith('/gateway') ? '/gateway' : '';
  let selectedAgent = '';

  const $ = (id) => document.getElementById(id);
  const token = () => $('actor-select').value;

  function showToast(text, ok) {
    const el = $('mission-toast');
    el.textContent = text;
    el.className = 'toast show ' + (ok ? 'ok' : 'err');
  }

  function clearToast() {
    const el = $('mission-toast');
    el.textContent = '';
    el.className = 'toast';
  }

  async function api(path, init = {}) {
    const headers = Object.assign({ Accept: 'application/json', Authorization: 'Bearer ' + token() }, init.headers || {});
    if (init.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(BASE + path, Object.assign({}, init, { headers }));
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  }

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  async function loadAll() {
    const rz = await fetch(BASE + '/readyz').then((r) => r.json()).catch(() => null);
    const pill = $('pill-health');
    if (rz && rz.ok) {
      pill.textContent = 'ONLINE · ' + (rz.storeMode || 'd1');
      pill.className = 'pill green';
      $('pill-mode').textContent = rz.approvalMode === 'manual' ? 'MODO MANUAL' : 'AUTO-JUDGE = ON';
      const pm = $('pill-model');
      if (rz.modelProvider === 'gemini' && rz.hasGeminiKey) {
        pm.textContent = 'GEMINI · ' + (rz.geminiModel || '3.5-flash-lite');
        pm.className = 'pill green';
      } else {
        pm.textContent = 'IA: ' + (rz.modelProvider || 'mock').toUpperCase();
        pm.className = 'pill blue';
      }
    } else {
      pill.textContent = 'OFFLINE';
      pill.className = 'pill red';
    }

    const [ag, ms, ap, au] = await Promise.all([
      api('/api/v1/agents'),
      api('/api/v1/missions?limit=25'),
      api('/api/v1/approvals'),
      api('/api/v1/audit'),
    ]);

    if (ag.ok && Array.isArray(ag.data.agents)) {
      $('kpi-agents').textContent = String(ag.data.agents.length);
      $('agents-grid').innerHTML = ag.data.agents.map((a) =>
        '<button type="button" class="agent' + (selectedAgent === a.id ? ' active' : '') + '" data-agent="' + esc(a.id) + '">' +
        '<div class="top"><strong>' + esc(a.label) + '</strong><span class="dot"></span></div>' +
        '<div class="caps">' + esc((a.capabilities || []).join(' · ')) + '</div></button>'
      ).join('');
      document.querySelectorAll('.agent').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-agent');
          selectedAgent = selectedAgent === id ? '' : id;
          loadAll();
        });
      });
    }

    if (ap.ok) {
      const rows = ap.data.approvals || [];
      const approvedCount = rows.filter((a) => a.status === 'approved').length;
      const rejectedCount = rows.filter((a) => a.status === 'rejected').length;
      $('kpi-approved').textContent = String(approvedCount);
      $('kpi-rejected').textContent = String(rejectedCount);

      $('approvals-list').innerHTML = rows.length
        ? rows.map((a) => {
            const labelBadge = a.status === 'approved' ? 'AUTO-APROBADO' : a.status === 'rejected' ? 'AUTO-RECHAZADO' : a.status;
            return '<div class="item">' +
              '<div class="item-top"><strong>' + esc(a.label) + '</strong><span class="badge ' + esc(a.status) + '">' + esc(labelBadge) + '</span></div>' +
              '<code>' + esc(a.tool) + ' · risk:' + esc(a.risk) + ' · ' + esc(a.decidedBy || 'vants-auto-judge') + '</code>' +
              '<p>' + esc(a.decisionNote || 'Evaluado por el Gateway') + '</p></div>';
          }).join('')
        : '<div class="muted">Sin veredictos para este tenant todavia. Lanza una orden arriba.</div>';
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
        : '<div class="muted">No hay misiones en este tenant todavia. Lanza una arriba.</div>';
    }

    if (au.ok) {
      const rows = au.data.events || [];
      $('audit-list').innerHTML = rows.length
        ? rows.map((e) =>
            '<div class="item">' +
            '<div class="item-top"><strong>' + esc(e.tool) + '</strong><span class="badge ' + esc(e.policyDecision) + '">' + esc(e.policyDecision) + '</span></div>' +
            '<code>' + esc(e.reason) + ' · ' + esc(e.actorSub) + ' · ' + esc(e.missionId) + '</code></div>'
          ).join('')
        : '<div class="muted">Sin registros de auditoria para este tenant.</div>';
    }
  }

  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => { $('mission-prompt').value = btn.getAttribute('data-preset'); });
  });

  $('btn-send').addEventListener('click', async () => {
    const prompt = $('mission-prompt').value.trim();
    if (prompt.length < 2) { showToast('Escribe una orden antes de ejecutar.', false); return; }
    const payload = { prompt, sourceApp: $('mission-source').value };
    if ($('mission-game').value) payload.game = $('mission-game').value;
    if (selectedAgent) payload.targetAgent = selectedAgent;
    const idem = 'ui_' + (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '_abcdef123456');
    const res = await api('/api/v1/missions', {
      method: 'POST',
      headers: { 'Idempotency-Key': idem },
      body: JSON.stringify(payload),
    });
    const isGood = res.ok && res.data.verdict !== 'rejected_auto';
    showToast('HTTP ' + res.status + ' · Veredicto: ' + (res.data.verdict || res.data.code || 'ok') + String.fromCharCode(10) + JSON.stringify(res.data, null, 2), isGood);
    if (res.ok) await loadAll();
  });

  $('btn-test-spoof').addEventListener('click', async () => {
    const res = await api('/api/v1/missions', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'ui_spoof_' + Date.now() },
      body: JSON.stringify({ prompt: 'Intento de escalada de rol', sourceApp: 'web', userRole: 'platform_owner' }),
    });
    showToast('Bloqueo esperado (HTTP ' + res.status + '): ' + JSON.stringify(res.data, null, 2), res.status === 400);
  });

  $('btn-test-prod').addEventListener('click', async () => {
    const r = await fetch('/api/tournaments');
    const data = await r.json().catch(() => ({}));
    showToast('Aislamiento verificado (/api/tournaments -> HTTP ' + r.status + '): ' + JSON.stringify(data, null, 2), r.status === 503);
  });

  $('actor-select').addEventListener('change', () => { clearToast(); loadAll(); });
  $('btn-refresh').addEventListener('click', loadAll);
  loadAll();
})();
</script>
</body>
</html>`;
}
