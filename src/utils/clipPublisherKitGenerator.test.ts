import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildClipPublisherZipEntries,
  DEFAULT_CLIP_PUBLISHER_CONFIG,
  generateBanterDesktopMainPatchJs,
  generateTiktokUploaderPy,
  generateVantsClipperPatchPy,
  simulateClipPipeline,
} from './clipPublisherKitGenerator';
import { buildZipBytes } from './zipBuilder';

test('generateTiktokUploaderPy implements PKCE OAuth and TikTok Content Posting API v2 without hardcoded secrets', () => {
  const py = generateTiktokUploaderPy({
    ...DEFAULT_CLIP_PUBLISHER_CONFIG,
    tiktokRedirectPort: 8777,
    tiktokPrivacy: 'SELF_ONLY',
  });
  assert.match(py, /code_challenge_method": "S256"/);
  assert.match(py, /open\.tiktokapis\.com\/v2\/post\/publish\/video\/init\//);
  assert.match(py, /Content-Range/);
  assert.match(py, /TIKTOK_CLIENT_KEY/);
  assert.match(py, /TIKTOK_CLIENT_SECRET/);
  assert.match(py, /http:\/\/localhost:8777\/callback/);
});

test('generateBanterDesktopMainPatchJs validates clip paths and uses spawn without shell', () => {
  const js = generateBanterDesktopMainPatchJs();
  assert.match(js, /isInsideAllowedRoots/);
  assert.match(js, /shell: false/);
  assert.match(js, /vants:publish-clip/);
  assert.match(js, /vants:set-auto-publish/);
});

test('generateVantsClipperPatchPy integrates subir_tiktok_video with subir_youtube_short', () => {
  const patch = generateVantsClipperPatchPy(DEFAULT_CLIP_PUBLISHER_CONFIG);
  assert.match(patch, /from tiktok_uploader import subir_tiktok_video/);
  assert.match(patch, /subir_youtube_short/);
  assert.match(patch, /subir_tiktok_video/);
  assert.match(patch, /--publicar-archivo/);
});

test('buildClipPublisherZipEntries creates valid 6-file PKZIP kit', () => {
  const entries = buildClipPublisherZipEntries(DEFAULT_CLIP_PUBLISHER_CONFIG);
  assert.equal(entries.length, 6);
  const zip = buildZipBytes(entries);
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  assert.equal(view.getUint32(0, true), 0x04034b50);
  assert.equal(view.getUint32(zip.length - 22, true), 0x06054b50);
  assert.equal(view.getUint16(zip.length - 12, true), 6);
});

test('simulateClipPipeline accurately models full publish, missing secrets, quota exhaustion, and missing FFmpeg', () => {
  const full = simulateClipPipeline({
    game: 'VALORANT',
    filename: 'clutch_1v4.mp4',
    config: DEFAULT_CLIP_PUBLISHER_CONFIG,
    ffmpegInstalled: true,
    hasYoutubeSecret: true,
    hasTiktokSecret: true,
    hasDailyQuota: true,
  });
  assert.equal(full.overall, 'published');
  assert.ok(full.youtubeUrl);
  assert.ok(full.tiktokPublishId);

  const noTiktok = simulateClipPipeline({
    game: 'CS2',
    filename: 'awp_3k.mp4',
    config: DEFAULT_CLIP_PUBLISHER_CONFIG,
    ffmpegInstalled: true,
    hasYoutubeSecret: true,
    hasTiktokSecret: false,
    hasDailyQuota: true,
  });
  assert.equal(noTiktok.overall, 'published');
  assert.ok(noTiktok.youtubeUrl);
  assert.equal(noTiktok.tiktokPublishId, null);
  assert.equal(noTiktok.steps.find((s) => s.id === 'tiktok')?.status, 'error');

  const noQuota = simulateClipPipeline({
    game: 'Fortnite',
    filename: 'win.mp4',
    config: DEFAULT_CLIP_PUBLISHER_CONFIG,
    ffmpegInstalled: true,
    hasYoutubeSecret: true,
    hasTiktokSecret: true,
    hasDailyQuota: false,
  });
  assert.equal(noQuota.overall, 'saved_local_only');

  const noFfmpeg = simulateClipPipeline({
    game: 'VALORANT',
    filename: 'ace.mp4',
    config: DEFAULT_CLIP_PUBLISHER_CONFIG,
    ffmpegInstalled: false,
    hasYoutubeSecret: true,
    hasTiktokSecret: true,
    hasDailyQuota: true,
  });
  assert.equal(noFfmpeg.overall, 'blocked');
});
