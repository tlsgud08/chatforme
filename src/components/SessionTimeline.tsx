import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { buildTimeline, centerTimeline, sideTimeline, timelinePointKey, timelineRows, type SessionTimelineData, type TimelinePoint } from '@/lib/sessionTimeline';
import { loadTimelineLayout, subscribeInterfaceDesign } from '@/lib/interfacePreference';
import './SessionTimeline.css';

type Selection = { kind: 'line'; id: string } | { kind: 'point'; id: string; turn: number | null };
interface Props {
  sessionId: string;
  onNavigate: (sessionId: string, turn?: number, groupId?: string | null) => void;
}

export default function SessionTimeline({ sessionId, onNavigate }: Props) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['session-timeline', sessionId],
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc('get_session_timeline', { target_session: sessionId }, { get: true }).abortSignal(signal);
      if (error) throw error;
      if (!Array.isArray(data?.rooms) || !Array.isArray(data?.notes)) throw new Error('시간선을 불러오지 못했습니다.');
      return data as SessionTimelineData;
    },
    refetchOnMount: 'always',
    refetchInterval: 5000,
  });
  const data = query.data;
  const model = useMemo(() => data ? buildTimeline(data) : null, [data]);
  const layout = useSyncExternalStore(subscribeInterfaceDesign, loadTimelineLayout, () => 'side' as const);
  const rows = useMemo(() => model ? timelineRows(model.points) : null, [model]);
  const lanes = useMemo(() => {
    if (!model) return null;
    return layout === 'center' ? centerTimeline(model.points, model.parents) : sideTimeline(model.points, model.parents);
  }, [layout, model]);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [editor, setEditor] = useState<{ id: string; turn: string; note: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [error, setError] = useState('');
  const graph = useRef<HTMLDivElement>(null);
  const [coordinates, setCoordinates] = useState<Record<string, { x: number; y: number }>>({});

  useLayoutEffect(() => {
    const element = graph.current;
    if (!element || !model) return;
    function measure() {
      if (!element) return;
      const bounds = element.getBoundingClientRect();
      const markers = [...element.querySelectorAll<HTMLElement>('[data-timeline-dot]')];
      const next = Object.fromEntries(markers.map(marker => {
        const rect = marker.getBoundingClientRect();
        const y = rect.top + rect.height / 2 - bounds.top;
        const x = rect.left + rect.width / 2 - bounds.left;
        return [marker.dataset.timelineDot!, { x, y }];
      }));
      setCoordinates(previous => Object.keys(next).length === Object.keys(previous).length
        && Object.entries(next).every(([key, point]) => previous[key]?.x === point.x && previous[key]?.y === point.y)
        ? previous : next);
    }
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    for (const row of element.querySelectorAll('.inu-timeline-point')) observer.observe(row);
    return () => observer.disconnect();
  }, [lanes]);

  const currentRoom = data?.rooms.find(room => room.id === sessionId);
  const selectedRoom = data?.rooms.find(room => room.id === selection?.id);
  const selectedPoint = selection?.kind === 'point'
    ? model?.points.find(point => point.roomId === selection.id && point.turn === selection.turn)
    : undefined;
  const selectedTurn = selectedPoint?.turn;
  const opensOtherSession = selectedPoint?.end && selectedRoom?.id !== sessionId;
  const singleTimeline = data?.rooms.length === 1 && currentRoom?.last_turn != null;

  function toggle(next: Selection) {
    const same = selection?.id === next.id && selection.kind === next.kind
      && (next.kind === 'line' || (selection.kind === 'point' && selection.turn === next.turn));
    setSelection(same ? null : next);
    setEditor(null);
    setError('');
  }

  function openEditor(id: string, turn: number) {
    setEditor({ id, turn: String(turn), note: data?.notes.find(note => note.session_id === id && note.turn_index === turn)?.content ?? '' });
    setError('');
  }

  async function saveNote(event: FormEvent) {
    event.preventDefault();
    if (!editor || savingRef.current || !editor.turn.trim() || !editor.note.trim()) return;
    const turn = Number(editor.turn);
    if (!Number.isSafeInteger(turn) || turn < 0) return;
    savingRef.current = true;
    setSaving(true);
    setError('');
    try {
      const { error: failure } = await supabase.rpc('save_session_timeline_note', {
        target_session: editor.id, target_turn: turn, note_text: editor.note,
      });
      if (failure) throw failure;
      await client.invalidateQueries({ queryKey: ['session-timeline'] });
      setSelection({ kind: 'point', id: editor.id, turn });
      setEditor(null);
    } catch (failure) {
      setError(failure && typeof failure === 'object' && 'message' in failure
        ? String(failure.message) : '메모를 저장하지 못했습니다.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  function renderRoute(room: SessionTimelineData['rooms'][number]) {
    const points = model?.points.filter(point => point.roomId === room.id) ?? [];
    const position = (turn: number | null) => coordinates[timelinePointKey(room.id, turn)];
    const end = position(room.last_turn);
    const first = points.length ? position(points[0].turn) : undefined;
    if (!first || !end) return null;
    const parent = model?.parents.get(room.id);
    const start = parent
      ? coordinates[timelinePointKey(parent.id, parent.turn)]
      : { x: first.x, y: room.last_turn === null ? first.y : Math.max(6, first.y - (singleTimeline ? 54 : 19)) };
    if (!start) return null;
    const bend = Math.max(0, Math.min(16, first.y - start.y, end.y - start.y));
    const joint = start.x === first.x ? `M${first.x} ${start.y}` :
      `M${start.x} ${start.y} C${start.x} ${start.y + bend * .72} ${first.x} ${start.y + bend * .25} ${first.x} ${start.y + bend}`;
    const earlier = first.y < start.y + bend ? ` M${first.x} ${first.y} V${start.y + bend}` : '';
    const rail = `${joint} V${end.y}${earlier}`;
    const hasMain = model?.mainThrough.has(room.id) ?? false;
    const mainPoint = hasMain ? position(model?.mainThrough.get(room.id) ?? null) : undefined;
    const selected = selection?.kind === 'line' && selection.id === room.id;
    const activate = () => toggle({ kind: 'line', id: room.id });
    return <g key={room.id} className="inu-timeline-route" data-selected={selected}>
      <path className="inu-timeline-rail" d={rail} />
      {mainPoint && <path className="inu-timeline-main" d={`${joint} V${mainPoint.y}`} />}
      {!parent && room.last_turn !== null && <circle className="inu-timeline-start" data-main={hasMain}
        cx={start.x} cy={start.y} r={5} aria-hidden="true" />}
      <path className="inu-timeline-route-target" d={rail} role="button" tabIndex={0} aria-label={`${room.title || '채팅방'} 시간선`}
        aria-pressed={selected} onClick={activate} onKeyDown={event => {
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); activate(); }
        }} />
    </g>;
  }

  function isMainPoint(point: TimelinePoint) {
    return (model?.mainThrough.has(point.roomId) ?? false)
      && (point.turn === null || point.turn <= (model?.mainThrough.get(point.roomId) ?? -1));
  }

  function renderDot(point: TimelinePoint, left: number | string) {
    const key = timelinePointKey(point.roomId, point.turn);
    return <span key={key} className="inu-timeline-dot" data-timeline-dot={key}
      data-main={isMainPoint(point)} data-end={point.end} aria-hidden="true" style={{ left }}
      onClick={() => { if (!saving) toggle({ kind: 'point', id: point.roomId, turn: point.turn }); }} />;
  }

  function renderPoint(point: TimelinePoint) {
    const key = timelinePointKey(point.roomId, point.turn);
    const selected = selection?.kind === 'point' && selection.id === point.roomId && selection.turn === point.turn;
    const room = data?.rooms.find(item => item.id === point.roomId);
    const turn = point.turn === null ? '시작' : `${point.turn}턴`;
    return <button key={key} type="button" className="inu-timeline-point" aria-pressed={selected} data-main={isMainPoint(point)}
      disabled={saving} aria-label={`${room?.title || '채팅방'} · ${turn}${point.note ? ` · ${point.note}` : ''}`}
      onClick={() => toggle({ kind: 'point', id: point.roomId, turn: point.turn })}>
      <span><b>{turn}</b>{point.note && <span className="inu-timeline-note"> · {point.note}</span>}</span>
    </button>;
  }

  return <section className="inu-section inu-timeline">
    <div className="inu-row">
      <h3>시간선</h3>
      {currentRoom?.last_turn != null && <button type="button" className="inu-button" disabled={saving} onClick={() => openEditor(sessionId, currentRoom.last_turn!)}>턴 메모</button>}
    </div>
    {query.isPending && <p className="inu-help" role="status">시간선을 불러오는 중…</p>}
    {query.isError && !data && <button type="button" className="inu-button" onClick={() => void query.refetch()}>시간선 다시 불러오기</button>}
    {data && rows && lanes && <div className="inu-timeline-graph" data-layout={layout} data-single-timeline={singleTimeline} ref={graph}>
      <svg className="inu-timeline-paths" width="100%" height="100%" aria-label="채팅방 시간선 경로">
        {layout === 'center' && rows.rows.map(row => {
          const ends = row.filter(point => point.end).map(point => coordinates[timelinePointKey(point.roomId, point.turn)]).filter(Boolean);
          return ends.length > 1 ? <path key={row[0].turn ?? 'empty'} className="inu-timeline-align"
            d={`M${Math.min(...ends.map(point => point.x))} ${ends[0].y} H${Math.max(...ends.map(point => point.x))}`} /> : null;
        })}
        {data.rooms.map(renderRoute)}
      </svg>
      {rows.rows.map((row, index) => {
        const key = row[0].turn ?? 'empty';
        const marginTop = rows.gaps[index];
        const lane = (point: TimelinePoint) => lanes.lanes.get(point.roomId) ?? 0;
        if (layout === 'center') return <div className="inu-timeline-center-row" key={key} style={{ marginTop }}>
          <div className="inu-timeline-side-labels" data-side="left">
            {row.filter(point => lane(point) < 0).map(renderPoint)}
          </div>
          <div className="inu-timeline-center-rail">
            {row.map(point => renderDot(point, `calc(50% + ${lane(point) * 38 / lanes.laneCount}px)`))}
          </div>
          <div className="inu-timeline-side-labels">
            {row.filter(point => lane(point) >= 0).map(renderPoint)}
          </div>
        </div>;
        const step = Math.min(17, 84 / lanes.laneCount);
        const x = (point: TimelinePoint) => 9 + lane(point) * step;
        return <div key={key} className="inu-timeline-row" style={{ paddingInlineStart: Math.max(...row.map(x)) - 8, marginTop }}>
          {row.map(renderPoint)}
          {row.map(point => renderDot(point, x(point)))}
        </div>;
      })}
    </div>}
    {selection && selectedRoom && (selection.kind === 'line' || selectedPoint) && <div className="inu-timeline-detail">
      <div><strong>{selectedRoom.title || '채팅방'}</strong>{selectedRoom.id === data?.main_id && <small> · 메인</small>}</div>
      <div className="inu-timeline-actions">
        {selectedTurn != null && !opensOtherSession
          ? <button type="button" className="inu-button" onClick={() => onNavigate(selectedRoom.id, selectedTurn, data?.group_id)}>메시지로 이동</button>
          : selectedRoom.id !== sessionId && <button type="button" className="inu-button" onClick={() => onNavigate(selectedRoom.id, undefined, data?.group_id)}>
            {opensOtherSession ? '세션으로 이동' : '채팅방 열기'}
          </button>}
        {selectedTurn != null
          && <button type="button" className="inu-button" disabled={saving} onClick={() => openEditor(selectedRoom.id, selectedTurn)}>메모</button>}
      </div>
    </div>}
    {editor && <form className="inu-timeline-detail" onSubmit={event => void saveNote(event)}>
      <strong>{data?.rooms.find(room => room.id === editor.id)?.title || '채팅방'} · 턴 메모</strong>
      <label>턴<input type="number" min={0} max={data?.rooms.find(room => room.id === editor.id)?.last_turn ?? undefined}
        value={editor.turn} required disabled={saving} onChange={event => {
          const turn = event.target.value;
          setEditor({ ...editor, turn, note: data?.notes.find(note => note.session_id === editor.id && note.turn_index === Number(turn))?.content ?? '' });
          setError('');
        }} /></label>
      <label>메모<textarea rows={2} maxLength={400} value={editor.note} required disabled={saving}
        onChange={event => setEditor({ ...editor, note: event.target.value })} /></label>
      <div className="inu-timeline-actions">
        <button type="submit" className="inu-button" disabled={saving || !editor.note.trim()}>메모 저장</button>
        <button type="button" className="inu-button" disabled={saving} onClick={() => { setEditor(null); setError(''); }}>취소</button>
      </div>
      {error && <p role="alert" className="inu-help">{error}</p>}
    </form>}
  </section>;
}
