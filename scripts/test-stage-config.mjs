import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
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

  assert.equal(mod.normalizeLandscapePercent(undefined), 90);
  assert.equal(mod.normalizeLandscapePercent(NaN), 90);
  assert.equal(mod.normalizeLandscapePercent(10), 50);
  assert.equal(mod.normalizeLandscapePercent(200), 150);
  assert.equal(mod.stageOrientation(449, 500, 90), 'portrait');
  assert.equal(mod.stageOrientation(450, 500, 90), 'landscape');
  assert.equal(mod.stageOrientation(450, 500, 100), 'portrait');
  assert.equal(mod.stageOrientation(500, 500, 100), 'landscape');

  // 1. Default & normalization
  const def = mod.createDefaultStageConfig();
  assert.equal(def.enabled, false);
  assert.equal(def.default_mode, 'standard');
  assert.equal(def.default_cut_mode, 'paragraph');
  assert.equal(def.breathing_enabled, true);
  assert.equal(def.ui.dialogue_shape, 'nikke');
  assert.equal(def.ui.use_theme_colors, true, 'defaults to standard chat theme colors');
  assert.equal(mod.normalizeDialogueShape('oriental'), 'oriental');
  assert.equal(mod.normalizeDialogueShape('victorian'), 'victorian');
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
        flip: true,
        emotions: [
          { id: 'e1', name: '웃음', image_url: 'https://example.com/lucy_smile.png' },
        ],
      },
      {
        id: 'c2',
        name: '세라',
        aliases: ['세라 린', '코드명 S', '은빛 여우'],
        color: '#38bdf8',
        default_image_url: 'https://example.com/sera_base.png',
        scale: 100,
        offset_y: 0,
        emotions: [],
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
  assert.equal(normalized.characters[0].flip, true, 'flip preserved');
  assert.equal(normalized.characters[0].bottom_fade, true, 'missing bottom fade defaults to on');
  assert.equal(mod.normalizeStageCharacters([{ bottom_fade: false }])[0].bottom_fade, false, 'explicit off is preserved');
  assert.equal(mod.createDefaultPersonaStageImage().bottom_fade, true);
  assert.equal(mod.normalizePersonaStageImage({}).bottom_fade, true);
  assert.equal(mod.normalizePersonaStageImage({ bottom_fade: false }).bottom_fade, false);
  assert.deepEqual(normalized.characters[0].aliases, ['루시 하퍼트'], 'legacy full_name migrated to aliases');
  assert.deepEqual(normalized.characters[1].aliases, ['세라 린', '코드명 S', '은빛 여우']);
  assert.equal(normalized.ui.accent_color, '#ff00aa');
  assert.equal(normalized.ui.panel_bg_color, mod.DEFAULT_STAGE_UI.panel_bg_color, 'invalid hex falls back');
  assert.equal(normalized.ui.status_style, 'noir');

  // 2. Speaker matching (short name, migrated full name, multiple aliases, compact spacing)
  const chars = normalized.characters;
  assert.equal(mod.findStageCharacterBySpeaker(chars, '루시')?.id, 'c1');
  assert.equal(mod.findStageCharacterBySpeaker(chars, '루시 하퍼트')?.id, 'c1');
  assert.equal(mod.findStageCharacterBySpeaker(chars, '루시하퍼트')?.id, 'c1');
  assert.equal(mod.findStageCharacterBySpeaker(chars, '코드명 S')?.id, 'c2');
  assert.equal(mod.findStageCharacterBySpeaker(chars, '은빛여우')?.id, 'c2');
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

  // 5. External & built-in Stage URL validation + fallback silhouette + auto-flip + single-period + persona image
  assert.equal(mod.isValidExternalImageUrl('https://igx.kr/u/crc/j/c'), true);
  assert.equal(mod.isValidExternalImageUrl('http://example.com/a.png'), true);
  assert.equal(mod.isValidExternalImageUrl('javascript:alert(1)'), false);
  assert.equal(mod.isValidExternalImageUrl('not-a-url'), false);
  assert.equal(mod.isValidStageImageUrl('/stage/fallback-char-1.png'), true);
  assert.equal(mod.isValidStageImageUrl('javascript:alert(1)'), false);
  assert.ok(
    [mod.STAGE_FALLBACK_ASSETS.char1, mod.STAGE_FALLBACK_ASSETS.char2].includes(mod.fallbackCharacterImageForName('미등록인물')),
    'fallback silhouette returns one of built-in cowboy-shot assets',
  );
  assert.equal(mod.shouldAutoFlipForPosition({ auto_flip: false, facing: 'right' }, 'right'), false);
  assert.equal(mod.shouldAutoFlipForPosition({ auto_flip: true, facing: 'right' }, 'right'), true);
  assert.equal(mod.shouldAutoFlipForPosition({ auto_flip: true, facing: 'right' }, 'left'), false);
  assert.equal(mod.shouldAutoFlipForPosition({ auto_flip: true, facing: 'left' }, 'left'), true);
  assert.equal(mod.shouldAutoFlipForPosition({ auto_flip: true, facing: 'left' }, 'right'), false);
  assert.equal(mod.shouldAutoFlipForPosition({ auto_flip: true, facing: 'left' }, 'center'), false);

  const singlePeriodLoc = {
    ...normalized.locations[0],
    single_period: true,
    night_image_url: 'https://example.com/ignored_night.jpg',
  };
  assert.deepEqual(
    mod.resolveLocationBackground(singlePeriodLoc, 'night', 'landscape'),
    { imageUrl: 'https://example.com/base_day.jpg', matchedOrientation: true },
    'single_period ignores night variant and always uses unified background',
  );
  assert.equal(mod.getSingleDefaultLocation([singlePeriodLoc])?.id, 'l1');
  assert.equal(mod.getSingleDefaultLocation([singlePeriodLoc, { ...singlePeriodLoc, id: 'l2' }]), null);

  // Explicit default location normalization & resolution
  const multiLocConfig = mod.normalizeStageConfig({
    locations: [
      { id: 'l1', name: '거리', day_image_url: 'https://example.com/street.jpg', is_default: false },
      { id: 'l2', name: '카페', day_image_url: 'https://example.com/cafe.jpg', is_default: true },
      { id: 'l3', name: '공원', day_image_url: 'https://example.com/park.jpg', is_default: true },
    ],
  });
  assert.equal(multiLocConfig.locations[0].is_default, false);
  assert.equal(multiLocConfig.locations[1].is_default, true, 'first explicit is_default preserved');
  assert.equal(multiLocConfig.locations[2].is_default, false, 'duplicate is_default cleared');
  assert.equal(mod.getDefaultLocation(multiLocConfig.locations)?.id, 'l2');
  assert.equal(
    mod.getDefaultLocation([
      { ...multiLocConfig.locations[0], is_default: false },
      { ...multiLocConfig.locations[1], is_default: false },
    ]),
    null,
    'returns null when multiple usable locations have no explicit default',
  );
  assert.equal(
    mod.getDefaultLocation([
      { ...multiLocConfig.locations[0], is_default: true, day_image_url: '' },
      { ...multiLocConfig.locations[1], is_default: false },
    ])?.id,
    'l2',
    'falls back to sole usable location when explicit default has no image',
  );

  const personaImg = mod.normalizePersonaStageImage({
    enabled: true,
    image_url: 'https://example.com/pc.png',
    color: 'theme',
    scale: 180,
    offset_y: -45,
    auto_flip: true,
    facing: 'left',
    bottom_fade: true,
  });
  assert.deepEqual(personaImg, {
    enabled: true,
    image_url: 'https://example.com/pc.png',
    color: 'theme',
    scale: 150,
    offset_y: -30,
    auto_flip: true,
    facing: 'left',
    bottom_fade: true,
    left_fade: 0,
    right_fade: 0,
  });
  assert.equal(mod.resolveStageColorCss('theme'), 'var(--stage-accent, rgb(var(--color-brand)))');
  assert.equal(mod.resolveStageColorCss('#f472b6'), '#f472b6');

  const scaledChar = mod.normalizeStageConfig({
    affinity_enabled: true,
    affinity_icon: 'star',
    characters: [
      {
        id: 'sc1',
        name: '테스트',
        scale: 100,
        bottom_fade: true,
        emotions: [
          { id: 'e1', name: '놀람', image_url: 'https://example.com/s.png', scale: 118, description: '갑자기 놀랐을 때' },
          { id: 'e2', name: '교복', image_url: 'https://example.com/u.png', description: '   ' },
        ],
      },
    ],
  });
  assert.equal(def.affinity_enabled, false, 'affinity badge disabled by default');
  assert.equal(def.affinity_icon, 'heart', 'default affinity icon is heart');
  assert.equal(scaledChar.affinity_enabled, true);
  assert.equal(scaledChar.affinity_icon, 'star');
  assert.equal(mod.normalizeAffinityIcon('invalid'), 'heart');
  const firstScaled = scaledChar.characters[0];
  assert.equal(firstScaled.color, 'theme', 'default character color falls back to theme');
  assert.equal(firstScaled.bottom_fade, true);
  assert.equal(firstScaled.emotions[0].description, '갑자기 놀랐을 때');
  assert.equal(firstScaled.emotions[1].description, undefined, 'blank slot description omitted');
  assert.equal(mod.resolveCharacterScale(firstScaled, '놀람'), 118);
  assert.equal(mod.resolveCharacterScale(firstScaled, '기본'), 100);

  // Side fades: default off (existing rendering untouched), clamped 0~50,
  // and the shared mask only fades inside the configured edge widths.
  assert.equal(firstScaled.left_fade, 0, 'left fade defaults to 0');
  assert.equal(firstScaled.right_fade, 0, 'right fade defaults to 0');
  assert.equal(mod.clampSideFade(-5), 0);
  assert.equal(mod.clampSideFade(80), 50);
  assert.equal(mod.clampSideFade('nope'), 0);
  assert.ok(mod.stageStandingFadeMaskStyle({}).maskImage.includes('linear-gradient(to top'), 'bottom fade is on by default');
  assert.equal(mod.stageStandingFadeMaskStyle({ bottom_fade: false }), undefined, 'explicitly disabling all fades removes the mask');
  assert.equal(mod.stageStandingFadeMaskStyle({ bottom_fade: false, left_fade: 0, right_fade: 0 }), undefined);
  const sideOnly = mod.stageStandingFadeMaskStyle({ bottom_fade: false, left_fade: 12, right_fade: 20 });
  assert.equal(
    sideOnly.maskImage,
    'linear-gradient(to right, transparent 0%, #000 12%, #000 80%, transparent 100%)',
    'side fade is transparent only inside the configured widths',
  );
  const leftOnly = mod.stageStandingFadeMaskStyle({ bottom_fade: false, left_fade: 15 });
  assert.equal(
    leftOnly.maskImage,
    'linear-gradient(to right, transparent 0%, #000 15%, #000 100%)',
    'right edge stays fully opaque when only left fade is set',
  );
  const combined = mod.stageStandingFadeMaskStyle({ bottom_fade: true, left_fade: 10, right_fade: 10 });
  assert.ok(combined.maskImage.includes('linear-gradient(to right'), 'combined mask keeps side layer');
  assert.ok(combined.maskImage.includes('linear-gradient(to top'), 'combined mask keeps bottom layer');
  assert.equal(combined.maskComposite, 'intersect', 'layers intersect instead of overriding');
  const fadedChar = mod.normalizeStageCharacters([
    { id: 'f1', name: '페이드', left_fade: 25, right_fade: 999 },
  ])[0];
  assert.equal(fadedChar.left_fade, 25, 'stored left fade survives normalization');
  assert.equal(fadedChar.right_fade, 50, 'stored right fade is clamped');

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

  // 7. Plugin stage characters normalization & merging
  const pluginChars = mod.normalizeStageCharacters([
    {
      id: 'p-char-1',
      name: '에린',
      aliases: ['에린 린'],
      default_image_url: 'https://example.com/erin.png',
      scale: 110,
      emotions: [{ id: 'pe1', name: '미소', image_url: 'https://example.com/erin_smile.png' }],
    },
    {
      id: 'c1', // duplicate of existing work character ID should be skipped on merge
      name: '루시 중복',
      default_image_url: 'https://example.com/dup.png',
    },
  ]);
  assert.equal(pluginChars.length, 2);
  const mergedWithPlugin = mod.mergeStageConfigWithPlugins(normalized, pluginChars);
  assert.equal(mergedWithPlugin.characters.length, 3, 'appends unique plugin characters without duplicating work character IDs');
  assert.equal(mergedWithPlugin.characters[2].id, 'p-char-1');
  assert.equal(mod.findStageCharacterBySpeaker(mergedWithPlugin.characters, '에린 린')?.id, 'p-char-1');
  assert.equal(mod.resolveCharacterImageUrl(mergedWithPlugin.characters[2], '미소'), 'https://example.com/erin_smile.png');

  // 8. Edge offset, separate portrait transforms, and emote offsets
  const tunedChars = mod.normalizeStageCharacters([
    {
      id: 'tuned-1',
      name: '튜닝',
      scale: 105,
      offset_y: -8,
      edge_offset: 14,
      sync_orientation: false,
      portrait_scale: 122,
      portrait_offset_y: -15,
      portrait_edge_offset: -9,
      emote_offset_x: 12,
      emote_offset_y: 18,
    },
  ]);
  assert.equal(tunedChars[0].edge_offset, 14);
  assert.equal(tunedChars[0].sync_orientation, false);
  assert.equal(tunedChars[0].portrait_scale, 122);
  assert.equal(tunedChars[0].portrait_offset_y, -15);
  assert.equal(tunedChars[0].portrait_edge_offset, -9);
  assert.equal(tunedChars[0].emote_offset_x, 12);
  assert.equal(tunedChars[0].emote_offset_y, 18);

  // Standing render scale: slider 100 stays stored as 100 but renders at 93%.
  assert.equal(mod.STAGE_STANDING_BASE_SCALE, 0.93);
  assert.equal(mod.stageStandingRenderScale(100), 0.93);
  assert.equal(mod.stageStandingRenderScale(150), 1.395);
  assert.equal(mod.clampScale(100), 100, 'stored scale value unchanged');

  // Layer order must be standing > fallback banner > background: the banner
  // stays visible above the opaque background but never covers a standing
  // (it was slicing character ears at its bottom edge). The card layer
  // creates its own stacking context (transform), so the z-index on
  // individual cards cannot lift it above the background.
  const stageViewCss = readFileSync(new URL('../src/components/stage/StageView.css', import.meta.url), 'utf8');
  const layerZIndex = (selector) => {
    const block = stageViewCss.match(new RegExp(`^\\${selector} \\{([^}]*)\\}`, 'm'));
    assert.ok(block, `${selector} rule exists`);
    const zIndex = block[1].match(/z-index:\s*(\d+)/);
    assert.ok(zIndex, `${selector} declares z-index`);
    return Number(zIndex[1]);
  };
  assert.ok(
    layerZIndex('.stage-card-layer') > layerZIndex('.stage-bg-layer'),
    'fallback banner layer renders above background layer',
  );
  assert.ok(
    layerZIndex('.stage-standing-layer') > layerZIndex('.stage-card-layer'),
    'standing layer renders above fallback banner layer',
  );

  // Standing height is absolute: slot width must never shrink a wide image,
  // otherwise relative sizes change with screen aspect ratio.
  const slotImgBlock = stageViewCss.match(/^\.stage-slot-img \{([^}]*)\}/m);
  assert.ok(slotImgBlock, '.stage-slot-img rule exists');
  assert.match(slotImgBlock[1], /height:\s*100%/);
  assert.match(slotImgBlock[1], /width:\s*auto/);
  assert.match(slotImgBlock[1], /max-width:\s*none/);
  assert.doesNotMatch(slotImgBlock[1], /max-height:\s*100%/);
  for (const previewFile of [
    '../src/components/StageLayoutSettings.tsx',
    '../src/components/StageModeEditor.tsx',
    '../src/components/StageCharactersEditor.tsx',
    '../src/components/PersonaStageImageEditor.tsx',
  ]) {
    const preview = readFileSync(new URL(previewFile, import.meta.url), 'utf8');
    assert.ok(!preview.includes('max-h-full max-w-full object-contain'), `${previewFile} preview uses height-absolute standing images`);
    assert.ok(preview.includes('max-w-none'), `${previewFile} preview does not cap standing width`);
  }

  // Editor layout preview must use the same order (standing z-10 > banner).
  const layoutSettingsSrc = readFileSync(new URL('../src/components/StageLayoutSettings.tsx', import.meta.url), 'utf8');
  const previewBanner = layoutSettingsSrc.match(/Upper fallback card banner layer[\s\S]*?z-\[(\d+)\]/);
  assert.ok(previewBanner, 'preview banner layer declares z-index');
  assert.ok(Number(previewBanner[1]) < 10, 'preview banner renders behind standings (z-10)');

  // Character / emotion-slot reordering: array order is the saved order, and
  // normalization must preserve it across save/load.
  const ordered = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.deepEqual(mod.moveStageListItem(ordered, 2, 0).map(x => x.id), ['c', 'a', 'b']);
  assert.deepEqual(mod.moveStageListItem(ordered, 0, 1).map(x => x.id), ['b', 'a', 'c']);
  assert.equal(mod.moveStageListItem(ordered, 0, -1), ordered, 'out-of-range move is a no-op');
  assert.equal(mod.moveStageListItem(ordered, 1, 1), ordered, 'same-index move is a no-op');
  assert.deepEqual(ordered.map(x => x.id), ['a', 'b', 'c'], 'original array untouched');

  const reorderedConfig = mod.normalizeStageConfig({
    characters: [
      { id: 'c2', name: '나탈리', emotions: [{ id: 'e2', name: '웃음', image_url: 'https://example.com/b.png' }, { id: 'e1', name: '기본', image_url: 'https://example.com/a.png' }] },
      { id: 'c1', name: '루시', emotions: [] },
    ],
  });
  assert.deepEqual(reorderedConfig.characters.map(c => c.id), ['c2', 'c1'], 'character order survives normalization');
  assert.deepEqual(reorderedConfig.characters[0].emotions.map(e => e.id), ['e2', 'e1'], 'emotion order survives normalization');

  // Collapse state is editor-only: the editor keeps it in useState and the
  // saved config has no collapse fields.
  const charactersEditor = readFileSync(new URL('../src/components/StageCharactersEditor.tsx', import.meta.url), 'utf8');
  assert.ok(charactersEditor.includes('expandedCharacterIds'), 'character collapse state exists');
  assert.ok(charactersEditor.includes('expandedEmotionIds'), 'emotion collapse state exists');
  assert.ok(charactersEditor.includes('moveStageListItem'), 'editor reorders via shared helper');
  assert.ok(!('expandedCharacterIds' in reorderedConfig) && !('collapsed' in reorderedConfig.characters[0]),
    'collapse state is not part of saved config');


  // Virtual-size preview: editors size the preview by width/height sliders
  // and derive the landscape/portrait editing target from that size, using
  // the real StageView slot geometry instead of fixed aspect ratios.
  const virtualPreview = readFileSync(new URL('../src/components/StageVirtualPreview.tsx', import.meta.url), 'utf8');
  assert.ok(virtualPreview.includes('useStageVirtualOrientation'), 'orientation derived from virtual size');
  assert.ok(virtualPreview.includes('stageOrientation(size.width, size.height,'), 'preview uses shared orientation rule');
  assert.ok(virtualPreview.includes('--stage-${p}-multi-height') && virtualPreview.includes("'88%'") && virtualPreview.includes("'78%'"), 'slot heights use operator layout vars with StageView defaults');
  assert.ok(virtualPreview.includes('StagePreviewChrome') && virtualPreview.includes('stage-dialogue-body') && virtualPreview.includes('stage-composer-dock'), 'preview includes real dialogue + composer chrome');
  // StageView.css .stage-topbar/.stage-bottom-dock are position:relative for
  // the real flex-column stage; that overrides Tailwind `absolute` at equal
  // specificity, so preview chrome must pin absolute positioning inline or
  // the dialogue/composer render at the top with standings below them.
  assert.ok(virtualPreview.includes("style={{ position: 'absolute', top: 0"), 'preview topbar pinned absolute inline');
  assert.ok(virtualPreview.includes("style={{ position: 'absolute', bottom: 0"), 'preview bottom dock pinned absolute inline');
  assert.ok(virtualPreview.includes('stageLayoutCssVars'), 'preview applies operator layout settings');
  const layoutLib = readFileSync(new URL('../src/lib/stageLayoutSettings.ts', import.meta.url), 'utf8');
  assert.ok(layoutLib.includes('DEFAULT_STAGE_LANDSCAPE_LAYOUT') && layoutLib.includes('obj.landscape'), 'landscape layout stored nested in existing jsonb, no migration');
  assert.ok(layoutSettingsSrc.includes('가로형 (PC)') && layoutSettingsSrc.includes('세로형 (모바일)'), 'operator settings expose portrait and landscape tabs');
  const stageCss = readFileSync(new URL('../src/components/stage/StageView.css', import.meta.url), 'utf8');
  assert.ok(stageCss.includes('--stage-l-multi-height') && stageCss.includes('--stage-l-banner-width'), 'landscape stage uses operator layout vars');
  assert.ok(virtualPreview.includes('미리보기 가로 크기') && virtualPreview.includes('미리보기 세로 크기'), 'width/height sliders below preview');
  const personaEditor = readFileSync(new URL('../src/components/PersonaStageImageEditor.tsx', import.meta.url), 'utf8');
  for (const [name, src] of [['characters', charactersEditor], ['persona', personaEditor]]) {
    assert.ok(src.includes('StageVirtualPreview'), `${name} editor uses virtual preview`);
    assert.ok(!src.includes('aspect-[16/9]') && !src.includes('aspect-[9/'), `${name} editor has no fixed-ratio preview`);
  }
  // Auto-flip/fade block lives inside the sync card, below the sync toggle.
  const syncToggleAt = charactersEditor.indexOf('가로형 · 세로형 크기/위치 동기화');
  const autoFlipAt = charactersEditor.indexOf('위치별 자동 좌우 반전');
  const basicImageAt = charactersEditor.indexOf('기본 스탠딩 이미지');
  assert.ok(basicImageAt < syncToggleAt && syncToggleAt < autoFlipAt, 'auto-flip/fade merged below sync toggle');
  assert.ok(charactersEditor.includes('현재 편집 대상 (미리보기 크기에서 자동 결정)'), 'editing target derived, not toggled');

  // Standing layer priority: 0~8, default 3, stored in the existing character
  // config JSON (no migration). One step outweighs center/speaking tie-breakers,
  // and the standing layer container keeps every priority above banners.
  assert.equal(mod.clampStageLayerPriority(undefined), 3);
  assert.equal(mod.clampStageLayerPriority(''), 3);
  assert.equal(mod.clampStageLayerPriority('nope'), 3);
  assert.equal(mod.clampStageLayerPriority(-2), 0);
  assert.equal(mod.clampStageLayerPriority(99), 8);
  assert.equal(mod.clampStageLayerPriority('5'), 5);
  assert.equal(mod.normalizeStageCharacters([{ id: 'a', name: 'A' }])[0].layer_priority, 3, 'missing layer defaults to 3');
  assert.equal(mod.normalizeStageCharacters([{ id: 'a', name: 'A', layer_priority: 7 }])[0].layer_priority, 7);
  assert.ok(mod.stageStandingLayerZIndex(4) > mod.stageStandingLayerZIndex(3, { center: true, speaking: true }), 'priority step beats tie-breakers');
  assert.ok(mod.stageStandingLayerZIndex(0, { speaking: true }) < mod.stageStandingLayerZIndex(1), 'speaking does not jump a priority step');
  assert.equal(mod.stageStandingLayerZIndex(3), 4, 'default side order preserved');
  assert.equal(mod.stageStandingLayerZIndex(3, { center: true }), 5, 'default center order preserved');
  assert.equal(mod.stageStandingLayerZIndex(3, { speaking: true }), 6, 'default speaking order preserved');
  const layerAt = charactersEditor.indexOf('레이어 우선순위 (0~8, 높을수록 앞)');
  const facingAt = charactersEditor.indexOf('이미지 기본 방향');
  const bottomFadeAt = charactersEditor.indexOf('>하단부 페이드</span>');
  assert.ok(facingAt >= 0 && facingAt < layerAt && layerAt < bottomFadeAt, 'layer input below basic facing, above bottom fade');
  assert.ok(charactersEditor.includes('inputMode="numeric"') && charactersEditor.includes('maxLength={1}'), 'small text input for layer priority');
  const stageViewSrc = readFileSync(new URL('../src/components/stage/StageView.tsx', import.meta.url), 'utf8');
  assert.ok(stageViewSrc.includes('stageStandingLayerZIndex(slot.layerPriority'), 'real stage applies layer priority');
  assert.ok(virtualPreview.includes('stageStandingLayerZIndex(layerPriority'), 'preview applies layer priority');

  // Background transitions: brief blackout on real change only; the same
  // background re-applied is a no-op (no reload, no location capsule).
  assert.ok(stageViewSrc.includes('stage-bg-blackout'), 'background blackout overlay rendered');
  assert.ok(stageViewSrc.includes('if (bgUrl === displayedBg.url)'), 'unchanged background skips transition');
  assert.ok(stageCss.includes('.stage-bg-blackout.is-active'), 'blackout fade style present');
  const stageScriptSrc = readFileSync(new URL('../src/lib/stageScript.ts', import.meta.url), 'utf8');
  assert.ok(stageScriptSrc.includes('sameBackground'), 'same background tag is a parser no-op');
  assert.ok(stageScriptSrc.includes('next.period === null || next.period === current.period'), 'period-less same-location tag keeps current period');

  // Cast lineup position: 'bottom' (default, omitted in stored JSON), 'top', or 'hidden'.
  assert.equal(mod.normalizeCastLineupPosition(undefined), 'bottom');
  assert.equal(mod.normalizeCastLineupPosition('bottom'), 'bottom');
  assert.equal(mod.normalizeCastLineupPosition('unknown'), 'bottom');
  assert.equal(mod.normalizeCastLineupPosition('top'), 'top');
  assert.equal(mod.normalizeCastLineupPosition('hidden'), 'hidden');
  assert.equal('cast_lineup_position' in mod.normalizeStageConfig({ cast_lineup_position: 'bottom' }), false, 'default bottom omits cast_lineup_position');
  assert.equal(mod.normalizeStageConfig({ cast_lineup_position: 'top' }).cast_lineup_position, 'top');
  assert.equal(mod.normalizeStageConfig({ cast_lineup_position: 'hidden' }).cast_lineup_position, 'hidden');
  assert.equal(mod.hasCustomStageConfig(mod.normalizeStageConfig({ cast_lineup_position: 'bottom' })), false);
  assert.equal(mod.hasCustomStageConfig(mod.normalizeStageConfig({ cast_lineup_position: 'top' })), true);
  assert.equal(mod.hasCustomStageConfig(mod.normalizeStageConfig({ cast_lineup_position: 'hidden' })), true);
  const workCastSrc = readFileSync(new URL('../src/components/WorkCast.tsx', import.meta.url), 'utf8');
  assert.ok(!workCastSrc.includes("eq('config->>enabled'"), 'WorkCast must not hide cast lineup when stage default enabled is false');
  assert.ok(workCastSrc.includes('cast_lineup_position'), 'WorkCast reads cast_lineup_position');
  const workDetailSrc = readFileSync(new URL('../src/pages/WorkDetailPage.tsx', import.meta.url), 'utf8');
  const topCastAt = workDetailSrc.indexOf("cast.position === 'top'");
  const introAt = workDetailSrc.indexOf('<WorkIntroduction');
  const bottomCastAt = workDetailSrc.indexOf("cast.position === 'bottom'");
  assert.ok(topCastAt >= 0 && topCastAt < introAt && introAt < bottomCastAt, 'WorkDetailPage places top cast before intro and bottom cast after intro');
  const workEditorSrc = readFileSync(new URL('../src/pages/WorkEditorPage.tsx', import.meta.url), 'utf8');
  assert.ok(workEditorSrc.includes('등장인물 키 비교표') && workEditorSrc.includes('최상단') && workEditorSrc.includes('최하단') && workEditorSrc.includes('끄기'), 'WorkEditorPage basic tab exposes top/bottom/hidden cast lineup options');

  // Shared status slots & legacy image link URL template
  const sharedAndLegacy = mod.normalizeStageConfig({
    enabled: true,
    shared_emotions_enabled: true,
    shared_emotions: [
      { id: 'sh-smile', name: '웃음', description: '미소 짓는 표정', legacy_code: '2' },
      { id: 'sh-angry', name: '분노', description: '화난 표정', legacy_code: '3' },
      { id: 'sh-battle', name: '전투', legacy_code: 'battle' },
    ],
    legacy_image_link: {
      enabled: true,
      url_template: 'https://cyberpunk.cheongwon2.uk/{char 변수}/{var 변수}.webp',
      default_slot_code: '1',
    },
    characters: [
      {
        id: 'ak',
        name: '아리사카 쿠즈노하',
        legacy_code: 'ak',
        scale: 100,
        offset_y: 0,
        shared_emotion_overrides: {
          'sh-battle': { image_url: 'https://custom.cdn/ak_battle.png', scale: 112 },
        },
        emotions: [
          { id: 'ak-ex', name: '각성', image_url: '', legacy_code: '99' },
        ],
      },
      {
        id: 'am',
        name: '아리사카 미키오',
        legacy_code: 'Am',
        scale: 100,
        offset_y: 0,
        shared_emotion_overrides: {
          'sh-angry': { disabled: true },
        },
        emotions: [],
      },
      {
        id: 'manual',
        name: '수동인물',
        default_image_url: 'https://manual.cdn/base.png',
        scale: 100,
        offset_y: 0,
        shared_emotion_overrides: {
          'sh-smile': { image_url: 'https://manual.cdn/smile.png' },
        },
        emotions: [],
      },
    ],
  });

  // Case-sensitive code preservation & template building
  assert.equal(sharedAndLegacy.characters[0].legacy_code, 'ak');
  assert.equal(sharedAndLegacy.characters[1].legacy_code, 'Am', 'character code preserves uppercase/lowercase');
  assert.equal(
    mod.resolveCharacterDefaultImageUrl(sharedAndLegacy.characters[0], sharedAndLegacy),
    'https://cyberpunk.cheongwon2.uk/ak/1.webp',
  );
  assert.equal(
    mod.resolveCharacterImageUrl(sharedAndLegacy.characters[0], '웃음', sharedAndLegacy),
    'https://cyberpunk.cheongwon2.uk/ak/2.webp',
  );
  assert.equal(
    mod.resolveCharacterImageUrl(sharedAndLegacy.characters[0], '전투', sharedAndLegacy),
    'https://custom.cdn/ak_battle.png',
    'direct override URL beats legacy template',
  );
  assert.equal(
    mod.resolveCharacterScale(sharedAndLegacy.characters[0], '전투', sharedAndLegacy),
    112,
    'shared slot per-character scale override applies',
  );
  assert.equal(
    mod.resolveCharacterImageUrl(sharedAndLegacy.characters[0], '각성', sharedAndLegacy),
    'https://cyberpunk.cheongwon2.uk/ak/99.webp',
    'character-specific extra emotion works with legacy code alongside shared slots',
  );
  assert.equal(
    mod.resolveCharacterImageUrl(sharedAndLegacy.characters[1], '웃음', sharedAndLegacy),
    'https://cyberpunk.cheongwon2.uk/Am/2.webp',
    'case-sensitive char code appears verbatim in resolved URL',
  );
  assert.equal(
    mod.resolveCharacterImageUrl(sharedAndLegacy.characters[1], '분노', sharedAndLegacy),
    'https://cyberpunk.cheongwon2.uk/Am/1.webp',
    'disabled shared slot falls back to default standing instead of legacy URL',
  );
  assert.equal(
    mod.resolveCharacterImageUrl(sharedAndLegacy.characters[2], '웃음', sharedAndLegacy),
    'https://manual.cdn/smile.png',
    'manual shared slot override works without legacy code',
  );
  assert.equal(
    mod.resolveCharacterImageUrl(sharedAndLegacy.characters[2], '분노', sharedAndLegacy),
    'https://manual.cdn/base.png',
    'blank shared slot falls back to character default standing',
  );

  // Reverse URL parsing & bulk code import
  assert.deepEqual(
    mod.parseLegacyImageUrl(sharedAndLegacy.legacy_image_link, 'https://cyberpunk.cheongwon2.uk/Am/2.webp'),
    { charCode: 'Am', slotCode: '2' },
  );
  assert.equal(
    mod.parseLegacyImageUrl(sharedAndLegacy.legacy_image_link, 'https://other.site/Am/2.webp'),
    null,
  );
  assert.deepEqual(
    mod.parseBulkLegacyCharacterCodes(`
      # 치요다구 아리사카 마천루 수뇌부
      아리사카 쿠즈노하=ak
      아리사카 미키오=am
      - 아리사카 미야코=ay
    `),
    [
      { name: '아리사카 쿠즈노하', code: 'ak' },
      { name: '아리사카 미키오', code: 'am' },
      { name: '아리사카 미야코', code: 'ay' },
    ],
  );
  assert.equal(mod.findStageCharacterByLegacyCode(sharedAndLegacy.characters, 'Am')?.id, 'am');
  assert.equal(mod.findStageCharacterByLegacyCode(sharedAndLegacy.characters, 'am'), null, 'legacy code lookup is case-sensitive');

  // Legacy UI strictly gated behind legacyEnabled toggle
  const panelsSrc = readFileSync(new URL('../src/components/StageSlotSharingPanels.tsx', import.meta.url), 'utf8');
  assert.ok(panelsSrc.includes('{legacyEnabled && ('), 'legacy panel hidden when toggle is off');
  assert.ok(panelsSrc.includes('{sharedEmotionsEnabled && ('), 'shared slots panel hidden when toggle is off');

  console.log('Stage config & prompt scoping tests passed.');
} finally {
  unlinkSync(tempFile);
}
