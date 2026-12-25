import { useEffect, useRef, useState } from 'react';
import { TOAST_EVENT, type ToastDetail } from '@/lib/toast';

export default function AppToast() {
  const [message, setMessage] = useState('');
  const [tone, setTone] = useState<'success' | 'warning'>('success');
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => {
    const handle = (event: Event) => {
      const detail = (event as CustomEvent<ToastDetail>).detail;
      const options = typeof detail === 'string' ? { message: detail } : detail;
      setMessage(options.message);
      setTone(options.tone ?? 'success');
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setMessage(''), options.durationMs ?? 2600);
    };
    window.addEventListener(TOAST_EVENT, handle);
    return () => { window.removeEventListener(TOAST_EVENT, handle); if (timer.current) clearTimeout(timer.current); };
  }, []);
  if (!message) return null;
  return <div role="status" aria-live="polite" className="toast-enter pointer-events-none fixed inset-x-0 top-5 z-[100] flex justify-center px-4"><div className={`app-toast max-w-full rounded-full border px-5 py-2.5 text-center text-sm font-semibold shadow-xl ${tone === 'warning' ? 'border-amber-500/40 bg-amber-950/90 text-amber-100' : 'border-white/10 bg-[#18181c]/95 text-[#f3f1eb]'}`}>{message}</div></div>;
}
