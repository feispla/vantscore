import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAiTaskFirestorePayload,
  buildMatchEventFirestorePayload,
  buildScoutingReportFirestorePayload,
  calculateSponsorRoi,
  fetchPlayerTelemetry,
  normalizeScoutingReport,
  publishDiscordAlert,
  VANTS_QUICK_TESTS,
} from './vantsCoreEngine';

test('fetchPlayerTelemetry returns verified mock stats for ViperX#LATAM and generic fallback for others', () => {
  const viper = fetchPlayerTelemetry('ViperX#LATAM', 'Valorant', 'LATAM');
  assert.equal(viper.source, 'verified_mock');
  assert.equal(viper.matchesAnalyzed, 45);
  assert.equal(viper.winRatePct, 64.5);
  assert.equal(viper.kdaRatio, 1.48);
  assert.equal(viper.avgCombatScore, 258.4);

  const generic = fetchPlayerTelemetry('Nova#NA', 'Valorant', 'NA');
  assert.equal(generic.source, 'regional_fallback');
  assert.equal(generic.playerTag, 'Nova#NA');
  assert.equal(generic.region, 'NA');
  assert.equal(generic.matchesAnalyzed, 30);
});

test('calculateSponsorRoi computes exact 30s blocks, impressions, and EMV USD for 600s & 15,000 viewers', () => {
  // 600s / 30s = 20 blocks; 20 * 15,000 = 300,000 impressions; (300,000 / 1000) * $18 = $5,400.00
  const roi = calculateSponsorRoi('RedPulse Gaming', 600, 15000, 18);
  assert.equal(roi.brandName, 'RedPulse Gaming');
  assert.equal(roi.exposureBlocks30s, 20);
  assert.equal(roi.equivalentImpressions, 300000);
  assert.equal(roi.estimatedMediaValueUsd, 5400);
});

test('publishDiscordAlert operates in safe simulated mode without leaking webhook URLs', () => {
  const alert = publishDiscordAlert('#anuncios-oficiales', 'VANTS avanza a la gran final 2-0.');
  assert.equal(alert.status, 'simulated');
  assert.equal(alert.channel, 'anuncios-oficiales');
  assert.ok(alert.payloadPreview.includes('VANTS avanza'));
});

test('normalizeScoutingReport clamps performanceScore to 0-100 and bounds list lengths', () => {
  const report = normalizeScoutingReport(
    {
      playerTag: 'ViperX#LATAM',
      gameTitle: 'Valorant',
      region: 'LATAM',
      performanceScore: 145,
      strengths: Array.from({ length: 15 }, (_, i) => `Fortaleza ${i}`),
      riskFactors: [],
      recommendation: 'Oferta Academia',
    },
    { playerTag: 'ViperX#LATAM', gameTitle: 'Valorant', region: 'LATAM' }
  );

  assert.equal(report.performanceScore, 100);
  assert.equal(report.strengths.length, 10);
  assert.equal(report.riskFactors.length, 1);
});

test('Firestore payload builders enforce pending_approval initial status and blueprint bounds', () => {
  const taskPayload = buildAiTaskFirestorePayload({
    ownerUid: 'uid_coach_1',
    organizationId: 'vants_global_hq',
    userRole: 'head_coach',
    prompt: 'Evalúa a ViperX#LATAM',
    targetAgent: 'scouting',
    priority: 9,
    reasoning: 'Scouting de jugador',
    toolName: 'fetchPlayerTelemetry',
    toolSummary: 'ACS 258.4',
    responseText: 'Recomendado para tryout.',
    engineMode: 'server_gateway',
  });
  assert.equal(taskPayload.status, 'pending_approval');
  assert.equal(taskPayload.priority, 5);

  const reportPayload = buildScoutingReportFirestorePayload({
    ownerUid: 'uid_coach_1',
    taskId: 'task_123',
    report: {
      playerTag: 'ViperX#LATAM',
      gameTitle: 'Valorant',
      region: 'LATAM',
      performanceScore: 89,
      strengths: ['ACS alto'],
      riskFactors: ['Sin LAN'],
      recommendation: 'Fichar Academia',
    },
  });
  assert.equal(reportPayload.status, 'pending_approval');
  assert.equal(reportPayload.taskId, 'task_123');

  const eventPayload = buildMatchEventFirestorePayload({
    ownerUid: 'uid_coach_1',
    provider: 'riot',
    gameTitle: 'Valorant',
    tournament: 'VANTS Masters',
    region: 'LATAM',
    mvpTag: 'ViperX#LATAM',
    score: '2-0',
    linkedTaskId: 'task_123',
  });
  assert.equal(eventPayload.status, 'processed');
  assert.equal(eventPayload.provider, 'riot');

  assert.ok(VANTS_QUICK_TESTS.length === 8);

  const platformTask = buildAiTaskFirestorePayload({
    ownerUid: 'uid_arch_1',
    organizationId: 'vants_global_hq',
    userRole: 'platform_architect',
    prompt: 'Sincroniza Web, Android y Desktop',
    targetAgent: 'platform_ops',
    priority: 5,
    reasoning: 'Arquitectura multiplataforma',
    toolName: 'inspectPlatformBlueprint',
    toolSummary: 'Web · Android · Desktop <= 115ms',
    responseText: 'Plano multiplataforma generado.',
    engineMode: 'server_gateway',
  });
  assert.equal(platformTask.userRole, 'platform_architect');
  assert.equal(platformTask.targetAgent, 'platform_ops');
  assert.equal(platformTask.status, 'pending_approval');

  const intelTask = buildAiTaskFirestorePayload({
    ownerUid: 'uid_dir_1',
    organizationId: 'vants_global_hq',
    userRole: 'esports_director',
    prompt: 'Benchmark vs Blitz y Faceit',
    targetAgent: 'competitive_intel',
    priority: 4,
    reasoning: 'Inteligencia competitiva',
    toolName: 'benchmarkCompetitors',
    toolSummary: 'Ventaja competitiva VANTS',
    responseText: 'Hoja de ruta ejecutiva.',
    engineMode: 'firebase_ai_logic',
  });
  assert.equal(intelTask.userRole, 'esports_director');
  assert.equal(intelTask.targetAgent, 'competitive_intel');
});
