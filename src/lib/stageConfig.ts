import { normalizeCodeBlockStyle, type CodeBlockStyle } from './codeBlockStyles';

export type StageDisplayMode = 'standard' | 'stage';
export type StageCutMode = 'paragraph' | 'sentence';
export type StageDialogueShape = 'nikke' | 'glass' | 'tactical' | 'novel' | 'oriental' | 'victorian';
export type StageCutsceneCategory = 'event' | 'intimate' | 'death' | 'other';
export type StageCastLineupPosition = 'bottom' | 'top' | 'hidden';

export const STAGE_DIALOGUE_SHAPES = [
  { value: 'nikke', label: '시네마 그라데이션', desc: '하단 다크 그라데이션 + 화자 세로 컬러 바' },
  { value: 'tactical', label: '택티컬 HUD', desc: '각진 프레임 + 전술 단말기 포인트 라인' },
  { value: 'glass', label: '글래스 패널', desc: '반투명 블러 카드 + 깔끔한 모서리' },
  { value: 'novel', label: '클래식 노벨', desc: '은은한 테두리 + 독서 집중형 대사창' },
  { value: 'oriental', label: '동양 화첩', desc: '먹빛 여백 + 전통 이중 선과 낙관 포인트' },
  { value: 'victorian', label: '빅토리아 클래식', desc: '고풍스러운 이중 금장 테두리와 모서리 장식' },
] as const;

export const STAGE_CUTSCENE_CATEGORIES: { value: StageCutsceneCategory; label: string }[] = [
  { value: 'event', label: '이벤트 / 일반' },
  { value: 'intimate', label: 'H씬 / 친밀' },
  { value: 'death', label: '사망 / 배드엔딩' },
  { value: 'other', label: '기타 특수' },
];

export const STAGE_THEME_COLOR = 'theme' as const;

export const STAGE_NAME_COLOR_PRESETS = [
  '#f472b6', '#a78bfa', '#34d399', '#fbbf24',
] as const;

export const STAGE_SPEAKER_PALETTE = [
  '#38bdf8', '#f472b6', '#a78bfa', '#34d399', '#fbbf24', '#fb7185', '#60a5fa', '#f97316',
] as const;

export const STAGE_FALLBACK_ASSETS = {
  bgLandscape: '/stage/fallback-bg-landscape.jpg',
  bgPortrait: '/stage/fallback-bg-portrait.jpg',
  char1: '/stage/fallback-char-1.png',
  char2: '/stage/fallback-char-2.png',
} as const;

export type StageAffinityIcon = 'heart' | 'star' | 'sparkle' | 'diamond';

export const STAGE_AFFINITY_ICONS = [
  { value: 'heart', label: '하트', symbol: '♥' },
  { value: 'star', label: '별', symbol: '★' },
  { value: 'sparkle', label: '반짝임', symbol: '✦' },
  { value: 'diamond', label: '다이아', symbol: '♦' },
] as const;

export interface StageEmotionSlot {
  id: string;
  name: string;
  image_url: string;
  /** Optional usage note/description passed to AI (omitted when blank). */
  description?: string;
  /** Optional per-emotion scale override (50~150); falls back to character.scale when omitted. */
  scale?: number;
  /** Optional slot code for legacy URL template resolution (case-sensitive). */
  legacy_code?: string;
}

export interface StageSharedEmotionSlot {
  id: string;
  name: string;
  /** Optional usage note/description shared across all characters and passed to AI. */
  description?: string;
  /** Optional slot code for legacy URL template resolution (case-sensitive). */
  legacy_code?: string;
}

export interface StageSharedEmotionOverride {
  /** Direct image URL override for this character on a shared slot. */
  image_url?: string;
  /** Optional per-character scale override (50~150) for this shared slot. */
  scale?: number;
  /** Explicitly leave this shared slot empty (fall back to default standing even when legacy link is enabled). */
  disabled?: boolean;
}

export interface StageLegacyImageLinkConfig {
  enabled: boolean;
  /** URL template with {char} and {slot} (or {var}) placeholders, e.g. https://example.com/{char}/{slot}.webp */
  url_template: string;
  /** Optional slot code used to resolve a character's default standing image when default_image_url is blank. */
  default_slot_code?: string;
}

export interface ResolvedStageEmotionSlot {
  id: string;
  name: string;
  description?: string;
  /** Direct user-entered URL (override URL for shared slots, or image_url for individual slots). */
  image_url: string;
  /** Final resolved external image URL (direct URL > legacy template URL; empty string means fall back to default standing). */
  resolved_image_url: string;
  /** True when resolved_image_url came from the legacy URL template rather than a direct URL. */
  is_legacy_generated: boolean;
  /** True when this slot originates from config.shared_emotions. */
  is_shared: boolean;
  /** True when explicitly disabled on this character (forces default standing fallback). */
  disabled: boolean;
  scale?: number;
  legacy_code?: string;
}

export type StageCharacterFacing = 'right' | 'left';

export interface StageCharacter {
  id: string;
  name: string;
  /** @deprecated Legacy single full name, migrated into aliases automatically. */
  full_name: string;
  /** Additional recognized names (full name, nickname, alias, title, etc.). */
  aliases: string[];
  /** Speaker nameplate color: 'theme' (active theme accent) or '#rrggbb'. */
  color: string;
  default_image_url: string;
  standing_bounds?: { top: number; aspect: number };
  hide_from_cast?: boolean;
  /** Standing size percentage (50~150, default 100) for natural height comparison. */
  scale: number;
  /** Vertical offset percentage (-30~30, default 0) for framing alignment. */
  offset_y: number;
  /** Edge-hugging horizontal offset percentage (-30~30, default 0; positive moves toward screen edge on both left & right slots). */
  edge_offset?: number;
  /** Sync landscape & portrait scale/offset settings (default true). When false, portrait_* overrides are used in portrait view. */
  sync_orientation?: boolean;
  /** Portrait-only standing size percentage (50~150) used when sync_orientation is false. */
  portrait_scale?: number;
  /** Portrait-only vertical offset percentage (-30~30) used when sync_orientation is false. */
  portrait_offset_y?: number;
  /** Portrait-only edge-hugging offset percentage (-30~30) used when sync_orientation is false. */
  portrait_edge_offset?: number;
  /** Automatically flip horizontally based on left/right slot placement (default false). */
  auto_flip?: boolean;
  /** Default facing direction of the source artwork (default 'right'). */
  facing?: StageCharacterFacing;
  /** Standing layer priority (0~8, default 3); higher renders in front of other standings, always above fallback banners. */
  layer_priority?: number;
  /** Softly fade out the lower edge of cowboy-shot standing artwork (default true). */
  bottom_fade?: boolean;
  /** Left-edge fade width as % of image width (0~50, default 0 = off). */
  left_fade?: number;
  /** Right-edge fade width as % of image width (0~50, default 0 = off). */
  right_fade?: number;
  /** Horizontal offset percentage (-30~30, default 0) for emote icon anchor. */
  emote_offset_x?: number;
  /** Vertical offset percentage (-25~40, default 0) for emote icon anchor. */
  emote_offset_y?: number;
  /** @deprecated Legacy static flip flag kept for backward compatibility. */
  flip?: boolean;
  /** Character code used when legacy_image_link is enabled (case-sensitive, e.g. "ak"). */
  legacy_code?: string;
  /** Per-character overrides keyed by StageSharedEmotionSlot.id when shared_emotions_enabled is true. */
  shared_emotion_overrides?: Record<string, StageSharedEmotionOverride>;
  emotions: StageEmotionSlot[];
}

export interface StageLocation {
  id: string;
  name: string;
  description: string;
  /** Use a single unified background without day/night split. */
  single_period?: boolean;
  /** Mark this location as the default starting and fallback background. */
  is_default?: boolean;
  day_image_url: string;
  night_image_url: string;
  day_portrait_url: string;
  night_portrait_url: string;
}

export interface StageCutscene {
  id: string;
  name: string;
  category: StageCutsceneCategory;
  description: string;
  image_url: string;
}

export interface StageUiAppearance {
  dialogue_shape: StageDialogueShape;
  status_style: CodeBlockStyle;
  accent_color: string;
  panel_bg_color: string;
  text_color: string;
  use_theme_colors: boolean;
}

export interface StageWorkConfig {
  version: 1;
  enabled: boolean;
  default_mode: StageDisplayMode;
  default_cut_mode: StageCutMode;
  breathing_enabled: boolean;
  affinity_enabled: boolean;
  affinity_icon: StageAffinityIcon;
  ui: StageUiAppearance;
  characters: StageCharacter[];
  locations: StageLocation[];
  cutscenes: StageCutscene[];
  stage_prompt_note: string;
  /** Placement of the character height comparison lineup on the work detail page ('bottom' default, 'top', or 'hidden'). */
  cast_lineup_position?: StageCastLineupPosition;
  /** Share status slot names/descriptions/codes across all characters in this work. */
  shared_emotions_enabled?: boolean;
  /** Shared status slot definitions used when shared_emotions_enabled is true. */
  shared_emotions?: StageSharedEmotionSlot[];
  /** Legacy URL template image resolver (hidden in UI unless enabled). */
  legacy_image_link?: StageLegacyImageLinkConfig;
}

export const DEFAULT_STAGE_UI: StageUiAppearance = {
  dialogue_shape: 'nikke',
  status_style: 'neon',
  accent_color: '#38bdf8',
  panel_bg_color: '#090d16',
  text_color: '#f8fafc',
  use_theme_colors: true,
};

export interface PersonaStageImageConfig {
  enabled: boolean;
  image_url: string;
  color?: string;
  scale: number;
  offset_y: number;
  auto_flip?: boolean;
  facing?: StageCharacterFacing;
  bottom_fade?: boolean;
  left_fade?: number;
  right_fade?: number;
}

export function createDefaultPersonaStageImage(): PersonaStageImageConfig {
  return {
    enabled: false,
    image_url: '',
    color: STAGE_THEME_COLOR,
    scale: 100,
    offset_y: 0,
    auto_flip: false,
    facing: 'right',
    bottom_fade: true,
    left_fade: 0,
    right_fade: 0,
  };
}

export function normalizeSpeakerColor(value: unknown, fallback: string = STAGE_THEME_COLOR): string {
  if (typeof value === 'string') {
    const trimmed = value.trim().toLowerCase();
    if (trimmed === STAGE_THEME_COLOR) return STAGE_THEME_COLOR;
    if (/^#[0-9a-f]{6}$/.test(trimmed)) return trimmed;
  }
  return fallback;
}

/** Convert stored speaker color ('theme' or hex) into a usable CSS color expression. */
export function resolveStageColorCss(color?: string | null): string {
  if (!color || color === STAGE_THEME_COLOR) {
    return 'var(--stage-accent, rgb(var(--color-brand)))';
  }
  return color;
}

export function normalizePersonaStageImage(raw: unknown): PersonaStageImageConfig {
  const base = createDefaultPersonaStageImage();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;
  return {
    enabled: obj.enabled === true,
    image_url: typeof obj.image_url === 'string' ? obj.image_url : '',
    color: normalizeSpeakerColor(obj.color, STAGE_THEME_COLOR),
    scale: clampScale(obj.scale),
    offset_y: clampOffsetY(obj.offset_y),
    auto_flip: obj.auto_flip === true,
    facing: obj.facing === 'left' ? 'left' : 'right',
    bottom_fade: obj.bottom_fade !== false,
    left_fade: clampSideFade(obj.left_fade),
    right_fade: clampSideFade(obj.right_fade),
  };
}

export function createDefaultStageConfig(): StageWorkConfig {
  return {
    version: 1,
    enabled: false,
    default_mode: 'standard',
    default_cut_mode: 'paragraph',
    breathing_enabled: true,
    affinity_enabled: false,
    affinity_icon: 'heart',
    ui: { ...DEFAULT_STAGE_UI },
    characters: [],
    locations: [],
    cutscenes: [],
    stage_prompt_note: '',
  };
}

/** Display-only base multiplier: slider 100 renders at 93% of the previous size. Stored scale values are unchanged. */
export const STAGE_STANDING_BASE_SCALE = 0.93;

export function stageStandingRenderScale(scale: number): number {
  return (clampScale(scale) / 100) * STAGE_STANDING_BASE_SCALE;
}

/** Move one editor list item (character / emotion slot) to a new index.
 *  Returns the original array when the move is out of range, so callers can
 *  pass the result straight to onChange. Order is persisted as array order. */
export function moveStageListItem<T>(items: T[], fromIndex: number, toIndex: number): T[] {
  if (fromIndex < 0 || fromIndex >= items.length) return items;
  if (toIndex < 0 || toIndex >= items.length || fromIndex === toIndex) return items;
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function clampScale(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return 100;
  return Math.max(50, Math.min(150, Math.round(num)));
}

export function clampOffsetY(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(-30, Math.min(30, Math.round(num)));
}

export function clampEmoteOffsetX(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(-30, Math.min(30, Math.round(num)));
}

export function clampEmoteOffsetY(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(-25, Math.min(40, Math.round(num)));
}

/** Default standing layer priority when a character has none stored. */
export const DEFAULT_STAGE_LAYER_PRIORITY = 3;

/** Standing layer priority (0~8, default 3); higher renders in front. */
export function clampStageLayerPriority(value: unknown): number {
  if (value === undefined || value === null || value === '') return DEFAULT_STAGE_LAYER_PRIORITY;
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return DEFAULT_STAGE_LAYER_PRIORITY;
  return Math.max(0, Math.min(8, Math.round(num)));
}

/**
 * z-index inside the standing layer for a layer priority. One priority step
 * outweighs the center/speaking/exiting tie-breakers, so priority strictly
 * decides order between standings; the standing layer container itself sits
 * above the fallback banner layer, so every priority stays above banners.
 * At the default priority this preserves the old order (side 4, center 5,
 * speaking 6).
 */
export function stageStandingLayerZIndex(
  layerPriority: unknown,
  options?: { center?: boolean; speaking?: boolean; exiting?: boolean },
): number {
  const base = 4 + (clampStageLayerPriority(layerPriority) - DEFAULT_STAGE_LAYER_PRIORITY) * 4;
  return base + (options?.center ? 1 : 0) + (options?.speaking ? 2 : 0) - (options?.exiting ? 1 : 0);
}

/** Side fade width as % of image width (0~50, default 0 = off). */
export function clampSideFade(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(50, Math.round(num)));
}

export interface StageStandingFade {
  bottom_fade?: boolean;
  left_fade?: number;
  right_fade?: number;
}

/**
 * Mask style fading only the configured edges of a standing image.
 * Bottom fade keeps its existing gradient; left/right fades are transparent
 * at the edge and fully opaque once past the configured width (% of image
 * width), so the rest of the artwork is untouched. Returns undefined when
 * every fade is off, preserving the previous rendering exactly.
 */
export function stageStandingFadeMaskStyle(fade: StageStandingFade): {
  WebkitMaskImage: string;
  maskImage: string;
  WebkitMaskComposite: string;
  maskComposite: string;
} | undefined {
  const left = clampSideFade(fade.left_fade);
  const right = clampSideFade(fade.right_fade);
  if (fade.bottom_fade === false && left === 0 && right === 0) return undefined;
  const layers: string[] = [];
  if (left > 0 || right > 0) {
    const stops = [
      left > 0 ? `transparent 0%, #000 ${left}%` : '#000 0%',
      right > 0 ? `#000 ${100 - right}%, transparent 100%` : '#000 100%',
    ];
    layers.push(`linear-gradient(to right, ${stops.join(', ')})`);
  }
  if (fade.bottom_fade !== false) {
    layers.push('linear-gradient(to top, transparent 0%, rgba(0, 0, 0, 0.45) 3.5%, #000 8.5%, #000 100%)');
  }
  const maskImage = layers.join(', ');
  return {
    WebkitMaskImage: maskImage,
    maskImage,
    // Intersect layers so side and bottom fades combine instead of overriding.
    WebkitMaskComposite: 'source-in',
    maskComposite: 'intersect',
  };
}

function normalizeHex(value: unknown, fallback: string): string {
  if (typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value.trim())) {
    return value.trim().toLowerCase();
  }
  return fallback;
}

function normalizeText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function normalizeId(value: unknown, fallbackPrefix: string, index: number): string {
  return typeof value === 'string' && value.trim() ? value.trim() : `${fallbackPrefix}-${index + 1}`;
}

export function normalizeDialogueShape(value: unknown): StageDialogueShape {
  return STAGE_DIALOGUE_SHAPES.some(item => item.value === value)
    ? value as StageDialogueShape
    : 'nikke';
}

export function normalizeCutsceneCategory(value: unknown): StageCutsceneCategory {
  return STAGE_CUTSCENE_CATEGORIES.some(item => item.value === value)
    ? value as StageCutsceneCategory
    : 'event';
}

export function normalizeAffinityIcon(value: unknown): StageAffinityIcon {
  return STAGE_AFFINITY_ICONS.some(item => item.value === value)
    ? value as StageAffinityIcon
    : 'heart';
}

export function normalizeCastLineupPosition(value: unknown): StageCastLineupPosition {
  return value === 'top' || value === 'hidden' ? value : 'bottom';
}

function normalizeStandingBounds(value: unknown) {
  if (!value || typeof value !== 'object') return {};
  const { top, aspect } = value as Record<string, unknown>;
  return typeof top === 'number' && top >= 0 && top <= 1 &&
    typeof aspect === 'number' && Number.isFinite(aspect) && aspect > 0
    ? { standing_bounds: { top, aspect } } : {};
}

function normalizeLegacyCode(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeSharedEmotionOverrides(raw: unknown): Record<string, StageSharedEmotionOverride> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const result: Record<string, StageSharedEmotionOverride> = {};
  for (const [slotId, entry] of Object.entries(raw as Record<string, unknown>)) {
    const key = slotId.trim();
    if (!key || !entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const obj = entry as Record<string, unknown>;
    const imageUrl = normalizeText(obj.image_url);
    const hasCustomScale = obj.scale !== undefined && obj.scale !== null && obj.scale !== '';
    const disabled = obj.disabled === true;
    const normalized: StageSharedEmotionOverride = {
      ...(imageUrl.trim() ? { image_url: imageUrl } : {}),
      ...(hasCustomScale ? { scale: clampScale(obj.scale) } : {}),
      ...(disabled ? { disabled: true } : {}),
    };
    if (Object.keys(normalized).length > 0) {
      result[key] = normalized;
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

export function normalizeSharedEmotionSlots(raw: unknown): StageSharedEmotionSlot[] {
  const list = Array.isArray(raw) ? raw : [];
  return list
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((slot, idx) => {
      const desc = normalizeText(slot.description);
      const legacyCode = normalizeLegacyCode(slot.legacy_code);
      return {
        id: normalizeId(slot.id, 'shared-emo', idx),
        name: normalizeText(slot.name),
        ...(desc.trim() ? { description: desc } : {}),
        ...(legacyCode ? { legacy_code: legacyCode } : {}),
      };
    });
}

export function normalizeLegacyImageLink(raw: unknown): StageLegacyImageLinkConfig | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const enabled = obj.enabled === true;
  const urlTemplate = normalizeText(obj.url_template);
  const defaultSlotCode = normalizeLegacyCode(obj.default_slot_code);
  if (!enabled && !urlTemplate.trim() && !defaultSlotCode) return undefined;
  return {
    enabled,
    url_template: urlTemplate,
    ...(defaultSlotCode ? { default_slot_code: defaultSlotCode } : {}),
  };
}

export function normalizeStageCharacters(raw: unknown): StageCharacter[] {
  const rawChars = Array.isArray(raw) ? raw : [];
  return rawChars
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item, idx) => {
      const rawEmotions = Array.isArray(item.emotions) ? item.emotions : [];
      const legacyFull = normalizeText(item.full_name);
      const rawAliases = Array.isArray(item.aliases)
        ? item.aliases.filter((v): v is string => typeof v === 'string')
        : legacyFull.trim()
          ? [legacyFull.trim()]
          : [];
      const legacyCode = normalizeLegacyCode(item.legacy_code);
      const sharedOverrides = normalizeSharedEmotionOverrides(item.shared_emotion_overrides);
      return {
        id: normalizeId(item.id, 'char', idx),
        name: normalizeText(item.name),
        full_name: Array.isArray(item.aliases) ? '' : legacyFull,
        aliases: rawAliases,
        color: normalizeSpeakerColor(item.color, STAGE_THEME_COLOR),
        default_image_url: normalizeText(item.default_image_url),
        ...(item.hide_from_cast === true ? { hide_from_cast: true } : {}),
        ...normalizeStandingBounds(item.standing_bounds),
        scale: clampScale(item.scale),
        offset_y: clampOffsetY(item.offset_y),
        edge_offset: clampOffsetY(item.edge_offset),
        sync_orientation: item.sync_orientation !== false,
        portrait_scale: item.portrait_scale !== undefined && item.portrait_scale !== null && item.portrait_scale !== ''
          ? clampScale(item.portrait_scale)
          : clampScale(item.scale),
        portrait_offset_y: item.portrait_offset_y !== undefined && item.portrait_offset_y !== null && item.portrait_offset_y !== ''
          ? clampOffsetY(item.portrait_offset_y)
          : clampOffsetY(item.offset_y),
        portrait_edge_offset: item.portrait_edge_offset !== undefined && item.portrait_edge_offset !== null && item.portrait_edge_offset !== ''
          ? clampOffsetY(item.portrait_edge_offset)
          : clampOffsetY(item.edge_offset),
        auto_flip: item.auto_flip === true,
        facing: item.facing === 'left' ? 'left' : 'right',
        layer_priority: clampStageLayerPriority(item.layer_priority),
        bottom_fade: item.bottom_fade !== false,
        left_fade: clampSideFade(item.left_fade),
        right_fade: clampSideFade(item.right_fade),
        emote_offset_x: clampEmoteOffsetX(item.emote_offset_x),
        emote_offset_y: clampEmoteOffsetY(item.emote_offset_y),
        flip: item.flip === true,
        ...(legacyCode ? { legacy_code: legacyCode } : {}),
        ...(sharedOverrides ? { shared_emotion_overrides: sharedOverrides } : {}),
        emotions: rawEmotions
          .filter((slot): slot is Record<string, unknown> => !!slot && typeof slot === 'object')
          .map((slot, slotIdx) => {
            const hasCustomScale = slot.scale !== undefined && slot.scale !== null && slot.scale !== '';
            const desc = normalizeText(slot.description);
            const slotLegacyCode = normalizeLegacyCode(slot.legacy_code);
            return {
              id: normalizeId(slot.id, 'emo', slotIdx),
              name: normalizeText(slot.name),
              image_url: normalizeText(slot.image_url),
              ...(desc.trim() ? { description: desc } : {}),
              ...(hasCustomScale ? { scale: clampScale(slot.scale) } : {}),
              ...(slotLegacyCode ? { legacy_code: slotLegacyCode } : {}),
            };
          }),
      };
    });
}

export function normalizeStageConfig(raw: unknown): StageWorkConfig {
  const base = createDefaultStageConfig();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;
  const uiRaw = (obj.ui && typeof obj.ui === 'object' ? obj.ui : {}) as Record<string, unknown>;
  const rawLocs = Array.isArray(obj.locations) ? obj.locations : [];
  const rawCgs = Array.isArray(obj.cutscenes) ? obj.cutscenes : [];
  const sharedEmotionsEnabled = obj.shared_emotions_enabled === true;
  const sharedEmotions = normalizeSharedEmotionSlots(obj.shared_emotions);
  const legacyImageLink = normalizeLegacyImageLink(obj.legacy_image_link);

  return {
    version: 1,
    enabled: obj.enabled === true,
    default_mode: obj.default_mode === 'stage' ? 'stage' : 'standard',
    default_cut_mode: obj.default_cut_mode === 'sentence' ? 'sentence' : 'paragraph',
    breathing_enabled: obj.breathing_enabled !== false,
    affinity_enabled: obj.affinity_enabled === true,
    affinity_icon: normalizeAffinityIcon(obj.affinity_icon),
    ui: {
      dialogue_shape: normalizeDialogueShape(uiRaw.dialogue_shape),
      status_style: normalizeCodeBlockStyle(uiRaw.status_style ?? DEFAULT_STAGE_UI.status_style),
      accent_color: normalizeHex(uiRaw.accent_color, DEFAULT_STAGE_UI.accent_color),
      panel_bg_color: normalizeHex(uiRaw.panel_bg_color, DEFAULT_STAGE_UI.panel_bg_color),
      text_color: normalizeHex(uiRaw.text_color, DEFAULT_STAGE_UI.text_color),
      use_theme_colors: uiRaw.use_theme_colors !== false,
    },
    characters: normalizeStageCharacters(obj.characters),
    locations: (() => {
      let defaultAssigned = false;
      return rawLocs
        .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
        .map((item, idx) => {
          const isDefault = item.is_default === true && !defaultAssigned;
          if (isDefault) defaultAssigned = true;
          return {
            id: normalizeId(item.id, 'loc', idx),
            name: normalizeText(item.name),
            description: normalizeText(item.description),
            single_period: item.single_period === true,
            is_default: isDefault,
            day_image_url: normalizeText(item.day_image_url),
            night_image_url: normalizeText(item.night_image_url),
            day_portrait_url: normalizeText(item.day_portrait_url),
            night_portrait_url: normalizeText(item.night_portrait_url),
          };
        });
    })(),
    cutscenes: rawCgs
      .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
      .map((item, idx) => ({
        id: normalizeId(item.id, 'cg', idx),
        name: normalizeText(item.name),
        category: normalizeCutsceneCategory(item.category),
        description: normalizeText(item.description),
        image_url: normalizeText(item.image_url),
      })),
    stage_prompt_note: normalizeText(obj.stage_prompt_note),
    ...(obj.cast_lineup_position === 'top' || obj.cast_lineup_position === 'hidden'
      ? { cast_lineup_position: obj.cast_lineup_position }
      : {}),
    ...(sharedEmotionsEnabled ? { shared_emotions_enabled: true } : {}),
    ...(sharedEmotions.length > 0 ? { shared_emotions: sharedEmotions } : {}),
    ...(legacyImageLink ? { legacy_image_link: legacyImageLink } : {}),
  };
}

/** Check if a stage config contains any non-default configuration worth storing. */
export function hasCustomStageConfig(config: StageWorkConfig | null | undefined): boolean {
  if (!config) return false;
  const normalized = normalizeStageConfig(config);
  const defaults = createDefaultStageConfig();
  return JSON.stringify(normalized) !== JSON.stringify(defaults);
}

/** Merge extra stage characters from active plugins into a work's StageWorkConfig without duplicating IDs. */
export function mergeStageConfigWithPlugins(
  config: StageWorkConfig | null | undefined,
  pluginCharacters: readonly StageCharacter[] | null | undefined,
): StageWorkConfig {
  const base = normalizeStageConfig(config);
  if (!pluginCharacters || pluginCharacters.length === 0) return base;
  const extras = normalizeStageCharacters(pluginCharacters);
  if (extras.length === 0) return base;
  const seenIds = new Set(base.characters.map(ch => ch.id));
  const appended: StageCharacter[] = [];
  for (const ch of extras) {
    if (seenIds.has(ch.id)) continue;
    seenIds.add(ch.id);
    appended.push(ch);
  }
  if (appended.length === 0) return base;
  return {
    ...base,
    characters: [...base.characters, ...appended],
  };
}

/** Validate an external image URL for user input in Stage Mode editor. */
export function isValidExternalImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/** Allow external http(s) URLs or built-in /stage/ fallback assets when rendering StageView. */
export function isValidStageImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/stage/')) return true;
  return isValidExternalImageUrl(trimmed);
}

/** Deterministically pick one of the two built-in cowboy-shot fallback silhouettes for an unregistered character. */
export function fallbackCharacterImageForName(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return hash % 2 === 0 ? STAGE_FALLBACK_ASSETS.char1 : STAGE_FALLBACK_ASSETS.char2;
}

/** Decide whether a character should be horizontally mirrored at a given slot position. */
export function shouldAutoFlipForPosition(
  character: Pick<StageCharacter, 'auto_flip' | 'facing'> | null | undefined,
  position: 'left' | 'center' | 'right',
): boolean {
  if (!character?.auto_flip) return false;
  const facing: StageCharacterFacing = character.facing === 'left' ? 'left' : 'right';
  // Left slot faces right toward center; right slot faces left toward center.
  if (position === 'left') return facing === 'left';
  if (position === 'right') return facing === 'right';
  return false;
}

/** Collect all recognized names (primary + aliases + legacy full_name) for a character. */
export function getStageCharacterNames(character: StageCharacter): string[] {
  const names: string[] = [];
  if (character.name.trim()) names.push(character.name);
  if (Array.isArray(character.aliases)) {
    for (const alias of character.aliases) {
      if (typeof alias === 'string' && alias.trim()) names.push(alias);
    }
  }
  if ((!Array.isArray(character.aliases) || character.aliases.length === 0) && character.full_name?.trim()) {
    names.push(character.full_name);
  }
  return names;
}

/** Match speaker text against character's primary name or any alias (case/whitespace-tolerant). */
export function findStageCharacterBySpeaker(
  characters: readonly StageCharacter[],
  speaker: string,
): StageCharacter | null {
  const target = normalizeSpeakerKey(speaker);
  if (!target) return null;
  // Exact match on primary name or any alias first.
  for (const ch of characters) {
    for (const candidate of getStageCharacterNames(ch)) {
      if (normalizeSpeakerKey(candidate) === target) {
        return ch;
      }
    }
  }
  // Compact whitespace match (e.g. "앨리스하퍼트" vs "앨리스 하퍼트").
  const compactTarget = target.replace(/\s+/g, '');
  for (const ch of characters) {
    for (const candidate of getStageCharacterNames(ch)) {
      const compact = normalizeSpeakerKey(candidate).replace(/\s+/g, '');
      if (compact && compact === compactTarget) {
        return ch;
      }
    }
  }
  return null;
}

export type StageCharacterResolutionContext = Pick<
  StageWorkConfig,
  'shared_emotions_enabled' | 'shared_emotions' | 'legacy_image_link'
>;

export interface ParsedLegacyImageUrl {
  charCode: string;
  slotCode: string;
}

export interface ParsedBulkLegacyCodeEntry {
  name: string;
  code: string;
}

const LEGACY_CHAR_PLACEHOLDER_RE = /\{(?:char(?:\s*변수)?|인물코드)\}/gi;
const LEGACY_SLOT_PLACEHOLDER_RE = /\{(?:slot(?:\s*변수)?|var(?:\s*변수)?|슬롯코드)\}/gi;
const LEGACY_ANY_PLACEHOLDER_RE = /\{(?:char(?:\s*변수)?|인물코드|slot(?:\s*변수)?|var(?:\s*변수)?|슬롯코드)\}/gi;

/** Inspect whether a legacy URL template includes character and slot placeholders. */
export function hasLegacyTemplatePlaceholders(template: string): { hasChar: boolean; hasSlot: boolean } {
  const trimmed = template.trim();
  LEGACY_CHAR_PLACEHOLDER_RE.lastIndex = 0;
  LEGACY_SLOT_PLACEHOLDER_RE.lastIndex = 0;
  return {
    hasChar: LEGACY_CHAR_PLACEHOLDER_RE.test(trimmed),
    hasSlot: LEGACY_SLOT_PLACEHOLDER_RE.test(trimmed),
  };
}

/** Build an external image URL from a legacy URL template and case-sensitive char/slot codes. */
export function buildLegacyImageUrl(
  legacyLink: StageLegacyImageLinkConfig | null | undefined,
  charCode: string | null | undefined,
  slotCode: string | null | undefined,
): string {
  if (!legacyLink?.enabled) return '';
  const template = legacyLink.url_template.trim();
  const char = (charCode ?? '').trim();
  const slot = (slotCode ?? '').trim();
  if (!template || !char || !slot) return '';
  const { hasChar, hasSlot } = hasLegacyTemplatePlaceholders(template);
  if (!hasChar || !hasSlot) return '';
  const built = template
    .replace(LEGACY_CHAR_PLACEHOLDER_RE, () => char)
    .replace(LEGACY_SLOT_PLACEHOLDER_RE, () => slot);
  return isValidExternalImageUrl(built) ? built : '';
}

function escapeRegExpLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Reverse-match an external image URL against a legacy URL template to extract case-sensitive char/slot codes. */
export function parseLegacyImageUrl(
  legacyLink: StageLegacyImageLinkConfig | null | undefined,
  url: string | null | undefined,
): ParsedLegacyImageUrl | null {
  if (!legacyLink?.enabled) return null;
  const template = legacyLink.url_template.trim();
  const candidate = (url ?? '').trim();
  if (!template || !candidate) return null;
  const { hasChar, hasSlot } = hasLegacyTemplatePlaceholders(template);
  if (!hasChar || !hasSlot) return null;

  let pattern = '^';
  let cursor = 0;
  let charGroupIdx = -1;
  let slotGroupIdx = -1;
  let groupCount = 0;
  LEGACY_ANY_PLACEHOLDER_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = LEGACY_ANY_PLACEHOLDER_RE.exec(template)) !== null) {
    if (match.index > cursor) {
      pattern += escapeRegExpLiteral(template.slice(cursor, match.index));
    }
    const token = match[0];
    LEGACY_CHAR_PLACEHOLDER_RE.lastIndex = 0;
    const isChar = LEGACY_CHAR_PLACEHOLDER_RE.test(token);
    groupCount += 1;
    if (isChar && charGroupIdx < 0) charGroupIdx = groupCount;
    if (!isChar && slotGroupIdx < 0) slotGroupIdx = groupCount;
    pattern += '([^/?#]+)';
    cursor = match.index + token.length;
  }
  if (cursor < template.length) {
    pattern += escapeRegExpLiteral(template.slice(cursor));
  }
  pattern += '$';

  if (charGroupIdx < 0 || slotGroupIdx < 0) return null;
  const result = new RegExp(pattern).exec(candidate);
  if (!result) return null;
  const charCode = result[charGroupIdx]?.trim() ?? '';
  const slotCode = result[slotGroupIdx]?.trim() ?? '';
  if (!charCode || !slotCode) return null;
  return { charCode, slotCode };
}

/** Parse bulk "캐릭터 이름=코드" lines (ignoring blank lines and # headings). */
export function parseBulkLegacyCharacterCodes(text: string): ParsedBulkLegacyCodeEntry[] {
  const entries: ParsedBulkLegacyCodeEntry[] = [];
  const seen = new Set<string>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;
    const cleaned = line.replace(/^[-*•]\s*/, '');
    const sepIndex = cleaned.indexOf('=');
    if (sepIndex <= 0) continue;
    const name = cleaned.slice(0, sepIndex).trim();
    const code = cleaned.slice(sepIndex + 1).trim();
    if (!name || !code) continue;
    const dedupeKey = normalizeSpeakerKey(name);
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    entries.push({ name, code });
  }
  return entries;
}

/** Find a stage character by exact case-sensitive legacy_code. */
export function findStageCharacterByLegacyCode(
  characters: readonly StageCharacter[],
  charCode: string,
): StageCharacter | null {
  const target = charCode.trim();
  if (!target) return null;
  return characters.find(ch => ch.legacy_code?.trim() === target) ?? null;
}

/** Extract unique emotion slot definitions from existing characters to bootstrap shared status slots. */
export function extractSharedEmotionsFromCharacters(
  characters: readonly StageCharacter[],
): StageSharedEmotionSlot[] {
  const slots: StageSharedEmotionSlot[] = [];
  const seen = new Set<string>();
  for (const ch of characters) {
    for (const em of ch.emotions) {
      const trimmedName = em.name.trim();
      if (!trimmedName) continue;
      const key = normalizeSpeakerKey(trimmedName);
      if (seen.has(key)) continue;
      seen.add(key);
      const desc = em.description?.trim();
      const legacyCode = em.legacy_code?.trim();
      slots.push({
        id: crypto.randomUUID(),
        name: trimmedName,
        ...(desc ? { description: desc } : {}),
        ...(legacyCode ? { legacy_code: legacyCode } : {}),
      });
    }
  }
  return slots;
}

/** Resolve the default standing URL for a character (direct default_image_url > legacy default_slot_code). */
export function resolveCharacterDefaultImageUrl(
  character: StageCharacter,
  context?: StageCharacterResolutionContext | null,
): string {
  const direct = character.default_image_url.trim();
  if (direct) return direct;
  const legacy = context?.legacy_image_link;
  if (legacy?.enabled && legacy.default_slot_code?.trim() && character.legacy_code?.trim()) {
    const generated = buildLegacyImageUrl(legacy, character.legacy_code, legacy.default_slot_code);
    if (generated) return generated;
  }
  return '';
}

/** Return effective emotion slots for a character, merging shared slots (when enabled) and legacy URL generation. */
export function getEffectiveCharacterEmotions(
  character: StageCharacter,
  context?: StageCharacterResolutionContext | null,
): ResolvedStageEmotionSlot[] {
  const legacy = context?.legacy_image_link;
  const sharedEnabled = context?.shared_emotions_enabled === true;
  const sharedDefs = sharedEnabled && Array.isArray(context?.shared_emotions)
    ? context.shared_emotions
    : [];
  const out: ResolvedStageEmotionSlot[] = [];
  const coveredNames = new Set<string>();

  if (sharedEnabled) {
    const overrides = character.shared_emotion_overrides ?? {};
    for (const def of sharedDefs) {
      const override = overrides[def.id];
      const disabled = override?.disabled === true;
      const directUrl = override?.image_url?.trim() ?? '';
      const legacyUrl = !disabled && !directUrl && legacy?.enabled
        ? buildLegacyImageUrl(legacy, character.legacy_code, def.legacy_code)
        : '';
      const resolvedUrl = disabled ? '' : (directUrl || legacyUrl);
      const nameKey = normalizeSpeakerKey(def.name);
      if (nameKey) coveredNames.add(nameKey);
      out.push({
        id: def.id,
        name: def.name,
        ...(def.description?.trim() ? { description: def.description } : {}),
        image_url: override?.image_url ?? '',
        resolved_image_url: resolvedUrl,
        is_legacy_generated: !disabled && !directUrl && !!legacyUrl,
        is_shared: true,
        disabled,
        ...(typeof override?.scale === 'number' && Number.isFinite(override.scale)
          ? { scale: clampScale(override.scale) }
          : {}),
        ...(def.legacy_code?.trim() ? { legacy_code: def.legacy_code.trim() } : {}),
      });
    }
  }

  for (const em of character.emotions) {
    const nameKey = normalizeSpeakerKey(em.name);
    if (sharedEnabled && nameKey && coveredNames.has(nameKey)) continue;
    const directUrl = em.image_url.trim();
    const legacyUrl = !directUrl && legacy?.enabled
      ? buildLegacyImageUrl(legacy, character.legacy_code, em.legacy_code)
      : '';
    const resolvedUrl = directUrl || legacyUrl;
    out.push({
      id: em.id,
      name: em.name,
      ...(em.description?.trim() ? { description: em.description } : {}),
      image_url: em.image_url,
      resolved_image_url: resolvedUrl,
      is_legacy_generated: !directUrl && !!legacyUrl,
      is_shared: false,
      disabled: false,
      ...(typeof em.scale === 'number' && Number.isFinite(em.scale) ? { scale: clampScale(em.scale) } : {}),
      ...(em.legacy_code?.trim() ? { legacy_code: em.legacy_code.trim() } : {}),
    });
  }

  return out;
}

/** Find an effective emotion slot on a character by exact case-sensitive legacy_code. */
export function findEmotionSlotByLegacyCode(
  character: StageCharacter,
  slotCode: string,
  context?: StageCharacterResolutionContext | null,
): ResolvedStageEmotionSlot | null {
  const target = slotCode.trim();
  if (!target) return null;
  const slots = getEffectiveCharacterEmotions(character, context);
  return slots.find(slot => slot.legacy_code?.trim() === target) ?? null;
}

/** Resolve emotion image URL for a character, automatically falling back to default standing. */
export function resolveCharacterImageUrl(
  character: StageCharacter,
  emotion?: string | null,
  context?: StageCharacterResolutionContext | null,
): string {
  const key = normalizeSpeakerKey(emotion ?? '');
  const effectiveSlots = getEffectiveCharacterEmotions(character, context);
  if (key && key !== '기본' && key !== 'default') {
    const found = effectiveSlots.find(slot => normalizeSpeakerKey(slot.name) === key);
    if (found && found.resolved_image_url) return found.resolved_image_url;
  }
  const defaultUrl = resolveCharacterDefaultImageUrl(character, context);
  if (defaultUrl) return defaultUrl;
  // If default_image_url and default_slot_code are both blank, fall back to an explicit '기본'/'default' slot if present.
  const explicitDefaultSlot = effectiveSlots.find(
    slot => (normalizeSpeakerKey(slot.name) === '기본' || normalizeSpeakerKey(slot.name) === 'default')
      && slot.resolved_image_url,
  );
  return explicitDefaultSlot?.resolved_image_url ?? '';
}

/** Resolve standing scale for a character emotion, falling back to the character's default scale. */
export function resolveCharacterScale(
  character: StageCharacter,
  emotion?: string | null,
  context?: StageCharacterResolutionContext | null,
): number {
  const key = normalizeSpeakerKey(emotion ?? '');
  if (key && key !== '기본' && key !== 'default') {
    const found = getEffectiveCharacterEmotions(character, context)
      .find(slot => normalizeSpeakerKey(slot.name) === key);
    if (found && typeof found.scale === 'number' && Number.isFinite(found.scale)) {
      return clampScale(found.scale);
    }
  }
  return clampScale(character.scale);
}

/** Resolve location background URL for day/night, falling back to whichever variant is filled. */
export function resolveLocationImageUrl(location: StageLocation, period?: 'day' | 'night' | null): string {
  return resolveLocationBackground(location, period, 'landscape').imageUrl;
}

/** Check whether a location has at least one valid external background image URL. */
export function hasUsableLocationImage(location: StageLocation): boolean {
  return isValidExternalImageUrl(location.day_image_url)
    || isValidExternalImageUrl(location.night_image_url)
    || isValidExternalImageUrl(location.day_portrait_url)
    || isValidExternalImageUrl(location.night_portrait_url);
}

/** Return the sole usable background location when a work registers only one location with an image. */
export function getSingleDefaultLocation(locations: readonly StageLocation[]): StageLocation | null {
  const usable = locations.filter(hasUsableLocationImage);
  return usable.length === 1 ? usable[0] : null;
}

/** Return the explicitly marked default location (if it has a usable image), or fall back to the sole usable location. */
export function getDefaultLocation(locations: readonly StageLocation[]): StageLocation | null {
  const explicit = locations.find(loc => loc.is_default === true && hasUsableLocationImage(loc));
  if (explicit) return explicit;
  return getSingleDefaultLocation(locations);
}

/** Resolve orientation-matched background URL; matchedOrientation=false triggers blurred ambient margins. */
export function resolveLocationBackground(
  location: StageLocation,
  period: 'day' | 'night' | null | undefined,
  orientation: 'landscape' | 'portrait',
): { imageUrl: string; matchedOrientation: boolean } {
  const landDay = location.day_image_url.trim();
  const landNight = location.night_image_url.trim();
  const portDay = (location.day_portrait_url ?? '').trim();
  const portNight = (location.night_portrait_url ?? '').trim();

  const pickPeriod = (day: string, night: string) =>
    location.single_period
      ? (day || night)
      : period === 'night'
        ? (night || day)
        : (day || night);

  const landscape = pickPeriod(landDay, landNight);
  const portrait = pickPeriod(portDay, portNight);

  if (orientation === 'portrait') {
    if (portrait) return { imageUrl: portrait, matchedOrientation: true };
    if (landscape) return { imageUrl: landscape, matchedOrientation: false };
    return { imageUrl: '', matchedOrientation: true };
  }
  if (landscape) return { imageUrl: landscape, matchedOrientation: true };
  if (portrait) return { imageUrl: portrait, matchedOrientation: false };
  return { imageUrl: '', matchedOrientation: true };
}

function normalizeSpeakerKey(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

export const STAGE_LANDSCAPE_PERCENT = { min: 50, max: 150, default: 90 } as const;

export function normalizeLandscapePercent(value: unknown): number {
  const { min, max } = STAGE_LANDSCAPE_PERCENT;
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(min, Math.min(max, Math.round(value)))
    : STAGE_LANDSCAPE_PERCENT.default;
}

export function stageOrientation(width: number, height: number, percent: number) {
  return width * 100 >= height * percent ? 'landscape' : 'portrait';
}
