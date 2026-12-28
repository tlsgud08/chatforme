import { supabase } from './supabase';
import { normalizeStageCharacters, type StageCharacter } from './stageConfig';
import type { ActivePlugin, Plugin } from '@/types/db';

type PluginReference = Pick<ActivePlugin, 'id' | 'name' | 'stage_characters'>;
type PluginMetadata = Pick<Plugin, 'id' | 'work_id' | 'name' | 'description'>;
type PluginStageRow = PluginMetadata & Pick<Plugin, 'stage_characters'>;
type PluginRow = PluginStageRow & Pick<Plugin, 'prompt'>;
const BATCH_SIZE = 100;

/** Only IDs are used for lookup. RLS remains the source of access control. */
async function readPluginRows<T extends PluginMetadata>(
  active: readonly PluginReference[] | undefined, workId: string,
  columns: string, signal?: AbortSignal,
): Promise<Map<string, T>> {
  signal?.throwIfAborted();
  const ids = [...new Set((active ?? []).map(plugin => plugin.id))];
  const byId = new Map<string, T>();
  for (let offset = 0; offset < ids.length; offset += BATCH_SIZE) {
    let query = supabase.from('plugins').select(columns).in('id', ids.slice(offset, offset + BATCH_SIZE));
    if (signal) query = query.abortSignal(signal);
    const { data, error } = await query;
    signal?.throwIfAborted();
    if (error) throw new Error('활성 플러그인을 불러오지 못했습니다. 연결을 확인하고 다시 시도해 주세요.');
    for (const row of (data ?? []) as unknown as T[]) {
      if (!row.work_id || row.work_id === workId) byId.set(row.id, row);
    }
  }
  return byId;
}

/** Lightweight menu refresh; does not transfer prompt bodies. */
export function loadActivePluginMetadata(active: readonly PluginReference[] | undefined, workId: string, signal?: AbortSignal) {
  return readPluginRows<PluginMetadata>(active, workId, 'id,work_id,name,description', signal);
}

/** Load live stage character definitions attached to active plugins (preserving activation order). */
export async function loadActivePluginStageCharacters(
  active: readonly PluginReference[] | undefined,
  workId: string,
  signal?: AbortSignal,
): Promise<StageCharacter[]> {
  if (!active?.length) return [];
  const rows = await readPluginRows<PluginStageRow>(active, workId, 'id,work_id,name,description,stage_characters', signal);
  const characters: StageCharacter[] = [];
  for (const ref of active) {
    const row = rows.get(ref.id);
    const raw = row ? row.stage_characters : ref.stage_characters;
    const normalized = normalizeStageCharacters(raw);
    if (normalized.length > 0) characters.push(...normalized);
  }
  return characters;
}

/** Resolve on every generation, preserving activation order and original bytes.
 * Never fall back to a saved prompt after deletion or loss of read permission.
 * Keep the old session JSON format for compatibility with existing rooms/clients.
 */
export async function loadActivePlugins(active: readonly PluginReference[] | undefined, workId: string, signal?: AbortSignal): Promise<ActivePlugin[]> {
  if (!active?.length) return [];
  const rows = await readPluginRows<PluginRow>(active, workId, 'id,work_id,name,description,prompt,stage_characters', signal);
  return active.map((reference, index) => {
    const row = rows.get(reference.id);
    if (!row || !row.prompt.trim()) {
      throw new Error(`활성 플러그인 ${index + 1}번 (${reference.name || reference.id})의 원본이 삭제되었거나 접근할 수 없습니다. 세션 메뉴에서 제외하거나 접근 가능한 플러그인으로 바꿔 주세요. 멀티채팅에서는 생성 담당자도 원본을 읽을 수 있어야 합니다.`);
    }
    const stageCharacters = normalizeStageCharacters(row.stage_characters);
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      prompt: row.prompt,
      ...(stageCharacters.length > 0 ? { stage_characters: stageCharacters } : {}),
    };
  });
}
