import { useEffect, useRef, useState } from 'react';
import { workThemeScopeKey } from '@/lib/workCombination';
import { loadWorkThemeCatalog } from '@/lib/workThemeData';
import type { SavedTheme } from '@/lib/theme';
import type { Session } from '@/types/db';

const empty: SavedTheme[] = [];
export function useRoomThemeCatalog(session: Session | null | undefined, userId: string | undefined, onError: (error: unknown) => void) {
  const scope = session && userId ? [userId, session.id, workThemeScopeKey(session)].join('/') : '';
  const [catalog, setCatalog] = useState({ scope: '', themes: empty });
  const report = useRef(onError);
  report.current = onError;
  useEffect(() => {
    if (!scope || !session || !userId) return;
    let pending: AbortController | undefined;
    const refresh = async () => {
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      try {
        const { themes } = await loadWorkThemeCatalog(session, userId, controller.signal);
        if (!controller.signal.aborted) {
          setCatalog(current => current.scope === scope && current.themes.length === themes.length
            && current.themes.every((theme, i) => theme.id === themes[i].id && theme.updated_at === themes[i].updated_at)
            ? current : { scope, themes });
        }
      } catch (error) { if (!controller.signal.aborted) report.current(error); }
    };
    void refresh();
    window.addEventListener('inuchat:theme-changed', refresh);
    return () => { pending?.abort(); window.removeEventListener('inuchat:theme-changed', refresh); };
  }, [scope]);
  return catalog.scope === scope ? catalog.themes : empty;
}
