import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { applyNoiseTextRate } from '@/lib/noiseTextAnimation';
import {
  defaultNoiseTextConfig, isNoiseTextLength, isNoiseTextRate, maxNoiseTextLength,
  maxNoiseTextRate, minNoiseTextLength, minNoiseTextRate, type NoiseTextConfig,
} from '@/lib/noiseTextConfig';
import {
  fetchNoiseTextSettings, noiseTextSettingsQueryKey, noiseTextSettingsStaleTime, saveNoiseTextSettings,
} from '@/lib/noiseTextSettings';

export default function NoiseTextSettings() {
  const client = useQueryClient();
  const [draft, setDraft] = useState<Partial<Record<keyof NoiseTextConfig, string>>>({});
  const query = useQuery({
    queryKey: noiseTextSettingsQueryKey, queryFn: fetchNoiseTextSettings, staleTime: noiseTextSettingsStaleTime,
  });
  const mutation = useMutation({
    mutationFn: saveNoiseTextSettings,
    onSuccess: async settings => {
      await client.cancelQueries({ queryKey: noiseTextSettingsQueryKey });
      client.setQueryData(noiseTextSettingsQueryKey, settings);
      applyNoiseTextRate(settings.frames_per_second);
      setDraft({});
    },
  });
  const rateInput = draft.frames_per_second ?? query.data?.frames_per_second.toString() ?? '';
  const lengthInput = draft.max_length ?? query.data?.max_length.toString() ?? '';
  const rate = Number(rateInput);
  const length = Number(lengthInput);
  const valid = isNoiseTextRate(rate) && isNoiseTextLength(length);
  const unavailable = query.data === undefined || mutation.isPending;
  const changed = rate !== query.data?.frames_per_second || length !== query.data?.max_length;

  function change(key: keyof NoiseTextConfig, value: string) {
    setDraft(current => ({ ...current, [key]: value }));
    if (!mutation.isIdle) mutation.reset();
  }

  function save(event: FormEvent) {
    event.preventDefault();
    if (!query.data || unavailable || !valid || !changed) return;
    const patch: Partial<NoiseTextConfig> = {};
    if (rate !== query.data.frames_per_second) patch.frames_per_second = rate;
    if (length !== query.data.max_length) patch.max_length = length;
    mutation.mutate(patch);
  }

  return (
    <form className="rounded-lg border border-brand/30 p-4" onSubmit={save}>
      <h3 className="font-semibold">노이즈 텍스트</h3>
      <p className="my-2 text-xs text-slate-400">
        모든 채팅방의 <code>{'{{noisetext=5}}'}</code> 연출에 적용돼요. 기본값은 초당 {defaultNoiseTextConfig.frames_per_second}회, 최대 {defaultNoiseTextConfig.max_length}자예요.
      </p>
      <fieldset className="flex flex-wrap items-end gap-2" disabled={unavailable}>
        <label className="flex flex-col gap-1 text-sm">
          초당 갱신 횟수
          <input type="number" min={minNoiseTextRate} max={maxNoiseTextRate} step={1} required
            value={rateInput} onChange={event => change('frames_per_second', event.currentTarget.value)}
            className="w-28 rounded-lg bg-surface px-3 py-2" />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          최대 글자 수
          <input type="number" min={minNoiseTextLength} max={maxNoiseTextLength} step={1} required
            value={lengthInput} onChange={event => change('max_length', event.currentTarget.value)}
            className="w-28 rounded-lg bg-surface px-3 py-2" />
        </label>
        <button type="submit" disabled={!valid || !changed}
          className="rounded bg-brand px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {mutation.isPending ? '저장 중…' : '노이즈 텍스트 설정 저장'}
        </button>
      </fieldset>
      {query.isPending && <p role="status" className="mt-2 text-sm">노이즈 텍스트 설정을 불러오는 중…</p>}
      {query.isError && <button type="button" className="mt-2 text-sm underline" onClick={() => void query.refetch()}>노이즈 텍스트 설정 다시 불러오기</button>}
      {mutation.isError && <p role="alert" className="mt-2 text-sm text-red-300">노이즈 텍스트 설정을 저장하지 못했습니다. 다시 시도해 주세요.</p>}
      {mutation.isSuccess && <p role="status" className="mt-2 text-sm">노이즈 텍스트 설정을 저장했습니다.</p>}
    </form>
  );
}
