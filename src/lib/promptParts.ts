export interface PromptPart {
  id: string;
  name: string;
  type: 'system' | 'world' | 'character' | 'other' | `custom-${string}`;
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

export function joinParts(parts: PromptPart[]) {
  return parts.map(part => part.body).filter(body => body.trim()).join('\n\n');
}

export function swapParts(parts: PromptPart[], index: number, target: number) {
  const next = parts.slice();
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export const kinds = { system:'시스템', world:'세계관', character:'인물', other:'기타' };
export const defaultColors = { system:'#a78bfa', world:'#38bdf8', character:'#34d399', other:'#fbbf24' };
