import { useState, useSyncExternalStore } from 'react';
import { chatImageSource, imageCacheRevision, subscribeImageCacheRevision } from '@/lib/imageCache';

function subscribeToController(listener: () => void) {
  navigator.serviceWorker?.addEventListener('controllerchange', listener);
  return () => navigator.serviceWorker?.removeEventListener('controllerchange', listener);
}

type MarkdownImageProps = {
  src?: string;
  alt?: string;
};

/** Restricts the service-worker image cache to images rendered from chat Markdown. */
export default function MarkdownImage({ src = '', alt = '' }: MarkdownImageProps) {
  const generation = useSyncExternalStore(subscribeImageCacheRevision, imageCacheRevision, () => 0);
  const controlled = useSyncExternalStore(subscribeToController, () => !!navigator.serviceWorker?.controller, () => false);
  const cachedSrc = controlled ? chatImageSource(src, window.location.href, generation) : src;
  const [failedSrc, setFailedSrc] = useState<string>();
  const displaySrc = failedSrc === cachedSrc ? src : cachedSrc;

  return (
    <img
      src={displaySrc}
      alt={alt}
      className="my-2 block h-auto max-w-full"
      loading="lazy"
      onError={() => {
        // Preserve ordinary image loading if the worker cannot load this URL.
        if (displaySrc !== src) setFailedSrc(cachedSrc);
      }}
    />
  );
}
