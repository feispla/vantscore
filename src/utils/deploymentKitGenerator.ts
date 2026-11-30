import { sanitizeProjectId } from './sdkGenerator';
import { sanitizeIdentifier } from './mobileSdkGenerator';
import {
  generateCloudflareD1Schema,
  generateCloudflareWorkerCode,
  generateUnityApiClient,
  generateUnityAuthManager,
  generateUnityFcmManager,
  generateUnityFirestoreManager,
  generateUnityFirestoreRules,
  type UnityProjectParams,
} from './unityCodeGenerator';
import type { ZipFileEntry } from './zipBuilder';

export function generateAndroidManifestXml(params: UnityProjectParams = {}): string {
  const pkg = sanitizeIdentifier(params.packageName, 'com.vants.app');

  return `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="${pkg}">

    <!-- Requerido en Android 13+ (API 33+) para mostrar notificaciones push -->
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.INTERNET" />

    <application>
        <!-- Canal predeterminado para notificaciones de Firebase Cloud Messaging -->
        <meta-data
            android:name="com.google.firebase.messaging.default_notification_channel_id"
            android:value="vants_general" />

        <!-- Servicio nativo para recibir notificaciones FCM con la app en segundo plano o cerrada -->
        <service
            android:name="${pkg}.messaging.VantsFirebaseMessagingService"
            android:exported="false">
            <intent-filter>
                <action android:name="com.google.firebase.MESSAGING_EVENT" />
            </intent-filter>
        </service>
    </application>
</manifest>`;
}

export function generateAndroidMessagingServiceJava(params: UnityProjectParams = {}): string {
  const pkg = sanitizeIdentifier(params.packageName, 'com.vants.app');

  return `package ${pkg}.messaging;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;
import android.util.Log;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

/**
 * Colocar en: Assets/Plugins/Android/VantsFirebaseMessagingService.java
 * Permite mostrar notificaciones push cuando la app Unity está cerrada o en segundo plano.
 */
public class VantsFirebaseMessagingService extends FirebaseMessagingService {
    private static final String TAG = "VantsFCM";
    private static final String CHANNEL_ID = "vants_general";
    private static final String CHANNEL_NAME = "Notificaciones de Vants";

    @Override
    public void onNewToken(@NonNull String token) {
        super.onNewToken(token);
        Log.d(TAG, "Nuevo token FCM registrado en segundo plano: " + token);
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);

        String title = "Vants";
        String body = "Tienes una nueva notificación.";

        if (remoteMessage.getNotification() != null) {
            if (remoteMessage.getNotification().getTitle() != null) {
                title = remoteMessage.getNotification().getTitle();
            }
            if (remoteMessage.getNotification().getBody() != null) {
                body = remoteMessage.getNotification().getBody();
            }
        } else if (remoteMessage.getData().containsKey("title")) {
            title = remoteMessage.getData().get("title");
            body = remoteMessage.getData().getOrDefault("body", body);
        }

        showSystemNotification(title, body);
    }

    private void showSystemNotification(String title, String body) {
        NotificationManager manager =
                (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (manager == null) return;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    CHANNEL_NAME,
                    NotificationManager.IMPORTANCE_HIGH
            );
            manager.createNotificationChannel(channel);
        }

        Intent launchIntent = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent pendingIntent = null;
        if (launchIntent != null) {
            launchIntent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                    ? PendingIntent.FLAG_ONE_SHOT | PendingIntent.FLAG_IMMUTABLE
                    : PendingIntent.FLAG_ONE_SHOT;
            pendingIntent = PendingIntent.getActivity(this, 0, launchIntent, flags);
        }

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(getApplicationInfo().icon)
                .setContentTitle(title)
                .setContentText(body)
                .setAutoCancel(true)
                .setPriority(NotificationCompat.PRIORITY_HIGH);

        if (pendingIntent != null) {
            builder.setContentIntent(pendingIntent);
        }

        manager.notify((int) (System.currentTimeMillis() & 0x7fffffff), builder.build());
    }
}`;
}

export function generateUnityBootstrapCs(params: UnityProjectParams = {}): string {
  const webClientId =
    params.webOAuthClientId?.trim() ||
    '238603325169-gsr0mvn1pqqa90bpdobaomqccva8ehb6.apps.googleusercontent.com';

  return `using System.Collections.Generic;
using Firebase.Auth;
using UnityEngine;

/// <summary>
/// Coloca este script junto a AuthManager, FirestoreManager, FcmManager y VantsApiClient
/// en un GameObject persistente ("VantsServices") de tu primera escena.
/// Web Client ID (tipo 3) para Google Sign-In Android: ${webClientId}
/// </summary>
public class VantsBootstrap : MonoBehaviour
{
    [SerializeField] private VantsApiClient apiClient;
    [SerializeField] private bool autoSignInAnonymously = true;

    void Start()
    {
        if (AuthManager.Instance == null)
        {
            Debug.LogError("[Bootstrap] Agrega AuthManager a la escena inicial.");
            return;
        }

        AuthManager.Instance.OnSignedIn += HandleSignedIn;
        AuthManager.Instance.OnSignedOut += HandleSignedOut;

        if (FcmManager.Instance != null)
        {
            FcmManager.Instance.OnTokenReady += HandleFcmTokenReady;
        }

        if (autoSignInAnonymously && !AuthManager.Instance.IsSignedIn)
        {
            Invoke(nameof(TryInitialAnonymousSignIn), 0.75f);
        }
    }

    async void TryInitialAnonymousSignIn()
    {
        if (AuthManager.Instance.IsFirebaseReady && !AuthManager.Instance.IsSignedIn)
        {
            await AuthManager.Instance.SignInAnonymously();
        }
    }

    async void HandleSignedIn(FirebaseUser user)
    {
        Debug.Log($"[Bootstrap] Sesión lista para uid: {user.UserId}");

        // 1. Sincroniza el usuario con Cloudflare D1 (POST /v1/auth/sync)
        if (apiClient != null)
        {
            await apiClient.SyncAuthAsync();
        }

        // 2. Asegura documento inicial en Firestore (users/{uid})
        if (FirestoreManager.Instance != null)
        {
            await FirestoreManager.Instance.SaveUserProfileAsync(
                string.IsNullOrEmpty(user.DisplayName) ? "Jugador Vants" : user.DisplayName
            );
        }

        // 3. Inicializa FCM solo después de confirmar DependencyStatus.Available
        if (FcmManager.Instance != null)
        {
            FcmManager.Instance.InitializeMessaging();
        }
    }

    async void HandleFcmTokenReady(string fcmToken)
    {
        if (apiClient == null || string.IsNullOrEmpty(fcmToken)) return;

#if UNITY_IOS
        const string platform = "ios";
#else
        const string platform = "android";
#endif
        await apiClient.RegisterDeviceTokenAsync(fcmToken, platform);
    }

    void HandleSignedOut()
    {
        Debug.Log("[Bootstrap] Usuario cerró sesión.");
    }

    void OnDestroy()
    {
        if (AuthManager.Instance != null)
        {
            AuthManager.Instance.OnSignedIn -= HandleSignedIn;
            AuthManager.Instance.OnSignedOut -= HandleSignedOut;
        }
        if (FcmManager.Instance != null)
        {
            FcmManager.Instance.OnTokenReady -= HandleFcmTokenReady;
        }
    }
}`;
}

export function generateIosPostProcessBuildCs(params: UnityProjectParams = {}): string {
  const reversedClientId = sanitizeIdentifier(
    params.reversedClientId,
    'com.googleusercontent.apps.238603325169-54jupv0ba877epkevak76a66vnid3gqv'
  );

  return `#if UNITY_IOS && UNITY_EDITOR
using System.IO;
using UnityEditor;
using UnityEditor.Callbacks;
using UnityEditor.iOS.Xcode;

/// <summary>
/// Colocar en: Assets/Editor/IosPostProcessBuild.cs
/// Configura automáticamente Info.plist y Push Notifications cada vez que Unity exporta a Xcode.
/// </summary>
public static class IosPostProcessBuild
{
    private const string ReversedClientId = "${reversedClientId}";

    [PostProcessBuild(999)]
    public static void OnPostProcessBuild(BuildTarget target, string pathToBuiltProject)
    {
        if (target != BuildTarget.iOS) return;

        // 1. Inyecta CFBundleURLTypes (Google Sign-In) y UIBackgroundModes (FCM remoto) en Info.plist
        var plistPath = Path.Combine(pathToBuiltProject, "Info.plist");
        var plist = new PlistDocument();
        plist.ReadFromFile(plistPath);

        var root = plist.root;
        var bgModes = root["UIBackgroundModes"]?.AsArray() ?? root.CreateArray("UIBackgroundModes");
        bgModes.AddString("remote-notification");

        var urlTypes = root["CFBundleURLTypes"]?.AsArray() ?? root.CreateArray("CFBundleURLTypes");
        var urlDict = urlTypes.AddDict();
        urlDict.SetString("CFBundleTypeRole", "Editor");
        var schemes = urlDict.CreateArray("CFBundleURLSchemes");
        schemes.AddString(ReversedClientId);

        plist.WriteToFile(plistPath);

        // 2. Habilita la capacidad Push Notifications en el proyecto de Xcode
        var pbxPath = PBXProject.GetPBXProjectPath(pathToBuiltProject);
        var capManager = new ProjectCapabilityManager(pbxPath, "Unity-iPhone.entitlements", "Unity-iPhone");
        capManager.AddPushNotifications(false);
        capManager.WriteToFile();
    }
}
#endif`;
}

export function generateFirebaseCliCommands(projectId = 'semiotic-ion-508913-r1'): string {
  const cleanProject = sanitizeProjectId(projectId);
  return `# 1. Obtener SHA-1 y SHA-256 del keystore de Android (para Firebase Console -> app Android)
keytool -list -v -keystore ~/.android/debug.keystore -alias androiddebugkey -storepass android -keypass android

# Para el keystore de producción (Play Store / release):
keytool -list -v -keystore /ruta/a/tu-release.keystore -alias tu-alias

# 2. Desplegar firestore.rules al proyecto ${cleanProject}
npx firebase-tools login
npx firebase-tools use ${cleanProject}
npx firebase-tools deploy --only firestore:rules`;
}

export function generateConfiguredWranglerToml(params: UnityProjectParams = {}): string {
  const projectId = sanitizeProjectId(params.projectId || 'semiotic-ion-508913-r1');
  const domain = sanitizeIdentifier(params.apiDomain, 'api.cc.vants.cc');
  const d1ProdId = params.wranglerIds?.d1ProdId?.trim() || 'REEMPLAZAR_CON_UUID_D1_PROD';
  const d1DevId = params.wranglerIds?.d1DevId?.trim() || 'REEMPLAZAR_CON_UUID_D1_DEV';
  const kvProdId = params.wranglerIds?.kvProdId?.trim() || 'REEMPLAZAR_CON_ID_KV_PROD';
  const kvDevId = params.wranglerIds?.kvDevId?.trim() || 'REEMPLAZAR_CON_ID_KV_DEV';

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
database_id = "${d1ProdId}"

[[kv_namespaces]]
binding = "CACHE"
id = "${kvProdId}"

[env.dev]
name = "vants-game-api-dev"
vars = { FIREBASE_PROJECT_ID = "${projectId}" }

[[env.dev.d1_databases]]
binding = "DB"
database_name = "vants-game-db-dev"
database_id = "${d1DevId}"

[[env.dev.kv_namespaces]]
binding = "CACHE"
id = "${kvDevId}"`;
}

export function generateCloudflarePackageJson(): string {
  return `{
  "name": "vants-game-api",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "wrangler dev --env dev",
    "typecheck": "tsc --noEmit",
    "migrate:dev": "wrangler d1 migrations apply vants-game-db-dev --env dev --remote",
    "migrate:prod": "wrangler d1 migrations apply vants-game-db-prod --remote",
    "deploy:dev": "wrangler deploy --env dev",
    "deploy:prod": "wrangler deploy"
  },
  "devDependencies": {
    "@cloudflare/workers-types": "^4.20250501.0",
    "typescript": "^5.8.3",
    "wrangler": "^4.14.0"
  }
}`;
}

export function generateCloudflareTsConfig(): string {
  return `{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "noEmit": true,
    "types": ["@cloudflare/workers-types"]
  },
  "include": ["src/**/*.ts"]
}`;
}

export function generateCloudflareGithubWorkflow(): string {
  return `name: Deploy Vants Worker API

on:
  push:
    branches:
      - main
      - develop

jobs:
  deploy:
    runs-on: ubuntu-latest
    permissions:
      contents: read
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: "22"
          cache: "npm"

      - name: Install dependencies & typecheck
        run: |
          npm ci
          npm run typecheck

      - name: Apply D1 migrations & deploy (Production - main)
        if: github.ref == 'refs/heads/main'
        uses: cloudflare/wrangler-action@v3
        with:
          apiToken: \${{ secrets.CLOUDFLARE_API_TOKEN }}
          accountId: \${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
          command: |
            d1 migrations apply vants-game-db-prod --remote
            deploy

      - name: Apply D1 migrations & deploy (Dev - develop)
        if: github.ref == 'refs/heads/develop'
        uses: cloudflare/wrangler-action@v3
        with:
          apiToken: \${{ secrets.CLOUDFLARE_API_TOKEN }}
          accountId: \${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
          command: |
            d1 migrations apply vants-game-db-dev --env dev --remote
            deploy --env dev`;
}

export function generateCloudflareSetupScript(): string {
  return `#!/usr/bin/env bash
set -euo pipefail

# 1. Inicia sesión en tu cuenta de Cloudflare (zona vants.cc)
npx wrangler login

# 2. Crea bases de datos D1 (copia los database_id resultantes en wrangler.toml)
npx wrangler d1 create vants-game-db-prod
npx wrangler d1 create vants-game-db-dev

# 3. Crea namespaces KV (copia los id resultantes en wrangler.toml)
npx wrangler kv namespace create CACHE
npx wrangler kv namespace create CACHE --env dev

# 4. Una vez pegados los IDs en wrangler.toml, aplica migraciones y despliega:
# npm run migrate:dev && npm run deploy:dev
# npm run migrate:prod && npm run deploy:prod

# 5. Para secretos futuros (APNs / service accounts), usa siempre:
# npx wrangler secret put NOMBRE_DEL_SECRETO`;
}

export function buildUnityZipEntries(params: UnityProjectParams = {}): ZipFileEntry[] {
  const projectId = sanitizeProjectId(params.projectId || 'semiotic-ion-508913-r1');
  const pkg = sanitizeIdentifier(params.packageName, 'com.vants.app');

  return [
    { path: 'Assets/Scripts/AuthManager.cs', content: generateUnityAuthManager(params) },
    { path: 'Assets/Scripts/FirestoreManager.cs', content: generateUnityFirestoreManager() },
    { path: 'Assets/Scripts/FcmManager.cs', content: generateUnityFcmManager(params) },
    { path: 'Assets/Scripts/VantsApiClient.cs', content: generateUnityApiClient(params) },
    { path: 'Assets/Scripts/VantsBootstrap.cs', content: generateUnityBootstrapCs(params) },
    { path: 'Assets/Editor/IosPostProcessBuild.cs', content: generateIosPostProcessBuildCs(params) },
    { path: 'Assets/Plugins/Android/AndroidManifest.xml', content: generateAndroidManifestXml(params) },
    {
      path: 'Assets/Plugins/Android/VantsFirebaseMessagingService.java',
      content: generateAndroidMessagingServiceJava(params),
    },
    { path: 'firebase/firestore.rules', content: generateUnityFirestoreRules() },
    {
      path: 'README-UNITY-SETUP.md',
      content: `# Kit de integración Unity + Firebase (${pkg})

Proyecto Firebase: \`${projectId}\`

## Pasos rápidos
1. Copia \`google-services.json\` y \`GoogleService-Info.plist\` a la raíz de \`Assets/\`.
2. Copia las carpetas \`Assets/Scripts\`, \`Assets/Editor\` y \`Assets/Plugins\` de este paquete en tu proyecto Unity.
3. Importa FirebaseAuth, FirebaseFirestore y FirebaseMessaging del Firebase Unity SDK.
4. Ejecuta External Dependency Manager -> Android Resolver -> Force Resolve.
5. Coloca AuthManager, FirestoreManager, FcmManager, VantsApiClient y VantsBootstrap en un GameObject de tu escena inicial.
6. Despliega \`firebase/firestore.rules\` con:
\`\`\`bash
${generateFirebaseCliCommands(projectId)}
\`\`\`
`,
    },
  ];
}

export function buildCloudflareZipEntries(params: UnityProjectParams = {}): ZipFileEntry[] {
  const projectId = sanitizeProjectId(params.projectId || 'semiotic-ion-508913-r1');
  const domain = sanitizeIdentifier(params.apiDomain, 'api.cc.vants.cc');

  return [
    { path: 'src/index.ts', content: generateCloudflareWorkerCode(params) },
    { path: 'migrations/0001_init.sql', content: generateCloudflareD1Schema() },
    { path: 'wrangler.toml', content: generateConfiguredWranglerToml(params) },
    { path: 'package.json', content: generateCloudflarePackageJson() },
    { path: 'tsconfig.json', content: generateCloudflareTsConfig() },
    { path: '.github/workflows/deploy-worker.yml', content: generateCloudflareGithubWorkflow() },
    { path: 'scripts/setup-cloudflare.sh', content: generateCloudflareSetupScript() },
    {
      path: 'README-CLOUDFLARE.md',
      content: `# Vants Game API — Cloudflare Workers (${domain})

Autenticación: Firebase ID Token RS256 para el proyecto \`${projectId}\`.

## Despliegue inicial
1. Ejecuta \`npm install\` y corre \`bash scripts/setup-cloudflare.sh\`.
2. Pega los IDs de D1 y KV generados en \`wrangler.toml\`.
3. Aplica migraciones y despliega:
   - \`npm run migrate:prod && npm run deploy:prod\`
4. Para CI/CD en GitHub Actions, agrega los secretos \`CLOUDFLARE_API_TOKEN\` y \`CLOUDFLARE_ACCOUNT_ID\` en Settings -> Secrets and variables -> Actions.
`,
    },
  ];
}
