import { useLayoutEffect, useState, type RefObject } from 'react';
import type { ThemePalette } from '@/lib/theme';

function samePalette(a: ThemePalette | undefined, b: ThemePalette | undefined) {
  return a === b || (!!a && !!b && a.main === b.main && a.mainText === b.mainText
    && a.accent === b.accent && a.accentText === b.accentText && a.secondaryText === b.secondaryText
    && a.softenSecondaryText === b.softenSecondaryText && a.secondaryTextOpacity === b.secondaryTextOpacity);
}

/** Sample the message touching each edge. CSS changes stay inside the room. */
export function useSceneEdges(scroll: RefObject<HTMLDivElement>, palettes: Map<string, ThemePalette>) {
  const [edges, setEdges] = useState<{ top?: ThemePalette; bottom?: ThemePalette }>({});
  useLayoutEffect(() => {
    const viewport = scroll.current;
    function at(rows: NodeListOf<HTMLElement>, y: number) {
      let lo = 0, hi = rows.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (rows[mid].getBoundingClientRect().bottom < y) lo = mid + 1;
        else hi = mid;
      }
      return palettes.get(rows[Math.min(lo, rows.length - 1)]?.dataset.sceneRow ?? '');
    }
    const update = () => {
      const rect = viewport?.getBoundingClientRect();
      const rows = palettes.size ? viewport?.querySelectorAll<HTMLElement>('[data-scene-row]') : undefined;
      const top = rows && rect ? at(rows, rect.top + 12) : undefined;
      const bottom = rows && rect ? at(rows, rect.bottom - 12) : undefined;
      setEdges(previous => samePalette(previous.top, top) && samePalette(previous.bottom, bottom) ? previous : { top, bottom });
    };
    let frame = 0;
    function schedule() {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; update(); });
    }
    // Sampling can be triggered by the layout of the commit that just updated
    // these colors. Never synchronously enqueue another React commit here.
    schedule();
    if (!viewport || !palettes.size) return () => cancelAnimationFrame(frame);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null;
    observer?.observe(viewport);
    if (viewport.firstElementChild) observer?.observe(viewport.firstElementChild);
    if (!observer) {
      window.addEventListener('resize', schedule);
      viewport.addEventListener('load', schedule, true);
    }
    viewport.addEventListener('scroll', schedule, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      if (!observer) {
        window.removeEventListener('resize', schedule);
        viewport.removeEventListener('load', schedule, true);
      }
      viewport.removeEventListener('scroll', schedule);
    };
  }, [scroll, palettes]);
  return edges;
}
