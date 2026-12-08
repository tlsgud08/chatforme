import { useLayoutEffect, useState, type RefObject } from 'react';
import type { ThemePalette } from '@/lib/theme';

/** Sample the message touching each edge. CSS changes stay inside the room. */
export function useSceneEdges(scroll: RefObject<HTMLDivElement>, palettes: Map<string, ThemePalette>) {
  const [edges, setEdges] = useState<{ top?: ThemePalette; bottom?: ThemePalette }>({});
  useLayoutEffect(() => {
    const viewport = scroll.current;
    if (!viewport || !palettes.size) { setEdges(previous => previous.top || previous.bottom ? {} : previous); return; }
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
      const rect = viewport.getBoundingClientRect();
      const rows = viewport.querySelectorAll<HTMLElement>('[data-scene-row]');
      const top = at(rows, rect.top + 12), bottom = at(rows, rect.bottom - 12);
      setEdges(previous => previous.top === top && previous.bottom === bottom ? previous : { top, bottom });
    };
    update();
    let frame = 0;
    function schedule() {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; update(); });
    }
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
