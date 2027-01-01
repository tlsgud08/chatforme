import {useV2} from "@/components/InterfaceV2";

import { usePromptColors } from '@/lib/promptColors';
import PromptPartsEditor from '@/components/PromptPartsEditor';
import CachedImage from '@/components/CachedImage';
import WorkThumbnail from '@/components/WorkThumbnail';
import InterfaceIcon from '@/components/InterfaceIcon';
import ModernPageHeading from '@/components/ModernPageHeading';
import type { InterfaceIconName } from '@/components/InterfaceIcon';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { useCreatingActivity } from '@/hooks/useFriends';
import type { KeywordBook, StartConfig, Work } from '@/types/db';
import { showToast } from '@/lib/toast';
import { showConfirmDialog } from '@/lib/dialog';
import { registerNavigationGuard } from '@/lib/navigationGuard';
import WorkThemeSettings from '@/components/WorkThemeSettings';
import CommandMenu from '@/components/CommandMenu';
import PluginMenu from '@/components/PluginMenu';
import StageModeEditor from '@/components/StageModeEditor';
import { hasCustomStageConfig, normalizeCastLineupPosition, normalizeStageConfig, type StageCastLineupPosition, type StageWorkConfig } from '@/lib/stageConfig';
import { withCastBounds } from '@/lib/castLineup';
import { saveWorkEditor, serializedStageConfig, type WorkEditorState } from '@/lib/workSave';

type Tab = 'basic' | 'prompt' | 'stage' | 'start' | 'keywords' | 'extensions';
type EditorProfile = { user_id: string; display_name: string; avatar_url: string | null; created_at: string };
type UserCandidate = { id: string; display_name: string; avatar_url: string | null };
const MAX_THUMB_BYTES = 5 * 1024 * 1024;
const DRAFT_VERSION = 1;

type WorkDraft = {
  version: number;
  savedAt: string;
  work: Work;
  startConfigs: StartConfig[];
  keywordBooks: KeywordBook[];
  kwInputs: Record<string, string>;
};

function draftKey(workId: string) {
  return `inuchat:work-editor-draft:${workId}`;
}

function snapshot(work: Work, startConfigs: StartConfig[], keywordBooks: KeywordBook[]) {
  return JSON.stringify({ work, startConfigs, keywordBooks });
}

function characterCount(value: string, max: number) {
  return `${value.length}/${max} · 공백 제외 ${value.replace(/\s/g, '').length}자`;
}

function saveErrorMessage(error: unknown) {
  if (error instanceof TypeError && /fetch|network/i.test(error.message)) {
    return '네트워크 연결이 불안정합니다. 잠시 후 다시 저장해 주세요.';
  }
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'message' in error) return String(error.message);
  return '알 수 없는 오류가 발생했습니다.';
}

export default function WorkEditorPage() {
  const v2 = useV2();
  const promptColors = usePromptColors();
  const { workId } = useParams();
  const navigate = useNavigate();
  const { user, isAdmin, canManageSettings } = useAuth();

  const [tab, setTab] = useState<Tab>('basic');
  const [extensionTab, setExtensionTab] = useState<'commands' | 'plugins'>('commands');
  const [work, setWork] = useState<Work | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [startConfigs, setStartConfigs] = useState<StartConfig[]>([]);
  const [keywordBooks, setKeywordBooks] = useState<KeywordBook[]>([]);
  const [kwInputs, setKwInputs] = useState<Record<string, string>>({});
  const [saveAttempted, setSaveAttempted] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [editors, setEditors] = useState<EditorProfile[]>([]);
  const [userQuery, setUserQuery] = useState('');
  const [candidates, setCandidates] = useState<UserCandidate[]>([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [ready, setReady] = useState(false);
  const [canChangeVisibility, setCanChangeVisibility] = useState(false);
  const [dirty, setDirty] = useState(false);
  useCreatingActivity(ready && work?.id === workId ? workId : null);
  const baselineRef = useRef('');
  const dirtyRef = useRef(false);
  const historyGuardRef = useRef(false);
  const saveLockRef = useRef(false);
  const structureLockRef = useRef(false);
  const serverBaselineRef = useRef<WorkEditorState | null>(null);
  const latestEditRef = useRef({ work, startConfigs, keywordBooks, kwInputs });
  latestEditRef.current = { work, startConfigs, keywordBooks, kwInputs };
  const editorRouteRef = useRef(workId);
  editorRouteRef.current = workId;

  useEffect(() => {
    if (!workId || !user) return;
    let cancelled = false;
    setReady(false);
    setCanChangeVisibility(false);
    setWork(null);
    setLoadError('');
    serverBaselineRef.current = null;
    void (async () => {
      const permission = await supabase.rpc('can_edit_work', { target_work_id: workId });
      if (cancelled) return;
      if (permission.error || permission.data !== true) {
        setLoadError('작품을 수정할 권한이 없습니다.');
        return;
      }
      await Promise.all([
      supabase.from('works').select('*, work_prompt_parts(document)').eq('id', workId).single(),
      supabase.from('keyword_books').select('*').eq('work_id', workId).order('sort_order'),
      supabase.from('start_configs').select('*').eq('work_id', workId).order('sort_order'),
      supabase.from('work_editors').select('work_id').eq('work_id', workId).eq('user_id', user.id).maybeSingle(),
      supabase.from('work_stage_configs').select('config, stage_main_prompt').eq('work_id', workId).maybeSingle(),
    ]).then(async ([workResult, keywordResult, configResult, editorResult, stageResult]) => {
      if (cancelled) return;
      if (workResult.error || keywordResult.error || configResult.error || !workResult.data) {
        setLoadError('작품을 수정할 권한이 없거나 데이터를 불러오지 못했습니다.');
        return;
      }
      const { work_prompt_parts, ...row } = workResult.data;
      const stageRow = !stageResult.error && stageResult.data ? stageResult.data as { config?: unknown; stage_main_prompt?: string | null } : null;
      const serverWork: Work = {
        ...row,
        prompt_parts: work_prompt_parts?.document ?? null,
        stage_config: stageRow?.config ? normalizeStageConfig(stageRow.config) : null,
        stage_main_prompt: stageRow?.stage_main_prompt ?? null,
      };
      const visibilityAllowed = isAdmin || serverWork.creator_id === user.id || !!editorResult.data;
      setCanChangeVisibility(visibilityAllowed);
      const serverKeywords = (keywordResult.data as KeywordBook[]) ?? [];
      const configs = (configResult.data as StartConfig[]) ?? [];
      serverBaselineRef.current = {
        work: serverWork,
        starts: configs.map(value => ({ ...value })),
        keywords: serverKeywords,
        rawStageConfig: stageRow ? (stageRow.config ?? null) : null,
      };
      if (configs.length > 0 && !configs.some((c) => c.is_default)) {
        configs[0] = { ...configs[0], is_default: true };
      }
      setWork(serverWork);
      setKeywordBooks(serverKeywords);
      setStartConfigs(configs);
      baselineRef.current = snapshot(serverWork, configs, serverKeywords);

      const stored = localStorage.getItem(draftKey(workId));
      if (stored) {
        try {
          const draft = JSON.parse(stored) as WorkDraft;
          if (draft.version !== DRAFT_VERSION || draft.work.id !== serverWork.id) throw new Error('invalid draft');
          const restore = await showConfirmDialog(
            '임시 저장된 수정 내용이 있어요',
            '이 브라우저에 남아 있는 저장되지 않은 수정 내용을 불러올까요?\n불러오지 않으면 임시 저장 내용은 삭제됩니다.',
            '불러오기',
          );
          if (cancelled) return;
          if (restore) {
            setWork({
              ...draft.work,
              detailed_description: draft.work.detailed_description ?? serverWork.detailed_description,
              prompt_parts: draft.work.prompt_parts ?? serverWork.prompt_parts,
              stage_config: draft.work.stage_config !== undefined ? draft.work.stage_config : serverWork.stage_config,
              stage_main_prompt: draft.work.stage_main_prompt !== undefined ? draft.work.stage_main_prompt : serverWork.stage_main_prompt,
              visibility: visibilityAllowed ? draft.work.visibility : serverWork.visibility,
            });
            setStartConfigs(draft.startConfigs);
            setKeywordBooks(draft.keywordBooks);
            setKwInputs(draft.kwInputs ?? {});
          } else {
            localStorage.removeItem(draftKey(workId));
          }
        } catch {
          localStorage.removeItem(draftKey(workId));
        }
      }
      if (!cancelled) setReady(true);
    });
    })().catch(() => { if (!cancelled) setLoadError('작품을 불러오지 못했습니다.'); });
    return () => { cancelled = true; };
  }, [workId, user?.id, isAdmin]);

  useEffect(() => {
    if (!ready || !work || !workId) return;
    const changed = snapshot(work, startConfigs, keywordBooks) !== baselineRef.current || Object.values(kwInputs).some(Boolean);
    dirtyRef.current = changed;
    setDirty(changed);
    if (changed) {
      const draft: WorkDraft = { version: DRAFT_VERSION, savedAt: new Date().toISOString(), work, startConfigs, keywordBooks, kwInputs };
      try { localStorage.setItem(draftKey(workId), JSON.stringify(draft)); }
      catch { showToast('브라우저 임시 저장 공간이 부족합니다.'); }
    }
  }, [ready, work, workId, startConfigs, keywordBooks, kwInputs]);

  const confirmLeave = useCallback(async () => {
    if (!dirtyRef.current) return true;
    return showConfirmDialog(
      '수정 내용이 저장되지 않았어요',
      '지금 나가도 수정 내용은 이 브라우저에 임시 저장됩니다.\n다음에 수정 페이지를 열 때 다시 불러올 수 있어요.',
      '나가기',
    );
  }, []);

  useEffect(() => registerNavigationGuard(confirmLeave), [confirmLeave]);

  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, []);

  useEffect(() => {
    if (!dirty) return;
    if (!historyGuardRef.current) {
      history.pushState({ ...history.state, workEditorGuard: true }, '', location.href);
      historyGuardRef.current = true;
    }
    const handlePopState = () => {
      if (!dirtyRef.current) return;
      void confirmLeave().then((leave) => {
        if (leave) {
          dirtyRef.current = false;
          history.back();
        } else {
          history.pushState({ ...history.state, workEditorGuard: true }, '', location.href);
        }
      });
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [dirty, confirmLeave]);

  const isCreator = work?.creator_id === user?.id;

  useEffect(() => {
    if (!workId || !isCreator) return;
    void loadEditors();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workId, isCreator]);

  useEffect(() => {
    if (!workId || !isCreator || !userQuery.trim()) { setCandidates([]); return; }
    const timer = setTimeout(async () => {
      setSearchingUsers(true);
      const { data, error } = await supabase.rpc('search_work_editor_candidates', { target_work_id: workId, search_text: userQuery });
      setSearchingUsers(false);
      if (error) { showToast('유저 검색 실패: ' + error.message); return; }
      const existing = new Set(editors.map((editor) => editor.user_id));
      setCandidates(((data as UserCandidate[]) ?? []).filter((candidate) => !existing.has(candidate.id)));
    }, 300);
    return () => clearTimeout(timer);
  }, [workId, isCreator, userQuery, editors]);

  async function loadEditors() {
    const { data, error } = await supabase.rpc('get_work_editors', { target_work_id: workId });
    if (error) { showToast('편집자 목록을 불러오지 못했습니다: ' + error.message); return; }
    setEditors((data as EditorProfile[]) ?? []);
  }

  async function grantEditor(candidate: UserCandidate) {
    if (!work || !user || !isCreator) return;
    const { error } = await supabase.from('work_editors').insert({ work_id: work.id, user_id: candidate.id, granted_by: user.id });
    if (error) { showToast('권한 부여 실패: ' + error.message); return; }
    setUserQuery(''); setCandidates([]);
    await loadEditors();
    showToast(`${candidate.display_name || '유저'}님에게 수정 권한을 부여했습니다.`);
  }

  async function revokeEditor(editor: EditorProfile) {
    if (!work || !isCreator) return;
    if (!await showConfirmDialog('수정 권한을 회수할까요?', `${editor.display_name || '이 유저'}는 더 이상 작품을 수정할 수 없습니다.`, '권한 회수')) return;
    const { error } = await supabase.from('work_editors').delete().eq('work_id', work.id).eq('user_id', editor.user_id);
    if (error) { showToast('권한 회수 실패: ' + error.message); return; }
    setEditors((current) => current.filter((item) => item.user_id !== editor.user_id));
  }

  function patch(p: Partial<Work>) {
    setWork((w) => (w ? { ...w, ...p } : w));
  }

  const castLineupPosition = normalizeCastLineupPosition(work?.stage_config?.cast_lineup_position);

  function patchCastLineupPosition(nextPosition: StageCastLineupPosition) {
    const base = normalizeStageConfig(work?.stage_config);
    const nextConfig: StageWorkConfig = { ...base };
    if (nextPosition === 'bottom') {
      delete nextConfig.cast_lineup_position;
    } else {
      nextConfig.cast_lineup_position = nextPosition;
    }
    patch({ stage_config: hasCustomStageConfig(nextConfig) ? nextConfig : null });
  }

  function patchConfig(id: string, p: Partial<StartConfig>) {
    setStartConfigs((cs) => cs.map((c) => (c.id === id ? { ...c, ...p } : c)));
  }

  function setDefaultConfig(id: string) {
    setStartConfigs((cs) => cs.map((c) => ({ ...c, is_default: c.id === id })));
  }

  function patchKeyword(id: string, p: Partial<KeywordBook>) {
    setKeywordBooks((ks) => ks.map((k) => (k.id === id ? { ...k, ...p } : k)));
  }

  const titleOver = work ? work.title.length > 30 : false;
  const descOver = work ? work.description.length > 1000 : false;

  const configErrors = startConfigs.map((cfg) => ({
    id: cfg.id,
    nameError: !cfg.name.trim(),
    messageError: !cfg.initial_message.trim(),
  }));
  const hasConfigErrors = configErrors.some((e) => e.nameError || e.messageError);
  const noConfigs = startConfigs.length === 0;

  const canSave = !titleOver && !descOver;

  async function save() {
    const previous = serverBaselineRef.current;
    if (!work || !ready || !previous || saveLockRef.current || structureLockRef.current) return;
    setSaveAttempted(true);
    if (!canSave || noConfigs || hasConfigErrors) {
      if (noConfigs || hasConfigErrors) setTab('start');
      return;
    }
    const stage = work.stage_config;
    const submitted: WorkEditorState = {
      work: stage ? { ...work, stage_config: { ...stage, characters: stage.characters.map(c => withCastBounds(c, stage)) } } : work,
      starts: startConfigs, keywords: keywordBooks,
    };
    const submittedSnapshot = snapshot(work, startConfigs, keywordBooks);
    saveLockRef.current = true;
    setSaving(true);
    try {
      await saveWorkEditor(previous, submitted);
      if (editorRouteRef.current !== submitted.work.id) return;
      const savedRawStageConfig = serializedStageConfig(submitted.work) ?? (submitted.work.stage_main_prompt ? {} : null);
      serverBaselineRef.current = { ...submitted, rawStageConfig: savedRawStageConfig };
      baselineRef.current = submittedSnapshot;
      const current = latestEditRef.current;
      const changed = !current.work || snapshot(current.work, current.startConfigs, current.keywordBooks) !== submittedSnapshot || Object.values(current.kwInputs).some(Boolean);
      dirtyRef.current = changed;
      setDirty(changed);
      if (!changed && workId) localStorage.removeItem(draftKey(workId));
      showToast(changed ? '저장했습니다. 이후에 수정한 내용은 아직 저장되지 않았어요.' : '저장되었습니다.');
    } catch (error) {
      if (editorRouteRef.current === submitted.work.id) showToast('저장 실패: ' + saveErrorMessage(error));
    } finally {
      saveLockRef.current = false;
      if (editorRouteRef.current === submitted.work.id) setSaving(false);
    }
  }

  async function uploadThumb(file: File) {
    if (!work || !user) return;
    if (file.size > MAX_THUMB_BYTES) {
      showToast('썸네일은 5MB 이하만 업로드할 수 있습니다.');
      return;
    }
    setUploading(true);
    const ext = file.name.split('.').pop() ?? 'jpg';
    const path = `${user.id}/${work.id}.${ext}`;
    const { error } = await supabase.storage.from('thumbnails').upload(path, file, { upsert: true });
    if (error) { setUploading(false); showToast('업로드 실패: ' + error.message); return; }
    const { data } = supabase.storage.from('thumbnails').getPublicUrl(path);
    patch({ thumbnail_url: `${data.publicUrl}?t=${Date.now()}` });
    setUploading(false);
  }

  async function remove() {
    if (!work) return;
    if (!await showConfirmDialog('이 작품을 삭제할까요?', '작품과 연결된 데이터가 삭제되며 되돌릴 수 없습니다.', '삭제')) return;
    const { data: deleted, error } = await supabase.from('works').delete().eq('id', work.id).select('id');
    if (error || !deleted?.length) {
      showToast('삭제 실패: ' + (error?.message ?? '작품이 삭제되지 않았습니다.'));
      return;
    }
    dirtyRef.current = false;
    if (workId) localStorage.removeItem(draftKey(workId));
    navigate('/create');
  }

  async function addStartConfig() {
    if (!work || saveLockRef.current || structureLockRef.current || startConfigs.length >= 3) return;
    structureLockRef.current = true;
    setSaving(true);
    try {
      const { data, error } = await supabase
        .from('start_configs')
        .insert({ work_id: work.id, name: '', initial_message: '', initial_context: '', keep_turns: 3, sort_order: startConfigs.length, is_default: startConfigs.length === 0 })
        .select('*').single();
      if (error) { showToast('추가 실패: ' + error.message); return; }
      if (editorRouteRef.current !== workId) return;
      if (serverBaselineRef.current) serverBaselineRef.current = { ...serverBaselineRef.current, starts: [...serverBaselineRef.current.starts, data as StartConfig] };
      setStartConfigs((cs) => [...cs, data as StartConfig]);
    } catch (error) { showToast('변경 실패: ' + saveErrorMessage(error)); }
    finally { structureLockRef.current = false; if (editorRouteRef.current === workId) setSaving(false); }
  }

  async function addKeywordBook() {
    if (!work || saveLockRef.current || structureLockRef.current) return;
    structureLockRef.current = true;
    setSaving(true);
    try {
      const { data, error } = await supabase
        .from('keyword_books')
        .insert({ work_id: work.id, name: '', keywords: [], content: '', activation_turns: 3, sort_order: keywordBooks.length })
        .select('*').single();
      if (error) { showToast('추가 실패: ' + error.message); return; }
      if (editorRouteRef.current !== workId) return;
      if (serverBaselineRef.current) serverBaselineRef.current = { ...serverBaselineRef.current, keywords: [...serverBaselineRef.current.keywords, data as KeywordBook] };
      setKeywordBooks((ks) => [...ks, data as KeywordBook]);
    } catch (error) { showToast('변경 실패: ' + saveErrorMessage(error)); }
    finally { structureLockRef.current = false; if (editorRouteRef.current === workId) setSaving(false); }
  }

  async function deleteKeywordBook(id: string) {
    if (saveLockRef.current || structureLockRef.current) return;
    if (!await showConfirmDialog('이 키워드북을 삭제할까요?', '삭제한 키워드북은 복구할 수 없습니다.', '삭제')) return;
    if (saveLockRef.current || structureLockRef.current) return;
    structureLockRef.current = true;
    setSaving(true);
    try {
      const { data: deleted, error } = await supabase.from('keyword_books').delete().eq('id', id).select('id');
      if (error || !deleted?.length) {
        showToast('삭제 실패: ' + (error?.message ?? '키워드북이 삭제되지 않았습니다.'));
        return;
      }
      if (editorRouteRef.current !== workId) return;
      if (serverBaselineRef.current) serverBaselineRef.current = { ...serverBaselineRef.current, keywords: serverBaselineRef.current.keywords.filter(value => value.id !== id) };
      setKeywordBooks((ks) => ks.filter((k) => k.id !== id));
    } catch (error) { showToast('변경 실패: ' + saveErrorMessage(error)); }
    finally { structureLockRef.current = false; if (editorRouteRef.current === workId) setSaving(false); }
  }

  async function deleteStartConfig(id: string) {
    if (saveLockRef.current || structureLockRef.current) return;
    if (!await showConfirmDialog('이 시작 설정을 삭제할까요?', '삭제한 시작 설정은 복구할 수 없습니다.', '삭제')) return;
    if (saveLockRef.current || structureLockRef.current) return;
    structureLockRef.current = true;
    setSaving(true);
    try {
      const { data: deleted, error } = await supabase.from('start_configs').delete().eq('id', id).select('id');
      if (error || !deleted?.length) {
        showToast('삭제 실패: ' + (error?.message ?? '시작 설정이 삭제되지 않았습니다.'));
        return;
      }
      if (editorRouteRef.current !== workId) return;
      if (serverBaselineRef.current) serverBaselineRef.current = { ...serverBaselineRef.current, starts: serverBaselineRef.current.starts.filter(value => value.id !== id) };
      setStartConfigs((cs) => cs.filter((c) => c.id !== id));
    } catch (error) { showToast('변경 실패: ' + saveErrorMessage(error)); }
    finally { structureLockRef.current = false; if (editorRouteRef.current === workId) setSaving(false); }
  }


  const saveActionRef = useRef(save);
  saveActionRef.current = save;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void saveActionRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (loadError) return <div className="p-6 text-center"><p className="text-amber-400">{loadError}</p><button onClick={() => navigate('/create')} className="mt-4 text-sm text-slate-400 underline">목록으로</button></div>;
  if (!work) return <p className="p-6 text-slate-400">불러오는 중…</p>;

  return (
    <div className="work-editor flex h-full flex-col" data-editor-tab={tab}>
      <div className="work-editor-header flex items-center gap-2 px-4 py-3">
        <button onClick={() => void confirmLeave().then((leave) => leave && navigate('/create'))} aria-label="제작 목록으로" className="editor-back text-sm text-slate-400"><InterfaceIcon name="back" /><span> 목록</span></button>
        <ModernPageHeading title={work.title || '제목 없는 작품'} description="작품 편집" />
        {!isCreator && (isAdmin || canManageSettings && work.visibility !== 'private') && <span className="editor-admin-badge rounded-full bg-brand/20 px-2 py-1 text-[11px] text-brand">{isAdmin ? '운영자 편집' : '서브 운영자 편집'}</span>}
        <button
          onClick={save}
          disabled={saving}
          className="ml-auto rounded-lg bg-brand px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
        >
          <InterfaceIcon name={dirty ? 'save' : 'check'} />{saving ? '저장 중…' : dirty ? '저장' : '저장됨'}
        </button>
      </div>

      {/* 탭 */}
      <div className="work-editor-tabs flex overflow-x-auto border-b border-surface2 text-sm">
        {([
          ['basic', '기본정보'],
          ['prompt', '메인 프롬프트'],
          ['stage', '시네마 모드'],
          ['start', '시작 설정'],
          ['keywords', '키워드북'],
          ['extensions', '플러그인'],
        ] as [Tab, string][]).map(([k, label]) => (
          <button
            key={k}
            aria-current={tab === k ? 'page' : undefined}
            onClick={() => setTab(k)}
            className={`flex-1 whitespace-nowrap px-2 py-2.5 text-xs ${tab === k ? 'border-b-2 border-brand text-white' : 'text-slate-400'}`}
          >
            <InterfaceIcon name={({ basic: 'settings', prompt: 'summary', stage: 'stage', start: 'chat', keywords: 'works', extensions: 'plugin' } as Record<Tab, InterfaceIconName>)[k]} />{label}
          </button>
        ))}
      </div>

      <div className="work-editor-content flex-1 overflow-y-auto p-4">
        {/* 기본정보 탭 */}
        {tab === 'basic' && (
          <div className="editor-basic flex flex-col gap-4">
            <div className="editor-cover-field">
              <label className="mb-1 block text-xs text-slate-400">썸네일 (5MB 이하)</label>
              <div className="editor-cover-controls flex items-center gap-3">
                <div className="editor-cover-image aspect-[2/3] w-20 shrink-0 overflow-hidden rounded-lg bg-surface2">
                  {work.thumbnail_url && <WorkThumbnail src={work.thumbnail_url} alt="" className="h-full w-full object-cover" />}
                </div>
                <label className="cursor-pointer rounded-lg bg-surface px-3 py-2 text-sm text-slate-200">
                  {uploading ? '업로드 중…' : '이미지 선택'}
                  <input type="file" accept="image/*" className="hidden"
                    onChange={(e) => e.target.files?.[0] && uploadThumb(e.target.files[0])} />
                </label>
              </div>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs text-slate-400">제목</label>
                <span className={`text-[11px] ${titleOver ? 'text-red-400' : 'text-slate-500'}`}>{characterCount(work.title, 30)}</span>
              </div>
              <input
                value={work.title}
                onChange={(e) => patch({ title: e.target.value })}
                className={`w-full rounded-lg bg-surface px-4 py-3 text-sm outline-none ring-1 ${titleOver ? 'ring-red-500 text-red-300' : 'ring-transparent'}`}
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs text-slate-400">{v2?'한 줄 소개':'설명'}</label>
                <span className={`text-[11px] ${descOver ? 'text-red-400' : 'text-slate-500'}`}>{characterCount(work.description, 1000)}</span>
              </div>
              <textarea
                value={work.description}
                onChange={(e) => patch({ description: e.target.value })}
                rows={v2 ? 2 : 5}
                className={`w-full resize-none rounded-lg bg-surface px-4 py-3 text-sm outline-none ring-1 ${descOver ? 'ring-red-500 text-red-300' : 'ring-transparent'}`}
              />
            </div>

            <label className="block text-xs text-slate-400">상세 소개 · HTML 및 마크다운
              <textarea rows={10} value={work.detailed_description ?? ''} onChange={e=>patch({detailed_description:e.target.value})}
                className="mt-2 block w-full rounded-xl bg-surface p-3 text-sm text-white" />
            </label>

            <section className="rounded-xl border border-surface2 p-3">
              <h3 className="mb-1 text-sm font-semibold text-white">등장인물 키 비교표</h3>
              <p className="mb-3 text-xs text-slate-400">시네마 모드에 등록된 인물 스탠딩의 키 비교표를 작품 소개 페이지의 어느 위치에 표시할지 선택합니다.</p>
              <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="등장인물 키 비교표 표시 위치">
                {([
                  ['top', '최상단', '작품 소개 위'],
                  ['bottom', '최하단', '작품 소개 아래'],
                  ['hidden', '끄기', '표시 안 함'],
                ] as const).map(([val, label, desc]) => {
                  const active = castLineupPosition === val;
                  return (
                    <button
                      key={val}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => patchCastLineupPosition(val)}
                      className={`rounded-lg border px-3 py-2.5 text-left transition-colors ${
                        active
                          ? 'border-brand bg-brand/15 text-white'
                          : 'border-surface2 bg-surface text-slate-300 hover:bg-surface2'
                      }`}
                    >
                      <p className="text-xs font-semibold">{label}</p>
                      <p className="mt-0.5 text-[11px] text-slate-400">{desc}</p>
                    </button>
                  );
                })}
              </div>
            </section>

            {user && <WorkThemeSettings userId={user.id} workId={work.id} themeId={work.default_theme_id} variant={work.default_theme_variant} onChange={(id,variant)=>patch({default_theme_id:id,default_theme_variant:variant})}/>}

            <div>
              <label className="mb-2 block text-xs text-slate-400">공개 범위</label>
              {!canChangeVisibility && <p className="mb-2 text-xs text-slate-500">서브 운영자 권한으로는 공개 범위를 변경할 수 없습니다.</p>}
              <div className="flex flex-col gap-2">
                {([
                  ['public', '전체 공개', '작품 목록에 노출, 누구나 플레이'],
                  ['unlisted', '링크 공개', '목록에 미노출, 링크 아는 사람만 플레이'],
                  ['private', '비공개', '본인만 플레이 가능'],
                ] as ['public' | 'unlisted' | 'private', string, string][]).map(([val, label, desc]) => (
                  <label key={val} className="flex cursor-pointer items-start gap-3 rounded-lg bg-surface p-3">
                    <input type="radio" name="visibility" value={val} disabled={!canChangeVisibility}
                      checked={(work.visibility ?? 'public') === val}
                      onChange={() => patch({ visibility: val })} className="mt-0.5" />
                    <div>
                      <p className="text-sm text-white">{label}</p>
                      <p className="text-xs text-slate-400">{desc}</p>
                    </div>
                  </label>
                ))}
              </div>
            </div>

            {isCreator && (
              <div className="flex flex-col gap-5">
                <div>
                  <h2 className="text-sm font-semibold text-white">공동 편집자</h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">선택한 유저는 기본 정보, 프롬프트, 시작 설정, 키워드북, 작품 전용 명령어와 플러그인을 수정할 수 있습니다. 권한 관리와 작품 삭제는 제작자만 할 수 있습니다.</p>
                </div>
                <div className="relative">
                  <label className="mb-1 block text-xs text-slate-400">유저 검색</label>
                  <input value={userQuery} onChange={(event) => setUserQuery(event.target.value)} placeholder="표시 이름을 입력하세요"
                    className="w-full rounded-lg bg-surface px-4 py-3 text-sm outline-none ring-1 ring-transparent focus:ring-brand" />
                  {(searchingUsers || userQuery.trim()) && (
                    <div className="mt-2 overflow-hidden rounded-lg border border-surface2 bg-surface">
                      {searchingUsers ? <p className="p-3 text-xs text-slate-400">검색 중…</p> : candidates.length === 0 ?
                        <p className="p-3 text-xs text-slate-500">추가할 수 있는 유저가 없습니다.</p> : candidates.map((candidate) => (
                          <button key={candidate.id} type="button" onClick={() => void grantEditor(candidate)} className="flex w-full items-center gap-3 border-b border-surface2 p-3 text-left last:border-0 hover:bg-surface2">
                            <span className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-surface2 text-xs text-slate-300">
                              {candidate.avatar_url ? <CachedImage src={candidate.avatar_url} alt="" className="h-full w-full object-cover" /> : (candidate.display_name || '?').slice(0, 1)}
                            </span>
                            <span className="text-sm text-white">{candidate.display_name || '이름 없는 유저'}</span>
                            <span className="ml-auto text-xs text-brand">추가</span>
                          </button>
                        ))}
                    </div>
                  )}
                </div>
                <div>
                  <p className="mb-2 text-xs text-slate-400">권한을 가진 유저 {editors.length}명</p>
                  {editors.length === 0 ? <div className="rounded-lg border border-dashed border-surface2 p-6 text-center text-sm text-slate-500">아직 공동 편집자가 없습니다.</div> :
                    <ul className="divide-y divide-surface2 rounded-lg bg-surface px-3">
                      {editors.map((editor) => <li key={editor.user_id} className="flex items-center gap-3 py-3">
                        <span className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-surface2 text-xs text-slate-300">{editor.avatar_url ? <CachedImage src={editor.avatar_url} alt="" className="h-full w-full object-cover" /> : (editor.display_name || '?').slice(0, 1)}</span>
                        <span className="min-w-0 flex-1 truncate text-sm text-white">{editor.display_name || '이름 없는 유저'}</span>
                        <button type="button" onClick={() => void revokeEditor(editor)} className="text-xs text-red-400">권한 회수</button>
                      </li>)}
                    </ul>}
                </div>
              </div>
            )}

            {(isCreator || isAdmin) && <button onClick={remove} className="mt-4 text-sm text-red-400">작품 삭제</button>}
          </div>
        )}

        {/* 메인 프롬프트 탭 */}
        {tab === 'prompt' && (
          <PromptPartsEditor
            colors={promptColors.data}
            work={work}
            patch={patch}
            count={characterCount}
            onSave={() => void save()}
            saving={saving}
            dirty={dirty}
          />
        )}

        {/* 시네마 모드 탭 */}
        {tab === 'stage' && (
          <StageModeEditor
            config={work.stage_config}
            onChange={stage_config => patch({ stage_config })}
          />
        )}

        {/* 시작 설정 탭 */}
        {tab === 'start' && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <p className="text-xs text-slate-400">최대 3개까지 추가 가능합니다.</p>
              <button
                onClick={addStartConfig}
                disabled={startConfigs.length >= 3}
                className="rounded-lg bg-brand px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40"
              >
                + 추가
              </button>
            </div>

            {startConfigs.length === 0 && (
              <div className={`rounded-lg border p-6 text-center text-sm ${saveAttempted ? 'border-red-500 text-red-400' : 'border-dashed border-surface2 text-slate-500'}`}>
                {saveAttempted ? '시작 설정을 1개 이상 추가해야 저장할 수 있습니다.' : '시작 설정이 없습니다.\n추가하면 채팅 시작 시 선택할 수 있습니다.'}
              </div>
            )}

            {startConfigs.map((cfg, idx) => {
              const errs = configErrors.find((e) => e.id === cfg.id);
              const nameInvalid = saveAttempted && errs?.nameError;
              const msgInvalid = saveAttempted && errs?.messageError;
              return (
                <div key={cfg.id} className="flex flex-col gap-3 rounded-xl bg-surface p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-white">설정 {idx + 1}</span>
                    <div className="flex items-center gap-3">
                      <button
                        onClick={() => setDefaultConfig(cfg.id)}
                        title={cfg.is_default ? '기본 설정' : '기본으로 설정'}
                        className={`text-base leading-none ${cfg.is_default ? 'text-brand' : 'text-slate-600'}`}
                      >
                        <InterfaceIcon name="star" filled={cfg.is_default} />
                      </button>
                      <button onClick={() => deleteStartConfig(cfg.id)} className="text-xs text-red-400">삭제</button>
                    </div>
                  </div>

                  <div>
                    <div className="mb-1 flex justify-between">
                      <label className="text-xs text-slate-400">이름 <span className="text-red-400">*</span></label>
                      <span className={`text-[11px] ${cfg.name.length > 30 ? 'text-red-400' : 'text-slate-500'}`}>{characterCount(cfg.name, 30)}</span>
                    </div>
                    <input
                      value={cfg.name}
                      onChange={(e) => patchConfig(cfg.id, { name: e.target.value })}
                      placeholder="예: 학교 복도에서 만남"
                      className={`w-full rounded-lg bg-surface2 px-3 py-2 text-sm outline-none ring-1 ${nameInvalid || cfg.name.length > 30 ? 'ring-red-500' : 'ring-transparent'}`}
                    />
                    {nameInvalid && <p className="mt-0.5 text-[11px] text-red-400">이름을 입력하세요.</p>}
                  </div>

                  <div>
                    <div className="mb-1 flex justify-between">
                      <label className="text-xs text-slate-400">시작 메시지 (AI 첫 출력, 유저에게 보임) <span className="text-red-400">*</span></label>
                      <span className={`text-[11px] ${cfg.initial_message.length > 1000 ? 'text-red-400' : 'text-slate-500'}`}>{characterCount(cfg.initial_message, 1000)}</span>
                    </div>
                    <textarea
                      value={cfg.initial_message}
                      onChange={(e) => patchConfig(cfg.id, { initial_message: e.target.value })}
                      rows={4}
                      placeholder="채팅이 시작될 때 AI가 먼저 건네는 첫 마디를 입력하세요."
                      className={`w-full resize-none rounded-lg bg-surface2 px-3 py-2 text-sm outline-none ring-1 ${msgInvalid || cfg.initial_message.length > 1000 ? 'ring-red-500' : 'ring-transparent'}`}
                    />
                    {msgInvalid && <p className="mt-0.5 text-[11px] text-red-400">시작 메시지를 입력하세요.</p>}
                  </div>

                  <div>
                    <div className="mb-1 flex justify-between">
                      <label className="text-xs text-slate-400">시작 기본 정보 (AI에게만 전달, 유저에게 숨김)</label>
                      <span className={`text-[11px] ${cfg.initial_context.length > 1000 ? 'text-red-400' : 'text-slate-500'}`}>{characterCount(cfg.initial_context, 1000)}</span>
                    </div>
                    <textarea
                      value={cfg.initial_context}
                      onChange={(e) => patchConfig(cfg.id, { initial_context: e.target.value })}
                      rows={4}
                      placeholder="현재 상황, 분위기, 등장인물의 내면 상태 등 AI만 알아야 할 초기 정보를 입력하세요."
                      className={`w-full resize-none rounded-lg bg-surface2 px-3 py-2 text-sm outline-none ring-1 ${cfg.initial_context.length > 1000 ? 'ring-red-500' : 'ring-transparent'}`}
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs text-slate-400">
                      기본 정보 유지 턴 수: {cfg.keep_turns}턴
                      <span className="ml-1 text-slate-500">(이후 휘발)</span>
                    </label>
                    <input
                      type="range" min={1} max={5} step={1}
                      value={cfg.keep_turns}
                      onChange={(e) => patchConfig(cfg.id, { keep_turns: Number(e.target.value) })}
                      className="w-full"
                    />
                    <div className="flex justify-between text-[11px] text-slate-600">
                      <span>1턴</span><span>3턴</span><span>5턴</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* 키워드북 탭 */}
        {tab === 'keywords' && (
          <div className="flex flex-col gap-4">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs text-slate-400">메시지에 키워드가 감지되면 지정한 내용을 AI 프롬프트에 자동 주입합니다.</p>
                <p className="mt-0.5 text-xs text-slate-500">동시 최대 3개 활성 · 키워드 최대 5개 · 내용 500자 이하</p>
              </div>
              <button
                onClick={addKeywordBook}
                className="ml-3 shrink-0 rounded-lg bg-brand px-3 py-1.5 text-sm font-semibold text-white"
              >
                + 추가
              </button>
            </div>

            {keywordBooks.length === 0 && (
              <div className="rounded-lg border border-dashed border-surface2 p-6 text-center text-sm text-slate-500">
                키워드북이 없습니다.<br />추가하면 특정 키워드가 입력될 때 AI에게 추가 정보를 전달할 수 있습니다.
              </div>
            )}

            {keywordBooks.map((kb, idx) => {
              const kwCount = kb.keywords.filter((k) => k.trim()).length;
              return (
                <div key={kb.id} className="flex flex-col gap-3 rounded-xl bg-surface p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-white">키워드북 {idx + 1}</span>
                    <button onClick={() => deleteKeywordBook(kb.id)} className="text-xs text-red-400">삭제</button>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs text-slate-400">이름 (메모용, 선택)</label>
                    <input
                      value={kb.name}
                      onChange={(e) => patchKeyword(kb.id, { name: e.target.value })}
                      placeholder="예: 전투 시작"
                      className="w-full rounded-lg bg-surface2 px-3 py-2 text-sm outline-none"
                    />
                  </div>

                  <div>
                    <div className="mb-1 flex justify-between">
                      <label className="text-xs text-slate-400">트리거 키워드 (엔터로 추가, 최대 5개)</label>
                      <span className={`text-[11px] ${kwCount > 5 ? 'text-red-400' : 'text-slate-500'}`}>{kwCount}/5</span>
                    </div>
                    <div className={`flex flex-wrap gap-1.5 rounded-lg bg-surface2 px-3 py-2 ring-1 ${kwCount > 5 ? 'ring-red-500' : 'ring-transparent'}`}>
                      {kb.keywords.filter((k) => k.trim()).map((kw, ki) => (
                        <span key={ki} className="flex items-center gap-1 rounded bg-surface px-2 py-0.5 text-xs text-slate-200">
                          {kw}
                          <button
                            type="button"
                            onClick={() => patchKeyword(kb.id, { keywords: kb.keywords.filter((_, i) => i !== ki) })}
                            aria-label={`${kw} 키워드 제거`}
                            className="ml-0.5 text-slate-400 hover:text-white"
                          ><InterfaceIcon name="close" /></button>
                        </span>
                      ))}
                      {kwCount < 5 && (
                        <input
                          value={kwInputs[kb.id] ?? ''}
                          onChange={(e) => setKwInputs((prev) => ({ ...prev, [kb.id]: e.target.value }))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              const val = (kwInputs[kb.id] ?? '').trim();
                              if (val && !kb.keywords.includes(val)) {
                                patchKeyword(kb.id, { keywords: [...kb.keywords, val] });
                              }
                              setKwInputs((prev) => ({ ...prev, [kb.id]: '' }));
                            }
                          }}
                          placeholder={kwCount === 0 ? '예: 전투' : '추가…'}
                          className="min-w-[80px] flex-1 bg-transparent text-sm outline-none"
                        />
                      )}
                    </div>
                  </div>

                  <div>
                    <div className="mb-1 flex justify-between">
                      <label className="text-xs text-slate-400">활성화 시 주입 내용</label>
                      <span className={`text-[11px] ${kb.content.length > 500 ? 'text-red-400' : 'text-slate-500'}`}>{characterCount(kb.content, 500)}</span>
                    </div>
                    <textarea
                      value={kb.content}
                      onChange={(e) => patchKeyword(kb.id, { content: e.target.value })}
                      rows={4}
                      placeholder="키워드가 감지됐을 때 AI에게 전달할 추가 지시문을 작성하세요."
                      className={`w-full resize-none rounded-lg bg-surface2 px-3 py-2 text-sm outline-none ring-1 ${kb.content.length > 500 ? 'ring-red-500' : 'ring-transparent'}`}
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs text-slate-400">
                      활성 유지 턴: {kb.activation_turns}턴
                      <span className="ml-1 text-slate-500">(감지 후 N턴 동안 유지)</span>
                    </label>
                    <input
                      type="range" min={1} max={5} step={1}
                      value={kb.activation_turns}
                      onChange={(e) => patchKeyword(kb.id, { activation_turns: Number(e.target.value) })}
                      className="w-full"
                    />
                    <div className="flex justify-between text-[11px] text-slate-600">
                      <span>1턴</span><span>3턴</span><span>5턴</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {tab === 'extensions' && user && (
          <section>
            <div className="mb-3 flex gap-2" aria-label="작품 전용 기능">
              {([['commands', '명령어'], ['plugins', '플러그인']] as const).map(([value, label]) => (
                <button key={value} type="button" aria-pressed={extensionTab === value}
                  onClick={() => setExtensionTab(value)}
                  className={`rounded-lg px-3 py-2 text-sm ${extensionTab === value ? 'bg-brand/15 font-semibold text-brand' : 'bg-surface text-slate-400'}`}>
                  {label}
                </button>
              ))}
            </div>
            {extensionTab === 'commands'
              ? <CommandMenu key={work.id} userId={user.id} workId={work.id} allowWorkCreate embedded />
              : <PluginMenu key={work.id} userId={user.id} workId={work.id} allowWorkCreate embedded />}
          </section>
        )}

      </div>
    </div>
  );
}
