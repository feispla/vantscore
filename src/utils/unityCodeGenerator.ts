import { sanitizeProjectId } from './sdkGenerator';
import { sanitizeIdentifier } from './mobileSdkGenerator';

export type UnitySdkVersion = '8.x' | '7.x';

export interface WranglerBindingIds {
  d1ProdId?: string;
  d1DevId?: string;
  kvProdId?: string;
  kvDevId?: string;
}

export interface UnityProjectParams {
  projectId?: string;
  packageName?: string;
  bundleId?: string;
  webOAuthClientId?: string;
  reversedClientId?: string;
  apiDomain?: string;
  sdkVersion?: UnitySdkVersion;
  wranglerIds?: WranglerBindingIds;
}

export function generateUnityAuthManager(params: UnityProjectParams = {}): string {
  const isV8 = (params.sdkVersion ?? '8.x') === '8.x';
  const resultAccess = isV8 ? 'result.User' : 'result';

  return `using System;
using System.Threading.Tasks;
using Firebase;
using Firebase.Auth;
using UnityEngine;

public class AuthManager : MonoBehaviour
{
    public static AuthManager Instance { get; private set; }

    public FirebaseAuth Auth { get; private set; }
    public FirebaseUser User => Auth != null ? Auth.CurrentUser : null;
    public bool IsSignedIn => User != null;
    public bool IsFirebaseReady { get; private set; }

    public event Action<FirebaseUser> OnSignedIn;
    public event Action OnSignedOut;

    async void Awake()
    {
        if (Instance != null) { Destroy(gameObject); return; }
        Instance = this;
        DontDestroyOnLoad(gameObject);

        var status = await FirebaseApp.CheckAndFixDependenciesAsync();
        if (status != DependencyStatus.Available)
        {
            Debug.LogError($"Firebase no disponible: {status}");
            return;
        }

        IsFirebaseReady = true;
        Auth = FirebaseAuth.DefaultInstance;
        Auth.StateChanged += (s, e) =>
        {
            if (Auth.CurrentUser != null) OnSignedIn?.Invoke(Auth.CurrentUser);
            else OnSignedOut?.Invoke();
        };

        // Sesión persistente: si ya había un usuario, lo recupera al abrir
        if (Auth.CurrentUser != null) OnSignedIn?.Invoke(Auth.CurrentUser);
    }

    public async Task<FirebaseUser> SignInAnonymously()
    {
        if (!IsFirebaseReady) { Debug.LogError("Firebase aún no está listo."); return null; }
        try
        {
            var result = await Auth.SignInAnonymouslyAsync();
            var user = ${resultAccess};
            Debug.Log($"Anónimo OK: {user.UserId}");
            return user;
        }
        catch (Exception e) { LogAuthError("SignInAnonymously", e); return null; }
    }

    public async Task<FirebaseUser> Register(string email, string password)
    {
        if (!IsFirebaseReady) { Debug.LogError("Firebase aún no está listo."); return null; }
        try
        {
            var result = await Auth.CreateUserWithEmailAndPasswordAsync(email, password);
            var user = ${resultAccess};
            Debug.Log($"Registrado: {user.Email}");
            return user;
        }
        catch (Exception e) { LogAuthError("Register", e); return null; }
    }

    public async Task<FirebaseUser> Login(string email, string password)
    {
        if (!IsFirebaseReady) { Debug.LogError("Firebase aún no está listo."); return null; }
        try
        {
            var result = await Auth.SignInWithEmailAndPasswordAsync(email, password);
            var user = ${resultAccess};
            Debug.Log($"Login OK: {user.Email}");
            return user;
        }
        catch (Exception e) { LogAuthError("Login", e); return null; }
    }

    // Token JWT para autenticar llamadas al Worker en api.cc.vants.cc
    public async Task<string> GetIdTokenAsync(bool forceRefresh = false)
    {
        if (User == null) return null;
        return await User.TokenAsync(forceRefresh);
    }

    public void SignOut() { if (Auth != null) Auth.SignOut(); }

    void LogAuthError(string op, Exception e)
    {
        var fe = e.GetBaseException() as FirebaseException;
        Debug.LogError(fe != null
            ? $"[Auth:{op}] {(AuthError)fe.ErrorCode} (code {fe.ErrorCode})"
            : $"[Auth:{op}] {e.Message}");
    }
}`;
}

export const PROVISIONED_FIRESTORE_DB_ID =
  'ai-studio-firebaseailogics-1453d4f7-0169-4df0-9180-4064e23d2005';

export function generateUnityFirestoreManager(
  databaseId: string = PROVISIONED_FIRESTORE_DB_ID
): string {
  return `using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Firebase;
using Firebase.Firestore;
using UnityEngine;

public class FirestoreManager : MonoBehaviour
{
    public static FirestoreManager Instance { get; private set; }

    // Base Firestore aprovisionada en semiotic-ion-508913-r1
    private const string DatabaseId = "${databaseId}";
    private FirebaseFirestore Db =>
        FirebaseFirestore.GetInstance(FirebaseApp.DefaultInstance, DatabaseId);

    void Awake()
    {
        if (Instance != null) { Destroy(gameObject); return; }
        Instance = this;
        DontDestroyOnLoad(gameObject);
    }

    public async Task SaveUserProfileAsync(
        string displayName,
        List<string> checkedItems = null,
        List<string> completedSteps = null)
    {
        var user = AuthManager.Instance?.User;
        if (user == null) { Debug.LogWarning("[Firestore] Requiere sesión activa."); return; }

        var safeName = string.IsNullOrWhiteSpace(displayName) ? "Jugador Vants" : displayName.Trim();
        if (safeName.Length > 48) safeName = safeName.Substring(0, 48);

        var platform = Application.platform == RuntimePlatform.IPhonePlayer ? "ios" : "android";
        var docRef = Db.Collection("users").Document(user.UserId);
        var snap = await docRef.GetSnapshotAsync();

        if (!snap.Exists)
        {
            var createPayload = new Dictionary<string, object>
            {
                { "uid", user.UserId },
                { "displayName", safeName },
                { "platform", platform },
                { "checkedItems", checkedItems ?? new List<string>() },
                { "completedSteps", completedSteps ?? new List<string>() },
                { "createdAt", FieldValue.ServerTimestamp },
                { "updatedAt", FieldValue.ServerTimestamp }
            };
            await docRef.SetAsync(createPayload);
        }
        else
        {
            var updatePayload = new Dictionary<string, object>
            {
                { "displayName", safeName },
                { "platform", platform },
                { "checkedItems", checkedItems ?? new List<string>() },
                { "completedSteps", completedSteps ?? new List<string>() },
                { "updatedAt", FieldValue.ServerTimestamp }
            };
            await docRef.UpdateAsync(updatePayload);
        }

        Debug.Log($"[Firestore] Perfil sincronizado para {user.UserId}");
    }

    public async Task SubmitLeaderboardScoreAsync(int score, string displayName = null)
    {
        var user = AuthManager.Instance?.User;
        if (user == null) { Debug.LogWarning("[Firestore] Requiere sesión activa."); return; }

        int clampedScore = Mathf.Clamp(score, 0, 1000000);
        var safeName = string.IsNullOrWhiteSpace(displayName)
            ? (string.IsNullOrWhiteSpace(user.DisplayName) ? "Jugador Vants" : user.DisplayName)
            : displayName.Trim();
        if (safeName.Length > 48) safeName = safeName.Substring(0, 48);

        var docRef = Db.Collection("leaderboard").Document(user.UserId);
        var snap = await docRef.GetSnapshotAsync();

        if (!snap.Exists)
        {
            var createEntry = new Dictionary<string, object>
            {
                { "uid", user.UserId },
                { "displayName", safeName },
                { "score", clampedScore },
                { "visibility", "public" },
                { "createdAt", FieldValue.ServerTimestamp },
                { "updatedAt", FieldValue.ServerTimestamp }
            };
            await docRef.SetAsync(createEntry);
        }
        else
        {
            var updateEntry = new Dictionary<string, object>
            {
                { "displayName", safeName },
                { "score", clampedScore },
                { "updatedAt", FieldValue.ServerTimestamp }
            };
            await docRef.UpdateAsync(updateEntry);
        }

        Debug.Log($"[Firestore] Puntaje {clampedScore} actualizado.");
    }

    public async Task<List<Dictionary<string, object>>> FetchTopLeaderboardAsync(int limit = 20)
    {
        var results = new List<Dictionary<string, object>>();
        // Cumple con allow list: visibility == 'public' sin requerir índice compuesto
        var query = Db.Collection("leaderboard")
            .WhereEqualTo("visibility", "public")
            .Limit(Mathf.Clamp(limit, 1, 50));

        var snapshot = await query.GetSnapshotAsync();
        foreach (var doc in snapshot.Documents)
        {
            var data = doc.ToDictionary();
            data["uid"] = doc.Id;
            results.Add(data);
        }

        return results
            .OrderByDescending(d => d.ContainsKey("score") ? Convert.ToInt32(d["score"]) : 0)
            .ToList();
    }
}`;
}

export function generateUnityFirestoreRules(): string {
  return `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if false;
    }

    function isValidId(id) {
      return id is string && id.size() >= 1 && id.size() <= 128 && id.matches('^[a-zA-Z0-9_\\\\-]+$');
    }
    function isOwner(uid) {
      return request.auth != null && request.auth.uid == uid;
    }
    function isVerified() {
      return request.auth != null && request.auth.token.email_verified == true;
    }

    // Reglas desplegadas en semiotic-ion-508913-r1 (ver firestore.rules completo en el proyecto)
    match /users/{uid} {
      allow get: if isValidId(uid) && isOwner(uid);
      allow list: if false;
      allow create, update, delete: if isVerified() && isValidId(uid) && isOwner(uid);
    }

    match /leaderboard/{uid} {
      allow get: if request.auth != null && isValidId(uid)
        && (isOwner(uid) || (resource != null && resource.data.visibility == 'public'));
      allow list: if request.auth != null && resource.data.visibility == 'public';
      allow create, update: if isVerified() && isValidId(uid) && isOwner(uid)
        && request.resource.data.score is int
        && request.resource.data.score >= 0
        && request.resource.data.score <= 1000000;
      allow delete: if isVerified() && isValidId(uid) && isOwner(uid);
    }
  }
}`;
}

export function generateUnityFcmManager(params: UnityProjectParams = {}): string {
  const pkg = sanitizeIdentifier(params.packageName, 'com.vants.app');
  return `using System;
using Firebase.Messaging;
using UnityEngine;
#if UNITY_ANDROID
using UnityEngine.Android;
#endif

// Paquete objetivo: ${pkg}
// Android 13+: declara <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
// en Assets/Plugins/Android/AndroidManifest.xml y agrega FirebaseMessagingService para segundo plano.
public class FcmManager : MonoBehaviour
{
    public static FcmManager Instance { get; private set; }
    public string CurrentToken { get; private set; }

    public event Action<string> OnTokenReady;

    void Awake()
    {
        if (Instance != null) { Destroy(gameObject); return; }
        Instance = this;
        DontDestroyOnLoad(gameObject);
    }

    public void InitializeMessaging()
    {
        if (AuthManager.Instance == null || !AuthManager.Instance.IsFirebaseReady)
        {
            Debug.LogError("[FCM] Espera a que CheckAndFixDependenciesAsync termine.");
            return;
        }

#if UNITY_ANDROID
        if (!Permission.HasUserAuthorizedPermission("android.permission.POST_NOTIFICATIONS"))
        {
            Permission.RequestUserPermission("android.permission.POST_NOTIFICATIONS");
        }
#endif

        FirebaseMessaging.TokenReceived += HandleTokenReceived;
        FirebaseMessaging.MessageReceived += HandleMessageReceived;
    }

    void OnDestroy()
    {
        FirebaseMessaging.TokenReceived -= HandleTokenReceived;
        FirebaseMessaging.MessageReceived -= HandleMessageReceived;
    }

    void HandleTokenReceived(object sender, TokenReceivedEventArgs token)
    {
        CurrentToken = token.Token;
        Debug.Log($"[FCM] Token recibido: {token.Token}");
        OnTokenReady?.Invoke(token.Token);
        // Envía el token a POST /v1/devices en api.cc.vants.cc con Authorization: Bearer <idToken>
    }

    void HandleMessageReceived(object sender, MessageReceivedEventArgs e)
    {
        Debug.Log($"[FCM] Mensaje recibido de: {e.Message.From}");
        if (e.Message.Notification != null)
        {
            Debug.Log($"[FCM] {e.Message.Notification.Title}: {e.Message.Notification.Body}");
        }
    }
}`;
}

export function generateUnityApiClient(params: UnityProjectParams = {}): string {
  const domain = sanitizeIdentifier(params.apiDomain, 'api.cc.vants.cc');
  return `using System.Text;
using System.Threading.Tasks;
using UnityEngine;
using UnityEngine.Networking;

public class VantsApiClient : MonoBehaviour
{
    private const string BaseUrl = "https://${domain}";

    // Nunca envíes el uid en el body: el Worker extrae el uid desde Authorization: Bearer <idToken>
    public async Task<string> SendAuthorizedRequestAsync(string method, string path, string jsonBody = null)
    {
        var idToken = await AuthManager.Instance.GetIdTokenAsync();
        if (string.IsNullOrEmpty(idToken))
        {
            Debug.LogError("[API] No hay sesión activa para firmar la petición.");
            return null;
        }

        using var req = new UnityWebRequest($"{BaseUrl}{path}", method);
        req.downloadHandler = new DownloadHandlerBuffer();
        req.SetRequestHeader("Authorization", $"Bearer {idToken}");
        req.SetRequestHeader("Accept", "application/json");

        if (!string.IsNullOrEmpty(jsonBody))
        {
            req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(jsonBody));
            req.SetRequestHeader("Content-Type", "application/json");
        }

        var op = req.SendWebRequest();
        while (!op.isDone) await Task.Yield();

        if (req.result != UnityWebRequest.Result.Success)
        {
            Debug.LogError($"[API] {method} {path} -> HTTP {req.responseCode}: {req.downloadHandler.text}");
            return null;
        }
        return req.downloadHandler.text;
    }

    public Task<string> SyncAuthAsync() =>
        SendAuthorizedRequestAsync("POST", "/v1/auth/sync", "{}");

    public Task<string> SubmitScoreAsync(int score) =>
        SendAuthorizedRequestAsync("POST", "/v1/score", $"{{\\"score\\":{score}}}");

    public Task<string> RegisterDeviceTokenAsync(string token, string platform) =>
        SendAuthorizedRequestAsync("POST", "/v1/devices", $"{{\\"token\\":\\"{token}\\",\\"platform\\":\\"{platform}\\"}}");
}`;
}

export function generateCloudflareD1Schema(): string {
  return `-- Migración inicial D1 para api.cc.vants.cc
-- Ejecutar: npx wrangler d1 migrations apply vants-db --remote

CREATE TABLE IF NOT EXISTS users (
  uid          TEXT PRIMARY KEY,
  display_name TEXT,
  created_at   INTEGER NOT NULL,
  last_login   INTEGER NOT NULL,
  progress     TEXT
);

CREATE TABLE IF NOT EXISTS scores (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  uid        TEXT NOT NULL REFERENCES users(uid),
  score      INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_scores_score ON scores(score DESC);

CREATE TABLE IF NOT EXISTS devices (
  uid        TEXT NOT NULL,
  token      TEXT NOT NULL,
  platform   TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (uid, token)
);`;
}

export function generateCloudflareWranglerToml(params: UnityProjectParams = {}): string {
  const projectId = sanitizeProjectId(params.projectId || 'semiotic-ion-508913-r1');
  const domain = sanitizeIdentifier(params.apiDomain, 'api.cc.vants.cc');

  return `name = "vants-game-api"
main = "src/index.ts"
compatibility_date = "2025-05-01"

[vars]
FIREBASE_PROJECT_ID = "${projectId}"

[[routes]]
pattern = "${domain}"
custom_domain = true

[[d1_databases]]
binding = "DB"
database_name = "vants-game-db-prod"
database_id = "REEMPLAZAR_CON_UUID_D1_PROD"

[[kv_namespaces]]
binding = "CACHE"
id = "REEMPLAZAR_CON_ID_KV_PROD"

[env.dev]
name = "vants-game-api-dev"
vars = { FIREBASE_PROJECT_ID = "${projectId}" }

[[env.dev.d1_databases]]
binding = "DB"
database_name = "vants-game-db-dev"
database_id = "REEMPLAZAR_CON_UUID_D1_DEV"

[[env.dev.kv_namespaces]]
binding = "CACHE"
id = "REEMPLAZAR_CON_ID_KV_DEV"`;
}

export function generateCloudflareWorkerCode(params: UnityProjectParams = {}): string {
  const projectId = sanitizeProjectId(params.projectId || 'semiotic-ion-508913-r1');

  return `export interface Env {
  DB: D1Database;
  CACHE: KVNamespace;
  FIREBASE_PROJECT_ID: string;
}

const GOOGLE_JWKS_URL =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const MAX_SCORE = 100_000;
const SCORE_RATE_LIMIT_MAX = 10; // envíos por minuto por uid

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function sanitizeDisplayName(input: unknown): string {
  return String(input ?? "")
    .replace(/[<>]/g, "")
    .trim()
    .slice(0, 32);
}

function decodeBase64Url(segment: string): Uint8Array {
  const padded = segment.replace(/-/g, "+").replace(/_/g, "/")
    + "=".repeat((4 - (segment.length % 4)) % 4);
  const raw = atob(padded);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function getGoogleJwks(cache: KVNamespace): Promise<{ keys: JsonWebKey[] }> {
  const cached = await cache.get("firebase:jwks", "json");
  if (cached) return cached as { keys: JsonWebKey[] };

  const res = await fetch(GOOGLE_JWKS_URL);
  if (!res.ok) throw new Error("No se pudieron obtener las claves públicas de Firebase.");
  const jwks = (await res.json()) as { keys: JsonWebKey[] };
  await cache.put("firebase:jwks", JSON.stringify(jwks), { expirationTtl: 3600 });
  return jwks;
}

async function verifyFirebaseToken(request: Request, env: Env): Promise<{ uid: string } | null> {
  const authHeader = request.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split(".");
  if (parts.length !== 3) return null;

  try {
    const header = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[0]))) as {
      alg?: string;
      kid?: string;
    };
    const payload = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[1]))) as {
      iss?: string;
      aud?: string;
      sub?: string;
      exp?: number;
    };

    const projectId = env.FIREBASE_PROJECT_ID || "${projectId}";
    const now = Math.floor(Date.now() / 1000);
    if (header.alg !== "RS256" || !header.kid) return null;
    if (payload.iss !== \`https://securetoken.google.com/\${projectId}\`) return null;
    if (payload.aud !== projectId) return null;
    if (!payload.sub || !payload.exp || payload.exp <= now) return null;

    const jwks = await getGoogleJwks(env.CACHE);
    const jwk = jwks.keys.find((k) => (k as JsonWebKey & { kid?: string }).kid === header.kid);
    if (!jwk) return null;

    const key = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      key,
      decodeBase64Url(parts[2]),
      new TextEncoder().encode(\`\${parts[0]}.\${parts[1]}\`)
    );
    return valid ? { uid: payload.sub } : null;
  } catch {
    return null;
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const auth = await verifyFirebaseToken(request, env);
    if (!auth) return json({ error: "Token de Firebase ausente, inválido o expirado." }, 401);

    const { uid } = auth;
    const now = Date.now();

    if (request.method === "POST" && url.pathname === "/v1/auth/sync") {
      await env.DB.prepare(
        \`INSERT INTO users (uid, display_name, created_at, last_login, progress)
         VALUES (?1, ?2, ?3, ?3, ?4)
         ON CONFLICT(uid) DO UPDATE SET last_login = excluded.last_login\`
      )
        .bind(uid, "Jugador", now, "{}")
        .run();
      return json({ ok: true, uid, syncedAt: now });
    }

    if (request.method === "GET" && url.pathname === "/v1/profile") {
      const row = await env.DB.prepare(
        "SELECT uid, display_name, created_at, last_login, progress FROM users WHERE uid = ?1"
      )
        .bind(uid)
        .first();
      if (!row) return json({ error: "Perfil no sincronizado." }, 404);
      return json(row);
    }

    if (request.method === "PUT" && url.pathname === "/v1/profile") {
      const body = (await request.json().catch(() => ({}))) as {
        displayName?: string;
        progress?: Record<string, unknown>;
      };
      const cleanName = sanitizeDisplayName(body.displayName);
      const progressJson = JSON.stringify(body.progress ?? {});
      await env.DB.prepare(
        "UPDATE users SET display_name = ?1, progress = ?2, last_login = ?3 WHERE uid = ?4"
      )
        .bind(cleanName || "Jugador", progressJson, now, uid)
        .run();
      return json({ ok: true, uid, displayName: cleanName || "Jugador" });
    }

    if (request.method === "POST" && url.pathname === "/v1/score") {
      const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
      const rateKey = \`rl:score:\${uid}:\${ip}:\${Math.floor(now / 60000)}\`;
      const count = Number((await env.CACHE.get(rateKey)) ?? "0");
      if (count >= SCORE_RATE_LIMIT_MAX) {
        return json({ error: "Límite de envío de puntajes superado. Intenta en 1 minuto." }, 429);
      }

      const body = (await request.json().catch(() => ({}))) as { score?: number };
      const score = Number(body.score);
      if (!Number.isInteger(score) || score < 0 || score > MAX_SCORE) {
        return json({ error: \`Puntaje fuera de rango permitido (0–\${MAX_SCORE}).\` }, 400);
      }

      await env.CACHE.put(rateKey, String(count + 1), { expirationTtl: 65 });
      await env.DB.prepare("INSERT INTO scores (uid, score, created_at) VALUES (?1, ?2, ?3)")
        .bind(uid, score, now)
        .run();
      return json({ ok: true, uid, score, createdAt: now }, 201);
    }

    if (request.method === "GET" && url.pathname === "/v1/leaderboard") {
      const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 50), 1), 100);
      const cacheKey = \`leaderboard:top:\${limit}\`;
      const cached = await env.CACHE.get(cacheKey, "json");
      if (cached) return json({ source: "kv-cache", entries: cached });

      const { results } = await env.DB.prepare(
        \`SELECT s.uid, COALESCE(u.display_name, 'Jugador') AS display_name, MAX(s.score) AS best_score
         FROM scores s
         LEFT JOIN users u ON u.uid = s.uid
         GROUP BY s.uid
         ORDER BY best_score DESC
         LIMIT ?1\`
      )
        .bind(limit)
        .all();

      await env.CACHE.put(cacheKey, JSON.stringify(results), { expirationTtl: 60 });
      return json({ source: "d1-origin", entries: results });
    }

    if (request.method === "POST" && url.pathname === "/v1/devices") {
      const body = (await request.json().catch(() => ({}))) as {
        token?: string;
        platform?: string;
      };
      const fcmToken = String(body.token ?? "").trim();
      const platform = body.platform === "ios" ? "ios" : "android";
      if (fcmToken.length < 16) {
        return json({ error: "Token FCM inválido." }, 400);
      }

      await env.DB.prepare(
        \`INSERT INTO devices (uid, token, platform, updated_at)
         VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(uid, token) DO UPDATE SET platform = excluded.platform, updated_at = excluded.updated_at\`
      )
        .bind(uid, fcmToken, platform, now)
        .run();
      return json({ ok: true, uid, platform, updatedAt: now });
    }

    return json({ error: "Ruta no encontrada." }, 404);
  },
};`;
}
