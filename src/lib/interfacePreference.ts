export type InterfaceDesign = 'modern' | 'legacy';

const KEY = 'inuchat.interface-design.v1';
const V2_MIGRATION_KEY = 'inuchat.interface-design.v2-migrated.v1';
const CHAT_GRADIENT_KEY = 'inuchat.interface-chat-gradient.v1';
const TIMELINE_KEY = 'inuchat.timeline-layout.v1';
const CHANGE_EVENT = 'inuchat:interface-design-changed';
export type TimelineLayout = 'center' | 'side';

export function loadTimelineLayout(): TimelineLayout {
  try {
    return window.localStorage.getItem(TIMELINE_KEY) === 'center' ? 'center' : 'side';
  } catch {
    return 'side';
  }
}

export function saveTimelineLayout(layout: TimelineLayout): boolean {
  try {
    window.localStorage.setItem(TIMELINE_KEY, layout);
  } catch {
    return false;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
  return true;
}

/** Layout is a device preference, independent of account and scene colors. */
function migrateInterfaceDesignToV2Once(): void {
  try {
    if (window.localStorage.getItem(V2_MIGRATION_KEY) === 'true') return;
    window.localStorage.setItem(KEY, 'v2');
    window.localStorage.setItem(V2_MIGRATION_KEY, 'true');
  } catch {
    // Storage can be unavailable; the v2 default below still applies for this render.
  }
}

export function loadInterfaceDesign(): InterfaceDesign {
  migrateInterfaceDesignToV2Once();
  try {
    return window.localStorage.getItem(KEY) === 'legacy' ? 'legacy' : 'modern';
  } catch {
    return 'modern';
  }
}

export function loadInterfaceMode(): InterfaceDesign | 'v2' {
  migrateInterfaceDesignToV2Once();
  try {
    const saved = window.localStorage.getItem(KEY);
    return saved === 'v2' || saved === 'legacy' ? saved : 'modern';
  } catch {
    return 'v2';
  }
}
export function saveInterfaceDesign(design: InterfaceDesign | 'v2'): boolean {
  try {
    window.localStorage.setItem(KEY, design);
  } catch {
    return false;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
  return true;
}

export function loadChatGradient(): boolean {
  try { return window.localStorage.getItem(CHAT_GRADIENT_KEY) !== 'false'; }
  catch { return true; }
}

export function saveChatGradient(enabled: boolean): boolean {
  try { window.localStorage.setItem(CHAT_GRADIENT_KEY, String(enabled)); }
  catch { return false; }
  window.dispatchEvent(new Event(CHANGE_EVENT));
  return true;
}

export function subscribeInterfaceDesign(listener: () => void): () => void {
  const storageChanged = (event: StorageEvent) => {
    if (event.key === KEY || event.key === TIMELINE_KEY || event.key === CHAT_GRADIENT_KEY || event.key === null) listener();
  };
  window.addEventListener(CHANGE_EVENT, listener);
  window.addEventListener('storage', storageChanged);
  return () => {
    window.removeEventListener(CHANGE_EVENT, listener);
    window.removeEventListener('storage', storageChanged);
  };
}

const APP_WIDTH_KEY = 'inuchat.interface-app-width-450.v1';
const CHAT_WIDTH_KEY = 'inuchat.interface-chat-width-450.v1';
const WIDTH_CHANGE_EVENT = 'inuchat:interface-width-changed';

function loadWidthLimit(key: string, fallback: boolean): boolean {
  try {
    const saved = window.localStorage.getItem(key);
    return saved === 'true' ? true : saved === 'false' ? false : fallback;
  } catch {
    return fallback;
  }
}

function saveWidthLimit(key: string, enabled: boolean): boolean {
  try {
    window.localStorage.setItem(key, String(enabled));
  } catch {
    return false;
  }
  window.dispatchEvent(new Event(WIDTH_CHANGE_EVENT));
  return true;
}

export function loadAppWidthLimited(): boolean {
  return loadWidthLimit(APP_WIDTH_KEY, false);
}

export function saveAppWidthLimited(enabled: boolean): boolean {
  return saveWidthLimit(APP_WIDTH_KEY, enabled);
}

export function loadChatWidthLimited(): boolean {
  return loadWidthLimit(CHAT_WIDTH_KEY, true);
}

export function saveChatWidthLimited(enabled: boolean): boolean {
  return saveWidthLimit(CHAT_WIDTH_KEY, enabled);
}

export function subscribeInterfaceWidth(listener: () => void): () => void {
  const storageChanged = (event: StorageEvent) => {
    if (event.key === APP_WIDTH_KEY || event.key === CHAT_WIDTH_KEY || event.key === null) listener();
  };
  window.addEventListener(WIDTH_CHANGE_EVENT, listener);
  window.addEventListener('storage', storageChanged);
  return () => {
    window.removeEventListener(WIDTH_CHANGE_EVENT, listener);
    window.removeEventListener('storage', storageChanged);
  };
}
