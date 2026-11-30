import test from 'node:test';
import assert from 'node:assert/strict';
import {
  benchmarkCompetitors,
  buildOmniSdkZipEntries,
  COMPETITOR_MATRIX_ROWS,
  INDUSTRY_PLAYBOOKS,
  inspectPlatformBlueprint,
  OMNI_PLATFORM_SPECS,
  simulateMatchupPlan,
} from './vantsOmniEngine';
import { buildZipBytes } from './zipBuilder';

test('simulateMatchupPlan returns bounded win rate and game-specific tactical arrays', () => {
  const valPlan = simulateMatchupPlan('Valorant', 'Ascent / Bo3', 'Agresión temprana', 'LATAM');
  assert.equal(valPlan.gameTitle, 'Valorant');
  assert.ok(valPlan.projectedWinRatePct >= 42 && valPlan.projectedWinRatePct <= 78);
  assert.ok(valPlan.draftPriority.length >= 3);
  assert.ok(valPlan.counterActions.length >= 3);

  const mobaPlan = simulateMatchupPlan('Mobile Legends', 'Bo5 Playoffs', 'Macro lento', 'LATAM');
  assert.equal(mobaPlan.gameTitle, 'Mobile Legends');
  assert.match(mobaPlan.scrimFocus, /Lord|oro/i);
});

test('inspectPlatformBlueprint covers web, android, desktop, and all platforms with valid latency budgets', () => {
  const platforms = ['web', 'android', 'desktop', 'all'] as const;
  for (const platform of platforms) {
    const bp = inspectPlatformBlueprint(platform, 'Sincronización en torneos');
    assert.equal(bp.platform, platform);
    assert.ok(bp.targetLatencyMs > 0 && bp.targetLatencyMs <= 200);
    assert.ok(bp.securityControls.length >= 3);
    assert.ok(bp.syncArchitecture.length >= 3);
    assert.ok(bp.deliverables.length >= 3);
  }
  const androidBp = inspectPlatformBlueprint('android', 'Esports móvil');
  assert.match(androidBp.stackSummary, /Play Integrity/i);
});

test('benchmarkCompetitors produces structured differentiation levers and competitor weaknesses', () => {
  const result = benchmarkCompetitors('Clubes Pro', 'Blitz / Mobalytics');
  assert.equal(result.vertical, 'Clubes Pro');
  assert.equal(result.primaryCompetitor, 'Blitz / Mobalytics');
  assert.ok(result.differentiationLevers.length >= 4);
  assert.ok(result.competitorWeaknesses.length >= 3);
  assert.ok(result.monetizationAngle.length > 20);
});

test('OMNI_PLATFORM_SPECS, COMPETITOR_MATRIX_ROWS, and INDUSTRY_PLAYBOOKS are complete', () => {
  assert.deepEqual(
    OMNI_PLATFORM_SPECS.map((s) => s.id),
    ['web', 'android', 'desktop']
  );
  assert.ok(COMPETITOR_MATRIX_ROWS.length >= 6);
  assert.ok(INDUSTRY_PLAYBOOKS.length >= 4);
});

test('buildOmniSdkZipEntries builds a valid PKZIP archive containing Web, Android, and Desktop starter files without secrets', () => {
  const entries = buildOmniSdkZipEntries('semiotic-ion-508913-r1');
  assert.equal(entries.length, 6);
  const paths = entries.map((e) => e.path);
  assert.ok(paths.includes('vants-omni-sdk/web/vantsWebClient.ts'));
  assert.ok(paths.includes('vants-omni-sdk/android/VantsCoreClient.kt'));
  assert.ok(paths.includes('vants-omni-sdk/desktop/vantsDesktopBridge.ts'));

  for (const entry of entries) {
    assert.doesNotMatch(entry.content, /AIza[0-9A-Za-z_-]{20,}/);
    assert.doesNotMatch(entry.content, /6Le[0-9A-Za-z_-]{20,}/);
  }

  const zipBytes = buildZipBytes(entries);
  assert.equal(zipBytes[0], 0x50); // 'P'
  assert.equal(zipBytes[1], 0x4b); // 'K'
  assert.ok(zipBytes.length > 1000);
});
