import { supabase } from './supabase';
import { hasCustomStageConfig, normalizeStageConfig } from './stageConfig';
import type { KeywordBook, StartConfig, Work } from '@/types/db';

export interface WorkEditorState {
  work: Work;
  starts: StartConfig[];
  keywords: KeywordBook[];
  /** Exact raw JSON stored in work_stage_configs.config before client normalization. */
  rawStageConfig?: unknown;
}
const pick = (row: object, keys: string[]) => Object.fromEntries(keys.map(key => [key, (row as Record<string, unknown>)[key] ?? null]));
export function workEditorSnapshot(value: WorkEditorState) {
  return {
    prompt_parts: value.work.prompt_parts ?? null,
    work: pick(value.work, ['title', 'description', 'main_prompt', 'multichat_prompt', 'thumbnail_url', 'default_theme_id', 'default_theme_variant', 'visibility']),
    starts: value.starts.map(row => pick(row, ['id', 'name', 'initial_message', 'initial_context', 'keep_turns', 'is_default'])).sort((a, b) => String(a.id).localeCompare(String(b.id))),
    keywords: value.keywords.map(row => pick(row, ['id', 'name', 'keywords', 'content', 'activation_turns'])).sort((a, b) => String(a.id).localeCompare(String(b.id))),
  };
}

export function serializedStageConfig(work: Work) {
  return hasCustomStageConfig(work.stage_config) ? normalizeStageConfig(work.stage_config) : null;
}

/** A guarded replay can only acknowledge this exact saved snapshot. */
export async function saveWorkEditor(previous: WorkEditorState, next: WorkEditorState): Promise<void> {
  const args = { target_work: next.work.id, previous: workEditorSnapshot(previous), desired: workEditorSnapshot(next) };
  const prevStageConfig = previous.rawStageConfig !== undefined ? previous.rawStageConfig : serializedStageConfig(previous.work);
  const nextStageConfig = serializedStageConfig(next.work);
  const prevStagePrompt = previous.work.stage_main_prompt ?? null;
  const nextStagePrompt = next.work.stage_main_prompt ?? null;
  const hasStage = JSON.stringify(prevStageConfig) !== JSON.stringify(nextStageConfig) || prevStagePrompt !== nextStagePrompt;
  const hasDetail = hasStage || (previous.work.detailed_description ?? '') !== (next.work.detailed_description ?? '');
  const detailArgs = {
    target_work: args.target_work,
    previous: { ...args.previous, detailed_description: previous.work.detailed_description ?? '' },
    desired: { ...args.desired, detailed_description: next.work.detailed_description ?? '' },
  };
  const stageArgs = {
    target_work: args.target_work,
    previous: { ...detailArgs.previous, stage_config: prevStageConfig, stage_main_prompt: prevStagePrompt },
    desired: { ...detailArgs.desired, stage_config: nextStageConfig, stage_main_prompt: nextStagePrompt },
  };
  // Network failures only: at most 2 attempts total. Conflicts never retry.
  const maxAttempts = 2;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const { data, error } = hasStage
      ? await supabase.rpc('save_work_editor_stage', stageArgs)
      : hasDetail
        ? await supabase.rpc('save_work_editor_v2', detailArgs)
        : await supabase.rpc('save_work_editor_parts', args);
    if (!error && data === true) return;
    // Stage saves report a conflict as false (not an error) so the server can
    // count repeats of the identical stale snapshot: after 3, only that exact
    // request is paused for 10 minutes. A corrected save against the latest
    // work is a different snapshot and goes through immediately.
    if (!error && data === false) throw new Error('다른 화면에서 작품이 변경되었습니다. 수정 내용은 보존했으니, 최신 작품을 불러와 비교한 뒤 다시 저장해 주세요. 같은 낡은 저장을 반복하면 그 요청만 10분간 멈추지만, 최신 내용으로 고친 저장은 바로 할 수 있습니다.');
    if (error?.code === '40001') throw new Error('다른 화면에서 작품이 변경되었습니다. 수정 내용은 보존했으니 최신 작품과 비교해 주세요.');
    if (error?.code === 'PGRST202') throw new Error('작품 저장을 위한 서버 업데이트가 필요합니다. 수정 내용은 보존했습니다.');
    if (attempt || !/load failed|failed to fetch|networkerror|network request failed/i.test(error?.message ?? '')) throw error ?? new Error('저장 결과를 확인하지 못했습니다.');
  }
}
