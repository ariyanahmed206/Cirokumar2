import { Member } from '../types';

export const BLANK_TEMPLATE_URL =
  '/assets/aistudio/received_1839630130517133-picsay_f5fb2955.jpeg';
export const CARD_FONT_URL = '/fonts/Li-Shadhinata2-2.0.ttf';
export const CARD_FONT_FAMILY = 'LiShadhinata2';
export const MEDIA_CACHE_NAME = 'cksb-media-cache-v3';
const LEGACY_MEDIA_CACHE_NAMES = ['cksb-media-cache-v1', 'cksb-media-cache-v2'];
let legacyCachePurged = false;

function purgeLegacyMediaCache(): void {
  if (legacyCachePurged || typeof caches === 'undefined') return;
  legacyCachePurged = true;
  for (const name of LEGACY_MEDIA_CACHE_NAMES) {
    void caches.delete(name).catch(() => undefined);
  }
}

interface CachedDecodedImage {
  img: HTMLImageElement;
  objectUrl?: string;
}

const MAX_DECODED_PHOTO_CACHE = 120;
const decodedPhotoCache = new Map<string, CachedDecodedImage>();
const inFlightPhotoLoads = new Map<string, Promise<HTMLImageElement | null>>();

let cachedTemplateEntry: CachedDecodedImage | null = null;
let templateLoadPromise: Promise<HTMLImageElement> | null = null;
let cardFontLoadPromise: Promise<void> | null = null;
let modalChunkPreloaded = false;

function quickHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function preloadDigitalIdCardModal(): void {
  if (typeof window === 'undefined' || modalChunkPreloaded) return;
  modalChunkPreloaded = true;
  void import('../components/DigitalIdCardModal').catch(() => {
    modalChunkPreloaded = false;
  });
}

export function ensureCardFontLoaded(): Promise<void> {
  if (typeof window === 'undefined' || typeof FontFace === 'undefined') {
    return Promise.resolve();
  }
  if (!cardFontLoadPromise) {
    cardFontLoadPromise = (async () => {
      try {
        const alreadyLoaded = Array.from(document.fonts).some(
          (f) => f.family.replace(/['"]/g, '') === CARD_FONT_FAMILY && f.status === 'loaded',
        );
        if (!alreadyLoaded) {
          // Warm CacheStorage with HindSiliguri-Regular.ttf if not cached
          if (typeof caches !== 'undefined') {
            try {
              const cache = await caches.open('cksb-fonts-v1');
              const hit = await cache.match(CARD_FONT_URL);
              if (!hit) {
                const fontRes = await fetch(CARD_FONT_URL, {
                  credentials: 'same-origin',
                  cache: 'force-cache',
                });
                if (fontRes.ok) {
                  await cache.put(CARD_FONT_URL, fontRes.clone()).catch(() => undefined);
                }
              }
            } catch {
              // ignore cache errors
            }
          }
          const face = new FontFace(CARD_FONT_FAMILY, `url(${CARD_FONT_URL})`, {
            weight: '400',
            style: 'normal',
          });
          const loadedFace = await face.load();
          document.fonts.add(loadedFace);
        }
        await document.fonts.ready;
      } catch {
        // Fallback to stylesheet Hind Siliguri if FontFace fails
      }
    })();
  }
  return cardFontLoadPromise;
}

function loadHtmlImage(src: string, useCors = false): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (useCors) {
      img.crossOrigin = 'anonymous';
    }
    img.decoding = 'async';
    img.onload = async () => {
      if (typeof img.decode === 'function') {
        await img.decode().catch(() => undefined);
      }
      resolve(img);
    };
    img.onerror = () => reject(new Error('Image load failed'));
    img.src = src;
  });
}

function extractQueryVersion(url: string): string {
  const m = url.match(/[?&]v=([^&#]+)/i);
  return m ? decodeURIComponent(m[1]).trim() : '';
}

async function pruneOldMemberCardEntries(cache: Cache, freshUrl: string): Promise<void> {
  const match = freshUrl.match(/^(\/api\/id-card\/photo\/[^?#]+)/i);
  if (!match) return;
  const basePath = match[1];
  try {
    const keys = await cache.keys();
    await Promise.all(
      keys
        .filter((req) => {
          try {
            const parsed = new URL(req.url);
            return parsed.pathname === basePath && `${parsed.pathname}${parsed.search}` !== freshUrl;
          } catch {
            return false;
          }
        })
        .map((req) => cache.delete(req).catch(() => false)),
    );
  } catch {
    // ignore cache pruning errors
  }
}

async function fetchImageFromCacheOrNetwork(
  url: string,
  cacheName: string,
  allowStore: boolean,
): Promise<CachedDecodedImage | null> {
  purgeLegacyMediaCache();
  const expectedHash = url.startsWith('/api/id-card/photo/') ? extractQueryVersion(url) : '';
  let cache: Cache | null = null;
  if (typeof caches !== 'undefined') {
    cache = await caches.open(cacheName).catch(() => null);
    if (cache) {
      const hit = await cache.match(url).catch(() => undefined);
      if (hit && hit.ok) {
        const hitHash = (hit.headers.get('x-cksb-media-hash') || '').trim();
        if (expectedHash && hitHash && hitHash !== expectedHash) {
          void cache.delete(url).catch(() => undefined);
        } else {
          const ct = (hit.headers.get('content-type') || '').toLowerCase();
          if (!ct || ct.startsWith('image/')) {
            const blob = await hit.blob();
            if (blob.size > 0) {
              const objectUrl = URL.createObjectURL(blob);
              try {
                const img = await loadHtmlImage(objectUrl, false);
                return { img, objectUrl };
              } catch {
                URL.revokeObjectURL(objectUrl);
              }
            }
          }
        }
      }
    }
  }

  const res = await fetch(url, {
    credentials: 'same-origin',
    cache: allowStore && !url.startsWith('/api/id-card/photo/') ? 'force-cache' : 'no-cache',
  });
  if (!res.ok) return null;
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (ct && !ct.startsWith('image/')) return null;

  const resHash = (res.headers.get('x-cksb-media-hash') || '').trim();
  const hashValid = !expectedHash || !resHash || resHash === expectedHash;

  if (allowStore && cache && hashValid) {
    void cache.put(url, res.clone()).catch(() => undefined);
    if (url.startsWith('/api/id-card/photo/')) {
      void pruneOldMemberCardEntries(cache, url);
    }
  }
  const blob = await res.blob();
  if (blob.size === 0) return null;
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await loadHtmlImage(objectUrl, false);
    return { img, objectUrl };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

export function getCachedTemplateImage(): HTMLImageElement | null {
  return cachedTemplateEntry?.img || null;
}

export function loadTemplateImage(): Promise<HTMLImageElement> {
  if (cachedTemplateEntry?.img) {
    return Promise.resolve(cachedTemplateEntry.img);
  }
  if (!templateLoadPromise) {
    templateLoadPromise = (async () => {
      try {
        const entry = await fetchImageFromCacheOrNetwork(
          BLANK_TEMPLATE_URL,
          'cksb-static-media-v1',
          true,
        );
        if (entry) {
          cachedTemplateEntry = entry;
          return entry.img;
        }
      } catch {
        // Fall back to direct image load below
      }
      const img = await loadHtmlImage(BLANK_TEMPLATE_URL, true);
      cachedTemplateEntry = { img };
      return img;
    })().catch((err) => {
      templateLoadPromise = null;
      throw err;
    });
  }
  return templateLoadPromise;
}

export function getMemberCardPhotoUrl(
  member: Pick<Member, 'id' | 'photoUrl' | 'photoVisible'>,
): string | null {
  const raw = typeof member.photoUrl === 'string' ? member.photoUrl.trim() : '';
  if (!raw || !member.photoVisible) return null;
  if (raw.startsWith('data:image/')) return raw;
  if (
    raw.startsWith('/assets/') ||
    raw.startsWith('/src/') ||
    raw.startsWith('/fonts/') ||
    raw.startsWith('/api/media/committee-member/')
  ) {
    return raw;
  }

  const vMatch = raw.match(/[?&]v=([^&#]+)/i);
  const version = vMatch ? vMatch[1] : quickHash(raw);
  const privSuffix = raw.includes('priv=1') ? '&priv=1' : '';
  return `/api/id-card/photo/${encodeURIComponent(member.id)}?v=${encodeURIComponent(version)}${privSuffix}`;
}

export function getMemberCardPhotoCacheKey(
  member: Pick<Member, 'id' | 'photoUrl' | 'photoVisible'>,
): string {
  return `${member.id}::${member.photoVisible ? '1' : '0'}::${(member.photoUrl || '').trim()}`;
}

function putDecodedPhotoCache(key: string, entry: CachedDecodedImage) {
  const memberPrefixIdx = key.indexOf('::');
  if (memberPrefixIdx > 0) {
    const memberPrefix = key.slice(0, memberPrefixIdx + 2);
    for (const [existingKey, existingEntry] of Array.from(decodedPhotoCache.entries())) {
      if (existingKey !== key && existingKey.startsWith(memberPrefix)) {
        decodedPhotoCache.delete(existingKey);
        if (existingEntry.objectUrl) {
          URL.revokeObjectURL(existingEntry.objectUrl);
        }
      }
    }
  }
  const existing = decodedPhotoCache.get(key);
  if (existing) {
    decodedPhotoCache.delete(key);
  }
  while (decodedPhotoCache.size >= MAX_DECODED_PHOTO_CACHE) {
    const oldestKey = decodedPhotoCache.keys().next().value;
    if (!oldestKey) break;
    const oldest = decodedPhotoCache.get(oldestKey);
    decodedPhotoCache.delete(oldestKey);
    if (oldest?.objectUrl) {
      URL.revokeObjectURL(oldest.objectUrl);
    }
  }
  decodedPhotoCache.set(key, entry);
}

export function getCachedMemberPhotoImage(
  member: Pick<Member, 'id' | 'photoUrl' | 'photoVisible'>,
): HTMLImageElement | null {
  const key = getMemberCardPhotoCacheKey(member);
  const hit = decodedPhotoCache.get(key);
  if (!hit) return null;
  // Refresh LRU order
  decodedPhotoCache.delete(key);
  decodedPhotoCache.set(key, hit);
  return hit.img;
}

export function loadMemberPhotoForCard(
  member: Pick<Member, 'id' | 'photoUrl' | 'photoVisible'>,
): Promise<HTMLImageElement | null> {
  const cached = getCachedMemberPhotoImage(member);
  if (cached) return Promise.resolve(cached);

  const rawUrl = typeof member.photoUrl === 'string' ? member.photoUrl.trim() : '';
  if (!rawUrl || !member.photoVisible) return Promise.resolve(null);

  const key = getMemberCardPhotoCacheKey(member);
  const existingPromise = inFlightPhotoLoads.get(key);
  if (existingPromise) return existingPromise;

  const task = (async (): Promise<HTMLImageElement | null> => {
    try {
      if (rawUrl.startsWith('data:image/')) {
        const img = await loadHtmlImage(rawUrl, false);
        putDecodedPhotoCache(key, { img });
        return img;
      }

      const cardPhotoUrl = getMemberCardPhotoUrl(member);
      if (cardPhotoUrl) {
        const allowCache = !cardPhotoUrl.includes('priv=1');
        try {
          const entry = await fetchImageFromCacheOrNetwork(
            cardPhotoUrl,
            MEDIA_CACHE_NAME,
            allowCache,
          );
          if (entry) {
            putDecodedPhotoCache(key, entry);
            return entry.img;
          }
        } catch {
          // Continue to legacy POST fallback below
        }
      }

      // Fallback to POST /api/id-card/photo if GET failed
      const res = await fetch('/api/id-card/photo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ photoUrl: rawUrl }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.imageDataUrl) {
        return null;
      }
      const img = await loadHtmlImage(body.imageDataUrl, false);
      putDecodedPhotoCache(key, { img });
      return img;
    } catch {
      return null;
    } finally {
      inFlightPhotoLoads.delete(key);
    }
  })();

  inFlightPhotoLoads.set(key, task);
  return task;
}

/**
 * Eagerly preloads photocard modal JS chunk, blank template, Bengali TTF font,
 * and optionally the target member's CORS-clean photocard photo into RAM + CacheStorage.
 */
export function preloadPhotocardAssets(
  member?: Pick<Member, 'id' | 'photoUrl' | 'photoVisible'> | null,
): void {
  if (typeof window === 'undefined') return;
  preloadDigitalIdCardModal();
  void ensureCardFontLoaded();
  void loadTemplateImage().catch(() => undefined);
  if (member && member.photoVisible && member.photoUrl) {
    void loadMemberPhotoForCard(member).catch(() => undefined);
  }
}
