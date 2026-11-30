import type {
  AndroidBuildFormat,
  BackendProvider,
  SdkPattern,
  TargetModelId,
} from '../data/presets';
import { escapeJsString, sanitizeProjectId } from './sdkGenerator';

export interface MobileSdkOptions {
  backend: BackendProvider;
  model: TargetModelId;
  pattern: SdkPattern;
  projectId?: string;
  storageBucket?: string;
  packageName?: string;
  bundleId?: string;
  reversedClientId?: string;
  vertexLocation?: string;
  prompt?: string;
  androidLanguage?: 'kotlin' | 'java';
}

export function sanitizeIdentifier(raw: string | undefined, fallback: string): string {
  const cleaned = (raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '');
  return cleaned || fallback;
}

export function getAndroidGradleSnippet(
  format: AndroidBuildFormat,
  packageName?: string
): {
  code: string;
  filename: string;
  hint: string;
} {
  const appId = sanitizeIdentifier(packageName, 'com.vants.app');

  if (format === 'groovy') {
    return {
      filename: 'app/build.gradle',
      hint: 'Gradle Groovy DSL: aplica el plugin google-services y usa Firebase BoM para gestionar versiones.',
      code: `plugins {
    id 'com.android.application'
    id 'com.google.gms.google-services'
}

android {
    namespace '${appId}'
    compileSdk 35

    defaultConfig {
        applicationId "${appId}"
        minSdk 23
        targetSdk 35
    }
}

dependencies {
    // Importa el BoM oficial de Firebase para Android
    implementation platform('com.google.firebase:firebase-bom:35.1.0')

    // Agrega el SDK de Firebase AI Logic
    implementation 'com.google.firebase:firebase-ai'

    // Recomendado para producción: Firebase App Check (Play Integrity)
    implementation 'com.google.firebase:firebase-appcheck-playintegrity'
    debugImplementation 'com.google.firebase:firebase-appcheck-debug'
}`,
    };
  }

  return {
    filename: 'app/build.gradle.kts',
    hint: 'Gradle Kotlin DSL: usa Firebase BoM (35.1.0+) y coloca google-services.json en app/google-services.json.',
    code: `plugins {
    id("com.android.application")
    id("com.google.gms.google-services")
}

android {
    namespace = "${appId}"
    compileSdk = 35

    defaultConfig {
        applicationId = "${appId}"
        minSdk = 23
        targetSdk = 35
    }
}

dependencies {
    // Importa el BoM oficial de Firebase para Android
    implementation(platform("com.google.firebase:firebase-bom:35.1.0"))

    // Agrega el SDK de Firebase AI Logic
    implementation("com.google.firebase:firebase-ai")

    // Recomendado para producción: Firebase App Check (Play Integrity)
    implementation("com.google.firebase:firebase-appcheck-playintegrity")
    debugImplementation("com.google.firebase:firebase-appcheck-debug")
}`,
  };
}

export function generateAndroidInitSnippet(options: {
  backend: BackendProvider;
  model: TargetModelId;
  androidLanguage?: 'kotlin' | 'java';
  packageName?: string;
  vertexLocation?: string;
}): string {
  const pkg = sanitizeIdentifier(options.packageName, 'com.vants.app');
  const loc = options.vertexLocation || 'us-central1';
  const backendExpr =
    options.backend === 'vertexai'
      ? `GenerativeBackend.vertexAI("${loc}")`
      : 'GenerativeBackend.googleAI()';

  if (options.androidLanguage === 'java') {
    return `package ${pkg}.ai;

import com.google.firebase.ai.FirebaseAI;
import com.google.firebase.ai.GenerativeModel;
import com.google.firebase.ai.java.GenerativeModelFutures;
import com.google.firebase.ai.type.GenerativeBackend;

public final class FirebaseAiClient {
    // Inicializa Firebase AI Logic (${options.backend === 'vertexai' ? 'Vertex AI' : 'Gemini Developer API'})
    public static GenerativeModelFutures createModel() {
        GenerativeModel ai = FirebaseAI.getInstance(${backendExpr})
                .generativeModel("${options.model}");
        return GenerativeModelFutures.from(ai);
    }
}`;
  }

  return `package ${pkg}.ai

import com.google.firebase.Firebase
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.GenerativeBackend

object FirebaseAiClient {
    // Inicializa Firebase AI Logic (${options.backend === 'vertexai' ? 'Vertex AI' : 'Gemini Developer API'})
    val model = Firebase.ai(backend = ${backendExpr})
        .generativeModel(modelName = "${options.model}")
}`;
}

export function generateAndroidAiCode(options: MobileSdkOptions): string {
  const pkg = sanitizeIdentifier(options.packageName, 'com.vants.app');
  const projectId = sanitizeProjectId(options.projectId);
  const bucket = options.storageBucket?.trim() || `${projectId}.firebasestorage.app`;
  const loc = options.vertexLocation || 'us-central1';
  const backendExpr =
    options.backend === 'vertexai'
      ? `GenerativeBackend.vertexAI("${loc}")`
      : 'GenerativeBackend.googleAI()';
  const promptText = escapeJsString(
    options.prompt?.trim() ||
      'Escribe una bienvenida breve para una app Android construida con Firebase AI Logic.'
  );

  if (options.androidLanguage === 'java') {
    if (options.pattern === 'appcheck') {
      return `package ${pkg};

import android.app.Application;
import com.google.firebase.FirebaseApp;
import com.google.firebase.appcheck.FirebaseAppCheck;
import com.google.firebase.appcheck.playintegrity.PlayIntegrityAppCheckProviderFactory;

public class MainApplication extends Application {
    @Override
    public void onCreate() {
        super.onCreate();
        FirebaseApp.initializeApp(this);
        FirebaseAppCheck appCheck = FirebaseAppCheck.getInstance();
        appCheck.installAppCheckProviderFactory(
            PlayIntegrityAppCheckProviderFactory.getInstance()
        );
    }
}`;
    }

    return `package ${pkg}.ai;

import com.google.common.util.concurrent.FutureCallback;
import com.google.common.util.concurrent.Futures;
import com.google.common.util.concurrent.ListenableFuture;
import com.google.firebase.ai.FirebaseAI;
import com.google.firebase.ai.GenerativeModel;
import com.google.firebase.ai.java.GenerativeModelFutures;
import com.google.firebase.ai.type.Content;
import com.google.firebase.ai.type.GenerateContentResponse;
import com.google.firebase.ai.type.GenerativeBackend;
import java.util.concurrent.Executor;

public class AiRepository {
    private final GenerativeModelFutures model;

    public AiRepository() {
        GenerativeModel gm = FirebaseAI.getInstance(${backendExpr})
                .generativeModel("${options.model}");
        this.model = GenerativeModelFutures.from(gm);
    }

    public void runPrompt(Executor executor, FutureCallback<GenerateContentResponse> callback) {
        Content prompt = new Content.Builder()
                .addText("${promptText}")
                .build();
        ListenableFuture<GenerateContentResponse> response = model.generateContent(prompt);
        Futures.addCallback(response, callback, executor);
    }
}`;
  }

  // Kotlin patterns
  if (options.pattern === 'stream') {
    return `package ${pkg}.ai

import com.google.firebase.Firebase
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.GenerativeBackend
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.mapNotNull

class AiStreamRepository {
    private val model = Firebase.ai(backend = ${backendExpr})
        .generativeModel(modelName = "${options.model}")

    fun streamPrompt(prompt: String = "${promptText}"): Flow<String> {
        return model.generateContentStream(prompt).mapNotNull { chunk -> chunk.text }
    }
}`;
  }

  if (options.pattern === 'chat') {
    return `package ${pkg}.ai

import com.google.firebase.Firebase
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.GenerativeBackend
import com.google.firebase.ai.type.content

class AiChatRepository {
    private val model = Firebase.ai(backend = ${backendExpr})
        .generativeModel(modelName = "${options.model}")

    private val chat = model.startChat(
        history = listOf(
            content(role = "user") { text("Hola, estoy integrando Firebase AI Logic en Android.") },
            content(role = "model") { text("¡Perfecto! Podemos usar Kotlin Coroutines con firebase-ai.") }
        )
    )

    suspend fun sendMessage(message: String = "${promptText}"): String {
        val response = chat.sendMessage(message)
        return response.text.orEmpty()
    }
}`;
  }

  if (options.pattern === 'structured') {
    return `package ${pkg}.ai

import com.google.firebase.Firebase
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.GenerativeBackend
import com.google.firebase.ai.type.Schema
import com.google.firebase.ai.type.generationConfig

class StructuredAiRepository {
    private val recipeSchema = Schema.obj(
        mapOf(
            "nombreReceta" to Schema.string(),
            "tiempoMinutos" to Schema.integer(),
            "ingredientes" to Schema.array(Schema.string()),
            "pasos" to Schema.array(Schema.string())
        )
    )

    private val model = Firebase.ai(backend = ${backendExpr})
        .generativeModel(
            modelName = "${options.model}",
            generationConfig = generationConfig {
                responseMimeType = "application/json"
                responseSchema = recipeSchema
            }
        )

    suspend fun generateJson(prompt: String = "${promptText}"): String {
        return model.generateContent(prompt).text.orEmpty()
    }
}`;
  }

  if (options.pattern === 'multimodal') {
    return `package ${pkg}.ai

import android.graphics.Bitmap
import com.google.firebase.Firebase
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.GenerativeBackend
import com.google.firebase.ai.type.content

class MultimodalRepository {
    private val model = Firebase.ai(backend = ${backendExpr})
        .generativeModel(modelName = "${options.model}")

    suspend fun analyzeImage(bitmap: Bitmap, prompt: String): String {
        val input = content {
            image(bitmap)
            text(prompt)
        }
        return model.generateContent(input).text.orEmpty()
    }
}`;
  }

  if (options.pattern === 'grounding') {
    return `package ${pkg}.ai

import com.google.firebase.Firebase
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.GenerativeBackend
import com.google.firebase.ai.type.Tool

class GroundedSearchRepository {
    private val model = Firebase.ai(backend = ${backendExpr})
        .generativeModel(
            modelName = "${options.model}",
            tools = listOf(Tool.googleSearch())
        )

    suspend fun askWithGoogleSearch(query: String): String {
        val response = model.generateContent(query)
        return response.text.orEmpty()
    }
}`;
  }

  if (options.pattern === 'functions') {
    return `package ${pkg}.ai

import com.google.firebase.Firebase
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.FunctionDeclaration
import com.google.firebase.ai.type.GenerativeBackend
import com.google.firebase.ai.type.Schema
import com.google.firebase.ai.type.Tool

class ToolCallingRepository {
    private val inventoryDeclaration = FunctionDeclaration(
        name = "consultarInventario",
        description = "Consulta disponibilidad y precio de un SKU en el catálogo.",
        parameters = mapOf("sku" to Schema.string("Código del producto, ej. MOLINO-48"))
    )

    private val model = Firebase.ai(backend = ${backendExpr})
        .generativeModel(
            modelName = "${options.model}",
            tools = listOf(Tool.functionDeclarations(listOf(inventoryDeclaration)))
        )

    suspend fun ask(prompt: String): String {
        val response = model.generateContent(prompt)
        val calls = response.functionCalls
        return if (calls.isNotEmpty()) {
            "Herramienta solicitada: \${calls.first().name} -> \${calls.first().args}"
        } else {
            response.text.orEmpty()
        }
    }
}`;
  }

  if (options.pattern === 'storage') {
    return `package ${pkg}.ai

import com.google.firebase.Firebase
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.GenerativeBackend
import com.google.firebase.ai.type.content

class StorageAiRepository {
    private val model = Firebase.ai(backend = ${backendExpr})
        .generativeModel(modelName = "${options.model}")

    suspend fun analyzePdfFromStorage(prompt: String): String {
        val input = content {
            fileData(
                uri = "gs://${bucket}/docs/guia.pdf",
                mimeType = "application/pdf"
            )
            text(prompt)
        }
        return model.generateContent(input).text.orEmpty()
    }
}`;
  }

  if (options.pattern === 'hybrid') {
    return `package ${pkg}.ai

import com.google.firebase.Firebase
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.GenerativeBackend
import com.google.firebase.ai.type.InferenceMode
import com.google.firebase.ai.type.onDeviceConfig

class HybridAiRepository {
    // Prioriza inferencia local (Gemini Nano en Android AICore) con respaldo automático en la nube
    private val model = Firebase.ai(backend = ${backendExpr})
        .generativeModel(
            modelName = "${options.model}",
            onDeviceConfig = onDeviceConfig(mode = InferenceMode.PREFER_ON_DEVICE)
        )

    suspend fun runHybrid(prompt: String): String {
        return model.generateContent(prompt).text.orEmpty()
    }
}`;
  }

  if (options.pattern === 'templates') {
    return `package ${pkg}.ai

import com.google.firebase.Firebase
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.GenerativeBackend

class ServerTemplateRepository {
    // Ejecuta una plantilla gestionada en Firebase Console sin exponer el prompt en el APK
    private val templateModel = Firebase.ai(backend = ${backendExpr})
        .templateGenerativeModel()

    suspend fun runTemplate(userText: String): String {
        val response = templateModel.generateContent(
            templateId = "resumen-soporte-v1",
            inputs = mapOf("idioma" to "es-419", "texto" to userText)
        )
        return response.text.orEmpty()
    }
}`;
  }

  if (options.pattern === 'appcheck') {
    return `package ${pkg}

import android.app.Application
import com.google.firebase.Firebase
import com.google.firebase.appcheck.appCheck
import com.google.firebase.appcheck.playintegrity.PlayIntegrityAppCheckProviderFactory
import com.google.firebase.initialize

class VantsApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        Firebase.initialize(context = this)

        // Protege tus cuotas de Firebase AI Logic con Play Integrity
        Firebase.appCheck.installAppCheckProviderFactory(
            PlayIntegrityAppCheckProviderFactory.getInstance()
        )
    }
}`;
  }

  // Default: text (Kotlin)
  return `package ${pkg}.ai

import com.google.firebase.Firebase
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.GenerativeBackend

class AiTextRepository {
    private val model = Firebase.ai(backend = ${backendExpr})
        .generativeModel(modelName = "${options.model}")

    suspend fun generateWelcome(prompt: String = "${promptText}"): String {
        val response = model.generateContent(prompt)
        return response.text.orEmpty()
    }
}`;
}

export function getIosInstallSnippet(options: {
  bundleId?: string;
  reversedClientId?: string;
}): {
  spmCode: string;
  infoPlistHint: string;
} {
  const bundle = sanitizeIdentifier(options.bundleId, 'com.vants.app');
  const reversed = sanitizeIdentifier(
    options.reversedClientId,
    'com.googleusercontent.apps.238603325169-54jupv0ba877epkevak76a66vnid3gqv'
  );

  return {
    spmCode: `// Swift Package Manager (Package.swift o Xcode > Add Package Dependencies)
// URL del repositorio: https://github.com/firebase/firebase-ios-sdk
// Bundle Identifier verificado: ${bundle}

dependencies: [
    .package(
        url: "https://github.com/firebase/firebase-ios-sdk.git",
        from: "12.5.0"
    )
],
targets: [
    .target(
        name: "VantsApp",
        dependencies: [
            .product(name: "FirebaseCore", package: "firebase-ios-sdk"),
            .product(name: "FirebaseAILogic", package: "firebase-ios-sdk"),
            .product(name: "FirebaseAppCheck", package: "firebase-ios-sdk")
        ]
    )
]`,
    infoPlistHint: `<!-- Opcional si usas Google Sign-In en Info.plist (CFBundleURLTypes) -->
<key>CFBundleURLTypes</key>
<array>
  <dict>
    <key>CFBundleTypeRole</key>
    <string>Editor</string>
    <key>CFBundleURLSchemes</key>
    <array>
      <string>${reversed}</string>
    </array>
  </dict>
</array>`,
  };
}

export function generateIosInitSnippet(options: {
  backend: BackendProvider;
  model: TargetModelId;
  vertexLocation?: string;
}): string {
  const loc = options.vertexLocation || 'us-central1';
  const backendExpr =
    options.backend === 'vertexai' ? `.vertexAI(location: "${loc}")` : '.googleAI()';

  return `import SwiftUI
import FirebaseCore
import FirebaseAILogic

@main
struct VantsApp: App {
    init() {
        // Lee automáticamente GoogleService-Info.plist del target principal
        FirebaseApp.configure()
    }

    var body: some Scene {
        WindowGroup {
            ContentView()
        }
    }
}

final class FirebaseAIService {
    // Inicializa Firebase AI Logic (${options.backend === 'vertexai' ? 'Vertex AI' : 'Gemini Developer API'})
    let ai = FirebaseAI.firebaseAI(backend: ${backendExpr})
    lazy var model = ai.generativeModel(modelName: "${options.model}")
}`;
}

export function generateIosAiCode(options: MobileSdkOptions): string {
  const projectId = sanitizeProjectId(options.projectId);
  const bucket = options.storageBucket?.trim() || `${projectId}.firebasestorage.app`;
  const loc = options.vertexLocation || 'us-central1';
  const backendExpr =
    options.backend === 'vertexai' ? `.vertexAI(location: "${loc}")` : '.googleAI()';
  const promptText = escapeJsString(
    options.prompt?.trim() ||
      'Escribe una bienvenida breve para una app iOS construida con Firebase AI Logic.'
  );

  if (options.pattern === 'stream') {
    return `import FirebaseCore
import FirebaseAILogic

final class AIStreamManager {
    private let model = FirebaseAI.firebaseAI(backend: ${backendExpr})
        .generativeModel(modelName: "${options.model}")

    func streamResponse(
        prompt: String = "${promptText}",
        onChunk: @MainActor @escaping (String) -> Void
    ) async throws {
        let contentStream = try model.generateContentStream(prompt)
        for try await chunk in contentStream {
            if let text = chunk.text {
                await onChunk(text)
            }
        }
    }
}`;
  }

  if (options.pattern === 'chat') {
    return `import FirebaseCore
import FirebaseAILogic

final class AIChatManager {
    private let model = FirebaseAI.firebaseAI(backend: ${backendExpr})
        .generativeModel(modelName: "${options.model}")

    private lazy var chat = model.startChat(history: [
        ModelContent(role: "user", parts: "Hola, estoy configurando Firebase AI Logic en iOS."),
        ModelContent(role: "model", parts: "¡Excelente! Podemos usar Swift async/await con FirebaseAILogic.")
    ])

    func sendMessage(_ message: String = "${promptText}") async throws -> String {
        let response = try await chat.sendMessage(message)
        return response.text ?? ""
    }
}`;
  }

  if (options.pattern === 'structured') {
    return `import FirebaseCore
import FirebaseAILogic

final class AIStructuredManager {
    private let recipeSchema = Schema.object(
        properties: [
            "nombreReceta": .string(),
            "tiempoMinutos": .integer(),
            "ingredientes": .array(items: .string()),
            "pasos": .array(items: .string())
        ]
    )

    private lazy var model = FirebaseAI.firebaseAI(backend: ${backendExpr})
        .generativeModel(
            modelName: "${options.model}",
            generationConfig: GenerationConfig(
                responseMIMEType: "application/json",
                responseSchema: recipeSchema
            )
        )

    func generateJSON(prompt: String = "${promptText}") async throws -> String {
        let response = try await model.generateContent(prompt)
        return response.text ?? "{}"
    }
}`;
  }

  if (options.pattern === 'multimodal') {
    return `import UIKit
import FirebaseCore
import FirebaseAILogic

final class AIMultimodalManager {
    private let model = FirebaseAI.firebaseAI(backend: ${backendExpr})
        .generativeModel(modelName: "${options.model}")

    func analyzeImage(_ image: UIImage, prompt: String) async throws -> String {
        let response = try await model.generateContent(image, prompt)
        return response.text ?? ""
    }
}`;
  }

  if (options.pattern === 'grounding') {
    return `import FirebaseCore
import FirebaseAILogic

final class AIGroundedSearchManager {
    private let model = FirebaseAI.firebaseAI(backend: ${backendExpr})
        .generativeModel(
            modelName: "${options.model}",
            tools: [.googleSearch()]
        )

    func searchWithGemini(query: String) async throws -> String {
        let response = try await model.generateContent(query)
        return response.text ?? ""
    }
}`;
  }

  if (options.pattern === 'functions') {
    return `import FirebaseCore
import FirebaseAILogic

final class AIToolsManager {
    private let inventoryTool = Tool.functionDeclarations([
        FunctionDeclaration(
            name: "consultarInventario",
            description: "Consulta disponibilidad y precio de un SKU en el catálogo.",
            parameters: [
                "sku": .string(description: "Código del producto, ej. MOLINO-48")
            ]
        )
    ])

    private lazy var model = FirebaseAI.firebaseAI(backend: ${backendExpr})
        .generativeModel(
            modelName: "${options.model}",
            tools: [inventoryTool]
        )

    func askWithTools(_ prompt: String) async throws -> String {
        let response = try await model.generateContent(prompt)
        if let call = response.functionCalls.first {
            return "Función solicitada: \\(call.name) con args \\(call.args)"
        }
        return response.text ?? ""
    }
}`;
  }

  if (options.pattern === 'storage') {
    return `import FirebaseCore
import FirebaseAILogic

final class AIStorageManager {
    private let model = FirebaseAI.firebaseAI(backend: ${backendExpr})
        .generativeModel(modelName: "${options.model}")

    func analyzeStorageDocument(prompt: String) async throws -> String {
        let pdf = FileDataPart(
            uri: "gs://${bucket}/docs/guia.pdf",
            mimeType: "application/pdf"
        )
        let response = try await model.generateContent(pdf, prompt)
        return response.text ?? ""
    }
}`;
  }

  if (options.pattern === 'hybrid') {
    return `import FirebaseCore
import FirebaseAILogic

final class AIHybridManager {
    // Inferencia híbrida en iOS: prioriza modelo en dispositivo con respaldo en la nube
    private let model = FirebaseAI.firebaseAI(backend: ${backendExpr})
        .generativeModel(
            modelName: "${options.model}",
            onDeviceConfig: OnDeviceConfig(mode: .preferOnDevice)
        )

    func generateHybrid(_ prompt: String) async throws -> String {
        let response = try await model.generateContent(prompt)
        return response.text ?? ""
    }
}`;
  }

  if (options.pattern === 'templates') {
    return `import FirebaseCore
import FirebaseAILogic

final class AIServerTemplateManager {
    // Server Prompt Templates: el prompt vive seguro en servidores de Firebase
    private let templateModel = FirebaseAI.firebaseAI(backend: ${backendExpr})
        .templateGenerativeModel()

    func runTemplate(userText: String) async throws -> String {
        let response = try await templateModel.generateContent(
            templateID: "resumen-soporte-v1",
            inputs: [
                "idioma": "es-419",
                "texto": userText
            ]
        )
        return response.text ?? ""
    }
}`;
  }

  if (options.pattern === 'appcheck') {
    return `import SwiftUI
import FirebaseCore
import FirebaseAppCheck

final class VantsAppCheckProviderFactory: NSObject, AppCheckProviderFactory {
    func createProvider(with app: FirebaseApp) -> AppCheckProvider? {
        #if targetEnvironment(simulator)
        return AppCheckDebugProvider(app: app)
        #else
        return AppAttestProvider(app: app)
        #endif
    }
}

@main
struct VantsApp: App {
    init() {
        // Configura App Check SIEMPRE antes de FirebaseApp.configure()
        AppCheck.setAppCheckProviderFactory(VantsAppCheckProviderFactory())
        FirebaseApp.configure()
    }

    var body: some Scene {
        WindowGroup {
            ContentView()
        }
    }
}`;
  }

  // Default: text (Swift)
  return `import FirebaseCore
import FirebaseAILogic

final class AIManager {
    private let model = FirebaseAI.firebaseAI(backend: ${backendExpr})
        .generativeModel(modelName: "${options.model}")

    func generateWelcome(prompt: String = "${promptText}") async throws -> String {
        let response = try await model.generateContent(prompt)
        return response.text ?? ""
    }
}`;
}

export function getMobileSuggestedFilename(
  platform: 'android' | 'ios',
  pattern: SdkPattern,
  androidLanguage: 'kotlin' | 'java' = 'kotlin'
): string {
  if (platform === 'ios') {
    const swiftMap: Record<SdkPattern, string> = {
      text: 'FirebaseAITextService.swift',
      stream: 'FirebaseAIStreamService.swift',
      chat: 'FirebaseAIChatService.swift',
      structured: 'FirebaseAISchemaService.swift',
      multimodal: 'FirebaseAIMultimodalService.swift',
      grounding: 'FirebaseAIGroundingService.swift',
      functions: 'FirebaseAIToolsService.swift',
      hybrid: 'FirebaseAIHybridService.swift',
      templates: 'FirebaseAITemplatesService.swift',
      storage: 'FirebaseAIStorageService.swift',
      appcheck: 'VantsAppCheck.swift',
    };
    return swiftMap[pattern];
  }

  const ext = androidLanguage === 'java' ? 'java' : 'kt';
  const androidMap: Record<SdkPattern, string> = {
    text: `FirebaseAiTextRepository.${ext}`,
    stream: `FirebaseAiStreamRepository.${ext}`,
    chat: `FirebaseAiChatRepository.${ext}`,
    structured: `FirebaseAiSchemaRepository.${ext}`,
    multimodal: `FirebaseAiMultimodalRepository.${ext}`,
    grounding: `FirebaseAiGroundingRepository.${ext}`,
    functions: `FirebaseAiToolsRepository.${ext}`,
    hybrid: `FirebaseAiHybridRepository.${ext}`,
    templates: `FirebaseAiTemplatesRepository.${ext}`,
    storage: `FirebaseAiStorageRepository.${ext}`,
    appcheck: `VantsApplication.${ext}`,
  };
  return androidMap[pattern];
}
