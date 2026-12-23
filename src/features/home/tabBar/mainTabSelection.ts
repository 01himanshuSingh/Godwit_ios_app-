/**
 * Cross-route main tab selection.
 * Trip detail (stack) can request a tab before `router.replace('/')`.
 * Center “+ Request” is a first-class tab (`requests`).
 */

export type MainTabKey = 'home' | 'trips' | 'requests' | 'messages' | 'profile';

/** Tabs that stay selected under the chrome (requests suppresses the bar). */
export type PersistentMainTabKey = Exclude<MainTabKey, 'requests'>;

const VALID: ReadonlySet<string> = new Set(['home', 'trips', 'requests', 'messages', 'profile']);

const PERSISTENT: ReadonlySet<string> = new Set(['home', 'trips', 'messages', 'profile']);

let currentTab: MainTabKey = 'home';
let pendingTab: MainTabKey | null = null;
const listeners = new Set<(tab: MainTabKey) => void>();

export function isMainTabKey(value: string): value is MainTabKey {
  return VALID.has(value);
}

export function isPersistentMainTabKey(value: string): value is PersistentMainTabKey {
  return PERSISTENT.has(value);
}

export function getActiveMainTab(): MainTabKey {
  return currentTab;
}

/** Ask MainTabScreen (and root footer) to show this tab. */
export function requestMainTab(tab: MainTabKey): void {
  currentTab = tab;
  pendingTab = tab;
  for (const listener of listeners) {
    listener(tab);
  }
}

export function takePendingMainTab(): MainTabKey | null {
  const next = pendingTab;
  pendingTab = null;
  return next;
}

export function subscribeMainTabRequest(listener: (tab: MainTabKey) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
