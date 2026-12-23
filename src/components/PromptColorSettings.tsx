import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { defaultColors, kinds } from '@/lib/promptParts';
import { colorKey, usePromptColors } from '@/lib/promptColors';

export default function PromptColorSettings() {
  const query = usePromptColors();
  const client = useQueryClient();
  const [changes, setChanges] = useState<Partial<typeof defaultColors>>({});
  const colors = { ...defaultColors, ...query.data, ...changes };
  const save = useMutation({
    mutationFn: async () => {
      const rows = Object.entries(changes).map(([kind,hex]) => ({ kind,hex }));
      const { error } = await supabase.from('prompt_part_colors').upsert(rows);
      if (error) throw error;
    },
    onSuccess: async () => {
      client.setQueryData(colorKey, colors);
      setChanges({});
      await client.invalidateQueries({ queryKey: colorKey });
    },
  });
  return <section className="rounded-lg border border-brand/30 p-4">
    <h3 className="font-semibold">프롬프트 블록 테두리 색상</h3>
    <p className="my-2 text-xs text-slate-400">모든 작품의 편집 화면에 공통으로 적용돼요.</p>
    {query.isError && <button onClick={() => query.refetch()}>색상 다시 불러오기</button>}
    <fieldset disabled={!query.data || save.isPending} className="flex flex-wrap gap-2 text-sm">
      {Object.entries(colors).map(([key, hex]) => <label key={key} className="flex items-center gap-2 rounded-lg border p-2" style={{borderColor:hex}}>
        {kinds[key as keyof typeof kinds]}
        <input type="color" value={hex} onChange={e => {
          save.reset();
          setChanges({...changes,[key]:e.target.value});
        }}/>
      </label>)}
      <div className="flex w-full gap-3">
        <button type="button" onClick={() => {save.reset(); setChanges(defaultColors);}}>기본색 복원</button>
        <button type="button" className="rounded bg-brand px-3 py-2 text-white disabled:opacity-50"
          disabled={!Object.keys(changes).length} onClick={() => save.mutate()}>색상 저장</button>
      </div>
    </fieldset>
    <p role="status" className="text-sm">{save.isError ? '색상을 저장하지 못했어요.' : save.isSuccess ? '색상을 저장했어요.' : ''}</p>
  </section>;
}
