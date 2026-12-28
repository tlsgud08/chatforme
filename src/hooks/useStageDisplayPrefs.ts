import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/lib/supabase';
import { showToast } from '@/lib/toast';
import {
  normalizeStageDisplayPrefs,
  STAGE_DISPLAY_PREFS_EVENT,
  STAGE_DISPLAY_PREFS_KEY,
  type StageDisplayPrefs,
} from '@/lib/stageDisplayPrefs';

export function useStageDisplayPrefs() {
  const { user } = useAuth();
  const [prefs, setPrefs] = useState<StageDisplayPrefs>(() =>
    normalizeStageDisplayPrefs(user?.user_metadata?.[STAGE_DISPLAY_PREFS_KEY]),
  );
  const prefsRef = useRef<StageDisplayPrefs>(prefs);
  prefsRef.current = prefs;
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const versionRef = useRef(0);
  const userIdRef = useRef(user?.id);
  userIdRef.current = user?.id;

  const rawMeta = user?.user_metadata?.[STAGE_DISPLAY_PREFS_KEY];
  useEffect(() => {
    const next = normalizeStageDisplayPrefs(rawMeta);
    prefsRef.current = next;
    setPrefs(next);
  }, [user?.id, rawMeta]);

  useEffect(() => {
    const onRefresh = (event: Event) => {
      const next = normalizeStageDisplayPrefs((event as CustomEvent).detail);
      prefsRef.current = next;
      setPrefs(next);
    };
    window.addEventListener(STAGE_DISPLAY_PREFS_EVENT, onRefresh);
    return () => window.removeEventListener(STAGE_DISPLAY_PREFS_EVENT, onRefresh);
  }, []);

  const update = useCallback((patch: Partial<StageDisplayPrefs>) => {
    const next = normalizeStageDisplayPrefs({ ...prefsRef.current, ...patch });
    prefsRef.current = next;
    setPrefs(next);
    window.dispatchEvent(new CustomEvent(STAGE_DISPLAY_PREFS_EVENT, { detail: next }));

    const owner = userIdRef.current;
    if (!owner) return;
    const operation = ++versionRef.current;
    queueRef.current = queueRef.current
      .then(async () => {
        if (userIdRef.current !== owner) return;
        const { error } = await supabase.auth.updateUser({
          data: { [STAGE_DISPLAY_PREFS_KEY]: next },
        });
        if (error && userIdRef.current === owner) {
          showToast('스테이지 표시 설정 저장 실패: ' + error.message);
          if (operation === versionRef.current) {
            const { data, error: readError } = await supabase.auth.getUser();
            if (!readError && data.user?.id === owner && operation === versionRef.current) {
              const serverValue = normalizeStageDisplayPrefs(
                data.user.user_metadata?.[STAGE_DISPLAY_PREFS_KEY],
              );
              prefsRef.current = serverValue;
              setPrefs(serverValue);
              window.dispatchEvent(
                new CustomEvent(STAGE_DISPLAY_PREFS_EVENT, { detail: serverValue }),
              );
            }
          }
        }
      })
      .catch(() => {
        if (userIdRef.current === owner) {
          showToast('스테이지 표시 설정을 저장하지 못했습니다.');
        }
      });
  }, []);

  return { prefs, update };
}
