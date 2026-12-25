import { useEffect, useRef, useState } from 'react';
import InterfaceIcon from './InterfaceIcon';

export default function ChoiceDropdown<T extends string>({
  label, available, value, onChange, start = false,
  triggerClass = 'rounded px-2 py-1 text-xs text-slate-400',
}: {
  label: string;
  available: {value: T; label: string}[];
  value: T;
  onChange: (value: T) => void;
  start?: boolean;
  triggerClass?: string;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const options = useRef<(HTMLButtonElement | null)[]>([]);
  useEffect(() => {
    if (!open) return;
    options.current[available.findIndex(choice => choice.value === value)]?.focus();
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open, value]);
  function close() { setOpen(false); trigger.current?.focus(); }
  return <div ref={root} className={start ? 'relative' : 'relative ml-auto'} onBlur={event => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node)) setOpen(false);
  }}>
    <button ref={trigger} type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open}
      onClick={() => setOpen(current => !current)} onKeyDown={event => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setOpen(true); }
        if (event.key === 'Escape') close();
      }} className={`inline-flex max-w-full items-center gap-1.5 whitespace-nowrap ${triggerClass}`}>
      <span className="truncate">{available.find(choice => choice.value === value)?.label}</span><InterfaceIcon name="down" />
    </button>
    {open && <div role="menu" aria-label={label + " 기준"} className={`choice-dropdown-menu absolute ${start ? "left-0" : "right-0"} top-full z-30 mt-1.5 min-w-[9.5rem] max-w-[16rem] max-h-60 overflow-y-auto rounded-xl border border-surface2 bg-surface p-1 shadow-xl`}
      onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
        const index = options.current.findIndex(option => option === document.activeElement);
        const next = event.key === 'ArrowDown' ? (index + 1) % available.length : event.key === 'ArrowUp' ? (index + available.length - 1) % available.length : event.key === 'Home' ? 0 : event.key === 'End' ? available.length - 1 : null;
        if (next !== null) { event.preventDefault(); options.current[next]?.focus(); }
      }}>
      {available.map((choice, index) => <button key={choice.value} ref={element => { options.current[index] = element; }}
        type="button" role="menuitemradio" aria-checked={value === choice.value}
        onClick={() => { onChange(choice.value); close(); }}
        className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs [word-break:keep-all] hover:bg-surface2/70 focus:bg-surface2 focus:outline-none ${value === choice.value ? 'font-semibold text-brand' : 'text-slate-300'}`}>
        <span className="truncate">{choice.label}</span>{value === choice.value && <InterfaceIcon name="check" />}
      </button>)}
    </div>}
  </div>;
}
