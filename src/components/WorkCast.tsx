import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { arrangeCast, castMembers, measureCast, withCastBounds } from '@/lib/castLineup';
import {
  normalizeCastLineupPosition,
  normalizeLegacyImageLink,
  normalizeStageCharacters,
  resolveCharacterDefaultImageUrl,
  stageStandingFadeMaskStyle,
  type StageCastLineupPosition,
  type StageCharacter,
} from '@/lib/stageConfig';
import CachedImage from './CachedImage';
import './WorkCast.css';

export interface WorkCastData {
  position: StageCastLineupPosition;
  characters: StageCharacter[];
}

export function useWorkCast(workId: string | undefined, enabled = true) {
  return useQuery<WorkCastData>({
    queryKey: ['work', workId, 'cast'],
    enabled: !!workId && enabled,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.from('work_stage_configs')
        .select('characters:config->characters, cast_lineup_position:config->>cast_lineup_position, legacy_image_link:config->legacy_image_link')
        .eq('work_id', workId!)
        .abortSignal(signal)
        .maybeSingle();
      if (error) throw error;
      const position = normalizeCastLineupPosition(data?.cast_lineup_position);
      if (position === 'hidden') return { position, characters: [] };
      const legacyImageLink = normalizeLegacyImageLink(data?.legacy_image_link);
      const context = legacyImageLink ? { legacy_image_link: legacyImageLink } : undefined;
      const members = castMembers(normalizeStageCharacters(data?.characters), context);
      return {
        position,
        characters: members.map(c => ({
          ...c,
          default_image_url: resolveCharacterDefaultImageUrl(c, context),
          emotions: [],
        })),
      };
    },
  });
}

export function WorkCastSection({ characters }: { characters: StageCharacter[] }) {
  const anchor = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const target = anchor.current;
    if (!target) return;
    const root = target.closest('.app-main');
    const observer = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) { setNear(true); observer.disconnect(); }
    }, { root, rootMargin: '500px' });
    observer.observe(target);
    return () => observer.disconnect();
  }, []);
  return <div ref={anchor}>{near && characters.length > 0 && <CastLineup characters={characters} />}</div>;
}

export default function WorkCast({ workId }: { workId: string }) {
  const { data } = useWorkCast(workId);
  if (!data || data.position === 'hidden' || data.characters.length === 0) return null;
  return <WorkCastSection characters={data.characters} />;
}

export function CastLineup({ characters }: { characters: StageCharacter[] }) {
  const [snapshot, setSnapshot] = useState<{ source: StageCharacter[]; members: StageCharacter[]; loading: boolean }>();
  const members = snapshot?.source === characters ? snapshot.members : undefined;
  const [zoom, setZoom] = useState(1);
  const [edges, setEdges] = useState({ left: false, right: false });
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    // Show a provisional lineup on slow hosts, then sort once when all measurements finish.
    const timer = window.setTimeout(() => {
      setSnapshot({ source: characters, members: castMembers(characters).map(c => withCastBounds(c)), loading: true });
    }, 1200);
    measureCast(characters, controller.signal).then(result => {
      clearTimeout(timer);
      if (!controller.signal.aborted) setSnapshot({ source: characters, members: result, loading: false });
    });
    return () => { clearTimeout(timer); controller.abort(); };
  }, [characters]);
  const rows = arrangeCast(members ?? []);
  const top = Math.max(0.1, ...rows.map(r => r.peak));
  const base = Math.min(0, ...rows.map(r => r.bottom));
  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    const update = () => {
      const left = el.scrollLeft > 1;
      const right = el.scrollWidth - el.clientWidth - el.scrollLeft > 1;
      setEdges(old => old.left === left && old.right === right ? old : { left, right });
    };
    const observer = new ResizeObserver(update);
    observer.observe(el);
    observer.observe(el.firstElementChild!);
    el.addEventListener('scroll', update);
    update();
    return () => { observer.disconnect(); el.removeEventListener('scroll', update); };
  }, [members, zoom]);
  function move(direction: number) {
    const el = strip.current;
    if (el) el.scrollBy({ left: direction * el.clientWidth * 0.8, behavior: 'smooth' });
  }
  if (!members) return <p role="status" className="my-6 text-sm text-slate-400">등장인물을 불러오는 중…</p>;
  if (!rows.length) return null;
  return <section className="work-cast" aria-label="등장인물">
    <div className="cast-heading">
      <h2>등장인물</h2>
      <button type="button" aria-label="등장인물 축소" disabled={zoom <= 0.5} onClick={() => setZoom(z => z - 0.25)}><Minus /></button>
      <button type="button" aria-label="등장인물 확대" disabled={zoom >= 2} onClick={() => setZoom(z => z + 0.25)}><Plus /></button>
      {(edges.left || edges.right) && <>
        <button type="button" aria-label="이전 인물" disabled={!edges.left} onClick={() => move(-1)}><ChevronLeft /></button>
        <button type="button" aria-label="다음 인물" disabled={!edges.right} onClick={() => move(1)}><ChevronRight /></button>
      </>}
    </div>
    <div className="cast-scroll" ref={strip} tabIndex={0} role="region" aria-label="등장인물 목록">
      <div className="cast-track" style={{ fontSize: `clamp(${220*zoom}px, ${36*zoom}vw, ${360*zoom}px)` }}>
        {rows.map(({ character: c, scale, bottom }) => {
          const height = scale / (top - base);
          const width = Math.min(1.25, Math.max(0.36, height * (c.standing_bounds?.aspect ?? 0.65) * 0.88));
          const name = c.name.trim() || c.aliases.find(a => a.trim()) || c.full_name || '이름 없는 인물';
          return <figure key={c.id} style={{ width: `max(76px, ${width}em)` }}>
            <div className="cast-figure">
              <div className="cast-art">
                <CachedImage src={c.default_image_url.trim()} alt="" loading="lazy" decoding="async" draggable={false}
                  referrerPolicy="no-referrer" style={{
                    ...stageStandingFadeMaskStyle(c), height: `${height}em`,
                    top: `${(top - bottom - scale) / (top - base)}em`,
                    transform: `scaleX(${c.flip ? -1 : 1})`,
                  }} />
              </div>
            </div>
            <figcaption title={name}>{name}</figcaption>
          </figure>;
        })}
      </div>
    </div>
    {snapshot?.loading ? <p role="status" className="mt-2 text-xs text-slate-400">인물 위치를 맞추고 있어요…</p> :
      rows.some(r => !r.character.standing_bounds) &&
      <p className="mt-2 text-xs text-slate-400">일부 이미지의 투명 여백을 읽을 수 없어 표시 순서가 다를 수 있어요.</p>}
  </section>;
}
