import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  AtSign,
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
  Heart,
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
  Printer,
  RefreshCw,
  Search,
  Send,
  Share2,
  ShieldCheck,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import {
  BLOOD_GROUPS,
  MemberDirectMessage,
  MemberDmRequestStatus,
  MemberInboxPartner,
  MemberInboxThread,
  MemberLetter,
} from '../types';
import { ResilientImage } from '../components/ResilientImage';
import { BangladeshLocationPicker } from '../components/BangladeshLocationPicker';
import { ShareModal } from '../components/ShareAndPreview';
import { formatBnDate, getInitials, readImageFile, toBnDigits } from '../utils/bengali';
import { hasEnglishLetters, translateEnglishToBengali } from '../utils/bnTransliterate';
import { preloadPhotocardAssets } from '../utils/photocardCache';
import { buildMemberLetterUrl, buildShareUrl } from '../utils/shareUrl';
import { getLetterDesignLabel, LetterPaperShowcase } from '../components/LetterStationery';
import {
  renderLetterCardOgDataUrl,
  renderLetterCardPngBlob,
} from '../utils/letterImageRenderer';

const DigitalIdCardModal = lazy(() =>
  import('../components/DigitalIdCardModal').then((m) => ({ default: m.DigitalIdCardModal })),
);

type DashboardSection = null | 'inbox' | 'letters' | 'username' | 'password' | 'blood';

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
    startMemberAudioCall,
    fetchMemberLetters,
    replyToMemberLetter,
    saveMemberLetterCardImage,
    markMemberLetterRead,
    deleteMemberLetter,
    openLiveChat,
    showToast,
  } = useStore();

  const [activeSection, setActiveSection] = useState<DashboardSection>(null);
  const [idCardOpen, setIdCardOpen] = useState(false);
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

  // Inbox (Messenger-style Member-to-Member DM + Message Requests) state
  const [inboxThreads, setInboxThreads] = useState<MemberInboxThread[]>([]);
  const [inboxUnread, setInboxUnread] = useState(0);
  const [pendingRequestCount, setPendingRequestCount] = useState(0);
  const [inboxLoading, setInboxLoading] = useState(false);
  const [inboxSearch, setInboxSearch] = useState('');
  const [inboxTab, setInboxTab] = useState<'chats' | 'requests'>('chats');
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
  const [micPermission, setMicPermission] = useState<
    'granted' | 'prompt' | 'denied' | 'unsupported' | 'unknown'
  >('unknown');
  const [micGrantBusy, setMicGrantBusy] = useState(false);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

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

  useEffect(() => {
    setBloodGroup(currentMemberAuth?.bloodGroup || '');
    setUsernameInput(currentMemberAuth?.username || '');
  }, [currentMemberAuth?.bloodGroup, currentMemberAuth?.username]);

  useEffect(() => {
    if (currentMemberAuth) {
      preloadPhotocardAssets(currentMemberAuth);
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

  // Initial load & periodic background refresh for inbox/letters badges
  useEffect(() => {
    if (!currentMemberAuth) return;
    void loadInboxSummary();
    void loadLettersSummary();
    const timer = window.setInterval(() => {
      void loadInboxSummary(true);
      void loadLettersSummary(true);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [currentMemberAuth, loadInboxSummary, loadLettersSummary]);

  const openPartnerConversation = useCallback(
    async (partner: MemberInboxPartner, silent = false) => {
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

  // Poll active conversation when Inbox chat screen is open (fallback when WS unavailable)
  useEffect(() => {
    if (activeSection !== 'inbox' || !activePartner) return;
    const timer = window.setInterval(() => {
      void openPartnerConversation(activePartner, true);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [activeSection, activePartner, openPartnerConversation]);

  // Real-time WebSocket updates for Inbox messages & Message Request actions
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
      }
    };
    window.addEventListener('cksb:member-ws', handleWsEvent);
    return () => window.removeEventListener('cksb:member-ws', handleWsEvent);
  }, [currentMemberAuth, activeSection, activePartner, loadInboxSummary, openPartnerConversation]);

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
      showToast('মাইক্রোফোন অনুমতি সংরক্ষিত হয়েছে — এখন নির্বিঘ্নে অডিও কল করতে পারবেন!');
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

  // Auto-scroll conversation pane to newest message
  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [conversationMessages.length, activePartner?.id]);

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
          m.name.toLowerCase().includes(q) ||
          m.memberNo.toLowerCase().includes(q) ||
          m.area.toLowerCase().includes(q) ||
          (m.username && m.username.toLowerCase().includes(q.replace(/^@+/, '')))
        );
      })
      .slice(0, 12);
  }, [inboxSearch, state.members, currentMemberAuth]);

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
      maxDim: 720,
      quality: 0.8,
      targetBytes: 75_000,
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
    if (ePhotoVisible !== member.photoVisible) {
      payload.photoVisible = ePhotoVisible;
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
      showToast('আপনার সংশোধন আবেদন জমা হয়েছে — এডমিন অনুমোদন দিলে তথ্য আপডেট হবে');
    } finally {
      setSubmittingEdit(false);
    }
  };

  const previewPhotoSrc =
    photoAction === 'remove'
      ? undefined
      : photoAction === 'replace' && eNewPhotoUrl
        ? eNewPhotoUrl
        : member.photoVisible
          ? member.photoUrl
          : undefined;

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

  const dispatchOptimisticDm = async (partnerId: string, text: string, existingTempId?: string) => {
    const tempId =
      existingTempId || `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const partnerObj =
      activePartner && activePartner.id === partnerId ? activePartner : null;
    const optimisticMsg: MemberDirectMessage = {
      id: tempId,
      threadKey: [member.id, partnerId].sort().join('__'),
      fromMemberId: member.id,
      fromMemberNo: member.memberNo,
      fromName: member.name,
      toMemberId: partnerId,
      toMemberNo: partnerObj?.memberNo || '',
      toName: partnerObj?.name || '',
      text,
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
      const res = await sendMemberDirectMessage(partnerId, text);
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

  const handleSendDm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePartner) return;
    const text = dmText.trim();
    if (!text) return;
    setDmText('');
    void dispatchOptimisticDm(activePartner.id, text);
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
        showToast('মেসেজ রিকোয়েস্ট এক্সেপ্ট করা হয়েছে — এখন মেসেজ ও অডিও কল করতে পারবেন!');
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

  const memberLetterUrl = buildMemberLetterUrl(member);

  const syncLetterOgImage = useCallback(
    async (letter: MemberLetter): Promise<string | null> => {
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
      label: 'ইনবক্স',
      subtitle:
        pendingRequestCount > 0
          ? `${toBnDigits(pendingRequestCount)} টি নতুন মেসেজ রিকোয়েস্ট`
          : chatThreads.length > 0
            ? `${toBnDigits(chatThreads.length)} জন যুক্ত · মেসেজ ও অডিও কল`
            : 'অন্য সদস্যদের মেসেজ ও অডিও কল',
      icon: MessageSquare,
      badgeText:
        pendingRequestCount > 0 && inboxUnread > 0
          ? `${toBnDigits(inboxUnread)} নতুন · ${toBnDigits(pendingRequestCount)} রিকোয়েস্ট`
          : pendingRequestCount > 0
            ? `${toBnDigits(pendingRequestCount)} রিকোয়েস্ট`
            : inboxUnread > 0
              ? `${toBnDigits(inboxUnread)} নতুন`
              : undefined,
      highlight: pendingRequestCount > 0 ? 'amber' : inboxUnread > 0 ? 'blue' : undefined,
      onClick: () => {
        setActiveSection('inbox');
        setActivePartner(null);
        if (pendingRequestCount > 0 && chatThreads.length === 0) {
          setInboxTab('requests');
        }
        void loadInboxSummary();
      },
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
    inbox: { title: 'সদস্য ইনবক্স (সরাসরি মেসেজ)', icon: MessageSquare },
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
              <p className="font-semibold">তথ্য সংশোধনের আবেদন এডমিনের কাছে পাঠানো হয়েছে</p>
              <p className="text-xs text-emerald-800 mt-0.5">
                এডমিন ড্যাশবোর্ড থেকে অনুমোদন (Approve) দিলে আপনার নতুন তথ্য ও ছবি প্রোফাইলে প্রদর্শিত হবে। রিজেক্ট করলে পূর্বের তথ্যই বহাল থাকবে।
              </p>
            </div>
          </div>
        ) : null}

        {/* Profile Overview Banner */}
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
          <div className="bg-blue-700 text-white p-6 sm:p-7 flex flex-wrap items-center justify-between gap-5">
            <div className="flex items-center gap-4 min-w-0">
              {member.photoVisible && member.photoUrl ? (
                <ResilientImage
                  src={member.photoUrl}
                  alt={member.name}
                  className="w-16 h-16 sm:w-20 sm:h-20 rounded-full object-cover border-2 border-white bg-white shrink-0"
                />
              ) : (
                <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-white text-blue-700 font-bold text-2xl flex items-center justify-center shrink-0">
                  {getInitials(member.name)}
                </div>
              )}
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
          <nav
            aria-label="সদস্য ড্যাশবোর্ড কার্ডসমূহ"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5"
          >
            {dashboardCards.map((card) => {
              const Icon = card.icon;
              const isRed = card.highlight === 'red';
              const isAmber = card.highlight === 'amber';
              return (
                <button
                  key={card.id}
                  type="button"
                  onMouseEnter={() => {
                    if (card.id === 'id-card') preloadPhotocardAssets(member);
                  }}
                  onClick={card.onClick}
                  className="group flex flex-col justify-between gap-3 p-5 min-h-[116px] rounded-xl border border-slate-200 bg-white text-slate-900 text-left hover:border-blue-400 hover:bg-slate-50/70 transition-colors focus-visible:outline-2 focus-visible:outline-blue-700 cursor-pointer shadow-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                        isRed
                          ? 'bg-red-50 text-red-600 group-hover:bg-red-100'
                          : isAmber
                            ? 'bg-amber-50 text-amber-700 group-hover:bg-amber-100'
                            : 'bg-blue-50 text-blue-700 group-hover:bg-blue-100'
                      }`}
                    >
                      <Icon className="w-5 h-5" />
                    </span>
                    {card.badgeText ? (
                      <span
                        className={`text-xs font-bold tabular-nums whitespace-nowrap ${
                          isAmber ? 'text-amber-700' : 'text-blue-700'
                        }`}
                      >
                        {card.badgeText}
                      </span>
                    ) : null}
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm sm:text-base font-bold leading-snug text-slate-900">
                      {card.label}
                    </p>
                    <p
                      className={`text-xs leading-snug truncate tabular-nums ${
                        isAmber
                          ? 'text-amber-800 font-medium'
                          : isRed && member.bloodGroup
                            ? 'text-red-700 font-semibold'
                            : 'text-slate-500'
                      }`}
                    >
                      {card.subtitle}
                    </p>
                  </div>
                </button>
              );
            })}
          </nav>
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
                        setActiveSection(null);
                        setActivePartner(null);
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
                        if (activePartner) void openPartnerConversation(activePartner);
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
                          : 'অডিও কলের আগে একবার মাইক্রোফোন অনুমতি দিয়ে রাখলে পরে চ্যাট হেড বা ফ্লোটিং বাবল থাকলেও কল করার সময় আর ঝামেলা হবে না।'}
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

                {!activePartner ? (
                  /* VIEW 1: INBOX MEMBER LIST + MESSAGE REQUESTS */
                  <div className="space-y-4">
                    {/* Search Member Bar */}
                    <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 shadow-xs">
                    <div className="relative">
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

                    {inboxSearch.trim() ? (
                      inboxSearchResults.length === 0 ? (
                        <p className="text-xs text-slate-500 px-1">
                          “{inboxSearch}” দিয়ে কোনো সদস্য পাওয়া যায়নি।
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-1">
                          {inboxSearchResults.map((candidate) => (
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
                                  photoUrl: candidate.photoVisible ? candidate.photoUrl : undefined,
                                  photoVisible: candidate.photoVisible,
                                  username: candidate.username,
                                });
                              }}
                              className="flex items-center gap-3 p-2.5 rounded-lg border border-slate-200 bg-slate-50/70 hover:bg-blue-50 hover:border-blue-300 text-left transition-colors cursor-pointer"
                            >
                              {candidate.photoVisible && candidate.photoUrl ? (
                                <ResilientImage
                                  src={candidate.photoUrl}
                                  alt={candidate.name}
                                  className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
                                />
                              ) : (
                                <div className="w-9 h-9 rounded-full bg-blue-100 text-blue-700 font-bold text-xs flex items-center justify-center shrink-0">
                                  {getInitials(candidate.name)}
                                </div>
                              )}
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
                          ))}
                        </div>
                      )
                    ) : null}
                  </div>

                  {/* Messenger Conversations & Requests Card */}
                  <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs">
                    {/* Messenger Tabs */}
                    <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50/70">
                      <button
                        type="button"
                        onClick={() => setInboxTab('chats')}
                        className={`py-3 px-4 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 border-b-2 transition-colors cursor-pointer ${
                          inboxTab === 'chats'
                            ? 'border-blue-700 text-blue-700 bg-white'
                            : 'border-transparent text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <span>চ্যাটসমূহ</span>
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 tabular-nums">
                          {toBnDigits(chatThreads.length)}
                        </span>
                        {inboxUnread > 0 ? (
                          <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-blue-700 text-white tabular-nums">
                            {toBnDigits(inboxUnread)}
                          </span>
                        ) : null}
                      </button>

                      <button
                        type="button"
                        onClick={() => setInboxTab('requests')}
                        className={`py-3 px-4 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 border-b-2 transition-colors cursor-pointer ${
                          inboxTab === 'requests'
                            ? 'border-amber-600 text-amber-700 bg-white'
                            : 'border-transparent text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <span>মেসেজ রিকোয়েস্ট</span>
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 tabular-nums">
                          {toBnDigits(requestThreads.length)}
                        </span>
                        {pendingRequestCount > 0 ? (
                          <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-600 text-white tabular-nums">
                            {toBnDigits(pendingRequestCount)} নতুন
                          </span>
                        ) : null}
                      </button>
                    </div>

                    {/* Active Tab List */}
                    <div className="divide-y divide-slate-100 min-h-[340px] max-h-[540px] overflow-y-auto">
                      {inboxLoading && inboxThreads.length === 0 ? (
                        <div className="p-10 text-center text-xs text-slate-500">লোড হচ্ছে...</div>
                      ) : inboxTab === 'chats' ? (
                        chatThreads.length === 0 ? (
                          <div className="p-10 text-center space-y-2">
                            <MessageSquare className="w-9 h-9 text-slate-300 mx-auto" />
                            <p className="text-sm font-semibold text-slate-800">
                              এখনো কোনো যুক্ত কথোপকথন নেই
                            </p>
                            <p className="text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
                              {pendingRequestCount > 0
                                ? `আপনার ${toBnDigits(pendingRequestCount)} টি নতুন মেসেজ রিকোয়েস্ট আছে — উপরের “মেসেজ রিকোয়েস্ট” ট্যাবে গিয়ে এক্সেপ্ট করুন। অথবা সার্চ বারে অন্য সদস্যকে মেসেজ দিন।`
                                : 'উপরের সার্চ বারে যেকোনো সদস্যের নাম বা সদস্য নম্বর লিখে সার্চ করে প্রথম মেসেজ পাঠান।'}
                            </p>
                          </div>
                        ) : (
                          chatThreads.map((t) => (
                            <button
                              key={t.partner.id}
                              type="button"
                              onClick={() => void openPartnerConversation(t.partner)}
                              className="w-full px-4 py-3.5 flex items-center gap-3.5 text-left hover:bg-blue-50/60 transition-colors cursor-pointer"
                            >
                              {t.partner.photoVisible && t.partner.photoUrl ? (
                                <ResilientImage
                                  src={t.partner.photoUrl}
                                  alt={t.partner.name}
                                  className="w-12 h-12 rounded-full object-cover border border-slate-200 shrink-0"
                                />
                              ) : (
                                <div className="w-12 h-12 rounded-full bg-blue-100 text-blue-700 font-bold text-sm flex items-center justify-center shrink-0">
                                  {getInitials(t.partner.name)}
                                </div>
                              )}
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex items-center justify-between gap-2">
                                  <p className="text-sm font-bold text-slate-900 truncate">
                                    {t.partner.name}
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
                                <p className="text-[11px] text-slate-400 tabular-nums">
                                  {t.partner.memberNo}
                                  {t.partner.area ? ` · ${t.partner.area}` : ''}
                                </p>
                              </div>
                            </button>
                          ))
                        )
                      ) : requestThreads.length === 0 ? (
                        <div className="p-10 text-center space-y-2">
                          <MessageCircle className="w-9 h-9 text-slate-300 mx-auto" />
                          <p className="text-sm font-semibold text-slate-800">
                            কোনো মেসেজ রিকোয়েস্ট নেই
                          </p>
                          <p className="text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
                            নতুন কোনো সদস্য আপনাকে প্রথম মেসেজ পাঠালে এখানে দেখতে পাবেন — এক্সেপ্ট করলে কথা বলতে ও অডিও কল করতে পারবেন।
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
                                {t.partner.photoVisible && t.partner.photoUrl ? (
                                  <ResilientImage
                                    src={t.partner.photoUrl}
                                    alt={t.partner.name}
                                    className="w-12 h-12 rounded-full object-cover border border-slate-200 shrink-0"
                                  />
                                ) : (
                                  <div className="w-12 h-12 rounded-full bg-amber-100 text-amber-800 font-bold text-sm flex items-center justify-center shrink-0">
                                    {getInitials(t.partner.name)}
                                  </div>
                                )}
                                <div className="min-w-0 flex-1 space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <p className="text-sm font-bold text-slate-900 truncate">
                                      {t.partner.name}
                                    </p>
                                    {isIncomingPending ? (
                                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                                        নতুন রিকোয়েস্ট
                                      </span>
                                    ) : isOutgoingPending ? (
                                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700">
                                        অপেক্ষমাণ
                                      </span>
                                    ) : isRejected ? (
                                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-red-50 text-red-700">
                                        রিজেক্ট করা হয়েছে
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
              ) : (
                /* VIEW 2: FULL-WIDTH MESSENGER CONVERSATION SCREEN WITH TOP BACK BUTTON & AUDIO CALL */
                <div className="rounded-xl border border-slate-200 bg-white overflow-hidden flex flex-col shadow-xs min-h-[480px] max-h-[640px]">
                  {/* Messenger Conversation Top Bar */}
                  <div className="px-3.5 sm:px-4 py-3 border-b border-slate-200 bg-slate-50/90 flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => {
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

                      {activePartner.photoVisible && activePartner.photoUrl ? (
                        <ResilientImage
                          src={activePartner.photoUrl}
                          alt={activePartner.name}
                          className="w-10 h-10 rounded-full object-cover border border-slate-200 shrink-0"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-blue-100 text-blue-700 font-bold text-xs flex items-center justify-center shrink-0">
                          {getInitials(activePartner.name)}
                        </div>
                      )}

                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900 truncate">
                          {activePartner.name}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate tabular-nums">
                          {activePartner.memberNo}
                          {conversationState.requestStatus === 'accepted'
                            ? ' · যুক্ত আছেন'
                            : conversationState.requestStatus === 'pending'
                              ? ' · মেসেজ রিকোয়েস্ট'
                              : conversationState.requestStatus === 'rejected'
                                ? ' · রিজেক্ট করা হয়েছে'
                                : activePartner.area
                                  ? ` · ${activePartner.area}`
                                  : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {conversationState.canCall ? (
                        <button
                          type="button"
                          onClick={() => startMemberAudioCall(activePartner)}
                          aria-label={`${activePartner.name}-কে অডিও কল দিন`}
                          className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-xs cursor-pointer"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          <span>অডিও কল</span>
                        </button>
                      ) : null}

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
                        {activePartner.name}-কে আপনার প্রথম মেসেজ পাঠান। তিনি আপনার রিকোয়েস্ট এক্সেপ্ট করলে নিয়মিত চ্যাট ও অডিও কল করতে পারবেন।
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

                                {conversationState.canCall ? (
                                  <button
                                    type="button"
                                    onClick={() => startMemberAudioCall(activePartner)}
                                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold shrink-0 cursor-pointer transition-colors ${
                                      isMissed
                                        ? 'bg-rose-600 hover:bg-rose-700 text-white'
                                        : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200'
                                    }`}
                                  >
                                    {isMissed ? 'কল ব্যাক' : 'আবার কল'}
                                  </button>
                                ) : null}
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
                              <span>{msg.text}</span>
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
                                        void dispatchOptimisticDm(activePartner.id, msg.text, msg.id)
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
                        {activePartner.name} আপনাকে একটি মেসেজ রিকোয়েস্ট পাঠিয়েছেন। কথোপকথন ও অডিও কল চালু করতে এক্সেপ্ট করুন।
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
                      এই মেসেজ রিকোয়েস্টটি রিজেক্ট করা হয়েছে — তাই আর কথোপকথন বা অডিও কল করা যাবে না।
                    </div>
                  ) : (
                    <div className="border-t border-slate-200 bg-white">
                      {conversationState.requestStatus === 'none' ? (
                        <div className="px-4 py-2 bg-blue-50/70 border-b border-blue-100 text-[11px] text-blue-800">
                          প্রথম মেসেজটি {activePartner.name}-এর “মেসেজ রিকোয়েস্ট”-এ যাবে; তিনি এক্সেপ্ট করলে অডিও কলও করতে পারবেন।
                        </div>
                      ) : conversationState.requestStatus === 'pending' &&
                        conversationState.initiatorId === member.id ? (
                        <div className="px-4 py-2 bg-amber-50/70 border-b border-amber-100 text-[11px] text-amber-900">
                          মেসেজ রিকোয়েস্ট পাঠানো হয়েছে — {activePartner.name} এক্সেপ্ট করলে অডিও কল করতে পারবেন।
                        </div>
                      ) : null}

                      <form onSubmit={handleSendDm} className="p-3 flex items-center gap-2">
                        <input
                          type="text"
                          maxLength={1500}
                          value={dmText}
                          onChange={(e) => setDmText(e.target.value)}
                          placeholder={`${activePartner.name}-কে মেসেজ লিখুন...`}
                          className="flex-1 px-3.5 py-2.5 min-h-[42px] text-sm border border-slate-300 rounded-full focus:border-blue-700 focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={!dmText.trim()}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-full disabled:opacity-50 shrink-0 cursor-pointer"
                        >
                          {dmSending ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Send className="w-3.5 h-3.5" />
                          )}
                          <span>পাঠান</span>
                        </button>
                      </form>
                    </div>
                  )}
                </div>
              )}
              </>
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
                  {!member.photoVisible ? ' · ছবি সংরক্ষিত' : ''}
                </p>
              </div>

              {member.photoVisible && member.photoUrl ? (
                <ResilientImage
                  src={member.photoUrl}
                  alt={member.name}
                  className="w-20 h-20 rounded-full object-cover border-2 border-white bg-white shrink-0"
                />
              ) : (
                <div className="w-20 h-20 rounded-full bg-white text-blue-700 font-bold text-2xl border-2 border-white flex items-center justify-center shrink-0">
                  {getInitials(member.name)}
                </div>
              )}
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
                {previewPhotoSrc ? (
                  <ResilientImage
                    src={previewPhotoSrc}
                    alt={member.name}
                    className="w-16 h-16 rounded-full object-cover border border-slate-300 bg-white shrink-0"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-full bg-blue-100 text-blue-700 font-bold text-xl flex items-center justify-center shrink-0">
                    {getInitials(eName || member.name)}
                  </div>
                )}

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
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ePhotoVisible}
                      onChange={(e) => setEPhotoVisible(e.target.checked)}
                      className="accent-blue-700"
                    />
                    <span>সদস্য তালিকায় ছবি দেখান</span>
                  </label>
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
    </section>
  );
}
