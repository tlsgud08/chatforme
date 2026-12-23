import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { loadInterfaceMode, subscribeInterfaceDesign } from '@/lib/interfacePreference';
import './InterfaceV2.css';

export function useV2() {
  return useSyncExternalStore(subscribeInterfaceDesign, loadInterfaceMode) === 'v2';
}

// Measure the actual tab widths so the moving highlight also fits translated labels.
export function SelectionLens({ current }: { current: string }) {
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
      lens.getAnimations().forEach(a => a.cancel());
      const dx = before.left - lens.getBoundingClientRect().left;
      const dy = before.top - lens.getBoundingClientRect().top;
      if (!before.width || (!dx && !dy) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      if (!dx && dy) {
        lens.animate([
          {transform:'translateY('+dy+'px)'},
          {transform:'translateY('+dy*.5+'px) scale(.97,1.15)',offset:.42},
          {transform:'translateY(0)'}
        ], {duration:365,easing:'cubic-bezier(.25,.65,.33,1)'});
        return;
      }
      lens.animate([
        {transform:'translateX('+dx+'px) scaleX('+before.width/tab.offsetWidth+')'},
        {transform:'translateX('+dx*.5+'px) scale(1.2,.94)', offset:.42},
        {transform:'translateX('+(-Math.sign(dx)*2)+'px) scale(.98,1.02)', offset:.85},
        {transform:'translateX(0) scale(1)'}
      ], {duration:365,easing:'cubic-bezier(.25,.65,.33,1)'});
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(nav);
    return () => observer.disconnect();
  }, [current]);
  return <span aria-hidden ref={ref} className="v2-lens" />;
}
