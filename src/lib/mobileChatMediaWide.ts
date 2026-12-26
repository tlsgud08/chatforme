export const MOBILE_CHAT_MEDIA_WIDE_KEY = 'inuchat_mobile_chat_media_wide';
export const MOBILE_CHAT_MEDIA_WIDE_EVENT = 'inuchat:mobile-chat-media-wide-refreshed';

export function normalizeMobileChatMediaWide(value: unknown): boolean {
  return value === true;
}

export function applyMobileChatMediaWide(value: unknown): void {
  const enabled = normalizeMobileChatMediaWide(value);
  const root = document.documentElement;
  if (enabled) root.dataset.mobileChatMediaWide = 'true';
  else delete root.dataset.mobileChatMediaWide;
}
