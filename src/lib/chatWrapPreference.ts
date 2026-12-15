import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { showToast } from '@/lib/toast';

export type ChatWrapMode = 'default' | 'readable' | 'legacy';
const table = 'chat_wrap_preferences';

function useChatWrap(userId: string | undefined, sessionId: string | null | undefined, enabled = true) {
  const queryKey = [table, userId, sessionId] as const;
  return useQuery({
    queryKey,
    enabled: enabled && !!userId,
    staleTime: 30_000,
    queryFn: async ({ signal }) => {
      const query = supabase.from(table).select('readable').eq('user_id', userId!);
      const { data, error } = await (sessionId ? query.eq('session_id', sessionId) : query.is('session_id', null))
        .abortSignal(signal).maybeSingle();
      if (error) throw error;
      return (data?.readable as boolean | undefined) ?? null;
    },
  });
}

function useSaveChatWrap(userId: string | undefined, sessionId: string | null) {
  const client = useQueryClient();
  const queryKey = [table, userId, sessionId] as const;
  return useMutation({
    mutationFn: async (readable: boolean | null) => {
      if (!userId) throw new Error('로그인이 필요합니다.');
      const { error } = readable === null && sessionId
        ? await supabase.from(table).delete().eq('user_id', userId).eq('session_id', sessionId)
        : await supabase.from(table).upsert({ user_id: userId, session_id: sessionId, readable }, { onConflict: 'user_id,session_id' });
      if (error) throw error;
    },
    onSuccess: async (_result, readable) => {
      await client.cancelQueries({ queryKey, exact: true });
      client.setQueryData(queryKey, readable);
    },
    onError: () => showToast('채팅 줄바꿈 설정을 저장하지 못했습니다.'),
  });
}

export function useGlobalChatWrap(userId?: string) {
  return useChatWrap(userId, null);
}

export function useGlobalChatWrapSettings(userId?: string) {
  const global = useGlobalChatWrap(userId);
  const mutation = useSaveChatWrap(userId, null);
  return { readable: global.data ?? true, busy: global.isLoading || mutation.isPending, save: mutation.mutate };
}

export function useRoomChatWrap(userId?: string, sessionId?: string) {
  const global = useGlobalChatWrap(userId);
  const room = useChatWrap(userId, sessionId, !!sessionId);
  const inherited = global.data ?? true;
  return { mode: room.data == null ? 'default' : room.data ? 'readable' : 'legacy',
    readable: room.data ?? inherited, global: inherited, loading: room.isLoading };
}

export function useRoomChatWrapSettings(userId: string | undefined, sessionId: string) {
  const room = useRoomChatWrap(userId, sessionId);
  const mutation = useSaveChatWrap(userId, sessionId);
  return { ...room, busy: room.loading || mutation.isPending,
    save: (mode: ChatWrapMode) => mutation.mutate(mode === 'default' ? null : mode === 'readable') };
}
