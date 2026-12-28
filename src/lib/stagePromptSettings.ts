import { supabase } from './supabase';
import type { StagePromptOverrides } from './stageDirectives';

export interface StagePromptSettingsConfig {
  direction_rules: string;
  affinity_rule: string;
}

export const stagePromptSettingsQueryKey = ['stage-prompt-settings'] as const;
export const stagePromptSettingsStaleTime = 5 * 60_000;

export async function fetchStagePromptSettings(signal?: AbortSignal): Promise<StagePromptSettingsConfig> {
  let query = supabase
    .from('stage_prompt_settings')
    .select('direction_rules,affinity_rule')
    .eq('id', 1);
  if (signal) query = query.abortSignal(signal);
  const { data, error } = await query.maybeSingle();
  if (error) throw error;
  return {
    direction_rules: typeof data?.direction_rules === 'string' ? data.direction_rules : '',
    affinity_rule: typeof data?.affinity_rule === 'string' ? data.affinity_rule : '',
  };
}

export async function saveStagePromptSettings(
  next: StagePromptOverrides,
): Promise<StagePromptSettingsConfig> {
  const payload = {
    direction_rules: typeof next.direction_rules === 'string' ? next.direction_rules : '',
    affinity_rule: typeof next.affinity_rule === 'string' ? next.affinity_rule : '',
    updated_at: new Date().toISOString(),
  };
  const { data, error } = await supabase
    .from('stage_prompt_settings')
    .update(payload)
    .eq('id', 1)
    .select('direction_rules,affinity_rule')
    .single();
  if (error || !data) throw error ?? new Error('스테이지 모드 프롬프트 설정을 저장하지 못했습니다.');
  return {
    direction_rules: typeof data.direction_rules === 'string' ? data.direction_rules : '',
    affinity_rule: typeof data.affinity_rule === 'string' ? data.affinity_rule : '',
  };
}
