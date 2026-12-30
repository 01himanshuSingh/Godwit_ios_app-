import { magicLinkConsumeKey } from '@/auth/services/magicLink/magicLinkUrl';

const consumedKeys = new Set<string>();
const inFlightKeys = new Set<string>();

export type MagicLinkConsumeStart = 'start' | 'duplicate';

/** Claim a link so startup URL + later URL events cannot consume the same oobCode twice. */
export function beginMagicLinkConsume(url: string): MagicLinkConsumeStart {
  const key = magicLinkConsumeKey(url);
  if (!key || consumedKeys.has(key) || inFlightKeys.has(key)) {
    return 'duplicate';
  }
  inFlightKeys.add(key);
  return 'start';
}

export function finishMagicLinkConsume(url: string, consumed: boolean): void {
  const key = magicLinkConsumeKey(url);
  inFlightKeys.delete(key);
  if (consumed && key) {
    consumedKeys.add(key);
  }
}

export function hasConsumedMagicLink(url: string): boolean {
  return consumedKeys.has(magicLinkConsumeKey(url));
}

/** Test-only reset. */
export function resetMagicLinkConsumeForTests(): void {
  consumedKeys.clear();
  inFlightKeys.clear();
}
