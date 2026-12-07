import type { CSSProperties } from 'react';
import { scenePaletteVariables, type ThemePalette } from './theme';

const css = new WeakMap<ThemePalette, CSSProperties>();
export function sceneStyle(palette?: ThemePalette, previous?: ThemePalette): CSSProperties | undefined {
  if (!palette) return undefined;
  let style = css.get(palette);
  if (!style) { style = scenePaletteVariables(palette) as CSSProperties; css.set(palette, style); }
  if (!previous || previous.main === palette.main) return style;
  return { ...style, '--scene-from': previous.main } as CSSProperties;
}
