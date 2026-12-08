import type { PhrasingContent, PhrasingContentMap, Root, RootContent } from 'mdast';
import type { Extension, Tokenizer, Code } from 'micromark-util-types';
import type { Extension as MdastExtension } from 'mdast-util-from-markdown';
import type { Processor } from 'unified';

declare module 'micromark-util-types' {
  interface TokenTypeMap { spoilerDelimiter: 'spoilerDelimiter'; }
}
declare module 'unified' {
  interface Data { micromarkExtensions?: Extension[]; fromMarkdownExtensions?: MdastExtension[]; }
}
declare module 'mdast' {
  interface RootContentMap {
    spoiler: PhrasingContentMap['spoiler'];
    spoilerDelimiter: PhrasingContentMap['spoilerDelimiter'];
  }
  interface PhrasingContentMap {
    spoiler: { type: 'spoiler'; children: PhrasingContent[]; data: { hName: string; hProperties: Record<string, string> } };
    spoilerDelimiter: { type: 'spoilerDelimiter' };
  }
}

// Tokenize only literal delimiters. Markdown resolves links and formatting before
// the tree transformer pairs any delimiters, so no pair can cross a container.
const tokenize: Tokenizer = function (effects, ok, nok) {
  return first;
  function first(code: Code) {
    if (code !== 124) return nok(code);
    effects.enter('spoilerDelimiter');
    effects.consume(code);
    return second;
  }
  function second(code: Code) {
    if (code !== 124) return nok(code);
    effects.consume(code);
    effects.exit('spoilerDelimiter');
    return ok;
  }
};

const syntax: Extension = { text: { 124: { name: 'spoiler', tokenize } } };
const mdast: MdastExtension = {
  enter: { spoilerDelimiter(token) { this.enter({ type: 'spoilerDelimiter' }, token); } },
  exit: { spoilerDelimiter(token) { this.exit(token); } },
};

function wrapSpoiler(children: PhrasingContent[]): PhrasingContentMap['spoiler'] {
  return { type: 'spoiler', children, data: { hName: 'span', hProperties: { 'data-spoiler': '' } } };
}

function transformSpoilers(node: Root | RootContent, streaming: boolean): void {
  if (!('children' in node)) return;
  const children: RootContent[] = node.children;
  for (const child of children) transformSpoilers(child, streaming);
  if (!children.some(child => child.type === 'spoilerDelimiter')) return;

  const original = children.splice(0);
  let pending: PhrasingContent[] | undefined;
  for (const child of original) {
    if (child.type === 'spoilerDelimiter') {
      if (pending) {
        children.push(wrapSpoiler(pending));
        pending = undefined;
      } else pending = [];
    } else if (pending) {
      // Literal delimiters are inline tokens, so siblings here are phrasing content.
      pending.push(child as PhrasingContent);
    } else children.push(child);
  }
  if (pending) {
    if (streaming) children.push(wrapSpoiler(pending));
    else {
      children.push({ type: 'text', value: '||' });
      for (const child of pending) children.push(child);
    }
  }
}

export default function remarkSpoiler(this: Processor, { streaming = false }: { streaming?: boolean } = {}) {
  const data = this.data();
  (data.micromarkExtensions ??= []).push(syntax);
  (data.fromMarkdownExtensions ??= []).push(mdast);
  return (tree: Root) => transformSpoilers(tree, streaming);
}
