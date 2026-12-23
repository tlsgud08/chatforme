import { useState, useSyncExternalStore, type CSSProperties } from 'react';
import { chatImageSource, imageCacheRevision, subscribeImageCacheRevision } from '@/lib/imageCache';

function subscribeToController(listener: () => void) {
  navigator.serviceWorker?.addEventListener('controllerchange', listener);
  return () => navigator.serviceWorker?.removeEventListener('controllerchange', listener);
}

type MarkdownImageProps = {
  src?: string;
  alt?: string;
  title?: string;
  width?: number | string;
  height?: number | string;
  style?: CSSProperties;
  className?: string;
  referrerPolicy?: React.HTMLAttributeReferrerPolicy;
};

/** Uses the shared service-worker image cache for Markdown images. */
export default function MarkdownImage({ src = '', alt = '', className = 'my-2 block h-auto max-w-full', ...props }: MarkdownImageProps) {
  const generation = useSyncExternalStore(subscribeImageCacheRevision, imageCacheRevision, () => 0);
  const controlled = useSyncExternalStore(subscribeToController, () => !!navigator.serviceWorker?.controller, () => false);
  const cachedSrc = controlled ? chatImageSource(src, window.location.href, generation) : src;
  const [failedSrc, setFailedSrc] = useState<string>();
  const displaySrc = failedSrc === cachedSrc ? src : cachedSrc;

  return (
    <img
      {...props}
      src={displaySrc}
      alt={alt}
      className={className}
      loading="lazy"
      onError={() => {
        // Preserve ordinary image loading if the worker cannot load this URL.
        if (displaySrc !== src) setFailedSrc(cachedSrc);
      }}
    />
  );
}
