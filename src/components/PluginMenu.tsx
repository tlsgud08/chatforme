import CatalogLabel from './CatalogLabel';
import { useV2 } from '@/components/InterfaceV2';
import InterfaceIcon from './InterfaceIcon';
import { SessionMenuPage } from './SessionMenuFrame';
import StageCharactersEditor from './StageCharactersEditor';
import Toggle from './Toggle';
import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { normalizeStageCharacters, type StageCharacter } from '@/lib/stageConfig';
import type { Plugin } from '@/types/db';
import { showToast } from '@/lib/toast';
import { showConfirmDialog } from '@/lib/dialog';
import { catalogCopyName } from '@/lib/catalogCopyName';

interface Props {
  userId: string;
  onClose?: () => void;
  embedded?: boolean;
  drawer?: boolean;
  onSelect?: (plugin: Plugin) => void;
  activeIds?: string[];
  selecting?: boolean;
  workId?: string;
  allowWorkCreate?: boolean;
}

type Tab = 'all' | 'work' | 'mine' | 'hub' | 'favorites';
type Draft = Pick<Plugin, 'name' | 'description' | 'prompt'> & {
  stage_characters_enabled: boolean;
  stage_characters: StageCharacter[];
};
const emptyDraft: Draft = { name: '', description: '', prompt: '', stage_characters_enabled: false, stage_characters: [] };
const tabLabels: Record<Tab, string> = { all: '전체', work: '작품', mine: '내 플러그인', hub: '플러그인 허브', favorites: '즐겨찾기' };

export default function PluginMenu({ userId, onClose, onSelect, activeIds = [], selecting = false, embedded = false, drawer = false, workId, allowWorkCreate = false }: Props) {
  const v2 = useV2();
  const mainCatalog = v2 && embedded && !workId;
  const [plugins, setPlugins] = useState<Plugin[]>([]);
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());
  const [authors, setAuthors] = useState<Record<string, string>>({});
  const [workNames, setWorkNames] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<Tab>(allowWorkCreate ? 'work' : 'all');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Plugin | 'new' | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [viewing, setViewing] = useState<string | null>(null);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const contentRead = useRef<AbortController | null>(null);
  const copying = useRef(false);
  const targetWorkId = allowWorkCreate ? workId : undefined;
  useEffect(() => () => contentRead.current?.abort(), []);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  async function load() {
    setLoading(true);
    setLoadError('');
    try {
      const next: Plugin[] = [];
      const favorites: { plugin_id: string }[] = [];
      // Fetch every page so each tab's search covers its entire accessible catalog.
      await Promise.all([
        (async () => {
          for (let from = 0; ; from += 500) {
            const request = supabase.from('plugins').select('id,owner_id,work_id,name,description,is_published,copied_from_id,created_at,updated_at');
            if (workId) request.or(`work_id.is.null,work_id.eq.${workId}`);
            const { data, error } = await request.order('updated_at', { ascending: false }).order('id').range(from, from + 499);
            if (error) throw error;
            next.push(...(data ?? []) as Plugin[]);
            if (!data || data.length < 500) break;
          }
        })(),
        (async () => {
          for (let from = 0; ; from += 500) {
            const { data, error } = await supabase.from('plugin_favorites').select('plugin_id')
              .eq('user_id', userId).order('plugin_id').range(from, from + 499);
            if (error) throw error;
            favorites.push(...(data ?? []));
            if (!data || data.length < 500) break;
          }
        })(),
      ]);
      setPlugins(next);
      setFavoriteIds(new Set(favorites.map((favorite) => favorite.plugin_id)));
      const workIds = [...new Set(next.flatMap((item) => item.work_id ? [item.work_id] : []))];
      const ids = [...new Set(next.map((item) => item.owner_id))];
      await Promise.all([
        (async () => {
          if (!workIds.length) return;
          const { data: works } = await supabase.from('works').select('id,title').in('id', workIds);
          setWorkNames(Object.fromEntries((works ?? []).map((work) => [work.id, work.title])));
        })(),
        (async () => {
          if (!ids.length) return;
          const { data: profiles } = await supabase.from('public_profiles').select('id,display_name').in('id', ids);
          setAuthors(Object.fromEntries((profiles ?? []).map((profile) => [profile.id, profile.display_name || '이름 없음'])));
        })(),
      ]);
    } catch {
      setLoadError('플러그인을 불러오지 못했습니다. DB 마이그레이션 적용 여부를 확인하고 다시 시도해 주세요.');
    } finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, [userId, workId]);

  const searchTerm = query.trim().toLocaleLowerCase();
  const visible = useMemo(() => plugins.filter((plugin) => {
    if (plugin.work_id && workId && plugin.work_id !== workId) return false;
    const inTab = tab === 'all'
      || (tab === 'work' && !!plugin.work_id)
      || (tab === 'mine' && !plugin.work_id && plugin.owner_id === userId)
      || (tab === 'hub' && !plugin.work_id && plugin.is_published)
      || (tab === 'favorites' && favoriteIds.has(plugin.id));
    return inTab && (!searchTerm || `${plugin.name} ${plugin.description} ${authors[plugin.owner_id] ?? ''} ${workNames[plugin.work_id ?? ''] ?? ''}`.toLocaleLowerCase().includes(searchTerm));
  }), [authors, plugins, favoriteIds, searchTerm, tab, userId, workId, workNames]);

  async function readContent(item: Plugin): Promise<Plugin | null> {
    contentRead.current?.abort();
    const controller = new AbortController();
    contentRead.current = controller;
    try {
      const { data, error } = await supabase.from('plugins').select('*').eq('id', item.id).abortSignal(controller.signal).single();
      if (controller.signal.aborted) return null;
      if (error || !data) throw error ?? new Error('본문에 접근할 수 없습니다.');
      return data as Plugin;
    } catch (error) {
      if (!controller.signal.aborted) showToast('본문 조회 실패: ' + (error && typeof error === 'object' && 'message' in error ? String(error.message) : String(error)));
      return null;
    }
  }

  async function chooseItem(item: Plugin) {
    if (embedded && viewing === item.id) {
      contentRead.current?.abort();
      setViewing(null);
      return;
    }
    if (embedded && v2) {
      setViewing(item.id);
      setPreviewText(null);
    }
    const request = readContent(item);
    const controller = contentRead.current;
    const full = await request;
    if (controller?.signal.aborted) return;
    if (!full) {
      if (embedded && v2) setViewing(null);
      return;
    }
    if (embedded) { setPreviewText(full.prompt); setViewing(full.id); }
    else { onSelect?.(full);  }
  }

  async function toggleFavorite(plugin: Plugin) {
    if (plugin.work_id) return;
    const wasFavorite = favoriteIds.has(plugin.id);
    setFavoriteIds((current) => {
      const next = new Set(current);
      if (wasFavorite) next.delete(plugin.id); else next.add(plugin.id);
      return next;
    });

    const { error } = wasFavorite
      ? await supabase.from('plugin_favorites').delete().eq('user_id', userId).eq('plugin_id', plugin.id)
      : await supabase.from('plugin_favorites').insert({ user_id: userId, plugin_id: plugin.id });
    if (error) {
      setFavoriteIds((current) => {
        const next = new Set(current);
        if (wasFavorite) next.add(plugin.id); else next.delete(plugin.id);
        return next;
      });
      showToast(`즐겨찾기를 변경하지 못했습니다: ${error.message}`);
      return;
    }
    showToast(wasFavorite ? '즐겨찾기에서 삭제했습니다.' : '즐겨찾기에 추가했습니다.');
  }

  async function beginEdit(plugin?: Plugin) {
    if (plugin) {
      const full = await readContent(plugin);
      if (!full) return;
      plugin = full;
    }
    const stageChars = plugin ? normalizeStageCharacters(plugin.stage_characters) : [];
    setEditing(plugin ?? 'new');
    setDraft(plugin
      ? {
          name: plugin.name,
          description: plugin.description,
          prompt: plugin.prompt,
          stage_characters_enabled: stageChars.length > 0,
          stage_characters: stageChars,
        }
      : emptyDraft);
    setOpenMenu(null);
  }

  async function save() {
    const name = draft.name.trim();
    if (!name || !draft.prompt.trim()) { showToast('플러그인 이름과 프롬프트 본문을 입력해 주세요.'); return; }
    setBusy(true);
    const stageCharacters = draft.stage_characters_enabled
      ? normalizeStageCharacters(draft.stage_characters)
      : [];
    const payload = {
      name,
      description: draft.description.trim(),
      prompt: draft.prompt.trim(),
      stage_characters: stageCharacters.length > 0 ? stageCharacters : null,
    };
    const result = editing === 'new'
      ? await supabase.from('plugins').insert({ ...payload, owner_id: userId, work_id: targetWorkId ?? null }).select('*').single()
      : await supabase.from('plugins').update(payload).eq('id', editing!.id).select('*').single();
    setBusy(false);
    if (result.error) { showToast(`저장하지 못했습니다: ${result.error.message}`); return; }
    setEditing(null);
    showToast('플러그인을 저장했습니다.');
    await load();
  }

  async function publish(plugin: Plugin, value: boolean) {
    if (plugin.work_id) return;
    setOpenMenu(null);
    const { error } = await supabase.from('plugins').update({ is_published: value }).eq('id', plugin.id);
    if (error) showToast(error.message);
    else { showToast(value ? '플러그인 허브에 공개했습니다.' : '플러그인을 비공개로 전환했습니다.'); await load(); }
  }

  async function copy(plugin: Plugin, targetWork?: string) {
    if (plugin.work_id || copying.current) return;
    copying.current = true;
    setOpenMenu(null);
    try {
      const full = await readContent(plugin);
      if (!full || full.work_id) return;
      const names = new Set(plugins.filter((item) => targetWork
        ? item.work_id === targetWork : !item.work_id && item.owner_id === userId).map((item) => item.name));
      const copiedStageChars = normalizeStageCharacters(full.stage_characters);
      const { error } = await supabase.from('plugins').insert({
        owner_id: userId,
        work_id: targetWork ?? null,
        name: catalogCopyName(full.name, names),
        description: full.description,
        prompt: full.prompt,
        stage_characters: copiedStageChars.length > 0 ? copiedStageChars : null,
        copied_from_id: full.id,
        is_published: false,
      });
      if (error) { showToast(error.message); return; }
      showToast(targetWork ? '작품 전용 플러그인으로 복제했습니다.' : '내 플러그인으로 독립 복사했습니다.');
      setQuery('');
      setTab(targetWork ? 'work' : 'mine');
      await load();
    } finally { copying.current = false; }
  }

  async function remove(plugin: Plugin) {
    setOpenMenu(null);
    if (!await showConfirmDialog(`${plugin.name} 플러그인을 삭제할까요?`, '삭제한 플러그인은 복구할 수 없습니다.', '삭제')) return;
    const { error } = await supabase.from('plugins').delete().eq('id', plugin.id);
    if (error) showToast(error.message); else { showToast('플러그인을 삭제했습니다.'); await load(); }
  }

  if (editing) return (
    <SessionMenuPage enabled={drawer} title={editing === 'new' ? '플러그인 제작' : '플러그인 편집'} onBack={() => setEditing(null)}>
    <div className={drawer ? "inu-editor" : embedded ? "flex w-full justify-center" : "fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center"} onMouseDown={(event) => event.target === event.currentTarget && setEditing(null)}>
      <section className={drawer ? "flex w-full flex-col" : embedded ? "flex w-full flex-col bg-bg p-4" : `flex max-h-[92dvh] w-full ${draft.stage_characters_enabled ? 'max-w-2xl' : 'max-w-lg'} flex-col overflow-y-auto rounded-t-3xl bg-bg p-5 shadow-2xl sm:rounded-3xl`}>
        <header className="mb-5 flex items-center justify-between"><button onClick={() => setEditing(null)} aria-label="목록으로 돌아가기" className="text-xl text-slate-400"><InterfaceIcon name="back" /></button><h2 className="font-bold text-white">플러그인 편집</h2><span className="w-5" /></header>
        <label className="mb-4 text-sm font-semibold text-slate-200">플러그인 이름 <span className="text-red-400">*</span><span className="float-right text-xs font-normal text-slate-500">{draft.name.length.toLocaleString('ko-KR')}자</span>
          <div className="mt-2 flex rounded-xl bg-surface px-3"><input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="min-w-0 flex-1 bg-transparent py-3 outline-none" placeholder="플러그인" /></div>
        </label>
        <label className="mb-4 text-sm font-semibold text-slate-200">설명 <span className="text-red-400">*</span><span className="float-right text-xs font-normal text-slate-500">{draft.description.length.toLocaleString('ko-KR')}자</span>
          {drawer?<textarea rows={2} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} className="mt-2 w-full rounded-xl bg-surface px-3 py-3 outline-none" placeholder="이 플러그인이 하는 일" />:<input value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} className="mt-2 w-full rounded-xl bg-surface px-3 py-3 outline-none" placeholder="이 플러그인이 하는 일" />}
        </label>
        <label className="text-sm font-semibold text-slate-200">프롬프트 본문 <span className="text-red-400">*</span><span className="float-right text-xs font-normal text-slate-500">{draft.prompt.length.toLocaleString('ko-KR')}자</span>
          <textarea rows={drawer?8:10} value={draft.prompt} onChange={(e) => setDraft({ ...draft, prompt: e.target.value })} className="mt-2 w-full resize-none rounded-xl bg-surface px-3 py-3 text-sm outline-none" placeholder="활성화 중 매 요청에 AI에게 전달할 프롬프트" />
        </label>
        <div className="mt-4 rounded-xl border border-surface2 bg-surface/50 p-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-slate-200">스테이지 모드 인물 이미지 등록</p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                인물을 추가하는 플러그인이라면 켜서 스테이지 모드용 스탠딩·표정 이미지를 함께 등록할 수 있어요.
              </p>
            </div>
            <Toggle
              checked={draft.stage_characters_enabled}
              onChange={(stage_characters_enabled) => setDraft((prev) => ({ ...prev, stage_characters_enabled }))}
              aria-label="스테이지 모드 인물 이미지 등록"
            />
          </div>
          {draft.stage_characters_enabled && (
            <div className="mt-3 border-t border-surface2 pt-3">
              <StageCharactersEditor
                characters={draft.stage_characters}
                onChange={(stage_characters) => setDraft((prev) => ({ ...prev, stage_characters }))}
              />
            </div>
          )}
        </div>
        <button disabled={busy || !draft.name.trim() || !draft.prompt.trim()} onClick={() => void save()} className="mt-5 rounded-xl bg-brand py-3 font-semibold text-white disabled:opacity-40">{drawer?'플러그인 저장':'저장'}</button>
      </section>
    </div>
    </SessionMenuPage>
  );

  return (
    <div className={drawer ? "inu-plugin-catalog" : embedded ? "w-full" : "fixed inset-0 z-40 flex items-end justify-center bg-black/60"} onMouseDown={(event) => !embedded && event.target === event.currentTarget && onClose?.()}>
      <section data-catalog={v2 ? "plugin" : undefined} className={embedded || drawer ? "flex w-full flex-col bg-bg" : "flex h-[72dvh] w-full max-w-app flex-col rounded-t-3xl bg-bg shadow-2xl"}>
        {mainCatalog ? <header className="catalog-top"><h1>플러그인</h1><button className="catalog-new" disabled={loading || !!loadError} onClick={()=>beginEdit()}><InterfaceIcon name="plus"/> 새 플러그인</button></header> : <header className="flex items-center justify-between px-4 pb-2 pt-4"><div>{!embedded && <h2 className="text-lg font-bold text-white">플러그인</h2>}<p className="text-xs text-slate-500">{targetWorkId ? '이 작품의 이용자가 활성화할 플러그인을 관리합니다.' : embedded ? '플러그인을 만들고 편집하거나 허브에 공개하세요.' : '선택한 플러그인은 끌 때까지 매 채팅 요청에 포함됩니다.'}</p></div>{!embedded && <button onClick={onClose} aria-label="닫기" className="p-2 text-xl text-slate-400"><InterfaceIcon name="close" /></button>}</header>}
        <div className="flex shrink-0 overflow-x-auto border-b border-surface2 px-3">
          {(['all', 'work', 'mine', 'hub', 'favorites'] as Tab[]).map((value) => <button key={value} onClick={() => { setTab(value); setOpenMenu(null); }} aria-pressed={tab === value} className={`whitespace-nowrap border-b-2 px-2.5 py-3 text-sm ${tab === value ? 'border-brand font-semibold text-white' : 'border-transparent text-slate-500'}`}>{(drawer || v2) && value === 'hub' ? '허브' : tabLabels[value]}</button>)}
        </div>
        <div className="shrink-0 border-b border-surface2 p-3">
          <div className="flex items-center gap-2 rounded-xl bg-surface px-3">
            {v2 && <InterfaceIcon name="search"/>}
            <input type="search" aria-label={`${tabLabels[tab]} 플러그인 검색`} value={query}
              onChange={(event) => { setQuery(event.target.value); setOpenMenu(null); }}
              placeholder={v2?'이름, 설명, 작성자 검색':`${tabLabels[tab]}에서 이름, 설명, 작성자 검색`}
              className="min-w-0 flex-1 bg-transparent py-2.5 text-sm outline-none" />
            {query && <button type="button" aria-label="검색어 지우기" onClick={() => setQuery('')}
              className="shrink-0 p-2 text-sm text-slate-400"><InterfaceIcon name="close" /></button>}
          </div>
        </div>
        <div className={`min-h-0 flex-1 ${embedded ? '' : 'overflow-y-auto'}`}>
          {loading ? <p className="p-8 text-center text-sm text-slate-500">불러오는 중…</p> : loadError ?
            <div role="alert" className="p-4 text-sm text-amber-400">{loadError}<button type="button" onClick={() => void load()} className="mt-2 block underline">다시 불러오기</button></div> : visible.length === 0 ? <p className="p-8 text-center text-sm text-slate-500">{searchTerm ? `${tabLabels[tab]}에 검색 결과가 없습니다.` : '표시할 플러그인이 없습니다.'}</p> : visible.map((plugin) => {
            const mine = plugin.owner_id === userId;
            const canManage = plugin.work_id ? plugin.work_id === targetWorkId : mine;
            const workName = plugin.work_id ? workNames[plugin.work_id] ?? '접근 가능한 작품' : null;
            if (drawer) return <article key={plugin.id} className="inu-list-item">
              <div className="inu-item-main">
                <button type="button" disabled={selecting || activeIds.includes(plugin.id)} className="inu-item-select" onClick={() => void chooseItem(plugin)}>
                  {v2 ? <CatalogLabel kind="plugin" item={plugin} workName={workName} active={activeIds.includes(plugin.id)}
                  author={mine ? '나' : authors[plugin.owner_id] ?? '사용자'} /> : <>
                  <strong>{plugin.name}</strong><p>{plugin.description || '설명 없음'}</p>
                  <p>{activeIds.includes(plugin.id) ? '활성화됨 · ' : ''}{workName ? `작품 전용 · ${workName}` : (mine ? '나' : authors[plugin.owner_id] ?? '사용자')}{plugin.is_published ? ' · 허브 공개' : ''}</p>
                  </>}
                </button>
                {!plugin.work_id && <button type="button" className="inu-icon" aria-label={`${plugin.name} ${favoriteIds.has(plugin.id) ? '즐겨찾기 해제' : '즐겨찾기 추가'}`} aria-pressed={favoriteIds.has(plugin.id)} onClick={() => void toggleFavorite(plugin)}><InterfaceIcon name="star" filled={favoriteIds.has(plugin.id)} /></button>}
              </div>
              {!plugin.work_id && <details className="inu-small-details"><summary>관리</summary><div className="inu-item-actions">{mine ? <>
                <button type="button" onClick={() => beginEdit(plugin)}>수정</button>
                <button type="button" onClick={() => void publish(plugin, !plugin.is_published)}>{plugin.is_published ? '허브에서 비공개' : '전체 공개'}</button>
                <button type="button" className="inu-danger" onClick={() => void remove(plugin)}>삭제</button>
              </> : <button type="button" onClick={() => void copy(plugin)}>내 플러그인으로 복사</button>}</div></details>}
            </article>;
            return <div key={plugin.id} className={`relative flex gap-3 border-b border-surface2/70 px-4 py-3 ${embedded ? 'flex-wrap' : ''}`}>
              <button disabled={selecting || activeIds.includes(plugin.id)} aria-expanded={embedded ? viewing === plugin.id : undefined} onClick={() => void chooseItem(plugin)} className="min-w-0 flex-1 text-left disabled:opacity-50">
                {v2 ? <CatalogLabel kind="plugin" item={plugin} workName={workName} active={activeIds.includes(plugin.id)}
                  author={mine ? '나' : authors[plugin.owner_id] ?? '사용자'} /> : <>
                <p className="truncate font-semibold text-white">{plugin.name} {activeIds.includes(plugin.id) && <span className="ml-1 text-[10px] text-emerald-400">활성화됨</span>} {mine && <span className="ml-1 rounded bg-amber-400/15 px-1.5 py-0.5 text-[10px] text-amber-400">나</span>} {plugin.work_id && <span className="ml-1 rounded bg-brand/10 px-1.5 py-0.5 text-[10px] text-brand">작품 전용</span>} {plugin.is_published && <span className="ml-1 rounded bg-blue-400/15 px-1.5 py-0.5 text-[10px] text-blue-400">허브</span>}</p>
                <p className="mt-1 truncate text-xs text-slate-400">{plugin.description || '설명 없음'}</p>
                {workName && <p className="mt-1 text-[11px] text-slate-500">작품 · {workName}</p>}
                {plugin.is_published && <p className="mt-1 text-[11px] text-slate-500">올린 사람 · {mine ? '나' : authors[plugin.owner_id] ?? '사용자'}</p>}
                </>}
              </button>
              {embedded && viewing === plugin.id && <div className="order-last w-full rounded-lg bg-surface p-3">
                <p className="mb-2 text-xs font-semibold text-slate-400">프롬프트 본문</p>
                <pre className="whitespace-pre-wrap break-words text-sm text-slate-200">{previewText ?? '불러오는 중…'}</pre>
              </div>}
              {!plugin.work_id && <button aria-label={`${plugin.name} ${favoriteIds.has(plugin.id) ? '즐겨찾기 해제' : '즐겨찾기 추가'}`} aria-pressed={favoriteIds.has(plugin.id)} onClick={() => void toggleFavorite(plugin)} className={`self-start px-1 text-2xl leading-none ${favoriteIds.has(plugin.id) ? 'text-amber-400' : 'text-slate-500'}`}><InterfaceIcon name="star" filled={favoriteIds.has(plugin.id)} /></button>}
              {(canManage || !plugin.work_id) && <button aria-label="플러그인 메뉴" onClick={() => setOpenMenu(openMenu === plugin.id ? null : plugin.id)} className="self-start px-1 text-xl text-slate-500"><InterfaceIcon name="more" /></button>}
              {openMenu === plugin.id && <div className="absolute right-4 top-10 z-10 min-w-40 overflow-hidden rounded-xl border border-surface2 bg-surface shadow-xl">
                {targetWorkId && !plugin.work_id && <button onClick={() => void copy(plugin, targetWorkId)} className="block w-full px-4 py-2.5 text-left text-sm">작품 전용으로 복제</button>}
                {canManage ? <>
                  <button onClick={() => beginEdit(plugin)} className="block w-full px-4 py-2.5 text-left text-sm">플러그인 수정</button>
                  {!plugin.work_id && <button onClick={() => void publish(plugin, !plugin.is_published)} className="block w-full px-4 py-2.5 text-left text-sm">{plugin.is_published ? '허브에서 비공개' : '전체 공개'}</button>}
                  <button onClick={() => void remove(plugin)} className="block w-full px-4 py-2.5 text-left text-sm text-red-400">삭제</button>
                </> : !plugin.work_id && <button onClick={() => void copy(plugin)} className="block w-full px-4 py-2.5 text-left text-sm">내 플러그인으로 복사</button>}
              </div>}
            </div>;
          })}
        </div>
        {!mainCatalog && <button disabled={loading || !!loadError} onClick={() => beginEdit()} className="m-3 rounded-xl border border-brand/40 py-3 text-sm font-semibold text-brand disabled:opacity-50">{drawer ? <><InterfaceIcon name="plus" /> 플러그인 제작</> : targetWorkId ? '＋ 작품 전용 플러그인 추가' : '＋ 플러그인 추가'}</button>}
      </section>
    </div>
  );
}
