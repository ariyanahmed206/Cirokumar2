export type NetworkQuality = 'offline' | 'slow' | 'fast';

export const API_CACHE_BUCKET = 'cksb-public-api-v1';
export const NETWORK_FAST_EVENT = 'cksb:network-fast';

const SLOW_MEMORY_TTL_MS = 45_000;
const SLOW_LATENCY_THRESHOLD_MS = 2200;
const FAST_LATENCY_THRESHOLD_MS = 950;

let lastMeasuredSlowAt = 0;

function readNavigatorConnection(): {
  saveData?: boolean;
  effectiveType?: string;
  downlink?: number;
} | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as unknown as {
    connection?: { saveData?: boolean; effectiveType?: string; downlink?: number };
    mozConnection?: { saveData?: boolean; effectiveType?: string; downlink?: number };
    webkitConnection?: { saveData?: boolean; effectiveType?: string; downlink?: number };
  };
  return nav.connection || nav.mozConnection || nav.webkitConnection || null;
}

function emitNetworkFastEvent(): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(NETWORK_FAST_EVENT));
  } catch {
    // ignore dispatch errors on legacy webviews
  }
}

export function recordNetworkObservation(durationMs: number, ok: boolean): void {
  const wasSlow = lastMeasuredSlowAt > 0 && Date.now() - lastMeasuredSlowAt < SLOW_MEMORY_TTL_MS;
  if (!ok || durationMs >= SLOW_LATENCY_THRESHOLD_MS) {
    lastMeasuredSlowAt = Date.now();
  } else if (ok && durationMs <= FAST_LATENCY_THRESHOLD_MS) {
    lastMeasuredSlowAt = 0;
    if (wasSlow && getNetworkQuality() === 'fast') {
      emitNetworkFastEvent();
    }
  }
}

export function getNetworkQuality(): NetworkQuality {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'offline';
  }

  const conn = readNavigatorConnection();
  if (conn) {
    if (conn.saveData) return 'slow';
    if (conn.effectiveType === 'slow-2g' || conn.effectiveType === '2g') {
      return 'slow';
    }
    if (
      conn.effectiveType === '3g' &&
      typeof conn.downlink === 'number' &&
      conn.downlink > 0 &&
      conn.downlink < 0.85
    ) {
      return 'slow';
    }
    if (typeof conn.downlink === 'number' && conn.downlink > 0 && conn.downlink < 0.65) {
      return 'slow';
    }
  }

  if (lastMeasuredSlowAt > 0 && Date.now() - lastMeasuredSlowAt < SLOW_MEMORY_TTL_MS) {
    return 'slow';
  }

  return 'fast';
}

export function isSlowOrOfflineNetwork(): boolean {
  return getNetworkQuality() !== 'fast';
}

export async function readCachedJsonFallback<T>(url: string): Promise<T | null> {
  if (typeof window === 'undefined' || typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(API_CACHE_BUCKET);
    const match = await cache.match(url);
    if (!match) return null;
    return (await match.json()) as T;
  } catch {
    return null;
  }
}

export async function writeCachedJsonFallback(url: string, data: unknown): Promise<void> {
  if (typeof window === 'undefined' || typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(API_CACHE_BUCKET);
    const resp = new Response(JSON.stringify(data), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'X-CKSB-Cached-At': String(Date.now()),
      },
    });
    await cache.put(url, resp);
  } catch {
    // ignore storage quota errors gracefully
  }
}

export async function fetchWithAdaptiveTimeout(
  input: RequestInfo | URL,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<Response> {
  const { timeoutMs, signal: externalSignal, ...restInit } = init;
  const quality = getNetworkQuality();
  const resolvedTimeoutMs =
    timeoutMs ?? (quality === 'fast' ? 16_000 : quality === 'slow' ? 24_000 : 4_000);

  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timer =
    typeof window !== 'undefined'
      ? window.setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, resolvedTimeoutMs)
      : undefined;

  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  try {
    const res = await fetch(input, { ...restInit, signal: controller.signal });
    const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
    recordNetworkObservation(elapsed, res.ok);
    return res;
  } catch (err) {
    const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
    if (timedOut || elapsed >= SLOW_LATENCY_THRESHOLD_MS) {
      recordNetworkObservation(elapsed, false);
    }
    throw err;
  } finally {
    if (timer !== undefined && typeof window !== 'undefined') {
      window.clearTimeout(timer);
    }
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}
