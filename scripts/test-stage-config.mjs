import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const bundle = await build({
  stdin: {
    loader: 'ts',
    resolveDir: process.cwd(),
    contents: `
      export * from './src/lib/stageConfig';
      export * from './src/lib/promptParts';
    `,
  },
  bundle: true,
  format: 'esm',
  write: false,
});

const tempFile = join(tmpdir(), `inuchat-stage-config-${Date.now()}.mjs`);
writeFileSync(tempFile, bundle.outputFiles[0].text, 'utf8');

try {
  const mod = await import(pathToFileURL(tempFile).href);

  // 1. Default & normalization
  const def = mod.createDefaultStageConfig();
  assert.equal(def.enabled, false);
  assert.equal(def.default_mode, 'standard');
  assert.equal(def.default_cut_mode, 'paragraph');
  assert.equal(def.breathing_enabled, true);
  assert.equal(def.ui.dialogue_shape, 'nikke');
  assert.equal(mod.hasCustomStageConfig(def), false);

  const normalized = mod.normalizeStageConfig({
    enabled: true,
    default_mode: 'stage',
    default_cut_mode: 'sentence',
    breathing_enabled: false,
    ui: {
      dialogue_shape: 'tactical',
      status_style: 'noir',
      accent_color: '#FF00AA',
      panel_bg_color: 'invalid',
      text_color: '#ffffff',
      use_theme_colors: true,
    },
    characters: [
      {
        id: 'c1',
        name: '루시',
        full_name: '루시 하퍼트',
        color: '#f472b6',
        default_image_url: 'https://example.com/lucy_base.png',
        scale: 300,
        offset_y: -99,
        emotions: [
          { id: 'e1', name: '웃음', image_url: 'https://example.com/lucy_smile.png' },
        ],
      },
    ],
    locations: [
      {
        id: 'l1',
        name: '연구 기지',
        description: '본부',
        day_image_url: 'https://example.com/base_day.jpg',
        night_image_url: '',
      },
    ],
    cutscenes: [
      {
        id: 'cg1',
        name: '고별',
        category: 'death',
        description: '엔딩',
        image_url: 'https://example.com/cg.jpg',
      },
    ],
  });

  assert.equal(mod.hasCustomStageConfig(normalized), true);
  assert.equal(normalized.characters[0].scale, 150, 'scale clamped to max 150');
  assert.equal(normalized.characters[0].offset_y, -30, 'offset_y clamped to min -30');
  assert.equal(normalized.ui.accent_color, '#ff00aa');
  assert.equal(normalized.ui.panel_bg_color, mod.DEFAULT_STAGE_UI.panel_bg_color, 'invalid hex falls back');
  assert.equal(normalized.ui.status_style, 'noir');

  // 2. Speaker matching (short name, full name, compact spacing)
  const chars = normalized.characters;
  assert.equal(mod.findStageCharacterBySpeaker(chars, '루시')?.id, 'c1');
  assert.equal(mod.findStageCharacterBySpeaker(chars, '루시 하퍼트')?.id, 'c1');
  assert.equal(mod.findStageCharacterBySpeaker(chars, '루시하퍼트')?.id, 'c1');
  assert.equal(mod.findStageCharacterBySpeaker(chars, '없는인물'), null);

  // 3. Emotion lookup & automatic fallback to default_image_url
  assert.equal(mod.resolveCharacterImageUrl(chars[0], '웃음'), 'https://example.com/lucy_smile.png');
  assert.equal(mod.resolveCharacterImageUrl(chars[0], '분노'), 'https://example.com/lucy_base.png', 'unlisted emotion falls back to default image');
  assert.equal(mod.resolveCharacterImageUrl(chars[0], '기본'), 'https://example.com/lucy_base.png');

  // 4. Location day/night and orientation fallback
  assert.equal(mod.resolveLocationImageUrl(normalized.locations[0], 'day'), 'https://example.com/base_day.jpg');
  assert.equal(mod.resolveLocationImageUrl(normalized.locations[0], 'night'), 'https://example.com/base_day.jpg', 'missing night falls back to day');
  assert.deepEqual(
    mod.resolveLocationBackground(normalized.locations[0], 'day', 'landscape'),
    { imageUrl: 'https://example.com/base_day.jpg', matchedOrientation: true },
  );
  assert.deepEqual(
    mod.resolveLocationBackground(normalized.locations[0], 'day', 'portrait'),
    { imageUrl: 'https://example.com/base_day.jpg', matchedOrientation: false },
    'missing portrait triggers blurred margin fallback with landscape image',
  );
  const dualLoc = {
    ...normalized.locations[0],
    day_portrait_url: 'https://example.com/base_day_tall.jpg',
    night_portrait_url: 'https://example.com/base_night_tall.jpg',
  };
  assert.deepEqual(
    mod.resolveLocationBackground(dualLoc, 'night', 'portrait'),
    { imageUrl: 'https://example.com/base_night_tall.jpg', matchedOrientation: true },
  );

  // 5. External URL validation
  assert.equal(mod.isValidExternalImageUrl('https://igx.kr/u/crc/j/c'), true);
  assert.equal(mod.isValidExternalImageUrl('http://example.com/a.png'), true);
  assert.equal(mod.isValidExternalImageUrl('javascript:alert(1)'), false);
  assert.equal(mod.isValidExternalImageUrl('not-a-url'), false);

  // 6. Prompt part mode scoping
  const parts = [
    { id: '1', name: '세계관', type: 'world', body: '공통 세계관' },
    { id: '2', name: '일반 출력', type: 'system', scope: 'standard', body: '일반 모드 규칙' },
    { id: '3', name: '스테이지 출력', type: 'system', scope: 'stage', body: '스테이지 태그 규칙' },
  ];
  assert.equal(mod.hasScopedParts(parts), true);
  assert.equal(mod.joinParts(parts), '공통 세계관\n\n일반 모드 규칙');
  assert.equal(mod.joinPartsForMode(parts, 'standard'), '공통 세계관\n\n일반 모드 규칙');
  assert.equal(mod.joinPartsForMode(parts, 'stage'), '공통 세계관\n\n스테이지 태그 규칙');
  assert.equal(mod.hasScopedParts([{ id: '1', name: 'A', type: 'system', body: 'only common' }]), false);

  console.log('Stage config & prompt scoping tests passed.');
} finally {
  unlinkSync(tempFile);
}
