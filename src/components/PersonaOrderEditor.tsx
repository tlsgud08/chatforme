import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { personaQueryKey } from '@/hooks/usePersonas';
import { supabase } from '@/lib/supabase';
import type { Persona } from '@/types/db';
import InterfaceIcon from './InterfaceIcon';

interface Props {
  userId: string;
  personas: Persona[];
  onClose: () => void;
}

export default function PersonaOrderEditor({ userId, personas, onClose }: Props) {
  const queryClient = useQueryClient();
  const [original] = useState(personas);
  const [draft, setDraft] = useState(personas);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const changed = draft.some((p, i) => p.id !== original[i].id);

  function move(index: number, offset: -1 | 1) {
    const target = index + offset;
    if (saving || !draft[target]) return;
    const next = [...draft];
    [next[index], next[target]] = [next[target], next[index]];
    setDraft(next);
    setMessage(`${next[target].name} · ${next.length}개 중 ${target + 1}번째`);
  }

  async function save() {
    if (!changed || saving) return;
    setSaving(true);
    setError('');
    try {
      const { error } = await supabase.rpc('reorder_personas', {
        expected_ids: original.map(p => p.id),
        ordered_ids: draft.map(p => p.id),
      });
      if (error?.code === '40001') {
        await queryClient.invalidateQueries({ queryKey: personaQueryKey(userId) });
        setError('목록이 변경됐어요. 취소한 뒤 새 목록에서 다시 정렬해 주세요.');
        return;
      }
      if (error) throw error;
      const queryKey = personaQueryKey(userId);
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData(queryKey, draft.map((p, i) => ({ ...p, sort_order: i + 1 })));
      onClose();
    } catch {
      setError('순서를 저장하지 못했어요. 변경한 순서는 유지되니 다시 저장해 주세요.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className="mb-3 flex items-center gap-4">
        <h2 className="mr-auto font-semibold text-white">페르소나 순서</h2>
        <button type="button" disabled={saving} onClick={onClose} className="text-sm text-slate-400">취소</button>
        <button type="button" disabled={!changed || saving} onClick={save}
          className="text-sm font-semibold text-brand disabled:opacity-40">{saving ? '저장 중…' : '저장'}</button>
      </div>
      {error && <p role="alert" className="mb-3 text-sm text-red-400">{error}</p>}
      <p role="status" className="sr-only">{message}</p>
      <ol className="flex flex-col gap-2" aria-label="페르소나 순서">
        {draft.map((persona, index) => (
          <li key={persona.id} className="flex items-center gap-2 rounded-lg bg-surface p-3">
            <span className="w-5 shrink-0 text-xs tabular-nums text-slate-400">{index + 1}</span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <p className="truncate font-semibold text-white">{persona.name}</p>
                {persona.is_default && <span className="shrink-0 rounded bg-brand/20 px-1.5 py-0.5 text-[10px] text-brand">기본</span>}
              </div>
              <p className="truncate text-xs text-slate-400">{persona.description}</p>
            </div>
            {([-1, 1] as const).map(offset => (
              <button key={offset} type="button" onClick={() => move(index, offset)}
                disabled={saving || !draft[index + offset]}
                aria-label={`${persona.name} ${offset < 0 ? '위로' : '아래로'} 이동`}
                className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-surface2 text-slate-200 enabled:hover:text-brand disabled:opacity-25">
                <InterfaceIcon name={offset < 0 ? 'up' : 'down'} />
              </button>
            ))}
          </li>
        ))}
      </ol>
    </>
  );
}
