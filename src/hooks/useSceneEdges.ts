import { useLayoutEffect, useState, type RefObject } from 'react';
import type { ThemePalette } from '@/lib/theme';

/** Sample the message touching each edge. CSS changes stay inside the room. */
export function useSceneEdges(scroll: RefObject<HTMLDivElement>, palettes: Map<string, ThemePalette>) {
  const [edges, setEdges] = useState<{ top?: ThemePalette; bottom?: ThemePalette }>({});
  useLayoutEffect(() => {
    const viewport = scroll.current;
    if (!viewport || !palettes.size) { setEdges(previous => previous.top || previous.bottom ? {} : previous); return; }
    const rows = Array.from(viewport.querySelectorAll<HTMLElement>('[data-scene-row]'));
    function at(y: number) {
      let lo = 0, hi = rows.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (rows[mid].getBoundingClientRect().bottom < y) lo = mid + 1;
        else hi = mid;
      }
      return palettes.get(rows[Math.min(lo, rows.length - 1)]?.dataset.sceneRow ?? '');
    }
    function update() {
      const rect = viewport!.getBoundingClientRect();
      const top = at(rect.top + 12), bottom = at(rect.bottom - 12);
      setEdges(previous => previous.top === top && previous.bottom === bottom ? previous : { top, bottom });
    }
    update();
    let frame = 0;
    function schedule() {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; update(); });
    }
    const observer = new ResizeObserver(schedule);
    observer.observe(viewport);
    if (viewport.firstElementChild) observer.observe(viewport.firstElementChild);
    viewport.addEventListener('scroll', schedule, { passive: true });
    return () => { cancelAnimationFrame(frame); observer.disconnect(); viewport.removeEventListener('scroll', schedule); };
  }, [scroll, palettes]);
  return edges;
}
