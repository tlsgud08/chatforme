import { useEffect, useRef, useState } from 'react';
import { loadActivePluginMetadata } from '@/lib/activePlugins';
import { supabase } from '@/lib/supabase';
import type { ActivePlugin, Plugin, Session } from '@/types/db';
import PluginMenu from './PluginMenu';
import InterfaceIcon from './InterfaceIcon';
import { SessionMenuPage } from './SessionMenuFrame';

interface Props {
  session: Session;
  userId: string;
  busy: boolean;
  onUpdate: (patch: Partial<Session>) => void;
  compact?: boolean;
}

export default function SessionPluginSettings({ session, userId, busy, onUpdate, compact = false }: Props) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');
  const lock = useRef(false);
  const plugins = session.active_plugins ?? [];
  const [metadata, setMetadata] = useState<Awaited<ReturnType<typeof loadActivePluginMetadata>> | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setMetadata(null);
    if (session.active_plugins?.length) {
      void loadActivePluginMetadata(session.active_plugins, session.work_id, controller.signal)
        .then(rows => { if (!controller.signal.aborted) setMetadata(rows); })
        .catch(() => { /* The next request reports read failures; keep removal available. */ });
    }
    return () => controller.abort();
  }, [session.active_plugins, session.work_id]);
  const displayName = (plugin: ActivePlugin) => metadata?.get(plugin.id)?.name ?? plugin.name;
  const displayDescription = (plugin: ActivePlugin) => metadata && !metadata.has(plugin.id)
    ? '원본이 삭제되었거나 현재 계정에서 접근할 수 없습니다.'
    : (metadata?.get(plugin.id)?.description ?? plugin.description) || '설명 없음';

  async function save(next: ActivePlugin[]) {
    if (busy || lock.current) return;
    lock.current = true;
    setSaving(true);
    setStatus('');
    try {
      const { data, error } = await supabase.from('sessions').update({ active_plugins: next })
        .eq('id', session.id).select('id').single();
      if (error || !data) throw error;
      onUpdate({ active_plugins: next });
      setOpen(false);
      setStatus('저장했습니다. 다음 채팅 요청부터 적용됩니다.');
    } catch {
      setStatus('플러그인 설정을 저장하지 못했습니다. 다시 시도해 주세요.');
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }

  function activate(plugin: Plugin) {
    if (plugin.work_id && plugin.work_id !== session.work_id) return;
    if (plugins.some((item) => item.id === plugin.id)) return;
    const stageChars = Array.isArray(plugin.stage_characters) && plugin.stage_characters.length > 0
      ? plugin.stage_characters
      : undefined;
    void save([...plugins, {
      id: plugin.id,
      name: plugin.name,
      description: plugin.description,
      prompt: plugin.prompt,
      ...(stageChars ? { stage_characters: stageChars } : {}),
    }]);
  }

  if (compact) return <section className="inu-section" aria-labelledby="session-plugin-title">
    <div className="inu-row"><h3 id="session-plugin-title"><InterfaceIcon name="plugin" />플러그인</h3><span className="inu-help">{plugins.length}개 활성</span></div>
    {plugins.map(plugin=><article key={plugin.id} className="inu-active-item"><div className="inu-row"><strong>{displayName(plugin)}</strong><button type="button" className="inu-icon inu-danger" disabled={busy||saving} aria-label={`${plugin.name} 비활성화`} onClick={()=>void save(plugins.filter(item=>item.id!==plugin.id))}><InterfaceIcon name="close" /></button></div><p className="inu-help">{displayDescription(plugin)}</p></article>)}
    {plugins.length===0&&<p className="inu-help">활성화된 플러그인이 없습니다.</p>}
    <button type="button" className="inu-button inu-full inu-outline" disabled={busy||saving} onClick={()=>setOpen(true)}><InterfaceIcon name="plus" />플러그인 추가</button>
    <p className="inu-help">원본 수정 사항은 다음 채팅 요청부터 적용됩니다.{session.multichat_room_id && ' 생성 담당자도 원본에 접근할 수 있어야 합니다.'}</p>
    {status&&<p role="status" className="inu-help">{status}</p>}
    {open&&<SessionMenuPage enabled title="플러그인 선택" onBack={()=>setOpen(false)}><PluginMenu drawer userId={userId} workId={session.work_id} onClose={()=>setOpen(false)} onSelect={activate} activeIds={plugins.map(plugin=>plugin.id)} selecting={busy||saving}/></SessionMenuPage>}
  </section>;

  return <section aria-labelledby="session-plugin-title">
    <h3 id="session-plugin-title" className="mb-2 text-sm font-semibold text-slate-300">플러그인</h3>
    <p className="mb-2 text-[11px] text-slate-500">활성화한 플러그인은 끌 때까지 매 채팅 요청에 포함됩니다.</p>
    <div className="flex flex-col gap-1.5">
      {plugins.map((plugin) => <article key={plugin.id} className="rounded-lg bg-surface px-3 py-2">
        <div className="flex items-start justify-between gap-2">
          <h4 className="min-w-0 break-words text-sm font-semibold text-slate-200">{displayName(plugin)}</h4>
          <button type="button" disabled={busy || saving} aria-label={`${plugin.name} 비활성화`}
            onClick={() => void save(plugins.filter((item) => item.id !== plugin.id))}
            className="shrink-0 text-xs text-slate-400 disabled:opacity-50">비활성화</button>
        </div>
        <p className="mt-0.5 line-clamp-2 text-xs text-slate-400">{displayDescription(plugin)}</p>
      </article>)}
      {plugins.length === 0 && <p className="text-xs text-slate-500">활성화된 플러그인이 없습니다.</p>}
    </div>
    <button type="button" disabled={busy || saving} onClick={() => setOpen(true)}
      className="mt-3 w-full rounded-lg border border-brand/40 py-2.5 text-sm font-semibold text-brand disabled:opacity-50">＋ 플러그인 추가</button>
    <p className="mt-2 text-[11px] text-slate-500">원본 수정 사항은 다음 채팅 요청부터 적용됩니다.{session.multichat_room_id && ' 생성 담당자도 원본에 접근할 수 있어야 합니다.'}</p>
    <p role="status" className="mt-2 text-xs text-slate-300">{status}</p>
    {open && <PluginMenu userId={userId} workId={session.work_id} onClose={() => setOpen(false)} onSelect={activate}
      activeIds={plugins.map((plugin) => plugin.id)} selecting={busy || saving} />}
  </section>;
}
