import WorkThumbnail from '@/components/WorkThumbnail';
import InterfaceIcon from '@/components/InterfaceIcon';
import ModernPageHeading from '@/components/ModernPageHeading';
import { SelectionLens, useV2 } from '@/components/InterfaceV2';
import { FriendActivityStrip } from '@/components/Friends';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { fetchSessionConversationCounts, sessionCountsKey } from '@/lib/sessionCounts';
import { measureOperation } from '@/lib/operationTiming';
import { useAuth } from '@/hooks/useAuth';
import SessionSortDropdown from '@/components/SessionSortDropdown';
import SessionFolderPicker from '@/components/SessionFolderPicker';
import SessionFolderDialog from '@/components/SessionFolderDialog';
import { sortLibrarySessions, type SessionSort, folderPath, groupLibrarySessions, matchesSessionSearch, sessionBranchMains, sessionsInLocation, type LibrarySession, type LibraryLocation, type SessionFolder } from '@/lib/sessionLibrary';
import { inferSessionBranches } from '@/lib/branchInference';
import ConfirmDialog from '@/components/ConfirmDialog';
import { showToast } from '@/lib/toast';
import { showConfirmDialog } from '@/lib/dialog';

type SessionRow = LibrarySession;
type RoomActionTarget = { id: string; title: string; multichat?: boolean };
type ViewTab = 'active' | 'multichat' | 'archived';
type SelectMode = 'none' | 'select';

const SELECTION_TURN_LIMIT_KEY = 'inuchat.sessions.selectionTurnLimit';

function parseTurnLimit(value: string) {
  const limit = Number(value);
  return /^[0-9]+$/.test(value) && Number.isSafeInteger(limit) ? limit : null;
}

function isSessionStageActive(session: SessionRow): boolean {
  if (session.stage_mode === 'stage') return true;
  if (session.stage_mode === 'standard') return false;
  return session.works?.stage_config?.enabled === true && session.works.stage_config.default_mode === 'stage';
}

function StageModeAccentIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      aria-label="스테이지 모드"
      className="h-4 w-4 shrink-0 text-brand"
    >
      <title>스테이지 모드</title>
      <rect x="2.5" y="4" width="19" height="14.5" rx="2.75" stroke="currentColor" strokeWidth="1.75" />
      <path d="M2.5 8.5C5.2 8.2 7 6.6 7.4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M21.5 8.5C18.8 8.2 17 6.6 16.6 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <path
        d="M12 7.4L12.95 9.65L15.2 10.6L12.95 11.55L12 13.8L11.05 11.55L8.8 10.6L11.05 9.65L12 7.4Z"
        fill="currentColor"
      />
      <path d="M6.5 15.6H17.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity="0.85" />
      <path d="M9 21H15" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity="0.7" />
    </svg>
  );
}

function loadTurnLimit() {
  try {
    return String(parseTurnLimit(localStorage.getItem(SELECTION_TURN_LIMIT_KEY) ?? '') ?? 1);
  } catch {
    return '1';
  }
}

export default function SessionsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const v2 = useV2();

  const [searchParams, setSearchParams] = useSearchParams();
  const branchParam = searchParams.get('branch');
  const [selectedTab, setViewTab] = useState<ViewTab>(searchParams.get('tab') === 'multichat' ? 'multichat' : 'active');
  const viewTab = branchParam ? 'active' : selectedTab;
  const [selectMode, setSelectMode] = useState<SelectMode>('none');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [turnLimitInput, setTurnLimitInput] = useState(loadTurnLimit);
  const turnLimit = parseTurnLimit(turnLimitInput);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState<RoomActionTarget | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; title: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [location, setLocation] = useState<LibraryLocation>({ kind: 'root' });
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [folderDialog, setFolderDialog] = useState<SessionFolder | 'new' | null>(null);
  const [bookmarkBusy, setBookmarkBusy] = useState(false);
  const [folderTargets, setFolderTargets] = useState<string[] | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [sortOrder, setSortOrder] = useState<SessionSort>('latest');
  useEffect(() => {
    if (!menuId) return;
    const close = (event: PointerEvent) => { if (!(event.target as Element).closest('[data-popup-menu]')) setMenuId(null); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [menuId]);

  const { data: list = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['sessions', user?.id, 'library'],
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from('sessions')
        .select('id,title,work_id,is_archived,stage_mode,works(title,thumbnail_url),personas(name),session_branch_members(group_id,is_main,position)')
        .eq('user_id', user!.id).is('multichat_room_id', null)
        .order('updated_at', { ascending: false }).abortSignal(signal);
      if (error) throw error;

      const rows = ((data as unknown as SessionRow[]) ?? []);
      const defaultCheckWorkIds = [...new Set(
        rows.filter(r => r.stage_mode == null && r.work_id).map(r => r.work_id),
      )];
      if (defaultCheckWorkIds.length > 0) {
        try {
          const { data: stageRows } = await supabase
            .from('work_stage_configs')
            .select('work_id,config')
            .in('work_id', defaultCheckWorkIds)
            .abortSignal(signal);
          if (Array.isArray(stageRows) && stageRows.length > 0) {
            const byWork = new Map(
              stageRows.map((row: { work_id: string; config?: { enabled?: boolean; default_mode?: 'standard' | 'stage' } | null }) => [row.work_id, row.config ?? null]),
            );
            return rows.map(row => (
              row.works && byWork.has(row.work_id)
                ? { ...row, works: { ...row.works, stage_config: byWork.get(row.work_id) ?? null } }
                : row
            ));
          }
        } catch {
          // Non-fatal: still render the session list even if work_stage_configs lookup fails.
        }
      }

      return rows;
    },
    enabled: !!user && viewTab !== 'multichat',
    staleTime: 30_000,
    refetchOnMount: 'always',
  });

  const { data: folders = [], isLoading: foldersLoading, isError: foldersError, refetch: refetchFolders } = useQuery({
    queryKey: ['session-folders', user?.id],
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.from('session_folders')
        .select('id,name,parent_id,session_folder_items(session_id)').eq('user_id', user!.id)
        .order('created_at').abortSignal(signal);
      if (error) throw error;
      return (data as SessionFolder[]) ?? [];
    },
    enabled: !!user && (viewTab === 'archived' || folderTargets !== null),
    staleTime: 30_000,
    refetchOnMount: 'always',
  });
  const currentFolder = location.kind === 'custom' ? folders.find(folder => folder.id === location.id) : undefined;
  const branchMains = sessionBranchMains(list);
  const branchMain = branchParam ? branchMains.get(branchParam) : undefined;
  const currentBranchId = branchMain?.session_branch_members?.group_id;
  const searching = searchOpen && search.trim().length > 0;
  const folderList = viewTab === 'archived' && !searching && ['root', 'works', 'personas'].includes(location.kind);
  const filteredList = (viewTab === 'active' || searching ? list : sessionsInLocation(list, location, folders))
    .filter(session => !currentBranchId || session.session_branch_members?.group_id === currentBranchId)
    .filter(session => matchesSessionSearch(session, searchOpen ? search : ''));
  const groups = location.kind === 'works' || location.kind === 'personas' ? groupLibrarySessions(list, location.kind) : [];

  function navigateBranch(groupId?: string) {
    setViewTab('active');
    setSearchParams(groupId ? { branch: groupId } : {});
    setMenuId(null);
    setSearch('');
    cancelSelect();
  }

  function navigateFolder(next: LibraryLocation) {
    setLocation(next);
    setSearch('');
    cancelSelect();
  }

  async function deleteFolder(folder: SessionFolder) {
    if (!await showConfirmDialog('폴더를 삭제할까요?', `‘${folder.name}’ 폴더와 하위 폴더를 삭제합니다. 채팅방은 그대로 유지됩니다.`, '삭제')) return;
    const { data, error } = await supabase.from('session_folders').delete().eq('id', folder.id).select('id');
    if (error || !data?.length) { showToast('폴더 삭제 실패: ' + (error?.message ?? '폴더를 찾을 수 없습니다.')); return; }
    await queryClient.invalidateQueries({ queryKey: ['session-folders', user?.id] });
    navigateFolder({ kind: 'root' });
  }

  function folderRow(name: string, count: number, next: LibraryLocation) {
    const thumbnail = next.kind === 'work' ? list.find(session => session.work_id === next.id)?.works?.thumbnail_url : null;
    const icon = next.kind === 'works' ? 'works' : next.kind === 'personas' || next.kind === 'persona' ? 'my' : next.kind === 'bookmarks' ? 'bookmark' : 'folder';
    return <button key={JSON.stringify(next)} type="button" onClick={() => navigateFolder(next)} className="flex w-full items-center gap-3 border-b border-surface2 p-4 text-left active:bg-surface">
      <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-surface2 text-brand">{thumbnail ? <WorkThumbnail src={thumbnail} alt="" className="h-full w-full object-cover" /> : <InterfaceIcon name={icon} />}</span>
      <span className="min-w-0 flex-1 truncate font-semibold text-white">{name}</span>
      <span className="text-sm text-slate-400">{count}</span><InterfaceIcon name="next" />
    </button>;
  }

  const { data: turnCountMap = {}, isSuccess: countsReady, isError: countsError, refetch: refetchCounts } = useQuery({
    queryKey: sessionCountsKey(user?.id, list.map(session => session.id)),
    queryFn: ({ signal }) => measureOperation('session-counts', () => fetchSessionConversationCounts(list.map(session => session.id), signal)),
    enabled: !!user && viewTab !== 'multichat' && list.length > 0,
    staleTime: 30_000,
  });

  const sortedList = sortLibrarySessions(filteredList, turnCountMap, sortOrder);
  const visibleList = branchMain
    ? [...sortedList.filter(session => session.id === branchMain.id), ...sortedList.filter(session => session.id !== branchMain.id)]
    : sortedList;
  const showBranchEntries = viewTab === 'active' && !branchMain && !searching && selectMode === 'none';
  const displayedGroups = new Set<string>();
  const displayedList = showBranchEntries ? visibleList.flatMap(session => {
    const groupId = session.session_branch_members?.group_id;
    const main = groupId ? branchMains.get(groupId) : undefined;
    if (!groupId || !main) return [session];
    if (sortOrder !== 'latest') return session.id === main.id ? [session] : [];
    if (displayedGroups.has(groupId)) return [];
    displayedGroups.add(groupId);
    return [main];
  }) : visibleList;

  const { data: multichats, isLoading: multichatsLoading, isError: multichatsError, refetch: refetchMultichats } = useQuery({
    queryKey: ['multichats', user?.id],
    queryFn: async () => { const { data, error } = await supabase.from('multichat_rooms').select('*,works(title,thumbnail_url),multichat_members(user_id,slot)').order('updated_at',{ascending:false}); if(error) throw error; return data as unknown as Array<{id:string;host_user_id:string;title:string;status:string;current_round:number;invite_code:string;works:{title:string;thumbnail_url:string|null}|null;multichat_members:{user_id:string;slot:number}[]}>; },
    enabled: viewTab === 'multichat',
    refetchInterval: viewTab === 'multichat' ? 5000 : false,
  });

  useEffect(() => {
    if (viewTab !== 'multichat' || !user) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const changed = () => { clearTimeout(timer); timer = setTimeout(() => { void queryClient.invalidateQueries({ queryKey: ['multichats', user.id] }); }, 100); };
    const channel = supabase.channel(`multichat-list:${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'multichat_rooms' }, changed)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'multichat_members' }, changed).subscribe();
    return () => { clearTimeout(timer); void supabase.removeChannel(channel); };
  }, [viewTab, user?.id, queryClient]);

  async function deleteMultichat(room: { id: string; title: string }) {
    const confirmed = await showConfirmDialog(
      '멀티챗 방을 삭제할까요?',
      `‘${room.title}’의 게임 기록과 파티 메시지가 모두 삭제됩니다. 이 작업은 되돌릴 수 없습니다.`,
      '삭제',
    );
    if (!confirmed) return;
    const { error } = await supabase.rpc('delete_multichat', { target_room: room.id });
    if (error) { showToast('멀티챗 삭제 실패: ' + error.message); return; }
    await queryClient.invalidateQueries({ queryKey: ['multichats', user?.id] });
    showToast('멀티챗 방을 삭제했습니다.');
  }

  function enterSelectMode(mode: 'select') {
    setSelectMode(mode);
    setSelected(new Set());
  }

  function cancelSelect() {
    setSelectMode('none');
    setSelected(new Set());
  }

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  function toggleAll() {
    const ids = visibleList.map((s) => s.id);
    if (selected.size === ids.length) setSelected(new Set());
    else setSelected(new Set([...selected, ...ids]));
  }

  function updateTurnLimit(value: string) {
    setTurnLimitInput(value);
    const limit = parseTurnLimit(value);
    if (limit === null) return;
    try {
      localStorage.setItem(SELECTION_TURN_LIMIT_KEY, String(limit));
    } catch {
      // The current input still works when storage is unavailable.
    }
  }

  function selectByTurnLimit() {
    if (!countsReady || turnLimit === null) return;
    const eligible = new Set(visibleList.filter(session => turnCountMap[session.id] <= turnLimit).map(session => session.id));
    setSelected(new Set([...Array.from(selected).filter(id => eligible.has(id)), ...eligible]));
  }

  async function groupSelectedBranches() {
    if (selected.size < 2 || actionBusy || bookmarkBusy) return;
    setActionBusy(true);
    try {
      const sessionIds = [...selected];
      const comparison = sessionIds.length <= 12
        ? await supabase.rpc('compare_session_branch_histories', { session_ids: sessionIds })
        : null;
      const compared = !comparison?.error && Array.isArray(comparison?.data) && comparison.data.length === sessionIds.length;
      const origins = compared ? inferSessionBranches(comparison.data) : [];
      const { error } = origins.length > 0
        ? await supabase.rpc('group_session_branches_with_origins', { session_ids: sessionIds, origins })
        : await supabase.rpc('group_session_branches', { session_ids: sessionIds });
      if (error) { showToast('시간선으로 묶지 못했습니다: ' + error.message); return; }
      await queryClient.invalidateQueries({ queryKey: ['sessions', user?.id] });
      await queryClient.invalidateQueries({ queryKey: ['session-timeline'] });
      cancelSelect();
      showToast(origins.length > 0 ? `채팅방을 묶고 ${origins.length}개의 분기점을 연결했습니다.`
        : '선택한 채팅방을 시간선으로 묶었습니다.');
    } finally { setActionBusy(false); }
  }

  async function changeBranchMembership(sessionId: string, operation: 'promote' | 'exclude') {
    if (!currentBranchId || actionBusy) return;
    setMenuId(null);
    setActionBusy(true);
    try {
      const { error } = await supabase.rpc('mutate_session_branch_group', {
        target_group: currentBranchId, target_session: sessionId, operation,
      });
      if (error) { showToast('시간선 목록을 변경하지 못했습니다: ' + error.message); return; }
      await queryClient.invalidateQueries({ queryKey: ['sessions', user?.id] });
      showToast(operation === 'promote' ? '메인 채팅방으로 지정했습니다.' : '시간선에서 제외했습니다.');
    } finally { setActionBusy(false); }
  }

  async function toggleBookmark(session: SessionRow) {
    const { data, error } = await supabase.from('sessions').update({ is_archived: !session.is_archived }).eq('id', session.id).select('id');
    if (error || !data?.length) { showToast('북마크 변경 실패: ' + (error?.message ?? '채팅방을 찾을 수 없습니다.')); return; }
    await queryClient.invalidateQueries({ queryKey: ['sessions', user?.id] });
  }

  async function confirmArchive() {
    if (selected.size === 0 || bookmarkBusy) return;
    const ids = [...selected];
    const newVal = !(viewTab === 'archived' && location.kind === 'bookmarks');
    setBookmarkBusy(true);
    try {
      const { data, error } = await supabase.from('sessions').update({ is_archived: newVal }).in('id', ids).select('id');
      if (error || data?.length !== ids.length) { showToast('북마크 변경 실패: ' + (error?.message ?? '일부 채팅방을 찾을 수 없습니다.')); return; }
      await queryClient.invalidateQueries({ queryKey: ['sessions', user?.id] });
      cancelSelect();
    } finally { setBookmarkBusy(false); }
  }

  async function confirmDelete() {
    if (selected.size === 0 || actionBusy) return;
    const ids = [...selected];
    if (!await showConfirmDialog('채팅방을 삭제할까요?', `${ids.length}개 채팅방의 모든 대화가 영구적으로 삭제됩니다. 이 작업은 되돌릴 수 없습니다.`, '삭제')) return;
    setActionBusy(true);
    const { data: deleted, error } = await supabase.from('sessions').delete().in('id', ids).select('id');
    setActionBusy(false);
    if (error || deleted?.length !== ids.length) { showToast('삭제 실패: ' + (error?.message ?? '일부 채팅방이 삭제되지 않았습니다.')); return; }
    queryClient.invalidateQueries({ queryKey: ['sessions', user?.id] });
    void queryClient.invalidateQueries({ queryKey: ['session-folders', user?.id] });
    cancelSelect();
    showToast(`${ids.length}개 채팅방과 연결 데이터를 삭제했습니다.`);
  }

  function openRename(target: RoomActionTarget) {
    setMenuId(null);
    setRenameTarget(target);
    setRenameValue(target.title);
  }

  async function saveRename() {
    if (!renameTarget || !renameValue.trim()) return;
    const title = renameValue.trim().slice(0, 60);
    const { error } = renameTarget.multichat
      ? await supabase.rpc('rename_multichat', { target_room: renameTarget.id, new_title: title })
      : await supabase.from('sessions').update({ title, updated_at: new Date().toISOString() }).eq('id', renameTarget.id);
    if (error) { showToast('이름 변경 실패: ' + error.message); return; }
    await queryClient.invalidateQueries({ queryKey: [renameTarget.multichat ? 'multichats' : 'sessions', user?.id] });
    setRenameTarget(null);
  }

  async function deleteOne() {
    if (!deleteTarget) return;
    setDeleting(true);
    const { data: deleted, error } = await supabase.from('sessions').delete().eq('id', deleteTarget.id).select('id');
    if (error || !deleted?.length) { setDeleting(false); showToast('삭제 실패: ' + (error?.message ?? '채팅방이 삭제되지 않았습니다.')); return; }
    await queryClient.invalidateQueries({ queryKey: ['sessions', user?.id] });
    void queryClient.invalidateQueries({ queryKey: ['session-folders', user?.id] });
    setDeleting(false);
    setDeleteTarget(null);
    showToast('채팅방을 삭제했습니다.');
  }

  function rowMenu(target: RoomActionTarget, canDelete = true, branchMember = false) {
    return (
      <div data-popup-menu className="relative pr-2">
        <button
          type="button"
          aria-label={`${target.title} 메뉴`}
          aria-expanded={menuId === target.id}
          onClick={() => setMenuId((id) => id === target.id ? null : target.id)}
          className="px-3 py-3 text-xl leading-none text-slate-400 active:text-white"
        >
          <InterfaceIcon name="more" />
        </button>
        {menuId === target.id && (
          <div className={`absolute right-2 top-11 z-20 ${branchMember ? 'w-40' : 'w-32'} overflow-hidden rounded-lg border border-surface2 bg-surface shadow-xl`}>
            <button type="button" onClick={() => openRename(target)} className="w-full px-4 py-3 text-left text-sm text-slate-200 active:bg-surface2">이름 바꾸기</button>
            {!target.multichat && <button type="button" onClick={() => { setMenuId(null); setFolderTargets([target.id]); }} className="w-full px-4 py-3 text-left text-sm text-slate-200 active:bg-surface2">폴더에 추가</button>}
            {!target.multichat && <button type="button" onClick={() => { setMenuId(null); const session = list.find(item => item.id === target.id); if (session) void toggleBookmark(session); }} className="w-full px-4 py-3 text-left text-sm text-slate-200 active:bg-surface2">{list.find(item => item.id === target.id)?.is_archived ? '북마크 해제' : '북마크'}</button>}
            {branchMember && <>
              <button type="button" disabled={actionBusy} onClick={() => void changeBranchMembership(target.id, 'promote')} className="w-full px-4 py-3 text-left text-sm text-slate-200 active:bg-surface2">메인으로 지정</button>
              <button type="button" disabled={actionBusy} onClick={() => void changeBranchMembership(target.id, 'exclude')} className="w-full px-4 py-3 text-left text-sm text-slate-200 active:bg-surface2">시간선 제외</button>
            </>}
            {canDelete && <button type="button" onClick={() => { setMenuId(null); if (target.multichat) void deleteMultichat(target); else setDeleteTarget(target); }} className="w-full px-4 py-3 text-left text-sm text-red-400 active:bg-surface2">삭제</button>}
          </div>
        )}
      </div>
    );
  }

  function dialogs() {
    return (
      <>
        {renameTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-5" role="dialog" aria-modal="true" aria-labelledby="rename-title">
            <form onSubmit={(event) => { event.preventDefault(); void saveRename(); }} className="w-full max-w-sm rounded-2xl bg-surface p-5 shadow-2xl">
              <h2 id="rename-title" className="font-bold text-white">채팅방 이름 바꾸기</h2>
              <input autoFocus maxLength={60} value={renameValue} onChange={(event) => setRenameValue(event.target.value)} className="mt-4 w-full rounded-lg bg-surface2 px-4 py-3 text-sm text-white outline-none ring-1 ring-transparent focus:ring-brand" />
              <div className="mt-4 flex gap-2">
                <button type="button" onClick={() => setRenameTarget(null)} className="flex-1 rounded-lg bg-surface2 py-2.5 text-sm text-slate-300">취소</button>
                <button type="submit" disabled={!renameValue.trim()} className="flex-1 rounded-lg bg-brand py-2.5 text-sm font-semibold text-white disabled:opacity-40">저장</button>
              </div>
            </form>
          </div>
        )}
        {deleteTarget && (
          <ConfirmDialog
            title="채팅방을 삭제할까요?"
            description={`‘${deleteTarget.title}’의 모든 대화가 영구적으로 삭제됩니다.\n이 작업은 되돌릴 수 없습니다.`}
            busy={deleting}
            onCancel={() => setDeleteTarget(null)}
            onConfirm={() => void deleteOne()}
          />
        )}
      </>
    );
  }

  const allSelected = visibleList.length > 0 && visibleList.every(session => selected.has(session.id));
  const canGroupBranches = viewTab === 'active' && !currentBranchId;
  const firstSelectedId = canGroupBranches ? selected.values().next().value : undefined;

  return (
    <div className="sessions-page flex flex-col h-full">
      <ModernPageHeading title="채팅방" />
      <FriendActivityStrip />
      {/* 상단 탭 + 버튼 영역 */}
      {selectMode === 'none' ? (
        <div className="sessions-tabs flex flex-wrap items-center border-b border-surface2">
          {!v2 && <SelectionLens current={viewTab} flat />}
          <button
            aria-pressed={viewTab === 'active'}
            onClick={() => { setViewTab('active'); if (branchParam) navigateBranch(); else cancelSelect(); }}
            className={`flex-1 py-2.5 text-sm ${viewTab === 'active' ? 'border-b-2 border-brand text-white' : 'text-slate-400'}`}
          >
            활성
          </button>
          <button
            aria-pressed={viewTab === 'archived'}
            onClick={() => { setViewTab('archived'); if (branchParam) setSearchParams({}); navigateFolder({ kind: 'root' }); }}
            className={`flex-1 py-2.5 text-sm ${viewTab === 'archived' ? 'border-b-2 border-brand text-white' : 'text-slate-400'}`}
          >
            보관함
          </button>
          <button
            aria-pressed={viewTab === 'multichat'}
            onClick={() => { setViewTab('multichat'); if (branchParam) setSearchParams({}); cancelSelect(); }}
            className={`flex-1 py-2.5 text-sm ${viewTab === 'multichat' ? 'border-b-2 border-brand text-white' : 'text-slate-400'}`}
          >
            멀티챗
          </button>
          {viewTab !== 'multichat' && <div className="session-list-actions ml-auto flex shrink-0 items-center gap-1 px-2">
            <SessionSortDropdown value={sortOrder} onChange={value => { setSortOrder(value); cancelSelect(); }} />
            <button disabled={folderList || isLoading || isError || visibleList.length === 0} onClick={() => enterSelectMode('select')} className="rounded-lg bg-surface px-2 py-1 text-xs text-slate-300 disabled:opacity-40">선택</button>
            <button type="button" aria-label="채팅방 검색" aria-expanded={searchOpen} onClick={() => { setSearchOpen(!searchOpen); setSearch(''); cancelSelect(); }} className="p-1.5 text-slate-300"><InterfaceIcon name="search" /></button>
          </div>}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-surface2 px-4 py-2.5">
          <button onClick={toggleAll} className="text-sm text-slate-300">
            {allSelected ? '전체 해제' : '전체 선택'}
          </button>
          <span className="flex-1 text-center text-sm text-slate-400">{selected.size}개 선택됨</span>
          {selectMode === 'select' && (
            <button
              onClick={confirmArchive}
              disabled={selected.size === 0 || bookmarkBusy || actionBusy}
              className="rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
            >
              {viewTab === 'archived' && location.kind === 'bookmarks' ? '북마크 해제' : '북마크하기'}
            </button>
          )}
          {selectMode === 'select' && (
            <button
              onClick={confirmDelete}
              disabled={selected.size === 0 || actionBusy}
              className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
            >
              삭제하기
            </button>
          )}
          <button type="button" disabled={selected.size === 0 || actionBusy || bookmarkBusy} onClick={() => setFolderTargets([...selected])} className="rounded-lg bg-surface px-3 py-1.5 text-sm text-slate-300 disabled:opacity-40">폴더에 추가</button>
          {canGroupBranches && <button type="button" disabled={selected.size < 2 || actionBusy || bookmarkBusy} onClick={groupSelectedBranches} className="rounded-lg bg-surface px-3 py-1.5 text-sm text-slate-300 disabled:opacity-40">시간선 묶기</button>}
          <button disabled={actionBusy || bookmarkBusy} onClick={cancelSelect} className="text-sm text-slate-500">
            취소
          </button>
          {selectMode === 'select' && (
            <form
              className="flex basis-full items-center gap-2"
              onSubmit={(event) => { event.preventDefault(); selectByTurnLimit(); }}
            >
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]+"
                value={turnLimitInput}
                onChange={(event) => updateTurnLimit(event.target.value)}
                aria-label="선택 기준 턴 수"
                className="w-16 rounded-lg border border-surface2 bg-surface px-2 py-2 text-center text-base text-white focus:border-brand focus:outline-none"
              />
              <button
                type="submit"
                disabled={turnLimit === null || !countsReady || list.length === 0}
                className="rounded-lg bg-surface px-3 py-2 text-sm text-slate-300 hover:bg-surface2 disabled:opacity-40"
              >
                {turnLimit ?? ''}턴 이하 선택
              </button>
            </form>
          )}
        </div>
      )}

      {branchMain && <div className="flex items-center gap-2 border-b border-surface2 px-4 py-3">
        <button type="button" onClick={() => navigateBranch()} aria-label="활성 채팅방 목록으로" className="shrink-0 p-1 text-slate-400"><InterfaceIcon name="back" /></button>
        <h2 className="min-w-0 truncate text-sm font-semibold text-white">{branchMain.title || branchMain.works?.title || '채팅방'}</h2>
      </div>}
      {searchOpen && viewTab !== 'multichat' && <div className="flex items-center gap-2 border-b border-surface2 px-4 py-3">
        <InterfaceIcon name="search" /><input autoFocus type="search" aria-label="채팅방·페르소나 이름 검색" placeholder="채팅방·페르소나 이름 검색" value={search} onChange={event => { setSearch(event.target.value); cancelSelect(); }} className="min-w-0 flex-1 rounded-lg bg-surface px-3 py-2 text-base text-white outline-none focus:ring-1 focus:ring-brand" />
        <button type="button" aria-label="검색 닫기" onClick={() => { setSearchOpen(false); setSearch(''); cancelSelect(); }} className="p-2 text-slate-400"><InterfaceIcon name="close" /></button>
      </div>}
      {viewTab === 'archived' && <div className="flex flex-wrap items-center gap-2 border-b border-surface2 px-4 py-3">
        <button type="button" onClick={() => navigateFolder({ kind: 'root' })} className="text-sm text-slate-400">보관함</button>
        {currentFolder && folderPath(currentFolder, folders).slice(0, -1).map(parent => <span key={parent.id} className="flex items-center gap-2"><InterfaceIcon name="next" /><button type="button" onClick={() => navigateFolder({ kind: 'custom', id: parent.id, name: parent.name })} className="text-sm text-slate-400">{parent.name}</button></span>)}
        {location.kind !== 'root' && <><InterfaceIcon name="next" />
          {(location.kind === 'work' || location.kind === 'persona') && <><button type="button" onClick={() => navigateFolder({ kind: location.kind === 'work' ? 'works' : 'personas' })} className="text-sm text-slate-400">{location.kind === 'work' ? '작품별 보기' : '페르소나별 보기'}</button><InterfaceIcon name="next" /></>}
          <span className="min-w-0 truncate text-sm text-white">{'name' in location ? currentFolder?.name ?? location.name : location.kind === 'works' ? '작품별 보기' : location.kind === 'personas' ? '페르소나별 보기' : '북마크'}</span>
        </>}
        <div className="ml-auto flex items-center gap-2">
          {currentFolder && <><button type="button" disabled={isLoading || isError} onClick={() => setFolderDialog('new')} className="rounded-lg bg-surface px-3 py-2 text-sm text-slate-300 disabled:opacity-40">추가</button><button type="button" aria-label="폴더 삭제" onClick={() => void deleteFolder(currentFolder)} className="p-2 text-red-400"><InterfaceIcon name="delete" /></button></>}
          {location.kind === 'root' && <button type="button" disabled={isLoading || isError || foldersLoading || foldersError} onClick={() => setFolderDialog('new')} className="flex items-center gap-1 rounded-lg bg-surface px-3 py-2 text-sm text-slate-300 disabled:opacity-40"><InterfaceIcon name="plus" />폴더</button>}
        </div>
      </div>}
      <div className="flex-1 overflow-y-auto">
        {viewTab === 'multichat' && <div className="p-4">
          <Link to="/multichat/new" className="block rounded-lg bg-brand py-3 text-center text-sm font-semibold text-white">+ 멀티챗 만들기</Link>
          {multichatsLoading && <p className="py-6 text-slate-400">불러오는 중…</p>}
          {multichatsError && <p role="alert" className="py-5 text-sm text-slate-400">방 목록을 불러오지 못했습니다. <button onClick={() => void refetchMultichats()} className="underline">다시 시도</button></p>}
          {(['lobby', 'active'] as const).map(status => <section key={status} className="mt-6">
            <h2 className="text-sm font-semibold text-white">{status === 'lobby' ? '시작 전' : '진행 중'} <span className="ml-1 text-xs text-slate-500">{multichats?.filter(room => status === 'lobby' ? room.status === 'lobby' : room.status !== 'lobby').length ?? 0}</span></h2>
            <ul className="session-list -mx-4 mt-2 divide-y divide-surface2">{multichats?.filter(room => status === 'lobby' ? room.status === 'lobby' : room.status !== 'lobby').map(room => {
              const joined = room.multichat_members.some(member => member.user_id === user?.id);
              return <li key={room.id} className="flex items-center">
                <Link to={`/multichat/${room.id}`} className="flex min-w-0 flex-1 items-center gap-3 p-4 active:bg-surface">
                  <div className="session-list-thumb h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-surface2">{room.works?.thumbnail_url && <WorkThumbnail src={room.works.thumbnail_url} alt="" className="h-full w-full object-cover" />}</div>
                  <div className="min-w-0 flex-1"><p className="truncate font-semibold text-white">{room.title}</p><p className="mt-1 truncate text-xs text-slate-500">{room.works?.title}</p><p className="mt-1 text-xs text-slate-500">{room.multichat_members.length}/2명 · {room.status === 'lobby' ? '참여자 모집 중' : `${Math.max(0, room.current_round - 1)}턴`}</p></div>
                </Link>
                {joined && rowMenu({ id: room.id, title: room.title, multichat: true }, room.host_user_id === user?.id)}
              </li>;
            })}</ul>
            {!multichatsLoading && !multichatsError && !multichats?.some(room => status === 'lobby' ? room.status === 'lobby' : room.status !== 'lobby') && <p className="py-5 text-xs text-slate-500">{status === 'lobby' ? '시작 전인 방이 없어요.' : '진행 중인 방이 없어요.'}</p>}
          </section>)}
        </div>}
        {viewTab !== 'multichat' && <>
        {isLoading && <p className="p-6 text-slate-400">불러오는 중…</p>}
        {isError && <p role="alert" className="p-6 text-amber-400">채팅방 목록을 불러오지 못했습니다. <button type="button" onClick={() => void refetch()} className="underline">다시 불러오기</button></p>}
        {countsError && list.length > 0 && <p className="px-4 py-2 text-xs text-slate-400">대화 수를 불러오지 못했습니다. <button type="button" onClick={() => void refetchCounts()} className="underline">다시 불러오기</button></p>}
        {!isLoading && !isError && !folderList && visibleList.length === 0 && (
          <p className="p-6 text-slate-400">
            {searching ? '검색 결과가 없습니다.' : viewTab === 'archived' ? '이 폴더에 채팅방이 없습니다.' : '아직 플레이한 채팅방이 없습니다.'}
          </p>
        )}
        {viewTab === 'archived' && foldersLoading && <p className="p-4 text-sm text-slate-400">폴더를 불러오는 중…</p>}
        {viewTab === 'archived' && foldersError && <p role="alert" className="p-4 text-sm text-amber-400">폴더를 불러오지 못했습니다. <button type="button" onClick={() => void refetchFolders()} className="underline">다시 불러오기</button></p>}
        {folderList && !isLoading && !isError && <nav aria-label="보관함 폴더">
          {location.kind === 'root' && <>
            {folderRow('작품별 보기', groupLibrarySessions(list, 'works').length, { kind: 'works' })}
            {folderRow('페르소나별 보기', groupLibrarySessions(list, 'personas').length, { kind: 'personas' })}
            {folderRow('북마크', list.filter(session => session.is_archived).length, { kind: 'bookmarks' })}
            {folders.filter(folder => !folder.parent_id).map(folder => folderRow(folder.name, sessionsInLocation(list, { kind: 'custom', id: folder.id, name: folder.name }, folders).length, { kind: 'custom', id: folder.id, name: folder.name }))}
          </>}
          {groups.map(group => folderRow(group.name, group.count, { kind: location.kind === 'works' ? 'work' : 'persona', id: group.id, name: group.name }))}
          {location.kind !== 'root' && groups.length === 0 && <p className="p-6 text-sm text-slate-400">표시할 폴더가 없습니다.</p>}
        </nav>}
        {viewTab === 'archived' && location.kind === 'custom' && !searching && <nav aria-label="하위 폴더">{folders.filter(folder => folder.parent_id === location.id).map(folder => folderRow(folder.name, sessionsInLocation(list, { kind: 'custom', id: folder.id, name: folder.name }, folders).length, { kind: 'custom', id: folder.id, name: folder.name }))}</nav>}
        <ul className="session-list divide-y divide-surface2">
          {displayedList.map(s => {
            const title = s.title || s.works?.title || '채팅방';
            const groupId = s.session_branch_members?.group_id;
            const opensBranch = showBranchEntries && groupId && branchMains.has(groupId);
            const isMain = s.id === branchMain?.id || s.id === firstSelectedId;
            const rowClass = 'flex min-w-0 flex-1 items-center gap-3 p-4 active:bg-surface';
            const thumbnail = <div className="session-list-thumb h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-surface2">
              {s.works?.thumbnail_url && (
                <WorkThumbnail src={s.works.thumbnail_url} alt="" className="h-full w-full object-cover" />
              )}
            </div>;
            const stageEnabled = isSessionStageActive(s);
            const details = <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 font-semibold text-white">
                {s.is_archived && <span className="inline-flex shrink-0 text-brand" title="북마크"><InterfaceIcon name="bookmark" filled /></span>}
                <span className="truncate">{title}</span>
                {stageEnabled && <span className="inline-flex shrink-0 items-center" title="스테이지 모드"><StageModeAccentIcon /></span>}
                {isMain && <span className="shrink-0 text-xs text-brand">메인</span>}
              </p>
              <p className="flex min-w-0 items-center gap-1 text-xs text-slate-500">
                <span className="shrink-0">{turnCountMap[s.id] ?? (countsError ? '—' : '…')}턴</span>
                <span aria-hidden="true" className="shrink-0">|</span>
                <span className="truncate" title={s.personas?.name.trim() || '없음'}>
                  {s.personas?.name.trim() || '없음'}
                </span>
              </p>
            </div>;
            return <li key={s.id} className="flex items-center">
              {selectMode !== 'none' && (
                <button
                  type="button"
                  aria-label={`${title} 선택`}
                  aria-pressed={selected.has(s.id)}
                  onClick={() => toggleSelect(s.id)}
                  className="flex h-full items-center pl-4 pr-2"
                >
                  <span className={`flex h-5 w-5 items-center justify-center rounded-full border-2 text-xs ${
                    selected.has(s.id)
                      ? 'border-brand bg-brand text-white'
                      : 'border-slate-600 bg-transparent'
                  }`}>
                    {selected.has(s.id) && '✓'}
                  </span>
                </button>
              )}
              {opensBranch ? (
                <div className="session-branch-entry flex min-w-0 flex-1 items-stretch gap-3 pl-4">
                  <Link to={`/chat/${s.id}`} aria-label={`${title} 바로 열기`} className="shrink-0 self-center">{thumbnail}</Link>
                  <button type="button" aria-label={`${title} 분기 목록 열기`} onClick={() => navigateBranch(groupId)} className="flex min-w-0 flex-1 items-center gap-3 py-4 text-left active:bg-surface">
                    {details}
                    <span aria-hidden="true" className="px-5 py-3 text-slate-400"><InterfaceIcon name="next" /></span>
                  </button>
                </div>
              ) : (
                <>
                  <Link
                    to={selectMode !== 'none' ? '#' : `/chat/${s.id}`}
                    state={currentBranchId ? { branchGroupId: currentBranchId } : undefined}
                    onClick={selectMode !== 'none' ? (e) => { e.preventDefault(); toggleSelect(s.id); } : undefined}
                    className={rowClass}
                  >
                    {thumbnail}
                    {details}
                  </Link>
                  {selectMode === 'none' && rowMenu({ id: s.id, title }, true, !!branchMain && !isMain)}
                </>
              )}
            </li>;
          })}
        </ul>
        </>}
      </div>
      {folderDialog && user && <SessionFolderDialog key={folderDialog === 'new' ? 'new' : folderDialog.id} parentId={currentFolder?.id ?? null} userId={user.id} onClose={() => setFolderDialog(null)} onSaved={async () => { await queryClient.invalidateQueries({ queryKey: ['session-folders', user.id] }); }} />}
      {folderTargets && <SessionFolderPicker folders={folders} sessionIds={folderTargets} loading={foldersLoading} failed={foldersError} onRetry={() => void refetchFolders()} onClose={() => setFolderTargets(null)} onSaved={async () => { await queryClient.invalidateQueries({ queryKey: ['session-folders', user?.id] }); cancelSelect(); }} />}
      {dialogs()}
    </div>
  );
}
