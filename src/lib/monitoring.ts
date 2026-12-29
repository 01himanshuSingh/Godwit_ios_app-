type SentryModule = typeof import('@sentry/react-native');

let sentry: SentryModule | null = null;
let attempted = false;

/** Start Sentry only when a DSN is configured. */
export function initMonitoring(): void {
  if (attempted) return;
  attempted = true;

  const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN?.trim();
  if (!dsn) return;

  try {
    // Loaded lazily so builds without a DSN never start the SDK.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const sdk = require('@sentry/react-native') as SentryModule;
    sdk.init({
      dsn,
      sendDefaultPii: false,
      maxBreadcrumbs: 0,
      // Breadcrumbs can carry console output and file URLs.
      beforeBreadcrumb: () => null,
      beforeSend: (event) => {
        delete event.user;
        delete event.breadcrumbs;
        delete event.request;
        return event;
      },
    });
    sentry = sdk;
  } catch {
    sentry = null;
  }
}

/** Report an error by scope and code only. Never pass user content here. */
export function reportErrorCode(scope: string, code: string): void {
  initMonitoring();
  if (!sentry) return;
  try {
    sentry.captureMessage(`${scope}: ${code}`, {
      level: 'error',
      tags: { scope, code },
      fingerprint: [scope, code],
    });
  } catch {
    // Monitoring must never interrupt the app.
  }
}
