import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  Committee,
  EventItem,
  Member,
  NoticeItem,
  NotificationItem,
  PaymentMethod,
  SiteSettings,
  StoreState,
  ToastMessage,
} from '../types';
import { INITIAL_STORE_STATE } from '../data/seed';
import { generateId, getTodayIso, hashPassword } from '../utils/bengali';

const STORAGE_KEY = 'cksb_store_v1';
const READ_NOTIFS_KEY = 'cksb_read_notifs_v1';
const RSVP_EVENTS_KEY = 'cksb_rsvp_events_v1';

interface StoreContextValue {
  state: StoreState;
  isBootstrapping: boolean;
  isCloudSynced: boolean;
  hasAdmins: boolean;
  currentAdmin: string | null;
  toasts: ToastMessage[];
  showToast: (text: string, kind?: ToastMessage['kind']) => void;
  dismissToast: (id: string) => void;

  // Members
  addMember: (data: Omit<Member, 'id' | 'memberNo' | 'joinedAt'>) => Promise<Member | null>;
  updateMember: (id: string, data: Partial<Omit<Member, 'id'>>) => Promise<boolean>;
  deleteMember: (id: string) => Promise<boolean>;

  // Notices
  addNotice: (data: Omit<NoticeItem, 'id'>) => Promise<boolean>;
  deleteNotice: (id: string) => Promise<boolean>;

  // Events
  addEvent: (data: Omit<EventItem, 'id' | 'rsvpCount'>) => Promise<boolean>;
  deleteEvent: (id: string) => Promise<boolean>;
  toggleEventRsvp: (id: string) => Promise<void>;

  // Committees
  addCommittee: (data: Omit<Committee, 'id' | 'assignments'>) => Promise<boolean>;
  deleteCommittee: (id: string) => Promise<boolean>;
  assignCommitteeMember: (committeeId: string, memberId: string, role: string) => Promise<boolean>;
  bulkAssignCommitteeMembers: (
    committeeId: string,
    items: { memberId: string; role: string }[],
  ) => Promise<boolean>;
  removeCommitteeMember: (committeeId: string, memberId: string) => Promise<boolean>;
  bulkRemoveCommitteeMembers: (committeeId: string, memberIds: string[]) => Promise<boolean>;

  // Notifications
  addNotification: (data: Omit<NotificationItem, 'id' | 'createdAt' | 'read'>) => Promise<boolean>;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  deleteNotification: (id: string) => Promise<boolean>;

  // Payments & Settings
  updatePayment: (payment: PaymentMethod) => Promise<boolean>;
  updateSettings: (partial: Partial<SiteSettings>) => Promise<boolean>;

  // Contact
  submitContactMessage: (name: string, email: string, message: string) => Promise<boolean>;
  deleteContactMessage: (id: string) => Promise<boolean>;

  // Admin auth (Bearer token stored strictly in React memory)
  setupFirstAdmin: (username: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  loginAdmin: (username: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  logoutAdmin: () => void;
  changeAdminPassword: (
    currentPassword: string,
    newPassword: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  createAdminAccount: (username: string, password: string) => Promise<{ ok: boolean; error?: string }>;

  importBackupJson: (rawJson: string) => Promise<{ ok: boolean; error?: string }>;
  resetAllData: () => void;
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
  notifications: [],
  payments: INITIAL_STORE_STATE.payments,
  contactMessages: [],
  admins: [],
  settings: INITIAL_STORE_STATE.settings,
  rsvpEventIds: [],
};

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<StoreState>(EMPTY_BOOT_STATE);
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [isCloudSynced, setIsCloudSynced] = useState(false);
  const [cloudHasAdmins, setCloudHasAdmins] = useState(false);
  const [currentAdmin, setCurrentAdmin] = useState<string | null>(null);
  // Keep admin session token strictly in memory (never in localStorage/sessionStorage)
  const adminTokenRef = useRef<string | null>(null);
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
        showToast('এডমিন সেশন শেষ হয়েছে — অনুগ্রহ করে পুনরায় লগইন করুন', 'error');
        return;
      }
      if (res.status === 413) {
        showToast('ফাইলটি অনেক বড় (সর্বোচ্চ ৩ MB PDF দিন)', 'error');
        return;
      }
      const body = await res.json().catch(() => ({}));
      showToast(body.error || fallbackMsg, 'error');
    },
    [showToast],
  );

  const refreshFromServer = useCallback(async () => {
    try {
      const res = await fetch('/api/bootstrap', {
        headers: adminTokenRef.current
          ? { Authorization: `Bearer ${adminTokenRef.current}` }
          : undefined,
      });
      if (!res.ok) {
        setState((prev) => (prev === EMPTY_BOOT_STATE ? loadInitialLocalState() : prev));
        return;
      }
      const body = await res.json();
      if (!body.configured || !body.data) {
        setIsCloudSynced(false);
        setState((prev) => (prev === EMPTY_BOOT_STATE ? loadInitialLocalState() : prev));
        return;
      }

      const readIds = new Set(loadStringArray(READ_NOTIFS_KEY));
      const rsvpIds = loadStringArray(RSVP_EVENTS_KEY);

      setIsCloudSynced(true);
      setCloudHasAdmins(Boolean(body.hasAdmins));
      setCurrentAdmin(body.currentAdmin || null);

      setState({
        members: body.data.members || [],
        committees: body.data.committees || [],
        events: body.data.events || [],
        notices: body.data.notices || [],
        notifications: (body.data.notifications || []).map((n: NotificationItem) => ({
          ...n,
          read: readIds.has(n.id),
        })),
        payments:
          body.data.payments && body.data.payments.length > 0
            ? body.data.payments
            : INITIAL_STORE_STATE.payments,
        contactMessages: body.data.contactMessages || [],
        admins: [],
        settings: {
          ...INITIAL_STORE_STATE.settings,
          ...(body.data.settings || {}),
        },
        rsvpEventIds: rsvpIds,
      });
    } catch {
      // Backend unavailable; remain in local fallback mode gracefully
      setState((prev) => (prev === EMPTY_BOOT_STATE ? loadInitialLocalState() : prev));
    } finally {
      setIsBootstrapping(false);
    }
  }, []);

  useEffect(() => {
    refreshFromServer();
  }, [refreshFromServer]);

  // Persist local state only when running in offline/local fallback mode (never overwrite during initial boot)
  useEffect(() => {
    if (isCloudSynced || isBootstrapping) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors gracefully
    }
  }, [state, isCloudSynced]);

  const addMember = useCallback(
    async (data: Omit<Member, 'id' | 'memberNo' | 'joinedAt'>): Promise<Member | null> => {
      if (isCloudSynced) {
        const res = await fetch('/api/members', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify(data),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !body.member) {
          showToast(body.error || 'বায়োডাটা জমা দিতে ত্রুটি হয়েছে', 'error');
          return null;
        }
        await refreshFromServer();
        return body.member as Member;
      }

      let created: Member = {
        ...data,
        id: generateId('mem'),
        memberNo: 'CKS-109',
        joinedAt: getTodayIso(),
      };
      setState((prev) => {
        const nextNo = getNextMemberNo(prev.members);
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
      return created;
    },
    [isCloudSynced, authHeaders, refreshFromServer, showToast],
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
      setState((prev) => ({
        ...prev,
        members: prev.members.map((m) => (m.id === id ? { ...m, ...data } : m)),
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError],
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
      const newNotice: NoticeItem = { ...data, id: generateId('not') };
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
            link: '/notices',
          },
          ...prev.notifications,
        ],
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
      const newEvent: EventItem = { ...data, id: generateId('evt'), rsvpCount: 1 };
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
            link: '/events',
          },
          ...prev.notifications,
        ],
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
        await refreshFromServer();
        return true;
      }
      setState((prev) => ({
        ...prev,
        committees: [...prev.committees, { ...data, id: generateId('com'), assignments: [] }],
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError],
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
        await refreshFromServer();
        return true;
      }
      setState((prev) => ({
        ...prev,
        committees: prev.committees.filter((c) => c.id !== id),
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError],
  );

  const assignCommitteeMember = useCallback(
    async (committeeId: string, memberId: string, role: string): Promise<boolean> => {
      if (isCloudSynced) {
        const res = await fetch(`/api/committees/${encodeURIComponent(committeeId)}/members`, {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({ memberId, role }),
        });
        if (!res.ok) {
          await reportAdminError(res, 'সদস্য যুক্ত করা যায়নি');
          return false;
        }
        await refreshFromServer();
        return true;
      }
      const cleanRole = role.trim() || 'সদস্য';
      setState((prev) => ({
        ...prev,
        committees: prev.committees.map((c) => {
          if (c.id !== committeeId) return c;
          const idx = c.assignments.findIndex((a) => a.memberId === memberId);
          const next =
            idx >= 0
              ? c.assignments.map((a, i) => (i === idx ? { memberId, role: cleanRole } : a))
              : [...c.assignments, { memberId, role: cleanRole }];
          return { ...c, assignments: next };
        }),
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError],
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
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError],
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
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError],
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
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError],
  );

  const addNotification = useCallback(
    async (data: Omit<NotificationItem, 'id' | 'createdAt' | 'read'>): Promise<boolean> => {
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
          { ...data, id: generateId('ntf'), createdAt: getTodayIso(), read: false },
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
        await refreshFromServer();
        return true;
      }
      setState((prev) => ({
        ...prev,
        settings: { ...prev.settings, ...partial },
      }));
      return true;
    },
    [isCloudSynced, authHeaders, refreshFromServer, reportAdminError],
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
          body: JSON.stringify({ username: cleanUser, password }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !body.token) {
          return { ok: false, error: body.error || 'এডমিন তৈরি করা যায়নি' };
        }
        adminTokenRef.current = body.token;
        setCurrentAdmin(body.username || cleanUser);
        setCloudHasAdmins(true);
        await refreshFromServer();
        return { ok: true };
      }

      const passwordHash = await hashPassword(password);
      setState((prev) => ({
        ...prev,
        admins: [
          ...prev.admins,
          { id: generateId('adm'), username: cleanUser, passwordHash, createdAt: getTodayIso() },
        ],
      }));
      setCurrentAdmin(cleanUser);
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
          body: JSON.stringify({ username: cleanUser, password }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !body.token) {
          return { ok: false, error: body.error || 'ব্যবহারকারীর নাম বা পাসওয়ার্ড ভুল' };
        }
        adminTokenRef.current = body.token;
        setCurrentAdmin(body.username || cleanUser);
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
      setCurrentAdmin(found.username);
      return { ok: true };
    },
    [isCloudSynced, state.admins, refreshFromServer],
  );

  const logoutAdmin = useCallback(() => {
    adminTokenRef.current = null;
    setCurrentAdmin(null);
    if (isCloudSynced) {
      fetch('/api/admin/logout', { method: 'POST' })
        .catch(() => undefined)
        .finally(() => {
          refreshFromServer();
        });
    }
  }, [isCloudSynced, refreshFromServer]);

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

  const createAdminAccount = useCallback(
    async (username: string, password: string) => {
      const cleanUser = username.trim();
      if (!cleanUser || !password) {
        return { ok: false, error: 'ইউজারনেম এবং পাসওয়ার্ড প্রয়োজন' };
      }
      if (isCloudSynced) {
        const res = await fetch('/api/admin/accounts', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({ username: cleanUser, password }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) return { ok: false, error: body.error || 'ত্রুটি হয়েছে' };
        return { ok: true };
      }

      if (state.admins.some((a) => a.username.toLowerCase() === cleanUser.toLowerCase())) {
        return { ok: false, error: 'এই ইউজারনেম ইতিমধ্যে বিদ্যমান' };
      }
      const passwordHash = await hashPassword(password);
      setState((prev) => ({
        ...prev,
        admins: [
          ...prev.admins,
          { id: generateId('adm'), username: cleanUser, passwordHash, createdAt: getTodayIso() },
        ],
      }));
      return { ok: true };
    },
    [isCloudSynced, authHeaders, state.admins],
  );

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

  const resetAllData = useCallback(() => {
    setState((prev) => ({
      ...INITIAL_STORE_STATE,
      admins: prev.admins,
    }));
  }, []);

  const hasAdmins = isCloudSynced ? cloudHasAdmins : state.admins.length > 0;

  return (
    <StoreContext.Provider
      value={{
        state,
        isBootstrapping,
        isCloudSynced,
        hasAdmins,
        currentAdmin,
        toasts,
        showToast,
        dismissToast,
        addMember,
        updateMember,
        deleteMember,
        addNotice,
        deleteNotice,
        addEvent,
        deleteEvent,
        toggleEventRsvp,
        addCommittee,
        deleteCommittee,
        assignCommitteeMember,
        bulkAssignCommitteeMembers,
        removeCommitteeMember,
        bulkRemoveCommitteeMembers,
        addNotification,
        markNotificationRead,
        markAllNotificationsRead,
        deleteNotification,
        updatePayment,
        updateSettings,
        submitContactMessage,
        deleteContactMessage,
        setupFirstAdmin,
        loginAdmin,
        logoutAdmin,
        changeAdminPassword,
        createAdminAccount,
        importBackupJson,
        resetAllData,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}

export function useStore(): StoreContextValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}
