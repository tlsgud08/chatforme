import type { Code, Extension, State, Tokenizer } from 'micromark-util-types';
import type { Extension as MdastExtension } from 'mdast-util-from-markdown';
import type { Processor } from 'unified';

const prefix = '{{noisetext=';
export const maxNoiseTextLength = 20;

declare module 'micromark-util-types' {
  interface TokenTypeMap { noiseText: 'noiseText'; }
}

declare module 'mdast' {
  interface RootContentMap { noiseText: PhrasingContentMap['noiseText']; }
  interface PhrasingContentMap {
    noiseText: {
      type: 'noiseText';
      data: { hName: 'span'; hProperties: { 'data-noise-text': number } };
    };
  }
}

const tokenize: Tokenizer = function (effects, ok, nok) {
  let prefixIndex = 0;
  let length = 0;
  return readPrefix;

  function readPrefix(code: Code): State | undefined {
    if (code !== prefix.charCodeAt(prefixIndex)) return nok(code);
    if (prefixIndex === 0) effects.enter('noiseText');
    effects.consume(code);
    prefixIndex += 1;
    return prefixIndex === prefix.length ? readLength : readPrefix;
  }

  function readLength(code: Code): State | undefined {
    if (code === 125 && length > 0) {
      effects.consume(code);
      return close;
    }
    if (code === null || code < 48 || code > 57 || (length === 0 && code === 48)) return nok(code);
    length = length * 10 + code - 48;
    if (length > maxNoiseTextLength) return nok(code);
    effects.consume(code);
    return readLength;
  }

  function close(code: Code): State | undefined {
    if (code !== 125) return nok(code);
    effects.consume(code);
    effects.exit('noiseText');
    return ok;
  }
};

const syntax: Extension = { text: { 123: { name: 'noiseText', tokenize } } };
const mdast: MdastExtension = {
  enter: {
    noiseText(token) {
      const length = Number(this.sliceSerialize(token).slice(prefix.length, -2));
      this.enter({ type: 'noiseText', data: { hName: 'span', hProperties: { 'data-noise-text': length } } }, token);
    },
  },
  exit: { noiseText(token) { this.exit(token); } },
};

export default function remarkNoiseText(this: Processor) {
  const data = this.data();
  (data.micromarkExtensions ??= []).push(syntax);
  (data.fromMarkdownExtensions ??= []).push(mdast);
}
