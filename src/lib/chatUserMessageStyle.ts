import { useSyncExternalStore } from 'react';

export type ChatUserMessageStyle = 'refined' | 'classic';

const KEY = 'inuchat.chat-user-message-style.v1';
const CHANGE_EVENT = 'inuchat:chat-user-message-style-changed';

export function loadChatUserMessageStyle(): ChatUserMessageStyle {
  try {
    return window.localStorage.getItem(KEY) === 'classic' ? 'classic' : 'refined';
  } catch {
    return 'refined';
  }
}

export function saveChatUserMessageStyle(style: ChatUserMessageStyle): boolean {
  try {
    window.localStorage.setItem(KEY, style);
  } catch {
    return false;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
  return true;
}

export function subscribeChatUserMessageStyle(listener: () => void): () => void {
  const storageChanged = (event: StorageEvent) => {
    if (event.key === KEY || event.key === null) listener();
  };
  window.addEventListener(CHANGE_EVENT, listener);
  window.addEventListener('storage', storageChanged);
  return () => {
    window.removeEventListener(CHANGE_EVENT, listener);
    window.removeEventListener('storage', storageChanged);
  };
}

export function useChatUserMessageStyle(): ChatUserMessageStyle {
  return useSyncExternalStore(subscribeChatUserMessageStyle, loadChatUserMessageStyle, () => 'refined' as const);
}
