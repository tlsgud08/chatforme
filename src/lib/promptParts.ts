export type PromptPartScope = 'common' | 'standard' | 'stage';

export interface PromptPart {
  id: string;
  name: string;
  type: 'system' | 'world' | 'character' | 'other' | `custom-${string}`;
  scope?: PromptPartScope;
  body: string;
}
export interface CustomKind {
  value: `custom-${string}`;
  label: string;
  color: string;
}
export interface PromptDocument {
  customKinds?: CustomKind[];
  mode: 'legacy' | 'parts';
  parts: PromptPart[];
}

export function normalizePromptScope(scope?: string): PromptPartScope {
  return scope === 'standard' || scope === 'stage' ? scope : 'common';
}

export function joinPartsForMode(parts: PromptPart[], mode: 'standard' | 'stage'): string {
  return parts
    .filter(part => {
      const scope = normalizePromptScope(part.scope);
      return scope === 'common' || scope === mode;
    })
    .map(part => part.body)
    .filter(body => body.trim())
    .join('\n\n');
}

export function hasScopedParts(parts: PromptPart[]): boolean {
  return parts.some(part => {
    const scope = normalizePromptScope(part.scope);
    return scope === 'standard' || scope === 'stage';
  });
}

export function joinParts(parts: PromptPart[]) {
  return joinPartsForMode(parts, 'standard');
}

export function swapParts(parts: PromptPart[], index: number, target: number) {
  const next = parts.slice();
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export const promptScopes: { value: PromptPartScope; label: string }[] = [
  { value: 'common', label: '공통' },
  { value: 'standard', label: '일반' },
  { value: 'stage', label: '시네마' },
];

export const kinds = { system:'시스템', world:'세계관', character:'인물', other:'기타' };
export const defaultColors = { system:'#a78bfa', world:'#38bdf8', character:'#34d399', other:'#fbbf24' };

export type PromptSplitStrategy = 'single' | 'markdown' | 'xml' | 'divider' | 'paragraph';

export const promptSplitStrategies: { value: PromptSplitStrategy; label: string; hint: string }[] = [
  { value: 'single', label: '한 블록으로', hint: '전체 본문을 하나의 블록에 넣어요.' },
  { value: 'markdown', label: '제목(#) 기준', hint: '#, ##, ### 마크다운 제목마다 나눠요.' },
  { value: 'xml', label: '태그(<...>) 기준', hint: '<world>...</world> 같은 태그 섹션마다 나눠요.' },
  { value: 'divider', label: '구분선(---) 기준', hint: '---, ===, *** 구분선마다 나눠요.' },
  { value: 'paragraph', label: '빈 줄 기준', hint: '빈 줄로 나뉜 문단마다 나눠요.' },
];

function makePartId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `part-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createPromptPart(
  body = '',
  overrides: Partial<Omit<PromptPart, 'id' | 'body'>> = {},
): PromptPart {
  return {
    id: makePartId(),
    name: overrides.name ?? '',
    type: overrides.type ?? 'system',
    ...(overrides.scope && overrides.scope !== 'common' ? { scope: overrides.scope } : {}),
    body,
  };
}

function inferPartType(name: string): PromptPart['type'] {
  const lower = name.trim().toLowerCase();
  if (!lower) return 'system';
  if (/(세계관|배경|설정|장소|시대|world|setting|lore|location)/i.test(lower)) return 'world';
  if (/(인물|캐릭터|등장인물|성격|프로필|character|char|npc|persona|cast)/i.test(lower)) return 'character';
  if (/(시스템|규칙|지침|출력|형식|문체|system|rule|instruction|format|style|guide)/i.test(lower)) return 'system';
  return 'system';
}

export function splitTextIntoParts(text: string, strategy: PromptSplitStrategy): PromptPart[] {
  const trimmed = text.trim();
  if (!trimmed || strategy === 'single') {
    return [createPromptPart(text)];
  }

  if (strategy === 'markdown') {
    const lines = text.split('\n');
    const sections: { name: string; lines: string[] }[] = [];
    let current: { name: string; lines: string[] } = { name: '', lines: [] };
    for (const line of lines) {
      const match = line.match(/^#{1,3}\s+(.+?)\s*#*$/);
      if (match) {
        if (current.lines.join('\n').trim()) sections.push(current);
        current = { name: match[1].trim(), lines: [line] };
      } else {
        current.lines.push(line);
      }
    }
    if (current.lines.join('\n').trim()) sections.push(current);
    if (sections.length <= 1) return [createPromptPart(text, sections[0]?.name ? { name: sections[0].name, type: inferPartType(sections[0].name) } : {})];
    return sections.map(section => createPromptPart(section.lines.join('\n').trim(), {
      name: section.name,
      type: inferPartType(section.name),
    }));
  }

  if (strategy === 'xml') {
    const tagRe = /<([A-Za-z0-9가-힣_-]+)(?:\s[^>]*)?>[\s\S]*?<\/\1>/g;
    const parts: PromptPart[] = [];
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = tagRe.exec(text)) !== null) {
      const before = text.slice(lastIndex, match.index).trim();
      if (before) parts.push(createPromptPart(before));
      const tagName = match[1].trim();
      parts.push(createPromptPart(match[0].trim(), {
        name: tagName,
        type: inferPartType(tagName),
      }));
      lastIndex = match.index + match[0].length;
    }
    const after = text.slice(lastIndex).trim();
    if (after) parts.push(createPromptPart(after));
    return parts.length > 0 ? parts : [createPromptPart(text)];
  }

  if (strategy === 'divider') {
    const chunks = text
      .split(/\r?\n\s*(?:---+|\*\*\*+|===+)\s*\r?\n/)
      .map(chunk => chunk.trim())
      .filter(Boolean);
    if (chunks.length <= 1) return [createPromptPart(text)];
    return chunks.map(chunk => createPromptPart(chunk));
  }

  // paragraph
  const paragraphs = text
    .split(/\r?\n\s*\r?\n/)
    .map(chunk => chunk.trim())
    .filter(Boolean);
  if (paragraphs.length <= 1) return [createPromptPart(text)];
  return paragraphs.map(chunk => createPromptPart(chunk));
}

export interface SmartMergeResult {
  parts: PromptPart[];
  updatedCount: number;
  preservedStageCount: number;
}

function findAnchorSpan(text: string, body: string, from: number): { start: number; end: number } | null {
  if (!body) return null;
  const exact = text.indexOf(body, from);
  if (exact >= 0) return { start: exact, end: exact + body.length };

  const trimmed = body.trim();
  if (trimmed.length >= 16) {
    const trimmedHit = text.indexOf(trimmed, from);
    if (trimmedHit >= 0) return { start: trimmedHit, end: trimmedHit + trimmed.length };
  }

  const lines = trimmed.split('\n').map(line => line.trim()).filter(Boolean);
  const firstLine = lines[0] ?? '';
  if (firstLine.length >= 12) {
    const start = text.indexOf(firstLine, from);
    if (start >= 0) {
      const lastLine = lines.length > 1 ? lines[lines.length - 1] : '';
      if (lastLine.length >= 12) {
        const endHit = text.indexOf(lastLine, start + firstLine.length);
        if (endHit >= 0) return { start, end: endHit + lastLine.length };
      }
      return { start, end: Math.min(text.length, start + trimmed.length) };
    }
  }
  return null;
}

function distributeSegment(segment: string, count: number): string[] {
  const cleaned = segment.trim();
  if (count <= 0) return [];
  if (count === 1) return [cleaned];
  if (!cleaned) return Array.from({ length: count }, () => '');

  const paragraphs = cleaned.split(/\r?\n\s*\r?\n/).map(p => p.trim()).filter(Boolean);
  if (paragraphs.length >= count) {
    const result: string[] = [];
    let cursor = 0;
    for (let i = 0; i < count; i++) {
      const remainingSlots = count - i;
      const take = i === count - 1
        ? paragraphs.length - cursor
        : Math.max(1, Math.floor((paragraphs.length - cursor) / remainingSlots));
      result.push(paragraphs.slice(cursor, cursor + take).join('\n\n'));
      cursor += take;
    }
    return result;
  }

  return Array.from({ length: count }, (_, i) => paragraphs[i] ?? '');
}

/**
 * Reconciles edited plain legacy text back into existing blocks while preserving
 * block metadata (id, name, type, scope) and untouched stage-only blocks.
 */
export function mergeTextIntoParts(existingParts: PromptPart[], text: string): SmartMergeResult {
  const preservedStageCount = existingParts.filter(p => normalizePromptScope(p.scope) === 'stage').length;
  const standardIndices = existingParts.flatMap((part, i) => {
    const scope = normalizePromptScope(part.scope);
    return scope === 'common' || scope === 'standard' ? [i] : [];
  });

  if (standardIndices.length === 0) {
    if (!text.trim()) {
      return { parts: existingParts.slice(), updatedCount: 0, preservedStageCount };
    }
    return {
      parts: [createPromptPart(text), ...existingParts],
      updatedCount: 1,
      preservedStageCount,
    };
  }

  if (standardIndices.length === 1) {
    const idx = standardIndices[0];
    const next = existingParts.map((part, i) => i === idx ? { ...part, body: text } : part);
    const updatedCount = existingParts[idx].body === text ? 0 : 1;
    return { parts: next, updatedCount, preservedStageCount };
  }

  const anchors: ({ start: number; end: number } | null)[] = [];
  let cursor = 0;
  for (const idx of standardIndices) {
    const body = existingParts[idx].body;
    const span = body.trim() ? findAnchorSpan(text, body, cursor) : null;
    if (span) {
      anchors.push(span);
      cursor = span.end;
    } else {
      anchors.push(null);
    }
  }

  const matchedPositions = anchors.flatMap((span, pos) => span ? [pos] : []);
  const nextBodies = new Map<number, string>();

  if (matchedPositions.length === 0) {
    const distributed = distributeSegment(text, standardIndices.length);
    standardIndices.forEach((idx, pos) => nextBodies.set(idx, distributed[pos] ?? ''));
  } else {
    // Prefix before first anchor
    const firstPos = matchedPositions[0];
    const firstSpan = anchors[firstPos]!;
    const prefix = text.slice(0, firstSpan.start).trim();
    if (firstPos === 0) {
      const firstBody = text.slice(0, firstSpan.end).trim();
      nextBodies.set(standardIndices[0], firstBody);
    } else {
      const distributed = distributeSegment(prefix, firstPos);
      for (let p = 0; p < firstPos; p++) {
        nextBodies.set(standardIndices[p], distributed[p] ?? '');
      }
      nextBodies.set(standardIndices[firstPos], text.slice(firstSpan.start, firstSpan.end));
    }

    // Segments between consecutive matched anchors
    for (let m = 0; m < matchedPositions.length - 1; m++) {
      const leftPos = matchedPositions[m];
      const rightPos = matchedPositions[m + 1];
      const leftSpan = anchors[leftPos]!;
      const rightSpan = anchors[rightPos]!;
      const gapText = text.slice(leftSpan.end, rightSpan.start).trim();
      const missingCount = rightPos - leftPos - 1;

      if (missingCount === 0) {
        if (gapText) {
          const prevLeft = nextBodies.get(standardIndices[leftPos]) ?? text.slice(leftSpan.start, leftSpan.end);
          nextBodies.set(standardIndices[leftPos], prevLeft ? `${prevLeft}\n\n${gapText}` : gapText);
        }
      } else {
        const distributed = distributeSegment(gapText, missingCount);
        for (let offset = 0; offset < missingCount; offset++) {
          nextBodies.set(standardIndices[leftPos + 1 + offset], distributed[offset] ?? '');
        }
      }
      nextBodies.set(standardIndices[rightPos], text.slice(rightSpan.start, rightSpan.end));
    }

    // Suffix after last anchor
    const lastPos = matchedPositions[matchedPositions.length - 1];
    const lastSpan = anchors[lastPos]!;
    const suffix = text.slice(lastSpan.end).trim();
    const trailingCount = standardIndices.length - 1 - lastPos;
    if (trailingCount === 0) {
      if (suffix) {
        const prevLast = nextBodies.get(standardIndices[lastPos]) ?? text.slice(lastSpan.start, lastSpan.end);
        nextBodies.set(standardIndices[lastPos], prevLast ? `${prevLast}\n\n${suffix}` : suffix);
      }
    } else {
      const distributed = distributeSegment(suffix, trailingCount);
      for (let offset = 0; offset < trailingCount; offset++) {
        nextBodies.set(standardIndices[lastPos + 1 + offset], distributed[offset] ?? '');
      }
    }
  }

  let updatedCount = 0;
  const nextParts = existingParts.map((part, i) => {
    if (!nextBodies.has(i)) return part;
    const nextBody = nextBodies.get(i)!;
    if (nextBody !== part.body) updatedCount += 1;
    return { ...part, body: nextBody };
  });

  return { parts: nextParts, updatedCount, preservedStageCount };
}

export function splitPartAt(
  parts: PromptPart[],
  index: number,
  offset: number,
): { parts: PromptPart[]; createdId: string } | null {
  const target = parts[index];
  if (!target) return null;
  const clamped = Math.max(0, Math.min(offset, target.body.length));
  const before = target.body.slice(0, clamped).replace(/\s+$/, '');
  const after = target.body.slice(clamped).replace(/^\s+/, '');
  const created = createPromptPart(after, {
    name: target.name.trim() ? `${target.name.trim()} (2)` : '',
    type: target.type,
    scope: normalizePromptScope(target.scope),
  });
  const next = [
    ...parts.slice(0, index),
    { ...target, body: before },
    created,
    ...parts.slice(index + 1),
  ];
  return { parts: next, createdId: created.id };
}

export function mergeAdjacentParts(parts: PromptPart[], firstIndex: number, secondIndex: number): PromptPart[] {
  const first = parts[firstIndex];
  const second = parts[secondIndex];
  if (!first || !second || firstIndex === secondIndex) return parts;
  const combined = [first.body.trim(), second.body.trim()].filter(Boolean).join('\n\n');
  return parts
    .map((part, i) => i === firstIndex ? { ...part, body: combined } : part)
    .filter((_, i) => i !== secondIndex);
}

