import { useState } from 'react';
import { useAuth } from '@/hooks/useAuth';

export default function LoginPage() {
  const { signInWithEmail, signUpWithEmail } = useAuth();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [masterPassword, setMasterPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'signin') await signInWithEmail(email, password);
      else {
        await signUpWithEmail(email, password, masterPassword);
        setError('가입 확인 메일을 보냈습니다. 메일을 확인해주세요.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '오류가 발생했습니다.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-y-auto bg-bg px-5 py-10">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0"
        style={{
          background:
            'radial-gradient(ellipse 68% 42% at 50% 0%, rgb(var(--color-brand) / 0.11), transparent 70%)',
        }}
      />
      <div className="relative z-10 w-full max-w-[380px] rounded-2xl border border-surface2 bg-surface/80 p-7 shadow-2xl backdrop-blur-md">
        <div className="mb-7 flex flex-col items-center text-center">
          <img
            src="/logo-128.png"
            alt=""
            className="mb-3.5 h-12 w-12 rounded-2xl object-cover shadow-md ring-1 ring-white/10"
          />
          <h1 className="text-2xl font-bold tracking-tight text-white">Inuchat</h1>
          <p className="mt-1 text-xs tracking-wide text-slate-400">AI 롤플레잉 채팅</p>
        </div>

        <form onSubmit={submit} className="flex flex-col gap-3">
          <input
            type="email"
            required
            placeholder="이메일"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="rounded-xl border border-surface2 bg-bg px-4 py-3 text-sm text-white outline-none transition-colors focus:border-brand"
          />
          {mode === 'signup' && (
            <input
              type="password"
              required
              autoComplete="off"
              placeholder="마스터 비밀번호"
              value={masterPassword}
              onChange={(e) => setMasterPassword(e.target.value)}
              className="rounded-xl border border-surface2 bg-bg px-4 py-3 text-sm text-white outline-none transition-colors focus:border-brand"
            />
          )}
          <input
            type="password"
            required
            placeholder="비밀번호"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="rounded-xl border border-surface2 bg-bg px-4 py-3 text-sm text-white outline-none transition-colors focus:border-brand"
          />
          {error && <p className="text-xs leading-relaxed text-amber-400">{error}</p>}
          <button
            type="submit"
            disabled={busy}
            className="mt-1 rounded-xl bg-brand py-3 text-sm font-semibold text-white disabled:opacity-50"
          >
            {mode === 'signin' ? '로그인' : '회원가입'}
          </button>
        </form>

        <div className="mt-5 text-center">
          <button
            type="button"
            onClick={() => setMode((m) => (m === 'signin' ? 'signup' : 'signin'))}
            className="text-xs text-slate-400 underline underline-offset-4 hover:text-white"
          >
            {mode === 'signin' ? '계정이 없으신가요? 회원가입' : '이미 계정이 있으신가요? 로그인'}
          </button>
        </div>
      </div>
    </div>
  );
}
