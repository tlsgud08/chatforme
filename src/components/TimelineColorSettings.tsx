import { useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { fetchTimelineColors, timelineColorsQueryKey, type TimelineColorPreset } from '@/lib/timelineColors';

export default function TimelineColorSettings() {
  const client = useQueryClient();
  const query = useQuery({ queryKey: timelineColorsQueryKey, queryFn: fetchTimelineColors, staleTime: 30_000 });
  const [changes, setChanges] = useState<Record<string, TimelineColorPreset>>({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const lock = useRef(false);
  const presets = Object.values({
    ...Object.fromEntries((query.data ?? []).map(preset => [preset.id, preset])),
    ...changes,
  }).sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));

  function change(preset: TimelineColorPreset) {
    setChanges(previous => ({ ...previous, [preset.id]: preset }));
    setMessage('');
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const updated = Object.values(changes).map(preset => ({ ...preset, label: preset.label.trim() }));
    if (lock.current || !query.data || !updated.length) return;
    if (updated.some(preset => !preset.label)) { setMessage('색 이름을 입력해 주세요.'); return; }
    lock.current = true;
    setSaving(true);
    setMessage('');
    try {
      const { error } = await supabase.from('timeline_color_presets').upsert(updated);
      if (error) throw error;
      await client.invalidateQueries({ queryKey: timelineColorsQueryKey });
      setChanges({});
      setMessage('색 프리셋을 저장했습니다.');
    } catch {
      setMessage('색 프리셋을 저장하지 못했습니다. 다시 시도해 주세요.');
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }

  return <form className="rounded-lg border border-brand/30 p-4" onSubmit={event => void save(event)}>
    <h3 className="font-semibold">시간선 색 프리셋</h3>
    <p className="my-2 text-xs text-slate-400">사용을 끈 색은 새 메모와 끝점에서 숨겨집니다. 이미 적용된 색은 계속 표시됩니다.</p>
    {query.isPending && <p role="status" className="text-sm">색 프리셋을 불러오는 중…</p>}
    {query.isError && <button type="button" className="text-sm underline" onClick={() => void query.refetch()}>색 프리셋 다시 불러오기</button>}
    <fieldset disabled={saving || !query.data} className="flex flex-col gap-2">
      {presets.map((preset, index) => <div key={preset.id} className="flex items-center gap-2">
        <input aria-label={`프리셋 ${index + 1} 색`} type="color" value={preset.hex}
          onChange={event => change({ ...preset, hex: event.target.value })} className="h-9 w-10 shrink-0 cursor-pointer rounded bg-surface p-1" />
        <input aria-label={`프리셋 ${index + 1} 이름`} value={preset.label} maxLength={40} required
          onChange={event => change({ ...preset, label: event.target.value })}
          placeholder="색 이름" className="min-w-0 flex-1 rounded bg-surface px-2 py-2 text-sm" />
        <label className="flex shrink-0 items-center gap-1 text-sm">
          <input aria-label={`프리셋 ${index + 1} 사용`} type="checkbox" checked={preset.enabled}
            onChange={event => change({ ...preset, enabled: event.target.checked })} /> 사용
        </label>
      </div>)}
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className="rounded bg-surface px-3 py-2 text-sm"
          onClick={() => change({ id: crypto.randomUUID(), label: '', hex: '#008da8', enabled: true,
            position: (presets.at(-1)?.position ?? 0) + 1 })}>색 추가</button>
        <button type="submit" disabled={!Object.keys(changes).length} className="rounded bg-brand px-3 py-2 text-sm text-white disabled:opacity-50">색 프리셋 저장</button>
        {!!Object.keys(changes).length && <button type="button" className="rounded bg-surface px-3 py-2 text-sm"
          onClick={() => { setChanges({}); setMessage(''); }}>취소</button>}
      </div>
    </fieldset>
    {message && <p role="status" className="mt-2 text-sm">{message}</p>}
  </form>;
}
