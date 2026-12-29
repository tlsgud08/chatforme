import { useState, type CSSProperties } from 'react';
import {
  clampOffsetY,
  clampScale,
  clampSideFade,
  stageStandingFadeMaskStyle,
  stageStandingRenderScale,
  isValidExternalImageUrl,
  normalizePersonaStageImage,
  resolveStageColorCss,
  shouldAutoFlipForPosition,
  STAGE_FALLBACK_ASSETS,
  type PersonaStageImageConfig,
} from '@/lib/stageConfig';
import CachedImage from './CachedImage';
import StageNameColorPicker from './StageNameColorPicker';
import Toggle from './Toggle';
import './StageModeEditor.css';

interface Props {
  value: PersonaStageImageConfig | null | undefined;
  personaName: string;
  onChange: (next: PersonaStageImageConfig) => void;
}

export default function PersonaStageImageEditor({ value, personaName, onChange }: Props) {
  const cfg = normalizePersonaStageImage(value);
  const [ratio, setRatio] = useState<'landscape' | 'portrait'>('landscape');

  function patch(change: Partial<PersonaStageImageConfig>) {
    onChange({ ...cfg, ...change });
  }

  const displayName = personaName.trim() || '페르소나';
  const validUrl = isValidExternalImageUrl(cfg.image_url) ? cfg.image_url.trim() : '';
  const sampleBg = ratio === 'portrait' ? STAGE_FALLBACK_ASSETS.bgPortrait : STAGE_FALLBACK_ASSETS.bgLandscape;
  const previewFlipped = shouldAutoFlipForPosition(cfg, 'right');
  const nameColorCss = resolveStageColorCss(cfg.color);

  const dialoguePreviewStyle = {
    '--stage-accent': 'rgb(var(--color-brand))',
    '--stage-panel': 'rgb(var(--color-bg))',
    '--stage-text': 'var(--page-text, #f8fafc)',
  } as CSSProperties;

  return (
    <div className="space-y-2.5 rounded-lg border border-surface2 bg-surface2/25 px-3 py-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-200">스테이지 모드 이미지 사용</span>
        <Toggle
          checked={cfg.enabled}
          onChange={enabled => patch({ enabled })}
          aria-label="스테이지 모드 이미지 사용"
        />
      </div>

      {cfg.enabled && (
        <div className="space-y-2.5 border-t border-white/5 pt-2.5">
          <input
            value={cfg.image_url}
            onChange={e => patch({ image_url: e.target.value })}
            placeholder="스탠딩 이미지 URL (https://...)"
            aria-label="페르소나 스탠딩 이미지 URL"
            className="w-full rounded-lg bg-surface2 px-3 py-1.5 text-xs text-white outline-none"
          />

          <StageNameColorPicker
            value={cfg.color}
            onChange={color => patch({ color })}
            labelPrefix="페르소나"
          />

          <div className="flex flex-col gap-2 rounded-lg bg-surface2/45 px-2.5 py-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-slate-300">위치별 자동 좌우 반전</span>
              <Toggle
                checked={cfg.auto_flip === true}
                onChange={auto_flip => patch({ auto_flip })}
                aria-label="페르소나 위치별 자동 좌우 반전"
              />
            </div>
            {cfg.auto_flip && (
              <div className="flex items-center justify-between gap-2 border-t border-white/5 pt-1.5">
                <span className="text-[11px] text-slate-400">이미지 기본 방향</span>
                <div className="flex rounded-lg bg-surface p-0.5 text-[11px]">
                  {([
                    ['right', '오른쪽 봄 →'],
                    ['left', '← 왼쪽 봄'],
                  ] as const).map(([dir, label]) => (
                    <button
                      key={dir}
                      type="button"
                      aria-pressed={(cfg.facing ?? 'right') === dir}
                      onClick={() => patch({ facing: dir })}
                      className={`rounded-md px-2 py-0.5 transition-colors ${
                        (cfg.facing ?? 'right') === dir ? 'bg-brand text-white' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="flex items-center justify-between gap-2 border-t border-white/5 pt-1.5">
              <span className="text-xs text-slate-300">하단부 페이드</span>
              <Toggle
                checked={cfg.bottom_fade === true}
                onChange={bottom_fade => patch({ bottom_fade })}
                aria-label="페르소나 하단부 페이드"
              />
            </div>
            <div className="grid grid-cols-2 gap-2 border-t border-white/5 pt-1.5">
              {([
                ['left_fade', '좌측 페이드'],
                ['right_fade', '우측 페이드'],
              ] as const).map(([key, label]) => (
                <div key={key}>
                  <div className="mb-0.5 flex justify-between text-[11px] text-slate-400">
                    <span>{label}</span>
                    <span className="tabular-nums text-slate-200">{cfg[key] ?? 0}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={50}
                    step={1}
                    value={cfg[key] ?? 0}
                    aria-label={`페르소나 ${label} 영역`}
                    onChange={e => patch({ [key]: clampSideFade(Number(e.target.value)) })}
                    className="w-full"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <div className="mb-0.5 flex justify-between text-[11px] text-slate-400">
                <span>크기</span>
                <span className="tabular-nums text-slate-200">{cfg.scale}%</span>
              </div>
              <input
                type="range"
                min={50}
                max={150}
                step={1}
                value={cfg.scale}
                aria-label="페르소나 이미지 크기"
                onChange={e => patch({ scale: clampScale(Number(e.target.value)) })}
                className="w-full"
              />
            </div>
            <div>
              <div className="mb-0.5 flex justify-between text-[11px] text-slate-400">
                <span>상하 위치</span>
                <span className="tabular-nums text-slate-200">{cfg.offset_y > 0 ? `+${cfg.offset_y}%` : `${cfg.offset_y}%`}</span>
              </div>
              <input
                type="range"
                min={-30}
                max={30}
                step={1}
                value={cfg.offset_y}
                aria-label="페르소나 상하 위치"
                onChange={e => patch({ offset_y: clampOffsetY(Number(e.target.value)) })}
                className="w-full"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-slate-400">미리보기</span>
              <div className="flex rounded-md bg-surface p-0.5 text-[10px]">
                <button
                  type="button"
                  onClick={() => setRatio('landscape')}
                  className={`rounded px-1.5 py-0.5 ${ratio === 'landscape' ? 'bg-brand text-white' : 'text-slate-400'}`}
                >
                  가로형
                </button>
                <button
                  type="button"
                  onClick={() => setRatio('portrait')}
                  className={`rounded px-1.5 py-0.5 ${ratio === 'portrait' ? 'bg-brand text-white' : 'text-slate-400'}`}
                >
                  세로형
                </button>
              </div>
            </div>

            <div
              className={`stage-preview-stage mx-auto w-full ${ratio === 'portrait' ? 'aspect-[9/14] max-w-[180px]' : 'aspect-[16/9] max-w-[320px]'}`}
              style={{
                ...dialoguePreviewStyle,
                backgroundImage: `linear-gradient(to top, rgba(9,13,22,0.72), rgba(9,13,22,0.22)), url(${sampleBg})`,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
              }}
            >
              <div className="stage-preview-grid" />
              <div className="relative flex h-full w-full items-end justify-center gap-2 px-3 pt-3">
                <div className="relative flex h-[86%] w-[40%] items-end justify-center">
                  <CachedImage
                    src={STAGE_FALLBACK_ASSETS.char1}
                    alt="기준 실루엣"
                    className="stage-standing-figure h-full w-auto max-w-none object-contain object-bottom opacity-60"
                    style={{ '--stage-scale': 1, '--stage-offset-y': '0%', '--stage-flip': 1 } as CSSProperties}
                  />
                </div>
                <div className="relative flex h-[86%] w-[48%] items-end justify-center">
                  <CachedImage
                    src={validUrl || STAGE_FALLBACK_ASSETS.char2}
                    alt={displayName}
                    className="stage-standing-figure h-full w-auto max-w-none object-contain object-bottom"
                    style={{
                      ...stageStandingFadeMaskStyle(cfg),
                      '--stage-scale': stageStandingRenderScale(cfg.scale),
                      '--stage-offset-y': `${cfg.offset_y}%`,
                      '--stage-flip': previewFlipped ? -1 : 1,
                    } as CSSProperties}
                  />
                </div>
              </div>
              <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10">
                <div className="stage-dialogue-preview is-compact shape-nikke">
                  <div className="mb-0.5 flex items-center gap-1.5">
                    <span className="h-3 w-[2.5px] rounded-full" style={{ backgroundColor: nameColorCss }} />
                    <span className="truncate text-[10px] font-bold tracking-wide" style={{ color: nameColorCss }}>
                      {displayName}
                    </span>
                  </div>
                  <p className="truncate text-[9px] opacity-85">대사창 위치 미리보기</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
