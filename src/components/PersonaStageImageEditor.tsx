import { useState, type CSSProperties } from 'react';
import {
  clampOffsetY,
  clampScale,
  DEFAULT_STAGE_UI,
  isValidExternalImageUrl,
  normalizePersonaStageImage,
  shouldAutoFlipForPosition,
  STAGE_FALLBACK_ASSETS,
  type PersonaStageImageConfig,
} from '@/lib/stageConfig';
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

  const dialoguePreviewStyle = {
    '--stage-accent': DEFAULT_STAGE_UI.accent_color,
    '--stage-panel': DEFAULT_STAGE_UI.panel_bg_color,
    '--stage-text': DEFAULT_STAGE_UI.text_color,
  } as CSSProperties;

  return (
    <div className="space-y-3 rounded-xl border border-surface2 bg-surface2/30 p-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold text-white">스테이지 모드 이미지 사용</p>
          <p className="mt-0.5 text-[11px] text-slate-400">
            켜면 스테이지 모드에서 이 페르소나로 말할 때 스탠딩 이미지가 함께 표시돼요.
          </p>
        </div>
        <Toggle
          checked={cfg.enabled}
          onChange={enabled => patch({ enabled })}
          aria-label="스테이지 모드 이미지 사용"
        />
      </div>

      {cfg.enabled && (
        <div className="space-y-3 border-t border-white/5 pt-3">
          <div>
            <label className="mb-1 block text-xs text-slate-400">스탠딩 이미지 링크 (외부 URL)</label>
            <input
              value={cfg.image_url}
              onChange={e => patch({ image_url: e.target.value })}
              placeholder="https://example.com/persona_standing.png"
              className="w-full rounded-lg bg-surface2 px-3 py-2 text-sm text-white outline-none"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              카우보이 샷(무릎~허벅지 위 구도) 투명 PNG/WebP 링크를 권장해요.
            </p>
          </div>

          <div className="flex flex-col gap-2 rounded-lg bg-surface2/50 px-3 py-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="text-xs font-medium text-slate-200">위치별 자동 좌우 반전</span>
                <p className="text-[11px] text-slate-400">좌·우 배치 시 화면 중앙을 바라보도록 반전해요.</p>
              </div>
              <Toggle
                checked={cfg.auto_flip === true}
                onChange={auto_flip => patch({ auto_flip })}
                aria-label="페르소나 위치별 자동 좌우 반전"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/5 pt-2">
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
                    className={`rounded-md px-2.5 py-1 transition-colors ${
                      (cfg.facing ?? 'right') === dir ? 'bg-brand text-white' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <div className="mb-1 flex justify-between text-xs text-slate-400">
                <span>이미지 크기 (비율)</span>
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
              <div className="flex justify-between text-[10px] text-slate-500">
                <span>50% (작게)</span>
                <span>100%</span>
                <span>150% (크게)</span>
              </div>
            </div>
            <div>
              <div className="mb-1 flex justify-between text-xs text-slate-400">
                <span>상하 위치 미세조정</span>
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
              <div className="flex justify-between text-[10px] text-slate-500">
                <span>위로</span>
                <span>0%</span>
                <span>아래로</span>
              </div>
            </div>
          </div>

          {/* 크기 · 높이 미리보기 (대사창 포함) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-300">크기 · 높이 미리보기</span>
              <div className="flex rounded-lg bg-surface p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setRatio('landscape')}
                  className={`rounded-md px-2 py-1 ${ratio === 'landscape' ? 'bg-brand text-white' : 'text-slate-400'}`}
                >
                  가로형
                </button>
                <button
                  type="button"
                  onClick={() => setRatio('portrait')}
                  className={`rounded-md px-2 py-1 ${ratio === 'portrait' ? 'bg-brand text-white' : 'text-slate-400'}`}
                >
                  세로형
                </button>
              </div>
            </div>

            <div
              className={`stage-preview-stage mx-auto w-full ${ratio === 'portrait' ? 'aspect-[9/14] max-w-[240px]' : 'aspect-[16/9]'}`}
              style={{
                ...dialoguePreviewStyle,
                backgroundImage: `linear-gradient(to top, rgba(9,13,22,0.72), rgba(9,13,22,0.22)), url(${sampleBg})`,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
              }}
            >
              <div className="stage-preview-grid" />
              <div className="pointer-events-none absolute inset-x-2.5 top-2 z-10 flex items-center justify-between gap-2">
                <span className="whitespace-nowrap rounded bg-black/65 px-1.5 py-0.5 text-[10px] text-slate-300">
                  기준 100%
                </span>
                <span
                  className="whitespace-nowrap rounded bg-black/75 px-2 py-0.5 text-[10px] font-medium text-white"
                  style={{ borderLeft: `3px solid ${DEFAULT_STAGE_UI.accent_color}` }}
                >
                  {displayName} ({cfg.scale}%)
                </span>
              </div>
              <div className="relative flex h-full w-full items-end justify-center gap-2 px-3 pt-4">
                <div className="relative flex h-[86%] w-[40%] items-end justify-center">
                  <img
                    src={STAGE_FALLBACK_ASSETS.char1}
                    alt="기준 실루엣"
                    className="stage-standing-figure max-h-full max-w-full object-contain object-bottom opacity-65"
                    style={{ '--stage-scale': 1, '--stage-offset-y': '0%', '--stage-flip': 1 } as CSSProperties}
                  />
                </div>
                <div className="relative flex h-[86%] w-[48%] items-end justify-center">
                  <img
                    src={validUrl || STAGE_FALLBACK_ASSETS.char2}
                    alt={displayName}
                    className="stage-standing-figure max-h-full max-w-full object-contain object-bottom"
                    style={{
                      '--stage-scale': cfg.scale / 100,
                      '--stage-offset-y': `${cfg.offset_y}%`,
                      '--stage-flip': previewFlipped ? -1 : 1,
                    } as CSSProperties}
                  />
                </div>
              </div>
              <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10">
                <div className="stage-dialogue-preview is-compact shape-nikke">
                  <div className="mb-0.5 flex items-center gap-1.5">
                    <span className="h-3 w-[2.5px] rounded-full" style={{ backgroundColor: DEFAULT_STAGE_UI.accent_color }} />
                    <span className="truncate text-[11px] font-bold tracking-wide">{displayName}</span>
                  </div>
                  <p className="line-clamp-2 text-[10px] leading-snug opacity-90">
                    스테이지 모드에서 대사창 위로 보이는 위치와 크기를 확인해 보세요.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
