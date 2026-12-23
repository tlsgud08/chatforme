import WorkThumbnail from '@/components/WorkThumbnail';
import InterfaceIcon from '@/components/InterfaceIcon';
import ModernPageHeading from '@/components/ModernPageHeading';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import type { Work } from '@/types/db';
import { WORK_LIST_COLUMNS, type WorkListItem } from '@/lib/works';
import ConfirmDialog from '@/components/ConfirmDialog';
import { showToast } from '@/lib/toast';

import {useV2} from "@/components/InterfaceV2";
import {fetchWorkRankings} from '@/lib/workRanking';
import {MessagesSquare,MessageCircle} from 'lucide-react';
const compact = new Intl.NumberFormat("en",{notation:"compact",maximumFractionDigits:1,maximumSignificantDigits:3});
export default function CreatePage() {
  const v2 = useV2();
  const { user, isAdmin, canManageSettings } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [menuId, setMenuId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<WorkListItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    if (!menuId) return;
    const close = (event: PointerEvent) => { if (!(event.target as Element).closest('[data-popup-menu]')) setMenuId(null); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [menuId]);

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['my-works', user?.id, isAdmin, canManageSettings],
    queryFn: async () => {
      let editableIds: string[] = [];
      if (!isAdmin) {
        const { data: permissions, error: permissionError } = await supabase
          .from('work_editors').select('work_id').eq('user_id', user!.id);
        if (permissionError) throw permissionError;
        editableIds = (permissions ?? []).map((item) => item.work_id);
      }
      let query = supabase.from('works').select(WORK_LIST_COLUMNS).order('updated_at', { ascending: false });
      if (!isAdmin) {
        const scopes = [`creator_id.eq.${user!.id}`];
        if (editableIds.length) scopes.push(`id.in.(${editableIds.join(',')})`);
        if (canManageSettings) scopes.push('visibility.in.(public,unlisted)');
        query = query.or(scopes.join(','));
      }
      const { data, error } = await query;
      if (error) throw error;
      return data as WorkListItem[];
    },
  });

  async function createWork() {
    const { data, error } = await supabase
      .from('works')
      .insert({ creator_id: user!.id, title: '새 작품', start_with_parts: true })
      .select('id')
      .single();
    if (error) {
      showToast('생성 실패: ' + error.message);
      return;
    }
    await refetch();
    navigate(`/create/${data.id}`);
  }

  async function deleteWork() {
    if (!deleteTarget) return;
    setDeleting(true);
    let deleteQuery = supabase.from('works').delete().eq('id', deleteTarget.id);
    if (!isAdmin) deleteQuery = deleteQuery.eq('creator_id', user!.id);
    const { data: deleted, error } = await deleteQuery.select('id');
    setDeleting(false);
    if (error || !deleted?.length) {
      showToast('삭제 실패: ' + (error?.message ?? '삭제 권한을 확인해주세요.'));
      return;
    }
    setDeleteTarget(null);
    setMenuId(null);
    queryClient.setQueriesData({ queryKey: ['works-list'] }, (old: unknown) =>
      Array.isArray(old) ? old.filter((item: Work) => item.id !== deleteTarget.id) : old,
    );
    await Promise.all([
      refetch(),
      queryClient.invalidateQueries({ queryKey: ['works-list'] }),
    ]);
    showToast('작품을 삭제했습니다.');
  }

  async function duplicateWork(item: WorkListItem) {
    setMenuId(null);
    const { data, error } = await supabase.rpc('duplicate_work_atomic', { target_work: item.id });
    if (error || !data) { showToast(`복제 실패: ${error?.message ?? '작품을 만들 수 없습니다.'}`); return; }
    await refetch();
    showToast('작품을 복제했습니다.');
    navigate(`/create/${data}`);
  }

  const ids=data?.map(w=>w.id) ?? [];
  const {data:stats}=useQuery({queryKey:['v2-my-stats',user?.id,ids],enabled:v2 && !!ids.length,
    queryFn:({signal})=>fetchWorkRankings(ids,signal),staleTime:60000,retry:false});
  return (
    <div className="create-page p-4">
      <ModernPageHeading title="제작" description={v2 ? (canManageSettings ? "편집 권한이 있는 작품" : "내 작품과 공동 편집 작품") : canManageSettings ? '편집 권한이 있는 작품을 관리합니다.' : '내 작품과 공동 편집 작품을 관리합니다.'} />
      <button
        onClick={createWork}
        className="create-work-button mb-4 w-full rounded-lg bg-brand py-3 font-semibold text-white"
      >
        <InterfaceIcon name="plus" /> 새 작품 만들기
      </button>

      {isLoading ? (
        <p className="text-slate-400">불러오는 중…</p>
      ) : !data || data.length === 0 ? (
        <p className="text-slate-400">수정할 수 있는 작품이 없습니다.</p>
      ) : (
        <ul className="create-work-list divide-y divide-surface2">
          {data.map((w) => (
            <li key={w.id} data-popup-menu className="relative flex items-center">
              <Link to={`/create/${w.id}`} className="flex flex-1 gap-3 py-3 active:bg-surface">
                <div className="create-work-thumb h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-surface2">
                  {w.thumbnail_url && (
                    <WorkThumbnail src={w.thumbnail_url} alt="" className="h-full w-full object-cover" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="truncate font-semibold text-white">{w.title || '(제목 없음)'}</p>
                  <p data-scope={v2 ? w.visibility : undefined} className="truncate text-xs text-slate-500">
                    {w.visibility === 'public' ? '전체 공개' : w.visibility === 'unlisted' ? '링크 공개' : '비공개'}
                    {w.creator_id !== user?.id && (isAdmin ? ' · 운영자 권한' : canManageSettings && w.visibility !== 'private' ? ' · 서브 운영자 편집' : ' · 공동 편집')}
                  </p>
                  {v2 && stats?.[w.id] && <span className="v2-count"><MessagesSquare size={14}/>{compact.format(stats[w.id].sessions)} <MessageCircle size={14}/>{compact.format(stats[w.id].messages)}</span>}
                </div>
              </Link>
              <Link to={`/works/${w.id}`} aria-label={`${w.title || '작품'} 미리보기`} className="px-3 py-3 text-slate-500 active:text-white">
                <InterfaceIcon name="external" />
              </Link>
              {(w.creator_id === user?.id || isAdmin) && <button
                type="button"
                aria-label={`${w.title || '작품'} 메뉴`}
                aria-expanded={menuId === w.id}
                onClick={() => setMenuId((id) => id === w.id ? null : w.id)}
                className="px-3 py-3 text-xl leading-none text-slate-400 active:text-white"
              >
                <InterfaceIcon name="more" />
              </button>}
              {menuId === w.id && (
                <div className="absolute right-3 top-12 z-20 w-32 overflow-hidden rounded-lg border border-surface2 bg-surface shadow-xl">
                  <button type="button" onClick={() => void duplicateWork(w)} className="w-full px-4 py-3 text-left text-sm text-slate-200 hover:bg-surface2">작품 복제</button>
                  {(w.creator_id === user?.id || isAdmin) && <button
                    type="button"
                    onClick={() => { setDeleteTarget(w); setMenuId(null); }}
                    className="w-full px-4 py-3 text-left text-sm text-red-400 active:bg-surface2"
                  >
                    작품 삭제
                  </button>}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {deleteTarget && (
        <ConfirmDialog
          title="작품을 삭제할까요?"
          description={`‘${deleteTarget.title || '제목 없음'}’ 작품과 연결된 채팅 및 설정이 모두 삭제됩니다.\n이 작업은 되돌릴 수 없습니다.`}
          busy={deleting}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => void deleteWork()}
        />
      )}
    </div>
  );
}
