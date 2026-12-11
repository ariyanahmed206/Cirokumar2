import { StoreState } from '../types';
import {
  BLANK_TEMPLATE_URL,
  CARD_FONT_URL,
  MEDIA_CACHE_NAME,
  getMemberCardPhotoUrl,
  preloadPhotocardAssets,
} from './photocardCache';

const SESSION_WARMED_KEY = 'cksb_warmed_urls_v2';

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
    sessionStorage.setItem(SESSION_WARMED_KEY, JSON.stringify(Array.from(inMemoryWarmed).slice(-800)));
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

  // Tier 1: Photocard template, Bengali TTF font, site branding, hero banner & recent editorial media
  push(BLANK_TEMPLATE_URL);
  push(CARD_FONT_URL);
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

  // Tier 2: Visible member avatars + CORS-clean photocard endpoints
  for (const m of state.members || []) {
    if (m.photoVisible && m.photoUrl) {
      push(m.photoUrl);
      const cardUrl = getMemberCardPhotoUrl(m);
      if (cardUrl) push(cardUrl);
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

function scheduleIdle(cb: () => void, delayMs = 200): number {
  const w = window as unknown as {
    requestIdleCallback?: (fn: () => void, opts?: { timeout: number }) => number;
  };
  if (typeof w.requestIdleCallback === 'function') {
    return w.requestIdleCallback(cb, { timeout: 1200 });
  }
  return window.setTimeout(cb, delayMs);
}

/**
 * Aggressively pre-warms photocard static assets, site images, and CORS-clean member
 * photocard images into CacheStorage & HTTP disk cache during background idle time so
 * every page and photocard opens instantaneously.
 */
export function prewarmSiteMedia(state: StoreState): void {
  if (typeof window === 'undefined') return;

  // Immediately warm photocard chunk, blank template & font in RAM + CacheStorage
  preloadPhotocardAssets();

  const warmed = loadSessionWarmed();
  const pending = collectMediaUrls(state).filter((u) => !warmed.has(u));
  if (pending.length === 0) return;

  const runId = ++activeRunId;
  scheduleIdle(() => {
    void (async () => {
      const cachesByName = new Map<string, Cache | null>();
      const CONCURRENCY = 5;
      for (let i = 0; i < pending.length; i += CONCURRENCY) {
        if (runId !== activeRunId) return;
        const batch = pending.slice(i, i + CONCURRENCY);
        await Promise.all(batch.map((url) => warmSingleUrl(url, cachesByName)));
        await new Promise((r) => window.setTimeout(r, 25));
      }
    })();
  }, 250);
}
