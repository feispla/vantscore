import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildNexusOsZipEntries,
  calculateSponsorRoi,
  DEFAULT_NEXUS_REPO_CONFIG,
  evaluateHumanApprovalGuardrail,
  fetchPlayerTelemetry,
  formatDiscordAlertPreview,
  isAllowedDiscordWebhookUrl,
} from './nexusOrchestratorKit';
import { buildZipBytes } from './zipBuilder';

test('fetchPlayerTelemetry returns verified ViperX#LATAM telemetry matching spec', () => {
  const result = fetchPlayerTelemetry('ViperX#LATAM', 'Valorant', 'LATAM');
  assert.equal(result.source, 'verified_telemetry');
  assert.equal(result.matches_analyzed, 45);
  assert.equal(result.win_rate_pct, 64.5);
  assert.equal(result.kda_ratio, 1.48);
  assert.equal(result.headshot_pct, 31.2);
  assert.equal(result.avg_combat_score, 258.4);
  assert.equal(result.clutch_win_rate_pct, 29.0);
});

test('fetchPlayerTelemetry returns regional baseline for unknown tags', () => {
  const result = fetchPlayerTelemetry('Shadow#BR', 'Valorant', 'BR');
  assert.equal(result.source, 'regional_baseline');
  assert.equal(result.player_tag, 'Shadow#BR');
  assert.equal(result.region, 'BR');
  assert.equal(result.matches_analyzed, 30);
  assert.equal(result.win_rate_pct, 53.0);
  assert.equal(result.kda_ratio, 1.15);
  assert.equal(result.avg_combat_score, 210.0);
});

test('calculateSponsorRoi computes exact 30s block impressions and EMV USD', () => {
  // 300s / 30s = 10 blocks * 50,000 viewers = 500,000 impressions; (500,000 / 1000) * 18 = $9,000
  const roi = calculateSponsorRoi({
    brandName: 'HyperGear Energy',
    logoScreenSeconds: 300,
    avgConcurrentViewers: 50000,
    cpmUsd: 18,
  });
  assert.equal(roi.brand, 'HyperGear Energy');
  assert.equal(roi.exposure_blocks_30s, 10);
  assert.equal(roi.equivalent_impressions, 500000);
  assert.equal(roi.estimated_media_value_usd, 9000);
});

test('calculateSponsorRoi clamps negative inputs safely', () => {
  const roi = calculateSponsorRoi({
    brandName: 'TestBrand',
    logoScreenSeconds: -120,
    avgConcurrentViewers: -500,
    cpmUsd: -10,
  });
  assert.equal(roi.logo_screen_seconds, 0);
  assert.equal(roi.avg_concurrent_viewers, 0);
  assert.equal(roi.equivalent_impressions, 0);
  assert.equal(roi.estimated_media_value_usd, 0);
});

test('evaluateHumanApprovalGuardrail enforces HITL on signings, sponsor pitches, and Discord alerts', () => {
  const scoutingHitl = evaluateHumanApprovalGuardrail(
    'scouting',
    'Analiza a ViperX#LATAM y recomienda si debemos ficharlo para la academia.',
    ['fetch_player_telemetry']
  );
  assert.equal(scoutingHitl.required, true);
  assert.equal(scoutingHitl.category, 'contrato_fichaje');

  const sponsorHitl = evaluateHumanApprovalGuardrail(
    'sponsorship',
    'Calcula ROI para propuesta comercial al CMO.',
    ['calculate_sponsor_roi']
  );
  assert.equal(sponsorHitl.required, true);
  assert.equal(sponsorHitl.category, 'patrocinio_comercial');

  const communityHitl = evaluateHumanApprovalGuardrail(
    'community',
    'Publica alerta en Discord',
    ['publish_discord_alert']
  );
  assert.equal(communityHitl.required, true);
  assert.equal(communityHitl.category, 'anuncio_oficial');

  const readOnly = evaluateHumanApprovalGuardrail(
    'scouting',
    'Resume el mapa Ascent del último entrenamiento.',
    []
  );
  assert.equal(readOnly.required, false);
  assert.equal(readOnly.category, 'solo_lectura');
});

test('isAllowedDiscordWebhookUrl accepts only HTTPS Discord webhook endpoints', () => {
  assert.equal(
    isAllowedDiscordWebhookUrl('https://discord.com/api/webhooks/123456/token'),
    true
  );
  assert.equal(isAllowedDiscordWebhookUrl('http://127.0.0.1:8000/api/webhooks/1'), false);
  assert.equal(isAllowedDiscordWebhookUrl('https://example.com/api/webhooks/1'), false);
  assert.equal(isAllowedDiscordWebhookUrl(''), false);
});

test('formatDiscordAlertPreview truncates message preview to 120 chars', () => {
  const longMessage = 'A'.repeat(200);
  const preview = formatDiscordAlertPreview('#anuncios', longMessage);
  assert.equal(preview.status, 'simulated');
  assert.equal(preview.channel, 'anuncios');
  assert.equal(preview.payload_preview.length, 120);
});

test('buildNexusOsZipEntries packages complete Python repo with live config and zero secrets', () => {
  const entries = buildNexusOsZipEntries({
    ...DEFAULT_NEXUS_REPO_CONFIG,
    organizationId: 'vants_global_hq',
    routerModel: 'gemini-2.5-flash',
    expertModel: 'gemini-2.5-pro',
    defaultCpmUsd: 22.5,
    redisTtlMinutes: 20,
    apiPort: 8080,
  });

  const paths = entries.map((e) => e.path);
  assert.ok(paths.includes('nexus_os/main.py'));
  assert.ok(paths.includes('nexus_os/models/schemas.py'));
  assert.ok(paths.includes('nexus_os/tools/esports_tools.py'));
  assert.ok(paths.includes('nexus_os/agents/core.py'));
  assert.ok(paths.includes('nexus_os/requirements.txt'));
  assert.ok(paths.includes('nexus_os/.env.example'));
  assert.ok(paths.includes('nexus_os/README.md'));

  const envFile = entries.find((e) => e.path === 'nexus_os/.env.example')!;
  assert.ok(envFile.content.includes('GEMINI_API_KEY=\n'));
  assert.ok(envFile.content.includes('NEXUS_ORG_ID=vants_global_hq'));
  assert.ok(envFile.content.includes('REDIS_TTL_SECONDS=1200'));

  const toolsFile = entries.find((e) => e.path === 'nexus_os/tools/esports_tools.py')!;
  assert.ok(toolsFile.content.includes('cpm_usd: float = 22.5'));

  const zipBytes = buildZipBytes(entries);
  assert.equal(zipBytes[0], 0x50); // 'P'
  assert.equal(zipBytes[1], 0x4b); // 'K'
  assert.ok(zipBytes.length > 2000);
});
