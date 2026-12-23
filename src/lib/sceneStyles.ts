import type { CSSProperties } from 'react';
import { scenePaletteVariables, type ThemePalette } from './theme';

const css = new WeakMap<ThemePalette, CSSProperties>();
export function sceneStyle(palette?: ThemePalette, previous?: ThemePalette): CSSProperties | undefined {
  if (!palette) return undefined;
  let style = css.get(palette);
  if (!style) { style = scenePaletteVariables(palette) as CSSProperties; css.set(palette, style); }
  if (!previous || (previous.main === palette.main && previous.accent === palette.accent)) return style;
  return { ...style, '--scene-from': previous.main, '--scene-from-accent': previous.accent } as CSSProperties;
}


// Background-only tokens: keep the actual text and controls on their own scene palette.
export function chatGradientStyle(top?: ThemePalette, bottom?: ThemePalette): CSSProperties | undefined {
  if (!top && !bottom) return undefined;
  return {
    '--chat-gradient-top-bg': top?.main,
    '--chat-gradient-top-accent': top?.accent,
    '--chat-gradient-bottom-bg': bottom?.main,
    '--chat-gradient-bottom-accent': bottom?.accent,
  } as CSSProperties;
}
