import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { defaultColors } from './promptParts';

export const colorKey = ['prompt-part-colors'] as const;
export function usePromptColors() {
  return useQuery({
    queryKey: colorKey,
    queryFn: async (): Promise<typeof defaultColors> => {
      const { data, error } = await supabase.from('prompt_part_colors').select('kind,hex');
      if (error) throw error;
      return { ...defaultColors, ...Object.fromEntries(data.map(row => [row.kind, row.hex])) };
    },
  });
}
