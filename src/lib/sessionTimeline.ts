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
  depth: number;
  gap: number;
  end: boolean;
  fork: boolean;
  note?: string;
}

export const timelinePointKey = (roomId: string, turn: number | null) => `${roomId}:${turn ?? 'empty'}`;

export function centerTimeline(points: TimelinePoint[], parents: Map<string, { id: string; turn: number }>) {
  const lanes = new Map<string, number>();
  const turns = new Map<number | null, TimelinePoint[]>();
  let left = 0;
  let right = 0;
  for (const point of points) {
    if (!lanes.has(point.roomId)) {
      const parent = parents.get(point.roomId);
      const parentLane = parent ? lanes.get(parent.id) ?? 0 : 0;
      const lane = lanes.size === 0 ? 0
        : parentLane < 0 || (parentLane === 0 && left < right) ? -(++left) : ++right;
      lanes.set(point.roomId, lane);
    }
    const group = turns.get(point.turn) ?? [];
    group.push(point);
    turns.set(point.turn, group);
  }
  const rows = [...turns.values()].sort((a, b) => (a[0].turn ?? -1) - (b[0].turn ?? -1));
  const gaps = rows.map((row, index) => {
    const distance = index ? (row[0].turn ?? 0) - (rows[index - 1][0].turn ?? 0) : 0;
    return 16 * distance / (24 + distance);
  });
  return { lanes, rows, gaps, laneCount: Math.max(1, left, right) };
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
  const parents = new Map<string, { id: string; turn: number }>();
  function visit(room: TimelineRoom, depth: number) {
    if (visited.has(room.id)) return;
    visited.add(room.id);
    if (room.last_turn === null) {
      points.push({ roomId: room.id, turn: null, depth, gap: 0, end: true, fork: false });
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
    let previous = Math.min(room.fork_turn ?? 0, ...turns);
    for (const turn of [...turns].sort((a, b) => a - b)) {
      const branches = forks.get(turn);
      points.push({
        roomId: room.id, turn, depth, end: turn === room.last_turn, fork: Boolean(branches),
        gap: 30 * (turn - previous) / (turn - previous + 24), note: notes?.get(turn),
      });
      previous = turn;
      for (const branch of branches ?? []) {
        if (visited.has(branch.id)) continue;
        parents.set(branch.id, { id: room.id, turn });
        visit(branch, depth + 1);
      }
    }
  }
  for (const root of roots) visit(root, 0);
  for (const room of data.rooms) visit(room, 0);
  return { points, parents, mainThrough };
}
