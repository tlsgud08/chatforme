import { supabase } from '@/lib/supabase';

export interface TimelineColorPreset {
  id: string;
  label: string;
  hex: string;
  position: number;
  enabled: boolean;
}

export const timelineColorsQueryKey = ['timeline-color-presets'] as const;

export async function fetchTimelineColors({ signal }: { signal: AbortSignal }): Promise<TimelineColorPreset[]> {
  const { data, error } = await supabase.from('timeline_color_presets')
    .select('id,label,hex,position,enabled').order('position').order('id').abortSignal(signal);
  if (error) throw error;
  return data;
}
