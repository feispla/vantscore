import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  maskApiKey,
  parseGoogleServiceInfoPlist,
  parseGoogleServicesJson,
  validateMobileConfigPair,
} from './firebaseConfigParser';
import {
  generateAndroidAiCode,
  generateIosAiCode,
  getAndroidGradleSnippet,
  getIosInstallSnippet,
  getMobileSuggestedFilename,
} from './mobileSdkGenerator';
import {
  generateCloudflareD1Schema,
  generateCloudflareWorkerCode,
  generateCloudflareWranglerToml,
  generateUnityAuthManager,
  generateUnityFirestoreRules,
} from './unityCodeGenerator';
import {
  createInitialWorkerSimState,
  runWorkerSimulation,
} from './workerSimulator';
import { buildZipBytes, computeCrc32 } from './zipBuilder';
import {
  buildCloudflareZipEntries,
  buildUnityZipEntries,
  generateAndroidManifestXml,
  generateAndroidMessagingServiceJava,
  generateCloudflareGithubWorkflow,
  generateConfiguredWranglerToml,
  generateIosPostProcessBuildCs,
  generateUnityBootstrapCs,
} from './deploymentKitGenerator';

test('parses real attached google-services.json and GoogleService-Info.plist and validates cross-platform parity', () => {
  const androidRaw = fs.readFileSync(
    path.resolve(process.cwd(), 'public/assets/aistudio/google-services_4800a044.json'),
    'utf8'
  );
  const iosRaw = fs.readFileSync(
    path.resolve(process.cwd(), 'public/assets/aistudio/GoogleService-Info_eb81ecb8.plist'),
    'utf8'
  );

  const android = parseGoogleServicesJson(androidRaw, 'google-services.json');
  const ios = parseGoogleServiceInfoPlist(iosRaw, 'GoogleService-Info.plist');

  assert.equal(android.projectId, 'semiotic-ion-508913-r1');
  assert.equal(android.projectNumber, '238603325169');
  assert.equal(android.packageName, 'com.vants.app');
  assert.match(android.webOAuthClientId, /238603325169-.*\.apps\.googleusercontent\.com/);
  assert.match(android.maskedApiKey, /^AIzaSy•+/);

  assert.equal(ios.projectId, 'semiotic-ion-508913-r1');
  assert.equal(ios.gcmSenderId, '238603325169');
  assert.equal(ios.bundleId, 'com.vants.app');
  assert.equal(ios.isSignInEnabled, true);
  assert.match(ios.reversedClientId, /^com\.googleusercontent\.apps\.238603325169-/);

  const parity = validateMobileConfigPair(android, ios);
  assert.equal(parity.projectMatch, true);
  assert.equal(parity.bucketMatch, true);
  assert.equal(parity.senderMatch, true);
  assert.equal(parity.appIdParity, true);
  assert.equal(parity.issues.length, 0);
  assert.equal(maskApiKey('AIzaSyTest1234567890'), 'AIzaSy••••••7890');
});

test('generates accurate Android (Kotlin/Java/Gradle) and iOS (Swift/SPM) Firebase AI Logic snippets', () => {
  const gradleKts = getAndroidGradleSnippet('kts', 'com.vants.app');
  assert.match(gradleKts.code, /applicationId = "com\.vants\.app"/);
  assert.match(gradleKts.code, /com\.google\.firebase:firebase-ai/);

  const ktStorage = generateAndroidAiCode({
    backend: 'googleai',
    model: 'gemini-2.5-flash',
    pattern: 'storage',
    projectId: 'semiotic-ion-508913-r1',
    packageName: 'com.vants.app',
  });
  assert.match(ktStorage, /package com\.vants\.app\.ai/);
  assert.match(ktStorage, /gs:\/\/semiotic-ion-508913-r1\.firebasestorage\.app/);

  const javaCode = generateAndroidAiCode({
    backend: 'vertexai',
    model: 'gemini-2.5-pro',
    pattern: 'text',
    androidLanguage: 'java',
    packageName: 'com.vants.app',
  });
  assert.match(javaCode, /GenerativeModelFutures\.from/);
  assert.match(javaCode, /GenerativeBackend\.vertexAI/);

  const iosInstall = getIosInstallSnippet({
    bundleId: 'com.vants.app',
    reversedClientId: 'com.googleusercontent.apps.238603325169-test',
  });
  assert.match(iosInstall.spmCode, /FirebaseAILogic/);
  assert.match(iosInstall.infoPlistHint, /com\.googleusercontent\.apps\.238603325169-test/);

  const swiftAppCheck = generateIosAiCode({
    backend: 'googleai',
    model: 'gemini-2.5-flash',
    pattern: 'appcheck',
  });
  assert.match(swiftAppCheck, /AppAttestProvider/);
  assert.equal(getMobileSuggestedFilename('ios', 'text'), 'FirebaseAITextService.swift');
  assert.equal(getMobileSuggestedFilename('android', 'text', 'kotlin'), 'FirebaseAiTextRepository.kt');
});

test('generates Unity C# scripts (SDK 8.x vs 7.x), Firestore rules, and Cloudflare Worker artifacts', () => {
  const authV8 = generateUnityAuthManager({ sdkVersion: '8.x' });
  const authV7 = generateUnityAuthManager({ sdkVersion: '7.x' });
  assert.match(authV8, /var user = result\.User;/);
  assert.match(authV7, /var user = result;/);
  assert.match(authV8, /CheckAndFixDependenciesAsync/);

  const rules = generateUnityFirestoreRules();
  assert.match(rules, /request\.auth != null && request\.auth\.uid == uid/);

  const d1 = generateCloudflareD1Schema();
  assert.match(d1, /CREATE TABLE IF NOT EXISTS users/);
  assert.match(d1, /CREATE TABLE IF NOT EXISTS scores/);
  assert.match(d1, /CREATE TABLE IF NOT EXISTS devices/);

  const wrangler = generateCloudflareWranglerToml({
    projectId: 'semiotic-ion-508913-r1',
    apiDomain: 'api.cc.vants.cc',
  });
  assert.match(wrangler, /pattern = "api\.cc\.vants\.cc"/);
  assert.match(wrangler, /FIREBASE_PROJECT_ID = "semiotic-ion-508913-r1"/);

  const worker = generateCloudflareWorkerCode({ projectId: 'semiotic-ion-508913-r1' });
  assert.match(worker, /securetoken\.google\.com/);
  assert.match(worker, /RSASSA-PKCS1-v1_5/);
});

test('Cloudflare Worker simulator enforces 401 auth, anti-cheat score range, rate limiting, and KV leaderboard cache', () => {
  let state = createInitialWorkerSimState();

  // Missing and expired tokens -> 401
  const missingRes = runWorkerSimulation(state, {
    method: 'GET',
    path: '/v1/profile',
    authState: 'missing',
  });
  assert.equal(missingRes.status, 401);

  const expiredRes = runWorkerSimulation(state, {
    method: 'GET',
    path: '/v1/profile',
    authState: 'expired',
  });
  assert.equal(expiredRes.status, 401);

  // Invalid score -> 400
  const cheatRes = runWorkerSimulation(state, {
    method: 'POST',
    path: '/v1/score',
    authState: 'uid_vants_1',
    body: { score: 9999999 },
  });
  assert.equal(cheatRes.status, 400);

  // Valid scores up to rate limit (3), 4th -> 429
  for (let i = 0; i < 3; i++) {
    const okScore = runWorkerSimulation(state, {
      method: 'POST',
      path: '/v1/score',
      authState: 'uid_vants_1',
      body: { score: 15000 + i * 100 },
    });
    assert.equal(okScore.status, 201);
    state = okScore.nextState;
  }
  const limited = runWorkerSimulation(state, {
    method: 'POST',
    path: '/v1/score',
    authState: 'uid_vants_1',
    body: { score: 16000 },
  });
  assert.equal(limited.status, 429);

  // Leaderboard first fetch hits D1, second fetch hits KV cache
  const lb1 = runWorkerSimulation(state, {
    method: 'GET',
    path: '/v1/leaderboard?limit=50',
    authState: 'uid_vants_1',
  });
  assert.equal(lb1.status, 200);
  assert.equal(lb1.source, 'd1-origin');
  state = lb1.nextState;

  const lb2 = runWorkerSimulation(state, {
    method: 'GET',
    path: '/v1/leaderboard?limit=50',
    authState: 'uid_vants_1',
  });
  assert.equal(lb2.status, 200);
  assert.equal(lb2.source, 'kv-cache');

  // Register FCM device
  const devRes = runWorkerSimulation(state, {
    method: 'POST',
    path: '/v1/devices',
    authState: 'uid_vants_2',
    body: { token: 'fcm_device_token_ios_1234567890', platform: 'ios' },
  });
  assert.equal(devRes.status, 200);
  assert.equal(devRes.nextState.devices.length, 1);
  assert.equal(devRes.nextState.devices[0].uid, 'uid_vants_2');
});

test('generates missing Unity native Android/iOS plugins, bootstrap, and live Cloudflare CI/CD configs', () => {
  const manifest = generateAndroidManifestXml({ packageName: 'com.vants.app' });
  assert.match(manifest, /android\.permission\.POST_NOTIFICATIONS/);
  assert.match(manifest, /com\.vants\.app\.messaging\.VantsFirebaseMessagingService/);

  const fcmJava = generateAndroidMessagingServiceJava({ packageName: 'com.vants.app' });
  assert.match(fcmJava, /extends FirebaseMessagingService/);
  assert.match(fcmJava, /NotificationChannel/);

  const bootstrap = generateUnityBootstrapCs({
    webOAuthClientId: '238603325169-test.apps.googleusercontent.com',
  });
  assert.match(bootstrap, /SyncAuthAsync/);
  assert.match(bootstrap, /RegisterDeviceTokenAsync/);
  assert.match(bootstrap, /238603325169-test\.apps\.googleusercontent\.com/);

  const iosPost = generateIosPostProcessBuildCs({
    reversedClientId: 'com.googleusercontent.apps.238603325169-abc',
  });
  assert.match(iosPost, /CFBundleURLTypes/);
  assert.match(iosPost, /com\.googleusercontent\.apps\.238603325169-abc/);

  const wrangler = generateConfiguredWranglerToml({
    projectId: 'semiotic-ion-508913-r1',
    wranglerIds: {
      d1ProdId: 'd1-prod-uuid-123',
      d1DevId: 'd1-dev-uuid-456',
      kvProdId: 'kv-prod-id-789',
      kvDevId: 'kv-dev-id-000',
    },
  });
  assert.match(wrangler, /database_id = "d1-prod-uuid-123"/);
  assert.match(wrangler, /id = "kv-prod-id-789"/);
  assert.match(wrangler, /database_id = "d1-dev-uuid-456"/);
  assert.match(wrangler, /id = "kv-dev-id-000"/);

  const workflow = generateCloudflareGithubWorkflow();
  assert.match(workflow, /cloudflare\/wrangler-action@v3/);
  assert.match(workflow, /CLOUDFLARE_API_TOKEN/);
});

test('buildZipBytes produces valid PKZIP binaries for Unity and Cloudflare deployment kits', () => {
  // Standard CRC32 check vector: "123456789" -> 0xCBF43926
  const checkVec = new TextEncoder().encode('123456789');
  assert.equal(computeCrc32(checkVec), 0xcbf43926);

  const unityFiles = buildUnityZipEntries({
    projectId: 'semiotic-ion-508913-r1',
    packageName: 'com.vants.app',
  });
  assert.equal(unityFiles.length, 10);
  const unityZip = buildZipBytes(unityFiles);
  const view = new DataView(unityZip.buffer, unityZip.byteOffset, unityZip.byteLength);
  // Local file header PK\x03\x04
  assert.equal(view.getUint32(0, true), 0x04034b50);
  // End of central directory PK\x05\x06 at end - 22
  assert.equal(view.getUint32(unityZip.length - 22, true), 0x06054b50);
  assert.equal(view.getUint16(unityZip.length - 12, true), unityFiles.length);

  const workerFiles = buildCloudflareZipEntries({ projectId: 'semiotic-ion-508913-r1' });
  assert.equal(workerFiles.length, 8);
  const workerZip = buildZipBytes(workerFiles);
  const wView = new DataView(workerZip.buffer, workerZip.byteOffset, workerZip.byteLength);
  assert.equal(wView.getUint32(workerZip.length - 22, true), 0x06054b50);
  assert.equal(wView.getUint16(workerZip.length - 12, true), workerFiles.length);
});
