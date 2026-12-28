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
  { value: 'standard', label: '일반 전용' },
  { value: 'stage', label: '스테이지 전용' },
];

export const kinds = { system:'시스템', world:'세계관', character:'인물', other:'기타' };
export const defaultColors = { system:'#a78bfa', world:'#38bdf8', character:'#34d399', other:'#fbbf24' };
