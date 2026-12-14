import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { showConfirmDialog } from '@/lib/dialog';
import { supabase } from '@/lib/supabase';
import { buildTimeline, centerTimelineLabels, timelineLanes, timelinePointKey, timelinePointMemoText, timelineRows, type SessionTimelineData, type TimelineNote, type TimelinePoint, type TimelineRoute } from '@/lib/sessionTimeline';
import { fetchTimelineColors, timelineColorsQueryKey } from '@/lib/timelineColors';
import { loadTimelineLayout, subscribeInterfaceDesign } from '@/lib/interfacePreference';
import './SessionTimeline.css';

type Selection = { kind: 'line'; id: string } | { kind: 'point'; id: string; turn: number | null };
type RoomEditor = { id: string } & ({ kind: 'end-color' | 'line-color'; color: string | null } | { kind: 'note'; note: string });
const roomEditorLabels = { 'end-color': '끝점 색', 'line-color': '선 색', note: '끝점 메모' };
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
  const rooms = useMemo(() => new Map(data?.rooms.map(room => [room.id, room])), [data]);
  const { data: presets } = useQuery({ queryKey: timelineColorsQueryKey, queryFn: fetchTimelineColors, staleTime: 30_000 });
  const palette = useMemo(() => new Map(presets?.map(preset => [preset.id, preset.hex])), [presets]);
  const model = useMemo(() => data ? buildTimeline(data) : null, [data]);
  const layout = useSyncExternalStore(subscribeInterfaceDesign, loadTimelineLayout, () => 'side' as const);
  const lanes = useMemo(() => model ? timelineLanes(model.routes, layout === 'center') : null, [layout, model]);
  const rows = useMemo(() => model ? timelineRows(model.routes, layout === 'center') : null, [layout, model]);
  const [graphWidth, setGraphWidth] = useState(320);
  const step = Math.min(17, (layout === 'center' ? 52 : 84) / (lanes?.laneCount ?? 1));
  const offsets = useMemo(() => new Map(
    lanes ? [...lanes.lanes].map(([point, lane]) => [point, lane * step]) : [],
  ), [lanes, step]);
  const centerLabels = useMemo(() => layout === 'center' && model && rows
    ? centerTimelineLabels(model.routes, rows.rows, offsets, graphWidth)
    : null, [graphWidth, layout, model, offsets, rows]);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [editor, setEditor] = useState<{
    id: string; turn: string; note: string; color: string | null; colorNextSegment: boolean; savedNote?: TimelineNote;
  } | null>(null);
  const [roomEditor, setRoomEditor] = useState<RoomEditor | null>(null);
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
      if (bounds.width > 0) setGraphWidth(bounds.width);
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
  }, [centerLabels, rows]);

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
    setRoomEditor(null);
    setError('');
  }

  function openEditor(id: string, turn: number | string, initialNote = '') {
    setRoomEditor(null);
    const value = String(turn);
    const savedNote = value.trim() ? data?.notes.find(note => note.session_id === id && note.turn_index === Number(value)) : undefined;
    setEditor({
      id, turn: value, note: savedNote?.content ?? initialNote, color: savedNote?.point_color ?? null,
      colorNextSegment: savedNote?.color_next_segment ?? false, savedNote,
    });
    setError('');
  }

  async function saveNote(event: FormEvent) {
    event.preventDefault();
    if (!editor || savingRef.current || !editor.turn.trim()) return;
    const turn = Number(editor.turn);
    if (!Number.isSafeInteger(turn) || turn < 0) return;
    savingRef.current = true;
    setSaving(true);
    setError('');
    try {
      const { error: failure } = await supabase.rpc('save_session_timeline_note', {
        target_session: editor.id, target_turn: turn, note_text: editor.note,
        note_color: editor.color,
        color_next: editor.colorNextSegment,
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

  function openRoomEditor(next: RoomEditor) {
    setEditor(null);
    setError('');
    setRoomEditor(next);
  }

  async function saveRoomEditor(event: FormEvent) {
    event.preventDefault();
    if (!roomEditor || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError('');
    try {
      const target_session = roomEditor.id;
      const { error: failure } = await (roomEditor.kind === 'note'
        ? supabase.rpc('save_session_timeline_end_note', { target_session, note_text: roomEditor.note })
        : supabase.rpc(roomEditor.kind === 'line-color' ? 'save_session_timeline_line_color' : 'save_session_timeline_end_color',
          { target_session, note_color: roomEditor.color }));
      if (failure) throw failure;
      await client.invalidateQueries({ queryKey: ['session-timeline'] });
      setRoomEditor(null);
    } catch (failure) {
      setError(failure && typeof failure === 'object' && 'message' in failure
        ? String(failure.message) : '시간선 설정을 저장하지 못했습니다.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function deleteNote() {
    const note = editor?.savedNote;
    if (!note || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError('');
    try {
      if (!await showConfirmDialog('턴 메모를 삭제할까요?', `${note.turn_index}턴에 저장된 메모를 삭제합니다.`, '삭제')) return;
      const { data: deleted, error: failure } = await supabase.rpc('delete_session_timeline_note', {
        target_session: note.session_id, target_turn: note.turn_index, expected_note_text: note.content,
      });
      if (failure) throw failure;
      const timelines = { queryKey: ['session-timeline'] };
      if (!deleted) {
        await client.invalidateQueries(timelines);
        setError('이미 삭제됐거나 변경된 메모입니다. 메모를 다시 열어 주세요.');
        return;
      }
      await client.cancelQueries(timelines);
      client.setQueriesData<SessionTimelineData>(timelines, previous => previous && {
        ...previous,
        notes: previous.notes.filter(item => item.session_id !== note.session_id
          || item.turn_index !== note.turn_index || item.content !== note.content),
      });
      setSelection(null);
      setEditor(null);
      await client.invalidateQueries(timelines);
    } catch (failure) {
      setError(failure && typeof failure === 'object' && 'message' in failure
        ? String(failure.message) : '메모를 삭제하지 못했습니다.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  function renderRoute({ roomId, points, anchor, main, continuation }: TimelineRoute) {
    const room = rooms.get(roomId);
    const lineHex = room?.line_color ? palette.get(room.line_color) : undefined;
    const key = timelinePointKey(roomId, points[0].turn);
    const first = coordinates[key];
    const end = coordinates[timelinePointKey(roomId, points[points.length - 1].turn)];
    if (!first || !end) return null;
    const start = anchor
      ? coordinates[timelinePointKey(anchor.id, anchor.turn)]
      : { x: first.x, y: points[0].turn === null ? first.y : Math.max(6, first.y - (singleTimeline ? 54 : 19)) };
    if (!start) return null;
    const bend = Math.max(0, Math.min(16, end.y - start.y));
    const joint = start.x === first.x ? `M${first.x} ${start.y}` :
      `M${start.x} ${start.y} C${start.x} ${start.y + bend * .72} ${first.x} ${start.y + bend * .25} ${first.x} ${start.y + bend}`;
    const earlier = !main && first.y < start.y + bend ? ` M${first.x} ${first.y} V${start.y + bend}` : '';
    const rail = `${joint} V${end.y}${earlier}`;
    const selected = selection?.kind === 'line' && selection.id === roomId;
    const activate = () => toggle({ kind: 'line', id: roomId });
    const railClass = main ? 'inu-timeline-main' : 'inu-timeline-rail';
    const anchorPoint = anchor?.id === roomId
      ? model?.points.find(point => point.roomId === roomId && point.turn === anchor.turn)
      : undefined;
    return <g key={key} className="inu-timeline-route" data-selected={selected}>
      <path className={railClass} d={rail} data-line-color={room?.line_color ?? undefined} style={{ stroke: lineHex }} />
      {anchorPoint?.colorNextSegment && anchorPoint.color && <path className={railClass} d={`${joint} V${first.y}`}
        data-note-color={anchorPoint.color} style={{ stroke: palette.get(anchorPoint.color) }} aria-hidden="true" />}
      {points.slice(0, -1).map((point, index) => {
        if (!point.color || !point.colorNextSegment) return null;
        const fromKey = timelinePointKey(roomId, point.turn);
        const from = coordinates[fromKey];
        const next = coordinates[timelinePointKey(roomId, points[index + 1].turn)];
        return from && next && <path key={fromKey} className={railClass} d={`M${from.x} ${from.y} V${next.y}`}
          data-note-color={point.color} style={{ stroke: palette.get(point.color) }} aria-hidden="true" />;
      })}
      {!anchor && points[0].turn !== null && <circle className="inu-timeline-start" data-main={main}
        cx={start.x} cy={start.y} r={5} style={{ fill: lineHex }} aria-hidden="true" />}
      <path className="inu-timeline-route-target" d={rail} role="button" tabIndex={0}
        aria-label={`${room?.title || '채팅방'} ${continuation ? '분기 이후 시간선' : '시간선'}`}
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
    const color = point.endColor ?? point.color;
    const inheritedColor = color == null ? rooms.get(point.roomId)?.line_color : undefined;
    const presetId = color ?? inheritedColor;
    const hex = presetId ? palette.get(presetId) : undefined;
    return <span key={key} className="inu-timeline-dot" data-timeline-dot={key}
      data-main={isMainPoint(point)} data-end={point.end} data-note-color={color ?? undefined}
      data-line-color={inheritedColor ?? undefined} aria-hidden="true"
      style={{ left, borderColor: hex, backgroundColor: point.end && isMainPoint(point) ? hex : undefined }}
      onClick={() => { if (!saving) toggle({ kind: 'point', id: point.roomId, turn: point.turn }); }} />;
  }

  function renderColorChoices(value: string | null, onChange: (color: string | null) => void, label = '점 색') {
    const options = [{ id: null, label: '기본색', hex: undefined }, ...(presets ?? []).filter(preset => preset.enabled || preset.id === value)];
    return <fieldset className="inu-timeline-colors" disabled={saving}>
      <legend>{label}</legend>
      {options.map(({ id, label, hex }) => <label key={id ?? 'default'}>
        <input type="radio" name="timeline-point-color" checked={id === value} onChange={() => onChange(id)} />
        <span className="inu-timeline-swatch" style={{ backgroundColor: hex }} aria-hidden="true" />
        <span>{label}</span>
      </label>)}
    </fieldset>;
  }

  function renderLabelLeader(point: TimelinePoint | undefined, direction: -1 | 1, gutter: number) {
    if (!point) return null;
    const dot = offsets.get(point) ?? 0;
    const label = direction * gutter;
    const width = Math.abs(dot - label);
    if (width < 16) return null;
    return <span className="inu-timeline-label-leader" aria-hidden="true"
      style={{ left: `calc(50% + ${Math.min(dot, label)}px)`, width }} />;
  }

  function renderPoint(point: TimelinePoint) {
    const key = timelinePointKey(point.roomId, point.turn);
    const selected = selection?.kind === 'point' && selection.id === point.roomId && selection.turn === point.turn;
    const room = data?.rooms.find(item => item.id === point.roomId);
    const turn = point.turn === null ? '시작' : `${point.turn}턴`;
    const memo = timelinePointMemoText(point);
    return <button key={key} type="button" className="inu-timeline-point" aria-pressed={selected} data-main={isMainPoint(point)}
      disabled={saving} aria-label={`${room?.title || '채팅방'} · ${turn}${memo ? ` · ${memo}` : ''}`}
      onClick={() => toggle({ kind: 'point', id: point.roomId, turn: point.turn })}>
      <span><b>{turn}</b>{memo && <span className="inu-timeline-note"> · {memo}</span>}</span>
    </button>;
  }

  return <section className="inu-section inu-timeline">
    <div className="inu-row">
      <h3>시간선</h3>
      {currentRoom?.last_turn != null && <button type="button" className="inu-button" disabled={saving} onClick={() => openEditor(sessionId, currentRoom.last_turn!)}>턴 메모</button>}
    </div>
    {query.isPending && <p className="inu-help" role="status">시간선을 불러오는 중…</p>}
    {query.isError && !data && <button type="button" className="inu-button" onClick={() => void query.refetch()}>시간선 다시 불러오기</button>}
    {data && rows && <div className="inu-timeline-graph" data-layout={layout} data-single-timeline={singleTimeline} ref={graph}>
      <svg className="inu-timeline-paths" width="100%" height="100%" aria-label="채팅방 시간선 경로">
        {model?.routes.map(renderRoute)}
      </svg>
      {rows.rows.map((row, index) => {
        const key = timelinePointKey(row[0].roomId, row[0].turn);
        const marginTop = rows.gaps[index];
        const labels = centerLabels?.[index];
        if (labels) {
          return <div className="inu-timeline-row inu-timeline-center-row" key={key} style={{ marginTop }}>
            <div className="inu-timeline-side-labels" data-side="left" style={{ paddingInlineEnd: labels.leftGutter }}>
              {labels.left && renderPoint(labels.left)}
            </div>
            <div className="inu-timeline-side-labels" data-side="right" style={{ paddingInlineStart: labels.rightGutter }}>
              {labels.right && renderPoint(labels.right)}
            </div>
            {renderLabelLeader(labels.left, -1, labels.leftGutter)}
            {renderLabelLeader(labels.right, 1, labels.rightGutter)}
            {row.map(point => renderDot(point, `calc(50% + ${offsets.get(point) ?? 0}px)`))}
          </div>;
        }
        const x = (point: TimelinePoint) => 9 + (offsets.get(point) ?? 0);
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
          ? <button type="button" className="inu-button" onClick={() => onNavigate(selectedRoom.id, selectedTurn, data?.group_id)}>턴으로 이동</button>
          : selectedRoom.id !== sessionId && <button type="button" className="inu-button" onClick={() => onNavigate(selectedRoom.id, undefined, data?.group_id)}>
            시간선 이동
          </button>}
        {selectedTurn != null
          && <button type="button" className="inu-button" disabled={saving}
            onClick={() => openEditor(selectedRoom.id, selectedTurn, selectedPoint?.endNote ?? '')}>메모</button>}
        {selection.kind === 'line' && <button type="button" className="inu-button" disabled={saving}
          onClick={() => openRoomEditor({ kind: 'line-color', id: selectedRoom.id, color: selectedRoom.line_color ?? null })}>선 색</button>}
        {selectedPoint?.end && selectedTurn != null && <>
          <button type="button" className="inu-button" disabled={saving}
            onClick={() => openRoomEditor({ kind: 'note', id: selectedRoom.id, note: selectedRoom.end_note ?? '' })}>끝점 메모</button>
          <button type="button" className="inu-button" disabled={saving}
            onClick={() => openRoomEditor({ kind: 'end-color', id: selectedRoom.id, color: selectedRoom.end_color ?? null })}>끝점 색</button>
        </>}
      </div>
    </div>}
    {editor && <form className="inu-timeline-detail" onSubmit={event => void saveNote(event)}>
      <strong>{data?.rooms.find(room => room.id === editor.id)?.title || '채팅방'} · 턴 메모</strong>
      <label>턴<input type="number" min={0} max={data?.rooms.find(room => room.id === editor.id)?.last_turn ?? undefined}
        value={editor.turn} required disabled={saving} onChange={event => openEditor(editor.id, event.target.value)} /></label>
      <label>메모<textarea rows={2} maxLength={400} value={editor.note} disabled={saving}
        onChange={event => setEditor({ ...editor, note: event.target.value })} /></label>
      {renderColorChoices(editor.color, color => setEditor({ ...editor, color, colorNextSegment: color !== null && editor.colorNextSegment }))}
      <label className="inu-timeline-color-segment">
        <input type="checkbox" checked={editor.colorNextSegment} disabled={saving || !editor.color}
          onChange={event => setEditor({ ...editor, colorNextSegment: event.target.checked })} />
        다음 점까지 선에도 적용
      </label>
      <div className="inu-timeline-actions">
        <button type="submit" className="inu-button" disabled={saving || !editor.turn.trim()}>메모 저장</button>
        <button type="button" className="inu-button" disabled={saving} onClick={() => { setEditor(null); setError(''); }}>취소</button>
        {editor.savedNote && <button type="button" className="inu-button inu-danger" disabled={saving} onClick={() => void deleteNote()}>메모 삭제</button>}
      </div>
      {error && <p role="alert" className="inu-help">{error}</p>}
    </form>}
    {roomEditor && <form className="inu-timeline-detail" onSubmit={event => void saveRoomEditor(event)}>
      <strong>{rooms.get(roomEditor.id)?.title || '채팅방'} · {roomEditorLabels[roomEditor.kind]}</strong>
      {roomEditor.kind !== 'note'
        ? renderColorChoices(roomEditor.color, color => setRoomEditor({ ...roomEditor, color }), roomEditorLabels[roomEditor.kind])
        : <label>끝점 메모<textarea rows={2} maxLength={400} value={roomEditor.note} disabled={saving}
          onChange={event => setRoomEditor({ ...roomEditor, note: event.target.value })} /></label>}
      <div className="inu-timeline-actions">
        <button type="submit" className="inu-button" disabled={saving}>{roomEditorLabels[roomEditor.kind]} 저장</button>
        <button type="button" className="inu-button" disabled={saving} onClick={() => { setRoomEditor(null); setError(''); }}>취소</button>
      </div>
      {error && <p role="alert" className="inu-help">{error}</p>}
    </form>}
  </section>;
}
