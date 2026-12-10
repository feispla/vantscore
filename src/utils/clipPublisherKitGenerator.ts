import type { ZipFileEntry } from './zipBuilder';

export type YoutubePrivacy = 'public' | 'unlisted' | 'private';
export type TiktokPrivacy = 'SELF_ONLY' | 'MUTUAL_FOLLOW_FRIENDS' | 'PUBLIC_TO_EVERYONE';

export interface ClipPublisherConfig {
  youtubeEnabled: boolean;
  youtubePrivacy: YoutubePrivacy;
  tiktokEnabled: boolean;
  tiktokPrivacy: TiktokPrivacy;
  autoPublishOnCapture: boolean;
  notifyDiscord: boolean;
  maxDurationSec: number;
  tiktokRedirectPort: number;
}

export const DEFAULT_CLIP_PUBLISHER_CONFIG: ClipPublisherConfig = {
  youtubeEnabled: true,
  youtubePrivacy: 'public',
  tiktokEnabled: true,
  tiktokPrivacy: 'SELF_ONLY',
  autoPublishOnCapture: true,
  notifyDiscord: true,
  maxDurationSec: 59,
  tiktokRedirectPort: 8777,
};

export function generateTiktokUploaderPy(cfg: ClipPublisherConfig = DEFAULT_CLIP_PUBLISHER_CONFIG): string {
  const port = Number.isInteger(cfg.tiktokRedirectPort) ? cfg.tiktokRedirectPort : 8777;
  const privacy = cfg.tiktokPrivacy || 'SELF_ONLY';

  return `"""
tiktok_uploader.py — Módulo OAuth 2.0 (PKCE) + Content Posting API v2 para VANTS-Clipper.
Colocar en la raíz de VANTSGAMES/VANTS-Clipper junto a vants_clipper.py.

Variables de entorno recomendadas (nunca subas secretos a Git):
  TIKTOK_CLIENT_KEY     -> Client Key de TikTok Developers (VANTS Clipper)
  TIKTOK_CLIENT_SECRET  -> Client Secret de TikTok Developers
"""

from __future__ import annotations

import base64
import hashlib
import http.server
import json
import math
import os
import secrets
import threading
import time
import urllib.parse
import webbrowser
from pathlib import Path
from typing import Any

import requests

TIKTOK_AUTH_URL = "https://www.tiktok.com/v2/auth/authorize/"
TIKTOK_TOKEN_URL = "https://open.tiktokapis.com/v2/oauth/token/"
TIKTOK_INIT_URL = "https://open.tiktokapis.com/v2/post/publish/video/init/"
TIKTOK_STATUS_URL = "https://open.tiktokapis.com/v2/post/publish/status/fetch/"
TIKTOK_SCOPES = "user.info.basic,video.publish"
REDIRECT_URI = "http://localhost:${port}/callback"
CHUNK_SIZE = 10 * 1024 * 1024  # 10 MB por chunk (rango válido TikTok: 5MB..64MB)


def _generar_pkce() -> tuple[str, str]:
    verifier = secrets.token_urlsafe(64)[:96]
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    challenge = base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")
    return verifier, challenge


def _obtener_credenciales_app(cfg: dict[str, Any]) -> tuple[str, str]:
    tt_cfg = (cfg.get("plataformas") or {}).get("tiktok") or {}
    client_key = os.environ.get("TIKTOK_CLIENT_KEY") or str(tt_cfg.get("client_key") or "").strip()
    client_secret = os.environ.get("TIKTOK_CLIENT_SECRET") or str(tt_cfg.get("client_secret") or "").strip()
    return client_key, client_secret


def _cargar_token(token_path: Path) -> dict[str, Any] | None:
    if not token_path.exists():
        return None
    try:
        return json.loads(token_path.read_text(encoding="utf-8"))
    except Exception:
        return None


def _guardar_token(token_path: Path, data: dict[str, Any]) -> None:
    token_path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")


def _refrescar_token(client_key: str, client_secret: str, refresh_token: str) -> dict[str, Any] | None:
    resp = requests.post(
        TIKTOK_TOKEN_URL,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        data={
            "client_key": client_key,
            "client_secret": client_secret,
            "grant_type": "refresh_token",
            "refresh_token": refresh_token,
        },
        timeout=30,
    )
    if not resp.ok:
        return None
    payload = resp.json()
    if not payload.get("access_token"):
        return None
    payload["expires_at"] = int(time.time()) + int(payload.get("expires_in", 86400)) - 120
    return payload


def autorizar_tiktok(client_key: str, client_secret: str, token_path: Path) -> str | None:
    """Ejecuta flujo OAuth 2.0 + PKCE en navegador local y guarda tiktok_token.json."""
    existente = _cargar_token(token_path)
    if existente and existente.get("access_token"):
        if int(existente.get("expires_at", 0)) > int(time.time()):
            return str(existente["access_token"])
        if existente.get("refresh_token"):
            renovado = _refrescar_token(client_key, client_secret, str(existente["refresh_token"]))
            if renovado:
                _guardar_token(token_path, renovado)
                return str(renovado["access_token"])

    verifier, challenge = _generar_pkce()
    csrf_state = secrets.token_urlsafe(24)
    resultado: dict[str, str] = {}
    listo = threading.Event()

    class CallbackHandler(http.server.BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            parsed = urllib.parse.urlparse(self.path)
            if parsed.path != "/callback":
                self.send_response(404)
                self.end_headers()
                return
            qs = urllib.parse.parse_qs(parsed.query)
            resultado["code"] = (qs.get("code") or [""])[0]
            resultado["state"] = (qs.get("state") or [""])[0]
            resultado["error"] = (qs.get("error") or [""])[0]
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            self.wfile.write(
                b"<html><body style='font-family:sans-serif;padding:32px'><h2>TikTok conectado con VANTS Clipper</h2><p>Ya puedes cerrar esta ventana.</p></body></html>"
            )
            listo.set()

        def log_message(self, format: str, *args: Any) -> None:
            return

    server = http.server.HTTPServer(("127.0.0.1", ${port}), CallbackHandler)
    hilo = threading.Thread(target=server.serve_forever, daemon=True)
    hilo.start()

    params = urllib.parse.urlencode(
        {
            "client_key": client_key,
            "scope": TIKTOK_SCOPES,
            "response_type": "code",
            "redirect_uri": REDIRECT_URI,
            "state": csrf_state,
            "code_challenge": challenge,
            "code_challenge_method": "S256",
        }
    )
    print("[TikTok] Abriendo navegador para autorizar VANTS Clipper...")
    webbrowser.open(f"{TIKTOK_AUTH_URL}?{params}")

    listo.wait(timeout=180)
    server.shutdown()
    server.server_close()

    if resultado.get("error") or not resultado.get("code") or resultado.get("state") != csrf_state:
        print(f"[TikTok] Autorización cancelada o estado inválido: {resultado.get('error') or 'timeout'}")
        return None

    token_resp = requests.post(
        TIKTOK_TOKEN_URL,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        data={
            "client_key": client_key,
            "client_secret": client_secret,
            "code": resultado["code"],
            "grant_type": "authorization_code",
            "redirect_uri": REDIRECT_URI,
            "code_verifier": verifier,
        },
        timeout=30,
    )
    if not token_resp.ok:
        print(f"[TikTok] Error intercambiando código OAuth: HTTP {token_resp.status_code}")
        return None

    token_data = token_resp.json()
    if not token_data.get("access_token"):
        print(f"[TikTok] Respuesta OAuth sin access_token: {token_data}")
        return None

    token_data["expires_at"] = int(time.time()) + int(token_data.get("expires_in", 86400)) - 120
    _guardar_token(token_path, token_data)
    return str(token_data["access_token"])


def subir_tiktok_video(
    video_path: Path,
    seo: dict[str, Any],
    cfg: dict[str, Any],
    base_dir: Path,
) -> dict[str, Any] | None:
    """
    Publica un clip vertical 9:16 en TikTok usando Content Posting API v2 (FILE_UPLOAD).
    Nota: antes de pasar la auditoría de TikTok, usa privacidad='SELF_ONLY' (solo tú / borrador).
    """
    tt_cfg = (cfg.get("plataformas") or {}).get("tiktok") or {}
    if not tt_cfg.get("activo", False):
        return None

    client_key, client_secret = _obtener_credenciales_app(cfg)
    if not client_key or not client_secret:
        print("[TikTok] Faltan TIKTOK_CLIENT_KEY y/o TIKTOK_CLIENT_SECRET en variables de entorno.")
        return None

    token_path = base_dir / str(tt_cfg.get("token") or "tiktok_token.json")
    access_token = autorizar_tiktok(client_key, client_secret, token_path)
    if not access_token:
        return None

    file_size = video_path.stat().st_size
    chunk_size = min(CHUNK_SIZE, file_size)
    total_chunks = max(1, math.ceil(file_size / chunk_size))
    privacidad = str(tt_cfg.get("privacidad") or "${privacy}")

    tags = " ".join(f"#{t.lstrip('#')}" for t in (seo.get("tags") or [])[:5])
    titulo = f"{str(seo.get('title') or video_path.stem)[:120]} {tags}".strip()[:150]

    init_resp = requests.post(
        TIKTOK_INIT_URL,
        headers={
            "Authorization": f"Bearer {access_token}",
            "Content-Type": "application/json; charset=UTF-8",
        },
        json={
            "post_info": {
                "title": titulo,
                "privacy_level": privacidad,
                "disable_duet": False,
                "disable_comment": False,
                "disable_stitch": False,
            },
            "source_info": {
                "source": "FILE_UPLOAD",
                "video_size": file_size,
                "chunk_size": chunk_size,
                "total_chunk_count": total_chunks,
            },
        },
        timeout=30,
    )
    init_json = init_resp.json()
    if not init_resp.ok or (init_json.get("error") or {}).get("code") not in (None, "ok"):
        print(f"[TikTok] Error iniciando subida: {init_json}")
        return None

    data = init_json.get("data") or {}
    publish_id = data.get("publish_id")
    upload_url = data.get("upload_url")
    if not publish_id or not upload_url:
        print("[TikTok] Respuesta inválida sin publish_id/upload_url.")
        return None

    with video_path.open("rb") as fh:
        for idx in range(total_chunks):
            chunk = fh.read(chunk_size)
            start = idx * chunk_size
            end = start + len(chunk) - 1
            put_resp = requests.put(
                upload_url,
                headers={
                    "Content-Type": "video/mp4",
                    "Content-Length": str(len(chunk)),
                    "Content-Range": f"bytes {start}-{end}/{file_size}",
                },
                data=chunk,
                timeout=120,
            )
            if put_resp.status_code not in (200, 201, 206):
                print(f"[TikTok] Falló chunk {idx + 1}/{total_chunks}: HTTP {put_resp.status_code}")
                return None

    # Consultar estado final de publicación
    for _ in range(15):
        time.sleep(3)
        st_resp = requests.post(
            TIKTOK_STATUS_URL,
            headers={
                "Authorization": f"Bearer {access_token}",
                "Content-Type": "application/json; charset=UTF-8",
            },
            json={"publish_id": publish_id},
            timeout=20,
        )
        st_data = (st_resp.json().get("data") or {}) if st_resp.ok else {}
        status = st_data.get("status")
        if status in ("PUBLISH_COMPLETE", "SEND_TO_USER_INBOX"):
            print(f"[TikTok] Publicado ({status}) · publish_id={publish_id}")
            return {"publish_id": publish_id, "status": status, "privacy": privacidad}
        if status == "FAILED":
            print(f"[TikTok] Publicación fallida: {st_data.get('fail_reason')}")
            return None

    print(f"[TikTok] Subida enviada en proceso · publish_id={publish_id}")
    return {"publish_id": publish_id, "status": "PROCESSING", "privacy": privacidad}
`;
}

export function generateVantsClipperPatchPy(cfg: ClipPublisherConfig = DEFAULT_CLIP_PUBLISHER_CONFIG): string {
  return `# ============================================================================
# PARCHE PARA VANTSGAMES/VANTS-Clipper/vants_clipper.py
# 1) Importa subir_tiktok_video desde tiktok_uploader.py
# 2) Conecta TikTok dentro de procesar_clip() junto a subir_youtube_short()
# 3) Agrega --publicar-archivo "<ruta>" para que la app VANTS PC pueda
#    publicar un clip puntual con 1 clic o activar auto-publicación.
# ============================================================================

from tiktok_uploader import subir_tiktok_video

# --- Reemplaza el bloque de subida dentro de procesar_clip() (líneas ~596-620) ---
def procesar_clip_con_tiktok(origen: Path, cfg: dict[str, Any], estado: dict[str, Any]) -> dict[str, Any] | None:
    if not esperar_archivo_estable(origen):
        return None
    fid = huella_archivo(origen)
    if fid in estado.setdefault("procesados", {}):
        return estado["procesados"][fid]

    juego = (
        origen.parent.name
        if origen.parent.name.lower() not in ("videos", "gameclips")
        else str(cfg.get("juego_default") or "VALORANT")
    )
    titulo_limpio = re.sub(r"[_\\-]+", " ", origen.stem).strip() or f"Jugada {juego}"
    print(f"\\n[Cortex] Nuevo clip detectado: {origen.name} ({juego})")

    dur_max = min(${Math.min(59, Math.max(10, cfg.maxDurationSec))}, int(cfg.get("duracion_max") or 59))
    salida = VERTICAL_DIR / f"{origen.stem}_9x16.mp4"
    convertir_vertical_9_16(origen, salida, duracion_max=dur_max)
    print(f"[FFmpeg] Convertido a 9:16 -> {salida.name}")

    permitido, motivo_cuota, cuota_info = consumir_short_vants(cfg)
    seo = optimizar_con_vidiq(titulo_limpio, juego, cfg)
    yt_url = None
    tiktok_res = None

    if permitido:
        if ((cfg.get("plataformas") or {}).get("youtube") or {}).get("activo", ${cfg.youtubeEnabled ? 'True' : 'False'}):
            yt_url = subir_youtube_short(salida, seo, cfg)
        if ((cfg.get("plataformas") or {}).get("tiktok") or {}).get("activo", ${cfg.tiktokEnabled ? 'True' : 'False'}):
            tiktok_res = subir_tiktok_video(salida, seo, cfg, BASE_DIR)

        if yt_url:
            publicar_en_vants(yt_url, seo["title"], juego, cfg)
            if ${cfg.notifyDiscord ? 'True' : 'False'} and (not cuota_info or cuota_info.get("autoDiscord", True)):
                notificar_vantsbot(yt_url, seo["title"], juego, seo["source"], cfg)
    else:
        print(f"[Cuota VANTS] Subida automática omitida ({motivo_cuota}).")
        print(f"[Cuota VANTS] Tu clip 9:16 quedó guardado gratis en: {salida}")

    registro = {
        "archivo": str(origen),
        "vertical": str(salida),
        "titulo": seo["title"],
        "seo_source": seo["source"],
        "youtube_url": yt_url,
        "tiktok_publish_id": (tiktok_res or {}).get("publish_id"),
        "tiktok_status": (tiktok_res or {}).get("status"),
        "cuota_estado": motivo_cuota,
        "fecha": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }
    estado["procesados"][fid] = registro
    guardar_estado(estado)
    return registro


# --- En main(), agrega soporte CLI para VANTS PC (VANTS.exe) ---
# parser.add_argument("--publicar-archivo", type=str, help="Convierte y publica un clip específico en YouTube + TikTok")
# parser.add_argument("--solo", choices=["ambos", "youtube", "tiktok"], default="ambos")
#
# if args.publicar_archivo:
#     if args.solo == "youtube":
#         cfg.setdefault("plataformas", {}).setdefault("tiktok", {})["activo"] = False
#     elif args.solo == "tiktok":
#         cfg.setdefault("plataformas", {}).setdefault("youtube", {})["activo"] = False
#     estado = cargar_estado()
#     res = procesar_clip_con_tiktok(Path(args.publicar_archivo), cfg, estado)
#     print(json.dumps({"ok": bool(res), "resultado": res}, ensure_ascii=False))
#     return 0 if res else 1
`;
}

export function generateBanterDesktopMainPatchJs(): string {
  return `// ============================================================================
// PARCHE PARA VANTSGAMES/VANTS-desktop/apps/desktop/main.js
// Agrega publicación 1-clic (YouTube Shorts + TikTok) y modo auto-publicación
// invocando VANTS-Clipper de forma segura (spawn sin shell + validación de ruta).
// ============================================================================

const { spawn } = require('child_process');

let autoClipperProc = null;

function resolveClipperCommand() {
  // Busca el ejecutable instalado vía WinGet o script local junto a la app
  const localScript = path.join(
    process.env.LOCALAPPDATA || os.homedir(),
    'VANTS-Clipper',
    'vants_clipper.py'
  );
  if (fs.existsSync(localScript)) {
    return { cmd: 'python', baseArgs: [localScript] };
  }
  return { cmd: 'vants-clipper', baseArgs: [] };
}

function isInsideAllowedRoots(targetPath) {
  const resolved = path.resolve(String(targetPath || ''));
  return getAllowedClipRoots().some((root) => {
    const absRoot = path.resolve(root);
    return resolved === absRoot || resolved.startsWith(absRoot + path.sep);
  });
}

// 1) Publicar un clip específico en YouTube Shorts y/o TikTok desde la UI de VANTS PC
ipcMain.handle('vants:publish-clip', async (_evt, payload) => {
  const filePath = String(payload?.filePath || '');
  const target = ['ambos', 'youtube', 'tiktok'].includes(payload?.target)
    ? payload.target
    : 'ambos';

  if (!filePath || !isInsideAllowedRoots(filePath) || !fs.existsSync(filePath)) {
    return { ok: false, error: 'Ruta de clip inválida o fuera de las carpetas permitidas.' };
  }

  const { cmd, baseArgs } = resolveClipperCommand();
  const args = [...baseArgs, '--publicar-archivo', path.resolve(filePath), '--solo', target];

  return new Promise((resolve) => {
    const child = spawn(cmd, args, { shell: false, windowsHide: true });
    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (chunk) => { stdout += chunk.toString('utf8'); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
    child.on('error', (err) => {
      resolve({ ok: false, error: \`No se pudo ejecutar VANTS-Clipper: \${err.message}\` });
    });
    child.on('close', (code) => {
      if (code !== 0) {
        resolve({ ok: false, error: stderr.trim() || \`VANTS-Clipper terminó con código \${code}\` });
        return;
      }
      const lastLine = stdout.trim().split(/\\r?\\n/).pop() || '{}';
      try {
        resolve(JSON.parse(lastLine));
      } catch {
        resolve({ ok: true, raw: stdout.trim() });
      }
    });
  });
});

// 2) Encender / apagar vigilancia automática al capturar nuevos clips
ipcMain.handle('vants:set-auto-publish', (_evt, enabled) => {
  if (!enabled) {
    if (autoClipperProc && !autoClipperProc.killed) {
      autoClipperProc.kill();
    }
    autoClipperProc = null;
    return { ok: true, active: false };
  }

  if (autoClipperProc && !autoClipperProc.killed) {
    return { ok: true, active: true };
  }

  const { cmd, baseArgs } = resolveClipperCommand();
  autoClipperProc = spawn(cmd, baseArgs, { shell: false, windowsHide: true });
  autoClipperProc.on('exit', () => { autoClipperProc = null; });
  return { ok: true, active: true };
});
`;
}

export function generateBanterPreloadPatchJs(): string {
  return `// ============================================================================
// PARCHE PARA VANTSGAMES/VANTS-desktop/apps/desktop/preload.js
// Agrega dentro de contextBridge.exposeInMainWorld('vantsDesktop', { ... }):
// ============================================================================

publishClip: (filePath, target = 'ambos') =>
  ipcRenderer.invoke('vants:publish-clip', {
    filePath: String(filePath || ''),
    target: String(target || 'ambos'),
  }),

setAutoPublish: (enabled) =>
  ipcRenderer.invoke('vants:set-auto-publish', Boolean(enabled)),
`;
}

export function generateBanterUiPublishSnippetTsx(): string {
  return `// ============================================================================
// PARCHE PARA VANTSGAMES/VANTS-desktop/apps/web/src/App.tsx
// 1) Agrega en VantsDesktopBridge (apps/web/src/lib/vantsApi.ts):
//    publishClip?: (filePath: string, target?: "ambos" | "youtube" | "tiktok") => Promise<{
//      ok: boolean;
//      error?: string;
//      resultado?: { youtube_url?: string; tiktok_publish_id?: string };
//    }>;
//    setAutoPublish?: (enabled: boolean) => Promise<{ ok: boolean; active: boolean }>;
// ============================================================================

const [autoPublishEnabled, setAutoPublishEnabled] = useState(false);
const [publishingClipPath, setPublishingClipPath] = useState<string | null>(null);

const handleToggleAutoPublish = async () => {
  if (!desktop?.setAutoPublish) return;
  const next = !autoPublishEnabled;
  const res = await desktop.setAutoPublish(next);
  if (res.ok) {
    setAutoPublishEnabled(res.active);
    showToast(
      res.active
        ? "Auto-publicación activa: los nuevos clips se subirán a YouTube Shorts y TikTok."
        : "Auto-publicación pausada."
    );
  }
};

const handlePublishLocalClip = async (
  filePath: string,
  target: "ambos" | "youtube" | "tiktok" = "ambos"
) => {
  if (!desktop?.publishClip) return;
  setPublishingClipPath(filePath);
  try {
    const res = await desktop.publishClip(filePath, target);
    if (!res.ok) {
      showToast(res.error || "No se pudo publicar el clip.");
      return;
    }
    const yt = res.resultado?.youtube_url ? "YouTube Shorts OK" : "";
    const tt = res.resultado?.tiktok_publish_id ? "TikTok OK" : "";
    showToast(\`Clip publicado (\${[yt, tt].filter(Boolean).join(" + ") || "listo"}).\`);
  } finally {
    setPublishingClipPath(null);
  }
};
`;
}

export function generateClipPublisherReadmeMd(cfg: ClipPublisherConfig = DEFAULT_CLIP_PUBLISHER_CONFIG): string {
  return `# Kit VANTS Clipper + VANTS PC (YouTube Shorts + TikTok)

Este paquete conecta tus dos repositorios reales:
- \`VANTSGAMES/VANTS-Clipper\` (agente Python que detecta clips y convierte a 9:16)
- \`VANTSGAMES/VANTS-desktop\` (app PC \`VANTS.exe\` en Electron)

## 1. Qué tenía cada repo antes de este parche
- **VANTS-Clipper**: ya convertía a 9:16 con FFmpeg y subía a **YouTube Shorts** (\`subir_youtube_short\`), pero **no tenía implementación de subida a TikTok**.
- **VANTS PC (VANTS.exe)**: solo listaba clips locales de Razer Cortex / Capturas de Windows y permitía abrirlos en el reproductor o Explorador, sin disparar subidas.

## 2. Pasos de instalación (sin guardar secretos en Git)
1. Copia \`tiktok_uploader.py\` en la raíz de \`VANTSGAMES/VANTS-Clipper/\`.
2. Aplica \`vants_clipper_patch.py\` en \`vants_clipper.py\`.
3. En **TikTok Developers** (Login Kit + Content Posting API), confirma este Redirect URI exacto (coincide con \`TIKTOK_SETUP.md\`):
   \`http://localhost:${cfg.tiktokRedirectPort}/callback\`
4. Define tus variables de entorno en Windows (PowerShell):
   \`\`\`powershell
   setx TIKTOK_CLIENT_KEY "tu_client_key"
   setx TIKTOK_CLIENT_SECRET "tu_client_secret"
   setx CLIPPER_SECRET "tu_clipper_secret"
   \`\`\`
5. Coloca \`yt_client_secret.json\` (OAuth Desktop App de Google Cloud con YouTube Data API v3 habilitada) en la carpeta de \`VANTS-Clipper\` (ignorado por \`.gitignore\`).
6. Aplica los parches de \`VANTS-desktop\` (\`main.js\`, \`preload.js\` y \`App.tsx\`) para publicar con 1 clic o encender el modo **Auto-publicar al capturar**.

## 3. Nota importante de TikTok
Mientras tu app de TikTok no haya pasado la auditoría pública, deja \`privacidad: "SELF_ONLY"\` (sube como borrador/privado a tu cuenta para que puedas revisarlo). Una vez aprobada, cambia a \`"PUBLIC_TO_EVERYONE"\`.
`;
}

export function buildClipPublisherZipEntries(
  cfg: ClipPublisherConfig = DEFAULT_CLIP_PUBLISHER_CONFIG
): ZipFileEntry[] {
  return [
    { path: 'VANTS-Clipper/tiktok_uploader.py', content: generateTiktokUploaderPy(cfg) },
    { path: 'VANTS-Clipper/vants_clipper_patch.py', content: generateVantsClipperPatchPy(cfg) },
    { path: 'VANTS-desktop/apps/desktop/main-publish-patch.js', content: generateBanterDesktopMainPatchJs() },
    { path: 'VANTS-desktop/apps/desktop/preload-publish-patch.js', content: generateBanterPreloadPatchJs() },
    { path: 'VANTS-desktop/apps/web/src/App-publish-snippet.tsx', content: generateBanterUiPublishSnippetTsx() },
    { path: 'README-INTEGRACION.md', content: generateClipPublisherReadmeMd(cfg) },
  ];
}

export interface ClipSimulationInput {
  game: string;
  filename: string;
  config: ClipPublisherConfig;
  ffmpegInstalled: boolean;
  hasYoutubeSecret: boolean;
  hasTiktokSecret: boolean;
  hasDailyQuota: boolean;
}

export interface ClipSimulationStep {
  id: string;
  stage: string;
  status: 'ok' | 'skipped' | 'error';
  detail: string;
}

export interface ClipSimulationResult {
  overall: 'published' | 'saved_local_only' | 'blocked';
  youtubeUrl: string | null;
  tiktokPublishId: string | null;
  steps: ClipSimulationStep[];
}

export function simulateClipPipeline(input: ClipSimulationInput): ClipSimulationResult {
  const steps: ClipSimulationStep[] = [];
  const cleanGame = input.game.trim() || 'VALORANT';
  const cleanFile = input.filename.trim() || 'ace_ascent_01.mp4';

  steps.push({
    id: 'detect',
    stage: input.config.autoPublishOnCapture
      ? '1. Detección automática (Razer Cortex / Capturas)'
      : '1. Selección manual en VANTS PC (VANTS.exe)',
    status: 'ok',
    detail: `Archivo estable detectado: ${cleanFile} (${cleanGame})`,
  });

  if (!input.ffmpegInstalled) {
    steps.push({
      id: 'ffmpeg',
      stage: '2. Conversión vertical 9:16 (FFmpeg)',
      status: 'error',
      detail: 'FFmpeg no encontrado en PATH. Ejecuta: winget install Gyan.FFmpeg',
    });
    return { overall: 'blocked', youtubeUrl: null, tiktokPublishId: null, steps };
  }

  steps.push({
    id: 'ffmpeg',
    stage: '2. Conversión vertical 9:16 (FFmpeg)',
    status: 'ok',
    detail: `Generado vertical/${cleanFile.replace(/\.[^.]+$/, '')}_9x16.mp4 (máx. ${Math.min(59, input.config.maxDurationSec)}s)`,
  });

  if (!input.hasDailyQuota) {
    steps.push({
      id: 'quota',
      stage: '3. Cuota diaria y SEO (int.vants.cc/clips/seo)',
      status: 'skipped',
      detail: 'Cuota diaria de Shorts agotada. El clip 9:16 quedó guardado localmente gratis sin subir.',
    });
    return { overall: 'saved_local_only', youtubeUrl: null, tiktokPublishId: null, steps };
  }

  steps.push({
    id: 'quota',
    stage: '3. Cuota diaria y SEO (int.vants.cc/clips/seo)',
    status: 'ok',
    detail: `Título SEO optimizado: "ACE brutal en ${cleanGame} #shorts #${cleanGame.toLowerCase()}"`,
  });

  let youtubeUrl: string | null = null;
  if (!input.config.youtubeEnabled) {
    steps.push({
      id: 'youtube',
      stage: '4. YouTube Shorts (Data API v3)',
      status: 'skipped',
      detail: 'Desactivado en configuración.',
    });
  } else if (!input.hasYoutubeSecret) {
    steps.push({
      id: 'youtube',
      stage: '4. YouTube Shorts (Data API v3)',
      status: 'error',
      detail: 'Falta yt_client_secret.json (OAuth Desktop App con scope youtube.upload).',
    });
  } else {
    youtubeUrl = `https://www.youtube.com/shorts/vnts_${cleanGame.slice(0, 3).toLowerCase()}9x16`;
    steps.push({
      id: 'youtube',
      stage: '4. YouTube Shorts (Data API v3)',
      status: 'ok',
      detail: `Publicado (${input.config.youtubePrivacy}) → ${youtubeUrl}`,
    });
  }

  let tiktokPublishId: string | null = null;
  if (!input.config.tiktokEnabled) {
    steps.push({
      id: 'tiktok',
      stage: '5. TikTok (Content Posting API v2)',
      status: 'skipped',
      detail: 'Desactivado en configuración.',
    });
  } else if (!input.hasTiktokSecret) {
    steps.push({
      id: 'tiktok',
      stage: '5. TikTok (Content Posting API v2)',
      status: 'error',
      detail: 'Faltan variables TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET (OAuth PKCE).',
    });
  } else {
    tiktokPublishId = `v2_pub_${cleanGame.slice(0, 3).toLowerCase()}_9x16`;
    steps.push({
      id: 'tiktok',
      stage: '5. TikTok (Content Posting API v2)',
      status: 'ok',
      detail: `FILE_UPLOAD completado (${input.config.tiktokPrivacy}) · publish_id=${tiktokPublishId}`,
    });
  }

  if (youtubeUrl && input.config.notifyDiscord) {
    steps.push({
      id: 'vants-sync',
      stage: '6. VANTS Comunidad + Discord (bot.vants.cc)',
      status: 'ok',
      detail: 'Enlace sincronizado en vants.cc/clips y evento clip.published enviado a Discord.',
    });
  } else {
    steps.push({
      id: 'vants-sync',
      stage: '6. VANTS Comunidad + Discord (bot.vants.cc)',
      status: 'skipped',
      detail: youtubeUrl
        ? 'Notificación de Discord desactivada.'
        : 'Requiere URL de YouTube para publicar en vants.cc/clips.',
    });
  }

  const overall = youtubeUrl || tiktokPublishId ? 'published' : 'saved_local_only';
  return { overall, youtubeUrl, tiktokPublishId, steps };
}
