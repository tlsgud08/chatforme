import { useCallback, useLayoutEffect, useRef } from 'react';

type Viewport = { top: number; anchor: string | null; offset: number; following: string | null; followingOffset: number };

function bottomTop(element: HTMLDivElement) {
  return Math.max(0, element.scrollHeight - element.clientHeight);
}

function readerMoved(element: HTMLDivElement, previous: Viewport | null) {
  if (!previous) return false;
  // A smaller document/viewport can clamp the scroll position without a gesture.
  return Math.abs(element.scrollTop - previous.top) > 2
    && Math.abs(element.scrollTop - Math.min(previous.top, bottomTop(element))) > 2
    && Math.abs(element.scrollTop - bottomTop(element)) > 2;
}

function readViewport(element: HTMLDivElement): Viewport {
  const bounds = element.getBoundingClientRect();
  const rows = element.querySelectorAll<HTMLElement>('[data-scroll-anchor]');
  let lo = 0, hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (rows[mid].getBoundingClientRect().bottom <= bounds.top) lo = mid + 1;
    else hi = mid;
  }
  const anchor = rows[lo], following = rows[lo + 1];
  return {
    top: element.scrollTop, anchor: anchor?.dataset.scrollAnchor ?? null,
    offset: anchor ? anchor.getBoundingClientRect().top - bounds.top : 0,
    following: following?.dataset.scrollAnchor ?? null,
    followingOffset: following ? following.getBoundingClientRect().top - bounds.top : 0,
  };
}

/** Keep the reading position, including when images decode after a React commit. */
export function useChatScroll(sessionId: string | undefined, ready: boolean, editing = false, sending = false) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const position = useRef<Viewport | null>(null);
  const openedSession = useRef<{ id: string | undefined; element: HTMLDivElement }>();
  const entryPinned = useRef(false);
  const editViewport = useRef<Viewport | null>(null);
  const rememberScroll = useCallback(() => {
    const element = scrollRef.current;
    if (!element) return;
    if (entryPinned.current && readerMoved(element, position.current)) entryPinned.current = false;
    position.current = readViewport(element);
  }, []);
  const restore = useCallback((saved?: Viewport) => {
    const element = scrollRef.current, previous = saved ?? position.current;
    if (!element || !previous) return;
    if (!saved && entryPinned.current) {
      // Keep the latest message visible as images, fonts and room settings settle
      // after opening. Never undo an upward gesture, even before its scroll event.
      if (readerMoved(element, previous)) {
        entryPinned.current = false;
      } else {
        if (Math.abs(element.scrollTop - bottomTop(element)) > 1) element.scrollTop = element.scrollHeight;
      }
      rememberScroll();
      return;
    }
    const rows = Array.from(element.querySelectorAll<HTMLElement>('[data-scroll-anchor]'));
    const anchor = rows.find(row => row.dataset.scrollAnchor === previous.anchor);
    const next = anchor ?? rows.find(row => row.dataset.scrollAnchor === previous.following);
    const offset = anchor ? previous.offset : previous.followingOffset;
    const positionDelta = next
      ? element.scrollTop + next.getBoundingClientRect().top - element.getBoundingClientRect().top - (previous.top + offset)
      : 0;
    // Native scrolling may already have moved before its scroll event arrives.
    // Only compensate a content shift, measured in document coordinates.
    const shouldRestore = saved !== undefined || Math.abs(positionDelta) > 1;
    const target = shouldRestore ? previous.top + positionDelta : element.scrollTop;
    // Avoid canceling an ongoing touch gesture with an unnecessary scroll write.
    if (Math.abs(target - element.scrollTop) > 1) element.scrollTop = target;
    rememberScroll();
  }, [rememberScroll]);

  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!element || !ready) {
      openedSession.current = undefined;
      position.current = null;
      entryPinned.current = false;
      editViewport.current = null;
      return;
    }
    if (openedSession.current?.id !== sessionId || openedSession.current?.element !== element) {
      openedSession.current = { id: sessionId, element };
      editViewport.current = null;
      entryPinned.current = !editing && !sending;
      element.scrollTop = element.scrollHeight;
      rememberScroll();
      return;
    }
    // Preserve the existing reader-position behavior during editing/generation.
    if (editing || sending) entryPinned.current = false;
    if (editing) {
      // The expansion and focus of an inline editor can temporarily move the
      // viewport. Return to the pre-edit message and offset when it closes.
      editViewport.current ??= position.current;
    } else if (editViewport.current) {
      const saved = editViewport.current;
      editViewport.current = null;
      restore(saved);
      return;
    }
    restore();
  });
  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!ready || !element || typeof ResizeObserver === 'undefined') return;
    const sync = () => restore();
    const observer = new ResizeObserver(sync);
    observer.observe(element);
    const list = element.querySelector('.chat-message-list') ?? element.firstElementChild;
    if (list) observer.observe(list);
    element.addEventListener('load', sync, true);
    return () => { observer.disconnect(); element.removeEventListener('load', sync, true); };
  }, [sessionId, ready, restore]);
  return { scrollRef, rememberScroll };
}
