export interface ParsedAndroidConfig {
  sourceFilename: string;
  projectId: string;
  projectNumber: string;
  storageBucket: string;
  packageName: string;
  androidAppId: string;
  oauthClientCount: number;
  webOAuthClientId: string;
  maskedApiKey: string;
  hasIosCompanionOAuth: boolean;
}

export interface ParsedIosConfig {
  sourceFilename: string;
  projectId: string;
  gcmSenderId: string;
  storageBucket: string;
  bundleId: string;
  iosAppId: string;
  reversedClientId: string;
  isSignInEnabled: boolean;
  isAnalyticsEnabled: boolean;
  maskedApiKey: string;
}

export interface MobileConfigParityReport {
  projectMatch: boolean;
  bucketMatch: boolean;
  senderMatch: boolean;
  appIdParity: boolean;
  issues: string[];
  checks: Array<{ id: string; label: string; ok: boolean; detail: string }>;
}

export function maskApiKey(rawKey?: string): string {
  const trimmed = (rawKey ?? '').trim();
  if (!trimmed) return 'No detectada';
  if (trimmed.length <= 10) return '••••••••';
  return `${trimmed.slice(0, 6)}••••••${trimmed.slice(-4)}`;
}

export function parseGoogleServicesJson(
  rawText: string,
  sourceFilename = 'google-services.json'
): ParsedAndroidConfig {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    throw new Error('El archivo google-services.json no contiene un JSON válido.');
  }

  const projectInfo = (data.project_info ?? {}) as Record<string, unknown>;
  const projectId = String(projectInfo.project_id ?? '').trim();
  const projectNumber = String(projectInfo.project_number ?? '').trim();
  const storageBucket = String(projectInfo.storage_bucket ?? '').trim();

  if (!projectId) {
    throw new Error('Falta project_info.project_id en google-services.json.');
  }

  const clients = Array.isArray(data.client) ? data.client : [];
  const firstClient = (clients[0] ?? {}) as Record<string, unknown>;
  const clientInfo = (firstClient.client_info ?? {}) as Record<string, unknown>;
  const androidClientInfo = (clientInfo.android_client_info ?? {}) as Record<string, unknown>;

  const packageName = String(androidClientInfo.package_name ?? '').trim();
  const androidAppId = String(clientInfo.mobilesdk_app_id ?? '').trim();

  const apiKeys = Array.isArray(firstClient.api_key) ? firstClient.api_key : [];
  const firstKeyObj = (apiKeys[0] ?? {}) as Record<string, unknown>;
  const rawApiKey = String(firstKeyObj.current_key ?? '').trim();

  const oauthClients = Array.isArray(firstClient.oauth_client) ? firstClient.oauth_client : [];
  const webOAuthEntry = oauthClients.find((entry) => {
    const record = entry as Record<string, unknown>;
    return Number(record.client_type) === 3;
  }) as Record<string, unknown> | undefined;
  const webOAuthClientId = String(webOAuthEntry?.client_id ?? '').trim();

  const services = (firstClient.services ?? {}) as Record<string, unknown>;
  const appInvite = (services.appinvite_service ?? {}) as Record<string, unknown>;
  const otherOauth = Array.isArray(appInvite.other_platform_oauth_client)
    ? appInvite.other_platform_oauth_client
    : [];

  const hasIosCompanionOAuth = otherOauth.some((entry) => {
    const record = entry as Record<string, unknown>;
    return typeof record.ios_info === 'object' && record.ios_info !== null;
  });

  return {
    sourceFilename,
    projectId,
    projectNumber,
    storageBucket: storageBucket || `${projectId}.firebasestorage.app`,
    packageName: packageName || 'com.example.app',
    androidAppId,
    oauthClientCount: oauthClients.length,
    webOAuthClientId,
    maskedApiKey: maskApiKey(rawApiKey),
    hasIosCompanionOAuth,
  };
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

export function parseGoogleServiceInfoPlist(
  rawText: string,
  sourceFilename = 'GoogleService-Info.plist'
): ParsedIosConfig {
  if (!rawText.includes('<plist') || !rawText.includes('<dict>')) {
    throw new Error('El archivo GoogleService-Info.plist no tiene un formato XML plist válido.');
  }

  const values = new Map<string, string | boolean>();
  const entryRegex =
    /<key>\s*([^<]+?)\s*<\/key>\s*(?:<string>([\s\S]*?)<\/string>|<(true|false)\s*\/>|<(true|false)>\s*<\/(?:true|false)>)/gi;

  let match: RegExpExecArray | null;
  while ((match = entryRegex.exec(rawText)) !== null) {
    const key = match[1].trim();
    if (match[2] !== undefined) {
      values.set(key, decodeXmlEntities(match[2].trim()));
    } else if (match[3] !== undefined) {
      values.set(key, match[3].toLowerCase() === 'true');
    } else if (match[4] !== undefined) {
      values.set(key, match[4].toLowerCase() === 'true');
    }
  }

  const projectId = String(values.get('PROJECT_ID') ?? '').trim();
  if (!projectId) {
    throw new Error('Falta la clave PROJECT_ID en GoogleService-Info.plist.');
  }

  const gcmSenderId = String(values.get('GCM_SENDER_ID') ?? '').trim();
  const storageBucket = String(values.get('STORAGE_BUCKET') ?? '').trim();
  const bundleId = String(values.get('BUNDLE_ID') ?? '').trim();
  const iosAppId = String(values.get('GOOGLE_APP_ID') ?? '').trim();
  const reversedClientId = String(values.get('REVERSED_CLIENT_ID') ?? '').trim();
  const rawApiKey = String(values.get('API_KEY') ?? '').trim();

  return {
    sourceFilename,
    projectId,
    gcmSenderId,
    storageBucket: storageBucket || `${projectId}.firebasestorage.app`,
    bundleId: bundleId || 'com.example.app',
    iosAppId,
    reversedClientId,
    isSignInEnabled: values.get('IS_SIGNIN_ENABLED') === true,
    isAnalyticsEnabled: values.get('IS_ANALYTICS_ENABLED') === true,
    maskedApiKey: maskApiKey(rawApiKey),
  };
}

export function validateMobileConfigPair(
  android: ParsedAndroidConfig | null,
  ios: ParsedIosConfig | null
): MobileConfigParityReport {
  const issues: string[] = [];
  const projectMatch = Boolean(android && ios && android.projectId === ios.projectId);
  const bucketMatch = Boolean(android && ios && android.storageBucket === ios.storageBucket);
  const senderMatch = Boolean(android && ios && android.projectNumber === ios.gcmSenderId);
  const appIdParity = Boolean(android && ios && android.packageName === ios.bundleId);

  if (android && ios && !projectMatch) {
    issues.push(
      `Proyecto distinto entre plataformas: Android usa "${android.projectId}" y iOS usa "${ios.projectId}".`
    );
  }
  if (android && ios && !bucketMatch) {
    issues.push(
      `Storage bucket distinto: Android usa "${android.storageBucket}" y iOS usa "${ios.storageBucket}".`
    );
  }
  if (android && ios && !senderMatch) {
    issues.push('El número de proyecto (project_number) no coincide con GCM_SENDER_ID en iOS.');
  }

  const checks: MobileConfigParityReport['checks'] = [
    {
      id: 'project',
      label: 'Mismo proyecto Firebase',
      ok: android && ios ? projectMatch : Boolean(android || ios),
      detail:
        android && ios
          ? projectMatch
            ? `${android.projectId} sincronizado en Android y iOS`
            : `${android.projectId} ≠ ${ios.projectId}`
          : android?.projectId || ios?.projectId || 'Pendiente de cargar archivo',
    },
    {
      id: 'appid',
      label: 'Identificador de aplicación',
      ok: android && ios ? appIdParity : Boolean(android?.packageName || ios?.bundleId),
      detail:
        android && ios
          ? appIdParity
            ? `${android.packageName} en ambas plataformas`
            : `Android: ${android.packageName} / iOS: ${ios.bundleId}`
          : android?.packageName || ios?.bundleId || 'Sin identificador',
    },
    {
      id: 'storage',
      label: 'Bucket de Cloud Storage (gs://)',
      ok: android && ios ? bucketMatch : Boolean(android?.storageBucket || ios?.storageBucket),
      detail: android?.storageBucket || ios?.storageBucket || 'Sin bucket configurado',
    },
    {
      id: 'oauth',
      label: 'Google Sign-In / OAuth móvil',
      ok: Boolean(ios?.reversedClientId || android?.oauthClientCount),
      detail: ios?.reversedClientId
        ? `iOS URL Scheme listo (${ios.isSignInEnabled ? 'Sign-In activo' : 'Sign-In inactivo'})`
        : 'Sin esquema OAuth iOS detectado',
    },
  ];

  return {
    projectMatch,
    bucketMatch,
    senderMatch,
    appIdParity,
    issues,
    checks,
  };
}
