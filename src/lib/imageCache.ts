export const CHAT_IMAGE_CACHE_PREFIX = 'chat-markdown-images-';
export const WORK_THUMBNAIL_CACHE_PREFIX = 'work-thumbnails-';
export const EXTERNAL_IMAGE_PATH = '/__chat-external-image';
export const THUMBNAIL_PATH_PREFIX = '/storage/v1/object/public/thumbnails/';
export const IMAGE_REVISION_PARAM = '__image_reload';

const revisionKey = 'inuchat-image-cache-revision';
const revisionListeners = new Set<() => void>();

function readRevision(): number {
  try { return Number(globalThis.localStorage?.getItem(revisionKey)) || 0; }
  catch { return 0; }
}

let revision = readRevision();

export function imageCacheRevision(): number {
  return revision;
}

export function subscribeImageCacheRevision(listener: () => void): () => void {
  revisionListeners.add(listener);
  return () => revisionListeners.delete(listener);
}

function updateRevision(next: number) {
  if (next <= revision) return;
  revision = next;
  revisionListeners.forEach(listener => listener());
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => {
    if (event.key === revisionKey) updateRevision(Number(event.newValue) || 0);
  });
}

export function chatImageSource(src: string, page: string, generation: number): string {
  try {
    const origin = new URL(page).origin;
    const image = new URL(src, page);
    if (!src || !['http:', 'https:'].includes(image.protocol) || image.origin === origin) return src;
    const proxy = new URL(EXTERNAL_IMAGE_PATH, origin);
    proxy.searchParams.set('url', image.href);
    if (generation) proxy.searchParams.set(IMAGE_REVISION_PARAM, String(generation));
    return proxy.href;
  } catch {
    return src;
  }
}

export function workThumbnailSource(src: string, storageUrl: string | undefined, generation: number): string {
  if (!generation || !storageUrl) return src;
  try {
    const image = new URL(src);
    if (image.origin !== new URL(storageUrl).origin || !image.pathname.startsWith(THUMBNAIL_PATH_PREFIX)) return src;
    image.searchParams.set(IMAGE_REVISION_PARAM, String(generation));
    return image.href;
  } catch {
    return src;
  }
}

/** Clear only this browser's image caches, including obsolete versions. */
export async function clearImageCaches(): Promise<void> {
  const storage = globalThis.caches;
  if (!storage) throw new Error('Cache Storage is unavailable');

  const names = (await storage.keys()).filter((name) =>
    name.startsWith(CHAT_IMAGE_CACHE_PREFIX) || name.startsWith(WORK_THUMBNAIL_CACHE_PREFIX),
  );
  // Attempt both caches even if one deletion fails. Do not report a partial
  // cleanup as success, or touch app assets, account settings, or chat data.
  const results = await Promise.allSettled(names.map((name) => storage.delete(name)));
  if (results.some((result) => result.status === 'rejected')) {
    throw new Error('Image cache deletion failed');
  }

  // A different rendered URL makes already decoded images load again.
  const next = Math.max(Date.now(), revision + 1, readRevision() + 1);
  try { globalThis.localStorage?.setItem(revisionKey, String(next)); }
  catch { /* The current page can still refresh if device storage is blocked. */ }
  updateRevision(next);
}

/** Entry counts are exact; StorageManager values cover the whole site, not just images. */
export async function readImageCacheUsage() {
  let chatImages: number | null = null, thumbnails: number | null = null;
  let usage: number | null = null, quota: number | null = null;
  try {
    if (globalThis.caches) {
      const names = await caches.keys();
      const count = async (prefix: string) => (await Promise.all(names.filter(name => name.startsWith(prefix)).map(async name => (await (await caches.open(name)).keys()).length))).reduce((sum, n) => sum + n, 0);
      [chatImages, thumbnails] = await Promise.all([count(CHAT_IMAGE_CACHE_PREFIX), count(WORK_THUMBNAIL_CACHE_PREFIX)]);
    }
  } catch { /* Storage access can be denied independently of the estimate API. */ }
  try {
    const estimate = await globalThis.navigator?.storage?.estimate?.();
    usage = typeof estimate?.usage === 'number' ? estimate.usage : null;
    quota = typeof estimate?.quota === 'number' ? estimate.quota : null;
  } catch { /* Keep counts visible when quota estimates are unavailable. */ }
  return { chatImages, thumbnails, usage, quota };
}
