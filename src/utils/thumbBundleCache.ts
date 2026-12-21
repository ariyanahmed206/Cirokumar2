/**
 * Client-side persistent thumbnail bundle cache.
 * Fetches ALL public member avatars, external committee member avatars, and the site logo
 * in ONE single CDN-cached request (/api/media/thumb-bundle?r=<mediaRev>) and stores them
 * in memory + IndexedDB so every avatar renders in 0–10ms on repeat/offline visits and
 * < 0.5s on a fresh visit — eliminating 80+ individual N+1 serverless image requests.
 */

export interface ThumbBundlePayload {
  mediaRev: string;
  logo?: string;
  members: Record<string, string>;
  extMembers: Record<string, string>;
  complete: boolean;
  totalMembers?: number;
  builtMembers?: number;
  updatedAt?: number;
}

const IDB_NAME = 'cksb_thumb_bundle_db';
const IDB_STORE = 'bundles';
const IDB_KEY = 'current_v1';

let memoryBundle: ThumbBundlePayload | null = null;
let memoryVersion = 0;
let inFlightFetch: Promise<ThumbBundlePayload | null> | null = null;
let inFlightRev = '';
let retryTimer: number | null = null;
let retryCount = 0;
let idbHydrationStarted = false;

const listeners = new Set<() => void>();

function notifyListeners() {
  memoryVersion += 1;
  for (const fn of Array.from(listeners)) {
    try {
      fn();
    } catch {
      // ignore subscriber errors
    }
  }
}

export function subscribeThumbBundle(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getThumbBundleVersion(): number {
  return memoryVersion;
}

export function getMemberThumbSync(memberId?: string | null): string | undefined {
  if (!memberId || !memoryBundle) return undefined;
  return memoryBundle.members[memberId] || undefined;
}

export function getExtMemberThumbSync(
  committeeId?: string | null,
  memberId?: string | null,
): string | undefined {
  if (!committeeId || !memberId || !memoryBundle) return undefined;
  return memoryBundle.extMembers[`${committeeId}:${memberId}`] || undefined;
}

export function getLogoThumbSync(): string | undefined {
  if (!memoryBundle) return undefined;
  return memoryBundle.logo || undefined;
}

export function getLoadedThumbBundleRev(): string {
  return memoryBundle?.mediaRev || '';
}

function openThumbDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function persistBundleToIdb(bundle: ThumbBundlePayload): Promise<void> {
  const db = await openThumbDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(bundle, IDB_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  } finally {
    try {
      db.close();
    } catch {
      // ignore
    }
  }
}

export async function clearThumbBundleCache(): Promise<void> {
  memoryBundle = null;
  if (retryTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(retryTimer);
    retryTimer = null;
  }
  retryCount = 0;
  notifyListeners();
  try {
    if (typeof window !== 'undefined' && 'indexedDB' in window) {
      window.indexedDB.deleteDatabase(IDB_NAME);
    }
  } catch {
    // ignore
  }
}

export function hydrateThumbBundleFromIdb(): void {
  if (idbHydrationStarted || typeof window === 'undefined') return;
  idbHydrationStarted = true;
  void (async () => {
    const db = await openThumbDb();
    if (!db) return;
    try {
      const saved = await new Promise<ThumbBundlePayload | null>((resolve) => {
        try {
          const tx = db.transaction(IDB_STORE, 'readonly');
          const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
          req.onsuccess = () => resolve((req.result as ThumbBundlePayload) || null);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
      if (saved && saved.members && typeof saved.members === 'object') {
        // Never overwrite a newer already-fetched network bundle
        if (!memoryBundle || (!memoryBundle.complete && saved.complete)) {
          memoryBundle = {
            mediaRev: typeof saved.mediaRev === 'string' ? saved.mediaRev : '',
            logo: typeof saved.logo === 'string' ? saved.logo : undefined,
            members: saved.members,
            extMembers:
              saved.extMembers && typeof saved.extMembers === 'object' ? saved.extMembers : {},
            complete: Boolean(saved.complete),
            totalMembers: saved.totalMembers,
            builtMembers: saved.builtMembers,
            updatedAt: saved.updatedAt,
          };
          notifyListeners();
        }
      }
    } finally {
      try {
        db.close();
      } catch {
        // ignore
      }
    }
  })();
}

function scheduleIncompleteRetry(mediaRev: string) {
  if (typeof window === 'undefined' || retryCount >= 8) return;
  if (retryTimer !== null) return;
  retryCount += 1;
  const delay = retryCount <= 2 ? 2200 : 4500;
  retryTimer = window.setTimeout(() => {
    retryTimer = null;
    void ensureThumbBundleLoaded(mediaRev, { force: true });
  }, delay);
}

/**
 * Loads the single compact thumbnail bundle for the given mediaRev.
 * - Uses existing in-memory/IndexedDB bundle immediately when matching & complete.
 * - Uses Workbox CacheFirst/HTTP immutable cache when `?r=<mediaRev>` is present.
 * - Safely merges partial bundles while server finishes background thumbnail build.
 */
export async function ensureThumbBundleLoaded(
  mediaRev?: string,
  opts?: { force?: boolean },
): Promise<ThumbBundlePayload | null> {
  if (typeof window === 'undefined') return null;
  hydrateThumbBundleFromIdb();

  const targetRev = (mediaRev || '').trim();
  const force = Boolean(opts?.force);

  if (
    !force &&
    memoryBundle &&
    memoryBundle.complete &&
    (!targetRev || memoryBundle.mediaRev === targetRev) &&
    Object.keys(memoryBundle.members).length > 0
  ) {
    return memoryBundle;
  }

  if (inFlightFetch && inFlightRev === targetRev) {
    return inFlightFetch;
  }

  inFlightRev = targetRev;
  inFlightFetch = (async () => {
    try {
      const url = targetRev
        ? `/api/media/thumb-bundle?r=${encodeURIComponent(targetRev)}`
        : '/api/media/thumb-bundle';
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 14_000);
      let res: Response;
      try {
        res = await fetch(url, {
          credentials: 'omit',
          cache: force ? 'reload' : 'default',
          signal: controller.signal,
        });
      } finally {
        window.clearTimeout(timeoutId);
      }
      if (!res.ok) return memoryBundle;
      const data = (await res.json().catch(() => null)) as Partial<ThumbBundlePayload> | null;
      if (!data || !data.members || typeof data.members !== 'object') {
        return memoryBundle;
      }

      const incomingRev = typeof data.mediaRev === 'string' && data.mediaRev.trim() ? data.mediaRev.trim() : targetRev;
      const isComplete = Boolean(data.complete);

      // Keep any previously known thumbs when server sends a newer partial bundle for the same rev
      const shouldMergePrev = Boolean(
        memoryBundle && incomingRev && memoryBundle.mediaRev === incomingRev && !isComplete,
      );
      const nextBundle: ThumbBundlePayload = {
        mediaRev: incomingRev,
        logo:
          typeof data.logo === 'string' && data.logo.startsWith('data:image/')
            ? data.logo
            : shouldMergePrev
              ? memoryBundle?.logo
              : undefined,
        members: shouldMergePrev
          ? { ...(memoryBundle?.members || {}), ...data.members }
          : { ...data.members },
        extMembers: shouldMergePrev
          ? {
              ...(memoryBundle?.extMembers || {}),
              ...(data.extMembers && typeof data.extMembers === 'object' ? data.extMembers : {}),
            }
          : data.extMembers && typeof data.extMembers === 'object'
            ? { ...data.extMembers }
            : {},
        complete: isComplete,
        totalMembers: typeof data.totalMembers === 'number' ? data.totalMembers : undefined,
        builtMembers: typeof data.builtMembers === 'number' ? data.builtMembers : undefined,
        updatedAt: Date.now(),
      };

      memoryBundle = nextBundle;
      notifyListeners();
      void persistBundleToIdb(nextBundle);

      if (isComplete) {
        retryCount = 0;
        if (retryTimer !== null) {
          window.clearTimeout(retryTimer);
          retryTimer = null;
        }
      } else {
        scheduleIncompleteRetry(incomingRev);
      }

      return nextBundle;
    } catch {
      return memoryBundle;
    } finally {
      inFlightFetch = null;
      inFlightRev = '';
    }
  })();

  return inFlightFetch;
}
