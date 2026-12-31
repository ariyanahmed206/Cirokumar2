import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  AtSign,
  Award,
  BookOpen,
  Briefcase,
  Check,
  CheckCheck,
  CheckCircle2,
  Copy,
  Download,
  Droplets,
  Eye,
  EyeOff,
  Gift,
  Heart,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  LogOut,
  Mail,
  MailOpen,
  MapPin,
  MessageCircle,
  MessageSquare,
  Mic,
  Pencil,
  Phone,
  PhoneCall,
  PhoneMissed,
  PlayCircle,
  Printer,
  RefreshCw,
  Search,
  Send,
  Share2,
  ShieldCheck,
  Square,
  Trash2,
  Trophy,
  Upload,
  User,
  UserMinus,
  UserPlus,
  Users,
  UsersRound,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import {
  BLOOD_GROUPS,
  Member,
  MemberDirectMessage,
  MemberDmRequestStatus,
  MemberGroup,
  MemberGroupMessage,
  MemberInboxPartner,
  MemberInboxThread,
  MemberLetter,
} from '../types';
import { ResilientImage } from '../components/ResilientImage';
import { MemberAvatar } from '../components/MemberAvatar';
import { BangladeshLocationPicker } from '../components/BangladeshLocationPicker';
import { ShareModal } from '../components/ShareAndPreview';
import { VideoGuideModal } from '../components/VideoGuideModal';
import { CertificateModal } from '../components/CertificateModal';
import { formatBnDate, getInitials, readImageFile, toBnDigits } from '../utils/bengali';
import { hasEnglishLetters, translateEnglishToBengali } from '../utils/bnTransliterate';
import { preloadPhotocardAssets } from '../utils/photocardCache';
import { buildMemberLetterUrl, buildShareUrl } from '../utils/shareUrl';
import { getLetterDesignLabel, LetterPaperShowcase } from '../components/LetterStationery';
import {
  renderLetterCardOgDataUrl,
  renderLetterCardPngBlob,
} from '../utils/letterImageRenderer';
import { getNetworkQuality } from '../utils/networkAdaptive';

const DigitalIdCardModal = lazy(() =>
  import('../components/DigitalIdCardModal').then((m) => ({ default: m.DigitalIdCardModal })),
);

type DashboardSection = null | 'inbox' | 'letters' | 'invite' | 'username' | 'password' | 'blood';

interface MemberDashboardPageProps {
  navigate: (path: string) => void;
}

function formatBnTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function formatAudioClockBn(totalSec: number): string {
  const safe = Math.max(0, Math.round(totalSec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${toBnDigits(m)}:${toBnDigits(String(s).padStart(2, '0'))}`;
}

function formatPresenceStatus(partner?: { isOnline?: boolean; lastSeenAt?: string } | null): {
  isOnline: boolean;
  label: string;
} {
  if (!partner) return { isOnline: false, label: '' };
  if (partner.isOnline) {
    return { isOnline: true, label: 'সক্রিয় আছেন' };
  }
  if (!partner.lastSeenAt) {
    return { isOnline: false, label: '' };
  }
  const ts = new Date(partner.lastSeenAt).getTime();
  if (Number.isNaN(ts)) return { isOnline: false, label: '' };
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60_000));
  if (diffMin < 1) return { isOnline: false, label: 'কিছুক্ষণ আগে সক্রিয়' };
  if (diffMin < 60) return { isOnline: false, label: `${toBnDigits(diffMin)} মিনিট আগে সক্রিয়` };
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return { isOnline: false, label: `${toBnDigits(diffHr)} ঘণ্টা আগে সক্রিয়` };
  return { isOnline: false, label: `${formatBnDate(partner.lastSeenAt.slice(0, 10))} সক্রিয়` };
}

function formatCallDurationWordsBn(totalSec: number): string {
  const safe = Math.max(0, Math.round(totalSec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins > 0 && secs > 0) {
    return `${toBnDigits(mins)} মিনিট ${toBnDigits(secs)} সেকেন্ড`;
  }
  if (mins > 0) {
    return `${toBnDigits(mins)} মিনিট`;
  }
  return `${toBnDigits(secs)} সেকেন্ড`;
}

export function MemberDashboardPage({ navigate }: MemberDashboardPageProps) {
  const {
    state,
    currentMemberAuth,
    memberUsingDefaultPassword,
    isCheckingMemberAuth,
    logoutMember,
    changeMemberPassword,
    updateMemberBloodGroup,
    updateMemberShareUsername,
    submitMemberEditRequest,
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
    fetchMemberLetters,
    replyToMemberLetter,
    saveMemberLetterCardImage,
    markMemberLetterRead,
    deleteMemberLetter,
    getMemberAuthHeaders,
    openLiveChat,
    showToast,
  } = useStore();

  const [activeSection, setActiveSection] = useState<DashboardSection>(() => {
    try {
      const sec = new URLSearchParams(window.location.search).get('section');
      if (
        sec === 'inbox' ||
        sec === 'letters' ||
        sec === 'invite' ||
        sec === 'username' ||
        sec === 'password' ||
        sec === 'blood'
      ) {
        return sec;
      }
    } catch {
      // ignore invalid URL search
    }
    return null;
  });
  const [idCardOpen, setIdCardOpen] = useState(false);
  const [certificateOpen, setCertificateOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [submittingEdit, setSubmittingEdit] = useState(false);
  const [submittedNotice, setSubmittedNotice] = useState(false);

  // Share modal state (can share either profile or a specific letter + reply)
  const [shareModalData, setShareModalData] = useState<{
    title: string;
    summary?: string;
    url: string;
    previewImageUrl?: string;
    letter?: MemberLetter;
  } | null>(null);

  // Edit form fields
  const [eName, setEName] = useState('');
  const [eAge, setEAge] = useState('');
  const [eProfession, setEProfession] = useState('');
  const [eArea, setEArea] = useState('');
  const [eBloodGroup, setEBloodGroup] = useState('');
  const [eEducation, setEEducation] = useState('');
  const [ePhone, setEPhone] = useState('');
  const [eEmail, setEEmail] = useState('');
  const [eHobbies, setEHobbies] = useState('');
  const [eAbout, setEAbout] = useState('');
  const [ePhotoVisible, setEPhotoVisible] = useState(true);
  const [photoAction, setPhotoAction] = useState<'keep' | 'replace' | 'remove'>('keep');
  const [eNewPhotoUrl, setENewPhotoUrl] = useState<string | null>(null);
  const [eReason, setEReason] = useState('');
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  // Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMessage, setPwMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(
    null,
  );

  // Blood group quick update
  const [bloodGroup, setBloodGroup] = useState(currentMemberAuth?.bloodGroup || '');
  const [bgBusy, setBgBusy] = useState(false);

  // Share Username state
  const [usernameInput, setUsernameInput] = useState(currentMemberAuth?.username || '');
  const [usernameBusy, setUsernameBusy] = useState(false);
  const [usernameCopied, setUsernameCopied] = useState(false);

  // Inbox (Messenger-style Member-to-Member DM + Message Requests + Groups) state
  const [inboxThreads, setInboxThreads] = useState<MemberInboxThread[]>([]);
  const [inboxUnread, setInboxUnread] = useState(0);
  const [pendingRequestCount, setPendingRequestCount] = useState(0);
  const [inboxLoading, setInboxLoading] = useState(false);
  const [inboxSearch, setInboxSearch] = useState('');
  const [inboxTab, setInboxTab] = useState<'chats' | 'groups' | 'requests'>('chats');
  const [activePartner, setActivePartner] = useState<MemberInboxPartner | null>(null);
  const [conversationMessages, setConversationMessages] = useState<MemberDirectMessage[]>([]);
  const [conversationLoading, setConversationLoading] = useState(false);
  const [conversationState, setConversationState] = useState<{
    requestStatus: MemberDmRequestStatus;
    initiatorId?: string;
    recipientId?: string;
    canChat: boolean;
    canCall: boolean;
  }>({ requestStatus: 'none', canChat: true, canCall: false });
  const [requestActionBusy, setRequestActionBusy] = useState(false);
  const [dmText, setDmText] = useState('');
  const [dmSending, setDmSending] = useState(false);
  const [dmImageBusy, setDmImageBusy] = useState(false);
  const [previewImageModal, setPreviewImageModal] = useState<string | null>(null);
  const [presenceMap, setPresenceMap] = useState<
    Record<string, { isOnline: boolean; lastSeenAt?: string }>
  >({});

  // Voice recording shared state (DM & Group chat)
  const [recordingTarget, setRecordingTarget] = useState<null | 'dm' | 'group'>(null);
  const [recordingSec, setRecordingSec] = useState(0);
  const [voiceSending, setVoiceSending] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number | null>(null);
  const recordingDiscardRef = useRef(false);
  const recordingTargetRef = useRef<null | 'dm' | 'group'>(null);
  const recordingSecRef = useRef(0);
  const composerImageInputRef = useRef<HTMLInputElement | null>(null);

  // Messenger-Style Groups state
  const [groups, setGroups] = useState<MemberGroup[]>([]);
  const [groupsLoading, setGroupsLoading] = useState(false);
  const [activeGroup, setActiveGroup] = useState<MemberGroup | null>(null);
  const [groupMessages, setGroupMessages] = useState<MemberGroupMessage[]>([]);
  const [groupMsgsLoading, setGroupMsgsLoading] = useState(false);
  const [groupMsgText, setGroupMsgText] = useState('');
  const [groupMsgSending, setGroupMsgSending] = useState(false);
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupSearch, setNewGroupSearch] = useState('');
  const [newGroupSelectedIds, setNewGroupSelectedIds] = useState<string[]>([]);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [groupInfoOpen, setGroupInfoOpen] = useState(false);
  const [groupRenameInput, setGroupRenameInput] = useState('');
  const [groupAddMemberSearch, setGroupAddMemberSearch] = useState('');
  const [groupManageBusy, setGroupManageBusy] = useState(false);
  const [confirmLeaveGroup, setConfirmLeaveGroup] = useState(false);

  // Invite copy feedback state
  const [inviteCopied, setInviteCopied] = useState(false);

  const [micPermission, setMicPermission] = useState<
    'granted' | 'prompt' | 'denied' | 'unsupported' | 'unknown'
  >('unknown');
  const [micGrantBusy, setMicGrantBusy] = useState(false);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const groupChatScrollRef = useRef<HTMLDivElement | null>(null);

  // Letters ("চিঠি ও উত্তর") state
  const [letters, setLetters] = useState<MemberLetter[]>([]);
  const [lettersUnread, setLettersUnread] = useState(0);
  const [lettersLoading, setLettersLoading] = useState(false);
  const [selectedLetterId, setSelectedLetterId] = useState<string | null>(null);
  const [letterLinkCopied, setLetterLinkCopied] = useState(false);
  const [letterImageBusy, setLetterImageBusy] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [editingReplyId, setEditingReplyId] = useState<string | null>(null);
  const [replyBusyId, setReplyBusyId] = useState<string | null>(null);
  const [confirmDeleteLetterId, setConfirmDeleteLetterId] = useState<string | null>(null);
  const [deletingLetterId, setDeletingLetterId] = useState<string | null>(null);
  const [editGuideOpen, setEditGuideOpen] = useState(false);

  useEffect(() => {
    setBloodGroup(currentMemberAuth?.bloodGroup || '');
    setUsernameInput(currentMemberAuth?.username || '');
  }, [currentMemberAuth?.bloodGroup, currentMemberAuth?.username]);

  useEffect(() => {
    if (currentMemberAuth) {
      preloadPhotocardAssets(currentMemberAuth);
      try {
        if (sessionStorage.getItem('cksb_show_edit_guide') === '1') {
          sessionStorage.removeItem('cksb_show_edit_guide');
          setEditGuideOpen(true);
        }
      } catch {
        // ignore storage errors
      }
    }
  }, [currentMemberAuth]);

  const loadInboxSummary = useCallback(
    async (silent = false) => {
      if (!currentMemberAuth) return;
      if (!silent) setInboxLoading(true);
      try {
        const res = await fetchMemberInboxThreads();
        if (res.ok) {
          setInboxThreads(res.threads);
          setInboxUnread(res.totalUnread);
          setPendingRequestCount(res.pendingRequestCount);
        }
      } finally {
        if (!silent) setInboxLoading(false);
      }
    },
    [currentMemberAuth, fetchMemberInboxThreads],
  );

  const loadGroupsSummary = useCallback(
    async (silent = false) => {
      if (!currentMemberAuth) return;
      if (!silent) setGroupsLoading(true);
      try {
        const res = await fetchMemberGroups();
        if (res.ok) {
          setGroups(res.groups);
          setActiveGroup((prev) =>
            prev ? res.groups.find((g) => g.id === prev.id) || prev : null,
          );
        }
      } finally {
        if (!silent) setGroupsLoading(false);
      }
    },
    [currentMemberAuth, fetchMemberGroups],
  );

  const loadLettersSummary = useCallback(
    async (silent = false) => {
      if (!currentMemberAuth) return;
      if (!silent) setLettersLoading(true);
      try {
        const res = await fetchMemberLetters();
        if (res.ok) {
          setLetters(res.letters);
          setLettersUnread(res.unreadCount);
        }
      } finally {
        if (!silent) setLettersLoading(false);
      }
    },
    [currentMemberAuth, fetchMemberLetters],
  );

  // Initial load & adaptive background refresh for inbox/groups/letters badges
  useEffect(() => {
    if (!currentMemberAuth) return;
    void loadInboxSummary();
    void loadGroupsSummary();
    void loadLettersSummary();
    let lastSlowPollAt = Date.now();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      const quality = getNetworkQuality();
      if (quality === 'offline') return;
      if (quality === 'slow' && Date.now() - lastSlowPollAt < 600_000) return;
      lastSlowPollAt = Date.now();
      void loadInboxSummary(true);
      void loadGroupsSummary(true);
      void loadLettersSummary(true);
    }, 480_000);
    const onFocusRefresh = () => {
      if (document.visibilityState !== 'visible') return;
      if (getNetworkQuality() === 'offline') return;
      if (Date.now() - lastSlowPollAt < 120_000) return;
      lastSlowPollAt = Date.now();
      void loadInboxSummary(true);
      void loadGroupsSummary(true);
      void loadLettersSummary(true);
    };
    const onSyncRevChanged = () => {
      if (getNetworkQuality() === 'offline') return;
      void loadInboxSummary(true);
      void loadGroupsSummary(true);
      void loadLettersSummary(true);
    };
    window.addEventListener('cksb:sync-rev-changed', onSyncRevChanged);
    window.addEventListener('focus', onFocusRefresh);
    document.addEventListener('visibilitychange', onFocusRefresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('cksb:sync-rev-changed', onSyncRevChanged);
      window.removeEventListener('focus', onFocusRefresh);
      document.removeEventListener('visibilitychange', onFocusRefresh);
    };
  }, [currentMemberAuth, loadInboxSummary, loadGroupsSummary, loadLettersSummary]);

  const openPartnerConversation = useCallback(
    async (partner: MemberInboxPartner, silent = false) => {
      setActiveGroup(null);
      setActivePartner(partner);
      if (!silent) {
        setConversationLoading(true);
        const existingThread = inboxThreads.find((t) => t.partner.id === partner.id);
        if (existingThread) {
          setConversationState({
            requestStatus: existingThread.requestStatus,
            initiatorId: existingThread.initiatorId,
            recipientId: existingThread.recipientId,
            canChat: existingThread.canChat,
            canCall: existingThread.canCall,
          });
        } else {
          setConversationState({ requestStatus: 'none', canChat: true, canCall: false });
        }
      }
      try {
        const res = await fetchMemberConversation(partner.id);
        if (res.ok) {
          if (res.partner) setActivePartner(res.partner);
          setConversationMessages((prev) => {
            const pendingLocal = prev.filter(
              (m) => m.localStatus === 'sending' || m.localStatus === 'failed',
            );
            if (pendingLocal.length === 0) return res.messages;
            const serverIds = new Set(res.messages.map((m) => m.id));
            const remainingLocal = pendingLocal.filter((m) => !serverIds.has(m.id));
            return [...res.messages, ...remainingLocal];
          });
          setConversationState({
            requestStatus: res.requestStatus || 'none',
            initiatorId: res.initiatorId,
            recipientId: res.recipientId,
            canChat: res.canChat ?? true,
            canCall: res.canCall ?? false,
          });
          void loadInboxSummary(true);
        } else if (!silent && res.error) {
          showToast(res.error, 'error');
        }
      } finally {
        if (!silent) setConversationLoading(false);
      }
    },
    [fetchMemberConversation, inboxThreads, loadInboxSummary, showToast],
  );

  const openGroupConversation = useCallback(
    async (group: MemberGroup, silent = false) => {
      setActivePartner(null);
      setActiveGroup(group);
      setGroupRenameInput(group.name);
      setConfirmLeaveGroup(false);
      if (!silent) setGroupMsgsLoading(true);
      try {
        const res = await fetchMemberGroupMessages(group.id);
        if (res.ok) {
          if (res.group) {
            setActiveGroup(res.group);
            setGroups((prev) =>
              prev.map((g) => (g.id === res.group!.id ? res.group! : g)),
            );
          }
          setGroupMessages((prev) => {
            const pendingLocal = prev.filter(
              (m) => m.localStatus === 'sending' || m.localStatus === 'failed',
            );
            if (pendingLocal.length === 0) return res.messages;
            const serverIds = new Set(res.messages.map((m) => m.id));
            const remainingLocal = pendingLocal.filter((m) => !serverIds.has(m.id));
            return [...res.messages, ...remainingLocal];
          });
        } else if (!silent && res.error) {
          showToast(res.error, 'error');
        }
      } finally {
        if (!silent) setGroupMsgsLoading(false);
      }
    },
    [fetchMemberGroupMessages, showToast],
  );

  // Poll active conversation only when WS is disconnected (saves D1 queries when live WS is active)
  useEffect(() => {
    if (activeSection !== 'inbox' || !activePartner) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      if (getNetworkQuality() === 'offline') return;
      if ((window as unknown as Record<string, boolean>).__cksbMemberWsConnected) return;
      void openPartnerConversation(activePartner, true);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [activeSection, activePartner, openPartnerConversation]);

  // Poll active group conversation only when WS is disconnected (saves D1 queries when live WS is active)
  useEffect(() => {
    if (activeSection !== 'inbox' || !activeGroup) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      if (getNetworkQuality() === 'offline') return;
      if ((window as unknown as Record<string, boolean>).__cksbMemberWsConnected) return;
      void openGroupConversation(activeGroup, true);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [activeSection, activeGroup, openGroupConversation]);

  // Live online presence ping while Inbox is open
  useEffect(() => {
    if (!currentMemberAuth || activeSection !== 'inbox') return;
    const collectIds = () => {
      const idSet = new Set<string>();
      for (const t of inboxThreads) idSet.add(t.partner.id);
      if (activePartner) idSet.add(activePartner.id);
      if (activeGroup) {
        for (const mid of activeGroup.memberIds) idSet.add(mid);
      }
      return Array.from(idSet).slice(0, 120);
    };

    const runPing = async () => {
      const ids = collectIds();
      const map = await pingMemberPresence(ids);
      if (Object.keys(map).length > 0) {
        setPresenceMap((prev) => ({ ...prev, ...map }));
      }
    };
    void runPing();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void runPing();
    }, 300_000);
    return () => window.clearInterval(timer);
  }, [
    currentMemberAuth,
    activeSection,
    inboxThreads,
    activePartner,
    activeGroup,
    pingMemberPresence,
  ]);

  // Real-time WebSocket updates for Inbox DMs, Message Requests, and Group Chats
  useEffect(() => {
    if (!currentMemberAuth) return;
    const handleWsEvent = (evt: Event) => {
      const detail = (evt as CustomEvent<{ event?: string; payload?: Record<string, any> }>).detail;
      if (!detail?.event) return;
      if (detail.event === 'dm:message') {
        void loadInboxSummary(true);
        const msg = detail.payload?.message as MemberDirectMessage | undefined;
        const wsPartnerId = String(detail.payload?.partnerId || '');
        if (activePartner && wsPartnerId === activePartner.id && msg) {
          setConversationMessages((prev) =>
            prev.some((m) => m.id === msg.id) ? prev : [...prev, msg],
          );
          if (activeSection === 'inbox' && msg.fromMemberId === activePartner.id) {
            void openPartnerConversation(activePartner, true);
          }
        }
      } else if (detail.event === 'dm:read') {
        const wsPartnerId = String(detail.payload?.partnerId || '');
        const readAt = String(detail.payload?.readAt || new Date().toISOString());
        const messageIds = Array.isArray(detail.payload?.messageIds)
          ? new Set((detail.payload.messageIds as unknown[]).map(String))
          : null;
        if (activePartner && wsPartnerId === activePartner.id) {
          setConversationMessages((prev) =>
            prev.map((m) => {
              if (m.fromMemberId !== currentMemberAuth.id || m.readAt || m.localStatus) return m;
              if (messageIds && !messageIds.has(m.id)) return m;
              return { ...m, readAt };
            }),
          );
        }
      } else if (detail.event === 'dm:request-updated') {
        void loadInboxSummary(true);
        const wsPartnerId = String(detail.payload?.partnerId || '');
        const nextStatus = detail.payload?.requestStatus as MemberDmRequestStatus | undefined;
        if (activePartner && wsPartnerId === activePartner.id && nextStatus) {
          setConversationState((prev) => ({
            ...prev,
            requestStatus: nextStatus,
            canChat: nextStatus === 'accepted',
            canCall: nextStatus === 'accepted',
          }));
        }
      } else if (detail.event === 'group:message') {
        const wsGroupId = String(detail.payload?.groupId || '');
        const msg = detail.payload?.message as MemberGroupMessage | undefined;
        void loadGroupsSummary(true);
        if (activeGroup && wsGroupId === activeGroup.id && msg) {
          setGroupMessages((prev) =>
            prev.some((m) => m.id === msg.id) ? prev : [...prev, msg],
          );
          if (activeSection === 'inbox' && msg.fromMemberId !== currentMemberAuth.id) {
            void openGroupConversation(activeGroup, true);
          }
        }
      } else if (detail.event === 'group:updated') {
        void loadGroupsSummary(true);
        const updatedGroup = detail.payload?.group as MemberGroup | undefined;
        const removed = Boolean(detail.payload?.removed);
        if (updatedGroup && activeGroup?.id === updatedGroup.id) {
          if (removed) {
            setActiveGroup(null);
            setGroupMessages([]);
            setGroupInfoOpen(false);
            showToast('আপনাকে এই গ্রুপ থেকে সরানো হয়েছে', 'info');
          } else {
            setActiveGroup(updatedGroup);
          }
        }
      }
    };
    window.addEventListener('cksb:member-ws', handleWsEvent);
    return () => window.removeEventListener('cksb:member-ws', handleWsEvent);
  }, [
    currentMemberAuth,
    activeSection,
    activePartner,
    activeGroup,
    loadInboxSummary,
    loadGroupsSummary,
    openPartnerConversation,
    openGroupConversation,
    showToast,
  ]);

  // Refresh active thread immediately when a call ends/misses on either side
  useEffect(() => {
    const onDmRefresh = () => {
      void loadInboxSummary(true);
      if (activeSection === 'inbox' && activePartner) {
        void openPartnerConversation(activePartner, true);
      }
    };
    window.addEventListener('cksb:dm-refresh-request', onDmRefresh);
    return () => window.removeEventListener('cksb:dm-refresh-request', onDmRefresh);
  }, [activeSection, activePartner, loadInboxSummary, openPartnerConversation]);

  // Monitor microphone permission state so users can pre-authorize once (bypassing Android Bubble overlay blocks during calls)
  useEffect(() => {
    let cancelled = false;
    let statusObj: PermissionStatus | null = null;

    const refreshMicState = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        if (!cancelled) setMicPermission('unsupported');
        return;
      }
      if (!navigator.permissions?.query) {
        if (!cancelled) setMicPermission('prompt');
        return;
      }
      try {
        const res = await navigator.permissions.query({ name: 'microphone' as PermissionName });
        if (cancelled) return;
        statusObj = res;
        setMicPermission(res.state);
        res.onchange = () => {
          if (!cancelled) setMicPermission(res.state);
        };
      } catch {
        if (!cancelled) setMicPermission('prompt');
      }
    };

    void refreshMicState();
    const onUpdated = () => setMicPermission('granted');
    window.addEventListener('cksb:mic-permission-updated', onUpdated);
    return () => {
      cancelled = true;
      if (statusObj) statusObj.onchange = null;
      window.removeEventListener('cksb:mic-permission-updated', onUpdated);
    };
  }, []);

  const handlePreGrantMicPermission = async () => {
    if (micGrantBusy) return;
    setMicGrantBusy(true);
    try {
      if (typeof window !== 'undefined' && typeof window.focus === 'function') {
        window.focus();
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      setMicPermission('granted');
      window.dispatchEvent(new CustomEvent('cksb:mic-permission-updated'));
      showToast('মাইক্রোফোন অনুমতি সংরক্ষিত হয়েছে — এখন ভয়েস মেসেজ পাঠাতে পারবেন!');
    } catch {
      setMicPermission('denied');
      showToast(
        'ফ্লোটিং চ্যাট হেড বা বাবল থাকলে অ্যান্ড্রয়েড Allow বাটন আটকে দেয় — বাবলটি পাশে সরিয়ে আবার “মাইক অনুমতি দিন” চাপুন',
        'error',
      );
    } finally {
      setMicGrantBusy(false);
    }
  };

  // Auto-scroll conversation panes to newest message
  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [conversationMessages.length, activePartner?.id]);

  useEffect(() => {
    if (groupChatScrollRef.current) {
      groupChatScrollRef.current.scrollTop = groupChatScrollRef.current.scrollHeight;
    }
  }, [groupMessages.length, activeGroup?.id]);

  // Cleanup active voice recording stream on unmount
  useEffect(() => {
    return () => {
      if (recordingTimerRef.current) window.clearInterval(recordingTimerRef.current);
      if (mediaStreamRef.current) {
        for (const tr of mediaStreamRef.current.getTracks()) {
          try {
            tr.stop();
          } catch {
            // ignore
          }
        }
      }
    };
  }, []);

  // Split Inbox threads into Connected Chats ("চ্যাটসমূহ") vs Message Requests ("মেসেজ রিকোয়েস্ট")
  const { chatThreads, requestThreads } = useMemo(() => {
    const chats: MemberInboxThread[] = [];
    const requests: MemberInboxThread[] = [];
    for (const t of inboxThreads) {
      if (t.requestStatus === 'accepted' || t.requestStatus === 'none') {
        chats.push(t);
      } else {
        requests.push(t);
      }
    }
    const meId = currentMemberAuth?.id;
    requests.sort((a, b) => {
      const aIncoming = a.requestStatus === 'pending' && a.recipientId === meId ? 0 : 1;
      const bIncoming = b.requestStatus === 'pending' && b.recipientId === meId ? 0 : 1;
      if (aIncoming !== bIncoming) return aIncoming - bIncoming;
      return new Date(b.lastCreatedAt).getTime() - new Date(a.lastCreatedAt).getTime();
    });
    return { chatThreads: chats, requestThreads: requests };
  }, [inboxThreads, currentMemberAuth?.id]);

  // Member search inside Inbox
  const inboxSearchResults = useMemo(() => {
    const q = inboxSearch.trim().toLowerCase();
    if (!q || !currentMemberAuth) return [];
    return state.members
      .filter((m) => {
        if (m.id === currentMemberAuth.id) return false;
        return (
          (m.name || '').toLowerCase().includes(q) ||
          (m.memberNo || '').toLowerCase().includes(q) ||
          (m.area || '').toLowerCase().includes(q) ||
          (m.username && m.username.toLowerCase().includes(q.replace(/^@+/, '')))
        );
      })
      .slice(0, 12);
  }, [inboxSearch, state.members, currentMemberAuth]);

  const memberLetterUrl = currentMemberAuth ? buildMemberLetterUrl(currentMemberAuth) : '';

  const syncLetterOgImage = useCallback(
    async (letter: MemberLetter): Promise<string | null> => {
      if (!memberLetterUrl) return null;
      try {
        const dataUrl = await renderLetterCardOgDataUrl(letter, memberLetterUrl);
        await saveMemberLetterCardImage(letter.id, dataUrl);
        return dataUrl;
      } catch {
        return null;
      }
    },
    [memberLetterUrl, saveMemberLetterCardImage],
  );

  if (isCheckingMemberAuth) {
    return (
      <section className="py-20 bg-slate-50/70 min-h-[75vh] flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-blue-700 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm text-slate-600">সদস্য ড্যাশবোর্ড লোড হচ্ছে...</p>
        </div>
      </section>
    );
  }

  if (!currentMemberAuth) {
    return (
      <section className="py-16 bg-slate-50/70 min-h-[75vh] flex items-center">
        <div className="max-w-md w-full mx-auto px-4">
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center space-y-4 shadow-xs">
            <div className="w-12 h-12 rounded-full bg-blue-50 text-blue-700 flex items-center justify-center mx-auto">
              <User className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-bold text-slate-900">সদস্য লগইন প্রয়োজন</h1>
            <p className="text-sm text-slate-600">
              সদস্য ড্যাশবোর্ড দেখতে ও মেসেজ বা চিঠি আদান-প্রদান করতে আপনার সদস্য নম্বর ও পাসওয়ার্ড দিয়ে লগইন করুন।
            </p>
            <button
              type="button"
              onClick={() => navigate('/member/login')}
              className="w-full py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
            >
              সদস্য লগইন পাতায় যান
            </button>
          </div>
        </div>
      </section>
    );
  }

  const member = currentMemberAuth;
  const memberShareUrl = buildShareUrl(`/member/${member.username || member.id}`);

  const memberCommittees = state.committees
    .map((c) => {
      const found = c.assignments.find((a) => a.memberId === member.id);
      return found ? { committeeId: c.id, committeeName: c.name, role: found.role } : null;
    })
    .filter(
      (item): item is { committeeId: string; committeeName: string; role: string } =>
        item !== null,
    );

  const openEditModal = () => {
    setEName(member.name);
    setEAge(String(member.age));
    setEProfession(member.profession);
    setEArea(member.area);
    setEBloodGroup(member.bloodGroup || '');
    setEEducation(member.education || '');
    setEPhone(member.phone || '');
    setEEmail(member.email || '');
    setEHobbies(member.hobbies || '');
    setEAbout(member.about || '');
    setEPhotoVisible(member.photoVisible);
    setPhotoAction('keep');
    setENewPhotoUrl(null);
    setEReason('');
    setEditOpen(true);
  };

  const handlePhotoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (photoInputRef.current) photoInputRef.current.value = '';
    if (!file) return;
    const res = await readImageFile(file, {
      preserveOriginal: true,
    });
    if (!res.ok) {
      showToast(res.error || 'ছবি পড়া যায়নি', 'error');
      return;
    }
    setENewPhotoUrl(res.dataUrl);
    setPhotoAction('replace');
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ageNum = Number(eAge);
    if (
      !eName.trim() ||
      !eProfession.trim() ||
      !eArea.trim() ||
      !Number.isInteger(ageNum) ||
      ageNum < 16 ||
      ageNum > 100
    ) {
      showToast('অনুগ্রহ করে নাম, সঠিক বয়স (১৬–১০০), পেশা ও এলাকা পূরণ করুন', 'error');
      return;
    }

    const payload: {
      memberId: string;
      name?: string;
      age?: number;
      profession?: string;
      area?: string;
      bloodGroup?: string | null;
      education?: string | null;
      phone?: string | null;
      email?: string | null;
      hobbies?: string | null;
      about?: string | null;
      photoUrl?: string | null;
      photoVisible?: boolean;
      reason?: string;
    } = {
      memberId: member.id,
      reason: eReason.trim() || undefined,
    };

    const finalName = hasEnglishLetters(eName)
      ? translateEnglishToBengali(eName, 'name').trim()
      : eName.trim();
    const finalArea = hasEnglishLetters(eArea)
      ? translateEnglishToBengali(eArea, 'location').trim()
      : eArea.trim();

    if (finalName !== member.name) payload.name = finalName;
    if (ageNum !== member.age) payload.age = ageNum;
    if (eProfession.trim() !== member.profession) payload.profession = eProfession.trim();
    if (finalArea !== member.area) payload.area = finalArea;
    if ((eBloodGroup || null) !== (member.bloodGroup || null)) {
      payload.bloodGroup = eBloodGroup || null;
    }
    if ((eEducation.trim() || null) !== (member.education || null)) {
      payload.education = eEducation.trim() || null;
    }
    if ((ePhone.trim() || null) !== (member.phone || null)) {
      payload.phone = ePhone.trim() || null;
    }
    if ((eEmail.trim() || null) !== (member.email || null)) {
      payload.email = eEmail.trim() || null;
    }
    if ((eHobbies.trim() || null) !== (member.hobbies || null)) {
      payload.hobbies = eHobbies.trim() || null;
    }
    if ((eAbout.trim() || null) !== (member.about || null)) {
      payload.about = eAbout.trim() || null;
    }
    if (photoAction === 'replace' && eNewPhotoUrl) {
      payload.photoUrl = eNewPhotoUrl;
    } else if (photoAction === 'remove' && member.photoUrl) {
      payload.photoUrl = null;
    }

    const changeKeys = Object.keys(payload).filter((k) => k !== 'memberId' && k !== 'reason');
    if (changeKeys.length === 0) {
      showToast('কোনো তথ্য বা ছবি পরিবর্তন করা হয়নি', 'info');
      return;
    }

    setSubmittingEdit(true);
    try {
      const res = await submitMemberEditRequest(payload);
      if (!res.ok) {
        showToast(res.error || 'সংশোধন আবেদন পাঠানো যায়নি', 'error');
        return;
      }
      setEditOpen(false);
      setSubmittedNotice(true);
      showToast('আপনার তথ্য ও ছবি স্বয়ংক্রিয়ভাবে আপডেট হয়েছে');
    } finally {
      setSubmittingEdit(false);
    }
  };

  const previewPhotoSrc =
    photoAction === 'remove'
      ? undefined
      : photoAction === 'replace' && eNewPhotoUrl
        ? eNewPhotoUrl
      : member.photoUrl || undefined;

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMessage(null);
    if (!currentPassword.trim() || !newPassword.trim()) {
      setPwMessage({ kind: 'error', text: 'বর্তমান ও নতুন পাসওয়ার্ড উভয়ই লিখুন' });
      return;
    }
    if (newPassword.trim().length < 4) {
      setPwMessage({ kind: 'error', text: 'নতুন পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে' });
      return;
    }
    if (newPassword.trim() !== confirmPassword.trim()) {
      setPwMessage({ kind: 'error', text: 'নতুন পাসওয়ার্ড ও নিশ্চিত পাসওয়ার্ড মিলছে না' });
      return;
    }
    setPwBusy(true);
    try {
      const res = await changeMemberPassword(currentPassword, newPassword);
      if (!res.ok) {
        setPwMessage({ kind: 'error', text: res.error || 'পাসওয়ার্ড পরিবর্তন করা যায়নি' });
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwMessage({
        kind: 'success',
        text: 'আপনার পাসওয়ার্ড সফলভাবে পরিবর্তন করা হয়েছে!',
      });
      showToast('পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে');
    } finally {
      setPwBusy(false);
    }
  };

  const handleBloodSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bloodGroup) {
      showToast('অনুগ্রহ করে রক্তের গ্রুপ নির্বাচন করুন', 'error');
      return;
    }
    setBgBusy(true);
    try {
      const res = await updateMemberBloodGroup(member.id, bloodGroup);
      if (res.ok) {
        showToast('রক্তের গ্রুপ সফলভাবে সংরক্ষিত হয়েছে');
      }
    } finally {
      setBgBusy(false);
    }
  };

  const handleUsernameSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setUsernameBusy(true);
    try {
      const cleaned = usernameInput.trim().replace(/^@+/, '').toLowerCase();
      const res = await updateMemberShareUsername(cleaned || null);
      if (!res.ok) {
        showToast(res.error || 'ইউজারনেম সেট করা যায়নি', 'error');
        return;
      }
      setUsernameInput(res.username || '');
      showToast(
        res.username
          ? `শেয়ার ইউজারনেম @${res.username} সফলভাবে সেট হয়েছে!`
          : 'শেয়ার ইউজারনেম মুছে ফেলা হয়েছে',
      );
    } finally {
      setUsernameBusy(false);
    }
  };

  const dispatchOptimisticDm = async (
    partnerId: string,
    text: string,
    existingTempId?: string,
    media?: {
      kind?: 'text' | 'image' | 'voice';
      imageUrl?: string;
      audioUrl?: string;
      audioDurationSec?: number;
    },
  ) => {
    const tempId =
      existingTempId || `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const partnerObj =
      activePartner && activePartner.id === partnerId ? activePartner : null;
    const msgKind = media?.kind || 'text';
    const optimisticMsg: MemberDirectMessage = {
      id: tempId,
      threadKey: [member.id, partnerId].sort().join('__'),
      fromMemberId: member.id,
      fromMemberNo: member.memberNo,
      fromName: member.name,
      toMemberId: partnerId,
      toMemberNo: partnerObj?.memberNo || '',
      toName: partnerObj?.name || '',
      text:
        text ||
        (msgKind === 'image' ? '📷 ছবি পাঠিয়েছেন' : msgKind === 'voice' ? '🎤 ভয়েস মেসেজ' : ''),
      kind: msgKind,
      ...(media?.imageUrl ? { imageUrl: media.imageUrl } : {}),
      ...(media?.audioUrl ? { audioUrl: media.audioUrl } : {}),
      ...(media?.audioDurationSec !== undefined
        ? { audioDurationSec: media.audioDurationSec }
        : {}),
      createdAt: new Date().toISOString(),
      readAt: null,
      localStatus: 'sending',
    };
    setConversationMessages((prev) =>
      existingTempId
        ? prev.map((m) => (m.id === existingTempId ? optimisticMsg : m))
        : [...prev, optimisticMsg],
    );
    setDmSending(true);
    try {
      const res = await sendMemberDirectMessage(partnerId, text, media);
      if (!res.ok || !res.message) {
        setConversationMessages((prev) =>
          prev.map((m) => (m.id === tempId ? { ...m, localStatus: 'failed' } : m)),
        );
        showToast(res.error || 'মেসেজ পাঠানো যায়নি', 'error');
        return;
      }
      const savedMsg = res.message;
      setConversationMessages((prev) => {
        const alreadyReal = prev.some((m) => m.id === savedMsg.id);
        if (alreadyReal) return prev.filter((m) => m.id !== tempId);
        return prev.map((m) => (m.id === tempId ? savedMsg : m));
      });
      if (res.requestStatus) {
        setConversationState({
          requestStatus: res.requestStatus,
          initiatorId: res.initiatorId,
          recipientId: res.recipientId,
          canChat: res.canChat ?? true,
          canCall: res.canCall ?? false,
        });
      }
      void loadInboxSummary(true);
    } finally {
      setDmSending(false);
    }
  };

  const dispatchOptimisticGroupMessage = async (
    groupId: string,
    payload: {
      kind?: 'text' | 'image' | 'voice';
      text?: string;
      imageUrl?: string;
      audioUrl?: string;
      audioDurationSec?: number;
    },
    existingTempId?: string,
  ) => {
    const tempId =
      existingTempId || `tmpg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const msgKind = payload.kind || 'text';
    const optimisticMsg: MemberGroupMessage = {
      id: tempId,
      groupId,
      fromMemberId: member.id,
      fromMemberNo: member.memberNo,
      fromName: member.name,
      fromPhotoUrl: member.photoUrl,
      text:
        payload.text ||
        (msgKind === 'image' ? '📷 ছবি পাঠিয়েছেন' : msgKind === 'voice' ? '🎤 ভয়েস মেসেজ' : ''),
      kind: msgKind,
      ...(payload.imageUrl ? { imageUrl: payload.imageUrl } : {}),
      ...(payload.audioUrl ? { audioUrl: payload.audioUrl } : {}),
      ...(payload.audioDurationSec !== undefined
        ? { audioDurationSec: payload.audioDurationSec }
        : {}),
      createdAt: new Date().toISOString(),
      localStatus: 'sending',
    };
    setGroupMessages((prev) =>
      existingTempId
        ? prev.map((m) => (m.id === existingTempId ? optimisticMsg : m))
        : [...prev, optimisticMsg],
    );
    setGroupMsgSending(true);
    try {
      const res = await sendMemberGroupMessage(groupId, payload);
      if (!res.ok || !res.message) {
        setGroupMessages((prev) =>
          prev.map((m) => (m.id === tempId ? { ...m, localStatus: 'failed' } : m)),
        );
        showToast(res.error || 'গ্রুপ মেসেজ পাঠানো যায়নি', 'error');
        return;
      }
      const saved = res.message;
      setGroupMessages((prev) => {
        const alreadyReal = prev.some((m) => m.id === saved.id);
        if (alreadyReal) return prev.filter((m) => m.id !== tempId);
        return prev.map((m) => (m.id === tempId ? saved : m));
      });
      void loadGroupsSummary(true);
    } finally {
      setGroupMsgSending(false);
    }
  };

  const handleSendDm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePartner) return;
    const text = dmText.trim();
    if (!text) return;
    setDmText('');
    void dispatchOptimisticDm(activePartner.id, text);
  };

  const handleSendGroupMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroup) return;
    const text = groupMsgText.trim();
    if (!text) return;
    setGroupMsgText('');
    void dispatchOptimisticGroupMessage(activeGroup.id, { kind: 'text', text });
  };

  const handleComposerImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (composerImageInputRef.current) composerImageInputRef.current.value = '';
    if (!file) return;
    setDmImageBusy(true);
    try {
      const res = await readImageFile(file, {
        preserveOriginal: true,
      });
      if (!res.ok) {
        showToast(res.error || 'ছবি পড়া যায়নি', 'error');
        return;
      }
      if (activeGroup) {
        const caption = groupMsgText.trim();
        if (caption) setGroupMsgText('');
        await dispatchOptimisticGroupMessage(activeGroup.id, {
          kind: 'image',
          text: caption,
          imageUrl: res.dataUrl,
        });
      } else if (activePartner) {
        const caption = dmText.trim();
        if (caption) setDmText('');
        await dispatchOptimisticDm(activePartner.id, caption, undefined, {
          kind: 'image',
          imageUrl: res.dataUrl,
        });
      }
    } finally {
      setDmImageBusy(false);
    }
  };

  const cleanupVoiceStreams = () => {
    if (recordingTimerRef.current) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const tr of mediaStreamRef.current.getTracks()) {
        try {
          tr.stop();
        } catch {
          // ignore
        }
      }
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
  };

  const cancelVoiceRecording = () => {
    recordingDiscardRef.current = true;
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        // ignore
      }
    } else {
      cleanupVoiceStreams();
    }
    audioChunksRef.current = [];
    setRecordingTarget(null);
    recordingTargetRef.current = null;
    setRecordingSec(0);
    recordingSecRef.current = 0;
  };

  const finishAndSendVoiceRecording = () => {
    recordingDiscardRef.current = false;
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        cleanupVoiceStreams();
      }
    }
  };

  const startVoiceRecording = async (target: 'dm' | 'group') => {
    if (recordingTarget || voiceSending) return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      showToast('আপনার ব্রাউজারে ভয়েস রেকর্ডিং সমর্থিত নয়', 'error');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      setMicPermission('granted');
      window.dispatchEvent(new CustomEvent('cksb:mic-permission-updated'));
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];
      recordingDiscardRef.current = false;
      recordingTargetRef.current = target;
      recordingSecRef.current = 0;

      const mimeCandidates = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      const chosenMime =
        typeof MediaRecorder.isTypeSupported === 'function'
          ? mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m))
          : undefined;

      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const shouldDiscard = recordingDiscardRef.current;
        const duration = Math.max(1, recordingSecRef.current);
        const recTarget = recordingTargetRef.current;
        const blobType = recorder.mimeType || chosenMime || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: blobType });
        audioChunksRef.current = [];
        cleanupVoiceStreams();
        setRecordingTarget(null);
        recordingTargetRef.current = null;
        setRecordingSec(0);
        recordingSecRef.current = 0;

        if (shouldDiscard || blob.size < 400) {
          return;
        }
        setVoiceSending(true);
        const reader = new FileReader();
        reader.onload = async () => {
          try {
            const dataUrl = typeof reader.result === 'string' ? reader.result : '';
            if (!dataUrl || dataUrl.length > 1_250_000) {
              showToast('ভয়েস মেসেজটি খুব বড় হয়েছে — অনুগ্রহ করে একটু ছোট করে রেকর্ড করুন', 'error');
              return;
            }
            if (recTarget === 'group' && activeGroup) {
              await dispatchOptimisticGroupMessage(activeGroup.id, {
                kind: 'voice',
                audioUrl: dataUrl,
                audioDurationSec: duration,
              });
            } else if (recTarget === 'dm' && activePartner) {
              await dispatchOptimisticDm(activePartner.id, '', undefined, {
                kind: 'voice',
                audioUrl: dataUrl,
                audioDurationSec: duration,
              });
            }
          } finally {
            setVoiceSending(false);
          }
        };
        reader.onerror = () => {
          setVoiceSending(false);
          showToast('ভয়েস মেসেজ প্রক্রিয়া করা যায়নি', 'error');
        };
        reader.readAsDataURL(blob);
      };

      recorder.start(250);
      setRecordingTarget(target);
      setRecordingSec(0);
      recordingTimerRef.current = window.setInterval(() => {
        recordingSecRef.current += 1;
        setRecordingSec(recordingSecRef.current);
        if (recordingSecRef.current >= 60) {
          finishAndSendVoiceRecording();
        }
      }, 1000);
    } catch {
      setMicPermission('denied');
      showToast(
        'মাইক্রোফোন চালু করা যায়নি — ফ্লোটিং বাবল/চ্যাট হেড থাকলে পাশে সরিয়ে অনুমতি দিন',
        'error',
      );
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newGroupName.trim();
    if (name.length < 2) {
      showToast('অনুগ্রহ করে গ্রুপের নাম লিখুন', 'error');
      return;
    }
    if (newGroupSelectedIds.length === 0) {
      showToast('অন্তত ১ জন সদস্য নির্বাচন করুন', 'error');
      return;
    }
    setCreatingGroup(true);
    try {
      const res = await createMemberGroup(name, newGroupSelectedIds);
      if (!res.ok || !res.group) {
        showToast(res.error || 'গ্রুপ তৈরি করা যায়নি', 'error');
        return;
      }
      setCreateGroupOpen(false);
      setNewGroupName('');
      setNewGroupSearch('');
      setNewGroupSelectedIds([]);
      setInboxTab('groups');
      setGroups((prev) => [res.group!, ...prev.filter((g) => g.id !== res.group!.id)]);
      showToast(`“${res.group.name}” গ্রুপ তৈরি হয়েছে!`);
      void openGroupConversation(res.group);
    } finally {
      setCreatingGroup(false);
    }
  };

  const handleManageGroup = async (
    payload: { action: 'add' | 'remove' | 'rename'; memberId?: string; name?: string },
  ) => {
    if (!activeGroup || groupManageBusy) return;
    setGroupManageBusy(true);
    try {
      const res = await manageMemberGroup(activeGroup.id, payload);
      if (!res.ok || !res.group) {
        showToast(res.error || 'গ্রুপ আপডেট করা যায়নি', 'error');
        return;
      }
      setActiveGroup(res.group);
      setGroups((prev) => prev.map((g) => (g.id === res.group!.id ? res.group! : g)));
      if (payload.action === 'add') {
        setGroupAddMemberSearch('');
        showToast('নতুন সদস্য গ্রুপে যুক্ত হয়েছেন');
      } else if (payload.action === 'remove') {
        showToast('সদস্যকে গ্রুপ থেকে সরানো হয়েছে');
      } else if (payload.action === 'rename') {
        showToast('গ্রুপের নাম পরিবর্তন হয়েছে');
      }
      void openGroupConversation(res.group, true);
    } finally {
      setGroupManageBusy(false);
    }
  };

  const handleLeaveGroup = async () => {
    if (!activeGroup || groupManageBusy) return;
    setGroupManageBusy(true);
    try {
      const res = await leaveMemberGroup(activeGroup.id);
      if (!res.ok) {
        showToast(res.error || 'গ্রুপ ছাড়া যায়নি', 'error');
        return;
      }
      const leftId = activeGroup.id;
      setGroupInfoOpen(false);
      setConfirmLeaveGroup(false);
      setActiveGroup(null);
      setGroupMessages([]);
      setGroups((prev) => prev.filter((g) => g.id !== leftId));
      showToast('আপনি গ্রুপ থেকে বের হয়ে গেছেন');
    } finally {
      setGroupManageBusy(false);
    }
  };

  const handleDmRequestAction = async (partnerId: string, action: 'accept' | 'reject') => {
    if (requestActionBusy) return;
    setRequestActionBusy(true);
    try {
      const res = await respondMemberDmRequest(partnerId, action);
      if (!res.ok) {
        showToast(res.error || 'রিকোয়েস্ট আপডেট করা যায়নি', 'error');
        return;
      }
      if (action === 'accept') {
        if (activePartner?.id === partnerId) {
          setConversationState((prev) => ({
            ...prev,
            requestStatus: 'accepted',
            canChat: true,
            canCall: true,
          }));
        }
        setInboxTab('chats');
        showToast('মেসেজ রিকোয়েস্ট এক্সেপ্ট করা হয়েছে — এখন মেসেজ ও ভয়েস পাঠাতে পারবেন!');
      } else {
        if (activePartner?.id === partnerId) {
          setActivePartner(null);
          setConversationMessages([]);
        }
        showToast('মেসেজ রিকোয়েস্ট রিজেক্ট করা হয়েছে');
      }
      void loadInboxSummary(true);
    } finally {
      setRequestActionBusy(false);
    }
  };

  const handleCopyLetterLink = async () => {
    try {
      await navigator.clipboard.writeText(memberLetterUrl);
      setLetterLinkCopied(true);
      showToast('আপনার চিঠি লিংক কপি হয়েছে!');
      window.setTimeout(() => setLetterLinkCopied(false), 2400);
    } catch {
      showToast('লিংক কপি করা যায়নি', 'error');
    }
  };

  const openLetterCard = (letter: MemberLetter) => {
    setSelectedLetterId(letter.id);
    setConfirmDeleteLetterId(null);
    if (!letter.cardImageUrl) {
      void syncLetterOgImage(letter);
    }
    if (!letter.readByRecipient) {
      void markMemberLetterRead(letter.id).then((ok) => {
        if (ok) {
          setLetters((prev) =>
            prev.map((l) => (l.id === letter.id ? { ...l, readByRecipient: true } : l)),
          );
          setLettersUnread((c) => Math.max(0, c - 1));
        }
      });
    }
  };

  const handleDownloadLetterImage = async (letter: MemberLetter) => {
    setLetterImageBusy(true);
    try {
      const blob = await renderLetterCardPngBlob(letter, memberLetterUrl);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `chithi-${member.memberNo || 'card'}-${letter.id.slice(-6)}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      showToast('চিঠির ছবি ডাউনলোড হয়েছে!');
    } catch {
      showToast('ছবি ডাউনলোড করা যায়নি', 'error');
    } finally {
      setLetterImageBusy(false);
    }
  };

  const handleShareLetterImageFile = async (letter: MemberLetter) => {
    setLetterImageBusy(true);
    try {
      void syncLetterOgImage(letter);
      const blob = await renderLetterCardPngBlob(letter, memberLetterUrl);
      const file = new File([blob], `chithi-${letter.id.slice(-6)}.png`, {
        type: 'image/png',
      });
      const shareUrl = buildShareUrl(`/letter/${letter.id}`);
      const summary = letter.replyText
        ? `প্রেরক ${letter.senderName}: "${letter.message.slice(0, 110)}"\n\n${member.name}-এর উত্তর: "${letter.replyText.slice(0, 110)}"`
        : `প্রেরক ${letter.senderName}: "${letter.message.slice(0, 160)}"`;

      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [file] })
      ) {
        await navigator.share({
          files: [file],
          title: `${member.name}-কে ${letter.senderName}-এর চিঠি`,
          text: `${summary}\n\nচিঠি লিখুন: ${memberLetterUrl}`,
          url: shareUrl,
        });
        return;
      }

      const dlUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = `chithi-${letter.id.slice(-6)}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(dlUrl), 4000);
      showToast('চিঠির ছবি ডাউনলোড হয়েছে — এখন সোশ্যাল মিডিয়ায় আপলোড করে শেয়ার করতে পারবেন!');
    } catch {
      // ignore cancelled native share
    } finally {
      setLetterImageBusy(false);
    }
  };

  const openLetterShare = (letter: MemberLetter, preRenderedPreviewUrl?: string | null) => {
    const shareUrl = buildShareUrl(`/letter/${letter.id}`);
    const summary = letter.replyText
      ? `প্রেরক ${letter.senderName}: "${letter.message.slice(0, 110)}"\n\n${member.name}-এর উত্তর: "${letter.replyText.slice(0, 110)}"`
      : `প্রেরক ${letter.senderName}: "${letter.message.slice(0, 160)}"`;
    setShareModalData({
      title: `${member.name}-কে ${letter.senderName}-এর চিঠি ও উত্তর`,
      summary,
      url: shareUrl,
      previewImageUrl: preRenderedPreviewUrl || letter.cardImageUrl || undefined,
      letter,
    });
    if (!preRenderedPreviewUrl) {
      void syncLetterOgImage(letter).then((dataUrl) => {
        if (!dataUrl) return;
        setShareModalData((prev) =>
          prev && prev.url === shareUrl ? { ...prev, previewImageUrl: dataUrl } : prev,
        );
      });
    }
  };

  const handleReplySubmit = async (
    letter: MemberLetter,
    e: React.FormEvent,
    shareAfterSave = true,
  ) => {
    e.preventDefault();
    const draft = (replyDrafts[letter.id] ?? letter.replyText ?? '').trim();
    if (!draft) {
      showToast('অনুগ্রহ করে চিঠির উত্তর লিখুন', 'error');
      return;
    }
    setReplyBusyId(letter.id);
    try {
      const res = await replyToMemberLetter(letter.id, draft);
      if (!res.ok || !res.letter) {
        showToast(res.error || 'উত্তর সংরক্ষণ করা যায়নি', 'error');
        return;
      }
      const savedLetter = res.letter;
      setLetters((prev) => prev.map((l) => (l.id === letter.id ? savedLetter : l)));
      setEditingReplyId(null);
      showToast('চিঠির উত্তর সংরক্ষিত হয়েছে — এখন সোশ্যাল মিডিয়ায় শেয়ার করুন!');
      void loadLettersSummary(true);
      const previewDataUrl = await syncLetterOgImage(savedLetter);
      if (shareAfterSave) {
        openLetterShare(savedLetter, previewDataUrl);
      }
    } finally {
      setReplyBusyId(null);
    }
  };

  const handleDeleteLetter = async (letterId: string) => {
    setDeletingLetterId(letterId);
    try {
      const res = await deleteMemberLetter(letterId);
      if (!res.ok) {
        showToast(res.error || 'চিঠি মুছে ফেলা যায়নি', 'error');
        return;
      }
      setLetters((prev) => prev.filter((l) => l.id !== letterId));
      setConfirmDeleteLetterId(null);
      if (selectedLetterId === letterId) setSelectedLetterId(null);
      showToast('চিঠিটি মুছে ফেলা হয়েছে');
      void loadLettersSummary(true);
    } finally {
      setDeletingLetterId(null);
    }
  };

  const groupsUnread = groups.reduce((sum, g) => sum + (g.unreadCount || 0), 0);
  const totalInboxUnread = inboxUnread + groupsUnread;

  const memberRefCode = (member.username || '').trim() || member.memberNo;
  const memberInviteUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/biodata?ref=${encodeURIComponent(memberRefCode)}`
      : `/biodata?ref=${encodeURIComponent(memberRefCode)}`;

  const myReferralStats = (() => {
    const byId = new Map<string, Member>();
    const byNo = new Map<string, Member>();
    for (const m of state.members || []) {
      byId.set(m.id, m);
      if (m.memberNo) {
        byNo.set(m.memberNo.toUpperCase(), m);
      }
    }
    const counts = new Map<string, Member[]>();
    for (const m of state.members || []) {
      let ref = m.referredByMemberId ? byId.get(m.referredByMemberId) : undefined;
      if (!ref && m.referredByMemberNo) {
        ref = byNo.get(m.referredByMemberNo.toUpperCase());
      }
      if (ref && ref.id !== m.id) {
        const arr = counts.get(ref.id) || [];
        arr.push(m);
        counts.set(ref.id, arr);
      }
    }
    const sorted = Array.from(counts.entries())
      .map(([id, list]) => ({ id, memberNo: byId.get(id)?.memberNo || '', count: list.length }))
      .sort((a, b) =>
        b.count !== a.count ? b.count - a.count : (a.memberNo || '').localeCompare(b.memberNo || ''),
      );
    const rankIdx = sorted.findIndex((x) => x.id === member.id);
    const referredMembers = (counts.get(member.id) || []).sort((a, b) =>
      (b.joinedAt || '').localeCompare(a.joinedAt || ''),
    );
    return {
      referredMembers,
      rank: rankIdx >= 0 ? rankIdx + 1 : null,
      totalActiveReferrers: sorted.length,
    };
  })();

  const dashboardCards: Array<{
    id: string;
    label: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
    badgeText?: string;
    highlight?: 'amber' | 'red' | 'blue';
    onClick: () => void;
  }> = [
    {
      id: 'inbox',
      label: 'ইনবক্স ও গ্রুপ',
      subtitle:
        pendingRequestCount > 0
          ? `${toBnDigits(pendingRequestCount)} টি নতুন মেসেজ রিকোয়েস্ট`
          : chatThreads.length > 0 || groups.length > 0
            ? `${toBnDigits(chatThreads.length)} চ্যাট · ${toBnDigits(groups.length)} গ্রুপ · ভয়েস ও ছবি`
            : 'মেসেজ, গ্রুপ ও ভয়েস বার্তা',
      icon: MessageSquare,
      badgeText:
        pendingRequestCount > 0 && totalInboxUnread > 0
          ? `${toBnDigits(totalInboxUnread)} নতুন · ${toBnDigits(pendingRequestCount)} রিকোয়েস্ট`
          : pendingRequestCount > 0
            ? `${toBnDigits(pendingRequestCount)} রিকোয়েস্ট`
            : totalInboxUnread > 0
              ? `${toBnDigits(totalInboxUnread)} নতুন`
              : undefined,
      highlight: pendingRequestCount > 0 ? 'amber' : totalInboxUnread > 0 ? 'blue' : undefined,
      onClick: () => {
        setActiveSection('inbox');
        setActivePartner(null);
        setActiveGroup(null);
        if (pendingRequestCount > 0 && chatThreads.length === 0 && groups.length === 0) {
          setInboxTab('requests');
        }
        void loadInboxSummary();
        void loadGroupsSummary();
      },
    },
    {
      id: 'invite',
      label: 'ইনভাইট ও রেফারেল',
      subtitle:
        myReferralStats.referredMembers.length > 0
          ? `${toBnDigits(myReferralStats.referredMembers.length)} জন যুক্ত${
              myReferralStats.rank ? ` · র‍্যাংক #${toBnDigits(myReferralStats.rank)}` : ''
            }`
          : 'ইনভাইট লিংক শেয়ার করে সদস্য যুক্ত করুন',
      icon: Gift,
      badgeText:
        myReferralStats.referredMembers.length > 0
          ? `${toBnDigits(myReferralStats.referredMembers.length)} জন`
          : undefined,
      highlight: myReferralStats.referredMembers.length > 0 ? 'blue' : undefined,
      onClick: () => setActiveSection('invite'),
    },
    {
      id: 'letters',
      label: 'চিঠি ও উত্তর',
      subtitle:
        letters.length > 0
          ? `${toBnDigits(letters.length)} টি চিঠি · উত্তর লিখে শেয়ার`
          : 'চিঠি পড়ুন, উত্তর লিখে শেয়ার করুন',
      icon: MailOpen,
      badgeText: lettersUnread > 0 ? `${toBnDigits(lettersUnread)} নতুন` : undefined,
      highlight: lettersUnread > 0 ? 'amber' : undefined,
      onClick: () => {
        setActiveSection('letters');
        void loadLettersSummary();
      },
    },
    {
      id: 'edit',
      label: 'তথ্য / ছবি সংশোধন',
      subtitle: 'প্রোফাইল তথ্য ও ছবি হালনাগাদ',
      icon: Pencil,
      onClick: openEditModal,
    },
    {
      id: 'id-card',
      label: 'ডিজিটাল আইডি কার্ড',
      subtitle: 'ফটোকার্ড ডাউনলোড ও প্রিন্ট',
      icon: Download,
      onClick: () => setIdCardOpen(true),
    },
    {
      id: 'certificate',
      label: 'সার্টিফিকেট ডাউনলোড করুন',
      subtitle: 'QR কোডসহ অফিশিয়াল সদস্য সনদ',
      icon: Award,
      badgeText: 'নতুন',
      highlight: 'blue',
      onClick: () => setCertificateOpen(true),
    },
    {
      id: 'print',
      label: 'প্রোফাইল প্রিন্ট',
      subtitle: 'সদস্য প্রোফাইল শীট প্রিন্ট',
      icon: Printer,
      onClick: () => window.print(),
    },
    {
      id: 'username',
      label: 'শেয়ার ইউজারনেম',
      subtitle: member.username ? `@${member.username}` : 'শেয়ার লিংকের ইউজারনেম সেট করুন',
      icon: AtSign,
      highlight: member.username ? 'blue' : undefined,
      onClick: () => setActiveSection('username'),
    },
    {
      id: 'password',
      label: 'পাসওয়ার্ড পরিবর্তন',
      subtitle: memberUsingDefaultPassword
        ? 'ডিফল্ট (১২৩৪) পরিবর্তন করুন'
        : 'লগইন নিরাপত্তা আপডেট',
      icon: KeyRound,
      badgeText: memberUsingDefaultPassword ? 'জরুরি' : undefined,
      highlight: memberUsingDefaultPassword ? 'amber' : undefined,
      onClick: () => setActiveSection('password'),
    },
    {
      id: 'blood',
      label: 'রক্তের গ্রুপ',
      subtitle: member.bloodGroup ? `বর্তমান গ্রুপ: ${member.bloodGroup}` : 'রক্তের গ্রুপ যুক্ত করুন',
      icon: Droplets,
      highlight: 'red',
      onClick: () => setActiveSection('blood'),
    },
    {
      id: 'support',
      label: 'এডমিন লাইভ চ্যাট',
      subtitle: 'ইমেইল পরিবর্তন বা সরাসরি সহায়তা',
      icon: MessageCircle,
      onClick: () =>
        openLiveChat({
          name: member.name,
          memberNo: member.memberNo,
          phone: member.phone || '',
          draft: `আসসালামু আলাইকুম এডমিন, আমি ${member.name} (${member.memberNo})। আমার ইমেইল বা অ্যাকাউন্ট তথ্য আপডেট করতে সাহায্য প্রয়োজন।`,
        }),
    },
  ];

  const SECTION_META: Record<
    Exclude<DashboardSection, null>,
    { title: string; icon: React.ComponentType<{ className?: string }> }
  > = {
    inbox: { title: 'সদস্য ইনবক্স (মেসেজ ও গ্রুপ)', icon: MessageSquare },
    invite: { title: 'ইনভাইট ও রেফারেল লিংক', icon: Gift },
    letters: { title: 'চিঠি ও উত্তর', icon: MailOpen },
    username: { title: 'প্রোফাইল শেয়ার ইউজারনেম', icon: AtSign },
    password: { title: 'পাসওয়ার্ড পরিবর্তন', icon: KeyRound },
    blood: { title: 'রক্তের গ্রুপ আপডেট', icon: Droplets },
  };

  return (
    <section className="py-10 lg:py-14 bg-slate-50/70 min-h-[75vh] print:py-0 print:bg-white">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 space-y-6 no-print">
        {memberUsingDefaultPassword ? (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 flex items-start justify-between gap-3 text-sm text-amber-950">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold">আপনি এখনো ডিফল্ট পাসওয়ার্ড (১২৩৪) ব্যবহার করছেন</p>
                <p className="text-xs text-amber-900 leading-relaxed">
                  অ্যাকাউন্টের নিরাপত্তার জন্য বর্তমান পাসওয়ার্ড হিসেবে{' '}
                  <span className="font-bold">১২৩৪</span> লিখে নতুন পাসওয়ার্ড সেট করুন।
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveSection('password')}
              className="px-3 py-1.5 min-h-[36px] text-xs font-semibold text-amber-950 bg-amber-200/80 hover:bg-amber-300 rounded-lg shrink-0 cursor-pointer"
            >
              পরিবর্তন করুন
            </button>
          </div>
        ) : null}

        {submittedNotice ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 flex items-start gap-3 text-sm text-emerald-900">
            <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">আপনার তথ্য স্বয়ংক্রিয়ভাবে আপডেট হয়েছে</p>
              <p className="text-xs text-emerald-800 mt-0.5">
                নতুন তথ্য ও ছবি সাথে সাথেই প্রোফাইলে যুক্ত হয়ে গেছে। প্রয়োজনে এডমিন পরিবর্তনটি পর্যালোচনা করে পূর্বাবস্থায় ফিরিয়ে নিতে পারবেন।
              </p>
            </div>
          </div>
        ) : null}

        {/* Profile Overview Banner */}
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
          <div className="bg-blue-700 text-white p-6 sm:p-7 flex flex-wrap items-center justify-between gap-5">
            <div className="flex items-center gap-4 min-w-0">
              <MemberAvatar
                src={member.photoUrl}
                photoVisible={member.photoVisible}
                alt={member.name}
                className="w-16 h-16 sm:w-20 sm:h-20 rounded-full border-2 border-white bg-white shrink-0"
              />
              <div className="min-w-0 space-y-1">
                <p className="text-xs font-semibold text-blue-100">সদস্য ড্যাশবোর্ড</p>
                <h1 className="text-xl sm:text-2xl font-bold truncate">{member.name}</h1>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-blue-100 tabular-nums">
                  <span className="font-semibold text-white">সদস্য নং: {member.memberNo}</span>
                  {member.username ? (
                    <>
                      <span>·</span>
                      <span className="font-mono text-white">@{member.username}</span>
                    </>
                  ) : null}
                  <span>·</span>
                  <span>যোগদান: {formatBnDate(member.joinedAt)}</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => navigate(`/member/${member.username || member.id}`)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-blue-800 bg-white rounded-lg hover:bg-blue-50 cursor-pointer"
              >
                <User className="w-3.5 h-3.5" />
                <span>আমার প্রোফাইল</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setShareModalData({
                    title: `${member.name} (${member.memberNo}) — চিরকুমার সংঘ বাংলাদেশ`,
                    summary: `${member.profession} · ${member.area}`,
                    url: memberShareUrl,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-white bg-blue-600 border border-blue-400 rounded-lg hover:bg-blue-500 cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>প্রোফাইল শেয়ার</span>
              </button>
              <button
                type="button"
                onClick={openEditModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-blue-900 bg-amber-300 rounded-lg hover:bg-amber-200 cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>তথ্য ও ছবি চেঞ্জ</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  logoutMember();
                  showToast('লগআউট সম্পন্ন হয়েছে');
                  navigate('/member/login');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-white bg-slate-900/80 rounded-lg hover:bg-slate-900 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>লগআউট</span>
              </button>
            </div>
          </div>

          <div className="p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs sm:text-sm bg-slate-50/70 border-t border-slate-200">
            <div className="flex items-start gap-2.5">
              <MapPin className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-[11px] text-slate-500">এলাকা ও পেশা</p>
                <p className="font-semibold text-slate-900 truncate">{member.area}</p>
                <p className="text-xs text-slate-600 truncate">{member.profession}</p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Mail className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-[11px] text-slate-500">নিবন্ধিত ইমেইল</p>
                <p className="font-semibold text-slate-900 break-all">
                  {member.email || 'ইমেইল যুক্ত নেই'}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Phone className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-[11px] text-slate-500">ফোন নম্বর</p>
                <p className="font-semibold text-slate-900 tabular-nums">
                  {member.phone || 'ফোন যুক্ত নেই'}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Main Card Dashboard OR Active Sub-Section */}
        {activeSection === null ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between px-0.5">
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                সদস্য মেনু ও সুবিধাসমূহ
              </h2>
              <span className="text-xs font-semibold text-slate-500 tabular-nums">
                মোট {toBnDigits(dashboardCards.length)} টি অপশন
              </span>
            </div>
            <nav
              aria-label="সদস্য ড্যাশবোর্ড কার্ডসমূহ"
              className="grid grid-cols-2 gap-3 sm:gap-4"
            >
              {dashboardCards.map((card) => {
                const Icon = card.icon;
                const CARD_THEMES: Record<
                  string,
                  { card: string; iconBg: string; badge: string; fullWidth?: boolean }
                > = {
                  inbox: {
                    card: 'bg-gradient-to-br from-blue-600 to-blue-800 border-blue-500/40 text-white hover:from-blue-500 hover:to-blue-700',
                    iconBg: 'bg-white/20 text-white',
                    badge: 'bg-amber-300 text-slate-950',
                  },
                  invite: {
                    card: 'bg-gradient-to-br from-emerald-600 to-teal-700 border-emerald-500/40 text-white hover:from-emerald-500 hover:to-teal-600',
                    iconBg: 'bg-white/20 text-white',
                    badge: 'bg-white text-emerald-800',
                  },
                  letters: {
                    card: 'bg-gradient-to-br from-indigo-600 to-violet-700 border-indigo-500/40 text-white hover:from-indigo-500 hover:to-violet-600',
                    iconBg: 'bg-white/20 text-white',
                    badge: 'bg-amber-300 text-slate-950',
                  },
                  edit: {
                    card: 'bg-gradient-to-br from-amber-500 to-orange-600 border-amber-400/50 text-white hover:from-amber-400 hover:to-orange-500',
                    iconBg: 'bg-white/22 text-white',
                    badge: 'bg-white text-orange-800',
                  },
                  'id-card': {
                    card: 'bg-gradient-to-br from-sky-600 to-cyan-700 border-sky-400/40 text-white hover:from-sky-500 hover:to-cyan-600',
                    iconBg: 'bg-white/20 text-white',
                    badge: 'bg-white text-sky-800',
                  },
                  certificate: {
                    card: 'bg-gradient-to-br from-emerald-800 to-green-950 border-amber-400/70 text-white hover:from-emerald-700 hover:to-green-900',
                    iconBg: 'bg-amber-300/25 text-amber-200 border border-amber-300/40',
                    badge: 'bg-amber-300 text-emerald-950',
                  },
                  print: {
                    card: 'bg-gradient-to-br from-slate-700 to-slate-900 border-slate-600/50 text-white hover:from-slate-600 hover:to-slate-800',
                    iconBg: 'bg-white/15 text-white',
                    badge: 'bg-white text-slate-900',
                  },
                  username: {
                    card: 'bg-gradient-to-br from-fuchsia-600 to-pink-700 border-fuchsia-400/40 text-white hover:from-fuchsia-500 hover:to-pink-600',
                    iconBg: 'bg-white/20 text-white',
                    badge: 'bg-white text-pink-800',
                  },
                  password: {
                    card: 'bg-gradient-to-br from-purple-600 to-purple-800 border-purple-400/40 text-white hover:from-purple-500 hover:to-purple-700',
                    iconBg: 'bg-white/20 text-white',
                    badge: 'bg-amber-300 text-purple-950',
                  },
                  blood: {
                    card: 'bg-gradient-to-br from-red-600 to-rose-700 border-red-400/40 text-white hover:from-red-500 hover:to-rose-600',
                    iconBg: 'bg-white/20 text-white',
                    badge: 'bg-white text-red-700',
                  },
                  support: {
                    card: 'bg-gradient-to-br from-teal-600 to-cyan-800 border-teal-400/40 text-white hover:from-teal-500 hover:to-cyan-700',
                    iconBg: 'bg-white/20 text-white',
                    badge: 'bg-white text-teal-800',
                    fullWidth: true,
                  },
                };
                const theme = CARD_THEMES[card.id] || CARD_THEMES.inbox;
                return (
                  <button
                    key={card.id}
                    type="button"
                    onMouseEnter={() => {
                      if (card.id === 'id-card') preloadPhotocardAssets(member);
                    }}
                    onClick={() => {
                      card.onClick();
                      try {
                        window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
                      } catch {
                        window.scrollTo(0, 0);
                      }
                    }}
                    className={`group flex flex-col justify-between gap-3 p-3.5 sm:p-5 rounded-2xl border text-left transition-all active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-blue-700 cursor-pointer shadow-sm hover:shadow-md ${
                      theme.fullWidth
                        ? 'col-span-2 min-h-[96px] sm:flex-row sm:items-center'
                        : 'min-h-[126px] sm:min-h-[132px]'
                    } ${theme.card}`}
                  >
                    <div
                      className={`flex items-center justify-between gap-2 ${
                        theme.fullWidth ? 'sm:shrink-0' : ''
                      }`}
                    >
                      <span
                        className={`w-10 h-10 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center shrink-0 transition-transform group-hover:scale-105 ${theme.iconBg}`}
                      >
                        <Icon className="w-5 h-5" />
                      </span>
                      {card.badgeText ? (
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] sm:text-xs font-bold tabular-nums whitespace-nowrap shadow-xs ${theme.badge}`}
                        >
                          {card.badgeText}
                        </span>
                      ) : null}
                    </div>
                    <div className={`min-w-0 space-y-1 ${theme.fullWidth ? 'sm:flex-1 sm:px-2' : ''}`}>
                      <p className="text-[13.5px] sm:text-base font-bold leading-snug text-white">
                        {card.label}
                      </p>
                      <p className="text-[11px] sm:text-xs leading-snug text-white/90 line-clamp-2 tabular-nums">
                        {card.subtitle}
                      </p>
                    </div>
                  </button>
                );
              })}
            </nav>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Sub-Section Header Bar */}
            {(() => {
              const meta = SECTION_META[activeSection];
              const ActiveIcon = meta.icon;
              return (
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => {
                        cancelVoiceRecording();
                        setActiveSection(null);
                        setActivePartner(null);
                        setActiveGroup(null);
                        try {
                          window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
                        } catch {
                          window.scrollTo(0, 0);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer shrink-0"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>ড্যাশবোর্ড</span>
                    </button>
                    <div className="flex items-center gap-2 min-w-0">
                      <ActiveIcon className="w-4 h-4 text-blue-700 shrink-0" />
                      <h2 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                        {meta.title}
                      </h2>
                    </div>
                  </div>

                  {activeSection === 'inbox' ? (
                    <button
                      type="button"
                      onClick={() => {
                        void loadInboxSummary();
                        void loadGroupsSummary();
                        if (activePartner) void openPartnerConversation(activePartner);
                        if (activeGroup) void openGroupConversation(activeGroup);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>রিফ্রেশ</span>
                    </button>
                  ) : null}
                  {activeSection === 'letters' ? (
                    <button
                      type="button"
                      onClick={() => void loadLettersSummary()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>রিফ্রেশ</span>
                    </button>
                  ) : null}
                </div>
              );
            })()}

            {/* 1. MESSENGER-STYLE INBOX WORKSPACE */}
            {activeSection === 'inbox' ? (
              <>
                {micPermission === 'prompt' || micPermission === 'denied' ? (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <Mic className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                      <p className="text-xs text-amber-950 leading-relaxed">
                        {micPermission === 'denied'
                          ? 'মাইক্রোফোন ব্লক আছে অথবা ফ্লোটিং বাবল/চ্যাট হেড অনুমতির বাটন আটকে দিচ্ছে — বাবলটি পাশে সরিয়ে বা ব্রাউজার সেটিংস থেকে মাইক অনুমতি দিন।'
                          : 'ভয়েস মেসেজ পাঠানোর আগে একবার মাইক্রোফোন অনুমতি দিয়ে রাখলে পরে কোনো ঝামেলা ছাড়াই ভয়েস রেকর্ড করতে পারবেন।'}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={micGrantBusy}
                      onClick={() => void handlePreGrantMicPermission()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[36px] rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0 cursor-pointer disabled:opacity-60"
                    >
                      <Mic className="w-3.5 h-3.5" />
                      <span>{micGrantBusy ? 'অনুমতি চাওয়া হচ্ছে...' : 'মাইক অনুমতি দিন'}</span>
                    </button>
                  </div>
                ) : null}

                <input
                  ref={composerImageInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleComposerImagePick}
                  className="hidden"
                />

                {!activePartner && !activeGroup ? (
                  /* VIEW 1: INBOX MEMBER LIST + GROUPS + MESSAGE REQUESTS */
                  <div className="space-y-4">
                    {/* Search Member Bar & Create Group Trigger */}
                    <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 shadow-xs">
                      <div className="flex flex-col sm:flex-row gap-2.5">
                        <div className="relative flex-1">
                          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            value={inboxSearch}
                            onChange={(e) => setInboxSearch(e.target.value)}
                            placeholder="সদস্য নং (যেমন CKS-101) বা নাম দিয়ে সার্চ করে মেসেজ দিন..."
                            aria-label="সদস্য সার্চ করুন"
                            className="w-full pl-10 pr-10 py-2.5 min-h-[44px] text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                          />
                          {inboxSearch ? (
                            <button
                              type="button"
                              onClick={() => setInboxSearch('')}
                              aria-label="সার্চ মুছুন"
                              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setNewGroupName('');
                            setNewGroupSearch('');
                            setNewGroupSelectedIds([]);
                            setCreateGroupOpen(true);
                          }}
                          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <UsersRound className="w-4 h-4" />
                          <span>+ নতুন গ্রুপ</span>
                        </button>
                      </div>

                      {inboxSearch.trim() ? (
                        inboxSearchResults.length === 0 ? (
                          <p className="text-xs text-slate-500 px-1">
                            “{inboxSearch}” দিয়ে কোনো সদস্য পাওয়া যায়নি।
                          </p>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-1">
                            {inboxSearchResults.map((candidate) => {
                              const liveOnline = presenceMap[candidate.id]?.isOnline;
                              return (
                                <button
                                  key={candidate.id}
                                  type="button"
                                  onClick={() => {
                                    setInboxSearch('');
                                    void openPartnerConversation({
                                      id: candidate.id,
                                      memberNo: candidate.memberNo,
                                      name: candidate.name,
                                      profession: candidate.profession,
                                      area: candidate.area,
                                      photoUrl: candidate.photoUrl,
                                      photoVisible: true,
                                      username: candidate.username,
                                      isOnline: liveOnline,
                                      lastSeenAt: presenceMap[candidate.id]?.lastSeenAt,
                                    });
                                  }}
                                  className="flex items-center gap-3 p-2.5 rounded-lg border border-slate-200 bg-slate-50/70 hover:bg-blue-50 hover:border-blue-300 text-left transition-colors cursor-pointer"
                                >
                                  <div className="relative shrink-0">
                                    <MemberAvatar
                                      src={candidate.photoUrl}
                                      photoVisible={candidate.photoVisible}
                                      alt={candidate.name}
                                      className="w-9 h-9 rounded-full border border-slate-200 bg-white"
                                    />
                                    {liveOnline ? (
                                      <span
                                        className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white"
                                        title="সক্রিয় আছেন"
                                      />
                                    ) : null}
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <p className="text-xs font-bold text-slate-900 truncate">
                                      {candidate.name}
                                    </p>
                                    <p className="text-[11px] text-slate-500 truncate tabular-nums">
                                      {candidate.memberNo} · {candidate.area}
                                    </p>
                                  </div>
                                  <span className="text-[11px] font-semibold text-blue-700 shrink-0">
                                    মেসেজ →
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )
                      ) : null}
                    </div>

                    {/* Messenger Conversations, Groups & Requests Card */}
                    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs">
                      {/* Messenger Tabs */}
                      <div className="grid grid-cols-3 border-b border-slate-200 bg-slate-50/70">
                        <button
                          type="button"
                          onClick={() => setInboxTab('chats')}
                          className={`py-3 px-2 sm:px-4 text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                            inboxTab === 'chats'
                              ? 'border-blue-700 text-blue-700 bg-white'
                              : 'border-transparent text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <span>চ্যাটসমূহ</span>
                          <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                            ({toBnDigits(chatThreads.length)})
                          </span>
                          {inboxUnread > 0 ? (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-blue-700 text-white tabular-nums">
                              {toBnDigits(inboxUnread)}
                            </span>
                          ) : null}
                        </button>

                        <button
                          type="button"
                          onClick={() => setInboxTab('groups')}
                          className={`py-3 px-2 sm:px-4 text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                            inboxTab === 'groups'
                              ? 'border-indigo-700 text-indigo-700 bg-white'
                              : 'border-transparent text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <span>গ্রুপ</span>
                          <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                            ({toBnDigits(groups.length)})
                          </span>
                          {groupsUnread > 0 ? (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-indigo-700 text-white tabular-nums">
                              {toBnDigits(groupsUnread)}
                            </span>
                          ) : null}
                        </button>

                        <button
                          type="button"
                          onClick={() => setInboxTab('requests')}
                          className={`py-3 px-2 sm:px-4 text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                            inboxTab === 'requests'
                              ? 'border-amber-600 text-amber-700 bg-white'
                              : 'border-transparent text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <span>রিকোয়েস্ট</span>
                          <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                            ({toBnDigits(requestThreads.length)})
                          </span>
                          {pendingRequestCount > 0 ? (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-600 text-white tabular-nums">
                              {toBnDigits(pendingRequestCount)}
                            </span>
                          ) : null}
                        </button>
                      </div>

                      {/* Active Tab List */}
                      <div className="divide-y divide-slate-100 min-h-[340px] max-h-[540px] overflow-y-auto">
                        {inboxTab === 'chats' ? (
                          inboxLoading && inboxThreads.length === 0 ? (
                            <div className="p-10 text-center text-xs text-slate-500">লোড হচ্ছে...</div>
                          ) : chatThreads.length === 0 ? (
                            <div className="p-10 text-center space-y-2">
                              <MessageSquare className="w-9 h-9 text-slate-300 mx-auto" />
                              <p className="text-sm font-semibold text-slate-800">
                                এখনো কোনো যুক্ত কথোপকথন নেই
                              </p>
                              <p className="text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
                                {pendingRequestCount > 0
                                  ? `আপনার ${toBnDigits(pendingRequestCount)} টি নতুন মেসেজ রিকোয়েস্ট আছে — উপরের “রিকোয়েস্ট” ট্যাবে গিয়ে এক্সেপ্ট করুন। অথবা সার্চ বারে অন্য সদস্যকে মেসেজ দিন।`
                                  : 'উপরের সার্চ বারে যেকোনো সদস্যের নাম বা সদস্য নম্বর লিখে সার্চ করে প্রথম মেসেজ পাঠান।'}
                              </p>
                            </div>
                          ) : (
                            chatThreads.map((t) => {
                              const live = presenceMap[t.partner.id];
                              const mergedPartner = live
                                ? { ...t.partner, isOnline: live.isOnline, lastSeenAt: live.lastSeenAt }
                                : t.partner;
                              const presence = formatPresenceStatus(mergedPartner);
                              return (
                                <button
                                  key={t.partner.id}
                                  type="button"
                                  onClick={() => void openPartnerConversation(mergedPartner)}
                                  className="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-blue-50/60 transition-colors cursor-pointer"
                                >
                                  <div className="relative shrink-0">
                                    <MemberAvatar
                                      src={mergedPartner.photoUrl}
                                      photoVisible={mergedPartner.photoVisible}
                                      alt={mergedPartner.name}
                                      className="w-12 h-12 rounded-full border border-slate-200 bg-white"
                                    />
                                    {presence.isOnline ? (
                                      <span
                                        className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white"
                                        title="সক্রিয় আছেন"
                                      />
                                    ) : null}
                                  </div>
                                  <div className="min-w-0 flex-1 space-y-0.5">
                                    <div className="flex items-center justify-between gap-2">
                                      <p className="text-sm font-bold text-slate-900 truncate">
                                        {mergedPartner.name}
                                      </p>
                                      <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                                        {formatBnTime(t.lastCreatedAt)}
                                      </span>
                                    </div>
                                    <div className="flex items-center justify-between gap-2">
                                      <p
                                        className={`text-xs truncate ${
                                          t.unreadCount > 0
                                            ? 'font-semibold text-slate-900'
                                            : 'text-slate-600'
                                        }`}
                                      >
                                        {t.lastSenderId === member.id ? 'আপনি: ' : ''}
                                        {t.lastMessage}
                                      </p>
                                      {t.unreadCount > 0 ? (
                                        <span className="px-2 py-0.5 rounded-full bg-blue-700 text-white text-[10px] font-bold tabular-nums shrink-0">
                                          {toBnDigits(t.unreadCount)}
                                        </span>
                                      ) : null}
                                    </div>
                                    <p className="text-[11px] text-slate-400 tabular-nums truncate">
                                      {mergedPartner.memberNo}
                                      {presence.isOnline ? (
                                        <span className="text-emerald-600 font-semibold">
                                          {' · '}সক্রিয় আছেন
                                        </span>
                                      ) : presence.label ? (
                                        <span>{' · '}{presence.label}</span>
                                      ) : mergedPartner.area ? (
                                        <span>{' · '}{mergedPartner.area}</span>
                                      ) : null}
                                    </p>
                                  </div>
                                </button>
                              );
                            })
                          )
                        ) : inboxTab === 'groups' ? (
                          groupsLoading && groups.length === 0 ? (
                            <div className="p-10 text-center text-xs text-slate-500">গ্রুপ লোড হচ্ছে...</div>
                          ) : groups.length === 0 ? (
                            <div className="p-10 text-center space-y-3">
                              <UsersRound className="w-10 h-10 text-slate-300 mx-auto" />
                              <p className="text-sm font-semibold text-slate-800">
                                এখনো কোনো মেসেঞ্জার গ্রুপ নেই
                              </p>
                              <p className="text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
                                পছন্দের সদস্যদের নিয়ে নতুন গ্রুপ খুলুন এবং সবাই মিলে টেক্সট, ছবি ও ভয়েস মেসেজে আড্ডা দিন।
                              </p>
                              <button
                                type="button"
                                onClick={() => {
                                  setNewGroupName('');
                                  setNewGroupSearch('');
                                  setNewGroupSelectedIds([]);
                                  setCreateGroupOpen(true);
                                }}
                                className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[38px] text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer"
                              >
                                <UsersRound className="w-4 h-4" />
                                <span>নতুন গ্রুপ তৈরি করুন</span>
                              </button>
                            </div>
                          ) : (
                            groups.map((grp) => {
                              const onlineMembersCount = (grp.members || []).filter(
                                (gm) =>
                                  gm.id !== member.id &&
                                  (presenceMap[gm.id]?.isOnline ?? gm.isOnline),
                              ).length;
                              return (
                                <button
                                  key={grp.id}
                                  type="button"
                                  onClick={() => void openGroupConversation(grp)}
                                  className="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-indigo-50/50 transition-colors cursor-pointer"
                                >
                                  <div className="relative w-12 h-12 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
                                    <UsersRound className="w-5 h-5" />
                                    {onlineMembersCount > 0 ? (
                                      <span
                                        className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white"
                                        title="সক্রিয় সদস্য আছেন"
                                      />
                                    ) : null}
                                  </div>
                                  <div className="min-w-0 flex-1 space-y-0.5">
                                    <div className="flex items-center justify-between gap-2">
                                      <p className="text-sm font-bold text-slate-900 truncate">
                                        {grp.name}
                                      </p>
                                      <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                                        {formatBnTime(grp.lastCreatedAt)}
                                      </span>
                                    </div>
                                    <div className="flex items-center justify-between gap-2">
                                      <p
                                        className={`text-xs truncate ${
                                          grp.unreadCount > 0
                                            ? 'font-semibold text-slate-900'
                                            : 'text-slate-600'
                                        }`}
                                      >
                                        {grp.lastSenderId === member.id
                                          ? 'আপনি: '
                                          : grp.lastSenderName
                                            ? `${grp.lastSenderName}: `
                                            : ''}
                                        {grp.lastMessage}
                                      </p>
                                      {grp.unreadCount > 0 ? (
                                        <span className="px-2 py-0.5 rounded-full bg-indigo-700 text-white text-[10px] font-bold tabular-nums shrink-0">
                                          {toBnDigits(grp.unreadCount)}
                                        </span>
                                      ) : null}
                                    </div>
                                    <p className="text-[11px] text-slate-400 tabular-nums">
                                      {toBnDigits(grp.memberIds.length)} জন সদস্য
                                      {onlineMembersCount > 0 ? (
                                        <span className="text-emerald-600 font-semibold">
                                          {' · '}
                                          {toBnDigits(onlineMembersCount)} জন সক্রিয়
                                        </span>
                                      ) : null}
                                    </p>
                                  </div>
                                </button>
                              );
                            })
                          )
                        ) : requestThreads.length === 0 ? (
                          <div className="p-10 text-center space-y-2">
                            <MessageCircle className="w-9 h-9 text-slate-300 mx-auto" />
                            <p className="text-sm font-semibold text-slate-800">
                              কোনো মেসেজ রিকোয়েস্ট নেই
                            </p>
                            <p className="text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
                              নতুন কোনো সদস্য আপনাকে প্রথম মেসেজ পাঠালে এখানে দেখতে পাবেন — এক্সেপ্ট করলে নিয়মিত কথা বলতে পারবেন।
                            </p>
                          </div>
                        ) : (
                          requestThreads.map((t) => {
                            const isIncomingPending =
                              t.requestStatus === 'pending' && t.recipientId === member.id;
                            const isOutgoingPending =
                              t.requestStatus === 'pending' && t.initiatorId === member.id;
                            const isRejected = t.requestStatus === 'rejected';
                            return (
                              <div
                                key={t.partner.id}
                                onClick={() => void openPartnerConversation(t.partner)}
                                role="button"
                                tabIndex={0}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    void openPartnerConversation(t.partner);
                                  }
                                }}
                                className="w-full px-4 py-3.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 hover:bg-amber-50/40 transition-colors cursor-pointer"
                              >
                                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                                  <MemberAvatar
                                    src={t.partner.photoUrl}
                                    photoVisible={t.partner.photoVisible}
                                    alt={t.partner.name}
                                    className="w-12 h-12 rounded-full border border-slate-200 bg-white shrink-0"
                                  />
                                  <div className="min-w-0 flex-1 space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <p className="text-sm font-bold text-slate-900 truncate">
                                        {t.partner.name}
                                      </p>
                                      {isIncomingPending ? (
                                        <span className="text-[11px] font-bold text-amber-700">
                                          · নতুন রিকোয়েস্ট
                                        </span>
                                      ) : isOutgoingPending ? (
                                        <span className="text-[11px] font-semibold text-blue-700">
                                          · অপেক্ষমাণ
                                        </span>
                                      ) : isRejected ? (
                                        <span className="text-[11px] font-semibold text-red-700">
                                          · রিজেক্ট করা হয়েছে
                                        </span>
                                      ) : null}
                                    </div>
                                    <p className="text-xs text-slate-600 truncate">
                                      {t.lastSenderId === member.id ? 'আপনি: ' : ''}
                                      {t.lastMessage}
                                    </p>
                                    <p className="text-[11px] text-slate-400 tabular-nums">
                                      {t.partner.memberNo} · {formatBnTime(t.lastCreatedAt)}
                                    </p>
                                  </div>
                                </div>

                                {isIncomingPending ? (
                                  <div
                                    className="flex items-center gap-2 shrink-0"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <button
                                      type="button"
                                      disabled={requestActionBusy}
                                      onClick={() => void handleDmRequestAction(t.partner.id, 'accept')}
                                      className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[34px] text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-60 cursor-pointer"
                                    >
                                      <Check className="w-3.5 h-3.5" />
                                      <span>এক্সেপ্ট</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={requestActionBusy}
                                      onClick={() => void handleDmRequestAction(t.partner.id, 'reject')}
                                      className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[34px] text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg disabled:opacity-60 cursor-pointer"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                      <span>রিজেক্ট</span>
                                    </button>
                                  </div>
                                ) : (
                                  <span className="text-xs font-semibold text-blue-700 shrink-0">
                                    খুলুন →
                                  </span>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  </div>
                ) : activeGroup ? (
                  /* VIEW 2B: FULL-WIDTH MESSENGER GROUP CHAT SCREEN */
                  <div className="rounded-xl border border-slate-200 bg-white overflow-hidden flex flex-col shadow-xs min-h-[480px] max-h-[650px]">
                    {/* Group Conversation Top Bar */}
                    <div className="px-3.5 sm:px-4 py-3 border-b border-slate-200 bg-slate-50/90 flex items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => {
                            cancelVoiceRecording();
                            setActiveGroup(null);
                            setGroupMessages([]);
                            setGroupMsgText('');
                          }}
                          aria-label="গ্রুপ তালিকায় ফিরে যান"
                          className="inline-flex items-center gap-1 px-2.5 py-2 min-h-[38px] text-xs font-bold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 shrink-0 cursor-pointer"
                        >
                          <ArrowLeft className="w-4 h-4" />
                          <span>ব্যাক</span>
                        </button>

                        <div className="w-10 h-10 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
                          <UsersRound className="w-5 h-5" />
                        </div>

                        <div className="min-w-0">
                          <p className="text-sm font-bold text-slate-900 truncate">
                            {activeGroup.name}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate tabular-nums">
                            {toBnDigits(activeGroup.memberIds.length)} জন সদস্য
                            {(() => {
                              const onlineCnt = (activeGroup.members || []).filter(
                                (gm) =>
                                  gm.id !== member.id &&
                                  (presenceMap[gm.id]?.isOnline ?? gm.isOnline),
                              ).length;
                              return onlineCnt > 0 ? (
                                <span className="text-emerald-600 font-semibold">
                                  {' · '}
                                  {toBnDigits(onlineCnt)} জন সক্রিয়
                                </span>
                              ) : null;
                            })()}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setGroupRenameInput(activeGroup.name);
                          setGroupAddMemberSearch('');
                          setConfirmLeaveGroup(false);
                          setGroupInfoOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Users className="w-3.5 h-3.5" />
                        <span>গ্রুপ তথ্য</span>
                      </button>
                    </div>

                    {/* Group Messages Feed */}
                    <div
                      ref={groupChatScrollRef}
                      className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/40"
                    >
                      {groupMsgsLoading && groupMessages.length === 0 ? (
                        <div className="py-12 text-center text-xs text-slate-500">
                          গ্রুপ মেসেজ লোড হচ্ছে...
                        </div>
                      ) : groupMessages.length === 0 ? (
                        <div className="py-12 text-center text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
                          “{activeGroup.name}” গ্রুপে প্রথম মেসেজ, ছবি বা ভয়েস পাঠিয়ে আলোচনা শুরু করুন!
                        </div>
                      ) : (
                        groupMessages.map((msg) => {
                          if (msg.kind === 'system') {
                            return (
                              <div key={msg.id} className="flex justify-center py-1">
                                <span className="text-[11px] text-slate-500 bg-slate-100 px-3 py-1 rounded-full text-center">
                                  {msg.text}
                                </span>
                              </div>
                            );
                          }

                          const isMine = msg.fromMemberId === member.id;
                          const isSending = msg.localStatus === 'sending';
                          const isFailed = msg.localStatus === 'failed';

                          return (
                            <div
                              key={msg.id}
                              className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                            >
                              {!isMine ? (
                                <div className="flex items-center gap-1.5 mb-1 px-1">
                                  <MemberAvatar
                                    src={msg.fromPhotoUrl}
                                    photoVisible={Boolean(msg.fromPhotoUrl)}
                                    alt={msg.fromName}
                                    className="w-5 h-5 rounded-full border border-slate-200 bg-white"
                                  />
                                  <span className="text-[11px] font-semibold text-slate-600">
                                    {msg.fromName}
                                  </span>
                                </div>
                              ) : null}

                              <div
                                className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed whitespace-pre-line ${
                                  isMine
                                    ? isFailed
                                      ? 'bg-red-600 text-white rounded-br-sm'
                                      : 'bg-indigo-600 text-white rounded-br-sm'
                                    : 'bg-white border border-slate-200 text-slate-800 rounded-bl-sm shadow-2xs'
                                }`}
                              >
                                {msg.kind === 'image' && msg.imageUrl ? (
                                  <div className="space-y-1.5">
                                    <img
                                      src={msg.imageUrl}
                                      alt="গ্রুপ ছবি"
                                      onClick={() => setPreviewImageModal(msg.imageUrl || null)}
                                      className="max-h-60 w-auto rounded-xl object-cover cursor-pointer border border-black/10"
                                    />
                                    {msg.text && msg.text !== '📷 ছবি পাঠিয়েছেন' ? (
                                      <p className="pt-0.5">{msg.text}</p>
                                    ) : null}
                                  </div>
                                ) : msg.kind === 'voice' && msg.audioUrl ? (
                                  <div className="space-y-1">
                                    <audio
                                      controls
                                      preload="metadata"
                                      src={msg.audioUrl}
                                      className="h-9 max-w-[220px] sm:max-w-[260px]"
                                    />
                                    <p
                                      className={`text-[10px] tabular-nums ${
                                        isMine ? 'text-indigo-100' : 'text-slate-500'
                                      }`}
                                    >
                                      ভয়েস মেসেজ
                                      {typeof msg.audioDurationSec === 'number'
                                        ? ` · ${formatAudioClockBn(msg.audioDurationSec)}`
                                        : ''}
                                    </p>
                                  </div>
                                ) : (
                                  <span>{msg.text}</span>
                                )}

                                {isMine && isSending ? (
                                  <span className="inline-flex items-center ml-2 align-bottom float-right mt-1">
                                    <span
                                      className="inline-block w-3 h-3 rounded-full border-[1.75px] border-white/90 border-t-transparent animate-spin"
                                      aria-label="পাঠানো হচ্ছে"
                                    />
                                  </span>
                                ) : isMine && isFailed ? (
                                  <div className="mt-1">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void dispatchOptimisticGroupMessage(
                                          activeGroup.id,
                                          {
                                            kind:
                                              msg.kind === 'image' || msg.kind === 'voice'
                                                ? msg.kind
                                                : 'text',
                                            text: msg.text,
                                            imageUrl: msg.imageUrl,
                                            audioUrl: msg.audioUrl,
                                            audioDurationSec: msg.audioDurationSec,
                                          },
                                          msg.id,
                                        )
                                      }
                                      className="text-[10px] font-bold underline text-white/95 cursor-pointer"
                                    >
                                      আবার পাঠান
                                    </button>
                                  </div>
                                ) : null}
                              </div>

                              <span className="text-[10px] text-slate-400 mt-1 px-1 tabular-nums">
                                {formatBnTime(msg.createdAt)}
                              </span>
                            </div>
                          );
                        })
                      )}
                    </div>

                    {/* Group Composer */}
                    <div className="border-t border-slate-200 bg-white">
                      {recordingTarget === 'group' ? (
                        <div className="p-3 flex items-center justify-between gap-2 bg-rose-50/90">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="w-2.5 h-2.5 rounded-full bg-rose-600 animate-pulse shrink-0" />
                            <span className="text-xs sm:text-sm font-bold text-rose-900 tabular-nums">
                              রেকর্ড হচ্ছে... {formatAudioClockBn(recordingSec)}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={cancelVoiceRecording}
                              className="px-3 py-2 min-h-[38px] text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-full hover:bg-slate-100 cursor-pointer"
                            >
                              বাতিল
                            </button>
                            <button
                              type="button"
                              onClick={finishAndSendVoiceRecording}
                              className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[38px] text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-full cursor-pointer"
                            >
                              <Square className="w-3 h-3 fill-current" />
                              <span>ভয়েস পাঠান</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <form onSubmit={handleSendGroupMessage} className="p-3 flex items-center gap-1.5 sm:gap-2">
                          <button
                            type="button"
                            disabled={dmImageBusy}
                            onClick={() => composerImageInputRef.current?.click()}
                            title="ছবি পাঠান"
                            aria-label="ছবি পাঠান"
                            className="w-10 h-10 rounded-full flex items-center justify-center text-slate-600 hover:bg-slate-100 hover:text-indigo-700 shrink-0 cursor-pointer disabled:opacity-50"
                          >
                            {dmImageBusy ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <ImageIcon className="w-5 h-5" />
                            )}
                          </button>

                          <button
                            type="button"
                            disabled={voiceSending}
                            onClick={() => void startVoiceRecording('group')}
                            title="ভয়েস মেসেজ রেকর্ড করুন"
                            aria-label="ভয়েস মেসেজ রেকর্ড করুন"
                            className="w-10 h-10 rounded-full flex items-center justify-center text-slate-600 hover:bg-rose-50 hover:text-rose-600 shrink-0 cursor-pointer disabled:opacity-50"
                          >
                            {voiceSending ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Mic className="w-5 h-5" />
                            )}
                          </button>

                          <input
                            type="text"
                            maxLength={1500}
                            value={groupMsgText}
                            onChange={(e) => setGroupMsgText(e.target.value)}
                            placeholder={`${activeGroup.name}-এ মেসেজ লিখুন...`}
                            className="flex-1 min-w-0 px-3.5 py-2.5 min-h-[42px] text-sm border border-slate-300 rounded-full focus:border-indigo-700 focus:outline-none"
                          />
                          <button
                            type="submit"
                            disabled={!groupMsgText.trim()}
                            className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2.5 min-h-[42px] text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-full disabled:opacity-50 shrink-0 cursor-pointer"
                          >
                            {groupMsgSending ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Send className="w-3.5 h-3.5" />
                            )}
                            <span className="hidden sm:inline">পাঠান</span>
                          </button>
                        </form>
                      )}
                    </div>
                  </div>
                ) : activePartner ? (
                  /* VIEW 2A: FULL-WIDTH MESSENGER DM CONVERSATION SCREEN */
                  <div className="rounded-xl border border-slate-200 bg-white overflow-hidden flex flex-col shadow-xs min-h-[480px] max-h-[650px]">
                    {/* Messenger Conversation Top Bar */}
                    <div className="px-3.5 sm:px-4 py-3 border-b border-slate-200 bg-slate-50/90 flex items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => {
                            cancelVoiceRecording();
                            setActivePartner(null);
                            setConversationMessages([]);
                            setDmText('');
                          }}
                          aria-label="ইনবক্স তালিকায় ফিরে যান"
                          className="inline-flex items-center gap-1 px-2.5 py-2 min-h-[38px] text-xs font-bold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 shrink-0 cursor-pointer"
                        >
                          <ArrowLeft className="w-4 h-4" />
                          <span>ব্যাক</span>
                        </button>

                        {(() => {
                          const live = presenceMap[activePartner.id];
                          const mergedPartner = live
                            ? { ...activePartner, isOnline: live.isOnline, lastSeenAt: live.lastSeenAt }
                            : activePartner;
                          const presence = formatPresenceStatus(mergedPartner);
                          return (
                            <>
                              <div className="relative shrink-0">
                                <MemberAvatar
                                  src={mergedPartner.photoUrl}
                                  photoVisible={mergedPartner.photoVisible}
                                  alt={mergedPartner.name}
                                  className="w-10 h-10 rounded-full border border-slate-200 bg-white"
                                />
                                {presence.isOnline ? (
                                  <span
                                    className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white"
                                    title="সক্রিয় আছেন"
                                  />
                                ) : null}
                              </div>

                              <div className="min-w-0">
                                <p className="text-sm font-bold text-slate-900 truncate">
                                  {mergedPartner.name}
                                </p>
                                <p className="text-[11px] text-slate-500 truncate tabular-nums">
                                  {presence.isOnline ? (
                                    <span className="text-emerald-600 font-semibold">সক্রিয় আছেন</span>
                                  ) : presence.label ? (
                                    <span>{presence.label}</span>
                                  ) : (
                                    <span>{mergedPartner.memberNo}</span>
                                  )}
                                  {conversationState.requestStatus === 'accepted'
                                    ? ' · যুক্ত আছেন'
                                    : conversationState.requestStatus === 'pending'
                                      ? ' · মেসেজ রিকোয়েস্ট'
                                      : conversationState.requestStatus === 'rejected'
                                        ? ' · রিজেক্ট করা হয়েছে'
                                        : mergedPartner.area
                                          ? ` · ${mergedPartner.area}`
                                          : ''}
                                </p>
                              </div>
                            </>
                          );
                        })()}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            navigate(`/member/${activePartner.username || activePartner.id}`)
                          }
                          className="px-2.5 py-2 min-h-[38px] text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer"
                        >
                          প্রোফাইল
                        </button>
                      </div>
                    </div>

                    {/* Chat Messages Feed */}
                    <div
                      ref={chatScrollRef}
                      className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/40"
                    >
                      {conversationLoading && conversationMessages.length === 0 ? (
                        <div className="py-12 text-center text-xs text-slate-500">
                          মেসেজ লোড হচ্ছে...
                        </div>
                      ) : conversationMessages.length === 0 ? (
                        <div className="py-12 text-center text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
                          {activePartner.name}-কে আপনার প্রথম মেসেজ, ছবি বা ভয়েস পাঠান। তিনি রিকোয়েস্ট এক্সেপ্ট করলে নিয়মিত চ্যাট করতে পারবেন।
                        </div>
                      ) : (
                        conversationMessages.map((msg) => {
                          const isMine = msg.fromMemberId === member.id;

                          if (msg.kind === 'call') {
                            const isMissed = msg.callOutcome === 'missed';
                            const durationWords =
                              typeof msg.callDurationSec === 'number' && msg.callDurationSec > 0
                                ? formatCallDurationWordsBn(msg.callDurationSec)
                                : '';
                            return (
                              <div
                                key={msg.id}
                                className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                              >
                                <div
                                  className={`max-w-[85%] sm:max-w-[75%] rounded-2xl border px-3.5 py-2.5 flex items-center gap-3 shadow-2xs ${
                                    isMissed
                                      ? 'bg-rose-50/90 border-rose-200 text-rose-950'
                                      : 'bg-white border-emerald-200 text-slate-900'
                                  }`}
                                >
                                  <span
                                    className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                                      isMissed
                                        ? 'bg-rose-100 text-rose-600'
                                        : 'bg-emerald-100 text-emerald-700'
                                    }`}
                                  >
                                    {isMissed ? (
                                      <PhoneMissed className="w-4 h-4" />
                                    ) : (
                                      <PhoneCall className="w-4 h-4" />
                                    )}
                                  </span>

                                  <div className="min-w-0 flex-1 space-y-0.5">
                                    <p
                                      className={`text-xs sm:text-sm font-bold leading-snug ${
                                        isMissed ? 'text-rose-800' : 'text-slate-900'
                                      }`}
                                    >
                                      {isMissed ? 'মিস কল' : 'অডিও কল'}
                                    </p>
                                    <p className="text-[11px] text-slate-600 leading-snug tabular-nums">
                                      {isMissed
                                        ? isMine
                                          ? 'কলটি রিসিভ করা হয়নি'
                                          : 'আপনি কলটি মিস করেছেন'
                                        : durationWords
                                          ? `কথা হয়েছে: ${durationWords}`
                                          : msg.text}
                                    </p>
                                  </div>

                                </div>
                                <span className="text-[10px] text-slate-400 mt-1 px-1 tabular-nums">
                                  {formatBnTime(msg.createdAt)}
                                </span>
                              </div>
                            );
                          }

                          const isSending = msg.localStatus === 'sending';
                          const isFailed = msg.localStatus === 'failed';
                          const isSeen = !msg.localStatus && Boolean(msg.readAt);
                          return (
                            <div
                              key={msg.id}
                              className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                            >
                              <div
                                className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed whitespace-pre-line ${
                                  isMine
                                    ? isFailed
                                      ? 'bg-red-600 text-white rounded-br-sm'
                                      : 'bg-blue-700 text-white rounded-br-sm'
                                    : 'bg-white border border-slate-200 text-slate-800 rounded-bl-sm shadow-2xs'
                                }`}
                              >
                                {msg.kind === 'image' && msg.imageUrl ? (
                                  <div className="space-y-1.5">
                                    <img
                                      src={msg.imageUrl}
                                      alt="ইনবক্স ছবি"
                                      onClick={() => setPreviewImageModal(msg.imageUrl || null)}
                                      className="max-h-60 w-auto rounded-xl object-cover cursor-pointer border border-black/10"
                                    />
                                    {msg.text && msg.text !== '📷 ছবি পাঠিয়েছেন' ? (
                                      <p className="pt-0.5">{msg.text}</p>
                                    ) : null}
                                  </div>
                                ) : msg.kind === 'voice' && msg.audioUrl ? (
                                  <div className="space-y-1">
                                    <audio
                                      controls
                                      preload="metadata"
                                      src={msg.audioUrl}
                                      className="h-9 max-w-[220px] sm:max-w-[260px]"
                                    />
                                    <p
                                      className={`text-[10px] tabular-nums ${
                                        isMine ? 'text-blue-100' : 'text-slate-500'
                                      }`}
                                    >
                                      ভয়েস মেসেজ
                                      {typeof msg.audioDurationSec === 'number'
                                        ? ` · ${formatAudioClockBn(msg.audioDurationSec)}`
                                        : ''}
                                    </p>
                                  </div>
                                ) : (
                                  <span>{msg.text}</span>
                                )}

                                {isMine ? (
                                  <span className="inline-flex items-center gap-1 ml-2 align-bottom float-right mt-1">
                                    {isSending ? (
                                      <span
                                        className="inline-block w-3 h-3 rounded-full border-[1.75px] border-white/90 border-t-transparent animate-spin"
                                        aria-label="মেসেজ যাচ্ছে"
                                        title="মেসেজ যাচ্ছে..."
                                      />
                                    ) : isFailed ? (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void dispatchOptimisticDm(
                                            activePartner.id,
                                            msg.text,
                                            msg.id,
                                            {
                                              kind:
                                                msg.kind === 'image' || msg.kind === 'voice'
                                                  ? msg.kind
                                                  : 'text',
                                              imageUrl: msg.imageUrl,
                                              audioUrl: msg.audioUrl,
                                              audioDurationSec: msg.audioDurationSec,
                                            },
                                          )
                                        }
                                        className="text-[10px] font-bold underline text-white/95 cursor-pointer"
                                      >
                                        আবার পাঠান
                                      </button>
                                    ) : isSeen ? (
                                      <CheckCheck
                                        className="w-3.5 h-3.5 text-emerald-300"
                                        aria-label="সিন হয়েছে"
                                      />
                                    ) : (
                                      <CheckCheck
                                        className="w-3.5 h-3.5 text-white/75"
                                        aria-label="পাঠানো হয়েছে"
                                      />
                                    )}
                                  </span>
                                ) : null}
                              </div>
                              <span className="text-[10px] text-slate-400 mt-1 px-1 tabular-nums flex items-center gap-1">
                                <span>{formatBnTime(msg.createdAt)}</span>
                                {isMine && isSending ? (
                                  <span className="text-blue-600 font-medium">· যাচ্ছে...</span>
                                ) : isMine && isFailed ? (
                                  <span className="text-red-600 font-semibold">· পাঠানো যায়নি</span>
                                ) : isMine && isSeen ? (
                                  <span className="text-emerald-600 font-semibold">· সিন</span>
                                ) : null}
                              </span>
                            </div>
                          );
                        })
                      )}
                    </div>

                    {/* Bottom Bar: Accept/Reject Request OR Locked Notice OR Messenger Composer */}
                    {conversationState.requestStatus === 'pending' &&
                    conversationState.recipientId === member.id ? (
                      <div className="p-4 border-t border-amber-200 bg-amber-50/90 space-y-3">
                        <p className="text-xs sm:text-sm font-semibold text-amber-950 text-center">
                          {activePartner.name} আপনাকে একটি মেসেজ রিকোয়েস্ট পাঠিয়েছেন। কথোপকথন চালু করতে এক্সেপ্ট করুন।
                        </p>
                        <div className="flex items-center justify-center gap-3">
                          <button
                            type="button"
                            disabled={requestActionBusy}
                            onClick={() => void handleDmRequestAction(activePartner.id, 'reject')}
                            className="flex-1 max-w-[160px] inline-flex items-center justify-center gap-1.5 py-2.5 min-h-[42px] text-xs font-semibold text-red-700 bg-white border border-red-300 hover:bg-red-50 rounded-xl disabled:opacity-60 cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                            <span>রিজেক্ট করুন</span>
                          </button>
                          <button
                            type="button"
                            disabled={requestActionBusy}
                            onClick={() => void handleDmRequestAction(activePartner.id, 'accept')}
                            className="flex-1 max-w-[180px] inline-flex items-center justify-center gap-1.5 py-2.5 min-h-[42px] text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl disabled:opacity-60 cursor-pointer"
                          >
                            <Check className="w-4 h-4" />
                            <span>এক্সেপ্ট করুন</span>
                          </button>
                        </div>
                      </div>
                    ) : conversationState.requestStatus === 'rejected' ? (
                      <div className="p-4 border-t border-red-200 bg-red-50/80 text-center text-xs sm:text-sm font-medium text-red-800">
                        এই মেসেজ রিকোয়েস্টটি রিজেক্ট করা হয়েছে — তাই আর কথোপকথন করা যাবে না।
                      </div>
                    ) : (
                      <div className="border-t border-slate-200 bg-white">
                        {conversationState.requestStatus === 'none' ? (
                          <div className="px-4 py-2 bg-blue-50/70 border-b border-blue-100 text-[11px] text-blue-800">
                            প্রথম মেসেজটি {activePartner.name}-এর “মেসেজ রিকোয়েস্ট”-এ যাবে; তিনি এক্সেপ্ট করলে নিয়মিত চ্যাট করতে পারবেন।
                          </div>
                        ) : conversationState.requestStatus === 'pending' &&
                          conversationState.initiatorId === member.id ? (
                          <div className="px-4 py-2 bg-amber-50/70 border-b border-amber-100 text-[11px] text-amber-900">
                            মেসেজ রিকোয়েস্ট পাঠানো হয়েছে — {activePartner.name} এক্সেপ্ট করলে নিয়মিত চ্যাট করতে পারবেন।
                          </div>
                        ) : null}

                        {recordingTarget === 'dm' ? (
                          <div className="p-3 flex items-center justify-between gap-2 bg-rose-50/90">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-2.5 h-2.5 rounded-full bg-rose-600 animate-pulse shrink-0" />
                              <span className="text-xs sm:text-sm font-bold text-rose-900 tabular-nums">
                                রেকর্ড হচ্ছে... {formatAudioClockBn(recordingSec)}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={cancelVoiceRecording}
                                className="px-3 py-2 min-h-[38px] text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-full hover:bg-slate-100 cursor-pointer"
                              >
                                বাতিল
                              </button>
                              <button
                                type="button"
                                onClick={finishAndSendVoiceRecording}
                                className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[38px] text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-full cursor-pointer"
                              >
                                <Square className="w-3 h-3 fill-current" />
                                <span>ভয়েস পাঠান</span>
                              </button>
                            </div>
                          </div>
                        ) : (
                          <form onSubmit={handleSendDm} className="p-3 flex items-center gap-1.5 sm:gap-2">
                            <button
                              type="button"
                              disabled={dmImageBusy}
                              onClick={() => composerImageInputRef.current?.click()}
                              title="ছবি পাঠান"
                              aria-label="ছবি পাঠান"
                              className="w-10 h-10 rounded-full flex items-center justify-center text-slate-600 hover:bg-slate-100 hover:text-blue-700 shrink-0 cursor-pointer disabled:opacity-50"
                            >
                              {dmImageBusy ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <ImageIcon className="w-5 h-5" />
                              )}
                            </button>

                            <button
                              type="button"
                              disabled={voiceSending}
                              onClick={() => void startVoiceRecording('dm')}
                              title="ভয়েস মেসেজ রেকর্ড করুন"
                              aria-label="ভয়েস মেসেজ রেকর্ড করুন"
                              className="w-10 h-10 rounded-full flex items-center justify-center text-slate-600 hover:bg-rose-50 hover:text-rose-600 shrink-0 cursor-pointer disabled:opacity-50"
                            >
                              {voiceSending ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Mic className="w-5 h-5" />
                              )}
                            </button>

                            <input
                              type="text"
                              maxLength={1500}
                              value={dmText}
                              onChange={(e) => setDmText(e.target.value)}
                              placeholder={`${activePartner.name}-কে মেসেজ লিখুন...`}
                              className="flex-1 min-w-0 px-3.5 py-2.5 min-h-[42px] text-sm border border-slate-300 rounded-full focus:border-blue-700 focus:outline-none"
                            />
                            <button
                              type="submit"
                              disabled={!dmText.trim()}
                              className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2.5 min-h-[42px] text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-full disabled:opacity-50 shrink-0 cursor-pointer"
                            >
                              {dmSending ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Send className="w-3.5 h-3.5" />
                              )}
                              <span className="hidden sm:inline">পাঠান</span>
                            </button>
                          </form>
                        )}
                      </div>
                    )}
                  </div>
                ) : null}
              </>
            ) : null}

            {/* 1B. INVITE & REFERRAL LINK WORKSPACE */}
            {activeSection === 'invite' ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5 shadow-xs">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <h3 className="text-base sm:text-lg font-bold text-slate-900">
                        আপনার ব্যক্তিগত ইনভাইট লিংক
                      </h3>
                      <p className="text-xs sm:text-sm text-slate-600 max-w-2xl leading-relaxed">
                        এই লিংক বন্ধুদের সাথে শেয়ার করুন। লিংকটি ব্যবহার করে কেউ বায়োডাটা জমা দিয়ে সদস্য হলে স্বয়ংক্রিয়ভাবে আপনার রেফারেন্স হিসেবে যুক্ত হবে এবং রেফারেন্স র‍্যাংকিংয়ে আপনার অবস্থান দেখাবে।
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate('/referral-ranking')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg whitespace-nowrap cursor-pointer"
                    >
                      <Trophy className="w-3.5 h-3.5" />
                      <span>রেফারেন্স র‍্যাংকিং দেখুন</span>
                    </button>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 flex flex-col sm:flex-row sm:items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={memberInviteUrl}
                      onFocus={(e) => e.currentTarget.select()}
                      aria-label="আপনার ইনভাইট লিংক"
                      className="flex-1 min-w-0 bg-transparent text-xs sm:text-sm font-mono text-slate-800 px-2 py-1 focus:outline-none"
                    />
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(memberInviteUrl);
                            setInviteCopied(true);
                            showToast('ইনভাইট লিংক কপি হয়েছে!');
                            window.setTimeout(() => setInviteCopied(false), 2400);
                          } catch {
                            showToast('লিংক কপি করা যায়নি', 'error');
                          }
                        }}
                        className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[38px] text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
                          inviteCopied
                            ? 'bg-emerald-600 text-white'
                            : 'bg-blue-700 hover:bg-blue-800 text-white'
                        }`}
                      >
                        {inviteCopied ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{inviteCopied ? 'কপি হয়েছে' : 'লিংক কপি করুন'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setShareModalData({
                            title: `চিরকুমার সংঘ বাংলাদেশ-এ যোগ দিন (${member.name}-এর ইনভাইট)`,
                            summary: `${member.name} (${member.memberNo}) আপনাকে চিরকুমার সংঘ বাংলাদেশে যোগ দিতে আমন্ত্রণ জানিয়েছেন।`,
                            url: memberInviteUrl,
                          })
                        }
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-blue-700 bg-white border border-blue-200 hover:bg-blue-50 rounded-lg cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>শেয়ার</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                    <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                      <p className="text-[11px] text-slate-500 font-medium">আপনার রেফারেন্স কোড</p>
                      <p className="text-base font-bold text-slate-900 tabular-nums mt-0.5 truncate">
                        {member.username ? `@${member.username}` : member.memberNo}
                      </p>
                      {member.username ? (
                        <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                          সদস্য নং: {member.memberNo}
                        </p>
                      ) : null}
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                      <p className="text-[11px] text-slate-500 font-medium">আপনার মাধ্যমে যুক্ত সদস্য</p>
                      <p className="text-base font-bold text-blue-700 tabular-nums mt-0.5">
                        {toBnDigits(myReferralStats.referredMembers.length)} জন
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                      <p className="text-[11px] text-slate-500 font-medium">বর্তমান র‍্যাংকিং অবস্থান</p>
                      <p className="text-base font-bold text-emerald-700 tabular-nums mt-0.5">
                        {myReferralStats.rank
                          ? `#${toBnDigits(myReferralStats.rank)} (মোট ${toBnDigits(myReferralStats.totalActiveReferrers)} জনে)`
                          : 'এখনো কোনো রেফার নেই'}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Referred Members List */}
                <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs">
                  <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2">
                    <h4 className="text-sm font-bold text-slate-900">
                      আপনার ইনভাইটে যুক্ত সদস্যবৃন্দ ({toBnDigits(myReferralStats.referredMembers.length)} জন)
                    </h4>
                    <span className="text-xs text-slate-500">সর্বশেষ যুক্ত তালিকা</span>
                  </div>

                  {myReferralStats.referredMembers.length === 0 ? (
                    <div className="p-8 text-center space-y-2">
                      <Gift className="w-9 h-9 text-slate-300 mx-auto" />
                      <p className="text-sm font-semibold text-slate-800">
                        এখনো কেউ আপনার লিংক ব্যবহার করে যোগ দেয়নি
                      </p>
                      <p className="text-xs text-slate-500 max-w-md mx-auto">
                        উপরের ইনভাইট লিংকটি কপি করে মেসেঞ্জার, হোয়াটসঅ্যাপ বা ফেসবুকে বন্ধুদের সাথে শেয়ার করুন।
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {myReferralStats.referredMembers.map((rm) => (
                        <button
                          key={rm.id}
                          type="button"
                          onClick={() => navigate(`/member/${rm.username || rm.id}`)}
                          className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <MemberAvatar
                              src={rm.photoUrl}
                              photoVisible={rm.photoVisible}
                              alt={rm.name}
                              className="w-10 h-10 rounded-full border border-slate-200 bg-white shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-slate-900 truncate">{rm.name}</p>
                              <p className="text-xs text-slate-500 truncate tabular-nums">
                                {rm.memberNo} · {rm.area} · যোগদান: {formatBnDate(rm.joinedAt)}
                              </p>
                            </div>
                          </div>
                          <span className="text-xs font-semibold text-blue-700 shrink-0">
                            প্রোফাইল →
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : null}

            {/* 2. LETTERS ("চিঠি ও উত্তর") WORKSPACE */}
            {activeSection === 'letters' ? (
              <div className="space-y-4">
                {/* Copy Your Chithi Link Top Card */}
                <div className="rounded-xl border border-indigo-200 bg-white p-4 sm:p-5 space-y-3 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-slate-900">কপি ইউর চিঠি লিংক</p>
                      <p className="text-xs text-slate-500">
                        এই লিংক শেয়ার করলে যে কেউ আপনাকে সুন্দর কাগজের ডিজাইনে চিঠি পাঠাতে পারবে
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        navigate(`/letter/${encodeURIComponent(member.username || member.id)}`)
                      }
                      className="text-xs font-semibold text-indigo-700 hover:underline cursor-pointer"
                    >
                      চিঠির পাতা দেখুন →
                    </button>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-2 flex flex-col sm:flex-row sm:items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={memberLetterUrl}
                      onFocus={(e) => e.currentTarget.select()}
                      aria-label="আপনার চিঠি লিংক"
                      className="flex-1 min-w-0 bg-transparent text-xs sm:text-sm font-mono text-slate-800 px-2 py-1 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleCopyLetterLink}
                      className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[38px] text-xs font-semibold rounded-lg shrink-0 cursor-pointer transition-colors ${
                        letterLinkCopied
                          ? 'bg-emerald-600 text-white'
                          : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                      }`}
                    >
                      {letterLinkCopied ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{letterLinkCopied ? 'কপি হয়েছে' : 'কপি করুন'}</span>
                    </button>
                  </div>
                </div>

                <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs sm:text-sm text-blue-900">
                  এই চিঠিগুলোর প্রেরককে সরাসরি উত্তর পাঠানো যায় না — তবে আপনি প্রেরকের নামের ওপর ক্লিক করে চিঠি পড়তে, উত্তর লিখে ছবি ডাউনলোড ও সোশ্যাল মিডিয়ায় শেয়ার করতে পারবেন।
                </div>

                {lettersLoading && letters.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
                    চিঠি লোড হচ্ছে...
                  </div>
                ) : letters.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 bg-white p-10 text-center space-y-3 shadow-xs">
                    <MailOpen className="w-10 h-10 text-slate-300 mx-auto" />
                    <h3 className="text-base font-bold text-slate-900">এখনো কোনো চিঠি আসেনি</h3>
                    <p className="text-xs sm:text-sm text-slate-600 max-w-md mx-auto">
                      উপরের আপনার চিঠি লিংকটি কপি করে ফেসবুক বা বন্ধুদের সাথে শেয়ার করুন — যারা চিঠি পাঠাবে তাদের নাম এখানে দেখাবে।
                    </p>
                  </div>
                ) : (() => {
                  const openedLetter = selectedLetterId
                    ? letters.find((l) => l.id === selectedLetterId) || null
                    : null;

                  if (openedLetter) {
                    const isEditingReply =
                      editingReplyId === openedLetter.id || !openedLetter.replyText;
                    const draftVal =
                      replyDrafts[openedLetter.id] ?? openedLetter.replyText ?? '';

                    return (
                      <div className="space-y-4">
                        {/* Opened Letter Top Action Bar */}
                        <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <button
                              type="button"
                              onClick={() => setSelectedLetterId(null)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer shrink-0"
                            >
                              <ArrowLeft className="w-3.5 h-3.5" />
                              <span>সব প্রেরক</span>
                            </button>
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-slate-900 truncate">
                                প্রেরক: {openedLetter.senderName}
                              </p>
                              <p className="text-[11px] text-slate-500 tabular-nums">
                                {formatBnDate(openedLetter.createdAt.slice(0, 10))} ·{' '}
                                {formatBnTime(openedLetter.createdAt)} ·{' '}
                                {getLetterDesignLabel(openedLetter.designId)}
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={letterImageBusy}
                              onClick={() => void handleDownloadLetterImage(openedLetter)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg disabled:opacity-60 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>{letterImageBusy ? 'অপেক্ষা...' : 'ছবি ডাউনলোড'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openLetterShare(openedLetter)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 min-h-[36px] text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer"
                            >
                              <Share2 className="w-3.5 h-3.5" />
                              <span>ছবি শেয়ার করুন</span>
                            </button>

                            {confirmDeleteLetterId === openedLetter.id ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={deletingLetterId === openedLetter.id}
                                  onClick={() => void handleDeleteLetter(openedLetter.id)}
                                  className="px-3 py-1.5 min-h-[36px] text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer"
                                >
                                  {deletingLetterId === openedLetter.id ? 'মুছছে...' : 'নিশ্চিত মুছুন'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteLetterId(null)}
                                  className="px-2.5 py-1.5 min-h-[36px] text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                                >
                                  বাতিল
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteLetterId(openedLetter.id)}
                                aria-label="চিঠি মুছুন"
                                className="p-2 min-h-[36px] text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-lg border border-slate-200 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Chithi Dark-Stage Visual Card */}
                        <LetterPaperShowcase
                          designId={openedLetter.designId}
                          senderName={openedLetter.senderName}
                          recipientName={member.name}
                          message={openedLetter.message}
                          replyText={openedLetter.replyText}
                          recipientLetterUrl={memberLetterUrl}
                          onOpenRecipientLink={() =>
                            navigate(`/letter/${encodeURIComponent(member.username || member.id)}`)
                          }
                        />

                        {/* Reply Editor Card (Saved onto visual letter card for Social Sharing) */}
                        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 shadow-xs">
                          {openedLetter.replyText && editingReplyId !== openedLetter.id ? (
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <p className="text-sm font-bold text-slate-900">
                                  চিঠির সাথে আপনার উত্তর যুক্ত আছে
                                </p>
                                <p className="text-xs text-slate-500">
                                  এখন উপরের “ছবি ডাউনলোড” বা “ছবি শেয়ার করুন” বাটনে ক্লিক করে ডিজাইনটি শেয়ার করতে পারবেন।
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setReplyDrafts((prev) => ({
                                    ...prev,
                                    [openedLetter.id]: openedLetter.replyText || '',
                                  }));
                                  setEditingReplyId(openedLetter.id);
                                }}
                                className="px-3.5 py-2 min-h-[38px] text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg cursor-pointer"
                              >
                                উত্তর পরিবর্তন করুন
                              </button>
                            </div>
                          ) : null}

                          {isEditingReply ? (
                            <form
                              onSubmit={(e) => void handleReplySubmit(openedLetter, e, true)}
                              className="space-y-2.5"
                            >
                              <label
                                htmlFor={`reply-${openedLetter.id}`}
                                className="block text-xs sm:text-sm font-semibold text-slate-800"
                              >
                                সোশ্যাল মিডিয়ায় শেয়ারের জন্য উত্তর লিখুন (প্রেরককে সরাসরি পাঠানো হয় না)
                              </label>
                              <textarea
                                id={`reply-${openedLetter.id}`}
                                rows={3}
                                maxLength={2000}
                                value={draftVal}
                                onChange={(e) =>
                                  setReplyDrafts((prev) => ({
                                    ...prev,
                                    [openedLetter.id]: e.target.value,
                                  }))
                                }
                                placeholder="এখানে আপনার উত্তর লিখুন..."
                                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:outline-none"
                              />
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="submit"
                                  disabled={replyBusyId === openedLetter.id}
                                  className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[38px] text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg disabled:opacity-60 cursor-pointer"
                                >
                                  {replyBusyId === openedLetter.id ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Share2 className="w-3.5 h-3.5" />
                                  )}
                                  <span>
                                    {replyBusyId === openedLetter.id
                                      ? 'সেভ হচ্ছে...'
                                      : 'উত্তর লিখে ছবি শেয়ার করুন'}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  disabled={replyBusyId === openedLetter.id}
                                  onClick={(e) => void handleReplySubmit(openedLetter, e, false)}
                                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg disabled:opacity-60 cursor-pointer"
                                >
                                  {replyBusyId === openedLetter.id ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Check className="w-3.5 h-3.5" />
                                  )}
                                  <span>{replyBusyId === openedLetter.id ? 'সেভ হচ্ছে...' : 'শুধু সেভ করুন'}</span>
                                </button>
                                {openedLetter.replyText ? (
                                  <button
                                    type="button"
                                    onClick={() => setEditingReplyId(null)}
                                    className="px-3.5 py-2 min-h-[38px] text-xs font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer"
                                  >
                                    বাতিল
                                  </button>
                                ) : null}
                              </div>
                            </form>
                          ) : null}
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs">
                      <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-slate-900">
                          যারা চিঠি পাঠিয়েছে ({toBnDigits(letters.length)} জন)
                        </h3>
                        <span className="text-xs text-slate-500">পড়তে নামে ক্লিক করুন</span>
                      </div>

                      <div className="divide-y divide-slate-100">
                        {letters.map((letter) => (
                          <button
                            key={letter.id}
                            type="button"
                            onClick={() => openLetterCard(letter)}
                            className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-slate-50 transition-colors cursor-pointer"
                          >
                            <div className="flex items-center gap-3.5 min-w-0">
                              <div
                                className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${
                                  !letter.readByRecipient
                                    ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                    : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {getInitials(letter.senderName)}
                              </div>
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-sm sm:text-base font-bold text-slate-900 truncate">
                                    {letter.senderName}
                                  </span>
                                  {!letter.readByRecipient ? (
                                    <span className="text-xs font-bold text-amber-700">· নতুন</span>
                                  ) : null}
                                  {letter.replyText ? (
                                    <span className="text-xs font-semibold text-blue-700">
                                      · উত্তর লেখা আছে
                                    </span>
                                  ) : null}
                                </div>
                                <p className="text-xs text-slate-500 truncate tabular-nums">
                                  {formatBnDate(letter.createdAt.slice(0, 10))} ·{' '}
                                  {formatBnTime(letter.createdAt)} ·{' '}
                                  {getLetterDesignLabel(letter.designId)}
                                </p>
                              </div>
                            </div>

                            <span className="text-xs font-semibold text-indigo-700 shrink-0">
                              চিঠি খুলুন →
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>
            ) : null}

            {/* 3. SHARE USERNAME WORKSPACE */}
            {activeSection === 'username' ? (
              <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5 shadow-xs max-w-2xl">
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-slate-900">
                    প্রোফাইল শেয়ারের জন্য নিজস্ব ইউজারনেম সেট করুন
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    এই ইউজারনেম শুধু আপনার প্রোফাইল লিংক শেয়ার করার জন্য — মূল ডাটাবেইজ এবং আপনার সদস্য নম্বর (
                    <span className="font-semibold">{member.memberNo}</span>) আগের মতোই থাকবে।
                  </p>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-slate-500">আপনার বর্তমান শেয়ার লিংক</p>
                    <p className="text-xs sm:text-sm font-mono text-blue-800 break-all">
                      {buildShareUrl(
                        `/member/${usernameInput.trim().replace(/^@+/, '').toLowerCase() || member.username || member.id}`,
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(memberShareUrl);
                        setUsernameCopied(true);
                        showToast('শেয়ার লিংক কপি হয়েছে');
                        window.setTimeout(() => setUsernameCopied(false), 2000);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                    >
                      {usernameCopied ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{usernameCopied ? 'কপি হয়েছে' : 'কপি'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setShareModalData({
                          title: `${member.name} (${member.memberNo}) — চিরকুমার সংঘ বাংলাদেশ`,
                          summary: `${member.profession} · ${member.area}`,
                          url: memberShareUrl,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>শেয়ার</span>
                    </button>
                  </div>
                </div>

                <form onSubmit={handleUsernameSave} className="space-y-4">
                  <div>
                    <label
                      htmlFor="dash-share-username"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      ইউজারনেম (৩–৩২ অক্ষর: ইংরেজি a-z, 0-9, ., _, -)
                    </label>
                    <div className="relative">
                      <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-mono text-sm">
                        @
                      </span>
                      <input
                        id="dash-share-username"
                        type="text"
                        maxLength={32}
                        value={usernameInput}
                        onChange={(e) => setUsernameInput(e.target.value)}
                        placeholder="যেমন: rahim_cks বা tamim.bd"
                        className="w-full pl-8 pr-3.5 py-2.5 min-h-[42px] text-sm font-mono border border-slate-300 rounded-lg focus:border-blue-700 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="submit"
                      disabled={usernameBusy}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 min-h-[42px] text-xs sm:text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-60 cursor-pointer"
                    >
                      {usernameBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                      <span>{usernameBusy ? 'সেভ হচ্ছে...' : 'ইউজারনেম সেভ করুন'}</span>
                    </button>
                    {member.username ? (
                      <button
                        type="button"
                        disabled={usernameBusy}
                        onClick={async () => {
                          setUsernameBusy(true);
                          try {
                            const res = await updateMemberShareUsername(null);
                            if (res.ok) {
                              setUsernameInput('');
                              showToast('শেয়ার ইউজারনেম সরানো হয়েছে');
                            } else {
                              showToast(res.error || 'সরানো যায়নি', 'error');
                            }
                          } finally {
                            setUsernameBusy(false);
                          }
                        }}
                        className="px-4 py-2.5 min-h-[42px] text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg cursor-pointer"
                      >
                        ইউজারনেম সরান
                      </button>
                    ) : null}
                  </div>
                </form>
              </div>
            ) : null}

            {/* 4. PASSWORD CHANGE WORKSPACE */}
            {activeSection === 'password' ? (
              <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 shadow-xs max-w-xl">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                    <KeyRound className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900">পাসওয়ার্ড পরিবর্তন</h3>
                    <p className="text-xs text-slate-500">
                      {memberUsingDefaultPassword
                        ? 'বর্তমান ডিফল্ট পাসওয়ার্ড: ১২৩৪'
                        : 'আপনার অ্যাকাউন্টের পাসওয়ার্ড আপডেট করুন'}
                    </p>
                  </div>
                </div>

                {pwMessage ? (
                  <div
                    role={pwMessage.kind === 'error' ? 'alert' : 'status'}
                    className={`p-3 rounded-lg border text-xs sm:text-sm flex items-start gap-2 ${
                      pwMessage.kind === 'error'
                        ? 'bg-red-50 border-red-200 text-red-800'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    }`}
                  >
                    {pwMessage.kind === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    ) : (
                      <ShieldCheck className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    )}
                    <span>{pwMessage.text}</span>
                  </div>
                ) : null}

                <form onSubmit={handlePasswordChange} className="space-y-3.5">
                  <div>
                    <label
                      htmlFor="dash-cur-pw"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      বর্তমান পাসওয়ার্ড
                    </label>
                    <div className="relative">
                      <input
                        id="dash-cur-pw"
                        type={showCurrentPw ? 'text' : 'password'}
                        required
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        placeholder={memberUsingDefaultPassword ? '১২৩৪ লিখুন' : 'বর্তমান পাসওয়ার্ড'}
                        className="w-full pr-10 pl-3 py-2 min-h-[40px] text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowCurrentPw((v) => !v)}
                        aria-label="পাসওয়ার্ড দেখুন"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 cursor-pointer"
                      >
                        {showCurrentPw ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="dash-new-pw"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      নতুন পাসওয়ার্ড (কমপক্ষে ৪ অক্ষর)
                    </label>
                    <div className="relative">
                      <input
                        id="dash-new-pw"
                        type={showNewPw ? 'text' : 'password'}
                        required
                        minLength={4}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="নতুন পাসওয়ার্ড লিখুন"
                        className="w-full pr-10 pl-3 py-2 min-h-[40px] text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPw((v) => !v)}
                        aria-label="পাসওয়ার্ড দেখুন"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 cursor-pointer"
                      >
                        {showNewPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="dash-confirm-pw"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      নতুন পাসওয়ার্ড নিশ্চিত করুন
                    </label>
                    <input
                      id="dash-confirm-pw"
                      type={showNewPw ? 'text' : 'password'}
                      required
                      minLength={4}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="নতুন পাসওয়ার্ড আবার লিখুন"
                      className="w-full px-3 py-2 min-h-[40px] text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={pwBusy}
                    className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 min-h-[42px] text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                  >
                    {pwBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                    <span>{pwBusy ? 'সেভ হচ্ছে...' : 'পাসওয়ার্ড পরিবর্তন করুন'}</span>
                  </button>
                </form>
              </div>
            ) : null}

            {/* 5. BLOOD GROUP WORKSPACE */}
            {activeSection === 'blood' ? (
              <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 shadow-xs max-w-xl">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-lg bg-red-50 text-red-600 flex items-center justify-center shrink-0">
                    <Droplets className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900">রক্তের গ্রুপ আপডেট</h3>
                    <p className="text-xs text-slate-500">
                      জরুরি রক্ত সন্ধান তালিকায় যুক্ত হতে আপনার রক্তের গ্রুপ সেট করুন
                    </p>
                  </div>
                </div>

                <form onSubmit={handleBloodSave} className="flex flex-col sm:flex-row gap-2.5">
                  <select
                    value={bloodGroup}
                    onChange={(e) => setBloodGroup(e.target.value)}
                    aria-label="রক্তের গ্রুপ"
                    className="flex-1 px-3 py-2 min-h-[42px] text-sm bg-white border border-slate-300 rounded-lg focus:border-red-600 focus:outline-none"
                  >
                    <option value="">রক্তের গ্রুপ নির্বাচন করুন</option>
                    {BLOOD_GROUPS.map((bg) => (
                      <option key={bg} value={bg}>
                        {bg}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    disabled={bgBusy}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[42px] text-xs sm:text-sm font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 cursor-pointer shrink-0"
                  >
                    {bgBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                    <span>{bgBusy ? 'সেভ হচ্ছে...' : 'গ্রুপ সেভ করুন'}</span>
                  </button>
                </form>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {/* Printable Member Profile Sheet */}
      {!idCardOpen ? (
        <div className="hidden print:block max-w-3xl mx-auto p-6">
          <div className="rounded-2xl border border-slate-300 bg-white overflow-hidden">
            <div className="p-6 bg-blue-600 flex items-center justify-between gap-6">
              <div className="space-y-1 min-w-0">
                <p className="text-xs font-semibold text-blue-100">চিরকুমার সংঘ বাংলাদেশ</p>
                <h1 className="text-2xl font-bold text-white leading-tight">{member.name}</h1>
                <p className="text-sm text-blue-100 tabular-nums">
                  সদস্য নং: {member.memberNo}
                  {member.username ? ` · @${member.username}` : ''}
                </p>
              </div>

              <MemberAvatar
                src={member.photoUrl}
                photoVisible={member.photoVisible}
                alt={member.name}
                className="w-20 h-20 rounded-full border-2 border-white bg-white shrink-0"
                logoClassName="bg-white p-1"
              />
            </div>

            <div className="p-6 space-y-6">
              <dl className="grid grid-cols-2 gap-5 text-sm">
                <div className="flex items-start gap-2.5">
                  <Briefcase className="w-4 h-4 text-blue-600 mt-1 shrink-0" />
                  <div>
                    <dt className="text-xs font-medium text-slate-500">পেশা</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">{member.profession}</dd>
                  </div>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">বয়স</dt>
                  <dd className="mt-0.5 font-medium text-slate-900 tabular-nums">
                    {toBnDigits(member.age)} বছর
                  </dd>
                </div>
                <div className="flex items-start gap-2.5">
                  <MapPin className="w-4 h-4 text-blue-600 mt-1 shrink-0" />
                  <div>
                    <dt className="text-xs font-medium text-slate-500">এলাকা</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">{member.area}</dd>
                  </div>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">যোগদানের তারিখ</dt>
                  <dd className="mt-0.5 font-medium text-slate-900 tabular-nums">
                    {formatBnDate(member.joinedAt)}
                  </dd>
                </div>
                {member.bloodGroup ? (
                  <div className="flex items-start gap-2.5">
                    <Droplets className="w-4 h-4 text-red-600 mt-1 shrink-0" />
                    <div>
                      <dt className="text-xs font-medium text-slate-500">রক্তের গ্রুপ</dt>
                      <dd className="mt-0.5 font-bold text-red-700">{member.bloodGroup}</dd>
                    </div>
                  </div>
                ) : null}
                {member.education ? (
                  <div className="flex items-start gap-2.5">
                    <BookOpen className="w-4 h-4 text-blue-600 mt-1 shrink-0" />
                    <div>
                      <dt className="text-xs font-medium text-slate-500">শিক্ষা</dt>
                      <dd className="mt-0.5 font-medium text-slate-900">{member.education}</dd>
                    </div>
                  </div>
                ) : null}
                {member.hobbies ? (
                  <div className="flex items-start gap-2.5">
                    <Heart className="w-4 h-4 text-blue-600 mt-1 shrink-0" />
                    <div>
                      <dt className="text-xs font-medium text-slate-500">শখ</dt>
                      <dd className="mt-0.5 font-medium text-slate-900">{member.hobbies}</dd>
                    </div>
                  </div>
                ) : null}
              </dl>

              {member.about ? (
                <div className="pt-4 border-t border-slate-200 space-y-1">
                  <h2 className="text-sm font-bold text-slate-900">আমার সম্পর্কে</h2>
                  <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                    {member.about}
                  </p>
                </div>
              ) : null}

              {member.phone || member.email ? (
                <div className="pt-4 border-t border-slate-200 space-y-2">
                  <h2 className="text-sm font-bold text-slate-900">যোগাযোগ</h2>
                  <div className="flex flex-wrap items-center gap-4 text-sm text-slate-800">
                    {member.phone ? <span className="tabular-nums">ফোন: {member.phone}</span> : null}
                    {member.email ? <span>ইমেইল: {member.email}</span> : null}
                  </div>
                </div>
              ) : null}

              {memberCommittees.length > 0 ? (
                <div className="pt-4 border-t border-slate-200 space-y-2">
                  <h2 className="text-sm font-bold text-slate-900">সাংগঠনিক দায়িত্ব</h2>
                  <ul className="divide-y divide-slate-200 border border-slate-200 rounded-lg text-sm">
                    {memberCommittees.map((item) => (
                      <li
                        key={item.committeeId}
                        className="px-3 py-2 flex items-center justify-between gap-4"
                      >
                        <span className="font-semibold text-slate-900">{item.committeeName}</span>
                        <span className="text-slate-600">{item.role}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {/* Member Self-Edit Modal */}
      {editOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="member-edit-title"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 no-print"
          onClick={() => setEditOpen(false)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full p-5 sm:p-7 space-y-5 shadow-xl max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="member-edit-title" className="text-lg sm:text-xl font-bold text-slate-900">
                  তথ্য ও ছবি সংশোধন করুন
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  পরিবর্তন জমা দিলে এডমিনের অনুমোদনের পর তা সবার জন্য প্রদর্শিত হবে।
                </p>
                <button
                  type="button"
                  onClick={() => setEditGuideOpen(true)}
                  className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 text-[11px] font-bold text-amber-900 cursor-pointer transition-colors"
                >
                  <PlayCircle className="w-3.5 h-3.5 text-amber-700" />
                  <span>গাইড ভিডিও দেখুন (অডিওসহ)</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                aria-label="বন্ধ করুন"
                className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleEditSubmit} className="space-y-4">
              {/* Photo Editor */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-wrap items-center gap-4">
                <MemberAvatar
                  src={previewPhotoSrc}
                  photoVisible={Boolean(previewPhotoSrc)}
                  alt={member.name}
                  className="w-16 h-16 rounded-full border border-slate-300 bg-white shrink-0"
                />

                <div className="flex-1 min-w-[200px] space-y-2">
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoFile}
                    className="hidden"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => photoInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-white border border-blue-300 rounded-lg hover:bg-blue-50 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>নতুন ছবি আপলোড</span>
                    </button>
                    {member.photoUrl || photoAction === 'replace' ? (
                      <button
                        type="button"
                        onClick={() => {
                          setPhotoAction('remove');
                          setENewPhotoUrl(null);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-600 bg-white border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>ছবি সরান</span>
                      </button>
                    ) : null}
                    {photoAction !== 'keep' ? (
                      <button
                        type="button"
                        onClick={() => {
                          setPhotoAction('keep');
                          setENewPhotoUrl(null);
                        }}
                        className="text-xs text-slate-600 hover:underline cursor-pointer"
                      >
                        আগের ছবি রাখুন
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">পূর্ণ নাম *</label>
                  <input
                    type="text"
                    required
                    value={eName}
                    onChange={(e) => setEName(e.target.value)}
                    onBlur={() => {
                      if (hasEnglishLetters(eName)) {
                        setEName(translateEnglishToBengali(eName, 'name').trim());
                      }
                    }}
                    className="w-full px-3 py-2 min-h-[40px] text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">বয়স *</label>
                  <input
                    type="number"
                    required
                    min={16}
                    max={100}
                    value={eAge}
                    onChange={(e) => setEAge(e.target.value)}
                    className="w-full px-3 py-2 min-h-[40px] text-sm border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">পেশা *</label>
                  <input
                    type="text"
                    required
                    value={eProfession}
                    onChange={(e) => setEProfession(e.target.value)}
                    className="w-full px-3 py-2 min-h-[40px] text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <BangladeshLocationPicker
                    value={eArea}
                    onChange={setEArea}
                    required
                    compact
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">রক্তের গ্রুপ</label>
                  <select
                    value={eBloodGroup}
                    onChange={(e) => setEBloodGroup(e.target.value)}
                    className="w-full px-3 py-2 min-h-[40px] text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="">নির্বাচন করুন</option>
                    {BLOOD_GROUPS.map((bg) => (
                      <option key={bg} value={bg}>
                        {bg}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">শিক্ষাগত যোগ্যতা</label>
                  <input
                    type="text"
                    value={eEducation}
                    onChange={(e) => setEEducation(e.target.value)}
                    className="w-full px-3 py-2 min-h-[40px] text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">ফোন নম্বর</label>
                  <input
                    type="tel"
                    value={ePhone}
                    onChange={(e) => setEPhone(e.target.value)}
                    className="w-full px-3 py-2 min-h-[40px] text-sm border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">ইমেইল</label>
                  <input
                    type="email"
                    value={eEmail}
                    onChange={(e) => setEEmail(e.target.value)}
                    className="w-full px-3 py-2 min-h-[40px] text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">শখ</label>
                  <input
                    type="text"
                    value={eHobbies}
                    onChange={(e) => setEHobbies(e.target.value)}
                    className="w-full px-3 py-2 min-h-[40px] text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 mb-1">আমার সম্পর্কে</label>
                  <textarea
                    rows={3}
                    value={eAbout}
                    onChange={(e) => setEAbout(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    সংশোধনের কারণ / মন্তব্য (ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    value={eReason}
                    onChange={(e) => setEReason(e.target.value)}
                    placeholder="যেমন: নতুন চাকরি ও ঠিকানা হালনাগাদ"
                    className="w-full px-3 py-2 min-h-[40px] text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setEditOpen(false)}
                  className="px-4 py-2 min-h-[40px] text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={submittingEdit}
                  className="inline-flex items-center gap-1.5 px-5 py-2 min-h-[40px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                >
                  {submittingEdit ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  <span>{submittingEdit ? 'সেভ হচ্ছে...' : 'অনুমোদনের জন্য জমা দিন'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {idCardOpen ? (
        <Suspense fallback={null}>
          <DigitalIdCardModal member={member} onClose={() => setIdCardOpen(false)} />
        </Suspense>
      ) : null}

      {/* Create Messenger Group Modal */}
      {createGroupOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-group-title"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 no-print"
          onClick={() => setCreateGroupOpen(false)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-5 sm:p-6 space-y-4 shadow-xl max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="create-group-title" className="text-lg font-bold text-slate-900">
                  নতুন মেসেঞ্জার গ্রুপ খুলুন
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  গ্রুপের নাম লিখুন এবং একাধিক সদস্য নির্বাচন করুন।
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateGroupOpen(false)}
                aria-label="বন্ধ করুন"
                className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateGroup} className="space-y-3.5 flex-1 flex flex-col min-h-0">
              <div>
                <label
                  htmlFor="new-group-name"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  গ্রুপের নাম *
                </label>
                <input
                  id="new-group-name"
                  type="text"
                  maxLength={80}
                  required
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  placeholder="যেমন: চিরকুমার আড্ডা দল বা ঢাকা শাখা"
                  className="w-full px-3.5 py-2.5 min-h-[42px] text-sm border border-slate-300 rounded-lg focus:border-indigo-700 focus:outline-none"
                />
              </div>

              <div className="space-y-2 flex-1 flex flex-col min-h-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700">
                    সদস্য নির্বাচন করুন ({toBnDigits(newGroupSelectedIds.length)} জন নির্বাচিত)
                  </span>
                  {newGroupSelectedIds.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setNewGroupSelectedIds([])}
                      className="text-[11px] font-semibold text-red-600 hover:underline cursor-pointer"
                    >
                      সব বাতিল
                    </button>
                  ) : null}
                </div>

                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={newGroupSearch}
                    onChange={(e) => setNewGroupSearch(e.target.value)}
                    placeholder="সদস্যের নাম, নং বা এলাকা দিয়ে খুঁজুন..."
                    className="w-full pl-9 pr-3 py-2 min-h-[38px] text-xs sm:text-sm border border-slate-300 rounded-lg focus:border-indigo-700 focus:outline-none"
                  />
                </div>

                <div className="flex-1 min-h-[180px] max-h-[260px] overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                  {state.members
                    .filter((m) => {
                      if (m.id === member.id) return false;
                      const q = newGroupSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        (m.name || '').toLowerCase().includes(q) ||
                        (m.memberNo || '').toLowerCase().includes(q) ||
                        (m.area || '').toLowerCase().includes(q)
                      );
                    })
                    .slice(0, 80)
                    .map((m) => {
                      const checked = newGroupSelectedIds.includes(m.id);
                      return (
                        <label
                          key={m.id}
                          className={`px-3 py-2.5 flex items-center gap-3 cursor-pointer hover:bg-slate-50 ${
                            checked ? 'bg-indigo-50/60' : ''
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setNewGroupSelectedIds((prev) =>
                                prev.includes(m.id)
                                  ? prev.filter((id) => id !== m.id)
                                  : [...prev, m.id],
                              )
                            }
                            className="accent-indigo-600 w-4 h-4 shrink-0"
                          />
                          <MemberAvatar
                            src={m.photoUrl}
                            photoVisible={m.photoVisible}
                            alt={m.name}
                            className="w-8 h-8 rounded-full border border-slate-200 bg-white shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold text-slate-900 truncate">{m.name}</p>
                            <p className="text-[11px] text-slate-500 truncate tabular-nums">
                              {m.memberNo} · {m.area}
                            </p>
                          </div>
                        </label>
                      );
                    })}
                </div>
              </div>

              <div className="pt-2 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreateGroupOpen(false)}
                  className="px-4 py-2 min-h-[40px] text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={creatingGroup || newGroupSelectedIds.length === 0 || !newGroupName.trim()}
                  className="inline-flex items-center gap-1.5 px-5 py-2 min-h-[40px] text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg disabled:opacity-50 cursor-pointer"
                >
                  {creatingGroup ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  <span>{creatingGroup ? 'তৈরি হচ্ছে...' : 'গ্রুপ তৈরি করুন'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Group Info & Management Modal */}
      {groupInfoOpen && activeGroup ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="group-info-title"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 no-print"
          onClick={() => setGroupInfoOpen(false)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-5 sm:p-6 space-y-5 shadow-xl max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="group-info-title" className="text-lg font-bold text-slate-900">
                  গ্রুপের তথ্য ও সদস্যবৃন্দ
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  মোট সদস্য: {toBnDigits(activeGroup.memberIds.length)} জন
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGroupInfoOpen(false)}
                aria-label="বন্ধ করুন"
                className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Rename Group */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (groupRenameInput.trim() && groupRenameInput.trim() !== activeGroup.name) {
                  void handleManageGroup({ action: 'rename', name: groupRenameInput.trim() });
                }
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                maxLength={80}
                value={groupRenameInput}
                onChange={(e) => setGroupRenameInput(e.target.value)}
                aria-label="গ্রুপের নাম পরিবর্তন"
                className="flex-1 px-3 py-2 min-h-[40px] text-sm border border-slate-300 rounded-lg focus:border-indigo-700 focus:outline-none"
              />
              <button
                type="submit"
                disabled={
                  groupManageBusy ||
                  !groupRenameInput.trim() ||
                  groupRenameInput.trim() === activeGroup.name
                }
                className="px-3.5 py-2 min-h-[40px] text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                নাম বদলান
              </button>
            </form>

            {/* Add New Member to Group */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-700">নতুন সদস্য যুক্ত করুন</p>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={groupAddMemberSearch}
                  onChange={(e) => setGroupAddMemberSearch(e.target.value)}
                  placeholder="যুক্ত করতে নাম বা সদস্য নং লিখুন..."
                  className="w-full pl-9 pr-3 py-2 min-h-[38px] text-xs sm:text-sm border border-slate-300 rounded-lg focus:border-indigo-700 focus:outline-none"
                />
              </div>
              {groupAddMemberSearch.trim() ? (
                <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                  {state.members
                    .filter((m) => {
                      if (activeGroup.memberIds.includes(m.id)) return false;
                      const q = groupAddMemberSearch.trim().toLowerCase();
                      return (
                        (m.name || '').toLowerCase().includes(q) ||
                        (m.memberNo || '').toLowerCase().includes(q) ||
                        (m.area || '').toLowerCase().includes(q)
                      );
                    })
                    .slice(0, 8)
                    .map((cand) => (
                      <div
                        key={cand.id}
                        className="px-3 py-2 flex items-center justify-between gap-2 bg-slate-50/60"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 truncate">{cand.name}</p>
                          <p className="text-[11px] text-slate-500 tabular-nums">
                            {cand.memberNo} · {cand.area}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={groupManageBusy}
                          onClick={() =>
                            void handleManageGroup({ action: 'add', memberId: cand.id })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          <UserPlus className="w-3 h-3" />
                          <span>যুক্ত করুন</span>
                        </button>
                      </div>
                    ))}
                </div>
              ) : null}
            </div>

            {/* Group Member List */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-700">গ্রুপের সদস্য তালিকা</p>
              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-60 overflow-y-auto">
                {activeGroup.members.map((gm) => {
                  const live = presenceMap[gm.id];
                  const presence = formatPresenceStatus(
                    live ? { ...gm, isOnline: live.isOnline, lastSeenAt: live.lastSeenAt } : gm,
                  );
                  const isGrpAdmin =
                    activeGroup.adminIds?.includes(gm.id) ||
                    activeGroup.createdByMemberId === gm.id;
                  const canIRemove =
                    gm.id !== member.id &&
                    (activeGroup.adminIds?.includes(member.id) ||
                      activeGroup.createdByMemberId === member.id);
                  return (
                    <div key={gm.id} className="px-3 py-2.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="relative shrink-0">
                          <MemberAvatar
                            src={gm.photoUrl}
                            photoVisible={gm.photoVisible}
                            alt={gm.name}
                            className="w-9 h-9 rounded-full border border-slate-200 bg-white"
                          />
                          {presence.isOnline ? (
                            <span
                              className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white"
                              title="সক্রিয় আছেন"
                            />
                          ) : null}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 truncate">
                            {gm.name}
                            {gm.id === member.id ? ' (আপনি)' : ''}
                            {isGrpAdmin ? (
                              <span className="text-indigo-700 font-semibold"> · এডমিন</span>
                            ) : null}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate tabular-nums">
                            {gm.memberNo}
                            {presence.isOnline ? (
                              <span className="text-emerald-600 font-semibold">
                                {' · '}সক্রিয় আছেন
                              </span>
                            ) : presence.label ? (
                              <span>{' · '}{presence.label}</span>
                            ) : null}
                          </p>
                        </div>
                      </div>

                      {canIRemove ? (
                        <button
                          type="button"
                          disabled={groupManageBusy}
                          onClick={() =>
                            void handleManageGroup({ action: 'remove', memberId: gm.id })
                          }
                          aria-label={`${gm.name}-কে বাদ দিন`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          <UserMinus className="w-3 h-3" />
                          <span>বাদ দিন</span>
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Leave Group Footer */}
            <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-2">
              {confirmLeaveGroup ? (
                <div className="flex items-center gap-2 w-full justify-between">
                  <span className="text-xs font-semibold text-red-700">
                    আপনি কি সত্যিই গ্রুপ ছাড়তে চান?
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmLeaveGroup(false)}
                      className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                    >
                      না
                    </button>
                    <button
                      type="button"
                      disabled={groupManageBusy}
                      onClick={() => void handleLeaveGroup()}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer disabled:opacity-50"
                    >
                      হ্যাঁ, বের হব
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setConfirmLeaveGroup(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>গ্রুপ ছাড়ুন</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setGroupInfoOpen(false)}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                  >
                    বন্ধ করুন
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* Full-Screen Chat Image Lightbox Modal */}
      {previewImageModal ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="ছবি প্রিভিউ"
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4 no-print"
          onClick={() => setPreviewImageModal(null)}
        >
          <button
            type="button"
            onClick={() => setPreviewImageModal(null)}
            aria-label="বন্ধ করুন"
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={previewImageModal}
            alt="চ্যাট ছবি প্রিভিউ"
            className="max-w-full max-h-[88vh] rounded-xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      ) : null}

      <ShareModal
        isOpen={Boolean(shareModalData)}
        onClose={() => setShareModalData(null)}
        title={shareModalData?.title || ''}
        summary={shareModalData?.summary}
        url={shareModalData?.url || ''}
        previewImageUrl={shareModalData?.previewImageUrl}
        onDownloadImage={
          shareModalData?.letter
            ? () => handleDownloadLetterImage(shareModalData.letter!)
            : undefined
        }
        onShareImage={
          shareModalData?.letter
            ? () => handleShareLetterImageFile(shareModalData.letter!)
            : undefined
        }
        imageBusy={letterImageBusy}
      />

      <VideoGuideModal
        isOpen={editGuideOpen}
        onClose={() => setEditGuideOpen(false)}
        title="তথ্য ও ছবি সংশোধনের গাইড ভিডিও"
        subtitle="অডিওসহ দেখে নিন কীভাবে সহজে প্রোফাইল আপডেট করবেন"
        videoSrc="/downloads/how-to-edit-profile.mp4?v=3"
      />

      <CertificateModal
        isOpen={certificateOpen}
        onClose={() => setCertificateOpen(false)}
        member={member}
        getAuthHeaders={getMemberAuthHeaders}
        onError={(msg) => showToast(msg, 'error')}
      />
    </section>
  );
}
