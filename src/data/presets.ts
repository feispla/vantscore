export type TargetPlatform = 'android' | 'ios' | 'web';
export type BackendProvider = 'googleai' | 'vertexai';
export type PackageManager = 'npm' | 'yarn' | 'pnpm' | 'cdn';
export type AndroidBuildFormat = 'kts' | 'groovy';
export type CodeLanguage = 'ts' | 'js' | 'kotlin' | 'java' | 'swift';
export type SdkPattern =
  | 'text'
  | 'stream'
  | 'chat'
  | 'structured'
  | 'multimodal'
  | 'grounding'
  | 'functions'
  | 'hybrid'
  | 'templates'
  | 'storage'
  | 'appcheck';
export type TargetModelId = 'gemini-2.5-flash' | 'gemini-2.5-pro' | 'gemini-2.5-flash-lite';

export interface GuideStep {
  id: string;
  number: string;
  title: string;
  anchor: string;
  summary: string;
  details: string[];
  note?: string;
}

export interface SampleImageOption {
  id: 'architecture' | 'coffee';
  title: string;
  caption: string;
  src: string;
  defaultPrompt: string;
}

export interface StructuredPreset {
  id: 'recipe' | 'tasks' | 'product';
  label: string;
  description: string;
  defaultPrompt: string;
  schemaCode: string;
}

export const TARGET_MODELS: Array<{
  id: TargetModelId;
  name: string;
  recommendedFor: string;
}> = [
  {
    id: 'gemini-2.5-flash',
    name: 'gemini-2.5-flash',
    recommendedFor: 'Equilibrio óptimo entre velocidad, costo y calidad multimodal',
  },
  {
    id: 'gemini-2.5-pro',
    name: 'gemini-2.5-pro',
    recommendedFor: 'Razonamiento complejo, código avanzado y análisis extenso',
  },
  {
    id: 'gemini-2.5-flash-lite',
    name: 'gemini-2.5-flash-lite',
    recommendedFor: 'Latencia mínima y alto volumen de solicitudes simples',
  },
];

export const GUIDE_STEPS: GuideStep[] = [
  {
    id: 'project-setup',
    number: '01',
    title: 'Configura tu proyecto y habilita Gemini Developer API',
    anchor: 'setup-project',
    summary:
      'Antes de escribir código, vincula tu aplicación web a un proyecto en Firebase Console y activa el flujo de Firebase AI Logic.',
    details: [
      'Abre Firebase Console y selecciona tu proyecto (el plan Spark gratuito funciona con Gemini Developer API).',
      'Dirígete a la sección AI Logic en el menú lateral y selecciona "Comenzar" con el proveedor Gemini Developer API (api=dev).',
      'Registra tu aplicación web en Configuración del proyecto y copia el objeto firebaseConfig para inicializar el SDK.',
    ],
    note: 'Puedes cambiar más adelante de GoogleAIBackend a VertexAIBackend modificando una sola línea en getAI(), sin reescribir tus prompts ni flujos de chat.',
  },
  {
    id: 'add-sdk',
    number: '02',
    title: 'Agrega el SDK de Firebase AI Logic a tu app web',
    anchor: 'add-sdk',
    summary:
      'El módulo firebase/ai viene incluido dentro del paquete oficial firebase (v11.7.0 o superior), sin paquetes separados.',
    details: [
      'Instala el paquete oficial firebase usando tu gestor de dependencias o cárgalo como módulo ESM desde el CDN de Google.',
      'Asegúrate de usar la versión modular v11.7+ para acceder a getAI, GoogleAIBackend, VertexAIBackend y Schema.',
    ],
  },
  {
    id: 'init-service',
    number: '03',
    title: 'Inicializa Firebase, el servicio AI y el modelo generativo',
    anchor: 'init-sdk',
    summary:
      'Crea una instancia de FirebaseApp, inicializa getAI con GoogleAIBackend() y obtén tu instancia de GenerativeModel.',
    details: [
      'Pasa { backend: new GoogleAIBackend() } a getAI(firebaseApp, ...) para usar Gemini Developer API.',
      'Invoca getGenerativeModel(ai, { model }) indicando el modelo Gemini que necesitas para tu caso de uso.',
    ],
  },
  {
    id: 'generate-content',
    number: '04',
    title: 'Envía tu primera consulta multimodal o de texto',
    anchor: 'first-call',
    summary:
      'Llama a model.generateContent() para respuestas completas o model.generateContentStream() para mostrar resultados progresivamente.',
    details: [
      'Extrae la salida de texto mediante result.response.text() en el SDK firebase/ai.',
      'Usa startChat() para conversaciones con memoria o responseSchema con Schema.object() cuando necesites JSON tipado.',
    ],
  },
  {
    id: 'app-check',
    number: '05',
    title: 'Protege tus cuotas en producción con Firebase App Check',
    anchor: 'protect-app',
    summary:
      'Antes de publicar tu aplicación web, activa App Check para garantizar que solo tu dominio verificado consuma tu cuota de IA.',
    details: [
      'Configura reCAPTCHA Enterprise en Firebase Console dentro de App Check y registra tu dominio web.',
      'Inicializa initializeAppCheck(firebaseApp, { provider: new ReCaptchaEnterpriseProvider(...), isTokenAutoRefreshEnabled: true }) antes de llamar a getAI().',
    ],
    note: 'Firebase AI Logic adjunta automáticamente los tokens de App Check en cada solicitud saliente cuando está inicializado.',
  },
];

export const ANDROID_GUIDE_STEPS: GuideStep[] = [
  {
    id: 'project-setup',
    number: '01',
    title: 'Coloca google-services.json y activa AI Logic en Firebase Console',
    anchor: 'setup-project',
    summary:
      'Tu archivo google-services.json ya vincula el paquete Android con el proyecto Firebase. Solo debes ubicarlo en el módulo app y habilitar Gemini Developer API.',
    details: [
      'Copia google-services.json dentro de la carpeta raíz del módulo de tu app: app/google-services.json.',
      'Verifica en app/build.gradle.kts que applicationId coincida exactamente con el package_name registrado en el archivo.',
      'Abre Firebase Console > AI Logic y habilita Gemini Developer API (api=dev) en tu proyecto.',
    ],
    note: 'Requiere Android API level 23 (Android 6.0) o superior y el plugin com.google.gms.google-services aplicado en el proyecto.',
  },
  {
    id: 'add-sdk',
    number: '02',
    title: 'Agrega Firebase BoM y firebase-ai en Gradle (#add-sdk)',
    anchor: 'add-sdk',
    summary:
      'Declara el Firebase Android BoM (v35.1.0 o superior) y la dependencia com.google.firebase:firebase-ai en el archivo build.gradle del módulo app.',
    details: [
      'Al usar firebase-bom no necesitas especificar la versión manual de firebase-ai ni de firebase-appcheck.',
      'Sincroniza Gradle (Sync Now) después de agregar el plugin google-services y las dependencias.',
    ],
  },
  {
    id: 'init-service',
    number: '03',
    title: 'Inicializa Firebase.ai y crea la instancia de GenerativeModel',
    anchor: 'init-sdk',
    summary:
      'Usa Firebase.ai(backend = GenerativeBackend.googleAI()) en Kotlin (o FirebaseAI.getInstance en Java) y obtén tu modelo Gemini.',
    details: [
      'El plugin google-services inicializa FirebaseApp automáticamente al arrancar la app Android.',
      'En Java, envuelve el modelo con GenerativeModelFutures.from(ai) para usar ListenableFuture.',
    ],
  },
  {
    id: 'generate-content',
    number: '04',
    title: 'Ejecuta generateContent() desde una corrutina o ViewModel',
    anchor: 'first-call',
    summary:
      'Invoca model.generateContent(prompt) dentro de viewModelScope.launch (Kotlin) o generateContentStream() para recibir texto en streaming.',
    details: [
      'Lee la respuesta en response.text; para entrada multimodal usa content { image(bitmap); text(prompt) }.',
      'Usa startChat() para mantener el historial o Schema.obj() para obtener JSON tipado.',
    ],
  },
  {
    id: 'app-check',
    number: '05',
    title: 'Asegura tu app Android con Play Integrity y App Check',
    anchor: 'protect-app',
    summary:
      'Activa Firebase App Check con Play Integrity para asegurar que solo tu APK/AAB firmado desde Google Play consuma la cuota de Gemini.',
    details: [
      'Registra la huella SHA-256 de tu app en Firebase Console > App Check > Play Integrity.',
      'Usa PlayIntegrityAppCheckProviderFactory en release y DebugAppCheckProviderFactory solo en compilaciones de depuración local.',
    ],
    note: 'Una vez instalado el proveedor de App Check en Application.onCreate(), firebase-ai adjunta el token automáticamente.',
  },
];

export const IOS_GUIDE_STEPS: GuideStep[] = [
  {
    id: 'project-setup',
    number: '01',
    title: 'Agrega GoogleService-Info.plist a Xcode y activa AI Logic',
    anchor: 'setup-project',
    summary:
      'Arrastra GoogleService-Info.plist a la raíz de tu target en Xcode y confirma que el Bundle Identifier coincida con BUNDLE_ID.',
    details: [
      'Al importar GoogleService-Info.plist en Xcode, marca "Copy items if needed" y selecciona tu target principal.',
      'Verifica en Signing & Capabilities que el Bundle Identifier coincida con el BUNDLE_ID del archivo plist.',
      'Si vas a usar Google Sign-In en iOS, agrega REVERSED_CLIENT_ID en Info > URL Types (CFBundleURLTypes).',
    ],
    note: 'Requiere Xcode 16+, iOS 15.0+ y firebase-ios-sdk v12.5.0+ (o v11.13+ con FirebaseAILogic).',
  },
  {
    id: 'add-sdk',
    number: '02',
    title: 'Instala FirebaseAILogic con Swift Package Manager (#add-sdk)',
    anchor: 'add-sdk',
    summary:
      'Agrega el repositorio oficial firebase-ios-sdk en Xcode (File > Add Package Dependencies) y selecciona el producto FirebaseAILogic.',
    details: [
      'URL del paquete SPM: https://github.com/firebase/firebase-ios-sdk',
      'Agrega también FirebaseCore (requerido para FirebaseApp.configure()) y FirebaseAppCheck para producción.',
    ],
  },
  {
    id: 'init-service',
    number: '03',
    title: 'Configura FirebaseApp y crea el servicio FirebaseAI en Swift',
    anchor: 'init-sdk',
    summary:
      'Llama a FirebaseApp.configure() al inicio de tu App (SwiftUI o AppDelegate) e inicializa FirebaseAI.firebaseAI(backend: .googleAI()).',
    details: [
      'Usa backend: .googleAI() para Gemini Developer API (api=dev) o .vertexAI(location: "us-central1") para Vertex AI.',
      'Crea el modelo con ai.generativeModel(modelName: "gemini-2.5-flash").',
    ],
  },
  {
    id: 'generate-content',
    number: '04',
    title: 'Genera texto o streaming con Swift async/await',
    anchor: 'first-call',
    summary:
      'Llama a try await model.generateContent(prompt) o recorre try model.generateContentStream(prompt) con for try await.',
    details: [
      'Para imágenes nativas de iOS, pasa directamente un UIImage junto al texto en generateContent([image, prompt]).',
      'Para archivos pesados en Cloud Storage, usa FileDataPart(uri: "gs://...", mimeType: "application/pdf").',
    ],
  },
  {
    id: 'app-check',
    number: '05',
    title: 'Protege tu app Apple con App Attest y App Check',
    anchor: 'protect-app',
    summary:
      'Configura AppCheck.setAppCheckProviderFactory(...) antes de FirebaseApp.configure() usando AppAttestProvider en producción.',
    details: [
      'Agrega la capacidad "App Attest" en Xcode > Signing & Capabilities y configura tu Team ID en Firebase Console > App Check.',
      'En simulador de desarrollo, usa AppCheckDebugProviderFactory y registra el token impreso en consola.',
    ],
    note: 'Llama siempre a AppCheck.setAppCheckProviderFactory() ANTES de FirebaseApp.configure() en el ciclo de vida de la app.',
  },
];

export const TEXT_PROMPT_PRESETS: Array<{ label: string; prompt: string; system: string }> = [
  {
    label: 'Arquitectura Web',
    prompt:
      'Explica en 4 puntos concretos cómo estructurar un servicio de Firebase AI Logic en una aplicación React con Vite y TypeScript.',
    system: 'Eres un arquitecto frontend senior. Responde en español con claridad técnica y ejemplos breves.',
  },
  {
    label: 'Microcopy de producto',
    prompt:
      'Redacta 3 opciones de estado vacío para un panel de seguimiento de pedidos en una tienda de café de especialidad.',
    system: 'Eres redactor UX. Mantén cada propuesta concisa, cálida y directa.',
  },
  {
    label: 'Resumen técnico',
    prompt:
      'Resume las ventajas prácticas de usar respuestas en streaming (generateContentStream) frente a generateContent en interfaces de chat web.',
    system: 'Responde en español latinoamericano con una lista breve y directa.',
  },
];

export const STREAM_PROMPT_PRESETS: Array<{ label: string; prompt: string }> = [
  {
    label: 'Guía paso a paso',
    prompt:
      'Escribe una guía concisa de 5 pasos para migrar una aplicación web desde prototipo en Gemini Developer API hacia producción con App Check.',
  },
  {
    label: 'Explicación didáctica',
    prompt:
      'Explica cómo funcionan los tokens de contexto y por qué el streaming reduce la latencia percibida por el usuario final.',
  },
];

export const STRUCTURED_PRESETS: StructuredPreset[] = [
  {
    id: 'recipe',
    label: 'Receta estructurada',
    description: 'Genera nombre, tiempo, dificultad, ingredientes y pasos validados.',
    defaultPrompt: 'Crea una receta rápida de arepas rellenas de aguacate y queso fresco para el desayuno.',
    schemaCode: `const recipeSchema = Schema.object({
  properties: {
    nombreReceta: Schema.string(),
    tiempoMinutos: Schema.integer(),
    dificultad: Schema.enumString({ enum: ["Fácil", "Media", "Avanzada"] }),
    ingredientes: Schema.array({ items: Schema.string() }),
    pasos: Schema.array({ items: Schema.string() }),
  },
});`,
  },
  {
    id: 'tasks',
    label: 'Extracción de tareas',
    description: 'Convierte notas de reunión en un backlog tipado con prioridades y horas.',
    defaultPrompt:
      'Del siguiente resumen extrae un backlog: "Necesitamos agregar Firebase App Check antes del viernes, crear el componente de streaming para el asistente de soporte y escribir pruebas unitarias del parser de JSON."',
    schemaCode: `const sprintSchema = Schema.object({
  properties: {
    proyecto: Schema.string(),
    resumen: Schema.string(),
    tareas: Schema.array({
      items: Schema.object({
        properties: {
          titulo: Schema.string(),
          prioridad: Schema.enumString({ enum: ["Alta", "Media", "Baja"] }),
          estimacionHoras: Schema.number(),
          etiqueta: Schema.string(),
        },
      }),
    }),
  },
});`,
  },
  {
    id: 'product',
    label: 'Ficha de producto',
    description: 'Estructura atributos comerciales y especificaciones técnicas para catálogo.',
    defaultPrompt:
      'Genera una ficha técnica y comercial para un molino manual de café con muelas cónicas de acero inoxidable de 48 mm.',
    schemaCode: `const productSchema = Schema.object({
  properties: {
    nombre: Schema.string(),
    categoria: Schema.string(),
    publicoObjetivo: Schema.string(),
    beneficiosClave: Schema.array({ items: Schema.string() }),
    especificaciones: Schema.array({
      items: Schema.object({
        properties: {
          clave: Schema.string(),
          valor: Schema.string(),
        },
      }),
    }),
  },
});`,
  },
];

/** Base pública de la app (/ai/ en vants.cc). Fuera de Vite (tests con tsx) vale '/'. */
const BASE_PUBLICA: string = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';

export const SAMPLE_IMAGES: SampleImageOption[] = [
  {
    id: 'architecture',
    title: 'Pabellón costero',
    caption: 'Hormigón visto, madera y ventanales frente al mar',
    src: `${BASE_PUBLICA}src/assets/images/sample_architecture_studio_1795583890036.jpg`,
    defaultPrompt:
      'Identifica los materiales arquitectónicos principales de esta construcción, analiza cómo aprovecha la luz natural y sugiere 3 etiquetas descriptivas para un catálogo editorial.',
  },
  {
    id: 'coffee',
    title: 'Estación de café filtrado',
    caption: 'Granos tostados, gotero cerámico y tetera de latón',
    src: `${BASE_PUBLICA}src/assets/images/sample_coffee_lab_1795583891348.jpg`,
    defaultPrompt:
      'Enumera los objetos visibles en esta preparación de café filtrado, estima el nivel de tueste de los granos y redacta una breve descripción para tienda en línea.',
  },
];

export const BACKEND_COMPARISON_ROWS = [
  {
    criterion: 'Clase del SDK',
    googleAi: 'new GoogleAIBackend()',
    vertexAi: 'new VertexAIBackend()',
  },
  {
    criterion: 'API subyacente',
    googleAi: 'Gemini Developer API (api=dev)',
    vertexAi: 'Vertex AI Gemini API',
  },
  {
    criterion: 'Plan de inicio',
    googleAi: 'Plan Spark gratuito disponible sin facturación inicial',
    vertexAi: 'Requiere plan Blaze (pago por uso en Google Cloud)',
  },
  {
    criterion: 'Residencia de datos y regiones',
    googleAi: 'Enrutamiento global administrado por Gemini API',
    vertexAi: 'Selección explícita de región (ej. us-central1, europe-west4)',
  },
  {
    criterion: 'Seguridad en cliente',
    googleAi: 'Compatible con Firebase App Check',
    vertexAi: 'Compatible con Firebase App Check + controles IAM / VPC SC',
  },
  {
    criterion: 'Caso de uso ideal',
    googleAi: 'Prototipado rápido, apps web indie y lanzamiento ágil',
    vertexAi: 'Producción empresarial, cumplimiento regional y alta escala',
  },
];

export const DIAGNOSTIC_ERRORS = [
  {
    code: 'AI / permission-denied (403)',
    cause: 'La API de Firebase AI Logic o Gemini Developer API no está habilitada en el proyecto.',
    solution: 'Abre Firebase Console > AI Logic y completa el asistente para habilitar la API seleccionada.',
  },
  {
    code: 'AI / quota-exceeded (429)',
    cause: 'Se superó el límite de solicitudes por minuto del nivel gratuito o del proyecto.',
    solution: 'Aplica reintentos con backoff exponencial, limita solicitudes por usuario o evalúa escalar cuota.',
  },
  {
    code: 'appCheck / token-error',
    cause: 'El dominio actual no coincide con la clave de reCAPTCHA Enterprise o falta el token de depuración local.',
    solution: 'Registra el token de depuración en Firebase Console para localhost y verifica los dominios permitidos.',
  },
  {
    code: 'AI / invalid-argument (400)',
    cause: 'El nombre del modelo es obsoleto o la estructura de parts / responseSchema no es válida.',
    solution: 'Verifica que el identificador del modelo sea vigente (ej. gemini-2.5-flash) y valida las propiedades del Schema.',
  },
];

export type EcosystemCategory = 'ai' | 'data-auth' | 'scale-ops';

export interface FirebaseEcosystemModule {
  id: string;
  name: string;
  category: EcosystemCategory;
  categoryLabel: string;
  sdkModule: string;
  role: string;
  howItConnectsToAi: string;
  whenToAdopt: string;
  codeFilename: string;
  codeSnippet: string;
  relatedPattern?: SdkPattern;
}

export const FIREBASE_ECOSYSTEM_MODULES: FirebaseEcosystemModule[] = [
  {
    id: 'ai-logic',
    name: 'Firebase AI Logic',
    category: 'ai',
    categoryLabel: 'IA Generativa en Cliente',
    sdkModule: 'firebase/ai',
    role: 'Capa cliente oficial para invocar modelos Gemini (texto, streaming, chat, JSON, multimodal, Grounding, Function Calling, inferencia híbrida y Live API) sin montar un backend propio.',
    howItConnectsToAi:
      'Es el punto de entrada central. Permite alternar entre Gemini Developer API (GoogleAIBackend, ideal para empezar gratis) y Vertex AI (VertexAIBackend, listo para escala empresarial).',
    whenToAdopt: 'Fase 1 · Punto de partida inmediato',
    codeFilename: 'src/firebase/ai.ts',
    relatedPattern: 'text',
    codeSnippet: `import { initializeApp } from "firebase/app";
import { getAI, getGenerativeModel, GoogleAIBackend } from "firebase/ai";

const app = initializeApp(firebaseConfig);
const ai = getAI(app, { backend: new GoogleAIBackend() });
export const model = getGenerativeModel(ai, { model: "gemini-2.5-flash" });`,
  },
  {
    id: 'ai-hybrid',
    name: 'Inferencia Híbrida y Live API',
    category: 'ai',
    categoryLabel: 'IA Generativa en Cliente',
    sdkModule: 'firebase/ai (InferenceMode)',
    role: 'Ejecuta modelos locales en el navegador/dispositivo (como Gemini Nano) para privacidad y modo sin conexión, con respaldo automático en la nube cuando se requiere mayor capacidad.',
    howItConnectsToAi:
      'Con mode: InferenceMode.PREFER_ON_DEVICE, el SDK decide de forma transparente si responder localmente o escalar a Gemini en la nube sin duplicar lógica.',
    whenToAdopt: 'Fase 3 · Optimización de latencia y privacidad',
    codeFilename: 'src/firebase/hybrid-ai.ts',
    relatedPattern: 'hybrid',
    codeSnippet: `import { getGenerativeModel, InferenceMode } from "firebase/ai";

const hybridModel = getGenerativeModel(ai, {
  model: "gemini-2.5-flash",
  mode: InferenceMode.PREFER_ON_DEVICE,
});`,
  },
  {
    id: 'auth',
    name: 'Firebase Authentication',
    category: 'data-auth',
    categoryLabel: 'Datos, Identidad y Seguridad',
    sdkModule: 'firebase/auth',
    role: 'Gestiona identidades de usuario (Google, correo, proveedores federados) y emite tokens seguros para controlar quién puede usar cada función de IA.',
    howItConnectsToAi:
      'Permite asociar historiales de chat por uid, aplicar límites de uso por usuario y proteger colecciones de Firestore con reglas basadas en request.auth.uid.',
    whenToAdopt: 'Fase 2 · Cuando los usuarios guardan historial',
    codeFilename: 'src/firebase/auth.ts',
    codeSnippet: `import { getAuth, GoogleAuthProvider, signInWithPopup } from "firebase/auth";

export const auth = getAuth(firebaseApp);

export async function loginWithGoogle() {
  const provider = new GoogleAuthProvider();
  return signInWithPopup(auth, provider);
}`,
  },
  {
    id: 'firestore',
    name: 'Cloud Firestore',
    category: 'data-auth',
    categoryLabel: 'Datos, Identidad y Seguridad',
    sdkModule: 'firebase/firestore',
    role: 'Base de datos NoSQL en tiempo real con sincronización offline para guardar conversaciones, prompts favoritos, salidas JSON estructuradas y preferencias.',
    howItConnectsToAi:
      'Guarda las respuestas generadas por Firebase AI Logic (incluyendo salidas validadas con Schema.object()) y sincroniza sesiones de chat entre dispositivos.',
    whenToAdopt: 'Fase 2 · Persistencia y colaboración',
    codeFilename: 'src/firebase/history.ts',
    codeSnippet: `import { getFirestore, collection, addDoc, serverTimestamp } from "firebase/firestore";

const db = getFirestore(firebaseApp);

export async function saveAiRun(uid: string, prompt: string, output: string) {
  await addDoc(collection(db, "users", uid, "aiRuns"), {
    prompt,
    output,
    createdAt: serverTimestamp(),
  });
}`,
  },
  {
    id: 'storage',
    name: 'Cloud Storage for Firebase',
    category: 'data-auth',
    categoryLabel: 'Datos, Identidad y Seguridad',
    sdkModule: 'firebase/storage',
    role: 'Almacena archivos pesados (imágenes de alta resolución, PDFs, audio y video) con reglas de acceso granulares.',
    howItConnectsToAi:
      'En lugar de convertir archivos grandes a base64 en memoria, subes el archivo a Storage y envías su URI gs:// directamente a Gemini mediante fileData.',
    whenToAdopt: 'Fase 2 · Entrada multimodal con archivos grandes',
    codeFilename: 'src/firebase/storage-ai.ts',
    relatedPattern: 'storage',
    codeSnippet: `const pdfPart = {
  fileData: {
    mimeType: "application/pdf",
    fileUri: "gs://mi-proyecto.firebasestorage.app/docs/manual.pdf",
  },
};
const result = await model.generateContent(["Resume este documento", pdfPart]);`,
  },
  {
    id: 'app-check',
    name: 'Firebase App Check',
    category: 'data-auth',
    categoryLabel: 'Datos, Identidad y Seguridad',
    sdkModule: 'firebase/app-check',
    role: 'Verifica mediante reCAPTCHA Enterprise que las solicitudes provengan exclusivamente de tu dominio web legítimo.',
    howItConnectsToAi:
      'Protección indispensable antes de lanzar a producción: evita que terceros copien tu configuración pública web y agoten tu cuota de Gemini.',
    whenToAdopt: 'Fase 3 · Obligatorio antes de producción',
    codeFilename: 'src/firebase/app-check.ts',
    relatedPattern: 'appcheck',
    codeSnippet: `import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";

initializeAppCheck(firebaseApp, {
  provider: new ReCaptchaEnterpriseProvider(import.meta.env.VITE_RECAPTCHA_SITE_KEY),
  isTokenAutoRefreshEnabled: true,
});`,
  },
  {
    id: 'remote-templates',
    name: 'Server Prompt Templates y Remote Config',
    category: 'scale-ops',
    categoryLabel: 'Operación, Plantillas y Monitoreo',
    sdkModule: 'firebase/ai + firebase/remote-config',
    role: 'Mantiene prompts, instrucciones de sistema y parámetros de modelo fuera del código del cliente para iterar sin publicar nuevas versiones.',
    howItConnectsToAi:
      'Con getTemplateGenerativeModel(ai) pasas solo un ID de plantilla y variables dinámicas; el prompt completo se compila de forma segura en servidores de Firebase.',
    whenToAdopt: 'Fase 3 · Equipos en producción y pruebas A/B',
    codeFilename: 'src/firebase/templates.ts',
    relatedPattern: 'templates',
    codeSnippet: `import { getTemplateGenerativeModel } from "firebase/ai";

const templateModel = getTemplateGenerativeModel(ai);
const result = await templateModel.generateContent("resumen-soporte-v1", {
  idioma: "es-419",
  texto: mensajeUsuario,
});`,
  },
  {
    id: 'hosting-monitoring',
    name: 'Firebase Hosting y AI Monitoring',
    category: 'scale-ops',
    categoryLabel: 'Operación, Plantillas y Monitoreo',
    sdkModule: 'Firebase Console + CLI',
    role: 'Publica tu aplicación web con CDN global HTTPS y supervisa solicitudes, latencia, consumo de tokens y tasa de errores desde Firebase Console.',
    howItConnectsToAi:
      'AI Monitoring te muestra en tiempo real qué prompts generan mayor latencia o errores 429/403 para ajustar límites por usuario y optimizar costos.',
    whenToAdopt: 'Fase 3 · Lanzamiento y observabilidad',
    codeFilename: 'terminal',
    codeSnippet: `npm run build
npx firebase-tools login
npx firebase-tools deploy --only hosting`,
  },
];

export const ROADMAP_STAGES = [
  {
    step: '01',
    title: 'Prototipo funcional',
    stack: 'Firebase AI Logic + GoogleAIBackend',
    description:
      'Activa Gemini Developer API (plan Spark sin costo inicial), instala firebase y valida tus prompts de texto, streaming, JSON y multimodalidad.',
  },
  {
    step: '02',
    title: 'App con usuarios y datos',
    stack: 'Auth + Cloud Firestore + Cloud Storage',
    description:
      'Agrega inicio de sesión con Google, guarda historiales de chat y resultados JSON en Firestore, y analiza documentos pesados desde Storage (gs://).',
  },
  {
    step: '03',
    title: 'Producción segura y escalable',
    stack: 'App Check + Server Templates + AI Monitoring',
    description:
      'Bloquea tráfico no autorizado con App Check, mueve prompts críticos a Server Prompt Templates y evalúa VertexAIBackend si requieres región fija.',
  },
];

export const GROUNDING_PRESETS: Array<{ label: string; prompt: string }> = [
  {
    label: 'Novedades Firebase AI Logic',
    prompt:
      '¿Cuáles son las capacidades principales de Firebase AI Logic para aplicaciones Web y en qué se diferencia de la antigua marca Vertex AI in Firebase?',
  },
  {
    label: 'Estándares Web actuales',
    prompt:
      'Resume las novedades más relevantes de Vite y React para aplicaciones web modernas en producción.',
  },
];

export const FUNCTION_CALLING_PRESETS: Array<{ label: string; prompt: string }> = [
  {
    label: 'Inventario y envío',
    prompt:
      'Quiero saber si hay stock del producto "MOLINO-48" y cuánto cuesta el envío a Bogotá para un paquete de 1.2 kg.',
  },
  {
    label: 'Estado de pedido',
    prompt:
      'Verifica el estado del pedido #FB-2048 y si tiene algún retraso avísame qué paso sigue.',
  },
];

