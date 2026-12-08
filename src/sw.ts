/// <reference lib="webworker" />

import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { registerQuotaErrorCallback, clientsClaim } from 'workbox-core';
import { CacheExpiration, ExpirationPlugin } from 'workbox-expiration';
import { cleanupOutdatedCaches, matchPrecache, precacheAndRoute } from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { CacheFirst } from 'workbox-strategies';
import {
  CHAT_IMAGE_CACHE_PREFIX, EXTERNAL_IMAGE_PATH, IMAGE_REVISION_PARAM, THUMBNAIL_PATH_PREFIX, WORK_THUMBNAIL_CACHE_PREFIX,
} from './lib/imageCache';

import { createImageCacheRuntime } from './lib/imageCacheRuntime';
import { imageExpirationOptions, normalizeImageCachePolicy, IMAGE_CACHE_POLICY_MESSAGE } from './lib/imageCachePolicy';

declare let self: ServiceWorkerGlobalScope;

const IMAGE_CACHE_VERSION = 'v1';
const IMAGE_CACHE_NAME = `${CHAT_IMAGE_CACHE_PREFIX}${IMAGE_CACHE_VERSION}`;

// Cache by the complete URL, including the thumbnail upload version (?t=...).
// Unchanged images stay local; a newly uploaded thumbnail gets a new cache key.
const WORK_THUMBNAIL_CACHE_NAME = `${WORK_THUMBNAIL_CACHE_PREFIX}v1`;
const supabaseOrigin = (() => {
  const endpoint = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  if (!endpoint) return null;
  try {
    return new URL(endpoint).origin;
  } catch {
    return null;
  }
})();

// Keep the old worker and its precached route chunks alive for existing tabs.
// Immediate activation deletes those chunks while React still references them.
clientsClaim();
// An installed app opens at `/`. Prefer the current entry document online,
// even while a new worker is waiting for an older, still-open tab to close.
registerRoute(
  ({ request, sameOrigin, url }) => request.mode === 'navigate' && sameOrigin && (url.pathname === '/' || url.pathname === '/index.html'),
  async ({ request }) => {
    const response = await fetch(request, { cache: 'no-cache' }).catch(() => undefined);
    if (response && response.status < 500) return response;
    return (await matchPrecache('/index.html')) ?? response ?? Response.error();
  },
);
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

const imageRuntime = createImageCacheRuntime(caches, new URL('/__image-cache-policy', self.location.origin).href,
  policy => new CacheExpiration(IMAGE_CACHE_NAME, imageExpirationOptions(policy)));
registerQuotaErrorCallback(() => imageRuntime.clear(() => caches.delete(IMAGE_CACHE_NAME)));
self.addEventListener('message', event => {
  if (event.data?.type !== IMAGE_CACHE_POLICY_MESSAGE) return;
  event.waitUntil(imageRuntime.set(normalizeImageCachePolicy(event.data.policy)).then(
    () => event.ports[0]?.postMessage({ ok: true }),
    () => event.ports[0]?.postMessage({ ok: false, error: '캐시 설정을 적용하지 못했습니다.' }),
  ));
});
const externalImageStrategy = new CacheFirst({
  cacheName: IMAGE_CACHE_NAME,
  plugins: [
    new CacheableResponsePlugin({ statuses: [0, 200] }),
    {
      // The original URL is fetched as-is, including signed query parameters.
      // Keep refreshed responses apart from writes still in flight at deletion.
      cacheKeyWillBeUsed: async ({ request, params }) => params?.cacheKey ?? request,
      cachedResponseWillBeUsed: async ({ request, cachedResponse }: { request: Request; cachedResponse?: Response }) =>
        imageRuntime.use(request.url, cachedResponse, async () => (await caches.open(IMAGE_CACHE_NAME)).delete(request)),
      cacheDidUpdate: async ({ request }: { request: Request }) => imageRuntime.updated(request.url),
    },
  ],
});

registerRoute(
  ({ request, url }) => request.destination === 'image'
    && url.origin === self.location.origin
    && url.pathname === EXTERNAL_IMAGE_PATH,
  async ({ event, url }) => {
    const source = url.searchParams.get('url');
    if (!source) return Response.error();

    let externalUrl: URL;
    try {
      externalUrl = new URL(source);
    } catch {
      return Response.error();
    }

    if (!['http:', 'https:'].includes(externalUrl.protocol) || externalUrl.origin === self.location.origin) {
      return Response.error();
    }

    const request = new Request(externalUrl.href, {
      mode: 'no-cors',
      credentials: 'include',
      cache: 'reload',
    });

    try {
      return await externalImageStrategy.handle({
        event,
        request,
        params: url.searchParams.has(IMAGE_REVISION_PARAM) ? { cacheKey: url.href } : undefined,
      });
    } catch {
      // If Cache Storage, quota management, or Workbox fails, preserve the
      // ordinary network path. Opaque responses are valid here and above.
      return fetch(request);
    }
  },
  'GET',
);

// Work thumbnails are currently stored as <owner>/<work-id>.<extension>.
// Match the owner + work id rather than the full URL, so even a change from
// PNG to WebP removes the previous thumbnail's cached copies.

function workThumbnailId(imageUrl: string): string | null {
  try {
    const { pathname } = new URL(imageUrl);
    if (!pathname.startsWith(THUMBNAIL_PATH_PREFIX)) return null;
    const path = pathname.slice(THUMBNAIL_PATH_PREFIX.length);
    const match = /^([^/]+)\/([^/]+)\.[^/.]+$/.exec(path);
    return match ? `${match[1]}/${match[2]}` : null;
  } catch {
    return null;
  }
}

function thumbnailVersion(imageUrl: string, parameter: string): number {
  const version = Number(new URL(imageUrl).searchParams.get(parameter));
  return Number.isSafeInteger(version) && version > 0 ? version : 0;
}

// Cleanup only after the replacement was successfully placed in the cache.
// If two versions download simultaneously, keep the highest ?t= timestamp,
// not whichever response happened to arrive last.
const removeReplacedThumbnails = {
  async cacheDidUpdate({ cacheName, request }: { cacheName: string; request: Request }) {
    const workId = workThumbnailId(request.url);
    if (!workId) return;
    try {
      const cache = await caches.open(cacheName);
      const sameWork = (await cache.keys()).filter((entry) => workThumbnailId(entry.url) === workId);
      if (sameWork.length < 2) return;

      const newest = sameWork.reduce((latest, entry) => {
        const uploadOrder = thumbnailVersion(entry.url, 't') - thumbnailVersion(latest.url, 't');
        const refreshOrder = thumbnailVersion(entry.url, IMAGE_REVISION_PARAM) - thumbnailVersion(latest.url, IMAGE_REVISION_PARAM);
        const order = uploadOrder || refreshOrder;
        if (order > 0 || (order === 0 && entry.url === request.url)) {
          return entry;
        }
        return latest;
      });
      await Promise.all(sameWork.filter((entry) => entry.url !== newest.url).map((entry) => cache.delete(entry)));
    } catch {
      // Storage eviction or cleanup failures should never break image loading.
    }
  },
};

// Only cache public work thumbnails from this application's Supabase project.
// CacheFirst prevents additional Supabase egress for repeat views; unlike the
// markdown-image cache, entries have no time-based expiry. Browsers may still
// evict cached data under storage pressure.
const workThumbnailStrategy = new CacheFirst({
  cacheName: WORK_THUMBNAIL_CACHE_NAME,
  fetchOptions: { cache: 'reload' },
  plugins: [
    new CacheableResponsePlugin({ statuses: [0, 200] }),
    new ExpirationPlugin({
      maxEntries: 100,
      purgeOnQuotaError: true,
    }),
    removeReplacedThumbnails,
  ],
});

registerRoute(
  ({ request, url }) => request.destination === 'image'
    && url.origin === supabaseOrigin
    && url.pathname.startsWith('/storage/v1/object/public/thumbnails/'),
  workThumbnailStrategy,
  'GET',
);

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) => Promise.all(
      names
        .filter((name) =>
          (name.startsWith(CHAT_IMAGE_CACHE_PREFIX) && name !== IMAGE_CACHE_NAME)
          || (name.startsWith(WORK_THUMBNAIL_CACHE_PREFIX) && name !== WORK_THUMBNAIL_CACHE_NAME),
        )
        .map((name) => caches.delete(name)),
    )),
  );
});
