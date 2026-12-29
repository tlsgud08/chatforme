import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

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

/**
 * Matches the real stage media query in StageView.css:
 * `@media (min-width: 768px) and (orientation: landscape)`.
 * Anything else uses the portrait slot rules, so the editing target
 * (landscape vs portrait values) is derived from the virtual size.
 */
export function stageVirtualOrientation(size: StageVirtualSize): 'landscape' | 'portrait' {
  return size.width >= 768 && size.width > size.height ? 'landscape' : 'portrait';
}

/**
 * Slot geometry copied from StageView.css `.stage-slot` rules so the
 * preview places standings exactly like the real stage at this size.
 */
export function stagePreviewSlotStyle(
  position: 'left' | 'right',
  size: StageVirtualSize,
): CSSProperties {
  const landscape = stageVirtualOrientation(size) === 'landscape';
  return {
    position: 'absolute',
    bottom: landscape ? 0 : '9%',
    left: landscape ? (position === 'left' ? '28%' : '72%') : position === 'left' ? '25%' : '75%',
    transform: 'translateX(-50%)',
    height: landscape ? '88%' : '78%',
    width: landscape ? 'min(44%, 520px)' : 'min(86%, 440px)',
    display: 'flex',
    alignItems: 'flex-end',
    justifyContent: 'center',
    zIndex: position === 'right' ? 6 : 4,
  };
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
  style,
  children,
}: {
  size: StageVirtualSize;
  onSizeChange: (next: StageVirtualSize) => void;
  backgroundImage?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [frameWidth, setFrameWidth] = useState(0);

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
  const orientation = stageVirtualOrientation(size);

  return (
    <div className="space-y-2">
      <div ref={frameRef} className="w-full">
        <div
          className="stage-preview-stage relative w-full overflow-hidden"
          style={{ height: scale > 0 ? size.height * scale : undefined, aspectRatio: scale > 0 ? undefined : `${size.width} / ${size.height}` }}
        >
          <div
            className="absolute left-0 top-0"
            style={{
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
            <div className="stage-preview-grid" />
            {children}
          </div>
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
        {size.width}×{size.height} 화면 기준 · {orientation === 'landscape' ? '가로형 규칙 적용 중' : '세로형 규칙 적용 중'}
      </p>
    </div>
  );
}
