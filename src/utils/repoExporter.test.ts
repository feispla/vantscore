import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'path';
import { collectFullRepoZipEntries, isSafeRepoExportPath } from './repoExporter';
import { buildZipBytes } from './zipBuilder';

test('isSafeRepoExportPath blocks secrets, .git, node_modules, path traversal, and chat screenshots', () => {
  assert.equal(isSafeRepoExportPath('package.json'), true);
  assert.equal(isSafeRepoExportPath('.env.example'), true);
  assert.equal(isSafeRepoExportPath('src/App.tsx'), true);
  assert.equal(isSafeRepoExportPath('public/assets/aistudio/google-services_4800a044.json'), true);

  assert.equal(isSafeRepoExportPath('.env'), false);
  assert.equal(isSafeRepoExportPath('.env.local'), false);
  assert.equal(isSafeRepoExportPath('.env.production'), false);
  assert.equal(isSafeRepoExportPath('.git/config'), false);
  assert.equal(isSafeRepoExportPath('node_modules/react/index.js'), false);
  assert.equal(isSafeRepoExportPath('.playwright-cli/r1.png'), false);
  assert.equal(isSafeRepoExportPath('.aistudio/secret.json'), false);
  assert.equal(isSafeRepoExportPath('../outside.txt'), false);
  assert.equal(isSafeRepoExportPath('public/assets/aistudio/image_2299d6f3.png'), false);
});

test('collectFullRepoZipEntries packages complete VANTS Core project cleanly into a valid PKZIP archive', () => {
  const entries = collectFullRepoZipEntries(path.resolve(process.cwd()));
  const paths = entries.map((e) => e.path);

  assert.ok(paths.includes('package.json'));
  assert.ok(paths.includes('server.ts'));
  assert.ok(paths.includes('firestore.rules'));
  assert.ok(paths.includes('.env.example'));
  assert.ok(paths.includes('src/App.tsx'));
  assert.ok(paths.includes('src/utils/vantsOmniEngine.ts'));

  assert.equal(paths.some((p) => p === '.env' || p.startsWith('.env.') && p !== '.env.example'), false);
  assert.equal(paths.some((p) => p.startsWith('.git/') || p.startsWith('node_modules/')), false);
  assert.equal(paths.some((p) => /^public\/assets\/aistudio\/image_.*\.png$/i.test(p)), false);

  const zipBytes = buildZipBytes(entries);
  assert.equal(zipBytes[0], 0x50); // 'P'
  assert.equal(zipBytes[1], 0x4b); // 'K'
  assert.ok(zipBytes.length > 50_000);
});
