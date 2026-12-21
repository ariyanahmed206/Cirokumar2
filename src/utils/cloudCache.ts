import {
  BootstrapDeltaResponse,
  CollectionDelta,
  SyncFingerprintPayload,
  SyncMetaHashes,
  hashCommittee,
  hashContactMessages,
  hashEvent,
  hashMember,
  hashNews,
  hashNotice,
  hashNotification,
  hashPayments,
  hashPoll,
  hashSettings,
} from './syncHash';
import type {
  Committee,
  EventItem,
  Member,
  NewsItem,
  NoticeItem,
  NotificationItem,
  SiteSettings,
  StoreState,
} from '../types';

const IDB_NAME = 'cksb_cloud_cache_db';
const IDB_STORE = 'snapshots';
const IDB_KEY = 'cloud_v2';
const FAST_MIRROR_KEY = 'cksb_cloud_cache_v2';
const LEGACY_CACHE_KEY = 'cksb_cloud_cache_v1';
const LEGACY_ETAG_KEY = 'cksb_cloud_etag_v1';
const MAX_LOCAL_MIRROR_BYTES = 1_500_000;

export interface PersistedCloudSnapshot {
  version: 2;
  hasAdmins: boolean;
  schemaPending: boolean;
  savedAt: number;
  syncRev?: string;
  mediaRev?: string;
  syncHashes?: SyncMetaHashes;
  data: {
    members: Member[];
    committees: Committee[];
    events: EventItem[];
    notices: NoticeItem[];
    news: NewsItem[];
    notifications: NotificationItem[];
    polls: StoreState['polls'];
    payments: StoreState['payments'];
    settings: SiteSettings;
  };
}

function hydrateSnapshotToState(
  snap: PersistedCloudSnapshot,
  readIds: Set<string>,
  rsvpIds: string[],
  defaultSettings: SiteSettings,
  defaultPayments: StoreState['payments'],
): StoreState {
  return {
    members: Array.isArray(snap.data.members) ? snap.data.members : [],
    committees: Array.isArray(snap.data.committees) ? snap.data.committees : [],
    events: Array.isArray(snap.data.events) ? snap.data.events : [],
    notices: Array.isArray(snap.data.notices) ? snap.data.notices : [],
    news: Array.isArray(snap.data.news) ? snap.data.news : [],
    notifications: (Array.isArray(snap.data.notifications) ? snap.data.notifications : []).map(
      (n) => ({
        ...n,
        read: readIds.has(n.id),
      }),
    ),
    polls: Array.isArray(snap.data.polls) ? snap.data.polls : [],
    payments:
      Array.isArray(snap.data.payments) && snap.data.payments.length > 0
        ? snap.data.payments
        : defaultPayments,
    contactMessages: [],
    admins: [],
    settings: {
      ...defaultSettings,
      ...(snap.data.settings || {}),
      heroImages: Array.isArray(snap.data.settings?.heroImages)
        ? snap.data.settings.heroImages
        : [],
    },
    rsvpEventIds: rsvpIds,
  };
}

function openSnapshotDb(): Promise<IDBDatabase | null> {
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

export async function clearJsonApiCaches(): Promise<void> {
  if (typeof window === 'undefined' || typeof caches === 'undefined') return;
  try {
    const keys = await caches.keys().catch(() => []);
    await Promise.all(
      keys
        .filter((k) => k.startsWith('cksb-public-api'))
        .map((k) => caches.delete(k).catch(() => false)),
    );
  } catch {
    // ignore cache errors
  }
}

export async function clearAllClientDataCaches(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(FAST_MIRROR_KEY);
    localStorage.removeItem(LEGACY_CACHE_KEY);
    localStorage.removeItem(LEGACY_ETAG_KEY);
    localStorage.removeItem('cksb_store_v1');
    localStorage.removeItem('cksb_warmed_urls_v4');
  } catch {
    // ignore storage errors
  }
  try {
    if ('indexedDB' in window) {
      window.indexedDB.deleteDatabase(IDB_NAME);
      window.indexedDB.deleteDatabase('cksb_thumb_bundle_db');
    }
  } catch {
    // ignore indexedDB errors
  }
  try {
    if (typeof caches !== 'undefined') {
      const keys = await caches.keys().catch(() => []);
      await Promise.all(
        keys
          .filter(
            (k) =>
              k.startsWith('cksb-public-api') ||
              k.startsWith('cksb-media-cache') ||
              k.startsWith('cksb-static-media') ||
              k.startsWith('cksb-ext-images') ||
              k.startsWith('cksb-hashed-assets') ||
              k.startsWith('workbox-') ||
              k.startsWith('vite-') ||
              k.includes('precache'),
          )
          .map((k) => caches.delete(k).catch(() => false)),
      );
    }
  } catch {
    // ignore cache storage errors
  }
}

export function loadFastMirrorSnapshot(
  readIds: Set<string>,
  rsvpIds: string[],
  defaultSettings: SiteSettings,
  defaultPayments: StoreState['payments'],
): {
  state: StoreState;
  hasAdmins: boolean;
  schemaPending: boolean;
  syncRev?: string;
  mediaRev?: string;
  syncHashes?: SyncMetaHashes;
} | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(FAST_MIRROR_KEY);
    if (!raw) return null;
    const snap = JSON.parse(raw) as PersistedCloudSnapshot;
    if (!snap || snap.version !== 2 || !snap.data) return null;
    return {
      state: hydrateSnapshotToState(snap, readIds, rsvpIds, defaultSettings, defaultPayments),
      hasAdmins: Boolean(snap.hasAdmins),
      schemaPending: Boolean(snap.schemaPending),
      syncRev: typeof snap.syncRev === 'string' && snap.syncRev.trim() ? snap.syncRev.trim() : undefined,
      mediaRev: typeof snap.mediaRev === 'string' && snap.mediaRev.trim() ? snap.mediaRev.trim() : undefined,
      syncHashes: snap.syncHashes,
    };
  } catch {
    return null;
  }
}

export async function loadIndexedDbSnapshot(
  readIds: Set<string>,
  rsvpIds: string[],
  defaultSettings: SiteSettings,
  defaultPayments: StoreState['payments'],
): Promise<{
  state: StoreState;
  hasAdmins: boolean;
  schemaPending: boolean;
  syncRev?: string;
  mediaRev?: string;
  syncHashes?: SyncMetaHashes;
} | null> {
  const db = await openSnapshotDb();
  if (!db) return null;
  try {
    const snap = await new Promise<PersistedCloudSnapshot | null>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const store = tx.objectStore(IDB_STORE);
        const req = store.get(IDB_KEY);
        req.onsuccess = () => resolve((req.result as PersistedCloudSnapshot) || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    if (!snap || snap.version !== 2 || !snap.data) return null;
    return {
      state: hydrateSnapshotToState(snap, readIds, rsvpIds, defaultSettings, defaultPayments),
      hasAdmins: Boolean(snap.hasAdmins),
      schemaPending: Boolean(snap.schemaPending),
      syncRev: typeof snap.syncRev === 'string' && snap.syncRev.trim() ? snap.syncRev.trim() : undefined,
      mediaRev: typeof snap.mediaRev === 'string' && snap.mediaRev.trim() ? snap.mediaRev.trim() : undefined,
      syncHashes: snap.syncHashes,
    };
  } finally {
    try {
      db.close();
    } catch {
      // ignore
    }
  }
}

export async function persistCloudSnapshot(
  snapshot: StoreState,
  meta: {
    hasAdmins: boolean;
    schemaPending: boolean;
    syncRev?: string;
    mediaRev?: string;
    syncHashes?: SyncMetaHashes;
  },
): Promise<void> {
  if (typeof window === 'undefined') return;
  const payload: PersistedCloudSnapshot = {
    version: 2,
    hasAdmins: Boolean(meta.hasAdmins),
    schemaPending: Boolean(meta.schemaPending),
    savedAt: Date.now(),
    ...(meta.syncRev ? { syncRev: meta.syncRev } : {}),
    ...(meta.mediaRev ? { mediaRev: meta.mediaRev } : {}),
    ...(meta.syncHashes ? { syncHashes: meta.syncHashes } : {}),
    data: {
      // Strip private admin contact messages & hidden member photos before persisting publicly
      members: (snapshot.members || []).map((m) =>
        m.photoVisible ? m : { ...m, photoUrl: undefined },
      ),
      committees: snapshot.committees || [],
      events: snapshot.events || [],
      notices: snapshot.notices || [],
      news: snapshot.news || [],
      notifications: (snapshot.notifications || []).map((n) => ({ ...n, read: false })),
      polls: snapshot.polls || [],
      payments: snapshot.payments || [],
      settings: snapshot.settings,
    },
  };

  try {
    const serialized = JSON.stringify(payload);
    if (serialized.length <= MAX_LOCAL_MIRROR_BYTES) {
      localStorage.setItem(FAST_MIRROR_KEY, serialized);
    } else {
      localStorage.removeItem(FAST_MIRROR_KEY);
    }
    localStorage.removeItem(LEGACY_CACHE_KEY);
    localStorage.removeItem(LEGACY_ETAG_KEY);
  } catch {
    // ignore quota errors; IndexedDB below handles larger snapshots
  }

  const db = await openSnapshotDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(payload, IDB_KEY);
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

function toRecordHashMap<T extends { id: string }>(
  items: T[],
  hashFn: (item: T) => string,
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const item of items) {
    if (item && item.id) {
      map[item.id] = hashFn(item);
    }
  }
  return map;
}

export function buildSyncFingerprints(
  state: StoreState,
  meta: {
    hasAdmins: boolean;
    schemaPending: boolean;
    syncHashes?: SyncMetaHashes;
    isStaff: boolean;
  },
): SyncFingerprintPayload {
  return {
    hasAdmins: meta.hasAdmins,
    schemaPending: meta.schemaPending,
    paymentsHash: meta.syncHashes?.payments || hashPayments(state.payments),
    settingsHash: meta.syncHashes?.settings || hashSettings(state.settings),
    ...(meta.isStaff
      ? {
          contactMessagesHash:
            meta.syncHashes?.contactMessages || hashContactMessages(state.contactMessages || []),
        }
      : {}),
    collections: {
      members: toRecordHashMap(state.members, hashMember),
      committees: toRecordHashMap(state.committees, hashCommittee),
      events: toRecordHashMap(state.events, hashEvent),
      notices: toRecordHashMap(state.notices, hashNotice),
      news: toRecordHashMap(state.news, hashNews),
      notifications: toRecordHashMap(state.notifications, hashNotification),
      polls: toRecordHashMap(state.polls || [], hashPoll),
    },
  };
}

function mergeCollectionDelta<T extends { id: string }>(
  existing: T[],
  delta: CollectionDelta<T> | undefined,
  mergeCachedMedia?: (incoming: T, previous: T | undefined) => T,
): T[] {
  if (!delta) return existing;

  const prevMap = new Map<string, T>();
  for (const item of existing) {
    prevMap.set(item.id, item);
  }
  for (const rid of delta.removedIds || []) {
    prevMap.delete(rid);
  }
  for (const up of delta.upserted || []) {
    const prev = prevMap.get(up.id);
    prevMap.set(up.id, mergeCachedMedia ? mergeCachedMedia(up, prev) : up);
  }

  if (Array.isArray(delta.order) && delta.order.length > 0) {
    const ordered: T[] = [];
    const seen = new Set<string>();
    for (const id of delta.order) {
      const item = prevMap.get(id);
      if (item) {
        ordered.push(item);
        seen.add(id);
      }
    }
    for (const item of prevMap.values()) {
      if (!seen.has(item.id)) ordered.push(item);
    }
    return ordered;
  }

  return Array.from(prevMap.values());
}

export function applyDeltaToStoreState(
  prev: StoreState,
  resp: BootstrapDeltaResponse,
  options: {
    readIds: Set<string>;
    rsvpIds: string[];
    isStaffUser: boolean;
    defaultSettings: SiteSettings;
    defaultPayments: StoreState['payments'];
  },
): StoreState {
  const deltas = resp.deltas || {};
  const mediaPending = Boolean(resp.mediaPending);

  const nextMembers = mergeCollectionDelta(prev.members, deltas.members, (incoming, old) => {
    if (incoming.photoUrl) return incoming;
    if (mediaPending && old?.photoUrl && (incoming.photoVisible || options.isStaffUser)) {
      return { ...incoming, photoUrl: old.photoUrl };
    }
    return incoming;
  });

  const nextCommittees = mergeCollectionDelta(prev.committees, deltas.committees);

  const nextEvents = mergeCollectionDelta(prev.events, deltas.events, (incoming, old) => {
    if (incoming.images && incoming.images.length > 0) return incoming;
    if (mediaPending && old?.images && old.images.length > 0) {
      return { ...incoming, imageUrl: old.images[0], images: old.images };
    }
    return incoming;
  });

  const nextNotices = mergeCollectionDelta(prev.notices, deltas.notices, (incoming, old) => {
    if (incoming.images && incoming.images.length > 0) return incoming;
    if (mediaPending && old?.images && old.images.length > 0) {
      return { ...incoming, imageUrl: old.images[0], images: old.images };
    }
    return incoming;
  });

  const nextNews = mergeCollectionDelta(prev.news, deltas.news, (incoming, old) => {
    if (incoming.images && incoming.images.length > 0) return incoming;
    if (mediaPending && old?.images && old.images.length > 0) {
      return { ...incoming, imageUrl: old.images[0], images: old.images };
    }
    return incoming;
  });

  const nextNotifications = mergeCollectionDelta(
    prev.notifications,
    deltas.notifications,
  ).map((n) => ({
    ...n,
    read: options.readIds.has(n.id),
  }));

  const nextPolls = mergeCollectionDelta(prev.polls || [], deltas.polls);

  const nextSettings: SiteSettings = deltas.settings
    ? {
        ...options.defaultSettings,
        ...deltas.settings,
        logoUrl:
          deltas.settings.logoUrl ??
          (mediaPending
            ? prev.settings.logoUrl || options.defaultSettings.logoUrl
            : options.defaultSettings.logoUrl),
        heroImages:
          Array.isArray(deltas.settings.heroImages) && deltas.settings.heroImages.length > 0
            ? deltas.settings.heroImages
            : mediaPending
              ? prev.settings.heroImages || []
              : [],
      }
    : prev.settings;

  return {
    ...prev,
    members: nextMembers,
    committees: nextCommittees,
    events: nextEvents,
    notices: nextNotices,
    news: nextNews,
    notifications: nextNotifications,
    polls: nextPolls,
    payments:
      deltas.payments && deltas.payments.length > 0
        ? deltas.payments
        : prev.payments.length > 0
          ? prev.payments
          : options.defaultPayments,
    contactMessages: deltas.contactMessages ?? prev.contactMessages,
    settings: nextSettings,
    rsvpEventIds: options.rsvpIds,
  };
}
