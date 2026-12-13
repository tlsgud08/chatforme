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

type TimelineAnchor = { id: string; turn: number };
type TimelineParents = Map<string, TimelineAnchor>;

export interface TimelineRoute {
  roomId: string;
  points: TimelinePoint[];
  anchor?: TimelineAnchor;
  main: boolean;
  continuation?: boolean;
}

export const timelinePointKey = (roomId: string, turn: number | null) => `${roomId}:${turn ?? 'empty'}`;

export function timelineRows(routes: TimelineRoute[], centerLanes?: Map<TimelinePoint, number>) {
  const turns = new Map<number | null, Array<{ point: TimelinePoint; anchor?: TimelineAnchor }>>();
  for (const { points, anchor } of routes) {
    for (const point of points) {
      const row = turns.get(point.turn) ?? [];
      row.push({ point, anchor });
      turns.set(point.turn, row);
    }
  }
  const rows = [...turns.entries()]
    .sort(([a], [b]) => (a ?? -1) - (b ?? -1))
    .flatMap(([turn, pointsAtTurn]) => {
      const subrows: TimelinePoint[][] = [];
      const rowByRoom = new Map<string, number>();
      const labelOnLeft = (point: TimelinePoint) => (centerLanes?.get(point) ?? 0) < 0;
      for (const { point, anchor } of pointsAtTurn) {
        const forkRow = anchor?.turn === turn ? rowByRoom.get(anchor.id) : undefined;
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

export function timelineLanes(routes: TimelineRoute[], centered: boolean) {
  const lanes = new Map<TimelinePoint, number>();
  const laneByKey = new Map<string, number>();
  const occupied = new Map<number, Array<{ start: number; end: number }>>();
  let left = 0;
  let right = 0;
  for (const { points, anchor, main } of routes) {
    let lane = 0;
    if (!main) {
      const parentLane = anchor ? laneByKey.get(timelinePointKey(anchor.id, anchor.turn)) ?? 0 : 0;
      if (centered) {
        lane = parentLane < 0 || (parentLane === 0 && left < right) ? -(++left) : ++right;
      } else {
        const first = points[0].turn ?? -1;
        const last = points[points.length - 1].turn ?? -1;
        const span = { start: Math.min(first, anchor?.turn ?? first), end: Math.max(last, anchor?.turn ?? last) };
        lane = anchor ? parentLane + 1 : right + 1;
        while (occupied.get(lane)?.some(other => other.start <= span.end && span.start <= other.end)) lane++;
        const spans = occupied.get(lane) ?? [];
        spans.push(span);
        occupied.set(lane, spans);
        right = Math.max(right, lane);
      }
    }
    for (const point of points) {
      lanes.set(point, lane);
      laneByKey.set(timelinePointKey(point.roomId, point.turn), lane);
    }
  }
  return { lanes, laneCount: Math.max(1, left, right) };
}

function timelineRoutes(points: TimelinePoint[], parents: TimelineParents, mainThrough: Map<string, number | null>) {
  const byRoom = new Map<string, TimelinePoint[]>();
  for (const point of points) {
    const history = byRoom.get(point.roomId) ?? [];
    history.push(point);
    byRoom.set(point.roomId, history);
  }

  const routes: TimelineRoute[] = [];
  for (const [roomId, history] of byRoom) {
    const parent = parents.get(roomId);
    if (!mainThrough.has(roomId)) {
      routes.push({ roomId, points: history, anchor: parent, main: false });
      continue;
    }
    const cutoff = mainThrough.get(roomId) ?? null;
    const beyondMain = history.findIndex(point => point.turn !== null && cutoff !== null && point.turn > cutoff);
    const anchor = parent && cutoff !== null ? { id: parent.id, turn: Math.min(parent.turn, cutoff) } : parent;
    routes.push({ roomId, points: beyondMain < 0 ? history : history.slice(0, beyondMain), anchor, main: true });
    if (beyondMain >= 0 && cutoff !== null) {
      const split = parent && parent.turn > cutoff ? parent : { id: roomId, turn: cutoff };
      routes.push({ roomId, points: history.slice(beyondMain), anchor: split, main: false, continuation: true });
    }
  }
  return routes;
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
  let main = data.main_id ? rooms.get(data.main_id) : data.rooms[0];
  if (main) mainThrough.set(main.id, main.last_turn);
  while (main?.parent_session_id && main.fork_turn !== null) {
    const parent = rooms.get(main.parent_session_id);
    if (!parent || mainThrough.has(parent.id) || !children.get(parent.id)?.includes(main)) break;
    const cutoff = mainThrough.get(main.id) ?? main.fork_turn;
    mainThrough.set(parent.id, Math.min(main.fork_turn, cutoff));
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
    const cutoff = mainThrough.get(room.id);
    if (cutoff != null) turns.add(cutoff);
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
  return { points, parents, mainThrough, routes: timelineRoutes(points, parents, mainThrough) };
}
