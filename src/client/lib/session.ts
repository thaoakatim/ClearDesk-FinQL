import { defaultPersonaForRole, findPersona, type StaffPersona } from '@shared/personas';

const SESSION_KEY = 'cleardesk_demo_session_id';
const TAB_ALIVE_KEY = 'cleardesk_tab_alive';
const PERSONA_KEY = 'cleardesk_actor_persona_id';

declare global {
  interface Window {
    /**
     * Session id adopted by this page. Kept on `window` rather than in module state so a dev HMR
     * re-evaluation of this module does not mistake its own alive marker for a duplicated tab.
     */
    __clearDeskSessionId?: string;
  }
}

/** Copy kept for the life of the page when sessionStorage is unavailable (storage disabled, quota 0). */
const memoryStore = new Map<string, string>();
let storageWarned = false;
let tabListenersAttached = false;

function warnStorageUnavailable(err: unknown): void {
  if (storageWarned) return;
  storageWarned = true;
  console.warn('[Session] sessionStorage không khả dụng, dùng bộ nhớ tạm của tab này:', err);
}

function readItem(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key) ?? memoryStore.get(key) ?? null;
  } catch (err) {
    warnStorageUnavailable(err);
    return memoryStore.get(key) ?? null;
  }
}

function writeItem(key: string, value: string): void {
  memoryStore.set(key, value);
  try {
    window.sessionStorage.setItem(key, value);
  } catch (err) {
    warnStorageUnavailable(err);
  }
}

function removeItem(key: string): void {
  memoryStore.delete(key);
  try {
    window.sessionStorage.removeItem(key);
  } catch (err) {
    warnStorageUnavailable(err);
  }
}

/** UUID v4. `crypto.randomUUID` needs a secure context (HTTPS/localhost); `getRandomValues` does not. */
function randomUuid(): string {
  const cryptoApi = window.crypto;
  if (typeof cryptoApi.randomUUID === 'function' && window.isSecureContext) {
    return cryptoApi.randomUUID();
  }
  const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function markTabAlive(): void {
  writeItem(TAB_ALIVE_KEY, '1');
  if (tabListenersAttached) return;
  tabListenersAttached = true;
  // Reload / close / navigate away: the marker goes, so the next load of THIS tab keeps its session.
  window.addEventListener('pagehide', () => removeItem(TAB_ALIVE_KEY));
  // Back-forward cache restore: the page is alive again.
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) writeItem(TAB_ALIVE_KEY, '1');
  });
}

/**
 * One demo session per browser tab (F1). sessionStorage survives reloads of a tab but is never
 * shared between tabs, so Reset in one tab cannot touch another tab's data. "Duplicate tab" copies
 * sessionStorage: the copy still carries the alive marker of the original (which is still open),
 * so a duplicated tab starts its own session instead of sharing the original's.
 */
export function getOrCreateDemoSessionId(): string {
  const adopted = window.__clearDeskSessionId;
  if (adopted) return adopted;
  const existing = readItem(SESSION_KEY);
  const duplicatedTab = readItem(TAB_ALIVE_KEY) === '1';
  const sessionId = existing && existing.length > 8 && !duplicatedTab ? existing : `sess-${randomUuid()}`;
  writeItem(SESSION_KEY, sessionId);
  markTabAlive();
  window.__clearDeskSessionId = sessionId;
  return sessionId;
}

/** Persona of this tab (F11), stored like the session id; unknown ids fall back to the default Tier 1 persona. */
export function getStoredPersona(): StaffPersona {
  const stored = readItem(PERSONA_KEY);
  return (stored ? findPersona(stored) : undefined) ?? defaultPersonaForRole('CSKH_TIER1');
}

export function storePersonaId(personaId: string): void {
  writeItem(PERSONA_KEY, personaId);
}
