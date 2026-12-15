import { supabase } from '@/lib/supabase';
import { isNoiseTextLength, isNoiseTextRate, type NoiseTextConfig } from './noiseTextConfig';

const fields = 'frames_per_second,max_length';
export const noiseTextSettingsQueryKey = ['noise-text-settings'] as const;
export const noiseTextSettingsStaleTime = 30_000;

function settingsFrom(row: Partial<NoiseTextConfig> | null): NoiseTextConfig {
  if (!isNoiseTextRate(row?.frames_per_second) || !isNoiseTextLength(row.max_length)) {
    throw new Error('노이즈 텍스트 설정을 확인할 수 없습니다.');
  }
  return { frames_per_second: row.frames_per_second, max_length: row.max_length };
}

export async function fetchNoiseTextSettings({ signal }: { signal: AbortSignal }): Promise<NoiseTextConfig> {
  const { data, error } = await supabase.from('noise_text_settings').select(fields).eq('id', 1).abortSignal(signal).single();
  if (error) throw error;
  return settingsFrom(data);
}

export async function saveNoiseTextSettings(patch: Partial<NoiseTextConfig>): Promise<NoiseTextConfig> {
  const { data, error } = await supabase.from('noise_text_settings').update(patch).eq('id', 1).select(fields).single();
  if (error) throw error;
  return settingsFrom(data);
}
