import { registerSW } from 'virtual:pwa-register';

declare const __APP_BUILD_ID__: string;

const VERSION_CHECK_THROTTLE_MS = 8_000;
const VERSION_POLL_INTERVAL_MS = 25_000;
const RELOAD_GUARD_KEY = 'cksb_pwa_reload_guard';
const PWA_CACHE_RESET_KEY = 'cksb_cache_reset_ver';
const PWA_CACHE_RESET_VERSION = '2027-01-02-v2';

let lastVersionCheckAt = 0;
let reloadInProgress = false;
let activeRegistration: ServiceWorkerRegistration | null = null;
let updateSWFn: ((reloadPage?: boolean) => Promise<void>) | null = null;

function canTriggerReload(targetKey: string): boolean {
  if (reloadInProgress) return false;
  try {
    const raw = sessionStorage.getItem(RELOAD_GUARD_KEY);
    if (raw) {
      const [prevKey, tsStr] = raw.split('::');
      const ts = Number(tsStr || 0);
      if (prevKey === targetKey && Date.now() - ts < 30_000) {
        return false;
      }
    }
    sessionStorage.setItem(RELOAD_GUARD_KEY, `${targetKey}::${Date.now()}`);
  } catch {
    // ignore sessionStorage errors
  }
  return true;
}

async function clearObsoleteLegacyCaches(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter(
          (k) =>
            k.startsWith('vite-') ||
            k === 'cksb-html-shell-v1' ||
            k === 'cksb-hashed-assets-v1',
        )
        .map((k) => caches.delete(k)),
    );
  } catch {
    // ignore cache cleanup failures
  }
}

async function clearStalePwaCaches(includeRuntimeData = false): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((k) => {
          // Always preserve font caches
          if (k === 'cksb-fonts-v1' || k.startsWith('google-fonts-')) return false;
          // Preserve active media/API caches during normal update reloads for instant repeat visits
          if (
            !includeRuntimeData &&
            (k === 'cksb-media-cache-v3' ||
              k === 'cksb-public-api-v1' ||
              k === 'cksb-static-media-v1' ||
              k === 'cksb-ext-images-v1')
          ) {
            return false;
          }
          return (
            k.startsWith('workbox-') ||
            k.startsWith('vite-') ||
            k.includes('precache') ||
            k.startsWith('cksb-html-shell') ||
            k.startsWith('cksb-public-api') ||
            k.startsWith('cksb-media-cache') ||
            k.startsWith('cksb-ext-images') ||
            k.startsWith('cksb-hashed-assets') ||
            k.startsWith('cksb-static-media')
          );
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

async function triggerSafeReload(reasonKey: string): Promise<void> {
  if (!canTriggerReload(reasonKey)) return;
  reloadInProgress = true;
  // Clear stale HTML/JS/precache buckets while keeping revisioned media & fonts fast
  await clearStalePwaCaches(false);
  try {
    window.location.reload();
  } catch {
    reloadInProgress = false;
  }
}

async function ensureUnifiedServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  try {
    const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
    for (const reg of regs) {
      const activeUrl = reg.active?.scriptURL || reg.installing?.scriptURL || reg.waiting?.scriptURL || '';
      if (activeUrl.endsWith('/sw-push.js')) {
        await reg.unregister().catch(() => undefined);
      }
    }
    const reg = await navigator.serviceWorker.register('/sw.js', {
      scope: '/',
      updateViaCache: 'none',
    });
    activeRegistration = reg;
    void registerBackgroundSync(reg);
    return reg;
  } catch {
    return null;
  }
}

async function checkServerBuildVersion(force = false): Promise<void> {
  if (typeof window === 'undefined' || import.meta.env.DEV) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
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

    // New deployment detected! Activate the new SW cleanly before reloading
    if ('serviceWorker' in navigator) {
      const reg = (await ensureUnifiedServiceWorker()) || activeRegistration;
      if (reg) {
        await reg.update().catch(() => {});
        const pending = reg.waiting || reg.installing;
        if (pending) {
          await new Promise<void>((resolve) => {
            const done = () => resolve();
            const timer = window.setTimeout(done, 2500);
            const onChange = () => {
              if (pending.state === 'installed' || pending.state === 'activated' || pending.state === 'redundant') {
                window.clearTimeout(timer);
                done();
              }
            };
            pending.addEventListener('statechange', onChange);
            if (reg.waiting) {
              try {
                reg.waiting.postMessage({ type: 'SKIP_WAITING' });
              } catch {
                // ignore
              }
            }
          });
        }
      }
      if (updateSWFn) {
        try {
          await Promise.race([
            updateSWFn(true),
            new Promise<void>((resolve) => setTimeout(resolve, 1500)),
          ]);
        } catch {
          // fallback to direct reload below
        }
      }
    }

    await triggerSafeReload(serverBuildId);
  } catch {
    // ignore transient network errors while checking version
  }
}

function setupBrokenAssetRecovery(): void {
  const recoverFromBrokenAsset = (reason: string) => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    void (async () => {
      try {
        if (activeRegistration) {
          await activeRegistration.update().catch(() => {});
        }
      } catch {
        // ignore update error
      }
      await triggerSafeReload(`asset-recover-${reason}`);
    })();
  };

  // Catch failed <link rel="stylesheet"> or <script> loads under /assets/
  window.addEventListener(
    'error',
    (event) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (target.tagName === 'LINK') {
        const link = target as HTMLLinkElement;
        if (link.rel === 'stylesheet' && link.href.includes('/assets/')) {
          recoverFromBrokenAsset('css-error');
        }
      } else if (target.tagName === 'SCRIPT') {
        const script = target as HTMLScriptElement;
        if (script.src && script.src.includes('/assets/')) {
          recoverFromBrokenAsset('js-error');
        }
      }
    },
    true,
  );

  window.addEventListener('vite:preloadError', () => {
    recoverFromBrokenAsset('preload');
  });

  // Verify bundled stylesheets actually applied (recovers PWA already stuck on stale HTML)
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
      recoverFromBrokenAsset('css-missing');
    }
  }, 1800);
}

async function runOneTimeGlobalCacheReset(): Promise<void> {
  if (typeof window === 'undefined' || import.meta.env.DEV) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  try {
    const doneVer = localStorage.getItem(PWA_CACHE_RESET_KEY);
    if (doneVer === PWA_CACHE_RESET_VERSION) return;
    localStorage.setItem(PWA_CACHE_RESET_KEY, PWA_CACHE_RESET_VERSION);
  } catch {
    // if localStorage is blocked, rely on session guard in triggerSafeReload
    return;
  }

  await clearStalePwaCaches(true);
  if (activeRegistration) {
    await activeRegistration.update().catch(() => {});
  }
  await triggerSafeReload(`global-reset-${PWA_CACHE_RESET_VERSION}`);
}

export function initPwaAutoUpdater(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

  if (import.meta.env.DEV) {
    void clearStalePwaCaches(false);
    navigator.serviceWorker.getRegistrations().then((regs) => {
      regs.forEach((reg) => {
        void reg.unregister();
      });
    });
    return;
  }

  // Only remove obsolete v1/legacy caches on startup — keep active Workbox precache & hashed CSS/JS intact!
  void clearObsoleteLegacyCaches();
  void ensureUnifiedServiceWorker();
  setupBrokenAssetRecovery();
  void runOneTimeGlobalCacheReset();

  navigator.serviceWorker.addEventListener('message', (event) => {
    const data = event.data;
    if (data && data.type === 'CKSB_CACHE_RESET') {
      const ver = typeof data.version === 'string' ? data.version : PWA_CACHE_RESET_VERSION;
      try {
        if (localStorage.getItem(PWA_CACHE_RESET_KEY) === ver) return;
        localStorage.setItem(PWA_CACHE_RESET_KEY, ver);
      } catch {
        // ignore storage errors
      }
      void triggerSafeReload(`sw-reset-${ver}`);
    }
  });

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    const localBuildId = typeof __APP_BUILD_ID__ === 'string' ? __APP_BUILD_ID__ : 'prod';
    void triggerSafeReload(`sw-${localBuildId}`);
  });

  updateSWFn = registerSW({
    immediate: true,
    onNeedRefresh() {
      if (updateSWFn) {
        void updateSWFn(true);
      }
    },
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      activeRegistration = registration;
      void registerBackgroundSync(registration);
      void registration.update().catch(() => {});
    },
  });

  const runUpdateCheck = () => {
    if (document.visibilityState !== 'visible') return;
    void checkServerBuildVersion(false);
  };
  const runForcedResumeCheck = () => {
    void checkServerBuildVersion(true);
  };

  window.setTimeout(() => {
    void checkServerBuildVersion(true);
  }, 1200);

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
