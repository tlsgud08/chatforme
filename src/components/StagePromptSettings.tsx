import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DEFAULT_STAGE_AFFINITY_RULE, DEFAULT_STAGE_DIRECTION_RULES } from '@/lib/stageDirectives';
import {
  fetchStagePromptSettings,
  saveStagePromptSettings,
  stagePromptSettingsQueryKey,
  stagePromptSettingsStaleTime,
  type StagePromptSettingsConfig,
} from '@/lib/stagePromptSettings';

function resolveDisplayValue(stored: string, fallback: string): string {
  return stored.trim() ? stored : fallback;
}

export default function StagePromptSettings() {
  const client = useQueryClient();
  const [draft, setDraft] = useState<StagePromptSettingsConfig | null>(null);

  const query = useQuery({
    queryKey: stagePromptSettingsQueryKey,
    queryFn: () => fetchStagePromptSettings(),
    staleTime: stagePromptSettingsStaleTime,
  });

  const mutation = useMutation({
    mutationFn: saveStagePromptSettings,
    onSuccess: async saved => {
      await client.cancelQueries({ queryKey: stagePromptSettingsQueryKey });
      client.setQueryData(stagePromptSettingsQueryKey, saved);
      setDraft(null);
    },
  });

  const stored = query.data ?? { direction_rules: '', affinity_rule: '' };
  const baseline: StagePromptSettingsConfig = {
    direction_rules: resolveDisplayValue(stored.direction_rules, DEFAULT_STAGE_DIRECTION_RULES),
    affinity_rule: resolveDisplayValue(stored.affinity_rule, DEFAULT_STAGE_AFFINITY_RULE),
  };
  const current = draft ?? baseline;
  const unavailable = query.data === undefined || mutation.isPending;
  const changed = current.direction_rules !== baseline.direction_rules
    || current.affinity_rule !== baseline.affinity_rule;

  function updateField(key: keyof StagePromptSettingsConfig, value: string) {
    setDraft(prev => ({ ...(prev ?? baseline), [key]: value }));
    if (!mutation.isIdle) mutation.reset();
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (unavailable || !changed) return;
    mutation.mutate({
      direction_rules: current.direction_rules.trim() === DEFAULT_STAGE_DIRECTION_RULES.trim()
        ? ''
        : current.direction_rules,
      affinity_rule: current.affinity_rule.trim() === DEFAULT_STAGE_AFFINITY_RULE.trim()
        ? ''
        : current.affinity_rule,
    });
  }

  return (
    <form className="rounded-lg border border-yellow-600/30 bg-yellow-950/20 p-4" onSubmit={handleSubmit}>
      <h3 className="mb-1 font-semibold text-yellow-400">스테이지 모드 프롬프트</h3>
      <p className="mb-4 text-xs text-slate-400">
        스테이지 모드가 켜진 채팅방에서 AI에게 전달되는 연출 규칙 프롬프트를 열람하고 편집할 수 있어요. 작품별 등장인물·장소·컷신 목록과 추가 연출 지침은 이 규칙 바로 아래에 자동으로 붙습니다.
      </p>

      <fieldset className="flex flex-col gap-4" disabled={unavailable}>
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label htmlFor="stage-direction-rules-input" className="text-xs font-semibold text-slate-200">
              스테이지 모드 기본 연출 규칙 (Stage Mode Rules)
            </label>
            <span className="text-[11px] tabular-nums text-slate-500">
              {current.direction_rules.length.toLocaleString('ko-KR')}자
            </span>
          </div>
          <textarea
            id="stage-direction-rules-input"
            aria-label="스테이지 모드 기본 연출 규칙"
            rows={14}
            value={current.direction_rules}
            onChange={e => updateField('direction_rules', e.target.value)}
            className="w-full resize-y rounded-lg bg-surface p-3 font-mono text-xs leading-relaxed outline-none"
          />
          <button
            type="button"
            onClick={() => updateField('direction_rules', DEFAULT_STAGE_DIRECTION_RULES)}
            className="mt-1.5 text-xs text-slate-300 underline hover:text-white"
          >
            기본 문구 불러오기
          </button>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label htmlFor="stage-affinity-rule-input" className="text-xs font-semibold text-slate-200">
              호감도 표시 추가 규칙 (작품에서 호감도 표시를 켠 경우에만 추가)
            </label>
            <span className="text-[11px] tabular-nums text-slate-500">
              {current.affinity_rule.length.toLocaleString('ko-KR')}자
            </span>
          </div>
          <textarea
            id="stage-affinity-rule-input"
            aria-label="스테이지 모드 호감도 추가 규칙"
            rows={3}
            value={current.affinity_rule}
            onChange={e => updateField('affinity_rule', e.target.value)}
            className="w-full resize-y rounded-lg bg-surface p-3 font-mono text-xs leading-relaxed outline-none"
          />
          <button
            type="button"
            onClick={() => updateField('affinity_rule', DEFAULT_STAGE_AFFINITY_RULE)}
            className="mt-1.5 text-xs text-slate-300 underline hover:text-white"
          >
            기본 문구 불러오기
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="submit"
            disabled={unavailable || !changed}
            className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
          >
            {mutation.isPending ? '저장 중…' : '스테이지 프롬프트 저장'}
          </button>
          {query.isPending && <span role="status" className="text-xs text-slate-400">설정을 불러오는 중…</span>}
          {query.isError && (
            <button type="button" className="text-xs underline" onClick={() => void query.refetch()}>
              다시 불러오기
            </button>
          )}
          {mutation.isError && (
            <span role="alert" className="text-xs text-red-300">
              스테이지 프롬프트를 저장하지 못했습니다. 다시 시도해 주세요.
            </span>
          )}
          {mutation.isSuccess && (
            <span role="status" className="text-xs text-emerald-300">
              스테이지 프롬프트를 저장했습니다. 다음 요청부터 적용됩니다.
            </span>
          )}
        </div>
      </fieldset>
    </form>
  );
}
