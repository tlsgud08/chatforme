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
      const tab = nav.querySelector<HTMLElement>('.is-active,[aria-pressed=true]');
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
      if (!before.width || !dx || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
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

// Keep the SVG filter on the scrolling surface and the controls sharp.
export function LiquidSurface({ target }: {target:string}) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const host = ref.current!, bar = host.parentElement!;
    const surface = bar.closest('.interface-frame')?.querySelector<HTMLElement>(target);
    if (!surface) return;
    const reduced = matchMedia('(prefers-reduced-transparency: reduce)');
    let closed = false, timer = 0;
    let lens: import('@liquidglassjs/core').GlassLens | undefined;
    const release = () => { lens?.dispose(); lens = undefined; bar.removeAttribute('data-refracting'); };
    const update = () => {
      clearTimeout(timer);
      timer = window.setTimeout(async () => {
        if (reduced.matches || !bar.offsetWidth || !surface.offsetHeight) { release(); return; }
        try {
          const { mountGlassLens } = await import('@liquidglassjs/core');
          if (closed || reduced.matches || !bar.offsetWidth) return;
          const b = bar.getBoundingClientRect(), s = surface.getBoundingClientRect();
          lens ??= mountGlassLens({target:surface,host,lensW:b.width,lensH:b.height,radius:26,depth:10,profile:'circle',strength:14,blur:0,chroma:.2});
          lens.setSize(b.width,b.height);
          lens.setPos(b.left-s.left,b.top-s.top);
          bar.setAttribute('data-refracting','');
        } catch { release(); }
      },100);
    };
    const observer = new ResizeObserver(update);
    observer.observe(surface); observer.observe(bar);
    reduced.addEventListener('change',update);
    return () => {closed=true;clearTimeout(timer);observer.disconnect();reduced.removeEventListener('change',update);release();};
  },[target]);
  return <span aria-hidden ref={ref} className="v2-optics" />;
}
