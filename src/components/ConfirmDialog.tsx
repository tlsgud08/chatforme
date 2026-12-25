import { useEffect, useRef } from 'react';

interface Props {
  title: string;
  description: string;
  confirmLabel?: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export default function ConfirmDialog({
  title,
  description,
  confirmLabel = '삭제',
  busy = false,
  onCancel,
  onConfirm,
}: Props) {
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancelButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onCancel();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [busy, onCancel]);

  return (
    <div className="app-dialog-backdrop" role="dialog" aria-modal="true" aria-labelledby="confirm-title" onMouseDown={(event) => event.target === event.currentTarget && !busy && onCancel()}>
      <div className="app-dialog">
        <h2 id="confirm-title" className="text-base font-bold tracking-tight text-white">{title}</h2>
        <p className="mt-2 whitespace-pre-line text-sm leading-6 text-slate-400">{description}</p>
        <div className="mt-5 flex gap-2.5">
          <button ref={cancelButtonRef} type="button" disabled={busy} onClick={onCancel} className="flex-1 rounded-xl bg-surface2 py-2.5 text-sm font-medium text-slate-200 disabled:opacity-50">
            취소
          </button>
          <button type="button" disabled={busy} onClick={onConfirm} className="flex-1 rounded-xl bg-red-600 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
            {busy ? '삭제 중…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
