import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/lib/supabase';
import { showToast } from '@/lib/toast';
import {
  MOBILE_CHAT_MEDIA_WIDE_EVENT,
  MOBILE_CHAT_MEDIA_WIDE_KEY,
  applyMobileChatMediaWide,
  normalizeMobileChatMediaWide,
} from '@/lib/mobileChatMediaWide';

export function useMobileChatMediaWide() {
  const { user } = useAuth();
  const [enabled, setEnabled] = useState<boolean>(() =>
    normalizeMobileChatMediaWide(user?.user_metadata?.[MOBILE_CHAT_MEDIA_WIDE_KEY]),
  );
  const [busy, setBusy] = useState(false);
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const versionRef = useRef(0);
  const userIdRef = useRef(user?.id);
  userIdRef.current = user?.id;

  useEffect(() => {
    const next = normalizeMobileChatMediaWide(user?.user_metadata?.[MOBILE_CHAT_MEDIA_WIDE_KEY]);
    setEnabled(next);
    applyMobileChatMediaWide(next);
  }, [user?.id, user?.user_metadata?.[MOBILE_CHAT_MEDIA_WIDE_KEY]]);

  useEffect(() => {
    const onRefresh = (event: Event) => {
      const next = normalizeMobileChatMediaWide((event as CustomEvent).detail);
      setEnabled(next);
      applyMobileChatMediaWide(next);
    };
    window.addEventListener(MOBILE_CHAT_MEDIA_WIDE_EVENT, onRefresh);
    return () => window.removeEventListener(MOBILE_CHAT_MEDIA_WIDE_EVENT, onRefresh);
  }, []);

  const save = useCallback((next: boolean) => {
    const normalized = normalizeMobileChatMediaWide(next);
    setEnabled(normalized);
    applyMobileChatMediaWide(normalized);
    window.dispatchEvent(new CustomEvent(MOBILE_CHAT_MEDIA_WIDE_EVENT, { detail: normalized }));
    const owner = userIdRef.current;
    if (!owner) return;
    const operation = ++versionRef.current;
    setBusy(true);
    queueRef.current = queueRef.current
      .then(async () => {
        if (userIdRef.current !== owner) return;
        const { error } = await supabase.auth.updateUser({ data: { [MOBILE_CHAT_MEDIA_WIDE_KEY]: normalized } });
        if (error && userIdRef.current === owner) {
          showToast('모바일 글·이미지 폭 설정 저장 실패: ' + error.message);
          if (operation === versionRef.current) {
            const { data, error: readError } = await supabase.auth.getUser();
            if (!readError && data.user?.id === owner && operation === versionRef.current) {
              const serverValue = normalizeMobileChatMediaWide(data.user.user_metadata?.[MOBILE_CHAT_MEDIA_WIDE_KEY]);
              setEnabled(serverValue);
              applyMobileChatMediaWide(serverValue);
              window.dispatchEvent(new CustomEvent(MOBILE_CHAT_MEDIA_WIDE_EVENT, { detail: serverValue }));
            }
          }
        }
      })
      .catch(() => {
        if (userIdRef.current === owner) showToast('모바일 글·이미지 폭 설정을 저장하지 못했습니다.');
      })
      .finally(() => {
        if (userIdRef.current === owner && operation === versionRef.current) setBusy(false);
      });
  }, []);

  return { enabled, busy, save };
}
