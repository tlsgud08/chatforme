export const noiseTextTagPrefix = '{noise=';

export const minNoiseTextRate = 1;
export const maxNoiseTextRate = 60;
export const minNoiseTextLength = 1;
export const maxNoiseTextLength = 100;

export interface NoiseTextConfig {
  frames_per_second: number;
  max_length: number;
}

export const defaultNoiseTextConfig: NoiseTextConfig = { frames_per_second: 18, max_length: 20 };

export function isNoiseTextRate(rate: unknown): rate is number {
  return typeof rate === 'number' && Number.isInteger(rate) && rate >= minNoiseTextRate && rate <= maxNoiseTextRate;
}

export function isNoiseTextLength(length: unknown): length is number {
  return typeof length === 'number' && Number.isInteger(length) && length >= minNoiseTextLength && length <= maxNoiseTextLength;
}

/** Code contents are literal Markdown strings; recognize only the same complete,
 * single-brace positive-length tags as the ordinary Markdown tokenizer. */
export function splitNoiseCodeText(value: string, maxLength: number): Array<string | number> {
  if (!value.includes(noiseTextTagPrefix)) return [value];
  const parts: Array<string | number> = [];
  let cursor = 0;
  for (const match of value.matchAll(/\{noise=([1-9][0-9]{0,2})\}/g)) {
    const index = match.index;
    const end = index + match[0].length;
    const length = Number(match[1]);
    if (value[index - 1] === '{' || value[end] === '}' || !isNoiseTextLength(length) || length > maxLength) continue;
    if (index > cursor) parts.push(value.slice(cursor, index));
    parts.push(length);
    cursor = end;
  }
  if (cursor < value.length) parts.push(value.slice(cursor));
  return parts.length ? parts : [value];
}
