import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Committee,
  CommitteeChangeRequest,
  ContentViewKind,
  DuplicateMemberMatch,
  EventItem,
  Member,
  MemberCredentialUpdatePayload,
  MemberDirectMessage,
  MemberDmRequestStatus,
  MemberEditProposal,
  MemberEditRequest,
  MemberGroup,
  MemberGroupMessage,
  MemberInboxPartner,
  MemberInboxThread,
  MemberLetter,
  ModeratorActivity,
  NewsItem,
  NoticeItem,
  NotificationItem,
  PaymentMethod,
  PollItem,
  RegisterMemberResult,
  SiteSettings,
  StaffAccountSummary,
  StaffRole,
  StoreState,
  ToastMessage,
} from '../types';
import { INITIAL_STORE_STATE } from '../data/seed';
import { generateId, getTodayIso, hashPassword } from '../utils/bengali';
import {
  isValidMemberNoFormat,
  normalizeMemberNoInput,
} from '../utils/memberDuplicate';
import {
  applyDeltaToStoreState,
  buildSyncFingerprints,
  clearJsonApiCaches,
  loadFastMirrorSnapshot,
  loadIndexedDbSnapshot,
  persistCloudSnapshot,
} from '../utils/cloudCache';
import {
  NETWORK_FAST_EVENT,
  fetchWithAdaptiveTimeout,
  getNetworkQuality,
  readCachedJsonFallback,
  writeCachedJsonFallback,
} from '../utils/networkAdaptive';
import { prewarmSiteMedia, pruneStaleWarmedMedia } from '../utils/mediaPreloader';
import { ensureThumbBundleLoaded, hydrateThumbBundleFromIdb } from '../utils/thumbBundleCache';
import type { BootstrapDeltaResponse, SyncMetaHashes } from '../utils/syncHash';

const SEVEN_DAYS_MS = 1000 * 60 * 60 * 24 * 7;

const STORAGE_KEY = 'cksb_store_v1';
const READ_NOTIFS_KEY = 'cksb_read_notifs_v1';
const RSVP_EVENTS_KEY = 'cksb_rsvp_events_v1';
const VIEWED_ITEMS_KEY = 'cksb_viewed_items_v1';
const viewedItemsSessionGuard = new Set<string>();

interface StoreContextValue {
  state: StoreState;
  isBootstrapping: boolean;
  isCheckingAuth: boolean;
  isCloudSynced: boolean;
  hasAdmins: boolean;
  currentAdmin: string | null;
  currentRole: StaffRole | null;
  currentDivision: string | null;
  schemaPending: boolean;
  staffAccounts: StaffAccountSummary[];
  moderatorActivities: ModeratorActivity[];
  committeeChangeRequests: CommitteeChangeRequest[];
  toasts: ToastMessage[];
  showToast: (text: string, kind?: ToastMessage['kind']) => void;
  dismissToast: (id: string) => void;

  // Members
  addMember: (
    data: Omit<Member, 'id' | 'memberNo' | 'joinedAt'> & {
      password?: string;
      memberNo?: string;
      referralCode?: string;
    },
  ) => Promise<Member | null>;
  registerMemberBiodata: (
    data: Omit<Member, 'id' | 'memberNo' | 'joinedAt'> & {
      password?: string;
      memberNo?: string;
      referralCode?: string;
      allowDuplicateConfirmed?: boolean;
    },
  ) => Promise<RegisterMemberResult>;
  updateMember: (id: string, data: Partial<Omit<Member, 'id'>>) => Promise<boolean>;
  updateMemberBloodGroup: (
    memberId: string,
    bloodGroup: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  deleteMember: (id: string) => Promise<boolean>;

  // Notices
  addNotice: (data: Omit<NoticeItem, 'id'>) => Promise<boolean>;
  updateNotice: (id: string, data: Partial<Omit<NoticeItem, 'id'>>) => Promise<boolean>;
  deleteNotice: (id: string) => Promise<boolean>;

  // Events
  addEvent: (data: Omit<EventItem, 'id' | 'rsvpCount'>) => Promise<boolean>;
  updateEvent: (id: string, data: Partial<Omit<EventItem, 'id' | 'rsvpCount'>>) => Promise<boolean>;
  deleteEvent: (id: string) => Promise<boolean>;
  toggleEventRsvp: (id: string) => Promise<void>;

  // News
  addNews: (data: Omit<NewsItem, 'id'>) => Promise<boolean>;
  updateNews: (id: string, data: Partial<Omit<NewsItem, 'id'>>) => Promise<boolean>;
  deleteNews: (id: string) => Promise<boolean>;

  // Committees
  addCommittee: (data: Omit<Committee, 'id' | 'assignments'>) => Promise<boolean>;
  deleteCommittee: (id: string) => Promise<boolean>;
  assignCommitteeMember: (
    committeeId: string,
    memberId: string,
    role: string,
    overrides?: { name?: string; photoUrl?: string | null; removePhoto?: boolean },
  ) => Promise<boolean>;
  assignExternalCommitteeMember: (
    committeeId: string,
    data: {
      memberId?: string;
      name: string;
      role: string;
      photoUrl?: string | null;
      removePhoto?: boolean;
    },
  ) => Promise<boolean>;
  bulkAssignCommitteeMembers: (
    committeeId: string,
    items: { memberId: string; role: string }[],
  ) => Promise<boolean>;
  bulkAssignExternalCommitteeMembers: (
    committeeId: string,
    items: { name: string; role: string; photoUrl?: string }[],
    onProgress?: (done: number, total: number) => void,
  ) => Promise<{ addedCount: number; failedIndices: number[] }>;
  removeCommitteeMember: (committeeId: string, memberId: string) => Promise<boolean>;
  bulkRemoveCommitteeMembers: (committeeId: string, memberIds: string[]) => Promise<boolean>;
  saveCommitteeOrder: (committeeId: string, orderedMemberIds: string[]) => Promise<boolean>;
  permanentSaveCommittee: (
    committeeId: string,
  ) => Promise<{ ok: boolean; lockedCount?: number; withPhotoCount?: number }>;

  // Notifications
  addNotification: (
    data: Omit<NotificationItem, 'id' | 'createdAt' | 'read'> & { sendPush?: boolean },
  ) => Promise<boolean>;
  updateNotification: (
    id: string,
    data: Partial<Pick<NotificationItem, 'title' | 'message'>>,
  ) => Promise<boolean>;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  deleteNotification: (id: string) => Promise<boolean>;
  recordContentViews: (items: Array<{ kind: ContentViewKind; id: string }>) => void;

  // Polls ("ভোট ও মতামত")
  createPoll: (data: {
    question: string;
    description?: string;
    options: string[];
    closesAt?: string;
  }) => Promise<boolean>;
  togglePollStatus: (id: string, nextStatus: 'active' | 'closed') => Promise<boolean>;
  deletePoll: (id: string) => Promise<boolean>;
  votePoll: (
    pollId: string,
    payload: { optionId: string; memberNo: string; comment?: string },
  ) => Promise<{ ok: boolean; error?: string; memberName?: string; memberNo?: string }>;

  // Push Notification Admin Stats & Test
  getPushStats: () => Promise<{ total: number; browserCount: number; pwaCount: number } | null>;
  sendTestPush: (payload?: {
    title?: string;
    message?: string;
  }) => Promise<{ ok: boolean; sent?: number; failed?: number; total?: number; error?: string }>;

  // Payments & Settings
  updatePayment: (payment: PaymentMethod) => Promise<boolean>;
  updateSettings: (partial: Partial<SiteSettings>) => Promise<boolean>;

  // Contact
  submitContactMessage: (name: string, email: string, message: string) => Promise<boolean>;
  deleteContactMessage: (id: string) => Promise<boolean>;

  // Admin & Moderator auth (Bearer token stored strictly in React memory)
  setupFirstAdmin: (username: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  loginAdmin: (username: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  logoutAdmin: () => void;
  changeAdminPassword: (
    currentPassword: string,
    newPassword: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  createAdminAccount: (
    username: string,
    password: string,
    role?: StaffRole,
    division?: string | null,
  ) => Promise<{ ok: boolean; error?: string }>;
  updateStaffDivision: (
    id: string,
    division: string | null,
  ) => Promise<{ ok: boolean; error?: string }>;
  deleteStaffAccount: (id: string) => Promise<{ ok: boolean; error?: string }>;
  refreshStaffAccounts: () => Promise<void>;

  // Committee change request approval queue (Divisional Moderator -> Admin approval)
  refreshCommitteeChangeRequests: () => Promise<void>;
  approveCommitteeChangeRequest: (
    id: string,
    reviewNote?: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  rejectCommitteeChangeRequest: (
    id: string,
    reviewNote?: string,
  ) => Promise<{ ok: boolean; error?: string }>;

  // Moderator activity log & 7-day one-click undo (Admin only)
  refreshModeratorActivities: () => Promise<void>;
  restoreModeratorActivity: (id: string) => Promise<{ ok: boolean; error?: string }>;

  // Member self-edit requests & Admin approval ("সংশোধন")
  memberEditRequests: MemberEditRequest[];
  refreshMemberEditRequests: () => Promise<void>;
  submitMemberEditRequest: (
    payload: MemberEditProposal & { memberId: string; reason?: string },
  ) => Promise<{ ok: boolean; autoApproved?: boolean; error?: string }>;
  approveMemberEditRequest: (
    id: string,
    reviewNote?: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  rejectMemberEditRequest: (
    id: string,
    reviewNote?: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  revertMemberEditRequest: (
    id: string,
    reviewNote?: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  bulkApproveMemberEditRequests: (
    ids: string[],
    reviewNote?: string,
  ) => Promise<{ ok: boolean; approved?: number; skipped?: number; error?: string }>;
  bulkDeleteMemberEditRequests: (
    ids: string[],
  ) => Promise<{ ok: boolean; deleted?: number; error?: string }>;

  // Member Authentication (MemberNo + Password / Default 1234, Email PIN Reset, Admin Reset)
  currentMemberAuth: Member | null;
  memberUsingDefaultPassword: boolean;
  isCheckingMemberAuth: boolean;
  loginMember: (memberNo: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  logoutMember: () => void;
  changeMemberPassword: (
    currentPassword: string,
    newPassword: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  requestMemberPasswordReset: (
    memberNo: string,
  ) => Promise<{ ok: boolean; maskedEmail?: string; memberNo?: string; noEmail?: boolean; emailUnconfigured?: boolean; error?: string }>;
  adminUpdateMemberCredentials: (
    memberId: string,
    payload: MemberCredentialUpdatePayload,
  ) => Promise<{ ok: boolean; member?: Member; emailed?: boolean; emailError?: string; usingDefaultPassword?: boolean; error?: string }>;
  adminResetAllMemberPasswords: () => Promise<{
    ok: boolean;
    resetCount?: number;
    affectedCount?: number;
    error?: string;
  }>;
  updateMemberShareUsername: (
    username: string | null,
  ) => Promise<{ ok: boolean; username?: string; member?: Member; error?: string }>;
  fetchMemberInboxThreads: () => Promise<{
    ok: boolean;
    threads: MemberInboxThread[];
    totalUnread: number;
    pendingRequestCount: number;
    error?: string;
  }>;
  fetchMemberConversation: (partnerId: string) => Promise<{
    ok: boolean;
    partner?: MemberInboxPartner;
    messages: MemberDirectMessage[];
    requestStatus?: MemberDmRequestStatus;
    initiatorId?: string;
    recipientId?: string;
    canChat?: boolean;
    canCall?: boolean;
    error?: string;
  }>;
  sendMemberDirectMessage: (
    toMemberId: string,
    text: string,
    options?: {
      kind?: 'text' | 'image' | 'voice';
      imageUrl?: string;
      audioUrl?: string;
      audioDurationSec?: number;
    },
  ) => Promise<{
    ok: boolean;
    message?: MemberDirectMessage;
    requestStatus?: MemberDmRequestStatus;
    initiatorId?: string;
    recipientId?: string;
    canChat?: boolean;
    canCall?: boolean;
    error?: string;
  }>;
  respondMemberDmRequest: (
    partnerId: string,
    action: 'accept' | 'reject',
  ) => Promise<{
    ok: boolean;
    requestStatus?: MemberDmRequestStatus;
    canChat?: boolean;
    canCall?: boolean;
    error?: string;
  }>;
  pingMemberPresence: (
    memberIds: string[],
  ) => Promise<Record<string, { isOnline: boolean; lastSeenAt?: string }>>;
  fetchMemberGroups: () => Promise<{ ok: boolean; groups: MemberGroup[]; error?: string }>;
  createMemberGroup: (
    name: string,
    memberIds: string[],
  ) => Promise<{ ok: boolean; group?: MemberGroup; error?: string }>;
  fetchMemberGroupMessages: (groupId: string) => Promise<{
    ok: boolean;
    group?: MemberGroup;
    messages: MemberGroupMessage[];
    error?: string;
  }>;
  sendMemberGroupMessage: (
    groupId: string,
    payload: {
      kind?: 'text' | 'image' | 'voice';
      text?: string;
      imageUrl?: string;
      audioUrl?: string;
      audioDurationSec?: number;
    },
  ) => Promise<{ ok: boolean; message?: MemberGroupMessage; error?: string }>;
  manageMemberGroup: (
    groupId: string,
    payload: { action: 'add' | 'remove' | 'rename'; memberId?: string; name?: string },
  ) => Promise<{ ok: boolean; group?: MemberGroup; error?: string }>;
  leaveMemberGroup: (groupId: string) => Promise<{ ok: boolean; error?: string }>;
  startMemberAudioCall: (partner: MemberInboxPartner) => void;
  sendPublicMemberLetter: (
    memberId: string,
    senderName: string,
    message: string,
    designId?: string,
    cardImageDataUrl?: string,
  ) => Promise<{ ok: boolean; letterId?: string; error?: string }>;
  fetchMemberLetters: () => Promise<{
    ok: boolean;
    letters: MemberLetter[];
    unreadCount: number;
    error?: string;
  }>;
  replyToMemberLetter: (
    letterId: string,
    replyText: string,
  ) => Promise<{ ok: boolean; letter?: MemberLetter; error?: string }>;
  saveMemberLetterCardImage: (letterId: string, imageDataUrl: string) => Promise<boolean>;
  markMemberLetterRead: (letterId: string) => Promise<boolean>;
  deleteMemberLetter: (letterId: string) => Promise<{ ok: boolean; error?: string }>;
  getMemberAuthHeaders: () => Record<string, string>;
  openLiveChat: (opts?: { draft?: string; name?: string; phone?: string; memberNo?: string }) => void;

  importBackupJson: (rawJson: string) => Promise<{ ok: boolean; error?: string }>;
  resetAllData: () => void;
  getAuthHeaders: () => Record<string, string>;
}

const StoreContext = createContext<StoreContextValue | null>(null);

function loadStringArray(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function loadInitialLocalState(): StoreState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_STORE_STATE;
    const parsed = JSON.parse(raw) as Partial<StoreState>;
    return {
      ...INITIAL_STORE_STATE,
      ...parsed,
      settings: {
        ...INITIAL_STORE_STATE.settings,
        ...(parsed.settings || {}),
      },
    };
  } catch {
    return INITIAL_STORE_STATE;
  }
}

function getNextMemberNo(members: Member[]): string {
  let max = 100;
  for (const m of members) {
    const match = m.memberNo.match(/(\d+)/);
    if (match) {
      const n = Number(match[1]);
      if (n > max) max = n;
    }
  }
  return `CKS-${max + 1}`;
}

const EMPTY_BOOT_STATE: StoreState = {
  members: [],
  committees: [],
  events: [],
  notices: [],
  news: [],
  notifications: [],
  polls: [],
  payments: INITIAL_STORE_STATE.payments,
  contactMessages: [],
  admins: [],
  settings: INITIAL_STORE_STATE.settings,
  rsvpEventIds: [],
};

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const initialFastCacheRef = useRef<ReturnType<typeof loadFastMirrorSnapshot> | undefined>(
    undefined,
  );
  if (initialFastCacheRef.current === undefined) {
    initialFastCacheRef.current = loadFastMirrorSnapshot(
      new Set(loadStringArray(READ_NOTIFS_KEY)),
      loadStringArray(RSVP_EVENTS_KEY),
      INITIAL_STORE_STATE.settings,
      INITIAL_STORE_STATE.payments,
    );
  }
  const hasCachedCloudRef = useRef<boolean>(Boolean(initialFastCacheRef.current));
  const [state, setState] = useState<StoreState>(
    () => initialFastCacheRef.current?.state || EMPTY_BOOT_STATE,
  );
  const [isBootstrapping, setIsBootstrapping] = useState(!initialFastCacheRef.current);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [isCloudSynced, setIsCloudSynced] = useState(Boolean(initialFastCacheRef.current));
  const [cloudHasAdmins, setCloudHasAdmins] = useState(
    Boolean(initialFastCacheRef.current?.hasAdmins),
  );
  const [currentAdmin, setCurrentAdmin] = useState<string | null>(null);
  const [currentRole, setCurrentRole] = useState<StaffRole | null>(null);
  const [currentDivision, setCurrentDivision] = useState<string | null>(null);
  const [schemaPending, setSchemaPending] = useState(
    Boolean(initialFastCacheRef.current?.schemaPending),
  );
  const [staffAccounts, setStaffAccounts] = useState<StaffAccountSummary[]>([]);
  const [moderatorActivities, setModeratorActivities] = useState<ModeratorActivity[]>([]);
  const [committeeChangeRequests, setCommitteeChangeRequests] = useState<CommitteeChangeRequest[]>(
    [],
  );
  const [memberEditRequests, setMemberEditRequests] = useState<MemberEditRequest[]>([]);
  // Keep admin token in memory; persist member bearer token in localStorage so mobile/iframe reloads never kick members out
  const adminTokenRef = useRef<string | null>(null);
  const memberTokenRef = useRef<string | null>(
    (() => {
      try {
        return typeof window !== 'undefined'
          ? window.localStorage.getItem('cksbd_member_token_v1')
          : null;
      } catch {
        return null;
      }
    })(),
  );
  const persistMemberToken = useCallback((token: string | null) => {
    memberTokenRef.current = token;
    try {
      if (typeof window === 'undefined') return;
      if (token) {
        window.localStorage.setItem('cksbd_member_token_v1', token);
      } else {
        window.localStorage.removeItem('cksbd_member_token_v1');
      }
    } catch {
      // ignore storage quota / privacy mode errors
    }
  }, []);
  const [currentMemberAuth, setCurrentMemberAuth] = useState<Member | null>(null);
  const [memberUsingDefaultPassword, setMemberUsingDefaultPassword] = useState(false);
  const [isCheckingMemberAuth, setIsCheckingMemberAuth] = useState(true);
  const currentAdminRef = useRef<string | null>(null);
  currentAdminRef.current = currentAdmin;
  const authSyncSeqRef = useRef(0);
  const stateRef = useRef<StoreState>(state);
  stateRef.current = state;
  const hasAdminsRef = useRef<boolean>(Boolean(initialFastCacheRef.current?.hasAdmins));
  hasAdminsRef.current = cloudHasAdmins;
  const schemaPendingRef = useRef<boolean>(Boolean(initialFastCacheRef.current?.schemaPending));
  schemaPendingRef.current = schemaPending;
  const syncHashesRef = useRef<SyncMetaHashes | undefined>(
    initialFastCacheRef.current?.syncHashes,
  );
  const lastSyncRevRef = useRef<string>(initialFastCacheRef.current?.syncRev || '');
  const lastMediaRevRef = useRef<string>(initialFastCacheRef.current?.mediaRev || '');
  const mediaSyncEpochRef = useRef(0);
  const lastBgCheckAtRef = useRef(0);
  const inFlightRefreshRef = useRef(false);
  const pendingRefreshRef = useRef(false);
  const liveSyncChannelRef = useRef<BroadcastChannel | null>(null);
  const notifyOtherTabs = useCallback(() => {
    const ts = String(Date.now());
    try {
      liveSyncChannelRef.current?.postMessage({ type: 'updated', ts });
    } catch {
      // ignore BroadcastChannel errors
    }
    try {
      localStorage.setItem('cksb_live_sync_ping', ts);
    } catch {
      // ignore storage errors
    }
  }, []);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (text: string, kind: ToastMessage['kind'] = 'success') => {
      const id = generateId('toast');
      setToasts((prev) => [...prev.slice(-3), { id, text, kind }]);
      window.setTimeout(() => {
        dismissToast(id);
      }, 3600);
    },
    [dismissToast],
  );

  const authHeaders = useCallback((): Record<string, string> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (adminTokenRef.current) {
      headers.Authorization = `Bearer ${adminTokenRef.current}`;
    }
    return headers;
  }, []);

  const reportAdminError = useCallback(
    async (res: Response, fallbackMsg: string) => {
      if (res.status === 401) {
        adminTokenRef.current = null;
        setCurrentAdmin(null);
        setCurrentRole(null);
        showToast('সেশন শেষ হয়েছে — অনুগ্রহ করে পুনরায় লগইন করুন', 'error');
        return;
      }
      if (res.status === 413) {
        showToast('ফাইলটি অনেক বড় (সর্বোচ্চ ৩ MB PDF বা ছোট ছবি দিন)', 'error');
        return;
      }
      const body = await res.json().catch(() => ({}));
      if (body.schemaPending) {
        setSchemaPending(true);
      }
      showToast(body.error || fallbackMsg, 'error');
    },
    [showToast],
  );

  const persistPublicCloudCache = useCallback(
    (
      snapshot: StoreState,
      hasAdminsVal: boolean,
      schemaPendingVal: boolean,
      syncHashes?: SyncMetaHashes,
      syncRev?: string,
      mediaRev?: string,
    ) => {
      hasCachedCloudRef.current = true;
      const revToStore = syncRev || lastSyncRevRef.current || undefined;
      const mediaRevToStore = mediaRev || lastMediaRevRef.current || undefined;
      void persistCloudSnapshot(snapshot, {
        hasAdmins: hasAdminsVal,
        schemaPending: schemaPendingVal,
        syncRev: revToStore,
        mediaRev: mediaRevToStore,
        syncHashes,
      });
      void writeCachedJsonFallback('/api/bootstrap', {
        configured: true,
        hasAdmins: hasAdminsVal,
        schemaPending: schemaPendingVal,
        syncRev: revToStore,
        mediaRev: mediaRevToStore,
        syncHashes,
        data: {
          members: snapshot.members,
          committees: snapshot.committees,
          events: snapshot.events,
          notices: snapshot.notices,
          news: snapshot.news,
          notifications: snapshot.notifications.map((n) => ({ ...n, read: false })),
          polls: snapshot.polls,
          payments: snapshot.payments,
          settings: snapshot.settings,
        },
      });
    },
    [],
  );

  const hydrateDeferredMedia = useCallback(
    async (syncEpoch: number) => {
      try {
        const quality = getNetworkQuality();
        const isStaffReq = Boolean(adminTokenRef.current || currentAdminRef.current);
        const headers: Record<string, string> = isStaffReq ? { 'Cache-Control': 'no-cache' } : {};
        if (adminTokenRef.current) {
          headers.Authorization = `Bearer ${adminTokenRef.current}`;
        }
        const mRes = await fetchWithAdaptiveTimeout(
          isStaffReq ? `/api/media-manifest?t=${Date.now()}` : '/api/media-manifest',
          {
            headers,
            credentials: isStaffReq ? 'include' : 'omit',
            cache: isStaffReq ? 'no-store' : 'default',
            timeoutMs: quality === 'fast' ? 16_000 : 28_000,
          },
        );
        if (!mRes.ok) return;
        const manifest = await mRes.json();
        if (!manifest?.configured || mediaSyncEpochRef.current !== syncEpoch) return;
        const syncRev =
          typeof manifest.syncRev === 'string' && manifest.syncRev.trim()
            ? manifest.syncRev.trim()
            : lastSyncRevRef.current;
        if (syncRev) {
          lastSyncRevRef.current = syncRev;
        }
        const prevMediaRev = lastMediaRevRef.current;
        const mediaRev =
          typeof manifest.mediaRev === 'string' && manifest.mediaRev.trim()
            ? manifest.mediaRev.trim()
            : prevMediaRev;
        if (mediaRev) {
          lastMediaRevRef.current = mediaRev;
          if (prevMediaRev && mediaRev !== prevMediaRev) {
            pruneStaleWarmedMedia(mediaRev);
          }
        }
        const effectiveMediaRev = mediaRev || syncRev;
        void ensureThumbBundleLoaded(effectiveMediaRev, {
          force: Boolean(prevMediaRev && mediaRev && mediaRev !== prevMediaRev),
        });
        const withRev = (url: string | undefined): string | undefined => {
          if (!url || !effectiveMediaRev || !url.startsWith('/api/media/') || url.includes('v=')) {
            return url;
          }
          return url.includes('?')
            ? `${url}&r=${encodeURIComponent(effectiveMediaRev)}`
            : `${url}?r=${encodeURIComponent(effectiveMediaRev)}`;
        };

        const curr = stateRef.current;
        const hydrated: StoreState = {
          ...curr,
          members: curr.members.map((m) => ({
            ...m,
            photoUrl: withRev(manifest.members?.[m.id]) || undefined,
          })),
          events: curr.events.map((ev) => {
            const imgs: string[] | undefined = manifest.events?.[ev.id];
            return {
              ...ev,
              imageUrl: imgs?.[0],
              images: imgs && imgs.length > 0 ? imgs : undefined,
            };
          }),
          notices: curr.notices.map((nt) => {
            const imgs: string[] | undefined = manifest.notices?.[nt.id];
            return {
              ...nt,
              imageUrl: imgs?.[0],
              images: imgs && imgs.length > 0 ? imgs : undefined,
            };
          }),
          news: curr.news.map((nw) => {
            const imgs: string[] | undefined = manifest.news?.[nw.id];
            return {
              ...nw,
              imageUrl: imgs?.[0],
              images: imgs && imgs.length > 0 ? imgs : undefined,
            };
          }),
          settings: {
            ...curr.settings,
            logoUrl:
              manifest.settings?.logoUrl ||
              curr.settings.logoUrl ||
              INITIAL_STORE_STATE.settings.logoUrl,
            heroImages: Array.isArray(manifest.settings?.heroImages)
              ? manifest.settings.heroImages
              : [],
          },
        };
        stateRef.current = hydrated;
        setState(hydrated);
        persistPublicCloudCache(
          hydrated,
          hasAdminsRef.current,
          schemaPendingRef.current,
          syncHashesRef.current,
          syncRev,
          mediaRev,
        );
        prewarmSiteMedia(hydrated);
      } catch {
        // Ignore deferred media load failure cleanly
      }
    },
    [persistPublicCloudCache],
  );

  const refreshFromServer = useCallback(
    async (opts?: { background?: boolean; notifyTabs?: boolean; forceFull?: boolean }) => {
      if (inFlightRefreshRef.current) {
        pendingRefreshRef.current = true;
        return;
      }
      inFlightRefreshRef.current = true;
      const syncEpoch = ++mediaSyncEpochRef.current;
      const authSeq = authSyncSeqRef.current;
      lastBgCheckAtRef.current = Date.now();
      try {
        const sentToken = adminTokenRef.current;
        const readIds = new Set(loadStringArray(READ_NOTIFS_KEY));
        const rsvpIds = loadStringArray(RSVP_EVENTS_KEY);

        const applyAuthMeta = (
          nextAdminVal: string | null | undefined,
          nextRoleVal: StaffRole | null | undefined,
          hasAdminsVal: boolean,
          schemaPendingVal: boolean,
          nextDivVal?: string | null,
        ) => {
          const hasAdm = Boolean(hasAdminsVal);
          const schPend = Boolean(schemaPendingVal);
          hasAdminsRef.current = hasAdm;
          schemaPendingRef.current = schPend;
          setIsCloudSynced(true);
          setCloudHasAdmins(hasAdm);
          setSchemaPending(schPend);
          if (authSeq === authSyncSeqRef.current) {
            const nextAdmin = nextAdminVal || null;
            if (!nextAdmin && sentToken && adminTokenRef.current === sentToken) {
              adminTokenRef.current = null;
            }
            currentAdminRef.current = nextAdmin;
            const resolvedRole: StaffRole | null = nextAdmin
              ? nextRoleVal === 'moderator'
                ? 'moderator'
                : 'admin'
              : null;
            setCurrentAdmin(nextAdmin);
            setCurrentRole(resolvedRole);
            setCurrentDivision(resolvedRole === 'moderator' ? nextDivVal || null : null);
          }
        };

        const bootQuality = getNetworkQuality();
        const bootHeaders: Record<string, string> = { 'Cache-Control': 'no-cache' };
        if (sentToken) {
          bootHeaders.Authorization = `Bearer ${sentToken}`;
        }

        // Fast incremental delta path when device already holds cached cloud data
        const canUseDelta =
          !opts?.forceFull && hasCachedCloudRef.current && stateRef.current.members.length > 0;
        if (canUseDelta) {
          try {
            const fingerprints = buildSyncFingerprints(stateRef.current, {
              hasAdmins: hasAdminsRef.current,
              schemaPending: schemaPendingRef.current,
              syncHashes: syncHashesRef.current,
              isStaff: Boolean(sentToken || currentAdminRef.current),
            });
            const dRes = await fetchWithAdaptiveTimeout('/api/bootstrap-delta', {
              method: 'POST',
              headers: { ...bootHeaders, 'Content-Type': 'application/json' },
              credentials: 'include',
              cache: 'no-store',
              body: JSON.stringify(fingerprints),
              timeoutMs: bootQuality === 'fast' ? 14_000 : 28_000,
            });
            if (dRes.ok) {
              const deltaBody = (await dRes.json()) as BootstrapDeltaResponse;
              if (deltaBody.configured) {
                const isStaffUser = Boolean(deltaBody.currentAdmin);
                const remoteRev =
                  typeof deltaBody.syncRev === 'string' && deltaBody.syncRev.trim()
                    ? deltaBody.syncRev.trim()
                    : '';
                if (remoteRev) {
                  lastSyncRevRef.current = remoteRev;
                }
                const remoteMediaRev =
                  typeof deltaBody.mediaRev === 'string' && deltaBody.mediaRev.trim()
                    ? deltaBody.mediaRev.trim()
                    : '';
                if (remoteMediaRev) {
                  lastMediaRevRef.current = remoteMediaRev;
                }
                applyAuthMeta(
                  deltaBody.currentAdmin,
                  deltaBody.currentRole,
                  Boolean(deltaBody.hasAdmins),
                  Boolean(deltaBody.schemaPending),
                  deltaBody.currentDivision ?? null,
                );
                if (deltaBody.syncHashes) {
                  syncHashesRef.current = deltaBody.syncHashes;
                }
                if (!deltaBody.unchanged) {
                  const merged = applyDeltaToStoreState(stateRef.current, deltaBody, {
                    readIds,
                    rsvpIds,
                    isStaffUser,
                    defaultSettings: INITIAL_STORE_STATE.settings,
                    defaultPayments: INITIAL_STORE_STATE.payments,
                  });
                  stateRef.current = merged;
                  setState(merged);
                  persistPublicCloudCache(
                    merged,
                    Boolean(deltaBody.hasAdmins),
                    Boolean(deltaBody.schemaPending),
                    deltaBody.syncHashes || syncHashesRef.current,
                    remoteRev || undefined,
                    remoteMediaRev || undefined,
                  );
                  if (opts?.notifyTabs !== false) notifyOtherTabs();
                  if (deltaBody.mediaPending) {
                    void hydrateDeferredMedia(syncEpoch);
                  } else {
                    prewarmSiteMedia(merged);
                  }
                } else if (deltaBody.mediaPending) {
                  void hydrateDeferredMedia(syncEpoch);
                }
                setIsBootstrapping(false);
                return;
              }
            }
          } catch {
            // Fall through to full bootstrap fetch below
          }
        }

        const isStaffBoot = Boolean(adminTokenRef.current || currentAdminRef.current);
        const res = await fetchWithAdaptiveTimeout(
          isStaffBoot ? `/api/bootstrap?t=${Date.now()}` : '/api/bootstrap',
          {
            headers: isStaffBoot ? bootHeaders : {},
            credentials: isStaffBoot ? 'include' : 'omit',
            cache: isStaffBoot ? 'no-store' : 'default',
            timeoutMs: bootQuality === 'fast' ? 16_000 : 28_000,
          },
        );
        if (!res.ok) {
          // Keep existing cached cloud state (or clean empty state on brand-new browser) instead of fake 8 seed members
          setState((prev) => (hasCachedCloudRef.current ? prev : prev === EMPTY_BOOT_STATE ? EMPTY_BOOT_STATE : prev));
          return;
        }
        const body = await res.json();
        if (!body.configured || !body.data) {
          if (body.configured === false && !body.schemaPending && !body.transient) {
            setIsCloudSynced(false);
            setState((prev) => (prev === EMPTY_BOOT_STATE ? loadInitialLocalState() : prev));
          } else {
            // Transient timeout or schema hiccup: keep cached/empty state instead of showing 8 fake default members
            setState((prev) => (hasCachedCloudRef.current ? prev : EMPTY_BOOT_STATE));
          }
          return;
        }

        const isStaffUser = Boolean(body.currentAdmin);
        const mediaPending = Boolean(body.mediaPending);
        const remoteRev =
          typeof body.syncRev === 'string' && body.syncRev.trim() ? body.syncRev.trim() : '';
        if (remoteRev) {
          lastSyncRevRef.current = remoteRev;
        }
        const remoteMediaRev =
          typeof body.mediaRev === 'string' && body.mediaRev.trim() ? body.mediaRev.trim() : '';
        if (remoteMediaRev) {
          lastMediaRevRef.current = remoteMediaRev;
        }
        applyAuthMeta(
          body.currentAdmin,
          body.currentRole,
          Boolean(body.hasAdmins),
          Boolean(body.schemaPending),
          body.currentDivision ?? null,
        );
        if (body.syncHashes) {
          syncHashesRef.current = body.syncHashes;
        }

        const prevSnap = stateRef.current;
        const prevMemberPhotos = new Map(
          prevSnap.members.filter((m) => m.photoUrl).map((m) => [m.id, m.photoUrl]),
        );
        const prevEventImgs = new Map(
          prevSnap.events.filter((e) => e.images && e.images.length > 0).map((e) => [e.id, e.images]),
        );
        const prevNoticeImgs = new Map(
          prevSnap.notices.filter((n) => n.images && n.images.length > 0).map((n) => [n.id, n.images]),
        );
        const prevNewsImgs = new Map(
          prevSnap.news.filter((n) => n.images && n.images.length > 0).map((n) => [n.id, n.images]),
        );

        const nextState: StoreState = {
          members: (body.data.members || []).map((m: Member) => {
            if (m.photoUrl) return m;
            if (mediaPending) {
              return { ...m, photoUrl: prevMemberPhotos.get(m.id) };
            }
            return m;
          }),
          committees: body.data.committees || [],
          events: (body.data.events || []).map((ev: EventItem) => {
            if (ev.images && ev.images.length > 0) return ev;
            const fallbackImgs = mediaPending ? prevEventImgs.get(ev.id) : undefined;
            return fallbackImgs ? { ...ev, imageUrl: fallbackImgs[0], images: fallbackImgs } : ev;
          }),
          notices: (body.data.notices || []).map((nt: NoticeItem) => {
            if (nt.images && nt.images.length > 0) return nt;
            const fallbackImgs = mediaPending ? prevNoticeImgs.get(nt.id) : undefined;
            return fallbackImgs ? { ...nt, imageUrl: fallbackImgs[0], images: fallbackImgs } : nt;
          }),
          news: (body.data.news || []).map((nw: NewsItem) => {
            if (nw.images && nw.images.length > 0) return nw;
            const fallbackImgs = mediaPending ? prevNewsImgs.get(nw.id) : undefined;
            return fallbackImgs ? { ...nw, imageUrl: fallbackImgs[0], images: fallbackImgs } : nw;
          }),
          notifications: (body.data.notifications || []).map((n: NotificationItem) => ({
            ...n,
            read: readIds.has(n.id),
          })),
          polls: Array.isArray(body.data.polls) ? body.data.polls : [],
          payments:
            body.data.payments && body.data.payments.length > 0
              ? body.data.payments
              : INITIAL_STORE_STATE.payments,
          contactMessages: body.data.contactMessages || [],
          admins: [],
          settings: {
            ...INITIAL_STORE_STATE.settings,
            ...(body.data.settings || {}),
            logoUrl:
              body.data.settings?.logoUrl ??
              (mediaPending
                ? prevSnap.settings.logoUrl || INITIAL_STORE_STATE.settings.logoUrl
                : INITIAL_STORE_STATE.settings.logoUrl),
            heroImages:
              Array.isArray(body.data.settings?.heroImages) &&
              body.data.settings.heroImages.length > 0
                ? body.data.settings.heroImages
                : mediaPending
                  ? prevSnap.settings.heroImages || []
                  : [],
          },
          rsvpEventIds: rsvpIds,
        };
        stateRef.current = nextState;
        setState(nextState);
        setIsBootstrapping(false);
        persistPublicCloudCache(
          nextState,
          Boolean(body.hasAdmins),
          Boolean(body.schemaPending),
          body.syncHashes || syncHashesRef.current,
          remoteRev || undefined,
          remoteMediaRev || undefined,
        );

        if (opts?.notifyTabs !== false) notifyOtherTabs();
        if (mediaPending) {
          void hydrateDeferredMedia(syncEpoch);
        } else {
          prewarmSiteMedia(nextState);
        }
      } catch {
        // Backend temporarily unavailable/timed out: keep cached cloud data (or clean empty state, never fake 8 members)
        setState((prev) => (hasCachedCloudRef.current ? prev : EMPTY_BOOT_STATE));
      } finally {
        inFlightRefreshRef.current = false;
        setIsBootstrapping(false);
        setIsCheckingAuth(false);
        if (pendingRefreshRef.current) {
          pendingRefreshRef.current = false;
          window.setTimeout(() => {
            void refreshFromServer({ background: true, notifyTabs: false });
          }, 0);
        }
      }
    },
    [hydrateDeferredMedia, notifyOtherTabs, persistPublicCloudCache],
  );

  // Instant cache-first startup + revision-gated background sync (offline & online devices always stay up-to-date)
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let cachedRev = lastSyncRevRef.current;
      let cachedMediaRev = lastMediaRevRef.current;

      if (!hasCachedCloudRef.current) {
        const readIds = new Set(loadStringArray(READ_NOTIFS_KEY));
        const rsvpIds = loadStringArray(RSVP_EVENTS_KEY);
        const idbSnap = await loadIndexedDbSnapshot(
          readIds,
          rsvpIds,
          INITIAL_STORE_STATE.settings,
          INITIAL_STORE_STATE.payments,
        );
        if (!cancelled && idbSnap) {
          hasCachedCloudRef.current = true;
          hasAdminsRef.current = idbSnap.hasAdmins;
          schemaPendingRef.current = idbSnap.schemaPending;
          syncHashesRef.current = idbSnap.syncHashes;
          if (idbSnap.syncRev) {
            lastSyncRevRef.current = idbSnap.syncRev;
            cachedRev = idbSnap.syncRev;
          }
          if (idbSnap.mediaRev) {
            lastMediaRevRef.current = idbSnap.mediaRev;
            cachedMediaRev = idbSnap.mediaRev;
          }
          stateRef.current = idbSnap.state;
          setState(idbSnap.state);
          setCloudHasAdmins(idbSnap.hasAdmins);
          setSchemaPending(idbSnap.schemaPending);
          setIsCloudSynced(true);
          setIsBootstrapping(false);
          hydrateThumbBundleFromIdb();
          void ensureThumbBundleLoaded(idbSnap.mediaRev || idbSnap.syncRev);
          prewarmSiteMedia(idbSnap.state);
        } else if (!cancelled) {
          const cachedApi = await readCachedJsonFallback<{
            configured?: boolean;
            hasAdmins?: boolean;
            schemaPending?: boolean;
            syncRev?: string;
            mediaRev?: string;
            syncHashes?: SyncMetaHashes;
            data?: Record<string, any>;
          }>('/api/bootstrap');
          if (!cancelled && cachedApi?.configured && cachedApi.data) {
            const nextFromCache: StoreState = {
              members: cachedApi.data.members || [],
              committees: cachedApi.data.committees || [],
              events: cachedApi.data.events || [],
              notices: cachedApi.data.notices || [],
              news: cachedApi.data.news || [],
              notifications: (cachedApi.data.notifications || []).map((n: NotificationItem) => ({
                ...n,
                read: readIds.has(n.id),
              })),
              polls: Array.isArray(cachedApi.data.polls) ? cachedApi.data.polls : [],
              payments:
                cachedApi.data.payments?.length > 0
                  ? cachedApi.data.payments
                  : INITIAL_STORE_STATE.payments,
              contactMessages: [],
              admins: [],
              settings: {
                ...INITIAL_STORE_STATE.settings,
                ...(cachedApi.data.settings || {}),
              },
              rsvpEventIds: rsvpIds,
            };
            hasCachedCloudRef.current = true;
            syncHashesRef.current = cachedApi.syncHashes;
            if (cachedApi.syncRev) {
              lastSyncRevRef.current = cachedApi.syncRev;
              cachedRev = cachedApi.syncRev;
            }
            if (cachedApi.mediaRev) {
              lastMediaRevRef.current = cachedApi.mediaRev;
              cachedMediaRev = cachedApi.mediaRev;
            }
            stateRef.current = nextFromCache;
            setState(nextFromCache);
            setCloudHasAdmins(Boolean(cachedApi.hasAdmins));
            setSchemaPending(Boolean(cachedApi.schemaPending));
            setIsCloudSynced(true);
            setIsBootstrapping(false);
            prewarmSiteMedia(nextFromCache);
          }
        }
      } else {
        hydrateThumbBundleFromIdb();
        void ensureThumbBundleLoaded(cachedMediaRev || cachedRev);
        prewarmSiteMedia(stateRef.current);
      }

      if (cancelled) return;

      // Offline? Stay cleanly on cached data until 'online' fires
      if (getNetworkQuality() === 'offline') {
        setIsBootstrapping(false);
        setIsCheckingAuth(false);
        return;
      }

      // Check shared server revision first (tiny ~100 byte JSON): skip heavy bootstrap if already exact match!
      let remoteRev = '';
      let remoteMediaRev = '';
      let verAdmin: string | null | undefined = undefined;
      let verRole: StaffRole | null | undefined = undefined;
      try {
        const hasAdminAuth = Boolean(adminTokenRef.current);
        const verRes = await fetchWithAdaptiveTimeout(
          hasAdminAuth ? `/api/sync-version?t=${Date.now()}` : '/api/sync-version',
          {
            cache: hasAdminAuth ? 'no-store' : 'default',
            headers: hasAdminAuth
              ? { 'Cache-Control': 'no-cache', Authorization: `Bearer ${adminTokenRef.current}` }
              : {},
            credentials: hasAdminAuth ? 'include' : 'omit',
            timeoutMs: getNetworkQuality() === 'fast' ? 6_000 : 12_000,
          },
        );
        if (verRes.ok) {
          const verBody = (await verRes.json().catch(() => null)) as {
            rev?: string;
            mediaRev?: string;
            currentAdmin?: string | null;
            currentRole?: StaffRole | null;
            currentDivision?: string | null;
          } | null;
          remoteRev = typeof verBody?.rev === 'string' ? verBody.rev.trim() : '';
          remoteMediaRev = typeof verBody?.mediaRev === 'string' ? verBody.mediaRev.trim() : '';
          if (remoteMediaRev) {
            const mediaChangedNow = Boolean(cachedMediaRev && remoteMediaRev !== cachedMediaRev);
            if (mediaChangedNow) {
              pruneStaleWarmedMedia(remoteMediaRev);
            }
            lastMediaRevRef.current = remoteMediaRev;
            void ensureThumbBundleLoaded(remoteMediaRev, { force: mediaChangedNow });
          }
          verAdmin = verBody?.currentAdmin ?? null;
          verRole = verBody?.currentRole ?? null;
          if (verAdmin !== undefined && !cancelled) {
            setCurrentDivision(
              verAdmin && verRole === 'moderator' ? verBody?.currentDivision || null : null,
            );
          }
        }
      } catch {
        remoteRev = '';
      }

      if (cancelled) return;

      if (verAdmin !== undefined) {
        currentAdminRef.current = verAdmin;
        setCurrentAdmin(verAdmin);
        setCurrentRole(verAdmin ? (verRole === 'moderator' ? 'moderator' : 'admin') : null);
      }

      const mediaMatches = !remoteMediaRev || !cachedMediaRev || cachedMediaRev === remoteMediaRev;
      const cacheIsFreshAndMatches =
        hasCachedCloudRef.current &&
        !verAdmin &&
        Boolean(cachedRev) &&
        Boolean(remoteRev) &&
        cachedRev === remoteRev &&
        mediaMatches;

      if (cacheIsFreshAndMatches) {
        setIsBootstrapping(false);
        setIsCheckingAuth(false);
        return;
      }

      if (remoteRev && cachedRev && remoteRev !== cachedRev) {
        await clearJsonApiCaches();
        lastSyncRevRef.current = remoteRev;
      }
      await refreshFromServer({ background: hasCachedCloudRef.current, forceFull: !hasCachedCloudRef.current });
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshFromServer]);

  // Auto-retry quickly on a brand-new browser if the first bootstrap hit a transient DB timeout
  useEffect(() => {
    if (hasCachedCloudRef.current) return;
    let cancelled = false;
    let attempt = 0;
    let timer: number | null = null;
    const schedule = () => {
      if (cancelled || hasCachedCloudRef.current || attempt >= 5) return;
      const baseMs = [6_000, 10_000, 16_000, 24_000][attempt] || 24_000;
      const delayMs = baseMs + Math.floor(Math.random() * 4_000);
      attempt += 1;
      timer = window.setTimeout(() => {
        if (cancelled || hasCachedCloudRef.current || getNetworkQuality() === 'offline') return;
        if (attempt > 4) return;
        void refreshFromServer({ background: false, forceFull: true, notifyTabs: false }).finally(
          schedule,
        );
      }, delayMs);
    };
    schedule();
    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [refreshFromServer]);

  // Auto-sync latest updates whenever connection turns fast or reconnects
  useEffect(() => {
    const syncWhenFast = () => {
      if (getNetworkQuality() !== 'fast') return;
      if (Date.now() - lastBgCheckAtRef.current > 4000) {
        void refreshFromServer({ background: true });
      }
    };
    window.addEventListener(NETWORK_FAST_EVENT, syncWhenFast);
    window.addEventListener('online', syncWhenFast);
    return () => {
      window.removeEventListener(NETWORK_FAST_EVENT, syncWhenFast);
      window.removeEventListener('online', syncWhenFast);
    };
  }, [refreshFromServer]);

  // Restore member session cookie silently on startup
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const authQuality = getNetworkQuality();
        const res = await fetchWithAdaptiveTimeout('/api/member-auth/session', {
          headers: memberTokenRef.current
            ? { Authorization: `Bearer ${memberTokenRef.current}` }
            : undefined,
          credentials: 'include',
          cache: 'no-store',
          timeoutMs: authQuality === 'fast' ? 10_000 : 4_500,
        });
        if (!res.ok || cancelled) return;
        const body = (await res.json().catch(() => null)) as {
          configured?: boolean;
          authenticated?: boolean;
          token?: string;
          member?: Member | null;
          usingDefaultPassword?: boolean;
        } | null;
        if (cancelled || !body || !body.configured) return;
        if (body.authenticated && body.member) {
          if (body.token) persistMemberToken(body.token);
          setCurrentMemberAuth(body.member);
          setMemberUsingDefaultPassword(Boolean(body.usingDefaultPassword));
        } else {
          persistMemberToken(null);
          setCurrentMemberAuth(null);
          setMemberUsingDefaultPassword(false);
        }
      } catch {
        // Offline/network fallback — leave member auth state intact
      } finally {
        if (!cancelled) setIsCheckingMemberAuth(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Keep currentMemberAuth synced with latest state.members updates (e.g. bloodGroup or email change)
  useEffect(() => {
    setCurrentMemberAuth((prev) => {
      if (!prev) return null;
      const matched = state.members.find((m) => m.id === prev.id);
      if (!matched) return prev;
      return {
        ...prev,
        ...matched,
        photoUrl: matched.photoUrl || prev.photoUrl,
      };
    });
  }, [state.members]);

  // Periodic live check (every 60s when visible) for brand-new notifications on open website/PWA
  const knownNotifIdsRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (isBootstrapping) return;
    const ids = state.notifications.map((n) => n.id);
    if (knownNotifIdsRef.current === null) {
      knownNotifIdsRef.current = new Set(ids);
      return;
    }
    const brandNew = state.notifications.filter((n) => !knownNotifIdsRef.current!.has(n.id));
    if (brandNew.length > 0) {
      for (const item of brandNew) knownNotifIdsRef.current.add(item.id);
      const latest = brandNew[0];
      if (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        window.Notification.permission === 'granted'
      ) {
        const title = latest.title || 'চিরকুমার সংঘ বাংলাদেশ';
        const options: NotificationOptions = {
          body: latest.message,
          icon: '/pwa-192x192.png?v=2',
          badge: '/pwa-192x192.png?v=2',
          tag: `cksb-${latest.id}`,
          data: { url: latest.link || '/notifications' },
        };
        if ('serviceWorker' in navigator) {
          navigator.serviceWorker
            .getRegistration()
            .then((reg) => {
              if (reg) {
                return reg.showNotification(title, options);
              }
              new window.Notification(title, options);
              return undefined;
            })
            .catch(() => {
              try {
                new window.Notification(title, options);
              } catch {
                // ignore
              }
            });
        } else {
          try {
            new window.Notification(title, options);
          } catch {
            // ignore
          }
        }
      }
    }
  }, [state.notifications, isBootstrapping]);

  // Real-time live sync: ALWAYS active (even if PWA cold-started offline) via SSE + SW push + BroadcastChannel + resume/visibility polling
  useEffect(() => {
    let disposed = false;
    let sseConnected = false;
    let es: EventSource | null = null;
    let retryTimer: number | null = null;
    let pollTimer: number | null = null;
    let heartbeatTimer: number | null = null;
    let lastVersionProbeAt = 0;

    const triggerLiveRefresh = (force = false, notifyTabs = true) => {
      if (disposed) return;
      const quality = getNetworkQuality();
      if (!force && quality === 'offline') return;
      if (!force && document.visibilityState !== 'visible') return;
      const minGap = quality === 'fast' ? 800 : 3_500;
      if (!force && Date.now() - lastBgCheckAtRef.current < minGap) return;
      void refreshFromServer({ background: true, notifyTabs });
    };

    const checkSyncVersionAndRefresh = async (opts?: {
      bypassVisibility?: boolean;
      bypassOfflineCheck?: boolean;
      forceRefreshIfUnsynced?: boolean;
      forceProbe?: boolean;
    }) => {
      if (disposed) return;
      const quality = getNetworkQuality();
      if (!opts?.bypassOfflineCheck && quality === 'offline') return;
      if (!opts?.bypassVisibility && document.visibilityState !== 'visible') return;
      // Prevent back-to-back focus/visibility/resume probes from hammering /api/sync-version
      if (!opts?.forceProbe && lastVersionProbeAt > 0 && Date.now() - lastVersionProbeAt < 60_000) {
        return;
      }
      lastVersionProbeAt = Date.now();
      try {
        const res = await fetchWithAdaptiveTimeout('/api/sync-version', {
          cache: 'default',
          credentials: 'omit',
          timeoutMs: quality === 'fast' ? 6_000 : 12_000,
        });
        if (!res.ok) return;
        const data = (await res.json().catch(() => null)) as { rev?: string; mediaRev?: string } | null;
        const remoteRev = typeof data?.rev === 'string' ? data.rev.trim() : '';
        const remoteMediaRev = typeof data?.mediaRev === 'string' ? data.mediaRev.trim() : '';
        const prevMediaRev = lastMediaRevRef.current;
        const mediaChanged = Boolean(remoteMediaRev && prevMediaRev && remoteMediaRev !== prevMediaRev);
        if (remoteMediaRev) {
          lastMediaRevRef.current = remoteMediaRev;
          if (mediaChanged) {
            pruneStaleWarmedMedia(remoteMediaRev);
            void ensureThumbBundleLoaded(remoteMediaRev, { force: true });
          }
        }
        if (!remoteRev) return;

        // If device opened offline or from legacy cache without syncRev, pull latest immediately
        if (!lastSyncRevRef.current) {
          lastSyncRevRef.current = remoteRev;
          if (hasCachedCloudRef.current || opts?.forceRefreshIfUnsynced || !stateRef.current.members.length) {
            triggerLiveRefresh(true, false);
          }
          return;
        }

        const revChanged = remoteRev !== lastSyncRevRef.current;
        if (revChanged || mediaChanged) {
          lastSyncRevRef.current = remoteRev;
          void clearJsonApiCaches();
          try {
            window.dispatchEvent(
              new CustomEvent('cksb:sync-rev-changed', {
                detail: { rev: remoteRev, mediaRev: remoteMediaRev || lastMediaRevRef.current },
              }),
            );
          } catch {
            // ignore legacy webview dispatch errors
          }
          triggerLiveRefresh(true, false);
          if (mediaChanged && !revChanged) {
            void hydrateDeferredMedia(++mediaSyncEpochRef.current);
          }
        } else if (!stateRef.current.members.length && !inFlightRefreshRef.current) {
          // Cold offline start finally came online — load full data now!
          triggerLiveRefresh(true, false);
        }
      } catch {
        // ignore transient polling failure
      }
    };

    const schedulePoll = () => {
      if (disposed) return;
      if (pollTimer !== null) window.clearTimeout(pollTimer);
      const quality = getNetworkQuality();
      // CDN-cached /api/sync-version check with random jitter so visitors never create a thundering herd
      const jitterMs = Math.floor(Math.random() * 25_000);
      const baseMs = quality === 'fast' ? (sseConnected ? 180_000 : 120_000) : 240_000;
      const delayMs = baseMs + jitterMs;
      pollTimer = window.setTimeout(() => {
        if (document.visibilityState === 'visible') {
          void checkSyncVersionAndRefresh();
        }
        schedulePoll();
      }, delayMs);
    };

    const connectSse = () => {
      if (disposed || typeof EventSource === 'undefined') return;
      if (es) return;
      try {
        es = new EventSource('/api/live-events');
        es.addEventListener('ready', () => {
          sseConnected = true;
          schedulePoll();
        });
        es.addEventListener('update', (ev) => {
          try {
            const parsed = JSON.parse((ev as MessageEvent).data || '{}') as {
              rev?: string;
              mediaRev?: string;
            };
            if (parsed.mediaRev && parsed.mediaRev !== lastMediaRevRef.current) {
              pruneStaleWarmedMedia(parsed.mediaRev);
              lastMediaRevRef.current = parsed.mediaRev;
              void ensureThumbBundleLoaded(parsed.mediaRev, { force: true });
            }
            if (parsed.rev) {
              lastSyncRevRef.current = parsed.rev;
              window.dispatchEvent(
                new CustomEvent('cksb:sync-rev-changed', {
                  detail: { rev: parsed.rev, mediaRev: parsed.mediaRev || lastMediaRevRef.current },
                }),
              );
            }
          } catch {
            // ignore malformed payload
          }
          void clearJsonApiCaches();
          triggerLiveRefresh(true, false);
        });
        es.onerror = () => {
          sseConnected = false;
          if (es) {
            es.close();
            es = null;
          }
          schedulePoll();
          if (!disposed && retryTimer === null) {
            retryTimer = window.setTimeout(() => {
              retryTimer = null;
              connectSse();
            }, 15_000);
          }
        };
      } catch {
        sseConnected = false;
      }
    };

    // Self-healing heartbeat in case mobile/PWA backgrounding freezes a single setTimeout chain
    heartbeatTimer = window.setInterval(() => {
      if (disposed) return;
      if (document.visibilityState === 'visible' && Date.now() - lastVersionProbeAt >= 300_000) {
        void checkSyncVersionAndRefresh({ bypassVisibility: true, bypassOfflineCheck: true });
        if (!es) connectSse();
      }
    }, 300_000);

    // Cross-tab instant sync within the same browser / PWA
    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel('cksb-live-sync');
        liveSyncChannelRef.current = channel;
        channel.onmessage = () => {
          void clearJsonApiCaches();
          triggerLiveRefresh(true, false);
        };
      } catch {
        channel = null;
      }
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key === 'cksb_live_sync_ping' && e.newValue) {
        void clearJsonApiCaches();
        triggerLiveRefresh(true, false);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkSyncVersionAndRefresh({ bypassVisibility: true, bypassOfflineCheck: true, forceRefreshIfUnsynced: true });
        if (!es) connectSse();
        schedulePoll();
      }
    };
    const onResumeOrFocus = () => {
      // Android/iOS PWAs often fire focus/pageshow/resume before visibilityState updates to 'visible'
      void checkSyncVersionAndRefresh({ bypassVisibility: true, bypassOfflineCheck: true, forceRefreshIfUnsynced: true });
      if (!es) connectSse();
      schedulePoll();
    };
    const onOnline = () => {
      void checkSyncVersionAndRefresh({
        bypassVisibility: true,
        bypassOfflineCheck: true,
        forceRefreshIfUnsynced: true,
        forceProbe: true,
      });
      triggerLiveRefresh(true, false);
      if (!es) connectSse();
      schedulePoll();
    };
    const onSwMessage = (ev: MessageEvent) => {
      const msg = ev.data as { type?: string } | null;
      if (msg?.type === 'CKSB_SYNC_NOW') {
        void clearJsonApiCaches();
        void checkSyncVersionAndRefresh({ bypassVisibility: true, bypassOfflineCheck: true, forceRefreshIfUnsynced: true });
        triggerLiveRefresh(true, false);
      }
    };

    connectSse();
    schedulePoll();
    window.addEventListener('storage', onStorage);
    window.addEventListener('pageshow', onResumeOrFocus);
    document.addEventListener('resume', onResumeOrFocus);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onResumeOrFocus);
    window.addEventListener('online', onOnline);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onSwMessage);
    }

    return () => {
      disposed = true;
      if (es) es.close();
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      if (pollTimer !== null) window.clearTimeout(pollTimer);
      if (heartbeatTimer !== null) window.clearInterval(heartbeatTimer);
      if (channel) {
        channel.close();
        if (liveSyncChannelRef.current === channel) {
          liveSyncChannelRef.current = null;
        }
      }
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('pageshow', onResumeOrFocus);
      document.removeEventListener('resume', onResumeOrFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onResumeOrFocus);
      window.removeEventListener('online', onOnline);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', onSwMessage);
      }
    };
  }, [hydrateDeferredMedia, refreshFromServer]);

  // Disable persistent localStorage caching of site data (keep only in-memory live server data)

  const registerMemberBiodata = useCallback(
    async (
      data: Omit<Member, 'id' | 'memberNo' | 'joinedAt'> & {
        password?: string;
        memberNo?: string;
        referralCode?: string;
        allowDuplicateConfirmed?: boolean;
      },
    ): Promise<RegisterMemberResult> => {
      if (isCloudSynced) {
        try {
          const res = await fetch('/api/members', {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify(data),
          });
          const body = await res.json().catch(() => ({}));
          if (!res.ok || !body.member) {
            const errMsg =
              typeof body.error === 'string' && body.error
                ? body.error
                : 'বায়োডাটা জমা দিতে ত্রুটি হয়েছে';
            const duplicate: DuplicateMemberMatch | undefined =
              body.duplicate && body.matchedMember && typeof body.matchedMember.id === 'string'
                ? {
                    id: String(body.matchedMember.id),
                    memberNo: String(body.matchedMember.memberNo || ''),
                    name: String(body.matchedMember.name || ''),
                    area:
                      typeof body.matchedMember.area === 'string'
                        ? body.matchedMember.area
                        : undefined,
                    age:
                      typeof body.matchedMember.age === 'number'
                        ? body.matchedMember.age
                        : undefined,
                    profession:
                      typeof body.matchedMember.profession === 'string'
                        ? body.matchedMember.profession
                        : undefined,
                    phone:
                      typeof body.matchedMember.phone === 'string'
                        ? body.matchedMember.phone
                        : undefined,
                    email:
                      typeof body.matchedMember.email === 'string'
                        ? body.matchedMember.email
                        : undefined,
                    photoUrl:
                      typeof body.matchedMember.photoUrl === 'string'
                        ? body.matchedMember.photoUrl
                        : undefined,
                    photoVisible: body.matchedMember.photoVisible !== false,
                    joinedAt:
                      typeof body.matchedMember.joinedAt === 'string'
                        ? body.matchedMember.joinedAt
                        : undefined,
                    matchedFields: Array.isArray(body.matchedMember.matchedFields)
                      ? body.matchedMember.matchedFields.map((x: unknown) => String(x))
                      : [],
                  }
                : undefined;
            if (!duplicate) {
              showToast(errMsg, 'error');
            }
            return { ok: false, error: errMsg, duplicate };
          }
          await refreshFromServer();
          return {
            ok: true,
            member: body.member as Member,
            emailSent: Boolean(body.emailSent),
            emailConfigured: typeof body.emailConfigured === 'boolean' ? body.emailConfigured : undefined,
          };
        } catch {
          const errMsg = 'সার্ভারের সাথে সংযোগ করতে সমস্যা হয়েছে';
          showToast(errMsg, 'error');
          return { ok: false, error: errMsg };
        }
      }

      // Local fallback also allows duplicate biodata submissions (admin reviews duplicates in dashboard)

      let explicitNo = '';
      if (data.memberNo && data.memberNo.trim()) {
        explicitNo = normalizeMemberNoInput(data.memberNo);
        if (!explicitNo || !isValidMemberNoFormat(explicitNo)) {
          const errMsg = 'সঠিক সদস্য নং দিন (যেমন: CKS-105)';
          showToast(errMsg, 'error');
          return { ok: false, error: errMsg };
        }
        const conflict = state.members.find(
          (m) => m.memberNo.toUpperCase() === explicitNo.toUpperCase(),
        );
        if (conflict) {
          const errMsg = `সদস্য নং (${conflict.memberNo}) ইতিমধ্যে '${conflict.name}'-এর জন্য ব্যবহৃত হচ্ছে`;
          showToast(errMsg, 'error');
          return { ok: false, error: errMsg };
        }
      }

      const {
        password: _ignoredPwd,
        memberNo: _ignoredNo,
        allowDuplicateConfirmed: _ignoredAllowDup,
        ...memberData
      } = data;
      let created: Member = {
        ...memberData,
        id: generateId('mem'),
        memberNo: explicitNo || 'CKS-109',
        joinedAt: getTodayIso(),
      };
      setState((prev) => {
        const nextNo = explicitNo || getNextMemberNo(prev.members);
        created = { ...created, memberNo: nextNo };
        const notif: NotificationItem = {
          id: generateId('ntf'),
          title: 'নতুন সদস্য যুক্ত হয়েছেন',
          message: `${created.name} (${created.area}) চিরকুমার সংঘ বাংলাদেশ-এ নিবন্ধন করেছেন।`,
          createdAt: getTodayIso(),
          read: false,
          link: `/member/${created.id}`,
        };
        return {
          ...prev,
          members: [created, ...prev.members],
          notifications: [notif, ...prev.notifications],
        };
      });
      return { ok: true, member: created };
    },
    [isCloudSynced, authHeaders, refreshFromServer, showToast, state.members],
  );

  const addMember = useCallback(
    async (
      data: Omit<Member, 'id' | 'memberNo' | 'joinedAt'> & {
        password?: string;
        memberNo?: string;
        referralCode?: string;
      },
    ): Promise<Member | null> => {
      const result = await registerMemberBiodata(data);
      return result.ok ? result.member : null;
    },
    [registerMemberBiodata],
  );

  const updateMember = useCallback(
    async (id: string, data: Partial<Omit<Member, 'id'>>): Promise<boolean> => {
      if (isCloudSynced) {
        const res = await fetch(`/api/members/${encodeURIComponent(id)}`, {
          method: 'PUT',
          headers: authHeaders(),
          body: JSON.stringify(data),
        });
        if (!res.ok) {
          await reportAdminError(res, 'সদস্য আপডেট করতে ত্রুটি হয়েছে');
          return false;
        }
        await refreshFromServer();
        return true;
      }
      const nextUpdates = { ...data };
      if (nextUpdates.memberNo !== undefined) {
        const normalizedNo = normalizeMemberNoInput(nextUpdates.memberNo);
        if (!normalizedNo || !isValidMemberNoFormat(normalizedNo)) {
          showToast('সঠিক সদস্য নং দিন (যেমন: CKS-105)', 'error');
          return false;
        }
        const conflict = state.members.find(
          (m) => m.id !== id && m.memberNo.toUpperCase() === normalizedNo.toUpperCase(),
        );
        if (conflict) {
          showToast(
            `সদস্য নং (${conflict.memberNo}) ইতিমধ্যে '${conflict.name}'-এর জন্য ব্যবহৃত হচ্ছে`,
            'error',
          );
          return false;
        }
        nextUpdates.memberNo = normalizedNo;
      }
      setState((prev) => ({
        ...prev,
        members: prev.members.map((m) => (m.id === id ? { ...m, ...nextUpdates } : m)),
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError, showToast, state.members],
  );

  const updateMemberBloodGroup = useCallback(
    async (memberId: string, bloodGroup: string): Promise<{ ok: boolean; error?: string }> => {
      if (isCloudSynced) {
        const res = await fetch('/api/members/blood-group', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ memberId, bloodGroup }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          const errMsg = body.error || 'রক্তের গ্রুপ সংরক্ষণ করা যায়নি';
          showToast(errMsg, 'error');
          return { ok: false, error: errMsg };
        }
        setState((prev) => {
          const nextMembers = prev.members.map((m) =>
            m.id === memberId ? { ...m, bloodGroup } : m,
          );
          const nextState = { ...prev, members: nextMembers };
          stateRef.current = nextState;
          return nextState;
        });
        await refreshFromServer();
        return { ok: true };
      }

      setState((prev) => ({
        ...prev,
        members: prev.members.map((m) =>
          m.id === memberId ? { ...m, bloodGroup } : m,
        ),
      }));
      return { ok: true };
    },
    [isCloudSynced, refreshFromServer, showToast],
  );

  const deleteMember = useCallback(
    async (id: string): Promise<boolean> => {
      if (isCloudSynced) {
        const res = await fetch(`/api/members/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: authHeaders(),
        });
        if (!res.ok) {
          await reportAdminError(res, 'সদস্য মুছে ফেলা যায়নি');
          return false;
        }
        await refreshFromServer();
        return true;
      }
      setState((prev) => ({
        ...prev,
        members: prev.members.filter((m) => m.id !== id),
        committees: prev.committees.map((c) => ({
          ...c,
          assignments: c.assignments.filter((a) => a.memberId !== id),
        })),
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError],
  );

  const addNotice = useCallback(
    async (data: Omit<NoticeItem, 'id'>): Promise<boolean> => {
      if (isCloudSynced) {
        const res = await fetch('/api/notices', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify(data),
        });
        if (!res.ok) {
          await reportAdminError(res, 'নোটিশ যোগ করা যায়নি');
          return false;
        }
        await refreshFromServer();
        return true;
      }
      const normalizedImages =
        data.images && data.images.length > 0
          ? data.images
          : data.imageUrl
            ? [data.imageUrl]
            : undefined;
      const newNotice: NoticeItem = {
        ...data,
        images: normalizedImages,
        imageUrl: normalizedImages?.[0],
        id: generateId('not'),
      };
      setState((prev) => ({
        ...prev,
        notices: [newNotice, ...prev.notices],
        notifications: [
          {
            id: generateId('ntf'),
            title: 'নতুন নোটিশ প্রকাশিত হয়েছে',
            message: newNotice.title,
            createdAt: getTodayIso(),
            read: false,
            link: `/notices/${newNotice.id}`,
          },
          ...prev.notifications,
        ],
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError],
  );

  const updateNotice = useCallback(
    async (id: string, data: Partial<Omit<NoticeItem, 'id'>>): Promise<boolean> => {
      if (isCloudSynced) {
        const res = await fetch(`/api/notices/${encodeURIComponent(id)}`, {
          method: 'PUT',
          headers: authHeaders(),
          body: JSON.stringify(data),
        });
        if (!res.ok) {
          await reportAdminError(res, 'নোটিশ আপডেট করা যায়নি');
          return false;
        }
        await refreshFromServer();
        return true;
      }
      setState((prev) => ({
        ...prev,
        notices: prev.notices.map((n) => {
          if (n.id !== id) return n;
          const next = { ...n, ...data };
          if (data.images !== undefined) {
            next.images = data.images.length > 0 ? data.images : undefined;
            next.imageUrl = data.images[0];
          }
          return next;
        }),
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError],
  );

  const deleteNotice = useCallback(
    async (id: string): Promise<boolean> => {
      if (isCloudSynced) {
        const res = await fetch(`/api/notices/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: authHeaders(),
        });
        if (!res.ok) {
          await reportAdminError(res, 'নোটিশ মুছে ফেলা যায়নি');
          return false;
        }
        await refreshFromServer();
        return true;
      }
      setState((prev) => ({
        ...prev,
        notices: prev.notices.filter((n) => n.id !== id),
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError],
  );

  const addEvent = useCallback(
    async (data: Omit<EventItem, 'id' | 'rsvpCount'>): Promise<boolean> => {
      if (isCloudSynced) {
        const res = await fetch('/api/events', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify(data),
        });
        if (!res.ok) {
          await reportAdminError(res, 'ইভেন্ট যোগ করা যায়নি');
          return false;
        }
        await refreshFromServer();
        return true;
      }
      const normalizedImages =
        data.images && data.images.length > 0
          ? data.images
          : data.imageUrl
            ? [data.imageUrl]
            : undefined;
      const newEvent: EventItem = {
        ...data,
        images: normalizedImages,
        imageUrl: normalizedImages?.[0],
        id: generateId('evt'),
        rsvpCount: 1,
      };
      setState((prev) => ({
        ...prev,
        events: [newEvent, ...prev.events],
        notifications: [
          {
            id: generateId('ntf'),
            title: 'নতুন ইভেন্ট ঘোষণা',
            message: `${newEvent.title} — ${newEvent.location}`,
            createdAt: getTodayIso(),
            read: false,
            link: `/events/${newEvent.id}`,
          },
          ...prev.notifications,
        ],
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError],
  );

  const updateEvent = useCallback(
    async (id: string, data: Partial<Omit<EventItem, 'id' | 'rsvpCount'>>): Promise<boolean> => {
      if (isCloudSynced) {
        const res = await fetch(`/api/events/${encodeURIComponent(id)}`, {
          method: 'PUT',
          headers: authHeaders(),
          body: JSON.stringify(data),
        });
        if (!res.ok) {
          await reportAdminError(res, 'ইভেন্ট আপডেট করা যায়নি');
          return false;
        }
        await refreshFromServer();
        return true;
      }
      setState((prev) => ({
        ...prev,
        events: prev.events.map((e) => {
          if (e.id !== id) return e;
          const next = { ...e, ...data };
          if (data.images !== undefined) {
            next.images = data.images.length > 0 ? data.images : undefined;
            next.imageUrl = data.images[0];
          }
          return next;
        }),
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError],
  );

  const deleteEvent = useCallback(
    async (id: string): Promise<boolean> => {
      if (isCloudSynced) {
        const res = await fetch(`/api/events/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: authHeaders(),
        });
        if (!res.ok) {
          await reportAdminError(res, 'ইভেন্ট মুছে ফেলা যায়নি');
          return false;
        }
        await refreshFromServer();
        return true;
      }
      setState((prev) => ({
        ...prev,
        events: prev.events.filter((e) => e.id !== id),
        rsvpEventIds: prev.rsvpEventIds.filter((eid) => eid !== id),
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError],
  );

  const toggleEventRsvp = useCallback(
    async (id: string) => {
      const exists = state.rsvpEventIds.includes(id);
      const nextRsvpIds = exists
        ? state.rsvpEventIds.filter((eid) => eid !== id)
        : [...state.rsvpEventIds, id];

      try {
        localStorage.setItem(RSVP_EVENTS_KEY, JSON.stringify(nextRsvpIds));
      } catch {
        // ignore
      }

      setState((prev) => ({
        ...prev,
        rsvpEventIds: nextRsvpIds,
        events: prev.events.map((e) =>
          e.id === id ? { ...e, rsvpCount: Math.max(0, e.rsvpCount + (exists ? -1 : 1)) } : e,
        ),
      }));

      if (isCloudSynced) {
        await fetch(`/api/events/${encodeURIComponent(id)}/rsvp`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ delta: exists ? -1 : 1 }),
        }).catch(() => undefined);
      }
    },
    [state.rsvpEventIds, isCloudSynced],
  );

  const addNews = useCallback(
    async (data: Omit<NewsItem, 'id'>): Promise<boolean> => {
      if (isCloudSynced) {
        const res = await fetch('/api/news', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify(data),
        });
        if (!res.ok) {
          await reportAdminError(res, 'নিউজ যোগ করা যায়নি');
          return false;
        }
        const body = await res.json().catch(() => ({}));
        if (body.newsItem) {
          const item = body.newsItem as NewsItem;
          const next = {
            ...stateRef.current,
            news: [item, ...(stateRef.current.news || []).filter((n) => n.id !== item.id)],
          };
          stateRef.current = next;
          setState(next);
        }
        await refreshFromServer();
        return true;
      }
      const normalizedImages =
        data.images && data.images.length > 0
          ? data.images
          : data.imageUrl
            ? [data.imageUrl]
            : undefined;
      const created: NewsItem = {
        ...data,
        images: normalizedImages,
        imageUrl: normalizedImages?.[0],
        id: generateId('nws'),
      };
      setState((prev) => ({
        ...prev,
        news: [created, ...(prev.news || [])],
        notifications: [
          {
            id: generateId('ntf'),
            title: 'নতুন নিউজ প্রকাশিত হয়েছে',
            message: created.title,
            createdAt: getTodayIso(),
            read: false,
            link: `/news/${created.id}`,
          },
          ...prev.notifications,
        ],
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError],
  );

  const updateNews = useCallback(
    async (id: string, data: Partial<Omit<NewsItem, 'id'>>): Promise<boolean> => {
      if (isCloudSynced) {
        const res = await fetch(`/api/news/${encodeURIComponent(id)}`, {
          method: 'PUT',
          headers: authHeaders(),
          body: JSON.stringify(data),
        });
        if (!res.ok) {
          await reportAdminError(res, 'নিউজ আপডেট করা যায়নি');
          return false;
        }
        const body = await res.json().catch(() => ({}));
        if (body.newsItem) {
          const item = body.newsItem as NewsItem;
          const next = {
            ...stateRef.current,
            news: (stateRef.current.news || []).map((n) => (n.id === id ? item : n)),
          };
          stateRef.current = next;
          setState(next);
        }
        await refreshFromServer();
        return true;
      }
      setState((prev) => ({
        ...prev,
        news: (prev.news || []).map((n) => {
          if (n.id !== id) return n;
          const next = { ...n, ...data };
          if (data.images !== undefined) {
            next.images = data.images.length > 0 ? data.images : undefined;
            next.imageUrl = data.images[0];
          }
          return next;
        }),
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError],
  );

  const deleteNews = useCallback(
    async (id: string): Promise<boolean> => {
      if (isCloudSynced) {
        const res = await fetch(`/api/news/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: authHeaders(),
        });
        if (!res.ok) {
          await reportAdminError(res, 'নিউজ মুছে ফেলা যায়নি');
          return false;
        }
        await refreshFromServer();
        return true;
      }
      setState((prev) => ({
        ...prev,
        news: (prev.news || []).filter((n) => n.id !== id),
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError],
  );

  const pendingCloudViewsRef = useRef<Array<{ kind: ContentViewKind; id: string }>>([]);

  const flushViewsToServer = useCallback(
    async (itemsToSend: Array<{ kind: ContentViewKind; id: string }>) => {
      if (itemsToSend.length === 0) return;
      try {
        const res = await fetch('/api/views', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: itemsToSend.slice(0, 50) }),
        });
        if (!res.ok) return;
        const body = (await res.json().catch(() => null)) as {
          ok?: boolean;
          counts?: Array<{ kind: ContentViewKind; id: string; viewCount: number }>;
        } | null;
        if (!body?.counts || body.counts.length === 0) return;
        const serverMap = {
          notice: new Map<string, number>(),
          event: new Map<string, number>(),
          news: new Map<string, number>(),
          notification: new Map<string, number>(),
        };
        for (const c of body.counts) {
          if (c && serverMap[c.kind] && typeof c.viewCount === 'number') {
            serverMap[c.kind].set(c.id, c.viewCount);
          }
        }
        setState((prev) => ({
          ...prev,
          notices:
            serverMap.notice.size > 0
              ? prev.notices.map((n) =>
                  serverMap.notice.has(n.id) ? { ...n, viewCount: serverMap.notice.get(n.id)! } : n,
                )
              : prev.notices,
          events:
            serverMap.event.size > 0
              ? prev.events.map((ev) =>
                  serverMap.event.has(ev.id) ? { ...ev, viewCount: serverMap.event.get(ev.id)! } : ev,
                )
              : prev.events,
          news:
            serverMap.news.size > 0
              ? (prev.news || []).map((nw) =>
                  serverMap.news.has(nw.id) ? { ...nw, viewCount: serverMap.news.get(nw.id)! } : nw,
                )
              : prev.news,
          notifications:
            serverMap.notification.size > 0
              ? prev.notifications.map((nt) =>
                  serverMap.notification.has(nt.id)
                    ? { ...nt, viewCount: serverMap.notification.get(nt.id)! }
                    : nt,
                )
              : prev.notifications,
        }));
      } catch {
        // ignore transient network errors
      }
    },
    [],
  );

  useEffect(() => {
    if (!isCloudSynced || pendingCloudViewsRef.current.length === 0) return;
    const queued = pendingCloudViewsRef.current.splice(0, 50);
    void flushViewsToServer(queued);
  }, [isCloudSynced, flushViewsToServer]);

  const recordContentViews = useCallback(
    (items: Array<{ kind: ContentViewKind; id: string }>) => {
      if (!Array.isArray(items) || items.length === 0) return;

      const persisted = loadStringArray(VIEWED_ITEMS_KEY);
      for (const k of persisted) {
        viewedItemsSessionGuard.add(k);
      }

      const fresh: Array<{ kind: ContentViewKind; id: string }> = [];
      for (const item of items) {
        if (!item || !item.id || !item.kind) continue;
        const cleanId = item.id.trim();
        if (!cleanId) continue;
        const key = `${item.kind}:${cleanId}`;
        if (viewedItemsSessionGuard.has(key)) continue;
        viewedItemsSessionGuard.add(key);
        fresh.push({ kind: item.kind, id: cleanId });
      }

      if (fresh.length === 0) return;

      try {
        const merged = Array.from(viewedItemsSessionGuard).slice(-1000);
        localStorage.setItem(VIEWED_ITEMS_KEY, JSON.stringify(merged));
      } catch {
        // ignore storage quota errors
      }

      const deltaByKind: Record<ContentViewKind, Set<string>> = {
        notice: new Set<string>(),
        event: new Set<string>(),
        news: new Set<string>(),
        notification: new Set<string>(),
      };
      for (const item of fresh) {
        deltaByKind[item.kind].add(item.id);
      }

      setState((prev) => ({
        ...prev,
        notices:
          deltaByKind.notice.size > 0
            ? prev.notices.map((n) =>
                deltaByKind.notice.has(n.id) ? { ...n, viewCount: (n.viewCount ?? 0) + 1 } : n,
              )
            : prev.notices,
        events:
          deltaByKind.event.size > 0
            ? prev.events.map((ev) =>
                deltaByKind.event.has(ev.id) ? { ...ev, viewCount: (ev.viewCount ?? 0) + 1 } : ev,
              )
            : prev.events,
        news:
          deltaByKind.news.size > 0
            ? (prev.news || []).map((nw) =>
                deltaByKind.news.has(nw.id) ? { ...nw, viewCount: (nw.viewCount ?? 0) + 1 } : nw,
              )
            : prev.news,
        notifications:
          deltaByKind.notification.size > 0
            ? prev.notifications.map((nt) =>
                deltaByKind.notification.has(nt.id)
                  ? { ...nt, viewCount: (nt.viewCount ?? 0) + 1 }
                  : nt,
              )
            : prev.notifications,
      }));

      if (isCloudSynced) {
        void flushViewsToServer(fresh);
      } else {
        pendingCloudViewsRef.current.push(...fresh);
      }
    },
    [isCloudSynced, flushViewsToServer],
  );

  const refreshCommitteeChangeRequests = useCallback(async () => {
    if (!currentAdmin || !isCloudSynced) {
      setCommitteeChangeRequests([]);
      return;
    }
    try {
      const res = await fetch('/api/admin/committee-requests', {
        headers: adminTokenRef.current
          ? { Authorization: `Bearer ${adminTokenRef.current}` }
          : undefined,
        credentials: 'include',
        cache: 'no-store',
      });
      if (!res.ok) return;
      const body = await res.json().catch(() => ({}));
      setCommitteeChangeRequests(Array.isArray(body.requests) ? body.requests : []);
    } catch {
      // ignore transient error
    }
  }, [currentAdmin, isCloudSynced]);

  const handlePendingCommitteeResponse = useCallback(
    async (res: Response): Promise<boolean> => {
      if (res.status !== 202) return false;
      const body = await res.json().catch(() => ({}));
      showToast(body.message || 'পরিবর্তনটি এডমিন অনুমোদনের জন্য পাঠানো হয়েছে', 'info');
      void refreshCommitteeChangeRequests();
      return true;
    },
    [showToast, refreshCommitteeChangeRequests],
  );

  const addCommittee = useCallback(
    async (data: Omit<Committee, 'id' | 'assignments'>): Promise<boolean> => {
      if (isCloudSynced) {
        const res = await fetch('/api/committees', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify(data),
        });
        if (!res.ok) {
          await reportAdminError(res, 'কমিটি যোগ করা যায়নি');
          return false;
        }
        if (await handlePendingCommitteeResponse(res)) return true;
        await refreshFromServer();
        return true;
      }
      setState((prev) => ({
        ...prev,
        committees: [...prev.committees, { ...data, id: generateId('com'), assignments: [] }],
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError, handlePendingCommitteeResponse],
  );

  const deleteCommittee = useCallback(
    async (id: string): Promise<boolean> => {
      if (isCloudSynced) {
        const res = await fetch(`/api/committees/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: authHeaders(),
        });
        if (!res.ok) {
          await reportAdminError(res, 'কমিটি মুছে ফেলা যায়নি');
          return false;
        }
        if (await handlePendingCommitteeResponse(res)) return true;
        await refreshFromServer();
        return true;
      }
      setState((prev) => ({
        ...prev,
        committees: prev.committees.filter((c) => c.id !== id),
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError, handlePendingCommitteeResponse],
  );

  const assignCommitteeMember = useCallback(
    async (
      committeeId: string,
      memberId: string,
      role: string,
      overrides?: { name?: string; photoUrl?: string | null; removePhoto?: boolean },
    ): Promise<boolean> => {
      if (isCloudSynced) {
        const payload: Record<string, unknown> = { memberId, role };
        if (overrides) {
          if (Object.prototype.hasOwnProperty.call(overrides, 'name')) {
            payload.name = overrides.name?.trim() || '';
          }
          if (overrides.removePhoto) {
            payload.removePhoto = true;
          } else if (Object.prototype.hasOwnProperty.call(overrides, 'photoUrl')) {
            payload.photoUrl = overrides.photoUrl ?? '';
          }
        }
        const res = await fetch(`/api/committees/${encodeURIComponent(committeeId)}/members`, {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          await reportAdminError(res, 'সদস্য যুক্ত করা যায়নি');
          return false;
        }
        if (await handlePendingCommitteeResponse(res)) return true;
        await refreshFromServer();
        return true;
      }
      const cleanRole = role.trim() || 'সদস্য';
      setState((prev) => ({
        ...prev,
        committees: prev.committees.map((c) => {
          if (c.id !== committeeId) return c;
          const idx = c.assignments.findIndex((a) => a.memberId === memberId);
          const existing = idx >= 0 ? c.assignments[idx] : undefined;
          const nextName =
            overrides && Object.prototype.hasOwnProperty.call(overrides, 'name')
              ? overrides.name?.trim() || undefined
              : existing?.name;
          const nextPhoto = overrides?.removePhoto
            ? undefined
            : overrides && Object.prototype.hasOwnProperty.call(overrides, 'photoUrl')
              ? overrides.photoUrl || undefined
              : existing?.photoUrl;
          const nextEntry = {
            memberId,
            role: cleanRole,
            ...(nextName ? { name: nextName } : {}),
            ...(nextPhoto ? { photoUrl: nextPhoto } : {}),
            ...(existing?.lockedAt ? { lockedAt: existing.lockedAt } : {}),
          };
          const next =
            idx >= 0
              ? c.assignments.map((a, i) => (i === idx ? nextEntry : a))
              : [...c.assignments, nextEntry];
          return { ...c, assignments: next };
        }),
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError, handlePendingCommitteeResponse],
  );

  const assignExternalCommitteeMember = useCallback(
    async (
      committeeId: string,
      data: {
        memberId?: string;
        name: string;
        role: string;
        photoUrl?: string | null;
        removePhoto?: boolean;
      },
    ): Promise<boolean> => {
      const cleanName = data.name.trim();
      const cleanRole = data.role.trim() || 'সদস্য';
      if (!cleanName) return false;
      if (isCloudSynced) {
        const payload: Record<string, unknown> = {
          isExternal: true,
          name: cleanName,
          role: cleanRole,
        };
        if (data.memberId) payload.memberId = data.memberId;
        if (data.removePhoto) {
          payload.removePhoto = true;
        } else if (data.photoUrl !== undefined) {
          payload.photoUrl = data.photoUrl;
        }
        const res = await fetch(`/api/committees/${encodeURIComponent(committeeId)}/members`, {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          await reportAdminError(res, 'সদস্য যুক্ত করা যায়নি');
          return false;
        }
        if (await handlePendingCommitteeResponse(res)) return true;
        await refreshFromServer();
        return true;
      }
      const id = data.memberId || generateId('ext');
      setState((prev) => ({
        ...prev,
        committees: prev.committees.map((c) => {
          if (c.id !== committeeId) return c;
          const idx = c.assignments.findIndex((a) => a.memberId === id);
          const existing = idx >= 0 ? c.assignments[idx] : undefined;
          const nextPhoto = data.removePhoto
            ? undefined
            : data.photoUrl !== undefined
              ? data.photoUrl || undefined
              : existing?.photoUrl;
          const entry = {
            memberId: id,
            role: cleanRole,
            isExternal: true,
            name: cleanName,
            ...(nextPhoto ? { photoUrl: nextPhoto } : {}),
          };
          const next =
            idx >= 0
              ? c.assignments.map((a, i) => (i === idx ? entry : a))
              : [...c.assignments, entry];
          return { ...c, assignments: next };
        }),
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError, handlePendingCommitteeResponse],
  );

  const bulkAssignCommitteeMembers = useCallback(
    async (
      committeeId: string,
      items: { memberId: string; role: string }[],
    ): Promise<boolean> => {
      if (items.length === 0) return false;
      const normalized = items.map((i) => ({
        memberId: i.memberId,
        role: i.role.trim() || 'সদস্য',
      }));
      if (isCloudSynced) {
        const res = await fetch(
          `/api/committees/${encodeURIComponent(committeeId)}/members/bulk`,
          {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify({ items: normalized }),
          },
        );
        if (!res.ok) {
          await reportAdminError(res, 'সদস্যদের যুক্ত করতে ত্রুটি হয়েছে');
          return false;
        }
        if (await handlePendingCommitteeResponse(res)) return true;
        await refreshFromServer();
        return true;
      }
      setState((prev) => ({
        ...prev,
        committees: prev.committees.map((c) => {
          if (c.id !== committeeId) return c;
          const next = [...c.assignments];
          const indexById = new Map<string, number>();
          next.forEach((a, idx) => indexById.set(a.memberId, idx));
          for (const item of normalized) {
            const existingIdx = indexById.get(item.memberId);
            if (existingIdx !== undefined) {
              next[existingIdx] = item;
            } else {
              indexById.set(item.memberId, next.length);
              next.push(item);
            }
          }
          return { ...c, assignments: next };
        }),
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError, handlePendingCommitteeResponse],
  );

  const saveCommitteeOrder = useCallback(
    async (committeeId: string, orderedMemberIds: string[]): Promise<boolean> => {
      if (orderedMemberIds.length === 0) return false;
      const reorderList = <T extends { memberId: string }>(list: T[]): T[] => {
        const byId = new Map<string, T>();
        list.forEach((item) => byId.set(item.memberId, item));
        const next: T[] = [];
        const seen = new Set<string>();
        for (const id of orderedMemberIds) {
          const found = byId.get(id);
          if (found && !seen.has(id)) {
            next.push(found);
            seen.add(id);
          }
        }
        for (const item of list) {
          if (!seen.has(item.memberId)) {
            next.push(item);
            seen.add(item.memberId);
          }
        }
        return next;
      };
      // Optimistically update UI ordering immediately (only when user has direct commit permission)
      const isDivMod = currentRole === 'moderator' && Boolean(currentDivision);
      if (!isDivMod) {
        setState((prev) => ({
          ...prev,
          committees: prev.committees.map((c) =>
            c.id === committeeId ? { ...c, assignments: reorderList(c.assignments) } : c,
          ),
        }));
      }
      if (isCloudSynced) {
        const res = await fetch(
          `/api/committees/${encodeURIComponent(committeeId)}/order`,
          {
            method: 'PUT',
            headers: authHeaders(),
            body: JSON.stringify({ memberIds: orderedMemberIds }),
          },
        );
        if (!res.ok) {
          await reportAdminError(res, 'কমিটির সিরিয়াল সেভ করতে ত্রুটি হয়েছে');
          await refreshFromServer();
          return false;
        }
        if (await handlePendingCommitteeResponse(res)) return true;
        await refreshFromServer();
      }
      return true;
    },
    [
      isCloudSynced,
      authHeaders,
      refreshFromServer,
      reportAdminError,
      handlePendingCommitteeResponse,
      currentRole,
      currentDivision,
    ],
  );

  const bulkAssignExternalCommitteeMembers = useCallback(
    async (
      committeeId: string,
      items: { name: string; role: string; photoUrl?: string }[],
      onProgress?: (done: number, total: number) => void,
    ): Promise<{ addedCount: number; failedIndices: number[] }> => {
      if (items.length === 0) return { addedCount: 0, failedIndices: [] };
      const failedIndices: number[] = [];
      let addedCount = 0;

      if (isCloudSynced) {
        for (let i = 0; i < items.length; i += 1) {
          const item = items[i];
          const cleanName = item.name.trim();
          const cleanRole = item.role.trim() || 'সদস্য';
          if (!cleanName) {
            failedIndices.push(i);
            onProgress?.(i + 1, items.length);
            continue;
          }
          try {
            const payload: Record<string, unknown> = {
              isExternal: true,
              name: cleanName,
              role: cleanRole,
            };
            if (item.photoUrl) {
              payload.photoUrl = item.photoUrl;
            }
            const res = await fetch(
              `/api/committees/${encodeURIComponent(committeeId)}/members`,
              {
                method: 'POST',
                headers: authHeaders(),
                body: JSON.stringify(payload),
              },
            );
            if (!res.ok) {
              failedIndices.push(i);
              if (failedIndices.length === 1) {
                await reportAdminError(res, `'${cleanName}'-কে যুক্ত করা যায়নি`);
              }
            } else {
              addedCount += 1;
              if (res.status === 202 && i === items.length - 1) {
                showToast('আবেদনগুলো এডমিন অনুমোদনের জন্য পাঠানো হয়েছে', 'info');
              }
            }
          } catch {
            failedIndices.push(i);
          }
          onProgress?.(i + 1, items.length);
        }
        if (addedCount > 0) {
          await Promise.all([refreshFromServer(), refreshCommitteeChangeRequests()]);
        }
        return { addedCount, failedIndices };
      }

      const entries = items
        .map((item) => {
          const cleanName = item.name.trim();
          if (!cleanName) return null;
          return {
            memberId: generateId('ext'),
            role: item.role.trim() || 'সদস্য',
            isExternal: true,
            name: cleanName,
            ...(item.photoUrl ? { photoUrl: item.photoUrl } : {}),
          };
        })
        .filter((e): e is NonNullable<typeof e> => e !== null);

      setState((prev) => ({
        ...prev,
        committees: prev.committees.map((c) =>
          c.id === committeeId
            ? { ...c, assignments: [...c.assignments, ...entries] }
            : c,
        ),
      }));
      addedCount = entries.length;
      onProgress?.(items.length, items.length);
      return { addedCount, failedIndices };
    },
    [isCloudSynced, authHeaders, refreshFromServer, refreshCommitteeChangeRequests, reportAdminError, showToast],
  );

  const removeCommitteeMember = useCallback(
    async (committeeId: string, memberId: string): Promise<boolean> => {
      if (isCloudSynced) {
        const res = await fetch(
          `/api/committees/${encodeURIComponent(committeeId)}/members/${encodeURIComponent(memberId)}`,
          { method: 'DELETE', headers: authHeaders() },
        );
        if (!res.ok) {
          await reportAdminError(res, 'সদস্যকে কমিটি থেকে সরানো যায়নি');
          return false;
        }
        if (await handlePendingCommitteeResponse(res)) return true;
        await refreshFromServer();
        return true;
      }
      setState((prev) => ({
        ...prev,
        committees: prev.committees.map((c) =>
          c.id === committeeId
            ? { ...c, assignments: c.assignments.filter((a) => a.memberId !== memberId) }
            : c,
        ),
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError, handlePendingCommitteeResponse],
  );

  const bulkRemoveCommitteeMembers = useCallback(
    async (committeeId: string, memberIds: string[]): Promise<boolean> => {
      if (memberIds.length === 0) return false;
      if (isCloudSynced) {
        const res = await fetch(
          `/api/committees/${encodeURIComponent(committeeId)}/members/bulk-remove`,
          {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify({ memberIds }),
          },
        );
        if (!res.ok) {
          await reportAdminError(res, 'সদস্যদের সরাতে ত্রুটি হয়েছে');
          return false;
        }
        if (await handlePendingCommitteeResponse(res)) return true;
        await refreshFromServer();
        return true;
      }
      const removeSet = new Set(memberIds);
      setState((prev) => ({
        ...prev,
        committees: prev.committees.map((c) =>
          c.id === committeeId
            ? { ...c, assignments: c.assignments.filter((a) => !removeSet.has(a.memberId)) }
            : c,
        ),
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError, handlePendingCommitteeResponse],
  );

  const permanentSaveCommittee = useCallback(
    async (
      committeeId: string,
    ): Promise<{ ok: boolean; lockedCount?: number; withPhotoCount?: number }> => {
      if (isCloudSynced) {
        const res = await fetch(
          `/api/committees/${encodeURIComponent(committeeId)}/permanent-save`,
          {
            method: 'POST',
            headers: authHeaders(),
          },
        );
        if (!res.ok) {
          await reportAdminError(res, 'পার্মানেন্ট সেভ ব্যর্থ হয়েছে');
          return { ok: false };
        }
        const body = await res.json().catch(() => ({}));
        if (Array.isArray(body.assignments)) {
          setState((prev) => ({
            ...prev,
            committees: prev.committees.map((c) =>
              c.id === committeeId ? { ...c, assignments: body.assignments } : c,
            ),
          }));
        } else {
          await refreshFromServer();
        }
        return {
          ok: true,
          lockedCount: Number(body.lockedCount || 0),
          withPhotoCount: Number(body.withPhotoCount || 0),
        };
      }
      // Local fallback
      const nowIso = new Date().toISOString();
      let lockedCount = 0;
      let withPhotoCount = 0;
      setState((prev) => ({
        ...prev,
        committees: prev.committees.map((c) => {
          if (c.id !== committeeId) return c;
          const next = c.assignments.map((a) => {
            lockedCount += 1;
            if (a.isExternal) {
              if (a.photoUrl) withPhotoCount += 1;
              return { ...a, lockedAt: nowIso };
            }
            const mem = prev.members.find((m) => m.id === a.memberId);
            const snapName = mem?.name || a.name || 'নাম নেই';
            const snapPhoto = mem?.photoUrl || a.photoUrl;
            if (snapPhoto) withPhotoCount += 1;
            return {
              ...a,
              name: snapName,
              ...(snapPhoto ? { photoUrl: snapPhoto } : {}),
              lockedAt: nowIso,
            };
          });
          return { ...c, assignments: next };
        }),
      }));
      return { ok: true, lockedCount, withPhotoCount };
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError],
  );

  const addNotification = useCallback(
    async (
      data: Omit<NotificationItem, 'id' | 'createdAt' | 'read'> & { sendPush?: boolean },
    ): Promise<boolean> => {
      if (isCloudSynced) {
        const res = await fetch('/api/notifications', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify(data),
        });
        if (!res.ok) {
          await reportAdminError(res, 'বিজ্ঞপ্তি পাঠানো যায়নি');
          return false;
        }
        await refreshFromServer();
        return true;
      }
      setState((prev) => ({
        ...prev,
        notifications: [
          {
            title: data.title,
            message: data.message,
            link: data.link,
            id: generateId('ntf'),
            createdAt: getTodayIso(),
            read: false,
          },
          ...prev.notifications,
        ],
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError],
  );

  const markNotificationRead = useCallback((id: string) => {
    const existing = new Set(loadStringArray(READ_NOTIFS_KEY));
    existing.add(id);
    try {
      localStorage.setItem(READ_NOTIFS_KEY, JSON.stringify(Array.from(existing)));
    } catch {
      // ignore
    }
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
    }));
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    setState((prev) => {
      try {
        localStorage.setItem(
          READ_NOTIFS_KEY,
          JSON.stringify(prev.notifications.map((n) => n.id)),
        );
      } catch {
        // ignore
      }
      return {
        ...prev,
        notifications: prev.notifications.map((n) => ({ ...n, read: true })),
      };
    });
  }, []);

  const updateNotification = useCallback(
    async (
      id: string,
      data: Partial<Pick<NotificationItem, 'title' | 'message'>>,
    ): Promise<boolean> => {
      if (isCloudSynced) {
        const res = await fetch(`/api/notifications/${encodeURIComponent(id)}`, {
          method: 'PUT',
          headers: authHeaders(),
          body: JSON.stringify(data),
        });
        if (!res.ok) {
          await reportAdminError(res, 'বিজ্ঞপ্তি আপডেট করা যায়নি');
          return false;
        }
        await refreshFromServer();
        return true;
      }
      setState((prev) => ({
        ...prev,
        notifications: prev.notifications.map((n) => (n.id === id ? { ...n, ...data } : n)),
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError],
  );

  const deleteNotification = useCallback(
    async (id: string): Promise<boolean> => {
      if (isCloudSynced) {
        const res = await fetch(`/api/notifications/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: authHeaders(),
        });
        if (!res.ok) {
          await reportAdminError(res, 'বিজ্ঞপ্তি মুছে ফেলা যায়নি');
          return false;
        }
        await refreshFromServer();
        return true;
      }
      setState((prev) => ({
        ...prev,
        notifications: prev.notifications.filter((n) => n.id !== id),
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError],
  );

  const createPoll = useCallback(
    async (data: {
      question: string;
      description?: string;
      options: string[];
      closesAt?: string;
    }): Promise<boolean> => {
      if (isCloudSynced) {
        const res = await fetch('/api/polls', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify(data),
        });
        if (!res.ok) {
          await reportAdminError(res, 'পোল তৈরি করা যায়নি');
          return false;
        }
        await refreshFromServer();
        return true;
      }
      const created: PollItem = {
        id: generateId('pol'),
        question: data.question,
        description: data.description,
        status: 'active',
        closesAt: data.closesAt,
        createdAt: new Date().toISOString(),
        totalVotes: 0,
        options: data.options.map((text, idx) => ({ id: `opt_${idx + 1}`, text, votes: 0 })),
        comments: [],
      };
      setState((prev) => ({
        ...prev,
        polls: [created, ...(prev.polls || [])],
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError],
  );

  const togglePollStatus = useCallback(
    async (id: string, nextStatus: 'active' | 'closed'): Promise<boolean> => {
      if (isCloudSynced) {
        const res = await fetch(`/api/polls/${encodeURIComponent(id)}`, {
          method: 'PUT',
          headers: authHeaders(),
          body: JSON.stringify({ status: nextStatus }),
        });
        if (!res.ok) {
          await reportAdminError(res, 'পোল আপডেট করা যায়নি');
          return false;
        }
        await refreshFromServer();
        return true;
      }
      setState((prev) => ({
        ...prev,
        polls: (prev.polls || []).map((p) => (p.id === id ? { ...p, status: nextStatus } : p)),
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError],
  );

  const deletePoll = useCallback(
    async (id: string): Promise<boolean> => {
      if (isCloudSynced) {
        const res = await fetch(`/api/polls/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: authHeaders(),
        });
        if (!res.ok) {
          await reportAdminError(res, 'পোল মুছে ফেলা যায়নি');
          return false;
        }
        await refreshFromServer();
        return true;
      }
      setState((prev) => ({
        ...prev,
        polls: (prev.polls || []).filter((p) => p.id !== id),
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError],
  );

  const votePoll = useCallback(
    async (
      pollId: string,
      payload: { optionId: string; memberNo: string; comment?: string },
    ): Promise<{ ok: boolean; error?: string; memberName?: string; memberNo?: string }> => {
      if (isCloudSynced) {
        try {
          const res = await fetch(`/api/polls/${encodeURIComponent(pollId)}/vote`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          const body = await res.json().catch(() => ({}));
          if (!res.ok) {
            return { ok: false, error: body.error || 'ভোট দেওয়া যায়নি' };
          }
          if (body.poll) {
            const updatedPoll = body.poll as PollItem;
            const next = {
              ...stateRef.current,
              polls: (stateRef.current.polls || []).map((p) =>
                p.id === pollId ? updatedPoll : p,
              ),
            };
            stateRef.current = next;
            setState(next);
          }
          void refreshFromServer();
          return {
            ok: true,
            memberName: body.memberName,
            memberNo: body.memberNo,
          };
        } catch {
          return { ok: false, error: 'নেটওয়ার্ক সমস্যা — আবার চেষ্টা করুন' };
        }
      }
      const member = stateRef.current.members.find(
        (m) => m.memberNo.toUpperCase() === payload.memberNo.trim().toUpperCase(),
      );
      if (!member) {
        return { ok: false, error: 'সদস্য নম্বরটি পাওয়া যায়নি' };
      }
      setState((prev) => ({
        ...prev,
        polls: (prev.polls || []).map((p) => {
          if (p.id !== pollId) return p;
          const opt = p.options.find((o) => o.id === payload.optionId);
          return {
            ...p,
            totalVotes: p.totalVotes + 1,
            options: p.options.map((o) =>
              o.id === payload.optionId ? { ...o, votes: o.votes + 1 } : o,
            ),
            comments: payload.comment?.trim()
              ? [
                  {
                    id: generateId('cmt'),
                    memberName: member.name,
                    memberNo: member.memberNo,
                    memberArea: member.area,
                    optionText: opt?.text || '',
                    comment: payload.comment.trim(),
                    createdAt: new Date().toISOString(),
                  },
                  ...(p.comments || []),
                ]
              : p.comments,
          };
        }),
      }));
      return { ok: true, memberName: member.name, memberNo: member.memberNo };
    },
    [isCloudSynced, refreshFromServer],
  );

  const updatePayment = useCallback(
    async (payment: PaymentMethod): Promise<boolean> => {
      if (isCloudSynced) {
        const res = await fetch(`/api/payments/${encodeURIComponent(payment.id)}`, {
          method: 'PUT',
          headers: authHeaders(),
          body: JSON.stringify(payment),
        });
        if (!res.ok) {
          await reportAdminError(res, 'পেমেন্ট তথ্য সংরক্ষণ ব্যর্থ');
          return false;
        }
        await refreshFromServer();
        return true;
      }
      setState((prev) => ({
        ...prev,
        payments: prev.payments.map((p) => (p.id === payment.id ? payment : p)),
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError],
  );

  const updateSettings = useCallback(
    async (partial: Partial<SiteSettings>): Promise<boolean> => {
      if (isCloudSynced) {
        const res = await fetch('/api/settings', {
          method: 'PUT',
          headers: authHeaders(),
          body: JSON.stringify(partial),
        });
        if (!res.ok) {
          await reportAdminError(res, 'সেটিংস সংরক্ষণ ব্যর্থ');
          return false;
        }
        const body = await res.json().catch(() => ({}));
        const nextSettings: SiteSettings = {
          ...stateRef.current.settings,
          ...partial,
          ...(Array.isArray(body?.heroImages) ? { heroImages: body.heroImages } : {}),
          ...(typeof body?.logoUrl === 'string' && body.logoUrl ? { logoUrl: body.logoUrl } : {}),
        };
        const updatedState: StoreState = {
          ...stateRef.current,
          settings: nextSettings,
        };
        stateRef.current = updatedState;
        setState(updatedState);
        await refreshFromServer();
        return true;
      }
      setState((prev) => ({
        ...prev,
        settings: { ...prev.settings, ...partial },
      }));
      return true;
    },
    [
      isCloudSynced,
      authHeaders,
      refreshFromServer,
      reportAdminError,
    ],
  );

  const submitContactMessage = useCallback(
    async (name: string, email: string, message: string): Promise<boolean> => {
      if (isCloudSynced) {
        const res = await fetch('/api/contact', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, email, message }),
        });
        if (!res.ok) {
          showToast('বার্তা পাঠাতে সমস্যা হয়েছে', 'error');
          return false;
        }
        return true;
      }
      setState((prev) => ({
        ...prev,
        contactMessages: [
          {
            id: generateId('msg'),
            name: name.trim(),
            email: email.trim(),
            message: message.trim(),
            createdAt: getTodayIso(),
          },
          ...prev.contactMessages,
        ],
      }));
      return true;
    },
    [isCloudSynced, showToast],
  );

  const deleteContactMessage = useCallback(
    async (id: string): Promise<boolean> => {
      if (isCloudSynced) {
        const res = await fetch(`/api/contact/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: authHeaders(),
        });
        if (!res.ok) {
          await reportAdminError(res, 'বার্তা মুছে ফেলা যায়নি');
          return false;
        }
        await refreshFromServer();
        return true;
      }
      setState((prev) => ({
        ...prev,
        contactMessages: prev.contactMessages.filter((m) => m.id !== id),
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError],
  );

  const setupFirstAdmin = useCallback(
    async (username: string, password: string) => {
      const cleanUser = username.trim();
      if (!cleanUser || !password) {
        return { ok: false, error: 'অনুগ্রহ করে সকল ক্ষেত্র পূরণ করুন' };
      }
      if (password.length < 4) {
        return { ok: false, error: 'পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে' };
      }

      if (isCloudSynced) {
        const res = await fetch('/api/admin/bootstrap', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          cache: 'no-store',
          body: JSON.stringify({ username: cleanUser, password }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !body.token) {
          return { ok: false, error: body.error || 'এডমিন তৈরি করা যায়নি' };
        }
        authSyncSeqRef.current += 1;
        syncHashesRef.current = undefined;
        adminTokenRef.current = body.token;
        const resolvedName = body.username || cleanUser;
        currentAdminRef.current = resolvedName;
        setCurrentAdmin(resolvedName);
        setCurrentRole('admin');
        setCloudHasAdmins(true);
        setIsCheckingAuth(false);
        await refreshFromServer();
        return { ok: true };
      }

      const passwordHash = await hashPassword(password);
      setState((prev) => ({
        ...prev,
        admins: [
          ...prev.admins,
          {
            id: generateId('adm'),
            username: cleanUser,
            passwordHash,
            role: 'admin',
            createdAt: getTodayIso(),
          },
        ],
      }));
      authSyncSeqRef.current += 1;
      currentAdminRef.current = cleanUser;
      setCurrentAdmin(cleanUser);
      setCurrentRole('admin');
      setIsCheckingAuth(false);
      return { ok: true };
    },
    [isCloudSynced, refreshFromServer],
  );

  const loginAdmin = useCallback(
    async (username: string, password: string) => {
      const cleanUser = username.trim();
      if (!cleanUser || !password) {
        return { ok: false, error: 'অনুগ্রহ করে সকল ক্ষেত্র পূরণ করুন' };
      }

      if (isCloudSynced) {
        const res = await fetch('/api/admin/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          cache: 'no-store',
          body: JSON.stringify({ username: cleanUser, password }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !body.token) {
          return { ok: false, error: body.error || 'ব্যবহারকারীর নাম বা পাসওয়ার্ড ভুল' };
        }
        authSyncSeqRef.current += 1;
        syncHashesRef.current = undefined;
        adminTokenRef.current = body.token;
        const resolvedName = body.username || cleanUser;
        currentAdminRef.current = resolvedName;
        const resolvedRole: StaffRole = body.role === 'moderator' ? 'moderator' : 'admin';
        setCurrentAdmin(resolvedName);
        setCurrentRole(resolvedRole);
        setCurrentDivision(resolvedRole === 'moderator' ? body.division || null : null);
        setIsCheckingAuth(false);
        await refreshFromServer();
        return { ok: true };
      }

      const passwordHash = await hashPassword(password);
      const found = state.admins.find(
        (a) => a.username.toLowerCase() === cleanUser.toLowerCase() && a.passwordHash === passwordHash,
      );
      if (!found) {
        return { ok: false, error: 'ব্যবহারকারীর নাম বা পাসওয়ার্ড ভুল' };
      }
      authSyncSeqRef.current += 1;
      currentAdminRef.current = found.username;
      setCurrentAdmin(found.username);
      setCurrentRole(found.role === 'moderator' ? 'moderator' : 'admin');
      setIsCheckingAuth(false);
      return { ok: true };
    },
    [isCloudSynced, state.admins, refreshFromServer],
  );

  const logoutAdmin = useCallback(() => {
    authSyncSeqRef.current += 1;
    syncHashesRef.current = undefined;
    adminTokenRef.current = null;
    currentAdminRef.current = null;
    setCurrentAdmin(null);
    setCurrentRole(null);
    setCurrentDivision(null);
    setIsCheckingAuth(false);
    setStaffAccounts([]);
    setModeratorActivities([]);
    setCommitteeChangeRequests([]);
    setMemberEditRequests([]);
    if (isCloudSynced) {
      fetch('/api/admin/logout', { method: 'POST', credentials: 'include', cache: 'no-store' })
        .catch(() => undefined)
        .finally(() => {
          refreshFromServer();
        });
    }
  }, [isCloudSynced, refreshFromServer]);

  // --- Member Authentication Methods ---

  const memberAuthHeaders = useCallback((): Record<string, string> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (memberTokenRef.current) {
      headers.Authorization = `Bearer ${memberTokenRef.current}`;
    }
    return headers;
  }, []);

  const loginMember = useCallback(
    async (memberNo: string, password: string): Promise<{ ok: boolean; error?: string }> => {
      const cleanNo = memberNo.trim();
      if (!cleanNo || !password.trim()) {
        return { ok: false, error: 'অনুগ্রহ করে সদস্য নম্বর ও পাসওয়ার্ড লিখুন' };
      }
      if (!isCloudSynced) {
        const normNo = cleanNo.replace(/[০-৯]/g, (d) => '০১২৩৪৫৬৭৮৯'.indexOf(d).toString()).toLowerCase();
        const found = stateRef.current.members.find(
          (m) =>
            m.memberNo.toLowerCase() === normNo ||
            m.memberNo.toLowerCase() === `cks-${normNo}`,
        );
        const normPass = password.trim().replace(/[০-৯]/g, (d) => '০১২৩৪৫৬৭৮৯'.indexOf(d).toString());
        const expectedPass = (found?.memberNo || '')
          .replace(/[০-৯]/g, (d) => '০১২৩৪৫৬৭৮৯'.indexOf(d).toString())
          .replace(/\D+/g, '') || '1234';
        if (!found || normPass !== expectedPass) {
          return { ok: false, error: 'সদস্য নম্বর বা পাসওয়ার্ড সঠিক নয়' };
        }
        setCurrentMemberAuth(found);
        setMemberUsingDefaultPassword(true);
        setIsCheckingMemberAuth(false);
        return { ok: true };
      }

      const res = await fetch('/api/member-auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        cache: 'no-store',
        body: JSON.stringify({ memberNo: cleanNo, password }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok || !body.member) {
        return { ok: false, error: body.error || 'সদস্য নম্বর বা পাসওয়ার্ড সঠিক নয়' };
      }
      if (body.token) persistMemberToken(body.token);
      setCurrentMemberAuth(body.member as Member);
      setMemberUsingDefaultPassword(Boolean(body.usingDefaultPassword));
      setIsCheckingMemberAuth(false);
      return { ok: true };
    },
    [isCloudSynced, persistMemberToken],
  );

  const logoutMember = useCallback(() => {
    persistMemberToken(null);
    setCurrentMemberAuth(null);
    setMemberUsingDefaultPassword(false);
    setIsCheckingMemberAuth(false);
    if (isCloudSynced) {
      fetch('/api/member-auth/logout', { method: 'POST', credentials: 'include', cache: 'no-store' })
        .catch(() => undefined);
    }
  }, [isCloudSynced, persistMemberToken]);

  const changeMemberPassword = useCallback(
    async (currentPassword: string, newPassword: string): Promise<{ ok: boolean; error?: string }> => {
      if (!currentMemberAuth) {
        return { ok: false, error: 'অনুগ্রহ করে প্রথমে সদস্য লগইন করুন' };
      }
      if (!isCloudSynced) {
        return { ok: false, error: 'অফলাইন মোডে পাসওয়ার্ড পরিবর্তন করা যাবে না' };
      }
      const res = await fetch('/api/member-auth/change-password', {
        method: 'POST',
        headers: memberAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok) {
        if (res.status === 401 && !body.error?.includes('বর্তমান পাসওয়ার্ড')) {
          persistMemberToken(null);
          setCurrentMemberAuth(null);
        }
        return { ok: false, error: body.error || 'পাসওয়ার্ড পরিবর্তন করা যায়নি' };
      }
      if (body.token) persistMemberToken(body.token);
      setMemberUsingDefaultPassword(false);
      return { ok: true };
    },
    [currentMemberAuth, isCloudSynced, memberAuthHeaders, persistMemberToken],
  );

  const requestMemberPasswordReset = useCallback(
    async (
      memberNo: string,
    ): Promise<{
      ok: boolean;
      maskedEmail?: string;
      memberNo?: string;
      noEmail?: boolean;
      emailUnconfigured?: boolean;
      error?: string;
    }> => {
      if (!isCloudSynced) {
        return { ok: false, error: 'অফলাইন মোডে ইমেইলে নতুন পাসওয়ার্ড পাঠানো যাবে না' };
      }
      const res = await fetch('/api/member-auth/forgot-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ memberNo }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok) {
        return {
          ok: false,
          noEmail: Boolean(body.noEmail),
          emailUnconfigured: Boolean(body.emailUnconfigured),
          error: body.error || 'ইমেইলে নতুন পাসওয়ার্ড পাঠানো যায়নি',
        };
      }
      return {
        ok: true,
        maskedEmail: body.maskedEmail,
        memberNo: body.memberNo,
      };
    },
    [isCloudSynced],
  );

  const adminUpdateMemberCredentials = useCallback(
    async (
      memberId: string,
      payload: MemberCredentialUpdatePayload,
    ): Promise<{
      ok: boolean;
      member?: Member;
      emailed?: boolean;
      emailError?: string;
      usingDefaultPassword?: boolean;
      error?: string;
    }> => {
      if (!isCloudSynced) {
        return { ok: false, error: 'ক্লাউড সংযোগ ছাড়া এটি করা যাবে না' };
      }
      const res = await fetch(`/api/admin/members/${encodeURIComponent(memberId)}/credentials`, {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok) {
        await reportAdminError(res, body.error || 'সদস্যের ইমেইল/পাসওয়ার্ড আপডেট করা যায়নি');
        return { ok: false, error: body.error || 'আপডেট করা যায়নি' };
      }
      await refreshFromServer();
      return {
        ok: true,
        member: body.member as Member,
        emailed: Boolean(body.emailed),
        emailError: body.emailError,
        usingDefaultPassword: Boolean(body.usingDefaultPassword),
      };
    },
    [isCloudSynced, authHeaders, reportAdminError, refreshFromServer],
  );

  const updateMemberShareUsername = useCallback(
    async (
      username: string | null,
    ): Promise<{ ok: boolean; username?: string; member?: Member; error?: string }> => {
      if (!currentMemberAuth) {
        return { ok: false, error: 'অনুগ্রহ করে প্রথমে সদস্য লগইন করুন' };
      }
      if (!isCloudSynced) {
        return { ok: false, error: 'ক্লাউড সংযোগ ছাড়া ইউজারনেম সেট করা যাবে না' };
      }
      const res = await fetch('/api/member-auth/username', {
        method: 'POST',
        headers: memberAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify({ username }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok) {
        return { ok: false, error: body.error || 'ইউজারনেম সংরক্ষণ করা যায়নি' };
      }
      const nextMember = (body.member as Member | undefined) || {
        ...currentMemberAuth,
        username: body.username || undefined,
      };
      setCurrentMemberAuth(nextMember);
      setState((prev) => ({
        ...prev,
        members: prev.members.map((m) =>
          m.id === nextMember.id ? { ...m, username: nextMember.username } : m,
        ),
      }));
      void refreshFromServer();
      return { ok: true, username: body.username || undefined, member: nextMember };
    },
    [currentMemberAuth, isCloudSynced, memberAuthHeaders, refreshFromServer],
  );

  const fetchMemberInboxThreads = useCallback(async (): Promise<{
    ok: boolean;
    threads: MemberInboxThread[];
    totalUnread: number;
    pendingRequestCount: number;
    error?: string;
  }> => {
    if (!currentMemberAuth || !isCloudSynced) {
      return { ok: false, threads: [], totalUnread: 0, pendingRequestCount: 0 };
    }
    const res = await fetch('/api/member-messages/threads', {
      headers: memberAuthHeaders(),
      credentials: 'include',
      cache: 'no-store',
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.ok) {
      return {
        ok: false,
        threads: [],
        totalUnread: 0,
        pendingRequestCount: 0,
        error: body.error || 'ইনবক্স লোড করা যায়নি',
      };
    }
    return {
      ok: true,
      threads: (body.threads || []) as MemberInboxThread[],
      totalUnread: Number(body.totalUnread || 0),
      pendingRequestCount: Number(body.pendingRequestCount || 0),
    };
  }, [currentMemberAuth, isCloudSynced, memberAuthHeaders]);

  const fetchMemberConversation = useCallback(
    async (
      partnerId: string,
    ): Promise<{
      ok: boolean;
      partner?: MemberInboxPartner;
      messages: MemberDirectMessage[];
      requestStatus?: MemberDmRequestStatus;
      initiatorId?: string;
      recipientId?: string;
      canChat?: boolean;
      canCall?: boolean;
      error?: string;
    }> => {
      if (!currentMemberAuth || !isCloudSynced) {
        return { ok: false, messages: [] };
      }
      const res = await fetch(`/api/member-messages/with/${encodeURIComponent(partnerId)}`, {
        headers: memberAuthHeaders(),
        credentials: 'include',
        cache: 'no-store',
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok) {
        return { ok: false, messages: [], error: body.error || 'মেসেজ লোড করা যায়নি' };
      }
      return {
        ok: true,
        partner: body.partner as MemberInboxPartner | undefined,
        messages: (body.messages || []) as MemberDirectMessage[],
        requestStatus: body.requestStatus as MemberDmRequestStatus | undefined,
        initiatorId: body.initiatorId as string | undefined,
        recipientId: body.recipientId as string | undefined,
        canChat: typeof body.canChat === 'boolean' ? body.canChat : true,
        canCall: typeof body.canCall === 'boolean' ? body.canCall : false,
      };
    },
    [currentMemberAuth, isCloudSynced, memberAuthHeaders],
  );

  const sendMemberDirectMessage = useCallback(
    async (
      toMemberId: string,
      text: string,
      options?: {
        kind?: 'text' | 'image' | 'voice';
        imageUrl?: string;
        audioUrl?: string;
        audioDurationSec?: number;
      },
    ): Promise<{
      ok: boolean;
      message?: MemberDirectMessage;
      requestStatus?: MemberDmRequestStatus;
      initiatorId?: string;
      recipientId?: string;
      canChat?: boolean;
      canCall?: boolean;
      error?: string;
    }> => {
      if (!currentMemberAuth) {
        return { ok: false, error: 'অনুগ্রহ করে প্রথমে সদস্য লগইন করুন' };
      }
      if (!isCloudSynced) {
        return { ok: false, error: 'অফলাইন মোডে মেসেজ পাঠানো যাবে না' };
      }
      const res = await fetch('/api/member-messages', {
        method: 'POST',
        headers: memberAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify({
          toMemberId,
          text,
          kind: options?.kind || 'text',
          ...(options?.imageUrl ? { imageUrl: options.imageUrl } : {}),
          ...(options?.audioUrl ? { audioUrl: options.audioUrl } : {}),
          ...(options?.audioDurationSec !== undefined
            ? { audioDurationSec: options.audioDurationSec }
            : {}),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok) {
        return { ok: false, error: body.error || 'মেসেজ পাঠানো যায়নি' };
      }
      return {
        ok: true,
        message: body.message as MemberDirectMessage,
        requestStatus: body.requestStatus as MemberDmRequestStatus | undefined,
        initiatorId: body.initiatorId as string | undefined,
        recipientId: body.recipientId as string | undefined,
        canChat: typeof body.canChat === 'boolean' ? body.canChat : true,
        canCall: typeof body.canCall === 'boolean' ? body.canCall : false,
      };
    },
    [currentMemberAuth, isCloudSynced, memberAuthHeaders],
  );

  const respondMemberDmRequest = useCallback(
    async (
      partnerId: string,
      action: 'accept' | 'reject',
    ): Promise<{
      ok: boolean;
      requestStatus?: MemberDmRequestStatus;
      canChat?: boolean;
      canCall?: boolean;
      error?: string;
    }> => {
      if (!currentMemberAuth || !isCloudSynced) {
        return { ok: false, error: 'লগইন বা ক্লাউড সংযোগ নেই' };
      }
      const res = await fetch('/api/member-messages/request-action', {
        method: 'POST',
        headers: memberAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify({ partnerId, action }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok) {
        return { ok: false, error: body.error || 'রিকোয়েস্ট আপডেট করা যায়নি' };
      }
      return {
        ok: true,
        requestStatus: body.requestStatus as MemberDmRequestStatus | undefined,
        canChat: Boolean(body.canChat),
        canCall: Boolean(body.canCall),
      };
    },
    [currentMemberAuth, isCloudSynced, memberAuthHeaders],
  );

  const pingMemberPresence = useCallback(
    async (
      memberIds: string[],
    ): Promise<Record<string, { isOnline: boolean; lastSeenAt?: string }>> => {
      if (!currentMemberAuth || !isCloudSynced) return {};
      try {
        const res = await fetch('/api/member-presence/ping', {
          method: 'POST',
          headers: memberAuthHeaders(),
          credentials: 'include',
          body: JSON.stringify({ memberIds }),
        });
        const body = await res.json().catch(() => ({}));
        if (res.ok && body.ok && body.presence) {
          return body.presence as Record<string, { isOnline: boolean; lastSeenAt?: string }>;
        }
      } catch {
        // ignore transient ping failure
      }
      return {};
    },
    [currentMemberAuth, isCloudSynced, memberAuthHeaders],
  );

  const fetchMemberGroups = useCallback(async (): Promise<{
    ok: boolean;
    groups: MemberGroup[];
    error?: string;
  }> => {
    if (!currentMemberAuth || !isCloudSynced) {
      return { ok: false, groups: [] };
    }
    const res = await fetch('/api/member-groups', {
      headers: memberAuthHeaders(),
      credentials: 'include',
      cache: 'no-store',
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.ok) {
      return { ok: false, groups: [], error: body.error || 'গ্রুপ লোড করা যায়নি' };
    }
    return { ok: true, groups: (body.groups || []) as MemberGroup[] };
  }, [currentMemberAuth, isCloudSynced, memberAuthHeaders]);

  const createMemberGroup = useCallback(
    async (
      name: string,
      memberIds: string[],
    ): Promise<{ ok: boolean; group?: MemberGroup; error?: string }> => {
      if (!currentMemberAuth || !isCloudSynced) {
        return { ok: false, error: 'লগইন বা ক্লাউড সংযোগ নেই' };
      }
      const res = await fetch('/api/member-groups', {
        method: 'POST',
        headers: memberAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify({ name, memberIds }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok) {
        return { ok: false, error: body.error || 'গ্রুপ তৈরি করা যায়নি' };
      }
      return { ok: true, group: body.group as MemberGroup };
    },
    [currentMemberAuth, isCloudSynced, memberAuthHeaders],
  );

  const fetchMemberGroupMessages = useCallback(
    async (
      groupId: string,
    ): Promise<{
      ok: boolean;
      group?: MemberGroup;
      messages: MemberGroupMessage[];
      error?: string;
    }> => {
      if (!currentMemberAuth || !isCloudSynced) {
        return { ok: false, messages: [] };
      }
      const res = await fetch(`/api/member-groups/${encodeURIComponent(groupId)}/messages`, {
        headers: memberAuthHeaders(),
        credentials: 'include',
        cache: 'no-store',
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok) {
        return { ok: false, messages: [], error: body.error || 'গ্রুপ মেসেজ লোড করা যায়নি' };
      }
      return {
        ok: true,
        group: body.group as MemberGroup | undefined,
        messages: (body.messages || []) as MemberGroupMessage[],
      };
    },
    [currentMemberAuth, isCloudSynced, memberAuthHeaders],
  );

  const sendMemberGroupMessage = useCallback(
    async (
      groupId: string,
      payload: {
        kind?: 'text' | 'image' | 'voice';
        text?: string;
        imageUrl?: string;
        audioUrl?: string;
        audioDurationSec?: number;
      },
    ): Promise<{ ok: boolean; message?: MemberGroupMessage; error?: string }> => {
      if (!currentMemberAuth || !isCloudSynced) {
        return { ok: false, error: 'লগইন বা ক্লাউড সংযোগ নেই' };
      }
      const res = await fetch(`/api/member-groups/${encodeURIComponent(groupId)}/messages`, {
        method: 'POST',
        headers: memberAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok) {
        return { ok: false, error: body.error || 'গ্রুপ মেসেজ পাঠানো যায়নি' };
      }
      return { ok: true, message: body.message as MemberGroupMessage };
    },
    [currentMemberAuth, isCloudSynced, memberAuthHeaders],
  );

  const manageMemberGroup = useCallback(
    async (
      groupId: string,
      payload: { action: 'add' | 'remove' | 'rename'; memberId?: string; name?: string },
    ): Promise<{ ok: boolean; group?: MemberGroup; error?: string }> => {
      if (!currentMemberAuth || !isCloudSynced) {
        return { ok: false, error: 'লগইন বা ক্লাউড সংযোগ নেই' };
      }
      const res = await fetch(`/api/member-groups/${encodeURIComponent(groupId)}/members`, {
        method: 'POST',
        headers: memberAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok) {
        return { ok: false, error: body.error || 'গ্রুপ আপডেট করা যায়নি' };
      }
      return { ok: true, group: body.group as MemberGroup };
    },
    [currentMemberAuth, isCloudSynced, memberAuthHeaders],
  );

  const leaveMemberGroup = useCallback(
    async (groupId: string): Promise<{ ok: boolean; error?: string }> => {
      if (!currentMemberAuth || !isCloudSynced) {
        return { ok: false, error: 'লগইন বা ক্লাউড সংযোগ নেই' };
      }
      const res = await fetch(`/api/member-groups/${encodeURIComponent(groupId)}/leave`, {
        method: 'POST',
        headers: memberAuthHeaders(),
        credentials: 'include',
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok) {
        return { ok: false, error: body.error || 'গ্রুপ থেকে বের হওয়া যায়নি' };
      }
      return { ok: true };
    },
    [currentMemberAuth, isCloudSynced, memberAuthHeaders],
  );

  const startMemberAudioCall = useCallback((_partner: MemberInboxPartner) => {
    showToast('অডিও কল অপশনটি বর্তমানে বন্ধ করা হয়েছে।', 'info');
  }, [showToast]);

  const sendPublicMemberLetter = useCallback(
    async (
      memberId: string,
      senderName: string,
      message: string,
      designId?: string,
      cardImageDataUrl?: string,
    ): Promise<{ ok: boolean; letterId?: string; error?: string }> => {
      if (!isCloudSynced) {
        return { ok: false, error: 'ক্লাউড সংযোগ ছাড়া চিঠি পাঠানো যাবে না' };
      }
      const res = await fetch(`/api/members/${encodeURIComponent(memberId)}/letters`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ senderName, message, designId, cardImageDataUrl }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok) {
        return { ok: false, error: body.error || 'চিঠি পাঠানো যায়নি' };
      }
      return { ok: true, letterId: body.letterId };
    },
    [isCloudSynced],
  );

  const fetchMemberLetters = useCallback(async (): Promise<{
    ok: boolean;
    letters: MemberLetter[];
    unreadCount: number;
    error?: string;
  }> => {
    if (!currentMemberAuth || !isCloudSynced) {
      return { ok: false, letters: [], unreadCount: 0 };
    }
    const res = await fetch('/api/member-letters', {
      headers: memberAuthHeaders(),
      credentials: 'include',
      cache: 'no-store',
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.ok) {
      return { ok: false, letters: [], unreadCount: 0, error: body.error || 'চিঠি লোড করা যায়নি' };
    }
    return {
      ok: true,
      letters: (body.letters || []) as MemberLetter[],
      unreadCount: Number(body.unreadCount || 0),
    };
  }, [currentMemberAuth, isCloudSynced, memberAuthHeaders]);

  const replyToMemberLetter = useCallback(
    async (
      letterId: string,
      replyText: string,
    ): Promise<{ ok: boolean; letter?: MemberLetter; error?: string }> => {
      if (!currentMemberAuth || !isCloudSynced) {
        return { ok: false, error: 'প্রথমে লগইন করুন' };
      }
      const res = await fetch(`/api/member-letters/${encodeURIComponent(letterId)}/reply`, {
        method: 'POST',
        headers: memberAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify({ replyText }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok) {
        return { ok: false, error: body.error || 'উত্তর সংরক্ষণ করা যায়নি' };
      }
      return { ok: true, letter: body.letter as MemberLetter };
    },
    [currentMemberAuth, isCloudSynced, memberAuthHeaders],
  );

  const saveMemberLetterCardImage = useCallback(
    async (letterId: string, imageDataUrl: string): Promise<boolean> => {
      if (!currentMemberAuth || !isCloudSynced || !imageDataUrl) return false;
      const res = await fetch(`/api/member-letters/${encodeURIComponent(letterId)}/card-image`, {
        method: 'POST',
        headers: memberAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify({ imageDataUrl }),
      });
      return res.ok;
    },
    [currentMemberAuth, isCloudSynced, memberAuthHeaders],
  );

  const markMemberLetterRead = useCallback(
    async (letterId: string): Promise<boolean> => {
      if (!currentMemberAuth || !isCloudSynced) return false;
      const res = await fetch(`/api/member-letters/${encodeURIComponent(letterId)}/read`, {
        method: 'POST',
        headers: memberAuthHeaders(),
        credentials: 'include',
      });
      return res.ok;
    },
    [currentMemberAuth, isCloudSynced, memberAuthHeaders],
  );

  const deleteMemberLetter = useCallback(
    async (letterId: string): Promise<{ ok: boolean; error?: string }> => {
      if (!currentMemberAuth || !isCloudSynced) {
        return { ok: false, error: 'প্রথমে লগইন করুন' };
      }
      const res = await fetch(`/api/member-letters/${encodeURIComponent(letterId)}`, {
        method: 'DELETE',
        headers: memberAuthHeaders(),
        credentials: 'include',
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok) {
        return { ok: false, error: body.error || 'চিঠি মুছে ফেলা যায়নি' };
      }
      return { ok: true };
    },
    [currentMemberAuth, isCloudSynced, memberAuthHeaders],
  );

  const openLiveChat = useCallback((opts?: { draft?: string; name?: string; phone?: string; memberNo?: string }) => {
    window.dispatchEvent(
      new CustomEvent('cksb:open-live-chat', {
        detail: opts || {},
      }),
    );
  }, []);

  // Real-time WebSocket connection for logged-in member (DM & Audio Call events)
  useEffect(() => {
    if (!currentMemberAuth?.id || !isCloudSynced || typeof WebSocket === 'undefined') return;
    let disposed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let failCount = 0;

    const connect = () => {
      if (disposed) return;
      try {
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        ws = new WebSocket(`${proto}//${window.location.host}/ws/member`);
        ws.onopen = () => {
          failCount = 0;
          (window as unknown as Record<string, boolean>).__cksbMemberWsConnected = true;
          if (memberTokenRef.current && ws?.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'auth', token: memberTokenRef.current }));
          }
        };
        ws.onmessage = (evt) => {
          try {
            const parsed = JSON.parse(String(evt.data || '')) as {
              event?: string;
              payload?: unknown;
            };
            if (parsed?.event) {
              window.dispatchEvent(new CustomEvent('cksb:member-ws', { detail: parsed }));
            }
          } catch {
            // ignore malformed frame
          }
        };
        ws.onclose = () => {
          (window as unknown as Record<string, boolean>).__cksbMemberWsConnected = false;
          if (disposed) return;
          failCount += 1;
          // Stop aggressive retries if hosted behind serverless without WS support (HTTP polling handles it)
          if (failCount <= 4) {
            const delay = Math.min(15_000, 2000 * failCount);
            reconnectTimer = window.setTimeout(connect, delay);
          }
        };
        ws.onerror = () => {
          // handled silently by onclose + HTTP polling fallback
        };
      } catch {
        // ignore unsupported environment
      }
    };

    connect();
    const presenceKeepalive = window.setInterval(() => {
      if (ws?.readyState === WebSocket.OPEN && document.visibilityState !== 'hidden') {
        try {
          ws.send(JSON.stringify({ type: 'ping' }));
        } catch {
          // ignore
        }
      }
    }, 35_000);
    return () => {
      disposed = true;
      (window as unknown as Record<string, boolean>).__cksbMemberWsConnected = false;
      window.clearInterval(presenceKeepalive);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      try {
        ws?.close();
      } catch {
        // ignore
      }
    };
  }, [currentMemberAuth?.id, isCloudSynced]);

  const changeAdminPassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      if (!currentAdmin) return { ok: false, error: 'লগইন করা নেই' };
      if (isCloudSynced) {
        const res = await fetch('/api/admin/password', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({ currentPassword, newPassword }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) return { ok: false, error: body.error || 'ত্রুটি হয়েছে' };
        return { ok: true };
      }

      const currentHash = await hashPassword(currentPassword);
      const target = state.admins.find((a) => a.username === currentAdmin);
      if (!target || target.passwordHash !== currentHash) {
        return { ok: false, error: 'বর্তমান পাসওয়ার্ড ভুল' };
      }
      const nextHash = await hashPassword(newPassword);
      setState((prev) => ({
        ...prev,
        admins: prev.admins.map((a) =>
          a.username === currentAdmin ? { ...a, passwordHash: nextHash } : a,
        ),
      }));
      return { ok: true };
    },
    [currentAdmin, isCloudSynced, authHeaders, state.admins],
  );

  const refreshStaffAccounts = useCallback(async () => {
    if (!currentAdmin || currentRole !== 'admin') {
      setStaffAccounts([]);
      return;
    }
    if (isCloudSynced) {
      try {
        const res = await fetch('/api/admin/accounts', {
          headers: adminTokenRef.current
            ? { Authorization: `Bearer ${adminTokenRef.current}` }
            : undefined,
          credentials: 'include',
          cache: 'no-store',
        });
        if (!res.ok) return;
        const body = await res.json();
        setStaffAccounts(Array.isArray(body.accounts) ? body.accounts : []);
      } catch {
        // ignore
      }
      return;
    }
    setStaffAccounts(
      state.admins.map((a) => ({
        id: a.id,
        username: a.username,
        role: a.role === 'moderator' ? 'moderator' : 'admin',
        createdAt: a.createdAt,
      })),
    );
  }, [currentAdmin, currentRole, isCloudSynced, state.admins]);

  const createAdminAccount = useCallback(
    async (
      username: string,
      password: string,
      role: StaffRole = 'admin',
      division: string | null = null,
    ) => {
      const cleanUser = username.trim();
      if (!cleanUser || !password) {
        return { ok: false, error: 'ইউজারনেম এবং পাসওয়ার্ড প্রয়োজন' };
      }
      if (isCloudSynced) {
        const res = await fetch('/api/admin/accounts', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({
            username: cleanUser,
            password,
            role,
            ...(role === 'moderator' ? { division: division || null } : {}),
          }),
        });
        const body = await res.json().catch(() => ({}));
        if (body.schemaPending) setSchemaPending(true);
        if (!res.ok) return { ok: false, error: body.error || 'ত্রুটি হয়েছে' };
        await refreshStaffAccounts();
        return { ok: true };
      }

      if (state.admins.some((a) => a.username.toLowerCase() === cleanUser.toLowerCase())) {
        return { ok: false, error: 'এই ইউজারনেম ইতিমধ্যে বিদ্যমান' };
      }
      const passwordHash = await hashPassword(password);
      const nextAdmin = {
        id: generateId(role === 'moderator' ? 'mod' : 'adm'),
        username: cleanUser,
        passwordHash,
        role,
        createdAt: getTodayIso(),
      };
      setState((prev) => ({
        ...prev,
        admins: [...prev.admins, nextAdmin],
      }));
      setStaffAccounts((prev) => [
        ...prev,
        {
          id: nextAdmin.id,
          username: nextAdmin.username,
          role,
          division: role === 'moderator' ? division || null : null,
          createdAt: nextAdmin.createdAt,
        },
      ]);
      return { ok: true };
    },
    [isCloudSynced, authHeaders, state.admins, refreshStaffAccounts],
  );

  const updateStaffDivision = useCallback(
    async (id: string, division: string | null) => {
      if (isCloudSynced) {
        const res = await fetch(`/api/admin/accounts/${encodeURIComponent(id)}/division`, {
          method: 'PATCH',
          headers: authHeaders(),
          body: JSON.stringify({ division: division || null }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) return { ok: false, error: body.error || 'বিভাগ আপডেট করা যায়নি' };
        await refreshStaffAccounts();
        return { ok: true };
      }
      setStaffAccounts((prev) =>
        prev.map((a) => (a.id === id ? { ...a, division: division || null } : a)),
      );
      return { ok: true };
    },
    [isCloudSynced, authHeaders, refreshStaffAccounts],
  );

  const approveCommitteeChangeRequest = useCallback(
    async (id: string, reviewNote?: string) => {
      if (!isCloudSynced) return { ok: false, error: 'ক্লাউড ডাটাবেস সংযুক্ত নয়' };
      const res = await fetch(
        `/api/admin/committee-requests/${encodeURIComponent(id)}/approve`,
        {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({ reviewNote: reviewNote || '' }),
        },
      );
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, error: body.error || 'অনুমোদন করা যায়নি' };
      await Promise.all([refreshFromServer(), refreshCommitteeChangeRequests()]);
      return { ok: true };
    },
    [isCloudSynced, authHeaders, refreshFromServer, refreshCommitteeChangeRequests],
  );

  const rejectCommitteeChangeRequest = useCallback(
    async (id: string, reviewNote?: string) => {
      if (!isCloudSynced) return { ok: false, error: 'ক্লাউড ডাটাবেস সংযুক্ত নয়' };
      const res = await fetch(
        `/api/admin/committee-requests/${encodeURIComponent(id)}/reject`,
        {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({ reviewNote: reviewNote || '' }),
        },
      );
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, error: body.error || 'বাতিল করা যায়নি' };
      await refreshCommitteeChangeRequests();
      return { ok: true };
    },
    [isCloudSynced, authHeaders, refreshCommitteeChangeRequests],
  );

  const deleteStaffAccount = useCallback(
    async (id: string) => {
      if (isCloudSynced) {
        const res = await fetch(`/api/admin/accounts/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: authHeaders(),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) return { ok: false, error: body.error || 'অ্যাকাউন্ট মুছে ফেলা যায়নি' };
        await refreshStaffAccounts();
        return { ok: true };
      }
      const target = state.admins.find((a) => a.id === id);
      if (!target) return { ok: false, error: 'অ্যাকাউন্ট পাওয়া যায়নি' };
      if (target.username === currentAdmin) {
        return { ok: false, error: 'নিজের অ্যাকাউন্ট মুছে ফেলা যাবে না' };
      }
      setState((prev) => ({
        ...prev,
        admins: prev.admins.filter((a) => a.id !== id),
      }));
      setStaffAccounts((prev) => prev.filter((a) => a.id !== id));
      return { ok: true };
    },
    [isCloudSynced, authHeaders, refreshStaffAccounts, state.admins, currentAdmin],
  );

  const refreshModeratorActivities = useCallback(async () => {
    if (!currentAdmin || currentRole !== 'admin') {
      setModeratorActivities([]);
      return;
    }
    if (isCloudSynced) {
      try {
        const res = await fetch('/api/admin/activities', {
          headers: adminTokenRef.current
            ? { Authorization: `Bearer ${adminTokenRef.current}` }
            : undefined,
          credentials: 'include',
          cache: 'no-store',
        });
        if (!res.ok) return;
        const body = await res.json();
        if (body.schemaPending) {
          setSchemaPending(true);
        }
        setModeratorActivities(Array.isArray(body.activities) ? body.activities : []);
      } catch {
        // ignore
      }
      return;
    }
    setModeratorActivities(state.moderatorActivities || []);
  }, [currentAdmin, currentRole, isCloudSynced, state.moderatorActivities]);

  const restoreModeratorActivity = useCallback(
    async (id: string): Promise<{ ok: boolean; error?: string }> => {
      if (isCloudSynced) {
        const res = await fetch(`/api/admin/activities/${encodeURIComponent(id)}/restore`, {
          method: 'POST',
          headers: authHeaders(),
        });
        const body = await res.json().catch(() => ({}));
        if (body.schemaPending) setSchemaPending(true);
        if (!res.ok) return { ok: false, error: body.error || 'রিস্টোর করা যায়নি' };
        await Promise.all([refreshFromServer(), refreshModeratorActivities()]);
        return { ok: true };
      }
      const now = Date.now();
      const target = (state.moderatorActivities || []).find((a) => a.id === id);
      if (!target) return { ok: false, error: 'অ্যাক্টিভিটি পাওয়া যায়নি' };
      if (target.restoredAt) return { ok: false, error: 'ইতিমধ্যে রিস্টোর করা হয়েছে' };
      if (new Date(target.expiresAt || now + SEVEN_DAYS_MS).getTime() < now) {
        return { ok: false, error: '৭ দিনের সময়সীমা শেষ হয়ে গেছে' };
      }
      setState((prev) => ({
        ...prev,
        moderatorActivities: (prev.moderatorActivities || []).map((a) =>
          a.id === id
            ? { ...a, restoredAt: new Date(now).toISOString(), restoredBy: currentAdmin || 'admin' }
            : a,
        ),
      }));
      return { ok: true };
    },
    [
      isCloudSynced,
      authHeaders,
      refreshFromServer,
      refreshModeratorActivities,
      state.moderatorActivities,
      currentAdmin,
    ],
  );

  const refreshMemberEditRequests = useCallback(async () => {
    if (!currentAdmin) {
      setMemberEditRequests([]);
      return;
    }
    if (isCloudSynced) {
      try {
        const res = await fetch('/api/admin/member-edit-requests', {
          headers: adminTokenRef.current
            ? { Authorization: `Bearer ${adminTokenRef.current}` }
            : undefined,
          credentials: 'include',
          cache: 'no-store',
        });
        if (!res.ok) return;
        const body = await res.json();
        setMemberEditRequests(Array.isArray(body.requests) ? body.requests : []);
      } catch {
        // ignore
      }
      return;
    }
    setMemberEditRequests(state.memberEditRequests || []);
  }, [currentAdmin, isCloudSynced, state.memberEditRequests]);

  const submitMemberEditRequest = useCallback(
    async (
      payload: MemberEditProposal & { memberId: string; reason?: string },
    ): Promise<{ ok: boolean; autoApproved?: boolean; error?: string }> => {
      if (isCloudSynced) {
        const res = await fetch('/api/member-edit-requests', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          return { ok: false, error: body.error || 'তথ্য আপডেট করা যায়নি' };
        }
        if (body.member) {
          const updatedMember = body.member as Member;
          setState((prev) => ({
            ...prev,
            members: prev.members.map((m) =>
              m.id === updatedMember.id ? { ...m, ...updatedMember } : m,
            ),
            ...(body.request
              ? { memberEditRequests: [body.request as MemberEditRequest, ...(prev.memberEditRequests || [])] }
              : {}),
          }));
          setCurrentMemberAuth((prev) =>
            prev && prev.id === updatedMember.id ? { ...prev, ...updatedMember } : prev,
          );
        }
        return { ok: true, autoApproved: Boolean(body.autoApproved) };
      }

      const target = state.members.find((m) => m.id === payload.memberId);
      if (!target) return { ok: false, error: 'সদস্য পাওয়া যায়নি' };
      const { memberId, reason, ...proposedData } = payload;
      const nowIso = new Date().toISOString();
      const cleanProposal: Partial<Member> = {};
      if (proposedData.name !== undefined) cleanProposal.name = proposedData.name;
      if (proposedData.age !== undefined) cleanProposal.age = proposedData.age;
      if (proposedData.profession !== undefined) cleanProposal.profession = proposedData.profession;
      if (proposedData.area !== undefined) cleanProposal.area = proposedData.area;
      if (proposedData.bloodGroup !== undefined)
        cleanProposal.bloodGroup = proposedData.bloodGroup || undefined;
      if (proposedData.education !== undefined)
        cleanProposal.education = proposedData.education || undefined;
      if (proposedData.phone !== undefined) cleanProposal.phone = proposedData.phone || undefined;
      if (proposedData.email !== undefined) cleanProposal.email = proposedData.email || undefined;
      if (proposedData.hobbies !== undefined)
        cleanProposal.hobbies = proposedData.hobbies || undefined;
      if (proposedData.about !== undefined) cleanProposal.about = proposedData.about || undefined;
      if (proposedData.photoVisible !== undefined)
        cleanProposal.photoVisible = proposedData.photoVisible;
      if (proposedData.photoUrl !== undefined)
        cleanProposal.photoUrl = proposedData.photoUrl || undefined;
      const reqItem: MemberEditRequest = {
        id: generateId('mer'),
        memberId,
        memberNo: target.memberNo,
        memberName: target.name,
        reason,
        status: 'approved',
        beforeData: target,
        proposedData,
        createdAt: nowIso,
        reviewedAt: nowIso,
        reviewedBy: 'auto',
        reviewNote: 'স্বয়ংক্রিয়ভাবে অনুমোদিত',
      };
      setState((prev) => ({
        ...prev,
        members: prev.members.map((m) => (m.id === memberId ? { ...m, ...cleanProposal } : m)),
        memberEditRequests: [reqItem, ...(prev.memberEditRequests || [])],
      }));
      setCurrentMemberAuth((prev) =>
        prev && prev.id === memberId ? { ...prev, ...cleanProposal } : prev,
      );
      return { ok: true, autoApproved: true };
    },
    [isCloudSynced, state.members],
  );

  const approveMemberEditRequest = useCallback(
    async (id: string, reviewNote?: string): Promise<{ ok: boolean; error?: string }> => {
      if (isCloudSynced) {
        const res = await fetch(`/api/admin/member-edit-requests/${encodeURIComponent(id)}/approve`, {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({ reviewNote }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) return { ok: false, error: body.error || 'অনুমোদন করা যায়নি' };
        await Promise.all([refreshFromServer(), refreshMemberEditRequests()]);
        return { ok: true };
      }
      const reqItem = (state.memberEditRequests || []).find((r) => r.id === id);
      if (!reqItem || reqItem.status !== 'pending') {
        return { ok: false, error: 'আবেদন পাওয়া যায়নি' };
      }
      const cleanProposal: Partial<Member> = {};
      const p = reqItem.proposedData;
      if (p.name !== undefined) cleanProposal.name = p.name;
      if (p.age !== undefined) cleanProposal.age = p.age;
      if (p.profession !== undefined) cleanProposal.profession = p.profession;
      if (p.area !== undefined) cleanProposal.area = p.area;
      if (p.education !== undefined) cleanProposal.education = p.education || undefined;
      if (p.phone !== undefined) cleanProposal.phone = p.phone || undefined;
      if (p.email !== undefined) cleanProposal.email = p.email || undefined;
      if (p.hobbies !== undefined) cleanProposal.hobbies = p.hobbies || undefined;
      if (p.about !== undefined) cleanProposal.about = p.about || undefined;
      if (p.photoVisible !== undefined) cleanProposal.photoVisible = p.photoVisible;
      if (p.photoUrl !== undefined) cleanProposal.photoUrl = p.photoUrl || undefined;

      setState((prev) => ({
        ...prev,
        members: prev.members.map((m) =>
          m.id === reqItem.memberId ? { ...m, ...cleanProposal } : m,
        ),
        memberEditRequests: (prev.memberEditRequests || []).map((r) =>
          r.id === id
            ? {
                ...r,
                status: 'approved',
                reviewedAt: new Date().toISOString(),
                reviewedBy: currentAdmin || 'admin',
                reviewNote: reviewNote || null,
              }
            : r,
        ),
      }));
      return { ok: true };
    },
    [isCloudSynced, authHeaders, refreshFromServer, refreshMemberEditRequests, state.memberEditRequests, currentAdmin],
  );

  const rejectMemberEditRequest = useCallback(
    async (id: string, reviewNote?: string): Promise<{ ok: boolean; error?: string }> => {
      if (isCloudSynced) {
        const res = await fetch(`/api/admin/member-edit-requests/${encodeURIComponent(id)}/reject`, {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({ reviewNote }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) return { ok: false, error: body.error || 'বাতিল করা যায়নি' };
        await refreshMemberEditRequests();
        return { ok: true };
      }
      setState((prev) => ({
        ...prev,
        memberEditRequests: (prev.memberEditRequests || []).map((r) =>
          r.id === id
            ? {
                ...r,
                status: 'rejected',
                reviewedAt: new Date().toISOString(),
                reviewedBy: currentAdmin || 'admin',
                reviewNote: reviewNote || null,
              }
            : r,
        ),
      }));
      return { ok: true };
    },
    [isCloudSynced, authHeaders, refreshMemberEditRequests, currentAdmin],
  );

  const revertMemberEditRequest = useCallback(
    async (id: string, reviewNote?: string): Promise<{ ok: boolean; error?: string }> => {
      if (isCloudSynced) {
        const res = await fetch(`/api/admin/member-edit-requests/${encodeURIComponent(id)}/revert`, {
          method: 'POST',
          headers: authHeaders(),
          credentials: 'include',
          body: JSON.stringify({ reviewNote }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) return { ok: false, error: body.error || 'পূর্বাবস্থায় ফেরানো যায়নি' };
        await Promise.all([refreshFromServer(), refreshMemberEditRequests()]);
        return { ok: true };
      }
      const reqItem = (state.memberEditRequests || []).find((r) => r.id === id);
      if (!reqItem || reqItem.status !== 'approved') {
        return { ok: false, error: 'রেকর্ডটি পাওয়া যায়নি বা ইতিমধ্যে ফেরানো হয়েছে' };
      }
      const revertPatch: Partial<Member> = {};
      const p = reqItem.proposedData;
      const b = reqItem.beforeData;
      if (p.name !== undefined && b.name !== undefined) revertPatch.name = b.name;
      if (p.age !== undefined && b.age !== undefined) revertPatch.age = b.age;
      if (p.profession !== undefined && b.profession !== undefined)
        revertPatch.profession = b.profession;
      if (p.area !== undefined && b.area !== undefined) revertPatch.area = b.area;
      if (p.bloodGroup !== undefined) revertPatch.bloodGroup = b.bloodGroup;
      if (p.education !== undefined) revertPatch.education = b.education;
      if (p.phone !== undefined) revertPatch.phone = b.phone;
      if (p.email !== undefined) revertPatch.email = b.email;
      if (p.hobbies !== undefined) revertPatch.hobbies = b.hobbies;
      if (p.about !== undefined) revertPatch.about = b.about;
      if (p.photoVisible !== undefined && b.photoVisible !== undefined)
        revertPatch.photoVisible = b.photoVisible;
      if (p.photoUrl !== undefined) revertPatch.photoUrl = b.photoUrl;

      setState((prev) => ({
        ...prev,
        members: prev.members.map((m) =>
          m.id === reqItem.memberId ? { ...m, ...revertPatch } : m,
        ),
        memberEditRequests: (prev.memberEditRequests || []).map((r) =>
          r.id === id
            ? {
                ...r,
                status: 'rejected',
                reviewedAt: new Date().toISOString(),
                reviewedBy: currentAdmin || 'admin',
                reviewNote: reviewNote || 'এডমিন কর্তৃক পূর্বাবস্থায় ফিরিয়ে নেওয়া হয়েছে',
              }
            : r,
        ),
      }));
      return { ok: true };
    },
    [isCloudSynced, authHeaders, refreshFromServer, refreshMemberEditRequests, state.memberEditRequests, currentAdmin],
  );

  const bulkApproveMemberEditRequests = useCallback(
    async (
      ids: string[],
      reviewNote?: string,
    ): Promise<{ ok: boolean; approved?: number; skipped?: number; error?: string }> => {
      if (ids.length === 0) return { ok: false, error: 'অন্তত একটি আবেদন নির্বাচন করুন' };
      if (isCloudSynced) {
        const res = await fetch('/api/admin/member-edit-requests/bulk-approve', {
          method: 'POST',
          headers: authHeaders(),
          credentials: 'include',
          body: JSON.stringify({ ids, reviewNote }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !body.ok) {
          return { ok: false, error: body.error || 'একসাথে অনুমোদন করা যায়নি' };
        }
        await Promise.all([refreshFromServer(), refreshMemberEditRequests()]);
        return { ok: true, approved: Number(body.approved || 0), skipped: Number(body.skipped || 0) };
      }
      let approved = 0;
      for (const id of ids) {
        const r = await approveMemberEditRequest(id, reviewNote);
        if (r.ok) approved += 1;
      }
      return { ok: true, approved, skipped: ids.length - approved };
    },
    [isCloudSynced, authHeaders, refreshFromServer, refreshMemberEditRequests, approveMemberEditRequest],
  );

  const bulkDeleteMemberEditRequests = useCallback(
    async (ids: string[]): Promise<{ ok: boolean; deleted?: number; error?: string }> => {
      if (ids.length === 0) return { ok: false, error: 'অন্তত একটি আবেদন নির্বাচন করুন' };
      if (isCloudSynced) {
        const res = await fetch('/api/admin/member-edit-requests/bulk-delete', {
          method: 'POST',
          headers: authHeaders(),
          credentials: 'include',
          body: JSON.stringify({ ids }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !body.ok) {
          return { ok: false, error: body.error || 'নির্বাচিত আবেদনগুলো মুছা যায়নি' };
        }
        await refreshMemberEditRequests();
        return { ok: true, deleted: Number(body.deleted || ids.length) };
      }
      const idSet = new Set(ids);
      setState((prev) => ({
        ...prev,
        memberEditRequests: (prev.memberEditRequests || []).filter((r) => !idSet.has(r.id)),
      }));
      return { ok: true, deleted: ids.length };
    },
    [isCloudSynced, authHeaders, refreshMemberEditRequests],
  );

  const adminResetAllMemberPasswords = useCallback(async (): Promise<{
    ok: boolean;
    resetCount?: number;
    affectedCount?: number;
    error?: string;
  }> => {
    if (!isCloudSynced) {
      return { ok: true, resetCount: stateRef.current.members.length, affectedCount: stateRef.current.members.length };
    }
    const res = await fetch('/api/admin/members/reset-all-passwords', {
      method: 'POST',
      headers: authHeaders(),
      credentials: 'include',
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.ok) {
      return { ok: false, error: body.error || 'সবার পাসওয়ার্ড রিসেট করা যায়নি' };
    }
    return {
      ok: true,
      resetCount: Number(body.resetCount || 0),
      affectedCount: Number(body.affectedCount || 0),
    };
  }, [isCloudSynced, authHeaders]);

  // Auto-load staff accounts, moderator activities (admin only), committee requests (all staff) & member edit requests (non-divisional staff)
  useEffect(() => {
    if (currentAdmin) {
      refreshCommitteeChangeRequests();
      const isDivMod = currentRole === 'moderator' && Boolean(currentDivision);
      if (!isDivMod) {
        refreshMemberEditRequests();
      }
      if (currentRole === 'admin') {
        refreshStaffAccounts();
        refreshModeratorActivities();
      }
    }
  }, [
    currentAdmin,
    currentRole,
    currentDivision,
    refreshStaffAccounts,
    refreshModeratorActivities,
    refreshMemberEditRequests,
    refreshCommitteeChangeRequests,
  ]);

  const importBackupJson = useCallback(
    async (rawJson: string): Promise<{ ok: boolean; error?: string }> => {
      try {
        const parsed = JSON.parse(rawJson) as Partial<StoreState>;
        if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.members)) {
          return { ok: false, error: 'ব্যাকআপ ফাইলটি সঠিক ফরম্যাটে নেই' };
        }
        if (isCloudSynced) {
          const res = await fetch('/api/admin/import', {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify(parsed),
          });
          const body = await res.json().catch(() => ({}));
          if (!res.ok) return { ok: false, error: body.error || 'ইমপোর্ট ব্যর্থ হয়েছে' };
          await refreshFromServer();
          return { ok: true };
        }

        setState((prev) => ({
          ...prev,
          members: parsed.members ?? prev.members,
          committees: Array.isArray(parsed.committees) ? parsed.committees : prev.committees,
          events: Array.isArray(parsed.events) ? parsed.events : prev.events,
          notices: Array.isArray(parsed.notices) ? parsed.notices : prev.notices,
          news: Array.isArray(parsed.news) ? parsed.news : prev.news,
          notifications: Array.isArray(parsed.notifications) ? parsed.notifications : prev.notifications,
          payments: Array.isArray(parsed.payments) ? parsed.payments : prev.payments,
          contactMessages: Array.isArray(parsed.contactMessages)
            ? parsed.contactMessages
            : prev.contactMessages,
          settings: parsed.settings
            ? { ...prev.settings, ...parsed.settings }
            : prev.settings,
        }));
        return { ok: true };
      } catch {
        return { ok: false, error: 'JSON ফাইল পড়া যায়নি' };
      }
    },
    [isCloudSynced, authHeaders, refreshFromServer],
  );

  const getPushStats = useCallback(async (): Promise<{
    total: number;
    browserCount: number;
    pwaCount: number;
  } | null> => {
    if (!isCloudSynced) return { total: 0, browserCount: 0, pwaCount: 0 };
    try {
      const res = await fetch('/api/push/stats', { headers: authHeaders() });
      if (!res.ok) return null;
      const body = await res.json().catch(() => null);
      if (!body) return null;
      return {
        total: Number(body.total) || 0,
        browserCount: Number(body.browserCount) || 0,
        pwaCount: Number(body.pwaCount) || 0,
      };
    } catch {
      return null;
    }
  }, [isCloudSynced, authHeaders]);

  const sendTestPush = useCallback(
    async (payload?: {
      title?: string;
      message?: string;
    }): Promise<{ ok: boolean; sent?: number; failed?: number; total?: number; error?: string }> => {
      if (!isCloudSynced) {
        return { ok: false, error: 'অফলাইন মোডে পুশ পাঠানো সম্ভব নয়' };
      }
      try {
        const res = await fetch('/api/push/test', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify(payload || {}),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          return { ok: false, error: body.error || 'টেস্ট পুশ পাঠানো যায়নি' };
        }
        return {
          ok: true,
          sent: Number(body.sent) || 0,
          failed: Number(body.failed) || 0,
          total: Number(body.total) || 0,
        };
      } catch {
        return { ok: false, error: 'নেটওয়ার্ক ত্রুটি' };
      }
    },
    [isCloudSynced, authHeaders],
  );

  const resetAllData = useCallback(() => {
    setState((prev) => ({
      ...INITIAL_STORE_STATE,
      admins: prev.admins,
    }));
  }, []);

  const hasAdmins = isCloudSynced ? cloudHasAdmins : state.admins.length > 0;

  const contextValue = useMemo<StoreContextValue>(
    () => ({
      state,
      isBootstrapping,
      isCheckingAuth,
      isCloudSynced,
      hasAdmins,
      currentAdmin,
      currentRole,
      currentDivision,
      schemaPending,
      staffAccounts,
      moderatorActivities,
      committeeChangeRequests,
      toasts,
      showToast,
      dismissToast,
      addMember,
      registerMemberBiodata,
      updateMember,
      updateMemberBloodGroup,
      deleteMember,
      addNotice,
      updateNotice,
      deleteNotice,
      addEvent,
      updateEvent,
      deleteEvent,
      toggleEventRsvp,
      addNews,
      updateNews,
      deleteNews,
      addCommittee,
      deleteCommittee,
      assignCommitteeMember,
      assignExternalCommitteeMember,
      bulkAssignCommitteeMembers,
      bulkAssignExternalCommitteeMembers,
      removeCommitteeMember,
      bulkRemoveCommitteeMembers,
      saveCommitteeOrder,
      permanentSaveCommittee,
      addNotification,
      updateNotification,
      markNotificationRead,
      markAllNotificationsRead,
      deleteNotification,
      recordContentViews,
      createPoll,
      togglePollStatus,
      deletePoll,
      votePoll,
      getPushStats,
      sendTestPush,
      updatePayment,
      updateSettings,
      submitContactMessage,
      deleteContactMessage,
      setupFirstAdmin,
      loginAdmin,
      logoutAdmin,
      changeAdminPassword,
      createAdminAccount,
      updateStaffDivision,
      deleteStaffAccount,
      refreshStaffAccounts,
      refreshCommitteeChangeRequests,
      approveCommitteeChangeRequest,
      rejectCommitteeChangeRequest,
      refreshModeratorActivities,
      restoreModeratorActivity,
      memberEditRequests,
      refreshMemberEditRequests,
      submitMemberEditRequest,
      approveMemberEditRequest,
      rejectMemberEditRequest,
      revertMemberEditRequest,
      bulkApproveMemberEditRequests,
      bulkDeleteMemberEditRequests,
      importBackupJson,
      resetAllData,
      getAuthHeaders: authHeaders,
      getMemberAuthHeaders: memberAuthHeaders,
      currentMemberAuth,
      memberUsingDefaultPassword,
      isCheckingMemberAuth,
      loginMember,
      logoutMember,
      changeMemberPassword,
      requestMemberPasswordReset,
      adminUpdateMemberCredentials,
      adminResetAllMemberPasswords,
      updateMemberShareUsername,
      fetchMemberInboxThreads,
      fetchMemberConversation,
      sendMemberDirectMessage,
      respondMemberDmRequest,
      pingMemberPresence,
      fetchMemberGroups,
      createMemberGroup,
      fetchMemberGroupMessages,
      sendMemberGroupMessage,
      manageMemberGroup,
      leaveMemberGroup,
      startMemberAudioCall,
      sendPublicMemberLetter,
      fetchMemberLetters,
      replyToMemberLetter,
      saveMemberLetterCardImage,
      markMemberLetterRead,
      deleteMemberLetter,
      openLiveChat,
    }),
    [
      state,
      isBootstrapping,
      isCheckingAuth,
      isCloudSynced,
      hasAdmins,
      currentAdmin,
      currentRole,
      currentDivision,
      schemaPending,
      staffAccounts,
      moderatorActivities,
      committeeChangeRequests,
      toasts,
      showToast,
      dismissToast,
      addMember,
      registerMemberBiodata,
      updateMember,
      updateMemberBloodGroup,
      deleteMember,
      addNotice,
      updateNotice,
      deleteNotice,
      addEvent,
      updateEvent,
      deleteEvent,
      toggleEventRsvp,
      addNews,
      updateNews,
      deleteNews,
      addCommittee,
      deleteCommittee,
      assignCommitteeMember,
      assignExternalCommitteeMember,
      bulkAssignCommitteeMembers,
      bulkAssignExternalCommitteeMembers,
      removeCommitteeMember,
      bulkRemoveCommitteeMembers,
      saveCommitteeOrder,
      permanentSaveCommittee,
      addNotification,
      updateNotification,
      markNotificationRead,
      markAllNotificationsRead,
      deleteNotification,
      recordContentViews,
      createPoll,
      togglePollStatus,
      deletePoll,
      votePoll,
      getPushStats,
      sendTestPush,
      updatePayment,
      updateSettings,
      submitContactMessage,
      deleteContactMessage,
      setupFirstAdmin,
      loginAdmin,
      logoutAdmin,
      changeAdminPassword,
      createAdminAccount,
      updateStaffDivision,
      deleteStaffAccount,
      refreshStaffAccounts,
      refreshCommitteeChangeRequests,
      approveCommitteeChangeRequest,
      rejectCommitteeChangeRequest,
      refreshModeratorActivities,
      restoreModeratorActivity,
      memberEditRequests,
      refreshMemberEditRequests,
      submitMemberEditRequest,
      approveMemberEditRequest,
      rejectMemberEditRequest,
      revertMemberEditRequest,
      bulkApproveMemberEditRequests,
      bulkDeleteMemberEditRequests,
      importBackupJson,
      resetAllData,
      authHeaders,
      memberAuthHeaders,
      currentMemberAuth,
      memberUsingDefaultPassword,
      isCheckingMemberAuth,
      loginMember,
      logoutMember,
      changeMemberPassword,
      requestMemberPasswordReset,
      adminUpdateMemberCredentials,
      adminResetAllMemberPasswords,
      updateMemberShareUsername,
      fetchMemberInboxThreads,
      fetchMemberConversation,
      sendMemberDirectMessage,
      respondMemberDmRequest,
      pingMemberPresence,
      fetchMemberGroups,
      createMemberGroup,
      fetchMemberGroupMessages,
      sendMemberGroupMessage,
      manageMemberGroup,
      leaveMemberGroup,
      startMemberAudioCall,
      sendPublicMemberLetter,
      fetchMemberLetters,
      replyToMemberLetter,
      saveMemberLetterCardImage,
      markMemberLetterRead,
      deleteMemberLetter,
      openLiveChat,
    ],
  );

  return <StoreContext.Provider value={contextValue}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreContextValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}
