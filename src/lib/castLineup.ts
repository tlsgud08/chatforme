import { imageCacheRevision } from './imageCache';
import {
  isValidExternalImageUrl,
  resolveCharacterDefaultImageUrl,
  stageStandingRenderScale,
  type StageCharacter,
  type StageCharacterResolutionContext,
} from './stageConfig';

type Bounds = NonNullable<StageCharacter['standing_bounds']>;
const measured = new Map<string, Bounds>();
const pending = new Map<string, Promise<Bounds | undefined>>();
const cacheKey = (url: string) => imageCacheRevision() + ':' + url;

export function castMembers(
  characters: StageCharacter[],
  context?: StageCharacterResolutionContext | null,
) {
  return characters.filter(c => !c.hide_from_cast && isValidExternalImageUrl(resolveCharacterDefaultImageUrl(c, context)));
}

// Read strips at native resolution. Even a single nontransparent pixel counts.
function scan(image: HTMLImageElement): Bounds | undefined {
  const { naturalWidth: width, naturalHeight: height } = image;
  if (!width || !height || width > 16384 || width * height > 32_000_000) return;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = 64;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  for (let y = 0; y < height; y += 64) {
    const rows = Math.min(height - y, 64);
    ctx.clearRect(0, 0, width, rows);
    ctx.drawImage(image, 0, y, width, rows, 0, 0, width, rows);
    const pixels = ctx.getImageData(0, 0, width, rows).data;
    for (let i = 3; i < pixels.length; i += 4) {
      if (pixels[i]) return { top: (y + Math.floor(i / (4 * width))) / height, aspect: width / height };
    }
  }
  return { top: 1, aspect: width / height };
}

function measure(url: string) {
  const key = cacheKey(url);
  const existing = pending.get(key);
  if (existing) return existing;
  const task = new Promise<Bounds | undefined>(resolve => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.referrerPolicy = 'no-referrer';
    const timer = window.setTimeout(() => { image.src = ''; resolve(undefined); }, 8000);
    image.onerror = () => { clearTimeout(timer); resolve(undefined); };
    image.onload = () => {
      clearTimeout(timer);
      try {
        const bounds = scan(image);
        if (bounds) {
          if (measured.size >= 512) measured.delete(measured.keys().next().value!);
          measured.set(key, bounds);
        }
        resolve(bounds);
      } catch { resolve(undefined); }
    };
    image.src = url;
  }).finally(() => pending.delete(key));
  pending.set(key, task);
  return task;
}

export function withCastBounds(
  c: StageCharacter,
  context?: StageCharacterResolutionContext | null,
): StageCharacter {
  const url = resolveCharacterDefaultImageUrl(c, context);
  const bounds = c.standing_bounds ?? (url ? measured.get(cacheKey(url)) : undefined);
  return bounds ? { ...c, standing_bounds: bounds } : c;
}

export async function measureCast(
  characters: StageCharacter[],
  signal: AbortSignal,
  context?: StageCharacterResolutionContext | null,
) {
  const queue = [...new Set(castMembers(characters, context).filter(c => !withCastBounds(c, context).standing_bounds)
    .map(c => resolveCharacterDefaultImageUrl(c, context)).filter(Boolean))];
  let next = 0;
  async function worker() {
    while (!signal.aborted && next < queue.length) await measure(queue[next++]);
  }
  await Promise.all([worker(), worker(), worker()]);
  return castMembers(characters, context).map(c => withCastBounds(c, context));
}

// Units are unscaled multi-character slot heights, measured up from the stage bottom.
// The common landscape slot height and bottom offset cancel when comparing characters.
export function arrangeCast(characters: StageCharacter[]) {
  return characters.filter(c => c.standing_bounds?.top !== 1).map(character => {
    const scale = stageStandingRenderScale(character.scale);
    const bottom = -character.offset_y / 100;
    const peak = bottom + scale * (1 - (character.standing_bounds?.top ?? 0));
    return { character, scale, bottom, peak };
  }).sort((a, b) => a.peak - b.peak);
}
