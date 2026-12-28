import { normalizeCodeBlockStyle, type CodeBlockStyle } from './codeBlockStyles';

export type StageDisplayMode = 'standard' | 'stage';
export type StageCutMode = 'paragraph' | 'sentence';
export type StageDialogueShape = 'nikke' | 'glass' | 'tactical' | 'novel';
export type StageCutsceneCategory = 'event' | 'intimate' | 'death' | 'other';

export const STAGE_DIALOGUE_SHAPES = [
  { value: 'nikke', label: '시네마 그라데이션 (니케 스타일)', desc: '하단 다크 그라데이션 + 화자 세로 컬러 바' },
  { value: 'tactical', label: '택티컬 HUD', desc: '각진 프레임 + 전술 단말기 포인트 라인' },
  { value: 'glass', label: '글래스 패널', desc: '반투명 블러 카드 + 깔끔한 모서리' },
  { value: 'novel', label: '클래식 노벨', desc: '은은한 테두리 + 독서 집중형 대사창' },
] as const;

export const STAGE_CUTSCENE_CATEGORIES: { value: StageCutsceneCategory; label: string }[] = [
  { value: 'event', label: '이벤트 / 일반' },
  { value: 'intimate', label: 'H씬 / 친밀' },
  { value: 'death', label: '사망 / 배드엔딩' },
  { value: 'other', label: '기타 특수' },
];

export const STAGE_SPEAKER_PALETTE = [
  '#38bdf8', '#f472b6', '#a78bfa', '#34d399', '#fbbf24', '#fb7185', '#60a5fa', '#f97316',
] as const;

export interface StageEmotionSlot {
  id: string;
  name: string;
  image_url: string;
}

export interface StageCharacter {
  id: string;
  name: string;
  full_name: string;
  color: string;
  default_image_url: string;
  /** Standing size percentage (50~150, default 100) for natural height comparison. */
  scale: number;
  /** Vertical offset percentage (-30~30, default 0) for framing alignment. */
  offset_y: number;
  emotions: StageEmotionSlot[];
}

export interface StageLocation {
  id: string;
  name: string;
  description: string;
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
  ui: StageUiAppearance;
  characters: StageCharacter[];
  locations: StageLocation[];
  cutscenes: StageCutscene[];
  stage_prompt_note: string;
}

export const DEFAULT_STAGE_UI: StageUiAppearance = {
  dialogue_shape: 'nikke',
  status_style: 'neon',
  accent_color: '#38bdf8',
  panel_bg_color: '#090d16',
  text_color: '#f8fafc',
  use_theme_colors: false,
};

export function createDefaultStageConfig(): StageWorkConfig {
  return {
    version: 1,
    enabled: false,
    default_mode: 'standard',
    default_cut_mode: 'paragraph',
    breathing_enabled: true,
    ui: { ...DEFAULT_STAGE_UI },
    characters: [],
    locations: [],
    cutscenes: [],
    stage_prompt_note: '',
  };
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

export function normalizeStageConfig(raw: unknown): StageWorkConfig {
  const base = createDefaultStageConfig();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;
  const uiRaw = (obj.ui && typeof obj.ui === 'object' ? obj.ui : {}) as Record<string, unknown>;
  const rawChars = Array.isArray(obj.characters) ? obj.characters : [];
  const rawLocs = Array.isArray(obj.locations) ? obj.locations : [];
  const rawCgs = Array.isArray(obj.cutscenes) ? obj.cutscenes : [];

  return {
    version: 1,
    enabled: obj.enabled === true,
    default_mode: obj.default_mode === 'stage' ? 'stage' : 'standard',
    default_cut_mode: obj.default_cut_mode === 'sentence' ? 'sentence' : 'paragraph',
    breathing_enabled: obj.breathing_enabled !== false,
    ui: {
      dialogue_shape: normalizeDialogueShape(uiRaw.dialogue_shape),
      status_style: normalizeCodeBlockStyle(uiRaw.status_style ?? DEFAULT_STAGE_UI.status_style),
      accent_color: normalizeHex(uiRaw.accent_color, DEFAULT_STAGE_UI.accent_color),
      panel_bg_color: normalizeHex(uiRaw.panel_bg_color, DEFAULT_STAGE_UI.panel_bg_color),
      text_color: normalizeHex(uiRaw.text_color, DEFAULT_STAGE_UI.text_color),
      use_theme_colors: uiRaw.use_theme_colors === true,
    },
    characters: rawChars
      .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
      .map((item, idx) => {
        const rawEmotions = Array.isArray(item.emotions) ? item.emotions : [];
        return {
          id: normalizeId(item.id, 'char', idx),
          name: normalizeText(item.name),
          full_name: normalizeText(item.full_name),
          color: normalizeHex(item.color, STAGE_SPEAKER_PALETTE[idx % STAGE_SPEAKER_PALETTE.length]),
          default_image_url: normalizeText(item.default_image_url),
          scale: clampScale(item.scale),
          offset_y: clampOffsetY(item.offset_y),
          emotions: rawEmotions
            .filter((slot): slot is Record<string, unknown> => !!slot && typeof slot === 'object')
            .map((slot, slotIdx) => ({
              id: normalizeId(slot.id, 'emo', slotIdx),
              name: normalizeText(slot.name),
              image_url: normalizeText(slot.image_url),
            })),
        };
      }),
    locations: rawLocs
      .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
      .map((item, idx) => ({
        id: normalizeId(item.id, 'loc', idx),
        name: normalizeText(item.name),
        description: normalizeText(item.description),
        day_image_url: normalizeText(item.day_image_url),
        night_image_url: normalizeText(item.night_image_url),
        day_portrait_url: normalizeText(item.day_portrait_url),
        night_portrait_url: normalizeText(item.night_portrait_url),
      })),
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
  };
}

/** Check if a stage config contains any non-default configuration worth storing. */
export function hasCustomStageConfig(config: StageWorkConfig | null | undefined): boolean {
  if (!config) return false;
  const normalized = normalizeStageConfig(config);
  const defaults = createDefaultStageConfig();
  return JSON.stringify(normalized) !== JSON.stringify(defaults);
}

/** Validate an external image URL for safe rendering in Stage Mode. */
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

/** Match speaker text against character's short name or full name (case/whitespace-tolerant). */
export function findStageCharacterBySpeaker(
  characters: readonly StageCharacter[],
  speaker: string,
): StageCharacter | null {
  const target = normalizeSpeakerKey(speaker);
  if (!target) return null;
  // Exact match on name or full_name first.
  for (const ch of characters) {
    if (normalizeSpeakerKey(ch.name) === target || normalizeSpeakerKey(ch.full_name) === target) {
      return ch;
    }
  }
  // Compact whitespace match (e.g. "앨리스하퍼트" vs "앨리스 하퍼트").
  const compactTarget = target.replace(/\s+/g, '');
  for (const ch of characters) {
    const compactName = normalizeSpeakerKey(ch.name).replace(/\s+/g, '');
    const compactFull = normalizeSpeakerKey(ch.full_name).replace(/\s+/g, '');
    if ((compactName && compactName === compactTarget) || (compactFull && compactFull === compactTarget)) {
      return ch;
    }
  }
  return null;
}

/** Resolve emotion image URL for a character, automatically falling back to default_image_url. */
export function resolveCharacterImageUrl(character: StageCharacter, emotion?: string | null): string {
  const key = normalizeSpeakerKey(emotion ?? '');
  if (key && key !== '기본' && key !== 'default') {
    const found = character.emotions.find(slot => normalizeSpeakerKey(slot.name) === key && slot.image_url.trim());
    if (found) return found.image_url.trim();
  }
  return character.default_image_url.trim();
}

/** Resolve location background URL for day/night, falling back to whichever variant is filled. */
export function resolveLocationImageUrl(location: StageLocation, period?: 'day' | 'night' | null): string {
  return resolveLocationBackground(location, period, 'landscape').imageUrl;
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
    period === 'night' ? (night || day) : (day || night);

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
