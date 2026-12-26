import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { loadInterfaceMode, subscribeInterfaceDesign } from '@/lib/interfacePreference';
import './InterfaceV2.css';

export function useV2() {
  return useSyncExternalStore(subscribeInterfaceDesign, loadInterfaceMode) === 'v2';
}

// Measure the actual tab widths so the moving highlight fits translated labels.
// Liquid mode uses gentle optical glide; Flat mode uses crisp linear deceleration with no overshoot.
export function SelectionLens({ current, flat = false }: { current: string; flat?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const lens = ref.current!, nav = lens.parentElement!;
    const update = () => {
      const tab = nav.querySelector<HTMLElement>('.is-active,[aria-pressed=true],[aria-current=page]');
      if (!tab || !tab.offsetWidth) { lens.hidden = true; return; }
      if (!lens.hidden && lens.offsetLeft === tab.offsetLeft && lens.offsetTop === tab.offsetTop &&
          lens.offsetWidth === tab.offsetWidth && lens.offsetHeight === tab.offsetHeight) return;
      const before = lens.getBoundingClientRect();
      lens.hidden = false;
      lens.style.width = tab.offsetWidth + 'px';
      lens.style.height = tab.offsetHeight + 'px';
      lens.style.top = tab.offsetTop + 'px';
      lens.style.left = tab.offsetLeft + 'px';
      lens.getAnimations?.().forEach(a => a.cancel());
      const dx = before.left - lens.getBoundingClientRect().left;
      const dy = before.top - lens.getBoundingClientRect().top;
      if (!before.width || (!dx && !dy) || typeof lens.animate !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      if (flat) {
        if (!dx && dy) {
          lens.animate(
            [{ transform: 'translateY(' + dy + 'px)' }, { transform: 'translateY(0)' }],
            { duration: 185, easing: 'cubic-bezier(.2,.9,.3,1)' },
          );
          return;
        }
        lens.animate(
          [
            { transform: 'translateX(' + dx + 'px) scaleX(' + before.width / tab.offsetWidth + ')' },
            { transform: 'translateX(0) scaleX(1)' },
          ],
          { duration: 185, easing: 'cubic-bezier(.2,.9,.3,1)' },
        );
        return;
      }
      if (!dx && dy) {
        lens.animate([
          { transform: 'translateY(' + dy + 'px)' },
          { transform: 'translateY(' + dy * 0.45 + 'px) scale(.99,1.04)', offset: 0.48 },
          { transform: 'translateY(0) scale(1)' },
        ], { duration: 280, easing: 'cubic-bezier(.22,1,.36,1)' });
        return;
      }
      lens.animate([
        { transform: 'translateX(' + dx + 'px) scaleX(' + before.width / tab.offsetWidth + ')' },
        { transform: 'translateX(' + dx * 0.45 + 'px) scale(1.05,.98)', offset: 0.48 },
        { transform: 'translateX(0) scale(1)' },
      ], { duration: 280, easing: 'cubic-bezier(.22,1,.36,1)' });
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(nav);
    return () => observer.disconnect();
  }, [current, flat]);
  return <span aria-hidden ref={ref} className={flat ? 'flat-lens' : 'v2-lens'} />;
}
