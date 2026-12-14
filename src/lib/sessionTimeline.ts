export interface TimelineRoom {
  id: string;
  title: string;
  parent_session_id: string | null;
  fork_turn: number | null;
  last_turn: number | null;
  end_color?: string | null;
  end_note?: string | null;
  line_color?: string | null;
}

export interface TimelineNote {
  session_id: string;
  turn_index: number;
  content: string;
  point_color?: string | null;
  color_next_segment?: boolean;
}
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
  color?: string | null;
  endColor?: string | null;
  endNote?: string | null;
  colorNextSegment?: boolean;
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

export function timelinePointMemoText(point: TimelinePoint) {
  return [...new Set([point.note, point.endNote].filter(Boolean))].join(' · ');
}

export function timelineRows(routes: TimelineRoute[], centered = false) {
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
      for (const { point, anchor } of pointsAtTurn) {
        const forkRow = anchor?.turn === turn ? rowByRoom.get(anchor.id) : undefined;
        let row = forkRow === undefined ? 0 : forkRow + 1;
        while (centered && subrows[row]?.length === 2) row++;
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

function estimatedLabelLines(point: TimelinePoint, width: number) {
  const turn = point.turn === null ? '시작' : `${point.turn}턴`;
  const memo = timelinePointMemoText(point);
  const text = memo ? `${turn} · ${memo}` : turn;
  return text.split('\n').reduce((total, line) => {
    const lineWidth = [...line].reduce((sum, character) => sum + (/[^\x00-\x7F]/.test(character) ? 13 : 7), 0);
    return total + Math.max(1, Math.ceil(lineWidth / Math.max(36, width)));
  }, 0);
}

export function centerTimelineLabels(
  routes: TimelineRoute[], rows: TimelinePoint[][], offsets: Map<TimelinePoint, number>, width: number,
) {
  const clearance = 8;
  const spans = routes.map(({ points, anchor }) => {
    const first = points[0].turn ?? -1;
    const last = points[points.length - 1].turn ?? -1;
    return {
      start: Math.min(first, anchor?.turn ?? first),
      end: Math.max(last, anchor?.turn ?? last),
      offset: offsets.get(points[0]) ?? 0,
    };
  }).sort((a, b) => a.start - b.start);
  let active: typeof spans = [];
  let next = 0;
  let leftLoad = 0;
  let rightLoad = 0;

  return rows.map(row => {
    const turn = row[0].turn ?? -1;
    while (next < spans.length && spans[next].start <= turn) active.push(spans[next++]);
    active = active.filter(span => span.end >= turn);
    let leftEdge = 0;
    let rightEdge = 0;
    for (const { offset } of active) {
      leftEdge = Math.min(leftEdge, offset);
      rightEdge = Math.max(rightEdge, offset);
    }
    const leftGutter = clearance - leftEdge;
    const rightGutter = clearance + rightEdge;
    leftLoad *= .6;
    rightLoad *= .6;
    function candidate(point: TimelinePoint | undefined, left: boolean) {
      if (!point) return { cost: 0, lines: 0 };
      const offset = offsets.get(point) ?? 0;
      const gutter = left ? leftGutter : rightGutter;
      const lines = estimatedLabelLines(point, width / 2 - gutter - 8);
      const load = left ? leftLoad : rightLoad;
      const distance = gutter + (left ? offset : -offset);
      const switchesSide = left ? offset > 0 : offset < 0;
      return { cost: lines * 4 + load + distance / 48 + (switchesSide ? .65 : 0), lines };
    }
    const [first, second] = row;
    const firstLeft = candidate(first, true);
    const firstRight = candidate(first, false);
    const secondLeft = candidate(second, true);
    const secondRight = candidate(second, false);
    const firstOnLeft = firstLeft.cost + secondRight.cost < firstRight.cost + secondLeft.cost;
    leftLoad += (firstOnLeft ? firstLeft : secondLeft).lines;
    rightLoad += (firstOnLeft ? secondRight : firstRight).lines;
    return {
      left: firstOnLeft ? first : second,
      right: firstOnLeft ? second : first,
      leftGutter,
      rightGutter,
    };
  });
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
  const origins: TimelineParents = new Map();
  for (const room of data.rooms) {
    const parent = room.parent_session_id ? rooms.get(room.parent_session_id) : undefined;
    if (parent && parent.id !== room.id && room.fork_turn !== null && parent.last_turn !== null) {
      origins.set(room.id, { id: parent.id, turn: room.fork_turn });
    }
  }

  const graphOrigins: TimelineParents = new Map();
  const children = new Map<string, Array<{ room: TimelineRoom; turn: number }>>();
  const roots: TimelineRoom[] = [];
  for (const room of data.rooms) {
    const origin = origins.get(room.id);
    if (!origin) {
      roots.push(room);
      continue;
    }
    // A fork in inherited history belongs on the ancestor's line at that turn.
    let parentId = origin.id;
    const seen = new Set([room.id, parentId]);
    let earlierOrigin = origins.get(parentId);
    while (earlierOrigin && origin.turn < earlierOrigin.turn && !seen.has(earlierOrigin.id)) {
      parentId = earlierOrigin.id;
      seen.add(parentId);
      earlierOrigin = origins.get(parentId);
    }
    graphOrigins.set(room.id, { id: parentId, turn: origin.turn });
    const siblings = children.get(parentId) ?? [];
    siblings.push({ room, turn: origin.turn });
    children.set(parentId, siblings);
  }

  const noteByRoom = new Map<string, Map<number, TimelineNote>>();
  for (const note of data.notes) {
    const turns = noteByRoom.get(note.session_id) ?? new Map<number, TimelineNote>();
    turns.set(note.turn_index, note);
    noteByRoom.set(note.session_id, turns);
  }

  const mainThrough = new Map<string, number | null>();
  let main = data.main_id ? rooms.get(data.main_id) : data.rooms[0];
  if (main) mainThrough.set(main.id, main.last_turn);
  while (main) {
    const origin = graphOrigins.get(main.id);
    const parent = origin && rooms.get(origin.id);
    if (!origin || !parent || mainThrough.has(parent.id)) break;
    const cutoff = mainThrough.get(main.id) ?? origin.turn;
    mainThrough.set(parent.id, Math.min(origin.turn, cutoff));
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
    for (const { room: child, turn } of children.get(room.id) ?? []) {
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
      const note = notes?.get(turn);
      points.push({
        roomId: room.id, turn, end: turn === room.last_turn, note: note?.content,
        color: note?.point_color, colorNextSegment: note?.color_next_segment,
        endColor: turn === room.last_turn ? room.end_color : undefined,
        endNote: turn === room.last_turn ? room.end_note : undefined,
      });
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
