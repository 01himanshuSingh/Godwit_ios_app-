/**
 * Firebase email-link URL helpers.
 * Android/iOS often wrap the real action URL in `link` or `deep_link_id`.
 * Continue URLs such as `/finishSignIn?flow=signup` are routing hints only —
 * they are not consumable sign-in links.
 */

function decodeRepeatedly(value: string): string {
  let current = value;
  for (let i = 0; i < 3; i += 1) {
    try {
      const next = decodeURIComponent(current.replace(/\+/g, '%20'));
      if (next === current) break;
      current = next;
    } catch {
      break;
    }
  }
  return current;
}

function queryParams(url: string): Record<string, string> {
  const queryIndex = url.indexOf('?');
  if (queryIndex < 0) return {};
  const hashIndex = url.indexOf('#', queryIndex);
  const raw = url.slice(queryIndex + 1, hashIndex >= 0 ? hashIndex : undefined);
  const params: Record<string, string> = {};
  for (const part of raw.split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    const key = decodeRepeatedly(eq >= 0 ? part.slice(0, eq) : part);
    const value = decodeRepeatedly(eq >= 0 ? part.slice(eq + 1) : '');
    if (key) params[key] = value;
  }
  return params;
}

/** Unwrap Firebase Hosting / FDL wrappers to the action URL. */
export function unwrapFirebaseEmailLink(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return '';

  const params = queryParams(trimmed);
  const nestedLink = params.link?.trim() || '';
  const nestedDeepLink = nestedLink ? queryParams(nestedLink).deep_link_id?.trim() || '' : '';
  const iosDeepLink = params.deep_link_id?.trim() || '';
  const iosNestedLink = iosDeepLink ? queryParams(iosDeepLink).link?.trim() || '' : '';

  return iosNestedLink || iosDeepLink || nestedDeepLink || nestedLink || trimmed;
}

export function extractMagicLinkOobCode(url: string): string | null {
  const actionUrl = unwrapFirebaseEmailLink(url);
  const code = queryParams(actionUrl).oobCode?.trim() || queryParams(url).oobCode?.trim() || '';
  return code || null;
}

export function isSignupMagicLinkUrl(url: string): boolean {
  const decoded = decodeRepeatedly(url);
  const actionUrl = unwrapFirebaseEmailLink(url);
  const haystack = `${url} ${decoded} ${actionUrl} ${decodeRepeatedly(actionUrl)}`;
  return haystack.includes('flow=signup');
}

/** True only when Firebase can consume this URL as an email sign-in link. */
export function isConsumableEmailSignInLink(url: string): boolean {
  const actionUrl = unwrapFirebaseEmailLink(url);
  const params = queryParams(actionUrl);
  const mode = (params.mode || '').trim();
  const code = (params.oobCode || '').trim();
  return Boolean(code) && (mode === 'signIn' || mode === '');
}

export function magicLinkConsumeKey(url: string): string {
  return extractMagicLinkOobCode(url) || unwrapFirebaseEmailLink(url) || url.trim();
}
