import type {
  Committee,
  EventItem,
  Member,
  NewsItem,
  NoticeItem,
  NotificationItem,
  PaymentMethod,
  PollItem,
  SiteSettings,
} from '../types';

export type SyncEntityCollection =
  | 'members'
  | 'committees'
  | 'events'
  | 'notices'
  | 'news'
  | 'notifications'
  | 'polls';

export interface SyncFingerprintPayload {
  hasAdmins?: boolean;
  schemaPending?: boolean;
  paymentsHash?: string;
  settingsHash?: string;
  contactMessagesHash?: string;
  collections: Partial<Record<SyncEntityCollection, Record<string, string>>>;
}

export interface CollectionDelta<T> {
  upserted: T[];
  removedIds: string[];
  order: string[];
}

export interface SyncMetaHashes {
  settings: string;
  payments: string;
  contactMessages?: string;
}

export interface BootstrapDeltaResponse {
  configured: boolean;
  unchanged?: boolean;
  hasAdmins?: boolean;
  schemaPending?: boolean;
  mediaPending?: boolean;
  syncRev?: string;
  mediaRev?: string;
  currentAdmin?: string | null;
  currentRole?: 'admin' | 'moderator' | null;
  currentDivision?: string | null;
  syncHashes?: SyncMetaHashes;
  deltas?: {
    members?: CollectionDelta<Member>;
    committees?: CollectionDelta<Committee>;
    events?: CollectionDelta<EventItem>;
    notices?: CollectionDelta<NoticeItem>;
    news?: CollectionDelta<NewsItem>;
    notifications?: CollectionDelta<NotificationItem>;
    polls?: CollectionDelta<PollItem>;
    payments?: PaymentMethod[];
    settings?: SiteSettings;
    contactMessages?: Array<{
      id: string;
      name: string;
      email: string;
      message: string;
      createdAt: string;
    }>;
  };
}

/**
 * Deterministic 32-bit FNV-1a hash formatted as fixed 8-char hex string.
 * Safe and identical across Node.js and all browsers.
 */
export function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function stableJson(value: unknown): string {
  return JSON.stringify(value);
}

export function hashMember(m: Member): string {
  const textHash = fnv1aHex(
    stableJson([
      m.id,
      m.memberNo,
      m.name,
      Number(m.age),
      m.profession,
      m.area,
      m.bloodGroup || '',
      m.education || '',
      m.phone || '',
      m.email || '',
      m.hobbies || '',
      m.about || '',
      Boolean(m.photoVisible),
      m.joinedAt || '',
      m.referredByMemberId || '',
    ]),
  );
  const mediaHash = m.photoUrl ? fnv1aHex(m.photoUrl) : '00000000';
  return `${textHash}:${mediaHash}`;
}

export function hashCommittee(c: Committee): string {
  const textHash = fnv1aHex(
    stableJson([c.id, c.name, c.description || '', c.term || '', c.assignments || []]),
  );
  return `${textHash}:00000000`;
}

export function hashEvent(e: EventItem): string {
  const textHash = fnv1aHex(
    stableJson([
      e.id,
      e.title,
      e.description || '',
      e.date,
      e.time || '',
      e.location || '',
      e.pdfName || '',
      Number(e.rsvpCount) || 0,
      Number(e.viewCount) || 0,
    ]),
  );
  const imgs = e.images && e.images.length > 0 ? e.images : e.imageUrl ? [e.imageUrl] : [];
  const mediaHash = imgs.length > 0 ? fnv1aHex(stableJson(imgs)) : '00000000';
  return `${textHash}:${mediaHash}`;
}

export function hashNotice(n: NoticeItem): string {
  const textHash = fnv1aHex(
    stableJson([
      n.id,
      n.title,
      n.description || '',
      n.date,
      n.time || '',
      n.location || '',
      n.pdfName || '',
      Number(n.viewCount) || 0,
    ]),
  );
  const imgs = n.images && n.images.length > 0 ? n.images : n.imageUrl ? [n.imageUrl] : [];
  const mediaHash = imgs.length > 0 ? fnv1aHex(stableJson(imgs)) : '00000000';
  return `${textHash}:${mediaHash}`;
}

export function hashNews(n: NewsItem): string {
  const textHash = fnv1aHex(
    stableJson([
      n.id,
      n.title,
      n.summary || '',
      n.content || '',
      n.category || '',
      n.author || '',
      n.publishedAt || '',
      Number(n.viewCount) || 0,
    ]),
  );
  const imgs = n.images && n.images.length > 0 ? n.images : n.imageUrl ? [n.imageUrl] : [];
  const mediaHash = imgs.length > 0 ? fnv1aHex(stableJson(imgs)) : '00000000';
  return `${textHash}:${mediaHash}`;
}

export function hashNotification(n: NotificationItem): string {
  // Exclude client-local `read` state
  const textHash = fnv1aHex(
    stableJson([n.id, n.title, n.message, n.createdAt, n.link || '', Number(n.viewCount) || 0]),
  );
  return `${textHash}:00000000`;
}

export function hashPoll(p: PollItem): string {
  const textHash = fnv1aHex(
    stableJson([
      p.id,
      p.question,
      p.description || '',
      p.status,
      p.createdAt,
      p.closesAt || '',
      p.totalVotes || 0,
      p.options || [],
      p.comments || [],
    ]),
  );
  return `${textHash}:00000000`;
}

export function hashPayments(payments: PaymentMethod[]): string {
  return fnv1aHex(
    stableJson(
      (payments || []).map((p) => [p.id, p.label, p.number, p.type, p.accentHex || '']),
    ),
  );
}

export function hashSettings(s: Partial<SiteSettings> | undefined): string {
  const textHash = fnv1aHex(
    stableJson([
      s?.appDownloadUrl || '',
      s?.facebookUrl || '',
      s?.designerCredit || '',
      s?.slogans || null,
      s?.headlineTicker || null,
      (s?.constitution || '').trim(),
    ]),
  );
  const mediaHash = fnv1aHex(
    stableJson([s?.logoUrl || '', Array.isArray(s?.heroImages) ? s.heroImages : []]),
  );
  return `${textHash}:${mediaHash}`;
}

export function hashContactMessages(
  list: Array<{ id: string; name: string; email: string; message: string; createdAt: string }>,
): string {
  return fnv1aHex(
    stableJson((list || []).map((m) => [m.id, m.name, m.email, m.message, m.createdAt])),
  );
}

export function splitSyncHash(combined?: string): { text: string; media: string } {
  if (!combined || typeof combined !== 'string') return { text: '', media: '' };
  const idx = combined.indexOf(':');
  if (idx < 0) return { text: combined, media: '' };
  return { text: combined.slice(0, idx), media: combined.slice(idx + 1) };
}

export function hashesMatch(
  serverHash: string,
  clientHash: string | undefined,
  mediaPending: boolean,
): boolean {
  if (!clientHash) return false;
  if (!mediaPending) return serverHash === clientHash;
  // When server hasn't attached media URLs yet, keep cached client entry if text hash matches
  return splitSyncHash(serverHash).text === splitSyncHash(clientHash).text;
}
