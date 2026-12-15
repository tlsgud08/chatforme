import { attention } from 'micromark-core-commonmark';
import type { Code, Construct, Extension, State, Tokenizer } from 'micromark-util-types';
import type { Extension as MdastExtension } from 'mdast-util-from-markdown';
import type { Processor } from 'unified';
import { defaultNoiseTextConfig, noiseTextTagPrefix } from './noiseTextConfig';

const asterisk = 42;
const openingBrace = 123;
const closingBrace = 125;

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

function noiseTextConstruct(maxLength: number): Construct {
  const tokenize: Tokenizer = function (effects, ok, nok) {
    let prefixIndex = 0;
    let length = 0;
    return readPrefix;

    function readPrefix(code: Code): State | undefined {
      if (code !== noiseTextTagPrefix.charCodeAt(prefixIndex)) return nok(code);
      if (prefixIndex === 0) effects.enter('noiseText');
      effects.consume(code);
      prefixIndex += 1;
      return prefixIndex === noiseTextTagPrefix.length ? readLength : readPrefix;
    }

    function readLength(code: Code): State | undefined {
      if (code === closingBrace && length > 0) {
        effects.consume(code);
        return finish;
      }
      if (code === null || code < 48 || code > 57 || (length === 0 && code === 48)) return nok(code);
      length = length * 10 + code - 48;
      if (length > maxLength) return nok(code);
      effects.consume(code);
      return readLength;
    }

    function finish(code: Code): State | undefined {
      if (code === closingBrace) return nok(code);
      effects.exit('noiseText');
      return ok(code);
    }
  };

  return { name: 'noiseText', previous: code => code !== openingBrace, tokenize, resolveTo(events, context) {
    // An adjacent valid tag stands for text when asterisks determine emphasis.
    const preceding = events[events.length - 3];
    if (preceding?.[0] === 'exit' && preceding[1].type === 'attentionSequence' &&
        context.sliceSerialize(preceding[1]).charCodeAt(0) === asterisk) preceding[1]._open = true;
    return events;
  } };
}

const noiseTextAttention: Construct = {
  ...attention,
  tokenize(effects, ok, nok) {
    const preceding = this.events[this.events.length - 1];
    if (preceding?.[0] !== 'exit' || preceding[1].type !== 'noiseText') return attention.tokenize.call(this, effects, ok, nok);
    return attention.tokenize.call(this, effects, code => {
      const sequence = this.events[this.events.length - 1]?.[1];
      if (sequence?.type === 'attentionSequence') sequence._close = true;
      return ok(code);
    }, nok);
  },
};

const mdast: MdastExtension = {
  enter: {
    noiseText(token) {
      const length = Number(this.sliceSerialize(token).slice(noiseTextTagPrefix.length, -1));
      this.enter({ type: 'noiseText', data: { hName: 'span', hProperties: { 'data-noise-text': length } } }, token);
    },
  },
  exit: { noiseText(token) { this.exit(token); } },
};

export default function remarkNoiseText(this: Processor, { maxLength = defaultNoiseTextConfig.max_length } = {}) {
  const syntax: Extension = { text: { [asterisk]: noiseTextAttention, [openingBrace]: noiseTextConstruct(maxLength) } };
  const data = this.data();
  (data.micromarkExtensions ??= []).push(syntax);
  (data.fromMarkdownExtensions ??= []).push(mdast);
}
