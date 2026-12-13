export interface TimelineRoom {
  id: string;
  title: string;
  parent_session_id: string | null;
  fork_turn: number | null;
  last_turn: number | null;
}

export interface TimelineNote { session_id: string; turn_index: number; content: string; }
export interface SessionTimelineData {
  group_id: string | null;
  main_id: string | null;
  rooms: TimelineRoom[];
  notes: TimelineNote[];
}

export interface TimelinePoint {
  roomId: string;
  turn: number | null;
  end: boolean;
  note?: string;
}

type TimelineParents = Map<string, { id: string; turn: number }>;

export const timelinePointKey = (roomId: string, turn: number | null) => `${roomId}:${turn ?? 'empty'}`;

export function timelineRows(points: TimelinePoint[], parents: TimelineParents, centerLanes?: Map<string, number>) {
  const turns = new Map<number | null, TimelinePoint[]>();
  for (const point of points) {
    const row = turns.get(point.turn) ?? [];
    row.push(point);
    turns.set(point.turn, row);
  }
  const rows = [...turns.entries()]
    .sort(([a], [b]) => (a ?? -1) - (b ?? -1))
    .flatMap(([turn, pointsAtTurn]) => {
      const subrows: TimelinePoint[][] = [];
      const rowByRoom = new Map<string, number>();
      const labelOnLeft = (point: TimelinePoint) => (centerLanes?.get(point.roomId) ?? 0) < 0;
      for (const point of pointsAtTurn) {
        const parent = parents.get(point.roomId);
        const forkRow = parent?.turn === turn ? rowByRoom.get(parent.id) : undefined;
        let row = forkRow === undefined ? 0 : forkRow + 1;
        while (centerLanes && subrows[row]?.some(existing => labelOnLeft(existing) === labelOnLeft(point))) row++;
        (subrows[row] ??= []).push(point);
        rowByRoom.set(point.roomId, row);
      }
      return subrows;
    });
  const gaps = rows.map((row, index) => {
    const distance = index ? (row[0].turn ?? 0) - (rows[index - 1][0].turn ?? 0) : 0;
    return 16 * distance / (24 + distance);
  });
  return { rows, gaps };
}

export function centerTimeline(points: TimelinePoint[], parents: TimelineParents) {
  const lanes = new Map<string, number>();
  let left = 0;
  let right = 0;
  for (const point of points) {
    if (lanes.has(point.roomId)) continue;
    const parent = parents.get(point.roomId);
    const parentLane = parent ? lanes.get(parent.id) ?? 0 : 0;
    const lane = lanes.size === 0 ? 0
      : parentLane < 0 || (parentLane === 0 && left < right) ? -(++left) : ++right;
    lanes.set(point.roomId, lane);
  }
  return { lanes, laneCount: Math.max(1, left, right) };
}

export function sideTimeline(points: TimelinePoint[], parents: TimelineParents) {
  const spans = new Map<string, { start: number; end: number }>();
  for (const { roomId, turn } of points) {
    const value = turn ?? -1;
    const span = spans.get(roomId);
    if (span) span.end = value;
    else spans.set(roomId, { start: Math.min(value, parents.get(roomId)?.turn ?? value), end: value });
  }

  const lanes = new Map<string, number>();
  const occupied: Array<Array<{ start: number; end: number }>> = [];
  for (const [id, span] of spans) {
    const parent = parents.get(id);
    let lane = parent ? (lanes.get(parent.id) ?? 0) + 1 : occupied.length;
    while (occupied[lane]?.some(other => other.start <= span.end && span.start <= other.end)) lane++;
    (occupied[lane] ??= []).push(span);
    lanes.set(id, lane);
  }
  return { lanes, laneCount: Math.max(1, occupied.length - 1) };
}

export function buildTimeline(data: SessionTimelineData) {
  const rooms = new Map(data.rooms.map(room => [room.id, room]));
  const children = new Map<string, TimelineRoom[]>();
  const roots: TimelineRoom[] = [];
  for (const room of data.rooms) {
    const parent = room.parent_session_id ? rooms.get(room.parent_session_id) : undefined;
    if (parent && room.fork_turn !== null && parent.last_turn !== null) {
      const siblings = children.get(parent.id) ?? [];
      siblings.push(room);
      children.set(parent.id, siblings);
    } else {
      roots.push(room);
    }
  }

  const noteByRoom = new Map<string, Map<number, string>>();
  for (const note of data.notes) {
    const turns = noteByRoom.get(note.session_id) ?? new Map<number, string>();
    turns.set(note.turn_index, note.content);
    noteByRoom.set(note.session_id, turns);
  }

  const mainThrough = new Map<string, number | null>();
  let main = data.main_id ? rooms.get(data.main_id) : undefined;
  if (main) mainThrough.set(main.id, main.last_turn);
  while (main?.parent_session_id && main.fork_turn !== null) {
    const parent = rooms.get(main.parent_session_id);
    if (!parent || mainThrough.has(parent.id) || !children.get(parent.id)?.includes(main)) break;
    mainThrough.set(parent.id, main.fork_turn);
    main = parent;
  }

  const points: TimelinePoint[] = [];
  const visited = new Set<string>();
  const parents: TimelineParents = new Map();
  function visit(room: TimelineRoom) {
    if (visited.has(room.id)) return;
    visited.add(room.id);
    if (room.last_turn === null) {
      points.push({ roomId: room.id, turn: null, end: true });
      return;
    }
    const forks = new Map<number, TimelineRoom[]>();
    for (const child of children.get(room.id) ?? []) {
      const turn = child.fork_turn!;
      const branches = forks.get(turn) ?? [];
      branches.push(child);
      forks.set(turn, branches);
    }
    const notes = noteByRoom.get(room.id);
    const turns = new Set([room.last_turn, ...forks.keys(), ...(notes?.keys() ?? [])]);
    for (const turn of [...turns].sort((a, b) => a - b)) {
      const branches = forks.get(turn);
      points.push({ roomId: room.id, turn, end: turn === room.last_turn, note: notes?.get(turn) });
      for (const branch of branches ?? []) {
        if (visited.has(branch.id)) continue;
        parents.set(branch.id, { id: room.id, turn });
        visit(branch);
      }
    }
  }
  for (const root of roots) visit(root);
  for (const room of data.rooms) visit(room);
  return { points, parents, mainThrough };
}
