import { useSyncExternalStore, type ImgHTMLAttributes } from 'react';
import { imageCacheRevision, subscribeImageCacheRevision, workThumbnailSource } from '@/lib/imageCache';

export default function WorkThumbnail({ src, ...props }: ImgHTMLAttributes<HTMLImageElement> & { src: string }) {
  const revision = useSyncExternalStore(subscribeImageCacheRevision, imageCacheRevision, () => 0);
  return <img {...props} src={workThumbnailSource(src, import.meta.env.VITE_SUPABASE_URL, revision)} />;
}
