export interface PromptPart {
  id: string;
  name: string;
  type: 'system' | 'world' | 'character';
  body: string;
}
export interface PromptDocument {
  mode: 'legacy' | 'parts';
  parts: PromptPart[];
}

export function joinParts(parts: PromptPart[]) {
  return parts.map(part => part.body).filter(body => body.trim()).join('\n\n');
}

export function movePart(parts: PromptPart[], index: number, delta: number) {
  const next = parts.slice();
  const [part] = next.splice(index, 1);
  next.splice(index + delta, 0, part);
  return next;
}
