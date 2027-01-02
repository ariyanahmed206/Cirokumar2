import { registerSW } from 'virtual:pwa-register';

declare const __APP_BUILD_ID__: string;

const VERSION_CHECK_THROTTLE_MS = 15_000;
const VERSION_POLL_INTERVAL_MS = 45_000;
const RELOAD_GUARD_KEY = 'cksb_pwa_reload_guard';
const GLOBAL_RELOAD_AT_KEY = 'cksb_pwa_last_reload_at';
const GLOBAL_RELOAD_COOLDOWN_MS = 60_000;
const PWA_CACHE_RESET_KEY = 'cksb_cache_reset_ver';
const PWA_CACHE_RESET_VERSION = '2027-01-02-v3';

let lastVersionCheckAt = 0;
let reloadInProgress = false;
let activeRegistration: ServiceWorkerRegistration | null = null;
let updateSWFn: ((reloadPage?: boolean) => Promise<void>) | null = null;

function isLegacyCacheName(name: string): boolean {
  return (
    name.startsWith('vite-') ||
    name === 'cksb-html-shell-v1' ||
    name === 'cksb-hashed-assets-v1' ||
    name === 'cksb-media-cache-v1' ||
    name === 'cksb-media-cache-v2' ||
    name.startsWith('cksb-public-api')
  );
}

function canTriggerReload(targetKey: string): boolean {
  if (reloadInProgress) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  try {
    const lastGlobalAt = Number(sessionStorage.getItem(GLOBAL_RELOAD_AT_KEY) || 0);
    if (lastGlobalAt > 0 && Date.now() - lastGlobalAt < GLOBAL_RELOAD_COOLDOWN_MS) {
      return false;
    }
    const raw = sessionStorage.getItem(RELOAD_GUARD_KEY);
    if (raw) {
      const [prevKey, tsStr] = raw.split('::');
      const ts = Number(tsStr || 0);
      if (prevKey === targetKey && Date.now() - ts < GLOBAL_RELOAD_COOLDOWN_MS) {
        return false;
      }
    }
    const now = Date.now();
    sessionStorage.setItem(GLOBAL_RELOAD_AT_KEY, String(now));
    sessionStorage.setItem(RELOAD_GUARD_KEY, `${targetKey}::${now}`);
  } catch {
    // if sessionStorage is unavailable, allow at most one in-memory reload per load
  }
  return true;
}

async function clearObsoleteLegacyCaches(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const keys = await caches.keys();
    await Promise.all(keys.filter(isLegacyCacheName).map((k) => caches.delete(k)));
  } catch {
    // ignore cache cleanup failures
  }
}

async function clearAllCachesExceptFonts(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((k) => {
          if (k === 'cksb-fonts-v1' || k.startsWith('google-fonts-')) return false;
          if (k === 'cksb-media-cache-v3' || k === 'cksb-pwa-icons-v1') return false;
          return true;
        })
        .map((k) => caches.delete(k)),
    );
  } catch {
    // ignore cache cleanup failures
  }
}

async function registerBackgroundSync(registration: ServiceWorkerRegistration): Promise<void> {
  try {
    const regAny = registration as ServiceWorkerRegistration & {
      sync?: { register: (tag: string) => Promise<void> };
      periodicSync?: { register: (tag: string, opts: { minInterval: number }) => Promise<void> };
    };
    if (regAny.sync && typeof regAny.sync.register === 'function') {
      await regAny.sync.register('cksb-data-sync').catch(() => undefined);
    }
    if (regAny.periodicSync && typeof regAny.periodicSync.register === 'function') {
      await regAny.periodicSync
        .register('cksb-periodic-sync', { minInterval: 60 * 60 * 1000 })
        .catch(() => undefined);
    }
  } catch {
    // ignore unsupported browsers (e.g. iOS Safari)
  }
}

async function triggerSafeReload(reasonKey: string, purgeCaches = false): Promise<void> {
  if (!canTriggerReload(reasonKey)) return;
  reloadInProgress = true;
  if (purgeCaches) {
    // Only purge on explicit broken-asset / missing-CSS failure, NEVER on routine updates
    await clearAllCachesExceptFonts();
  } else {
    // Keep active Workbox precache & hashed CSS/JS intact so slow mobile users never hit white screens
    await clearObsoleteLegacyCaches();
  }
  try {
    window.location.reload();
  } catch {
    reloadInProgress = false;
  }
}

async function unregisterLegacyPushOnlyWorker(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  try {
    const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
    for (const reg of regs) {
      const activeUrl =
        reg.active?.scriptURL || reg.installing?.scriptURL || reg.waiting?.scriptURL || '';
      if (activeUrl.endsWith('/sw-push.js')) {
        await reg.unregister().catch(() => undefined);
      }
    }
  } catch {
    // ignore unregister failures
  }
}

async function runSilentOneTimeLegacyReset(): Promise<void> {
  if (typeof window === 'undefined' || import.meta.env.DEV) return;
  try {
    const doneVer = localStorage.getItem(PWA_CACHE_RESET_KEY);
    if (doneVer === PWA_CACHE_RESET_VERSION) return;
    localStorage.setItem(PWA_CACHE_RESET_KEY, PWA_CACHE_RESET_VERSION);
  } catch {
    return;
  }

  // Silently wipe obsolete legacy caches in the background WITHOUT reloading healthy pages
  // or destroying active v2 precache/CSS/JS needed on slow mobile networks.
  await clearObsoleteLegacyCaches();
  if (activeRegistration && navigator.onLine !== false) {
    void activeRegistration.update().catch(() => {});
  }
}

async function checkServerBuildVersion(force = false): Promise<void> {
  if (typeof window === 'undefined' || import.meta.env.DEV) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  if (reloadInProgress) return;
  const now = Date.now();
  if (!force && now - lastVersionCheckAt < VERSION_CHECK_THROTTLE_MS) return;
  lastVersionCheckAt = now;

  try {
    if (activeRegistration) {
      void activeRegistration.update().catch(() => {});
    }
    const res = await fetch(`/api/app-version?t=${now}`, {
      method: 'GET',
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (!res.ok) return;
    const data = (await res.json().catch(() => null)) as {
      buildId?: string | null;
      mode?: string;
    } | null;
    const serverBuildId = data?.buildId;
    if (!serverBuildId || serverBuildId === 'dev') return;
    const localBuildId = typeof __APP_BUILD_ID__ === 'string' ? __APP_BUILD_ID__ : 'dev';
    if (localBuildId === 'dev' || serverBuildId === localBuildId) return;

    // Wait briefly for the updated SW to install before reloading once
    if (activeRegistration) {
      await activeRegistration.update().catch(() => {});
      const pending = activeRegistration.waiting || activeRegistration.installing;
      if (pending) {
        await new Promise<void>((resolve) => {
          const done = () => resolve();
          const timer = window.setTimeout(done, 4000);
          const onChange = () => {
            if (
              pending.state === 'installed' ||
              pending.state === 'activated' ||
              pending.state === 'redundant'
            ) {
              window.clearTimeout(timer);
              done();
            }
          };
          pending.addEventListener('statechange', onChange);
          if (activeRegistration?.waiting) {
            try {
              activeRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
            } catch {
              // ignore
            }
          }
        });
      }
    }

    await triggerSafeReload(`ver-${serverBuildId}`, false);
  } catch {
    // ignore transient network errors while checking version
  }
}

function setupBrokenAssetRecovery(): void {
  const recoverFromBrokenAsset = (reason: string, purgeCaches: boolean) => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (reloadInProgress) return;
    void (async () => {
      try {
        if (activeRegistration) {
          await activeRegistration.update().catch(() => {});
        }
      } catch {
        // ignore update error
      }
      await triggerSafeReload(`asset-recover-${reason}`, purgeCaches);
    })();
  };

  // Catch ONLY genuine load errors on /assets/ <link> or <script> tags
  window.addEventListener(
    'error',
    (event) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (target.tagName === 'LINK') {
        const link = target as HTMLLinkElement;
        if (link.rel === 'stylesheet' && link.href.includes('/assets/')) {
          recoverFromBrokenAsset('css-error', true);
        }
      } else if (target.tagName === 'SCRIPT') {
        const script = target as HTMLScriptElement;
        if (script.src && script.src.includes('/assets/')) {
          recoverFromBrokenAsset('js-error', true);
        }
      }
    },
    true,
  );

  window.addEventListener('vite:preloadError', () => {
    recoverFromBrokenAsset('preload', true);
  });

  // Check stylesheet integrity ONLY AFTER the full page `load` event completes
  // (never on a short timer — on 17 KB/s mobile data a 164 KB CSS file takes ~10s to finish!)
  const verifyLoadedStylesheets = () => {
    window.setTimeout(() => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const links = Array.from(
        document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href*="/assets/"]'),
      );
      if (links.length === 0) return;
      const broken = links.some((link) => {
        try {
          return !link.sheet || link.sheet.cssRules.length === 0;
        } catch {
          return false;
        }
      });
      if (broken) {
        recoverFromBrokenAsset('css-missing', true);
      }
    }, 1500);
  };

  if (document.readyState === 'complete') {
    verifyLoadedStylesheets();
  } else {
    window.addEventListener('load', verifyLoadedStylesheets, { once: true });
  }
}

export function initPwaAutoUpdater(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

  if (import.meta.env.DEV) {
    void clearObsoleteLegacyCaches();
    navigator.serviceWorker.getRegistrations().then((regs) => {
      regs.forEach((reg) => {
        void reg.unregister();
      });
    });
    return;
  }

  const hadPreviousController = Boolean(navigator.serviceWorker.controller);

  void unregisterLegacyPushOnlyWorker();
  void clearObsoleteLegacyCaches();
  void runSilentOneTimeLegacyReset();
  setupBrokenAssetRecovery();

  // Single unified SW registration via virtual:pwa-register (no duplicate register() race!)
  updateSWFn = registerSW({
    immediate: true,
    onNeedRefresh() {
      // Activate waiting SW cleanly; controllerchange listener handles a single guarded reload
      if (updateSWFn) {
        void updateSWFn(false).catch(() => undefined);
      }
    },
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      activeRegistration = registration;
      void registerBackgroundSync(registration);
    },
  });

  // Only reload on controllerchange when REPLACING an older active SW (never on first install!)
  // Wait for the user to see a newer version safely instead of interrupting initial slow load
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadPreviousController) return;
    if (document.visibilityState !== 'visible') return;
    // Double-check the server actually has a newer build or let checkServerBuildVersion decide
    void checkServerBuildVersion(true);
  });

  const runUpdateCheck = () => {
    if (document.visibilityState !== 'visible') return;
    void checkServerBuildVersion(false);
  };
  const runForcedResumeCheck = () => {
    void checkServerBuildVersion(true);
  };

  // Defer initial server build check so it never competes with slow mobile startup downloads
  window.setTimeout(() => {
    void checkServerBuildVersion(true);
  }, 5000);

  window.setInterval(() => {
    if (document.visibilityState === 'visible') {
      void checkServerBuildVersion(false);
    }
  }, VERSION_POLL_INTERVAL_MS);

  document.addEventListener('visibilitychange', runUpdateCheck);
  document.addEventListener('resume', runForcedResumeCheck);
  window.addEventListener('pageshow', runForcedResumeCheck);
  window.addEventListener('focus', () => {
    void checkServerBuildVersion(false);
  });
  window.addEventListener('online', () => {
    void checkServerBuildVersion(true);
    if (activeRegistration) {
      void registerBackgroundSync(activeRegistration);
    }
  });
}
