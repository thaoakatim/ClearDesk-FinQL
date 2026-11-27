const SESSION_STORAGE_KEY = 'cleardesk_demo_session_id';

export function getOrCreateDemoSessionId(): string {
  const existing = window.localStorage.getItem(SESSION_STORAGE_KEY);
  if (existing && existing.length > 8) {
    return existing;
  }
  const fresh = `sess-${window.crypto.randomUUID()}`;
  window.localStorage.setItem(SESSION_STORAGE_KEY, fresh);
  return fresh;
}
