import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateFirebaseAiCode,
  generateInitSnippet,
  getInstallCommand,
  getSuggestedFilename,
  sanitizeProjectId,
} from './sdkGenerator';
import { parseMarkdownBlocks, tokenizeInlineMarkdown } from './markdown';

test('sanitizeProjectId normalizes invalid characters and falls back cleanly', () => {
  assert.equal(sanitizeProjectId('Mi Proyecto_2026!'), 'mi-proyecto-2026');
  assert.equal(sanitizeProjectId('   '), 'mi-proyecto-firebase');
  assert.equal(sanitizeProjectId(undefined), 'mi-proyecto-firebase');
});

test('getInstallCommand returns exact commands for npm, yarn, pnpm, and cdn', () => {
  assert.equal(getInstallCommand('npm').command, 'npm install firebase');
  assert.equal(getInstallCommand('yarn').command, 'yarn add firebase');
  assert.equal(getInstallCommand('pnpm').command, 'pnpm add firebase');
  assert.match(getInstallCommand('cdn').command, /firebase-ai\.js/);
});

test('generateInitSnippet toggles GoogleAIBackend and VertexAIBackend accurately', () => {
  const devCode = generateInitSnippet({
    backend: 'googleai',
    model: 'gemini-2.5-flash',
    projectId: 'tienda-cafe',
  });
  assert.match(devCode, /GoogleAIBackend/);
  assert.match(devCode, /new GoogleAIBackend\(\)/);
  assert.match(devCode, /projectId: "tienda-cafe"/);

  const vertexCode = generateInitSnippet({
    backend: 'vertexai',
    model: 'gemini-2.5-pro',
    projectId: 'empresa-prod',
    vertexLocation: 'us-central1',
  });
  assert.match(vertexCode, /VertexAIBackend/);
  assert.match(vertexCode, /new VertexAIBackend\("us-central1"\)/);
  assert.match(vertexCode, /model: "gemini-2\.5-pro"/);
});

test('generateFirebaseAiCode emits valid TS/JS patterns for stream, chat, structured, multimodal, and appcheck', () => {
  const streamTs = generateFirebaseAiCode({
    backend: 'googleai',
    model: 'gemini-2.5-flash',
    pattern: 'stream',
    language: 'ts',
    prompt: 'Hola "Firebase"',
  });
  assert.match(streamTs, /generateContentStream/);
  assert.match(streamTs, /onChunk: \(text: string\) => void/);
  assert.match(streamTs, /Hola \\"Firebase\\"/);

  const structuredJs = generateFirebaseAiCode({
    backend: 'googleai',
    model: 'gemini-2.5-flash',
    pattern: 'structured',
    language: 'js',
    structuredPresetId: 'tasks',
  });
  assert.match(structuredJs, /Schema\.object/);
  assert.match(structuredJs, /responseSchema: sprintSchema/);
  assert.doesNotMatch(structuredJs, /: Promise</);

  const appCheckCode = generateFirebaseAiCode({
    backend: 'vertexai',
    model: 'gemini-2.5-pro',
    pattern: 'appcheck',
    language: 'ts',
  });
  assert.match(appCheckCode, /initializeAppCheck/);
  assert.match(appCheckCode, /ReCaptchaEnterpriseProvider/);
  assert.match(appCheckCode, /VertexAIBackend/);

  assert.equal(getSuggestedFilename('multimodal', 'ts'), 'firebase-ai-multimodal.ts');
  assert.equal(getSuggestedFilename('chat', 'js'), 'firebase-ai-chat.js');
});

test('parseMarkdownBlocks and tokenizeInlineMarkdown parse headings, lists, code, and inline styles safely', () => {
  const md = `## Paso 1\n\nUsa **getAI** con \`GoogleAIBackend\`.\n\n- Instalar SDK\n- Configurar App Check\n\n\`\`\`ts\nconst x = 1;\n\`\`\``;
  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks.length, 4);
  assert.deepEqual(blocks[0], { type: 'heading', level: 2, text: 'Paso 1' });
  assert.equal(blocks[2].type, 'list');
  assert.deepEqual(blocks[3], { type: 'code', language: 'ts', content: 'const x = 1;' });

  const tokens = tokenizeInlineMarkdown('Usa **getAI** con `GoogleAIBackend` y *prompts* claros.');
  assert.deepEqual(tokens, [
    { type: 'text', value: 'Usa ' },
    { type: 'bold', value: 'getAI' },
    { type: 'text', value: ' con ' },
    { type: 'code', value: 'GoogleAIBackend' },
    { type: 'text', value: ' y ' },
    { type: 'italic', value: 'prompts' },
    { type: 'text', value: ' claros.' },
  ]);
});

test('generateFirebaseAiCode supports grounding, function calling, hybrid inference, templates, and storage', () => {
  const grounding = generateFirebaseAiCode({
    backend: 'googleai',
    model: 'gemini-2.5-flash',
    pattern: 'grounding',
    language: 'ts',
  });
  assert.match(grounding, /googleSearch: \{\}/);

  const functions = generateFirebaseAiCode({
    backend: 'googleai',
    model: 'gemini-2.5-flash',
    pattern: 'functions',
    language: 'ts',
  });
  assert.match(functions, /functionDeclarations/);
  assert.match(functions, /functionResponse/);

  const hybrid = generateFirebaseAiCode({
    backend: 'googleai',
    model: 'gemini-2.5-flash',
    pattern: 'hybrid',
    language: 'ts',
  });
  assert.match(hybrid, /InferenceMode\.PREFER_ON_DEVICE/);

  const templates = generateFirebaseAiCode({
    backend: 'googleai',
    model: 'gemini-2.5-flash',
    pattern: 'templates',
    language: 'ts',
  });
  assert.match(templates, /getTemplateGenerativeModel/);

  const storage = generateFirebaseAiCode({
    backend: 'vertexai',
    model: 'gemini-2.5-pro',
    pattern: 'storage',
    language: 'ts',
    projectId: 'mi-bucket-demo',
  });
  assert.match(storage, /fileData/);
  assert.match(storage, /gs:\/\/mi-bucket-demo\.firebasestorage\.app/);
  assert.equal(getSuggestedFilename('hybrid', 'ts'), 'firebase-ai-hybrid.ts');
});
