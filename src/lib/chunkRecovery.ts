// After a new deployment, a page still running an older build can request
// route chunks that no longer exist. Those imports fail with a bare TypeError
// (Safari: "Importing a module script failed."), so recover with one reload.

const RECOVERY_KEY = 'inuchat:chunk-recovery-at';
const RECOVERY_COOLDOWN_MS = 30_000;

export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  return /Importing a module script failed|Failed to fetch dynamically imported module|error loading dynamically imported module|Unable to preload CSS|Loading (CSS )?chunk .* failed|module script.*MIME type/i.test(message);
}

export function reloadWithFreshEntry() {
  const url = new URL(window.location.href);
  // An older worker may serve its own cached entry for a normal reload.
  url.searchParams.set('__inuchat_reload', Date.now().toString(36));
  window.location.replace(url.href);
}

/** Reloads once per cooldown window. Returns false when a reload was attempted recently. */
export function recoverFromChunkError(): boolean {
  try {
    const last = Number(sessionStorage.getItem(RECOVERY_KEY));
    if (Number.isFinite(last) && Date.now() - last < RECOVERY_COOLDOWN_MS) return false;
    sessionStorage.setItem(RECOVERY_KEY, String(Date.now()));
  } catch {
    return false;
  }
  const update = navigator.serviceWorker?.getRegistration?.()
    .then(registration => registration?.update())
    .catch(() => undefined);
  void Promise.race([update, new Promise(resolve => setTimeout(resolve, 1500))]).finally(reloadWithFreshEntry);
  return true;
}
