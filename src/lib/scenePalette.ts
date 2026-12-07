import { dayNightDisplayVariant, dayNightModeEnabled, finalThemeDirective, resolveThemeDirectiveChoice } from './themeDirectives';
import { paletteFor, type SavedTheme, type ThemePalette, type ThemeSessionOverride, type ThemeVariant } from './theme';

export function scenePaletteResolver(session: ThemeSessionOverride, themes: SavedTheme[], variant: ThemeVariant, qualified: boolean) {
  const dayNight = dayNightModeEnabled(session, variant);
  // A recorded tag remains meaningful if another theme is later removed.
  if (session.theme_override != null || !themes.length) return null;
  return (content: string): ThemePalette | null => {
    const resolve = (name: string) => resolveThemeDirectiveChoice(name, themes, dayNight, qualified);
    const name = finalThemeDirective(content, token => token === 'keep' || !!resolve(token));
    const choice = name && resolve(name);
    if (!choice) return null;
    const display = dayNightDisplayVariant(choice.theme, { ...session, theme_period: choice.period }, variant, variant);
    return paletteFor(choice.theme, display)?.palette ?? null;
  };
}
