import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { STAGE_FALLBACK_ASSETS, STAGE_LANDSCAPE_PERCENT } from '@/lib/stageConfig';
import {
  DEFAULT_STAGE_LAYOUT_SETTINGS,
  fetchStageLayoutSettings,
  saveStageLayoutSettings,
  STAGE_PORTRAIT_LAYOUT_RANGES,
  stageLayoutSettingsQueryKey,
  stageLayoutSettingsStaleTime,
  type StageLayoutConfig,
  type StageLayoutSettings,
} from '@/lib/stageLayoutSettings';

type PreviewScene = 'standing_banner' | 'solo' | 'duo' | 'two_banners';

const SLIDER_GROUPS: {
  title: string;
  items: { key: keyof StageLayoutConfig; label: string; unit?: string }[];
}[] = [
  {
    title: '인물 등장 위치',
    items: [
      { key: 'left_x', label: '좌측 인물 가로 위치', unit: '%' },
      { key: 'right_x', label: '우측 인물 가로 위치', unit: '%' },
      { key: 'center_x', label: '중앙(단독) 인물 가로 위치', unit: '%' },
      { key: 'standing_bottom', label: '인물 하단 기준선 (높을수록 위로)', unit: '%' },
    ],
  },
  {
    title: '인물 크기',
    items: [
      { key: 'solo_height', label: '단독(1인) 인물 높이', unit: '%' },
      { key: 'solo_width', label: '단독(1인) 인물 최대 폭', unit: '%' },
      { key: 'multi_height', label: '다인(2~3인) 인물 높이', unit: '%' },
      { key: 'multi_width', label: '다인(2~3인) 인물 최대 폭', unit: '%' },
    ],
  },
  {
    title: '상단 폴백 배너 위치 · 폭',
    items: [
      { key: 'banner_top', label: '상단 폴백 배너 세로 위치', unit: '%' },
      { key: 'banner_solo_top', label: '단독 폴백 배너 세로 위치', unit: '%' },
      { key: 'banner_right_stagger_top', label: '배너 2개 시 우측 세로 위치', unit: '%' },
      { key: 'banner_width', label: '폴백 배너 가로 폭', unit: '%' },
    ],
  },
];

export default function StageLayoutSettings() {
  const client = useQueryClient();
  const [draft, setDraft] = useState<StageLayoutSettings | null>(null);
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [previewScene, setPreviewScene] = useState<PreviewScene>('standing_banner');

  const query = useQuery({
    queryKey: stageLayoutSettingsQueryKey,
    queryFn: fetchStageLayoutSettings,
    staleTime: stageLayoutSettingsStaleTime,
  });

  const mutation = useMutation({
    mutationFn: saveStageLayoutSettings,
    onSuccess: async saved => {
      await client.cancelQueries({ queryKey: stageLayoutSettingsQueryKey });
      client.setQueryData(stageLayoutSettingsQueryKey, saved);
      setDraft(null);
    },
  });

  const baseline = query.data ?? DEFAULT_STAGE_LAYOUT_SETTINGS;
  const settings = draft ?? baseline;
  const current = settings[orientation];
  const landscape = orientation === 'landscape';
  const unavailable = query.data === undefined || mutation.isPending;
  const changed = JSON.stringify(settings) !== JSON.stringify(baseline);

  function updateField(key: keyof StageLayoutConfig, value: number) {
    setDraft(prev => {
      const base = prev ?? baseline;
      return { ...base, [orientation]: { ...base[orientation], [key]: value } };
    });
    if (!mutation.isIdle) mutation.reset();
  }

  function resetDefaults() {
    setDraft(prev => ({
      ...(prev ?? baseline),
      landscapePercent: DEFAULT_STAGE_LAYOUT_SETTINGS.landscapePercent,
      [orientation]: { ...DEFAULT_STAGE_LAYOUT_SETTINGS[orientation] },
    }));
    if (!mutation.isIdle) mutation.reset();
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (unavailable || !changed) return;
    mutation.mutate(settings);
  }

  return (
    <form className="rounded-lg border border-brand/30 p-4" onSubmit={handleSubmit}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">스테이지 모드 레이아웃</h3>
          <p className="mt-1 text-xs text-slate-400">
            세로(모바일)·가로(PC) 화면에서 좌/우/중앙 인물 등장 위치·크기와 폴백 배너 위치를 전역으로 조정해요.
          </p>
        </div>
        <button
          type="button"
          disabled={unavailable}
          onClick={resetDefaults}
          className="rounded-lg bg-surface px-2.5 py-1.5 text-xs text-slate-300 hover:bg-surface2 disabled:opacity-40"
        >
          기본값 복원
        </button>
      </div>

      <label className="mt-4 block text-xs">
        가로형 전환 기준 · 너비가 높이의 {settings.landscapePercent}% 이상일 때
        <input
          type="range"
          className="mt-2 block w-full accent-brand"
          min={STAGE_LANDSCAPE_PERCENT.min}
          max={STAGE_LANDSCAPE_PERCENT.max}
          value={settings.landscapePercent}
          disabled={unavailable}
          onChange={event => {
            setDraft({ ...settings, landscapePercent: event.currentTarget.valueAsNumber });
            if (!mutation.isIdle) mutation.reset();
          }}
        />
        <span className="text-slate-400">
          기본 {STAGE_LANDSCAPE_PERCENT.default}% · 100%는 정사각형입니다. 값을 낮추면 세로로 더 긴 화면에서도 가로형이 적용돼요.
        </span>
      </label>

      <div className="mt-3 flex gap-1 text-xs">
        {([['portrait', '세로형 (모바일)'], ['landscape', '가로형 (PC)']] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={orientation === key}
            onClick={() => setOrientation(key)}
            className={`rounded-md px-2.5 py-1.5 font-medium transition-colors ${
              orientation === key ? 'bg-brand text-white' : 'bg-surface text-slate-400 hover:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <fieldset className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[240px_1fr]" disabled={unavailable}>
        {/* Live 9:16 portrait preview */}
        <div className="flex flex-col items-center gap-2">
          <div className="flex flex-wrap justify-center gap-1 text-[11px]">
            {([
              ['standing_banner', '스탠딩+배너'],
              ['solo', '1인'],
              ['duo', '2인'],
              ['two_banners', '배너 2개'],
            ] as [PreviewScene, string][]).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setPreviewScene(key)}
                className={`rounded-md px-2 py-1 transition-colors ${
                  previewScene === key ? 'bg-brand text-white' : 'bg-surface text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div
            className={`relative w-full overflow-hidden rounded-2xl border border-white/15 bg-slate-950 shadow-lg ${
              landscape ? 'aspect-[16/9] max-w-[360px]' : 'aspect-[9/16] max-w-[240px]'
            }`}
            style={{
              backgroundImage: `linear-gradient(to bottom, rgba(5,8,16,0.5), rgba(5,8,16,0.2) 45%, rgba(5,8,16,0.8)), url(${landscape ? STAGE_FALLBACK_ASSETS.bgLandscape : STAGE_FALLBACK_ASSETS.bgPortrait})`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }}
          >
            {/* Top HUD bar */}
            <div className="absolute inset-x-0 top-0 z-20 flex h-8 items-center justify-between bg-gradient-to-b from-black/75 to-transparent px-2.5 text-[9px] font-semibold tracking-wider text-slate-200">
              <span>← 일반</span>
              <span>LOG · STATUS</span>
            </div>

            {/* Standing slots */}
            <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
              {previewScene === 'solo' && (
                <div
                  className="absolute flex items-end justify-center"
                  style={{
                    left: `${current.center_x}%`,
                    bottom: `${current.standing_bottom}%`,
                    width: `${current.solo_width}%`,
                    height: `${current.solo_height}%`,
                    transform: 'translateX(-50%)',
                  }}
                >
                  <img
                    src={STAGE_FALLBACK_ASSETS.char2}
                    alt="중앙 인물 미리보기"
                    className="h-full w-auto max-w-none object-contain object-bottom"
                  />
                </div>
              )}

              {(previewScene === 'duo' || previewScene === 'standing_banner') && (
                <div
                  className="absolute flex items-end justify-center"
                  style={{
                    left: `${current.left_x}%`,
                    bottom: `${current.standing_bottom}%`,
                    width: `${current.multi_width}%`,
                    height: `${current.multi_height}%`,
                    transform: 'translateX(-50%)',
                  }}
                >
                  <img
                    src={STAGE_FALLBACK_ASSETS.char1}
                    alt="좌측 인물 미리보기"
                    className="h-full w-auto max-w-none object-contain object-bottom"
                  />
                </div>
              )}

              {previewScene === 'duo' && (
                <div
                  className="absolute flex items-end justify-center"
                  style={{
                    left: `${current.right_x}%`,
                    bottom: `${current.standing_bottom}%`,
                    width: `${current.multi_width}%`,
                    height: `${current.multi_height}%`,
                    transform: 'translateX(-50%)',
                  }}
                >
                  <img
                    src={STAGE_FALLBACK_ASSETS.char2}
                    alt="우측 인물 미리보기"
                    className="h-full w-auto max-w-none object-contain object-bottom opacity-85"
                  />
                </div>
              )}
            </div>

            {/* Upper fallback card banner layer — behind standings (z-10), above background */}
            <div className="pointer-events-none absolute inset-x-0 bottom-[28%] top-[9%] z-[5]">
              {previewScene === 'standing_banner' && (
                <div
                  className="absolute right-0 flex aspect-[16/10] items-center justify-center rounded-l-md border border-sky-400/50 bg-sky-500/25 text-[10px] font-semibold text-sky-100 backdrop-blur-sm"
                  style={landscape
                    ? { bottom: `${current.banner_top}%`, width: `${current.banner_width}%` }
                    : { top: `${current.banner_top}%`, width: `${current.banner_width}%` }}
                >
                  우측 폴백 배너
                </div>
              )}
              {previewScene === 'two_banners' && (
                <>
                  <div
                    className="absolute left-0 flex aspect-[16/10] items-center justify-center rounded-r-md border border-sky-400/50 bg-sky-500/25 text-[10px] font-semibold text-sky-100 backdrop-blur-sm"
                    style={{
                      top: `${current.banner_top}%`,
                      width: `${current.banner_width}%`,
                    }}
                  >
                    좌측 배너
                  </div>
                  <div
                    className="absolute right-0 flex aspect-[16/10] items-center justify-center rounded-l-md border border-amber-400/50 bg-amber-500/25 text-[10px] font-semibold text-amber-100 backdrop-blur-sm"
                    style={landscape
                      ? { bottom: `${current.banner_right_stagger_top}%`, width: `${current.banner_width}%` }
                      : { top: `${current.banner_right_stagger_top}%`, width: `${current.banner_width}%` }}
                  >
                    우측 배너
                  </div>
                </>
              )}
            </div>

            {/* Bottom dialogue + input overlay */}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/95 via-black/80 to-transparent px-3 pb-2 pt-7">
              <div className="mb-1 flex items-center gap-1.5">
                <span className="h-2.5 w-0.5 rounded-full bg-brand" />
                <span className="text-[10px] font-bold text-white">캐릭터</span>
              </div>
              <p className="line-clamp-2 text-[9px] leading-snug text-slate-200">
                대사창과 입력창이 하단에 표시됩니다. 인물과 상단 배너 위치를 확인해 보세요.
              </p>
              <div className="mt-2 h-5 rounded-full bg-white/10" />
            </div>
          </div>
        </div>

        {/* Sliders */}
        <div className="flex flex-col gap-4">
          {SLIDER_GROUPS.map(group => (
            <div key={group.title} className="space-y-2.5 rounded-lg bg-surface/60 p-3">
              <h4 className="text-xs font-semibold text-slate-200">{group.title}</h4>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {group.items.map(item => {
                  const range = STAGE_PORTRAIT_LAYOUT_RANGES[item.key];
                  const val = current[item.key];
                  return (
                    <label key={item.key} className="flex flex-col gap-1 text-xs text-slate-400">
                      <div className="flex items-center justify-between gap-2">
                        <span>{item.label}</span>
                        <span className="tabular-nums font-medium text-slate-200">
                          {val}{item.unit ?? ''}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={range.min}
                        max={range.max}
                        step={1}
                        value={val}
                        aria-label={item.label}
                        onChange={e => updateField(item.key, Number(e.target.value))}
                        className="w-full"
                      />
                    </label>
                  );
                })}
              </div>
            </div>
          ))}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={unavailable || !changed}
              className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
            >
              {mutation.isPending ? '저장 중…' : '스테이지 레이아웃 저장'}
            </button>
            {query.isPending && <span role="status" className="text-xs text-slate-400">설정을 불러오는 중…</span>}
            {query.isError && (
              <button type="button" className="text-xs underline" onClick={() => void query.refetch()}>
                다시 불러오기
              </button>
            )}
            {mutation.isError && (
              <span role="alert" className="text-xs text-red-300">
                레이아웃 설정을 저장하지 못했습니다. 다시 시도해 주세요.
              </span>
            )}
            {mutation.isSuccess && (
              <span role="status" className="text-xs text-emerald-300">
                스테이지 레이아웃을 저장했습니다.
              </span>
            )}
          </div>
        </div>
      </fieldset>
    </form>
  );
}
