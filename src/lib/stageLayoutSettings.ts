import type { CSSProperties } from 'react';
import { normalizeLandscapePercent, STAGE_LANDSCAPE_PERCENT } from './stageConfig';
import { supabase } from './supabase';

export interface StagePortraitLayoutConfig {
  /** Left character horizontal anchor in % (5..48, default 25). */
  left_x: number;
  /** Right character horizontal anchor in % (52..95, default 75). */
  right_x: number;
  /** Center/solo character horizontal anchor in % (20..80, default 50). */
  center_x: number;
  /** Standing slot bottom baseline in % (-15..35, default 9). */
  standing_bottom: number;
  /** Solo character slot height in % (45..105, default 84). */
  solo_height: number;
  /** Multi-character (2-3) slot height in % (45..105, default 78). */
  multi_height: number;
  /** Solo character slot width in % of viewport (55..140, default 112). */
  solo_width: number;
  /** Multi-character slot width in % of viewport (45..125, default 86). */
  multi_width: number;
  /** Upper fallback banner top offset in % of card layer (0..55, default 6). */
  banner_top: number;
  /** Solo fallback banner top offset in % of card layer (0..60, default 16). */
  banner_solo_top: number;
  /** Right fallback banner staggered top offset when both left & right banners appear (0..65, default 24). */
  banner_right_stagger_top: number;
  /** Fallback banner width in % of container (35..85, default 56). */
  banner_width: number;
}

export const DEFAULT_STAGE_PORTRAIT_LAYOUT: StagePortraitLayoutConfig = {
  left_x: 25,
  right_x: 75,
  center_x: 50,
  standing_bottom: 9,
  solo_height: 84,
  multi_height: 78,
  solo_width: 112,
  multi_width: 86,
  banner_top: 6,
  banner_solo_top: 16,
  banner_right_stagger_top: 24,
  banner_width: 56,
};

export const STAGE_PORTRAIT_LAYOUT_RANGES: Record<keyof StagePortraitLayoutConfig, { min: number; max: number }> = {
  left_x: { min: 5, max: 48 },
  right_x: { min: 52, max: 95 },
  center_x: { min: 20, max: 80 },
  standing_bottom: { min: -15, max: 35 },
  solo_height: { min: 45, max: 105 },
  multi_height: { min: 45, max: 105 },
  solo_width: { min: 20, max: 140 },
  multi_width: { min: 20, max: 125 },
  banner_top: { min: 0, max: 55 },
  banner_solo_top: { min: 0, max: 60 },
  banner_right_stagger_top: { min: 0, max: 65 },
  banner_width: { min: 20, max: 85 },
};

function clampLayoutField(key: keyof StagePortraitLayoutConfig, value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return DEFAULT_STAGE_PORTRAIT_LAYOUT[key];
  const { min, max } = STAGE_PORTRAIT_LAYOUT_RANGES[key];
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function normalizeStagePortraitLayout(raw: unknown): StagePortraitLayoutConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_STAGE_PORTRAIT_LAYOUT };
  const obj = raw as Record<string, unknown>;
  return {
    left_x: clampLayoutField('left_x', obj.left_x),
    right_x: clampLayoutField('right_x', obj.right_x),
    center_x: clampLayoutField('center_x', obj.center_x),
    standing_bottom: clampLayoutField('standing_bottom', obj.standing_bottom),
    solo_height: clampLayoutField('solo_height', obj.solo_height),
    multi_height: clampLayoutField('multi_height', obj.multi_height),
    solo_width: clampLayoutField('solo_width', obj.solo_width),
    multi_width: clampLayoutField('multi_width', obj.multi_width),
    banner_top: clampLayoutField('banner_top', obj.banner_top),
    banner_solo_top: clampLayoutField('banner_solo_top', obj.banner_solo_top),
    banner_right_stagger_top: clampLayoutField('banner_right_stagger_top', obj.banner_right_stagger_top),
    banner_width: clampLayoutField('banner_width', obj.banner_width),
  };
}

export function stagePortraitLayoutCssVars(layout: StagePortraitLayoutConfig): CSSProperties {
  return {
    '--stage-p-left-x': `${layout.left_x}%`,
    '--stage-p-right-x': `${layout.right_x}%`,
    '--stage-p-center-x': `${layout.center_x}%`,
    '--stage-p-standing-bottom': `${layout.standing_bottom}%`,
    '--stage-p-solo-height': `${layout.solo_height}%`,
    '--stage-p-multi-height': `${layout.multi_height}%`,
    '--stage-p-solo-width': `${layout.solo_width}%`,
    '--stage-p-multi-width': `${layout.multi_width}%`,
    '--stage-p-banner-top': `${layout.banner_top}%`,
    '--stage-p-banner-solo-top': `${layout.banner_solo_top}%`,
    '--stage-p-banner-stagger-top': `${layout.banner_right_stagger_top}%`,
    '--stage-p-banner-width': `${layout.banner_width}%`,
  } as CSSProperties;
}

export type StageLayoutConfig = StagePortraitLayoutConfig;

/** Landscape defaults mirror the previous hard-coded StageView.css
 * `@media (min-width: 768px) and (orientation: landscape)` rules, so
 * existing screens look identical until an operator changes them. */
export const DEFAULT_STAGE_LANDSCAPE_LAYOUT: StageLayoutConfig = {
  left_x: 28,
  right_x: 72,
  center_x: 50,
  standing_bottom: 0,
  solo_height: 88,
  multi_height: 88,
  solo_width: 44,
  multi_width: 44,
  banner_top: 8,
  banner_solo_top: 50,
  banner_right_stagger_top: 8,
  banner_width: 38,
};

export interface StageLayoutSettings {
  landscapePercent: number;
  portrait: StageLayoutConfig;
  landscape: StageLayoutConfig;
}

export const DEFAULT_STAGE_LAYOUT_SETTINGS: StageLayoutSettings = {
  landscapePercent: STAGE_LANDSCAPE_PERCENT.default,
  portrait: DEFAULT_STAGE_PORTRAIT_LAYOUT,
  landscape: DEFAULT_STAGE_LANDSCAPE_LAYOUT,
};

function normalizeLayoutWithDefaults(
  raw: unknown,
  defaults: StageLayoutConfig,
): StageLayoutConfig {
  if (!raw || typeof raw !== 'object') return { ...defaults };
  const obj = raw as Record<string, unknown>;
  const out = { ...defaults };
  (Object.keys(defaults) as (keyof StageLayoutConfig)[]).forEach(key => {
    const num = typeof obj[key] === 'number' ? (obj[key] as number) : Number(obj[key]);
    if (!Number.isFinite(num)) return;
    const { min, max } = STAGE_PORTRAIT_LAYOUT_RANGES[key];
    out[key] = Math.max(min, Math.min(max, Math.round(num)));
  });
  return out;
}

/**
 * Stored shape (existing `portrait_layout` jsonb column, no migration):
 * flat portrait fields plus a nested `landscape` object. Older clients
 * ignore the nested key; rows saved before landscape existed simply
 * fall back to the landscape defaults.
 */
export function normalizeStageLayoutSettings(raw: unknown): StageLayoutSettings {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    landscapePercent: normalizeLandscapePercent(obj.landscapePercent),
    portrait: normalizeLayoutWithDefaults(obj, DEFAULT_STAGE_PORTRAIT_LAYOUT),
    landscape: normalizeLayoutWithDefaults(obj.landscape, DEFAULT_STAGE_LANDSCAPE_LAYOUT),
  };
}

export function stageLandscapeLayoutCssVars(layout: StageLayoutConfig): CSSProperties {
  return {
    '--stage-l-left-x': `${layout.left_x}%`,
    '--stage-l-right-x': `${layout.right_x}%`,
    '--stage-l-center-x': `${layout.center_x}%`,
    '--stage-l-standing-bottom': `${layout.standing_bottom}%`,
    '--stage-l-solo-height': `${layout.solo_height}%`,
    '--stage-l-multi-height': `${layout.multi_height}%`,
    '--stage-l-solo-width': `${layout.solo_width}%`,
    '--stage-l-multi-width': `${layout.multi_width}%`,
    '--stage-l-banner-top': `${layout.banner_top}%`,
    '--stage-l-banner-solo-top': `${layout.banner_solo_top}%`,
    '--stage-l-banner-stagger-bottom': `${layout.banner_right_stagger_top}%`,
    '--stage-l-banner-width': `${layout.banner_width}%`,
  } as CSSProperties;
}

export function stageLayoutCssVars(settings: StageLayoutSettings): CSSProperties {
  return {
    ...stagePortraitLayoutCssVars(settings.portrait),
    ...stageLandscapeLayoutCssVars(settings.landscape),
  } as CSSProperties;
}

export const stageLayoutSettingsQueryKey = ['stage-layout-settings'] as const;
export const stageLayoutSettingsStaleTime = 5 * 60_000;

export async function fetchStageLayoutSettings(): Promise<StageLayoutSettings> {
  const { data, error } = await supabase
    .from('stage_layout_settings')
    .select('portrait_layout')
    .eq('id', 1)
    .maybeSingle();
  if (error) throw error;
  return normalizeStageLayoutSettings(data?.portrait_layout);
}

export async function saveStageLayoutSettings(
  next: StageLayoutSettings,
): Promise<StageLayoutSettings> {
  const portrait = normalizeLayoutWithDefaults(next.portrait, DEFAULT_STAGE_PORTRAIT_LAYOUT);
  const landscape = normalizeLayoutWithDefaults(next.landscape, DEFAULT_STAGE_LANDSCAPE_LAYOUT);
  const normalized = { ...portrait, landscape, landscapePercent: normalizeLandscapePercent(next.landscapePercent) };
  const { data, error } = await supabase
    .from('stage_layout_settings')
    .update({ portrait_layout: normalized, updated_at: new Date().toISOString() })
    .eq('id', 1)
    .select('portrait_layout')
    .single();
  if (error || !data) throw error ?? new Error('스테이지 세로 레이아웃 설정을 저장하지 못했습니다.');
  return normalizeStageLayoutSettings(data.portrait_layout);
}
