import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { Persona } from '@/types/db';

export const personaQueryKey = (userId?: string) => ['personas', userId] as const;

export function usePersonas(userId?: string) {
  return useQuery({
    queryKey: personaQueryKey(userId),
    enabled: !!userId,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.from('personas').select('*')
        .eq('user_id', userId!).order('created_at').order('id').abortSignal(signal);
      if (error) throw error;
      // Stable sort preserves the server's creation order for new and pre-migration rows.
      return ((data ?? []) as Persona[]).sort((a, b) =>
        (a.sort_order ?? Number.MAX_SAFE_INTEGER) - (b.sort_order ?? Number.MAX_SAFE_INTEGER));
    },
  });
}
