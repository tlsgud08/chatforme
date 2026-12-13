interface ComparisonMessage {
  turn: number;
  role: string;
  digest: string;
  sample: string;
  length: number;
}

export interface ComparisonRoom {
  id: string;
  recorded: boolean;
  parent_id: string | null;
  truncated: boolean;
  messages: ComparisonMessage[];
}

export interface InferredBranch { session_id: string; parent_session_id: string; fork_turn: number; }

function nearText(a: ComparisonMessage, b: ComparisonMessage) {
  if (Math.min(a.length, b.length) < 24 || Math.abs(a.length - b.length) > Math.max(a.length, b.length) * .12) return false;
  // A sample alone cannot establish that a longer message still matches.
  if (a.length > 640 || b.length > 640) return false;
  const grams = (s: string) => {
    const result = new Map<string, number>();
    for (let i = 0; i + 2 < s.length; i++) {
      const gram = s.slice(i, i + 3);
      result.set(gram, (result.get(gram) ?? 0) + 1);
    }
    return result;
  };
  const x = grams(a.sample), y = grams(b.sample);
  let overlap = 0;
  for (const [gram, count] of x) overlap += Math.min(count, y.get(gram) ?? 0);
  return 2 * overlap / (a.sample.length + b.sample.length - 4) >= .82;
}

function match(a?: ComparisonMessage, b?: ComparisonMessage) {
  return !!a && !!b && a.role === b.role && (a.digest === b.digest || nearText(a, b));
}

function comparePrefix(a: ComparisonRoom, b: ComparisonRoom) {
  let i = 0, j = 0, edits = 2;
  const distinct = new Set<string>(), firstTurns = new Set<number>(), secondTurns = new Set<number>();
  let boundary: { firstTurn: number; secondTurn: number } | undefined;
  while (i < a.messages.length && j < b.messages.length) {
    const x = a.messages[i], y = b.messages[j];
    if (match(x, y)) {
      if (Math.min(x.length, y.length) >= 24) {
        distinct.add(x.digest);
        firstTurns.add(x.turn);
        secondTurns.add(y.turn);
        boundary = { firstTurn: x.turn, secondTurn: y.turn };
      }
      i++;
      j++;
      continue;
    }
    // A skipped message is only accepted if distinct, substantial messages rejoin.
    // Never skip the opening or align on a short command such as "계속".
    if (!boundary || !edits) break;
    const offsets = [[1, 0], [0, 1], [1, 1], [2, 0], [0, 2]];
    const offset = offsets.find(([di, dj]) => {
      if (di + dj > edits) return false;
      const first = a.messages[i + di], second = b.messages[j + dj];
      const nextFirst = a.messages[i + di + 1], nextSecond = b.messages[j + dj + 1];
      return first && second && nextFirst && nextSecond
        && Math.min(first.length, second.length, nextFirst.length, nextSecond.length) >= 24
        && first.digest !== nextFirst.digest && second.digest !== nextSecond.digest
        && first.digest === second.digest && nextFirst.digest === nextSecond.digest
        && match(first, second) && match(nextFirst, nextSecond);
    });
    if (!offset) break;
    i += offset[0];
    j += offset[1];
    edits -= offset[0] + offset[1];
  }
  const reachedUnconfirmedLimit = (a.truncated && i >= a.messages.length - 2 && (b.truncated || j < b.messages.length))
    || (b.truncated && j >= b.messages.length - 2 && (a.truncated || i < a.messages.length));
  if (!boundary || reachedUnconfirmedLimit || Math.min(distinct.size, firstTurns.size, secondTurns.size) < 2) return null;
  return { ...boundary, score: Math.min(firstTurns.size, secondTurns.size) };
}

export function inferSessionBranches(rooms: ComparisonRoom[]): InferredBranch[] {
  const candidates: Array<{ first: ComparisonRoom; second: ComparisonRoom; firstTurn: number; secondTurn: number; score: number }> = [];
  const parentById = new Map(rooms.flatMap(room => room.parent_id ? [[room.id, room.parent_id] as const] : []));
  for (const [i, first] of rooms.entries()) {
    for (const second of rooms.slice(i + 1)) {
      if (first.recorded && second.recorded) continue;
      const comparison = comparePrefix(first, second);
      if (comparison) candidates.push({ first, second, ...comparison });
    }
  }
  const inferred: InferredBranch[] = [];
  for (const { first, second, firstTurn, secondTurn } of candidates.sort((a, b) => b.score - a.score)) {
    const choices = [
      { child: second, parent: first, turn: firstTurn },
      { child: first, parent: second, turn: secondTurn },
    ];
    for (const { child, parent, turn } of choices) {
      if (child.id === rooms[0]?.id || child.recorded || parentById.has(child.id)) continue;
      const ancestors = new Set<string>();
      for (let id: string | undefined = parent.id; id && !ancestors.has(id); id = parentById.get(id)) ancestors.add(id);
      if (ancestors.has(child.id)) continue;
      parentById.set(child.id, parent.id);
      inferred.push({ session_id: child.id, parent_session_id: parent.id, fork_turn: turn });
      break;
    }
  }
  return inferred;
}
