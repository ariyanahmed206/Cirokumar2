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

export function loadFastMirrorSnapshot(
  readIds: Set<string>,
  rsvpIds: string[],
  defaultSettings: SiteSettings,
  defaultPayments: StoreState['payments'],
): {
  state: StoreState;
  hasAdmins: boolean;
  schemaPending: boolean;
  syncHashes?: SyncMetaHashes;
} | null {
  try {
    const rawV2 = localStorage.getItem(FAST_MIRROR_KEY);
    if (rawV2) {
      const parsed = JSON.parse(rawV2) as PersistedCloudSnapshot;
      if (parsed?.version === 2 && parsed?.data && Array.isArray(parsed.data.members)) {
        return {
          hasAdmins: Boolean(parsed.hasAdmins),
          schemaPending: Boolean(parsed.schemaPending),
          syncHashes: parsed.syncHashes,
          state: hydrateSnapshotToState(
            parsed,
            readIds,
            rsvpIds,
            defaultSettings,
            defaultPayments,
          ),
        };
      }
    }

    // One-time upgrade path from v1 localStorage cache if present
    const rawV1 = localStorage.getItem(LEGACY_CACHE_KEY);
    if (rawV1) {
      const legacy = JSON.parse(rawV1) as { hasAdmins?: boolean; data?: Partial<StoreState> };
      if (legacy?.data && Array.isArray(legacy.data.members)) {
        const converted: PersistedCloudSnapshot = {
          version: 2,
          hasAdmins: Boolean(legacy.hasAdmins),
          schemaPending: false,
          savedAt: Date.now(),
          data: {
            members: legacy.data.members || [],
            committees: legacy.data.committees || [],
            events: legacy.data.events || [],
            notices: legacy.data.notices || [],
            news: legacy.data.news || [],
            notifications: legacy.data.notifications || [],
            polls: legacy.data.polls || [],
            payments: legacy.data.payments || defaultPayments,
            settings: { ...defaultSettings, ...(legacy.data.settings || {}) },
          },
        };
        return {
          hasAdmins: converted.hasAdmins,
          schemaPending: false,
          state: hydrateSnapshotToState(
            converted,
            readIds,
            rsvpIds,
            defaultSettings,
            defaultPayments,
          ),
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function openCacheDb(): Promise<IDBDatabase | null> {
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

export async function loadIndexedDbSnapshot(
  readIds: Set<string>,
  rsvpIds: string[],
  defaultSettings: SiteSettings,
  defaultPayments: StoreState['payments'],
): Promise<{
  state: StoreState;
  hasAdmins: boolean;
  schemaPending: boolean;
  syncHashes?: SyncMetaHashes;
} | null> {
  const db = await openCacheDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => {
        const snap = req.result as PersistedCloudSnapshot | undefined;
        if (snap?.version === 2 && snap?.data && Array.isArray(snap.data.members)) {
          resolve({
            hasAdmins: Boolean(snap.hasAdmins),
            schemaPending: Boolean(snap.schemaPending),
            syncHashes: snap.syncHashes,
            state: hydrateSnapshotToState(
              snap,
              readIds,
              rsvpIds,
              defaultSettings,
              defaultPayments,
            ),
          });
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    } finally {
      db.close();
    }
  });
}

export async function persistCloudSnapshot(
  snapshot: StoreState,
  meta: {
    hasAdmins: boolean;
    schemaPending: boolean;
    syncHashes?: SyncMetaHashes;
  },
): Promise<void> {
  const payload: PersistedCloudSnapshot = {
    version: 2,
    hasAdmins: meta.hasAdmins,
    schemaPending: meta.schemaPending,
    savedAt: Date.now(),
    syncHashes: meta.syncHashes,
    data: {
      members: snapshot.members,
      committees: snapshot.committees,
      events: snapshot.events,
      notices: snapshot.notices,
      news: snapshot.news,
      notifications: snapshot.notifications.slice(0, 120).map((n) => ({ ...n, read: false })),
      polls: snapshot.polls || [],
      payments: snapshot.payments,
      settings: snapshot.settings,
    },
  };

  // 1. Write compact JSON mirror to localStorage for instant 0ms synchronous boot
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
    // Ignore localStorage quota limits cleanly; IndexedDB still stores full dataset
  }

  // 2. Always persist full dataset asynchronously in IndexedDB (handles large member lists cleanly)
  const db = await openCacheDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(payload, IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    } finally {
      db.close();
    }
  });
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
