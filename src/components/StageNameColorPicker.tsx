import { useRef } from 'react';
import { Plus } from 'lucide-react';
import {
  normalizeSpeakerColor,
  STAGE_NAME_COLOR_PRESETS,
  STAGE_THEME_COLOR,
} from '@/lib/stageConfig';

interface Props {
  value: string | null | undefined;
  onChange: (next: string) => void;
  labelPrefix?: string;
}

export default function StageNameColorPicker({ value, onChange, labelPrefix = '이름표' }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const current = normalizeSpeakerColor(value, STAGE_THEME_COLOR);
  const isTheme = current === STAGE_THEME_COLOR;
  const isPreset = (STAGE_NAME_COLOR_PRESETS as readonly string[]).includes(current);
  const isCustom = !isTheme && !isPreset;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs text-slate-400">명찰 색</span>
      <div className="flex flex-wrap items-center gap-1.5">
        {/* Default: active theme accent -> main gradient circle */}
        <button
          type="button"
          title="테마 강조색 (기본)"
          aria-label={`${labelPrefix} 테마 강조색`}
          aria-pressed={isTheme}
          onClick={() => onChange(STAGE_THEME_COLOR)}
          className={`h-6 w-6 rounded-full border transition-transform ${
            isTheme ? 'scale-110 border-white ring-2 ring-white/30' : 'border-white/25 opacity-85 hover:opacity-100'
          }`}
          style={{
            background: 'linear-gradient(135deg, rgb(var(--color-brand)) 0%, rgb(var(--color-bg)) 100%)',
          }}
        />

        {/* 4 fixed presets */}
        {STAGE_NAME_COLOR_PRESETS.map(hex => {
          const active = current === hex;
          return (
            <button
              key={hex}
              type="button"
              aria-label={`${labelPrefix} 색상 ${hex}`}
              aria-pressed={active}
              onClick={() => onChange(hex)}
              className={`h-6 w-6 rounded-full border transition-transform ${
                active ? 'scale-110 border-white ring-2 ring-white/30' : 'border-transparent opacity-80 hover:opacity-100'
              }`}
              style={{ backgroundColor: hex }}
            />
          );
        })}

        {/* Custom color picker (+) circular button */}
        <button
          type="button"
          title="직접 색상 선택"
          aria-label={`${labelPrefix} 직접 색상 선택`}
          aria-pressed={isCustom}
          onClick={() => inputRef.current?.click()}
          className={`inline-flex h-6 w-6 items-center justify-center rounded-full border text-white transition-transform ${
            isCustom
              ? 'scale-110 border-white ring-2 ring-white/30'
              : 'border-white/25 bg-surface2 text-slate-200 hover:border-white/50 hover:text-white'
          }`}
          style={isCustom ? { backgroundColor: current } : undefined}
        >
          <Plus size={13} strokeWidth={2.5} className="drop-shadow" />
        </button>
        <input
          ref={inputRef}
          type="color"
          tabIndex={-1}
          aria-hidden="true"
          value={isCustom ? current : '#38bdf8'}
          onChange={e => onChange(e.target.value.toLowerCase())}
          className="sr-only"
        />
      </div>
    </div>
  );
}
