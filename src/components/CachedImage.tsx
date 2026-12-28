import { useState, useSyncExternalStore, type ImgHTMLAttributes } from 'react';
import { chatImageSource, imageCacheRevision, subscribeImageCacheRevision } from '@/lib/imageCache';

function subscribeToController(listener: () => void) {
  navigator.serviceWorker?.addEventListener('controllerchange', listener);
  return () => navigator.serviceWorker?.removeEventListener('controllerchange', listener);
}

export function useCachedImageUrl(src = ''): string {
  const generation = useSyncExternalStore(subscribeImageCacheRevision, imageCacheRevision, () => 0);
  const controlled = useSyncExternalStore(subscribeToController, () => !!navigator.serviceWorker?.controller, () => false);
  return controlled ? chatImageSource(src, window.location.href, generation) : src;
}

/**
 * Renders an `<img>` routed through the shared service-worker external image cache
 * when controlled, falling back to the original URL if the worker cannot serve it.
 */
export default function CachedImage({ src = '', onError, ...props }: ImgHTMLAttributes<HTMLImageElement>) {
  const cachedSrc = useCachedImageUrl(src);
  const [failedSrc, setFailedSrc] = useState<string>();
  const displaySrc = failedSrc === cachedSrc ? src : cachedSrc;

  return (
    <img
      {...props}
      src={displaySrc}
      onError={event => {
        if (displaySrc !== src) {
          setFailedSrc(cachedSrc);
          return;
        }
        onError?.(event);
      }}
    />
  );
}
