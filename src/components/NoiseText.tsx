import { memo, useContext, useEffect, useRef, type CSSProperties } from 'react';
import { initialNoiseText, observeNoiseText } from '@/lib/noiseTextAnimation';
import { SpoilerConcealed } from './Spoiler';

export default memo(function NoiseText({ length }: { length: number }) {
  const element = useRef<HTMLSpanElement>(null);
  const concealed = useContext(SpoilerConcealed);

  useEffect(() => {
    const target = element.current;
    const text = target?.firstChild;
    if (concealed || !target || !(text instanceof Text)) return;
    return observeNoiseText(target, text, length);
  }, [concealed, length]);

  return <span className="chat-noise-text" role="img" aria-label="판독할 수 없는 글자"
    style={{ '--noise-text-length': length } as CSSProperties}><span ref={element} aria-hidden="true">{initialNoiseText.slice(0, length)}</span></span>;
});
