import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  DEFAULT_STAGE_LAYOUT_SETTINGS,
  fetchStageLayoutSettings,
  stageLayoutCssVars,
  stageLayoutSettingsQueryKey,
  stageLayoutSettingsStaleTime,
} from '@/lib/stageLayoutSettings';
import { stageOrientation, stageStandingLayerZIndex } from '@/lib/stageConfig';
import './stage/StageView.css';

export interface StageVirtualSize {
  width: number;
  height: number;
}

const MIN_WIDTH = 320;
const MAX_WIDTH = 1920;
const MIN_HEIGHT = 320;
const MAX_HEIGHT = 1200;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function initialStageVirtualSize(): StageVirtualSize {
  if (typeof window === 'undefined') return { width: 1280, height: 720 };
  return {
    width: clamp(window.innerWidth, MIN_WIDTH, MAX_WIDTH),
    height: clamp(window.innerHeight, MIN_HEIGHT, MAX_HEIGHT),
  };
}

function useStageLayout() {
  const { data: layoutSettings = DEFAULT_STAGE_LAYOUT_SETTINGS } = useQuery({
    queryKey: stageLayoutSettingsQueryKey,
    queryFn: fetchStageLayoutSettings,
    staleTime: stageLayoutSettingsStaleTime,
  });
  return layoutSettings;
}

export function useStageVirtualOrientation(size: StageVirtualSize) {
  const { landscapePercent } = useStageLayout();
  return stageOrientation(size.width, size.height, landscapePercent);
}

/**
 * Slot geometry copied from StageView.css `.stage-slot` rules, including
 * the operator portrait/landscape layout variables, so the preview
 * places standings exactly like the real stage at this size. The vars
 * themselves are set on the virtual stage root by StageVirtualPreview.
 */
export function stagePreviewSlotStyle(
  position: 'left' | 'right',
  orientation: 'landscape' | 'portrait',
  layerPriority?: number,
  speaking?: boolean,
): CSSProperties {
  const landscape = orientation === 'landscape';
  const p = landscape ? 'l' : 'p';
  return {
    position: 'absolute',
    bottom: `var(--stage-${p}-standing-bottom, ${landscape ? '0%' : '9%'})`,
    left: `var(--stage-${p}-${position}-x, ${landscape ? (position === 'left' ? '28%' : '72%') : position === 'left' ? '25%' : '75%'})`,
    transform: 'translateX(-50%)',
    height: `var(--stage-${p}-multi-height, ${landscape ? '88%' : '78%'})`,
    width: landscape
      ? 'min(var(--stage-l-multi-width, 44%), 520px)'
      : 'min(var(--stage-p-multi-width, 86%), 440px)',
    display: 'flex',
    alignItems: 'flex-end',
    justifyContent: 'center',
    zIndex: stageStandingLayerZIndex(layerPriority, { speaking }),
  };
}

/**
 * Real stage chrome replica: top HUD bar, dialogue dock (actual
 * StageView.css dialogue classes, so min-height/padding match) and the
 * composer dock below it. Without these the preview dialogue was a thin
 * strip and standings looked far larger than on the real screen, where
 * dialogue + composer cover roughly the bottom quarter.
 */
export function StagePreviewChrome({
  size,
  shape,
  name,
  nameColor,
  text,
}: {
  size: StageVirtualSize;
  shape: string;
  name: string;
  nameColor: string;
  text: string;
}) {
  const wide = size.width >= 768;
  return (
    <>
      {/* Inline position: StageView.css sets .stage-topbar/.stage-bottom-dock
          to position:relative (flex column flow in the real stage), which
          overrides the Tailwind `absolute` utility at equal specificity and
          left the chrome in normal flow at the top of the preview. */}
      <header
        className="stage-topbar pointer-events-none absolute inset-x-0 top-0 z-30"
        style={{ position: 'absolute', top: 0, left: 0, right: 0 }}
      >
        <span className="stage-hud-btn">← 일반</span>
        <span className="stage-hud-btn">LOG · STATUS</span>
      </header>
      <div
        className="stage-bottom-dock pointer-events-none absolute inset-x-0 bottom-0 z-30"
        style={{ position: 'absolute', bottom: 0, left: 0, right: 0, marginTop: 0 }}
      >
        <div className={`stage-dialogue-box shape-${shape}`}>
          <div className="stage-dialogue-inner">
            <div className="mb-1.5 flex items-center gap-2">
              <span className="h-4 w-[3.5px] shrink-0 rounded-full" style={{ backgroundColor: nameColor }} />
              <span className={`truncate font-bold tracking-wide ${wide ? 'text-base' : 'text-sm'}`}>{name}</span>
            </div>
            <div
              className="stage-dialogue-body"
              style={{ fontSize: wide ? 16 : 15, lineHeight: wide ? 1.78 : 1.72 }}
            >
              {text}
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[11px]">
              <span />
              <span className="text-xs">▼</span>
            </div>
          </div>
        </div>
        <div className="stage-composer-dock px-3 py-2">
          <div className="mx-auto flex w-full max-w-[860px] items-end gap-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-base font-semibold text-slate-200">/</span>
            <span className="flex h-9 flex-1 items-center rounded-2xl bg-white/10 px-3.5 text-sm text-slate-400">메시지 입력</span>
            <span className="flex h-9 shrink-0 items-center justify-center rounded-full bg-brand px-3.5 text-xs font-semibold text-white">계속</span>
          </div>
        </div>
      </div>
    </>
  );
}

/**
 * Renders children inside a virtual stage of exactly `size` px, scaled
 * down to the editor column width. Because the inner stage keeps real
 * pixel dimensions, slot percentages, dialogue padding and font sizes
 * all match the actual screen at that size. Width/height sliders sit
 * below the preview.
 */
export default function StageVirtualPreview({
  size,
  onSizeChange,
  backgroundImage,
  previewToggle,
  style,
  children,
}: {
  size: StageVirtualSize;
  onSizeChange: (next: StageVirtualSize) => void;
  backgroundImage?: string;
  previewToggle?: { label: string; pressed: boolean; onToggle: () => void };
  style?: CSSProperties;
  children: ReactNode;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [frameWidth, setFrameWidth] = useState(0);
  const layoutSettings = useStageLayout();

  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const update = () => setFrameWidth(el.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const scale = frameWidth > 0 ? frameWidth / size.width : 0;
  const orientation = stageOrientation(size.width, size.height, layoutSettings.landscapePercent);

  return (
    <div className="space-y-2">
      <div ref={frameRef} className="w-full">
        <div
          className="stage-preview-stage relative isolate w-full overflow-hidden"
          style={{ height: scale > 0 ? size.height * scale : undefined, aspectRatio: scale > 0 ? undefined : `${size.width} / ${size.height}` }}
        >
          <div
            className="absolute left-0 top-0"
            style={{
              ...stageLayoutCssVars(layoutSettings),
              ...style,
              width: size.width,
              height: size.height,
              transform: `scale(${scale || 1})`,
              transformOrigin: 'top left',
              backgroundImage,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }}
          >
            <div className="stage-bg-vignette" />
            {children}
          </div>
          {previewToggle && (
            <button
              type="button"
              aria-label={previewToggle.label}
              aria-pressed={previewToggle.pressed}
              title={previewToggle.label}
              onClick={previewToggle.onToggle}
              className="absolute inset-0 z-50 cursor-pointer rounded-[inherit] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
            />
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <div className="mb-0.5 flex justify-between text-[11px] text-slate-400">
            <span>가로 크기</span>
            <span className="tabular-nums text-slate-200">{size.width}px</span>
          </div>
          <input
            type="range"
            min={MIN_WIDTH}
            max={MAX_WIDTH}
            step={10}
            value={size.width}
            aria-label="미리보기 가로 크기"
            onChange={e => onSizeChange({ ...size, width: clamp(Number(e.target.value), MIN_WIDTH, MAX_WIDTH) })}
            className="w-full"
          />
        </div>
        <div>
          <div className="mb-0.5 flex justify-between text-[11px] text-slate-400">
            <span>세로 크기</span>
            <span className="tabular-nums text-slate-200">{size.height}px</span>
          </div>
          <input
            type="range"
            min={MIN_HEIGHT}
            max={MAX_HEIGHT}
            step={10}
            value={size.height}
            aria-label="미리보기 세로 크기"
            onChange={e => onSizeChange({ ...size, height: clamp(Number(e.target.value), MIN_HEIGHT, MAX_HEIGHT) })}
            className="w-full"
          />
        </div>
      </div>
      <p className="text-[11px] text-slate-500">
        {size.width}×{size.height} 실제 시네마 모드 화면 기준 · {orientation === 'landscape' ? '가로형 규칙 적용 중' : '세로형 규칙 적용 중'}
      </p>
    </div>
  );
}
