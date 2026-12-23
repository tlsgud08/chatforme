import { useSearchParams } from 'react-router-dom';
import CommandMenu from '@/components/CommandMenu';
import PluginMenu from '@/components/PluginMenu';
import ThemeMenu from '@/components/ThemeMenu';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import WorkPosterCard from '@/components/WorkPosterCard';
import WorkSortDropdown from '@/components/WorkSortDropdown';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { fetchWorkList, fetchWorkCreators } from '@/lib/works';
import { fetchWorkRankings, rankWorks, workSort, loadWorkSort, saveWorkSort } from '@/lib/workRanking';
import { useWorkCredits } from '@/lib/workCredits';
import { measureOperation } from '@/lib/operationTiming';
import { showToast } from '@/lib/toast';
import { useEffect, useRef, useState } from 'react';

import {useV2, SelectionLens} from "@/components/InterfaceV2";
import {BookOpen,SquareTerminal,Puzzle,Palette, ChartNoAxesColumnIncreasing, Sparkles} from 'lucide-react';
export default function WorksPage() {
  const v2 = useV2();
  const { user, isAdmin } = useAuth();
  const [params, setParams] = useSearchParams();
  const category = params.get('category');
  const creditsEnabled = useWorkCredits();
  const [savedSort, setSavedSort] = useState(() => loadWorkSort(creditsEnabled));
  const sort = workSort(params.has('sort') ? params.get('sort') : savedSort, creditsEnabled);
  useEffect(() => { saveWorkSort(sort); setSavedSort(sort); }, [sort]);
  useEffect(() => {
    if (!creditsEnabled && params.get('sort') === 'cost') setParams(current => { const next = new URLSearchParams(current); next.delete('sort'); return next; }, { replace: true });
  }, [creditsEnabled, params, setParams]);
  const selected = category === 'commands' || category === 'plugins' || category === 'themes' ? category : 'works';
  const labels = { works: '작품', commands: '명령어', plugins: '플러그인', themes: '테마' };
  const queryClient = useQueryClient();
  const favoriteLocks = useRef(new Set<string>());
  const { data, isLoading, error } = useQuery({
    queryKey: ['works-list', { includePrivate: isAdmin }, user?.id],
    queryFn: ({ signal }) => measureOperation('works', () => fetchWorkList(isAdmin, signal)),
    enabled: selected === 'works',
    staleTime: 30_000,
  });
  const latest = data ?? [];
  const workIds = latest.map(work => work.id).sort();
  const { data: rankings, isError: rankingsError, isFetching: rankingsFetching, refetch: refetchRankings } = useQuery({
    queryKey: ['work-stat-rankings', user?.id, workIds, creditsEnabled],
    queryFn: ({ signal }) => fetchWorkRankings(workIds, signal, creditsEnabled),
    enabled: selected === 'works' && sort !== 'latest' && !!user && workIds.length > 0,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: 1,
  });
  const waitingForRankings = sort !== 'latest' && !rankings && !rankingsError;
  const ordered = sort === 'latest' || !rankings ? latest : rankWorks(latest, sort, rankings);
  const creatorIds = [...new Set(latest.map(work => work.creator_id))].sort();
  const { data: creators = {} } = useQuery({
    queryKey: ['work-creators', creatorIds],
    queryFn: ({ signal }) => fetchWorkCreators(creatorIds, signal),
    enabled: selected === 'works' && creatorIds.length > 0,
    staleTime: 30_000,
  });

  const { data: favoritedIds = [] } = useQuery({
    queryKey: ['user-favorites', user?.id],
    queryFn: async () => {
      if (!user) return [];
      const { data: favorites } = await supabase.from('work_favorites').select('work_id').eq('user_id', user.id);
      return (favorites ?? []).map((favorite: { work_id: string }) => favorite.work_id);
    },
    enabled: !!user && selected === 'works',
  });

  async function toggleFavorite(workId: string) {
    if (!user || favoriteLocks.current.has(workId)) return;
    favoriteLocks.current.add(workId);
    const isFavorite = favoritedIds.includes(workId);
    try {
      const { error } = isFavorite
        ? await supabase.from('work_favorites').delete().eq('user_id', user.id).eq('work_id', workId)
        : await supabase.from('work_favorites').insert({ user_id: user.id, work_id: workId });
      if (error) throw error;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['user-favorites', user.id] }),
        queryClient.invalidateQueries({ queryKey: ['work-fav-me', workId] }),
        queryClient.invalidateQueries({ queryKey: ['work-fav-count', workId] }),
      ]);
    } catch (error) {
      showToast('하트 변경 실패: ' + (error && typeof error === 'object' && 'message' in error ? String(error.message) : String(error)));
    } finally { favoriteLocks.current.delete(workId); }
  }

  return (
    <div className="catalog-page flex flex-col pb-4">
      <div className="catalog-heading sticky top-0 z-10 flex items-center border-b border-surface2 bg-bg px-4 py-3">
        <h1 className="font-bold text-white">{v2 && selected==='works' ? <>{sort==='latest'?<Sparkles size={17}/>:<ChartNoAxesColumnIncreasing size={17}/> }{{latest:'새로 올라온 작품',messages:'메시지 랭킹',sessions:'세션 랭킹',cost:'크레딧 랭킹'}[sort]}</>:labels[selected]}</h1>
        {selected === 'works' && <WorkSortDropdown value={sort} creditsEnabled={creditsEnabled}
          onChange={value => { setSavedSort(value); saveWorkSort(value); setParams(current => {
            const next = new URLSearchParams(current); if (value === 'latest') next.delete('sort'); else next.set('sort', value); return next;
          }, { replace: true }); }}
        />}
      </div>
      <nav aria-label="콘텐츠 종류" className="category-tabs flex gap-2 overflow-x-auto px-4 py-3">
        {v2 && <SelectionLens current={selected}/>}
        {(['works', 'commands', 'plugins', 'themes'] as const).map((value) => <button key={value} type="button"
          aria-pressed={selected === value}
          onClick={() => setParams((current) => { const next = new URLSearchParams(current); next.set('category', value); return next; })}
          className={`rounded-full border px-5 py-2 text-sm font-semibold ${selected === value ? 'border-brand bg-brand text-white' : 'border-surface2 bg-surface text-slate-400'}`}>
          {v2 && (()=>{const Icon={works:BookOpen,commands:SquareTerminal,plugins:Puzzle,themes:Palette}[value];return <Icon size={15}/>})()}{labels[value]}
        </button>)}
      </nav>
      {selected === 'commands' && <CommandMenu userId={user!.id} embedded />}
      {selected === 'plugins' && <PluginMenu userId={user!.id} embedded />}
      {selected === 'themes' && <ThemeMenu userId={user!.id} embedded />}
      {selected === 'works' && <>
        {isLoading && <p className="p-6 text-slate-400">불러오는 중…</p>}
        {error && <p className="p-6 text-amber-400">목록을 불러오지 못했습니다.</p>}
        {!isLoading && !error && latest.length === 0 && (
          <p className="p-6 text-slate-400">아직 작품이 없습니다. 제작 탭에서 만들어보세요.</p>
        )}
        {latest.length > 0 && waitingForRankings && <p role="status" className="px-4 py-2 text-xs text-slate-400">정렬 통계를 불러오는 중…</p>}
        {sort !== 'latest' && rankingsError && <p className="px-4 py-2 text-xs text-slate-400">{rankings ? '이전 통계로 표시 중입니다.' : '정렬 통계를 불러오지 못해 최신순으로 표시 중입니다.'} <button type="button" disabled={rankingsFetching} onClick={() => void refetchRankings()} className="underline disabled:opacity-50">다시 불러오기</button></p>}
        {latest.length > 0 && !waitingForRankings && (
          <div className="works-grid grid grid-cols-3 gap-x-3 gap-y-5 p-4">
            {ordered.map((work,index) => (
              <WorkPosterCard
                key={work.id}
                rank={v2 && sort!=='latest' && rankings ? index+1 : undefined}
                metric={v2 && rankings?.[work.id] && sort!=='latest' ? (sort==='cost' ? '$'+(rankings[work.id].dollars??0).toFixed(2) : Intl.NumberFormat('en',{notation:'compact'}).format(rankings[work.id][sort])) : undefined}
                work={{ ...work, creator_name: creators[work.creator_id] ?? '알 수 없음' }}
                isFavorited={favoritedIds.includes(work.id)}
                onFavoriteToggle={(workId, event) => { void event; void toggleFavorite(workId); }}
              />
            ))}
          </div>
        )}
      </>}
    </div>
  );
}
