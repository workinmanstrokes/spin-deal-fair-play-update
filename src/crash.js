// Spin & Deal — crash / error reporting.
//
// Firebase has no Crashlytics SDK for plain web, so the web build reports
// uncaught errors and unhandled promise rejections as Analytics
// `app_exception` events (with a fatal flag) and keeps the last 20 in the
// local cache for the next boot. On Android, add
// `@capacitor-firebase/crashlytics` and report through its native Crashlytics
// from this same module — see docs/release-pack.md. Reporting must never crash
// the game, so every step here is guarded.

import { logEvent } from 'firebase/analytics';

let analytics = null;
let started = false;

export function initCrashReporting(analyticsInstance) {
  if (started) return;
  started = true;
  analytics = analyticsInstance;
  window.addEventListener('error', (event) => {
    reportCrash({
      message: event.message || 'Unknown error',
      source: `${event.filename || 'app'}:${event.lineno || 0}`,
      fatal: true,
    });
  });
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    reportCrash({
      message: String((reason && reason.message) || reason || 'Unhandled rejection'),
      source: 'unhandledrejection',
      fatal: false,
    });
  });
}

export function reportCrash({ message, source, fatal }) {
  try {
    if (analytics) {
      logEvent(analytics, 'app_exception', {
        description: `${source}: ${message}`.slice(0, 100),
        fatal: !!fatal,
      });
    }
  } catch {
    // Reporting must never crash the game.
  }
  try {
    const prev = JSON.parse(localStorage.getItem('spindeal.lastcrash.v1') || '[]');
    prev.push({ at: new Date().toISOString(), message, source, fatal: !!fatal });
    localStorage.setItem('spindeal.lastcrash.v1', JSON.stringify(prev.slice(-20)));
  } catch {
    // Cache is best-effort.
  }
}
