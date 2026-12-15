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
