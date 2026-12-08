import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';

type Props = { children: ReactNode; resetKey: string };

function errorCode(error: unknown): string {
  const asset = error instanceof Error ? error.stack?.match(/\/assets\/([\w-]+\.js:\d+:\d+)/)?.[1] : undefined;
  const kind = error instanceof TypeError ? 'TypeError' : error instanceof RangeError ? 'RangeError' : 'RenderError';
  return asset ? `${kind} ${asset}` : kind;
}

function reloadPage() {
  const url = new URL(window.location.href);
  // An older worker may serve its own cached entry for a normal reload.
  url.searchParams.set('__inuchat_reload', Date.now().toString(36));
  window.location.replace(url.href);
}

export default class PageLoadBoundary extends Component<Props, { code: string | null }> {
  state: { code: string | null } = { code: null };
  static getDerivedStateFromError(error: unknown) { return { code: errorCode(error) }; }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[Inuchat] Page rendering failed', error, info.componentStack);
  }
  componentDidUpdate(previous: Readonly<Props>) {
    if (this.state.code && previous.resetKey !== this.props.resetKey) this.setState({ code: null });
  }
  render() {
    if (this.state.code) return (
      <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center" role="alert">
        <p className="text-sm text-slate-400">화면을 불러오지 못했습니다. 다시 불러오거나 다른 화면으로 이동해 주세요.</p>
        <button type="button" onClick={reloadPage} className="rounded-lg bg-brand px-5 py-2 text-sm font-semibold text-white">다시 불러오기</button>
        <Link to="/works" className="text-sm text-slate-400 underline">작품 목록</Link>
        <p className="break-all text-xs text-slate-500">오류 코드 {this.state.code} · 빌드 {__BUILD_ID__}</p>
      </div>
    );
    return this.props.children;
  }
}
