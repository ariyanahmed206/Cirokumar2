import { StoreState } from '../types';

const MEDIA_CACHE_NAME = 'cksb-media-cache-v1';
const SESSION_WARMED_KEY = 'cksb_warmed_urls_v1';

const inMemoryWarmed = new Set<string>();
let activeRunId = 0;

function loadSessionWarmed(): Set<string> {
  if (inMemoryWarmed.size > 0) return inMemoryWarmed;
  try {
    const raw = sessionStorage.getItem(SESSION_WARMED_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const u of parsed) {
          if (typeof u === 'string') inMemoryWarmed.add(u);
        }
      }
    }
  } catch {
    // ignore storage errors
  }
  return inMemoryWarmed;
}

function markWarmed(url: string) {
  inMemoryWarmed.add(url);
  try {
    sessionStorage.setItem(SESSION_WARMED_KEY, JSON.stringify(Array.from(inMemoryWarmed).slice(-600)));
  } catch {
    // ignore quota errors
  }
}

function collectMediaUrls(state: StoreState): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];

  const push = (raw?: string) => {
    const url = typeof raw === 'string' ? raw.trim() : '';
    if (!url || url.startsWith('data:') || url.includes('priv=1')) return;
    if (!seen.has(url)) {
      seen.add(url);
      ordered.push(url);
    }
  };

  // Tier 1: Site branding, hero banner & recent editorial media
  push(state.settings.logoUrl);
  for (const h of state.settings.heroImages || []) push(h);
  for (const item of (state.news || []).slice(0, 12)) {
    push(item.imageUrl);
    for (const img of item.images || []) push(img);
  }
  for (const item of (state.events || []).slice(0, 12)) {
    push(item.imageUrl);
    for (const img of item.images || []) push(img);
  }
  for (const item of (state.notices || []).slice(0, 12)) {
    push(item.imageUrl);
    for (const img of item.images || []) push(img);
  }

  // Tier 2: Visible member avatars
  for (const m of state.members || []) {
    if (m.photoVisible && m.photoUrl) {
      push(m.photoUrl);
    }
  }

  return ordered;
}

async function warmSingleUrl(url: string, cache: Cache | null): Promise<void> {
  try {
    if (cache) {
      const existing = await cache.match(url);
      if (existing) {
        markWarmed(url);
        return;
      }
    }

    if (url.startsWith('/')) {
      const res = await fetch(url, {
        credentials: 'same-origin',
        cache: 'force-cache',
        priority: 'low',
      } as RequestInit);
      if (res.ok) {
        if (cache) {
          await cache.put(url, res.clone()).catch(() => undefined);
        }
        markWarmed(url);
      } else if (res.type === 'opaqueredirect' || res.redirected) {
        // Redirected /api/media/... to external URL — warm via Image element into HTTP disk cache
        await warmExternalViaImage(url);
        markWarmed(url);
      }
      return;
    }

    if (/^https?:\/\//i.test(url)) {
      await warmExternalViaImage(url);
      markWarmed(url);
    }
  } catch {
    // Never interrupt app on background preload error
  }
}

function warmExternalViaImage(url: string): Promise<void> {
  return new Promise((resolve) => {
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';
    const done = () => resolve();
    img.onload = done;
    img.onerror = done;
    window.setTimeout(done, 5000);
    img.src = url;
  });
}

function scheduleIdle(cb: () => void, delayMs = 250): number {
  const w = window as unknown as {
    requestIdleCallback?: (fn: () => void, opts?: { timeout: number }) => number;
  };
  if (typeof w.requestIdleCallback === 'function') {
    return w.requestIdleCallback(cb, { timeout: 2000 });
  }
  return window.setTimeout(cb, delayMs);
}

/**
 * Gently pre-warms site images into CacheStorage ('cksb-media-cache-v1') & HTTP disk cache
 * during idle time after first paint so subsequent page views and revisits open in 0ms.
 */
export function prewarmSiteMedia(state: StoreState): void {
  if (typeof window === 'undefined') return;
  const conn = (navigator as unknown as { connection?: { saveData?: boolean } }).connection;
  if (conn?.saveData) return;

  const warmed = loadSessionWarmed();
  const pending = collectMediaUrls(state).filter((u) => !warmed.has(u));
  if (pending.length === 0) return;

  const runId = ++activeRunId;
  scheduleIdle(() => {
    void (async () => {
      const cache =
        typeof caches !== 'undefined'
          ? await caches.open(MEDIA_CACHE_NAME).catch(() => null)
          : null;

      const CONCURRENCY = 3;
      for (let i = 0; i < pending.length; i += CONCURRENCY) {
        if (runId !== activeRunId) return;
        const batch = pending.slice(i, i + CONCURRENCY);
        await Promise.all(batch.map((url) => warmSingleUrl(url, cache)));
        await new Promise((r) => window.setTimeout(r, 90));
      }
    })();
  }, 600);
}
