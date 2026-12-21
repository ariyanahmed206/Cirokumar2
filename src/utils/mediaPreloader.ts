import { StoreState } from '../types';
import {
  BLANK_TEMPLATE_URL,
  CARD_FONT_URL,
  MEDIA_CACHE_NAME,
  preloadPhotocardAssets,
} from './photocardCache';
import { getNetworkQuality } from './networkAdaptive';
import { toMediaPreviewUrl } from './bengali';

const WARMED_STORAGE_KEY = 'cksb_warmed_urls_v4';

const inMemoryWarmed = new Set<string>();
let activeRunId = 0;

function loadWarmedUrls(): Set<string> {
  if (inMemoryWarmed.size > 0) return inMemoryWarmed;
  try {
    const raw = localStorage.getItem(WARMED_STORAGE_KEY);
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
    localStorage.setItem(WARMED_STORAGE_KEY, JSON.stringify(Array.from(inMemoryWarmed).slice(-500)));
  } catch {
    // ignore quota errors
  }
}

function collectMediaUrls(state: StoreState): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];

  const push = (raw?: string | null) => {
    const url = typeof raw === 'string' ? raw.trim() : '';
    if (!url || url.startsWith('data:') || url.includes('priv=1')) return;
    if (!seen.has(url)) {
      seen.add(url);
      ordered.push(url);
    }
  };

  // Tier 1: Photocard template, font, branding, hero banner (hero WebP) & recent 10 editorial media (card WebP)
  push(BLANK_TEMPLATE_URL);
  push(CARD_FONT_URL);
  push(toMediaPreviewUrl(state.settings.logoUrl, 'thumb'));
  for (const h of state.settings.heroImages || []) push(toMediaPreviewUrl(h, 'hero'));
  for (const item of (state.news || []).slice(0, 10)) {
    push(toMediaPreviewUrl(item.imageUrl, 'card'));
    for (const img of (item.images || []).slice(0, 2)) push(toMediaPreviewUrl(img, 'thumb'));
  }
  for (const item of (state.events || []).slice(0, 10)) {
    push(toMediaPreviewUrl(item.imageUrl, 'card'));
    for (const img of (item.images || []).slice(0, 2)) push(toMediaPreviewUrl(img, 'thumb'));
  }
  for (const item of (state.notices || []).slice(0, 10)) {
    push(toMediaPreviewUrl(item.imageUrl, 'card'));
    for (const img of (item.images || []).slice(0, 2)) push(toMediaPreviewUrl(img, 'thumb'));
  }

  // Tier 2: All visible member avatar thumbnails (small ~5KB WebP previews)
  for (const m of state.members || []) {
    if (m.photoVisible && m.photoUrl) {
      push(toMediaPreviewUrl(m.photoUrl, 'thumb'));
    }
  }

  return ordered;
}

function cacheBucketForUrl(url: string): string {
  if (url.startsWith('/fonts/')) return 'cksb-fonts-v1';
  if (url.startsWith('/assets/') || url.startsWith('/src/assets/')) return 'cksb-static-media-v1';
  return MEDIA_CACHE_NAME;
}

async function warmSingleUrl(
  url: string,
  cachesByName: Map<string, Cache | null>,
): Promise<void> {
  try {
    const bucket = cacheBucketForUrl(url);
    let cache = cachesByName.get(bucket);
    if (cache === undefined && typeof caches !== 'undefined') {
      cache = await caches.open(bucket).catch(() => null);
      cachesByName.set(bucket, cache);
    }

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
    window.setTimeout(done, 4500);
    img.src = url;
  });
}

function scheduleIdle(cb: () => void, delayMs = 1000): number {
  const w = window as unknown as {
    requestIdleCallback?: (fn: () => void, opts?: { timeout: number }) => number;
  };
  if (typeof w.requestIdleCallback === 'function') {
    return w.requestIdleCallback(cb, { timeout: 2400 });
  }
  return window.setTimeout(cb, delayMs);
}

/**
 * Pre-warms photocard static assets, site images, and CORS-clean member
 * photocard images into CacheStorage & HTTP disk cache during background idle time so
 * every page and photocard opens instantaneously without slowing initial paint.
 */
export function prewarmSiteMedia(state: StoreState): void {
  if (typeof window === 'undefined') return;
  const quality = getNetworkQuality();
  if (quality === 'offline') return;

  const runId = ++activeRunId;
  scheduleIdle(() => {
    if (runId !== activeRunId) return;
    const currentQuality = getNetworkQuality();
    if (currentQuality === 'offline') return;
    preloadPhotocardAssets();

    const warmed = loadWarmedUrls();
    const allUrls = collectMediaUrls(state);
    const limit = currentQuality === 'slow' ? 24 : allUrls.length;
    const queue = allUrls.filter((u) => !warmed.has(u)).slice(0, limit);
    if (queue.length === 0) return;

    const cachesByName = new Map<string, Cache | null>();
    const concurrency = currentQuality === 'slow' ? 2 : 6;
    let idx = 0;

    const worker = async () => {
      while (idx < queue.length && runId === activeRunId) {
        const url = queue[idx++];
        if (!url) continue;
        await warmSingleUrl(url, cachesByName);
      }
    };

    for (let i = 0; i < concurrency; i += 1) {
      void worker();
    }
  }, quality === 'slow' ? 1800 : 800);
}

/**
 * Removes obsolete `?r=<oldMediaRev>` URLs from the warmed list and CacheStorage
 * whenever an admin actually updates images, keeping storage lean and ensuring
 * updated photos always replace stale ones for offline/repeat visits.
 */
export function pruneStaleWarmedMedia(activeMediaRev: string): void {
  const rev = activeMediaRev.trim();
  if (!rev || typeof window === 'undefined') return;
  const warmed = loadWarmedUrls();
  let changed = false;
  for (const url of Array.from(warmed)) {
    if (!url.startsWith('/api/media/') || !url.includes('r=')) continue;
    try {
      const parsed = new URL(url, window.location.origin);
      const urlRev = parsed.searchParams.get('r');
      if (urlRev && urlRev !== rev) {
        warmed.delete(url);
        changed = true;
      }
    } catch {
      // ignore malformed URL
    }
  }
  if (changed) {
    try {
      localStorage.setItem(WARMED_STORAGE_KEY, JSON.stringify(Array.from(warmed).slice(-500)));
    } catch {
      // ignore storage errors
    }
  }
  if (typeof caches !== 'undefined') {
    void caches
      .open(MEDIA_CACHE_NAME)
      .then(async (cache) => {
        const requests = await cache.keys();
        await Promise.all(
          requests.map((req) => {
            try {
              const parsed = new URL(req.url);
              if (!parsed.pathname.startsWith('/api/media/')) return false;
              const urlRev = parsed.searchParams.get('r');
              if (urlRev && urlRev !== rev) {
                return cache.delete(req);
              }
            } catch {
              return false;
            }
            return false;
          }),
        );
      })
      .catch(() => undefined);
  }
}
