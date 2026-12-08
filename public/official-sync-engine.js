/**
 * PrakanGuard Official Weather & Telemetry Background Poller
 * File: official-sync-engine.js
 *
 * Polls /api/official-flood with change-detection and broadcasts state events
 * to React without injecting conflicting markers outside React's MapView lifecycle.
 */

(function () {
  'use strict';

  const SYNC_INTERVAL_MS = 60 * 1000;
  const API_ENDPOINT = '/api/official-flood';

  let lastKnownVersion = null;
  let isFetching = false;
  let syncTimer = null;
  let apiUnavailable = false;

  function isStaticLocalPreview() {
    if (typeof window === 'undefined' || !window.location) return false;
    const h = window.location.hostname;
    const p = String(window.location.port || '');
    return (h === '127.0.0.1' || h === 'localhost') && p !== '3000';
  }

  async function executeSyncCycle() {
    if (isFetching || apiUnavailable || isStaticLocalPreview()) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    isFetching = true;

    try {
      const res = await fetch(API_ENDPOINT, {
        cache: 'no-cache',
        headers: { Accept: 'application/json' },
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined
      });
      if (res.status === 404) {
        apiUnavailable = true;
        if (syncTimer) {
          clearInterval(syncTimer);
          syncTimer = null;
        }
        return;
      }
      if (!res.ok) return;

      const data = await res.json();
      if (!data || data.status === 'error') return;

      if (lastKnownVersion && data.version === lastKnownVersion) {
        return;
      }

      lastKnownVersion = data.version || null;
      const floodPoints = Array.isArray(data.floodPoints) ? data.floodPoints : [];

      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new CustomEvent('prakanguard:official-sync', {
          detail: {
            version: lastKnownVersion,
            timestamp: data.timestamp || Date.now(),
            floodPointsCount: floodPoints.length,
            floodPoints,
            weather: data.weather || {}
          }
        }));

        if (floodPoints.length > 0) {
          window.dispatchEvent(new CustomEvent('prakanguard:official-flood-points', {
            detail: { floodPoints }
          }));
        }
      }
    } catch (_) {
    } finally {
      isFetching = false;
    }
  }

  function startSyncEngine() {
    if (syncTimer) clearInterval(syncTimer);
    setTimeout(executeSyncCycle, 2500);
    syncTimer = setInterval(executeSyncCycle, SYNC_INTERVAL_MS);

    if (typeof window !== 'undefined') {
      window.addEventListener('focus', function () {
        executeSyncCycle();
      });
    }
  }

  if (typeof window !== 'undefined') {
    window.PrakanGuardOfficialSync = {
      syncNow: executeSyncCycle,
      getLastVersion: () => lastKnownVersion
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', startSyncEngine);
    } else {
      startSyncEngine();
    }
  }
})();
