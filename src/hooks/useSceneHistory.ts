import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { supabase } from '@/lib/supabase';
import { scenePaletteResolver } from '@/lib/scenePalette';
import { DEFAULT_DARK, DEFAULT_LIGHT, paletteFor, previewThemeVariant, resolveThemeSelection, subscribeAppliedTheme, type SavedTheme, type ThemePalette } from '@/lib/theme';
import { activeThemeWorkIds } from '@/lib/workCombination';
import type { Message, Profile, Session, Work } from '@/types/db';

type SceneMessage = Pick<Message, 'id' | 'content' | 'role' | 'turn_index' | 'generation_status'> & Partial<Pick<Message, 'is_active_variant' | 'is_hidden'>>;

export function useSceneHistory(session: Session | null, work: Work | null, profile: Profile | null, themes: SavedTheme[], messages: SceneMessage[], hasOlder: boolean, withheldId?: string) {
  const variant = useSyncExternalStore(subscribeAppliedTheme, previewThemeVariant, () => 'light' as const);
  const fluid = session?.theme_override == null && !!session;
  const qualified = session ? activeThemeWorkIds(session).length > 1 : false;
  const timeSwitch = session?.theme_day_night_enabled;
  const resolve = useMemo(() => fluid ? scenePaletteResolver({ theme_day_night_enabled: timeSwitch }, themes, variant, qualified) : null, [fluid, timeSwitch, themes, variant, qualified]);
  const first = hasOlder ? messages[0]?.turn_index : undefined;
  const sessionId = session?.id;
  const [prefix, setPrefix] = useState<{ sessionId: string; first: number; resolve: typeof resolve; palette: ThemePalette | null }>();
  useEffect(() => {
    if (!sessionId || first == null || !resolve) return;
    const controller = new AbortController();
    async function read() {
      for (let from = 0; ; from += 32) {
        const { data, error } = await supabase.from('messages').select('content').eq('session_id', sessionId!)
          .eq('role', 'assistant').eq('is_hidden', false).eq('is_active_variant', true).eq('generation_status', 'complete')
          .lt('turn_index', first!).like('content', '%{{theme::%').order('turn_index', { ascending: false })
          .order('created_at', { ascending: false }).order('id', { ascending: false }).range(from, from + 31).abortSignal(controller.signal);
        if (controller.signal.aborted || error) return;
        const palette = data?.map(row => resolve!(row.content)).find(Boolean) ?? null;
        if (palette || !data || data.length < 32) { setPrefix({ sessionId: sessionId!, first: first!, resolve, palette }); return; }
      }
    }
    void read();
    return () => controller.abort();
  }, [sessionId, first, resolve]);

  const base = resolveThemeSelection(profile, work, null, variant);
  const baseTheme = themes.find(theme => theme.id === base.themeId);
  const [personal, setPersonal] = useState<SavedTheme | null>(null);
  useEffect(() => {
    if (!resolve || !base.themeId || baseTheme) return;
    const controller = new AbortController();
    void supabase.from('themes').select('*').eq('id', base.themeId).abortSignal(controller.signal).maybeSingle()
      .then(({ data }) => { if (!controller.signal.aborted) setPersonal(data); });
    return () => controller.abort();
  }, [base.themeId, baseTheme, resolve]);
  const initial = baseTheme ?? (personal?.id === base.themeId ? personal : null);
  const fallback = (initial && paletteFor(initial, base.variant)?.palette) ?? (base.variant === 'dark' ? DEFAULT_DARK : DEFAULT_LIGHT);
  return useMemo(() => {
    const result = new Map<string, ThemePalette>();
    if (!resolve) return result;
    const knownPrefix = first != null && prefix?.sessionId === sessionId && prefix?.resolve === resolve && prefix.first >= first ? prefix : undefined;
    let palette = fallback;
    let tagged = false;
    for (const message of messages) {
      if (message.is_active_variant === false || message.id === withheldId) continue;
      // While a prepended page is looking up its own prefix, keep the color
      // already known at the old boundary until a more recent tag supersedes it.
      if (!tagged && knownPrefix?.palette && message.turn_index >= knownPrefix.first) {
        palette = knownPrefix.palette;
        tagged = true;
      }
      if (!message.is_hidden && message.role === 'assistant' && message.generation_status === 'complete') {
        const choice = resolve(message.content);
        if (choice) { palette = choice; tagged = true; }
      }
      result.set(message.id, palette);
    }
    // Rooms with no scene tags inherit the current room theme, including a manual selection.
    if (!tagged) result.clear();
    return result;
  }, [resolve, messages, prefix, sessionId, first, fallback, withheldId]);
}
