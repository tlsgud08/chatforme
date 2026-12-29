import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { resolveStageBackgroundFromContent, type StageBackgroundState } from '@/lib/stageScript';
import type { StageWorkConfig } from '@/lib/stageConfig';
import type { Message } from '@/types/db';

type PrefixResult = { background: StageBackgroundState | null } | null;

interface PrefixState {
  sessionId: string;
  first: number;
  config: StageWorkConfig;
  result: PrefixResult;
}

/**
 * Restore the stage background set before the loaded message range.
 *
 * Only the loaded messages are parsed for scene state, so a {{bg::...}} tag
 * in an early turn would otherwise apply only after that turn is loaded.
 * This mirrors the theme prefix lookup in useSceneHistory but stays fully
 * separate from theme handling: it only reads the latest decisive bg tag
 * before the loaded range. StageView is mounted only in stage mode, and the
 * lookup runs only while older messages remain unloaded.
 *
 * Returns undefined while unknown / not applicable (parser keeps the default
 * location), otherwise the restored background (null means explicitly off).
 */
export function useStageBackgroundPrefix(
  sessionId: string | null | undefined,
  messages: readonly Pick<Message, 'turn_index'>[],
  hasOlder: boolean,
  config: StageWorkConfig,
): StageBackgroundState | null | undefined {
  const first = hasOlder ? messages[0]?.turn_index : undefined;
  const [prefix, setPrefix] = useState<PrefixState>();

  useEffect(() => {
    if (!sessionId || first == null) return;
    const controller = new AbortController();
    async function read() {
      for (let from = 0; ; from += 32) {
        const { data, error } = await supabase.from('messages').select('content').eq('session_id', sessionId!)
          .eq('role', 'assistant').eq('is_hidden', false).eq('is_active_variant', true).eq('generation_status', 'complete')
          .lt('turn_index', first!).ilike('content', '%{{bg::%').order('turn_index', { ascending: false })
          .order('created_at', { ascending: false }).order('id', { ascending: false }).range(from, from + 31).abortSignal(controller.signal);
        if (controller.signal.aborted || error) return;
        let result: PrefixResult = null;
        for (const row of data ?? []) {
          result = resolveStageBackgroundFromContent(row.content, config);
          if (result) break;
        }
        if (result || !data || data.length < 32) {
          setPrefix({ sessionId: sessionId!, first: first!, config, result });
          return;
        }
      }
    }
    void read();
    return () => controller.abort();
  }, [sessionId, first, config]);

  if (!sessionId || first == null) return undefined;
  // While a prepended page looks up its own prefix, keep the background
  // already known at the old boundary instead of flickering to the default.
  const known = prefix?.sessionId === sessionId && prefix.config === config && prefix.first >= first
    ? prefix
    : undefined;
  if (!known || !known.result) return undefined;
  return known.result.background;
}
