import type {
  BackendProvider,
  CodeLanguage,
  PackageManager,
  SdkPattern,
  TargetModelId,
} from '../data/presets';

export interface SdkGeneratorOptions {
  backend: BackendProvider;
  model: TargetModelId;
  pattern: SdkPattern;
  language: CodeLanguage;
  projectId?: string;
  projectNumber?: string;
  storageBucket?: string;
  vertexLocation?: string;
  prompt?: string;
  systemInstruction?: string;
  structuredPresetId?: 'recipe' | 'tasks' | 'product';
}

export function sanitizeProjectId(raw?: string): string {
  const cleaned = (raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 36);
  return cleaned || 'mi-proyecto-firebase';
}

export function escapeJsString(input: string): string {
  return input
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n');
}

export function getInstallCommand(manager: PackageManager): {
  command: string;
  filename: string;
  hint: string;
} {
  switch (manager) {
    case 'yarn':
      return {
        command: 'yarn add firebase',
        filename: 'terminal',
        hint: 'Instala el SDK modular de Firebase v11.7+ con soporte integrado para firebase/ai.',
      };
    case 'pnpm':
      return {
        command: 'pnpm add firebase',
        filename: 'terminal',
        hint: 'Instala el SDK modular de Firebase v11.7+ con soporte integrado para firebase/ai.',
      };
    case 'cdn':
      return {
        command: `<script type="module">
  import { initializeApp } from "https://www.gstatic.com/firebasejs/11.9.1/firebase-app.js";
  import { getAI, getGenerativeModel, GoogleAIBackend } from "https://www.gstatic.com/firebasejs/11.9.1/firebase-ai.js";
</script>`,
        filename: 'index.html',
        hint: 'Usa módulos ESM directamente en el navegador sin empaquetador.',
      };
    case 'npm':
    default:
      return {
        command: 'npm install firebase',
        filename: 'terminal',
        hint: 'Instala el SDK modular de Firebase v11.7+ con soporte integrado para firebase/ai.',
      };
  }
}

export function generateInitSnippet(options: {
  backend: BackendProvider;
  model: TargetModelId;
  projectId?: string;
  projectNumber?: string;
  storageBucket?: string;
  vertexLocation?: string;
  language?: CodeLanguage;
}): string {
  const projectId = sanitizeProjectId(options.projectId);
  const senderId = (options.projectNumber ?? '').trim() || '123456789012';
  const storageBucket = (options.storageBucket ?? '').trim() || `${projectId}.firebasestorage.app`;
  const backendClass = options.backend === 'vertexai' ? 'VertexAIBackend' : 'GoogleAIBackend';
  const backendCall =
    options.backend === 'vertexai'
      ? `new VertexAIBackend("${options.vertexLocation || 'us-central1'}")`
      : 'new GoogleAIBackend()';

  return `import { initializeApp } from "firebase/app";
import { getAI, getGenerativeModel, ${backendClass} } from "firebase/ai";

// 1. Configuración de tu app web obtenida en Firebase Console
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: "${projectId}.firebaseapp.com",
  projectId: "${projectId}",
  storageBucket: "${storageBucket}",
  messagingSenderId: "${senderId}",
  appId: "1:${senderId}:web:abcdef123456"
};

// 2. Inicializa la aplicación de Firebase
const firebaseApp = initializeApp(firebaseConfig);

// 3. Inicializa el servicio Firebase AI Logic (${
    options.backend === 'vertexai' ? 'Vertex AI' : 'Gemini Developer API'
  })
const ai = getAI(firebaseApp, { backend: ${backendCall} });

// 4. Crea la instancia del modelo generativo
export const model = getGenerativeModel(ai, { model: "${options.model}" });`;
}

function buildStructuredSchemaBlock(presetId: 'recipe' | 'tasks' | 'product'): {
  schemaVar: string;
  schemaCode: string;
  samplePrompt: string;
} {
  if (presetId === 'tasks') {
    return {
      schemaVar: 'sprintSchema',
      samplePrompt:
        'Extrae un backlog estructurado para lanzar Firebase AI Logic con App Check y pruebas.',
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
    };
  }

  if (presetId === 'product') {
    return {
      schemaVar: 'productSchema',
      samplePrompt: 'Genera una ficha de producto para un molino manual de café de 48 mm.',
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
    };
  }

  return {
    schemaVar: 'recipeSchema',
    samplePrompt: 'Crea una receta rápida de arepas rellenas de aguacate y queso fresco.',
    schemaCode: `const recipeSchema = Schema.object({
  properties: {
    nombreReceta: Schema.string(),
    tiempoMinutos: Schema.integer(),
    dificultad: Schema.enumString({ enum: ["Fácil", "Media", "Avanzada"] }),
    ingredientes: Schema.array({ items: Schema.string() }),
    pasos: Schema.array({ items: Schema.string() }),
  },
});`,
  };
}

export function generateFirebaseAiCode(options: SdkGeneratorOptions): string {
  const projectId = sanitizeProjectId(options.projectId);
  const isTs = options.language === 'ts';
  const backendClass = options.backend === 'vertexai' ? 'VertexAIBackend' : 'GoogleAIBackend';
  const backendCall =
    options.backend === 'vertexai'
      ? `new VertexAIBackend("${options.vertexLocation || 'us-central1'}")`
      : 'new GoogleAIBackend()';

  const promptText = escapeJsString(
    options.prompt?.trim() || 'Escribe una bienvenida breve para una app web construida con Firebase AI Logic.'
  );
  const sysLine = options.systemInstruction?.trim()
    ? `\n  systemInstruction: "${escapeJsString(options.systemInstruction.trim())}",`
    : '';

  const firebaseConfigBlock = `const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: "${projectId}.firebaseapp.com",
  projectId: "${projectId}",
  storageBucket: "${projectId}.firebasestorage.app",
  messagingSenderId: "123456789012",
  appId: "1:123456789012:web:abcdef123456"
};

const firebaseApp = initializeApp(firebaseConfig);`;

  if (options.pattern === 'appcheck') {
    return `import { initializeApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import { getAI, getGenerativeModel, ${backendClass} } from "firebase/ai";

${firebaseConfigBlock}

// Protege tus cuotas de IA validando el origen de cada solicitud
initializeAppCheck(firebaseApp, {
  provider: new ReCaptchaEnterpriseProvider(import.meta.env.VITE_RECAPTCHA_SITE_KEY),
  isTokenAutoRefreshEnabled: true,
});

const ai = getAI(firebaseApp, { backend: ${backendCall} });
const model = getGenerativeModel(ai, { model: "${options.model}" });

export async function runProtectedPrompt(prompt${isTs ? ': string' : ''})${isTs ? ': Promise<string>' : ''} {
  const result = await model.generateContent(prompt);
  return result.response.text();
}`;
  }

  if (options.pattern === 'stream') {
    return `import { initializeApp } from "firebase/app";
import { getAI, getGenerativeModel, ${backendClass} } from "firebase/ai";

${firebaseConfigBlock}

const ai = getAI(firebaseApp, { backend: ${backendCall} });
const model = getGenerativeModel(ai, {
  model: "${options.model}",${sysLine}
});

export async function streamAnswer(
  prompt${isTs ? ': string' : ''},
  onChunk${isTs ? ': (text: string) => void' : ''}
)${isTs ? ': Promise<string>' : ''} {
  const result = await model.generateContentStream(prompt);
  let fullText = "";

  for await (const chunk of result.stream) {
    const chunkText = chunk.text();
    fullText += chunkText;
    onChunk(chunkText);
  }

  return fullText;
}

// Ejemplo de uso
streamAnswer("${promptText}", (chunk) => {
  console.log(chunk);
});`;
  }

  if (options.pattern === 'chat') {
    return `import { initializeApp } from "firebase/app";
import { getAI, getGenerativeModel, ${backendClass} } from "firebase/ai";

${firebaseConfigBlock}

const ai = getAI(firebaseApp, { backend: ${backendCall} });
const model = getGenerativeModel(ai, {
  model: "${options.model}",${sysLine}
});

export async function runConversation()${isTs ? ': Promise<void>' : ''} {
  const chat = model.startChat({
    history: [
      { role: "user", parts: [{ text: "Hola, estoy configurando Firebase AI Logic en Web." }] },
      { role: "model", parts: [{ text: "¡Excelente! Puedo ayudarte con el SDK modular firebase/ai." }] },
    ],
  });

  const result = await chat.sendMessage("${promptText}");
  console.log(result.response.text());
}`;
  }

  if (options.pattern === 'structured') {
    const preset = buildStructuredSchemaBlock(options.structuredPresetId ?? 'recipe');
    const usedPrompt = options.prompt?.trim()
      ? escapeJsString(options.prompt.trim())
      : escapeJsString(preset.samplePrompt);

    return `import { initializeApp } from "firebase/app";
import { getAI, getGenerativeModel, ${backendClass}, Schema } from "firebase/ai";

${firebaseConfigBlock}

${preset.schemaCode}

const ai = getAI(firebaseApp, { backend: ${backendCall} });
const model = getGenerativeModel(ai, {
  model: "${options.model}",
  generationConfig: {
    responseMimeType: "application/json",
    responseSchema: ${preset.schemaVar},
  },
});

export async function generateStructuredJson()${isTs ? ': Promise<unknown>' : ''} {
  const result = await model.generateContent("${usedPrompt}");
  return JSON.parse(result.response.text());
}`;
  }

  if (options.pattern === 'grounding') {
    return `import { initializeApp } from "firebase/app";
import { getAI, getGenerativeModel, ${backendClass} } from "firebase/ai";

${firebaseConfigBlock}

const ai = getAI(firebaseApp, { backend: ${backendCall} });

// Habilita Grounding con Google Search para respuestas actualizadas con fuentes
const model = getGenerativeModel(ai, {
  model: "${options.model}",
  tools: [{ googleSearch: {} }],
});

export async function runGroundedSearch(query${isTs ? ': string' : ''}) {
  const result = await model.generateContent(query);
  const text = result.response.text();
  const sources =
    result.response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  return { text, sources };
}`;
  }

  if (options.pattern === 'functions') {
    return `import { initializeApp } from "firebase/app";
import { getAI, getGenerativeModel, ${backendClass}, Schema } from "firebase/ai";

${firebaseConfigBlock}

const ai = getAI(firebaseApp, { backend: ${backendCall} });

// Declara funciones que el modelo puede invocar con argumentos estructurados
const inventoryTool = {
  functionDeclarations: [
    {
      name: "consultarInventario",
      description: "Consulta disponibilidad y precio de un SKU en el catálogo.",
      parameters: Schema.object({
        properties: {
          sku: Schema.string({ description: "Código del producto, ej. MOLINO-48" }),
        },
      }),
    },
  ],
};

const model = getGenerativeModel(ai, {
  model: "${options.model}",
  tools: [inventoryTool],
});

export async function askWithTools(prompt${isTs ? ': string' : ''}) {
  const chat = model.startChat();
  const firstTurn = await chat.sendMessage(prompt);
  const calls = firstTurn.response.functionCalls();

  if (calls && calls.length > 0) {
    const call = calls[0];
    // Ejecuta tu función local o consulta de Firestore aquí
    const toolResult = { disponible: true, unidades: 14, precioUsd: 89 };
    const finalTurn = await chat.sendMessage([
      { functionResponse: { name: call.name, response: toolResult } },
    ]);
    return finalTurn.response.text();
  }

  return firstTurn.response.text();
}`;
  }

  if (options.pattern === 'hybrid') {
    return `import { initializeApp } from "firebase/app";
import { getAI, getGenerativeModel, ${backendClass}, InferenceMode } from "firebase/ai";

${firebaseConfigBlock}

const ai = getAI(firebaseApp, { backend: ${backendCall} });

// Inferencia híbrida: prioriza modelo local en navegador/dispositivo con respaldo en nube
const model = getGenerativeModel(ai, {
  model: "${options.model}",
  mode: InferenceMode.PREFER_ON_DEVICE,
});

export async function runHybridPrompt(prompt${isTs ? ': string' : ''})${isTs ? ': Promise<string>' : ''} {
  const result = await model.generateContent(prompt);
  return result.response.text();
}`;
  }

  if (options.pattern === 'templates') {
    return `import { initializeApp } from "firebase/app";
import { getAI, getTemplateGenerativeModel, ${backendClass} } from "firebase/ai";

${firebaseConfigBlock}

const ai = getAI(firebaseApp, { backend: ${backendCall} });

// Server Prompt Templates: el prompt e instrucciones viven en servidores de Firebase
const templateModel = getTemplateGenerativeModel(ai);

export async function runServerTemplate(userText${isTs ? ': string' : ''})${isTs ? ': Promise<string>' : ''} {
  const result = await templateModel.generateContent("resumen-soporte-v1", {
    idioma: "es-419",
    texto: userText,
  });
  return result.response.text();
}`;
  }

  if (options.pattern === 'storage') {
    return `import { initializeApp } from "firebase/app";
import { getAI, getGenerativeModel, ${backendClass} } from "firebase/ai";

${firebaseConfigBlock}

const ai = getAI(firebaseApp, { backend: ${backendCall} });
const model = getGenerativeModel(ai, { model: "${options.model}" });

// Analiza archivos pesados (PDF, video, audio, imágenes) directo desde Cloud Storage
export async function analyzeStorageFile(gsUri${isTs ? ': string' : ''}, prompt${isTs ? ': string' : ''})${
      isTs ? ': Promise<string>' : ''
    } {
  const filePart = {
    fileData: {
      mimeType: "application/pdf",
      fileUri: gsUri, // ej. "gs://${projectId}.firebasestorage.app/docs/guia.pdf"
    },
  };

  const result = await model.generateContent([prompt, filePart]);
  return result.response.text();
}`;
  }

  if (options.pattern === 'multimodal') {
    return `import { initializeApp } from "firebase/app";
import { getAI, getGenerativeModel, ${backendClass} } from "firebase/ai";

${firebaseConfigBlock}

const ai = getAI(firebaseApp, { backend: ${backendCall} });
const model = getGenerativeModel(ai, { model: "${options.model}" });

async function fileToGenerativePart(file${isTs ? ': File' : ''}) {
  const base64 = await new Promise${isTs ? '<string>' : ''}((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

  return {
    inlineData: { data: base64, mimeType: file.type },
  };
}

export async function analyzeImage(file${isTs ? ': File' : ''}, prompt${isTs ? ': string' : ''})${
      isTs ? ': Promise<string>' : ''
    } {
  const imagePart = await fileToGenerativePart(file);
  const result = await model.generateContent([prompt, imagePart]);
  return result.response.text();
}`;
  }

  // Default: 'text'
  return `import { initializeApp } from "firebase/app";
import { getAI, getGenerativeModel, ${backendClass} } from "firebase/ai";

${firebaseConfigBlock}

const ai = getAI(firebaseApp, { backend: ${backendCall} });
const model = getGenerativeModel(ai, {
  model: "${options.model}",${sysLine}
});

export async function runPrompt()${isTs ? ': Promise<string>' : ''} {
  const result = await model.generateContent("${promptText}");
  const text = result.response.text();
  console.log(text);
  return text;
}`;
}

export function getSuggestedFilename(pattern: SdkPattern, language: CodeLanguage): string {
  const ext = language === 'ts' ? 'ts' : 'js';
  const map: Record<SdkPattern, string> = {
    text: `firebase-ai-text.${ext}`,
    stream: `firebase-ai-stream.${ext}`,
    chat: `firebase-ai-chat.${ext}`,
    structured: `firebase-ai-schema.${ext}`,
    multimodal: `firebase-ai-multimodal.${ext}`,
    grounding: `firebase-ai-grounding.${ext}`,
    functions: `firebase-ai-functions.${ext}`,
    hybrid: `firebase-ai-hybrid.${ext}`,
    templates: `firebase-ai-templates.${ext}`,
    storage: `firebase-ai-storage.${ext}`,
    appcheck: `firebase-ai-appcheck.${ext}`,
  };
  return map[pattern];
}
