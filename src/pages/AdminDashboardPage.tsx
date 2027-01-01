import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  BellRing,
  BookOpen,
  Calendar,
  Camera,
  CreditCard,
  Database,
  Download,
  FileText,
  Globe,
  History,
  Image as ImageIcon,
  KeyRound,
  Layers,
  Link2,
  Loader2,
  Lock,
  LogOut,
  MessageCircle,
  Newspaper,
  Pencil,
  Plus,
  Radio,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
  UserCheck,
  Users,
  UsersRound,
  Vote,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { BLOOD_GROUPS, Member, PaymentAccountType, PaymentMethod, StaffRole } from '../types';
import {
  downloadMembersCsv,
  formatBnDate,
  getInitials,
  getTodayIso,
  parseMembersCsv,
  readImageFile,
  readPdfFile,
  toBnDigits,
} from '../utils/bengali';
import {
  findAvailableGapMemberNos,
  findDuplicateMemberGroups,
  isValidMemberNoFormat,
  normalizeMemberNoInput,
} from '../utils/memberDuplicate';
import { ResilientImage } from '../components/ResilientImage';
import { MemberAvatar } from '../components/MemberAvatar';
import { AdminCommitteeManager } from '../components/AdminCommitteeManager';
import { AdminActivityLog, SchemaMigrationNotice } from '../components/AdminActivityLog';
import { HeroSlideshowManager } from '../components/HeroSlideshowManager';
import { AdminSlogansAndTickerManager } from '../components/AdminSlogansAndTickerManager';
import { MultiImagePicker } from '../components/MultiImagePicker';
import { AdminMemberEditsPanel } from '../components/AdminMemberEditsPanel';
import { AdminLiveChatPanel } from '../components/AdminLiveChatPanel';
import { AdminBulkNoticePanel } from '../components/AdminBulkNoticePanel';
import { AdminStoragePanel } from '../components/AdminStoragePanel';
import { AdminPasswordResetPanel } from '../components/AdminPasswordResetPanel';
import { BangladeshLocationPicker } from '../components/BangladeshLocationPicker';
import { ConfirmActionModal } from '../components/ConfirmActionModal';
import { ASSETS } from '../data/seed';
import { DEFAULT_CONSTITUTION_TEXT } from '../data/constitution';
import { BD_DIVISIONS, parseMemberLocation } from '../data/bdLocations';

interface AdminDashboardPageProps {
  navigate: (path: string) => void;
}

type AdminTab =
  | 'members'
  | 'edits'
  | 'password_resets'
  | 'live_chat'
  | 'notices'
  | 'events'
  | 'news'
  | 'polls'
  | 'committees'
  | 'donations'
  | 'notifications'
  | 'bulk_notice'
  | 'activities'
  | 'storage'
  | 'admins'
  | 'change_password'
  | 'settings';

type SettingsSection =
  | 'hero'
  | 'slogans'
  | 'ticker'
  | 'logo'
  | 'links'
  | 'constitution'
  | 'backup'
  | 'reset';

const TABS: {
  id: AdminTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
  moderatorOnly?: boolean;
}[] = [
  { id: 'members', label: 'সদস্য ব্যবস্থাপনা', icon: Users },
  { id: 'edits', label: 'সংশোধন', icon: UserCheck },
  { id: 'password_resets', label: 'পাসওয়ার্ড রিসেট', icon: KeyRound, adminOnly: true },
  { id: 'live_chat', label: 'লাইভ চ্যাট', icon: MessageCircle },
  { id: 'bulk_notice', label: 'বাল্ক নোটিশ', icon: Send },
  { id: 'notices', label: 'নোটিশ ব্যবস্থাপনা', icon: FileText },
  { id: 'events', label: 'ইভেন্ট ব্যবস্থাপনা', icon: Calendar },
  { id: 'news', label: 'নিউজ ব্যবস্থাপনা', icon: Newspaper },
  { id: 'polls', label: 'ভোট ও মতামত', icon: Vote },
  { id: 'committees', label: 'কমিটি ব্যবস্থাপনা', icon: UsersRound },
  { id: 'notifications', label: 'বিজ্ঞপ্তি ও বার্তা', icon: Bell },
  { id: 'donations', label: 'ডোনেশন ব্যবস্থাপনা', icon: CreditCard, adminOnly: true },
  { id: 'activities', label: 'মডারেটর অ্যাক্টিভিটি', icon: History, adminOnly: true },
  { id: 'storage', label: 'স্টোরেজ ও ব্যাকআপ', icon: Database, adminOnly: true },
  { id: 'admins', label: 'এডমিন সেটিংস', icon: ShieldCheck, adminOnly: true },
  { id: 'change_password', label: 'পাসওয়ার্ড পরিবর্তন', icon: KeyRound, moderatorOnly: true },
  { id: 'settings', label: 'সাইট সেটিংস', icon: Globe, adminOnly: true },
];

export function AdminDashboardPage({ navigate }: AdminDashboardPageProps) {
  const {
    state,
    isBootstrapping,
    isCheckingAuth,
    isCloudSynced,
    currentAdmin,
    currentRole,
    currentDivision,
    schemaPending,
    staffAccounts,
    moderatorActivities,
    memberEditRequests,
    committeeChangeRequests,
    logoutAdmin,
    showToast,
    addMember,
    updateMember,
    deleteMember,
    addNotice,
    updateNotice,
    deleteNotice,
    addEvent,
    updateEvent,
    deleteEvent,
    addNews,
    updateNews,
    deleteNews,
    addNotification,
    updateNotification,
    deleteNotification,
    createPoll,
    togglePollStatus,
    deletePoll,
    getPushStats,
    sendTestPush,
    deleteContactMessage,
    updatePayment,
    updateSettings,
    changeAdminPassword,
    createAdminAccount,
    updateStaffDivision,
    deleteStaffAccount,
    refreshModeratorActivities,
    refreshMemberEditRequests,
    refreshCommitteeChangeRequests,
    adminUpdateMemberCredentials,
    importBackupJson,
    resetAllData,
    getAuthHeaders,
  } = useStore();

  const isSuperAdmin = currentRole !== 'moderator';
  const isDivisionalModerator = currentRole === 'moderator' && Boolean(currentDivision);
  const visibleTabs = TABS.filter((item) => {
    if (isDivisionalModerator) {
      return (
        item.id === 'committees' ||
        item.id === 'live_chat' ||
        item.id === 'bulk_notice' ||
        item.id === 'change_password'
      );
    }
    if (item.moderatorOnly) return !isSuperAdmin;
    return isSuperAdmin || !item.adminOnly;
  });
  const restorableEntityTypes = new Set([
    'member',
    'notice',
    'event',
    'news',
    'committee',
    'committee_member',
    'notification',
    'contact_message',
  ]);
  const activeUndoCount = moderatorActivities.filter(
    (a) =>
      restorableEntityTypes.has(a.entityType) &&
      !a.restoredAt &&
      new Date(a.expiresAt).getTime() > Date.now(),
  ).length;
  const pendingEditsCount = memberEditRequests.filter((r) => r.status === 'pending').length;
  const pendingCommitteeRequestsCount = committeeChangeRequests.filter(
    (r) => r.status === 'pending',
  ).length;
  const scopedCommitteesCount = useMemo(() => {
    if (!isDivisionalModerator || !currentDivision) return state.committees.length;
    return state.committees.filter((c) => {
      if (c.id === 'com_mxdfuy4i_464a78d3') return false;
      const byName = parseMemberLocation(c.name || '').division;
      const byDesc = parseMemberLocation(c.description || '').division;
      return byName === currentDivision || byDesc === currentDivision;
    }).length;
  }, [isDivisionalModerator, currentDivision, state.committees]);

  const [tab, setTab] = useState<AdminTab | null>(null);
  const [chatUnreadCount, setChatUnreadCount] = useState(0);
  const [passwordResetPendingCount, setPasswordResetPendingCount] = useState(0);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel?: string;
    tone?: 'danger' | 'primary';
    busyLabel?: string;
    action: () => Promise<void> | void;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [savingSection, setSavingSection] = useState<string | null>(null);

  // Member modal/form state
  const [adminMemberQuery, setAdminMemberQuery] = useState('');
  const [adminMemberCommitteeFilter, setAdminMemberCommitteeFilter] = useState<
    'all' | 'in_committee' | 'no_committee'
  >('all');
  const [showDuplicateChecker, setShowDuplicateChecker] = useState(false);
  const [dismissedDupGroups, setDismissedDupGroups] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('cksb_dismissed_dup_groups_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });
  const persistDismissedDupGroups = (next: string[]) => {
    setDismissedDupGroups(next);
    try {
      localStorage.setItem('cksb_dismissed_dup_groups_v1', JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };
  const [memberFormOpen, setMemberFormOpen] = useState(false);
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [mMemberNo, setMMemberNo] = useState('');
  const [mName, setMName] = useState('');
  const [mAge, setMAge] = useState('');
  const [mProf, setMProf] = useState('');
  const [mArea, setMArea] = useState('');
  const [mBloodGroup, setMBloodGroup] = useState('');
  const [mEdu, setMEdu] = useState('');
  const [mPhone, setMPhone] = useState('');
  const [mEmail, setMEmail] = useState('');
  const [mHobbies, setMHobbies] = useState('');
  const [mAbout, setMAbout] = useState('');
  const [mPhotoUrl, setMPhotoUrl] = useState<string | undefined>(undefined);
  const [mPhotoChanged, setMPhotoChanged] = useState(false);
  const [mPhotoVisible, setMPhotoVisible] = useState(true);
  const [mNewPassword, setMNewPassword] = useState('');
  const [mSendCredEmail, setMSendCredEmail] = useState(true);
  const [mCredBusy, setMCredBusy] = useState(false);
  const memberPhotoRef = useRef<HTMLInputElement | null>(null);

  // Notice form state
  const [nTitle, setNTitle] = useState('');
  const [nDesc, setNDesc] = useState('');
  const [nDate, setNDate] = useState(getTodayIso());
  const [nTime, setNTime] = useState('');
  const [nLoc, setNLoc] = useState('');
  const [nImages, setNImages] = useState<string[]>([]);
  const [nPdfName, setNPdfName] = useState<string | undefined>(undefined);
  const [nPdfData, setNPdfData] = useState<string | undefined>(undefined);
  const pdfRef = useRef<HTMLInputElement | null>(null);

  // Event form state
  const [eTitle, setETitle] = useState('');
  const [eDesc, setEDesc] = useState('');
  const [eDate, setEDate] = useState(getTodayIso());
  const [eTime, setETime] = useState('');
  const [eLoc, setELoc] = useState('');
  const [eImages, setEImages] = useState<string[]>([]);
  const [ePdfName, setEPdfName] = useState<string | undefined>(undefined);
  const [ePdfData, setEPdfData] = useState<string | undefined>(undefined);
  const eventPdfRef = useRef<HTMLInputElement | null>(null);

  // News form state
  const [nwTitle, setNwTitle] = useState('');
  const [nwSummary, setNwSummary] = useState('');
  const [nwContent, setNwContent] = useState('');
  const [nwCategory, setNwCategory] = useState('সংবাদ');
  const [nwAuthor, setNwAuthor] = useState('সংবাদ ডেস্ক');
  const [nwDate, setNwDate] = useState(getTodayIso());
  const [nwImages, setNwImages] = useState<string[]>([]);

  // Payment local drafts
  const [paymentDrafts, setPaymentDrafts] = useState<Record<string, PaymentMethod>>({});

  // Notification & Push form state
  const [ntfTitle, setNtfTitle] = useState('');
  const [ntfMsg, setNtfMsg] = useState('');
  const [ntfSendPush, setNtfSendPush] = useState(true);
  const [pushStats, setPushStats] = useState<{
    total: number;
    browserCount: number;
    pwaCount: number;
  } | null>(null);
  const [testingPush, setTestingPush] = useState(false);

  // Poll form state
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollDesc, setPollDesc] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [pollClosesAt, setPollClosesAt] = useState('');
  const [savingPoll, setSavingPoll] = useState(false);

  // Notice inline edit state
  const [editingNoticeId, setEditingNoticeId] = useState<string | null>(null);
  const [enTitle, setEnTitle] = useState('');
  const [enDesc, setEnDesc] = useState('');
  const [enDate, setEnDate] = useState('');
  const [enTime, setEnTime] = useState('');
  const [enLoc, setEnLoc] = useState('');
  const [enImages, setEnImages] = useState<string[]>([]);
  const [enPdfName, setEnPdfName] = useState<string | undefined>(undefined);
  const [enPdfData, setEnPdfData] = useState<string | undefined>(undefined);
  const editNoticePdfRef = useRef<HTMLInputElement | null>(null);

  // Event inline edit state
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [eeTitle, setEeTitle] = useState('');
  const [eeDesc, setEeDesc] = useState('');
  const [eeDate, setEeDate] = useState('');
  const [eeTime, setEeTime] = useState('');
  const [eeLoc, setEeLoc] = useState('');
  const [eeImages, setEeImages] = useState<string[]>([]);
  const [eePdfName, setEePdfName] = useState<string | undefined>(undefined);
  const [eePdfData, setEePdfData] = useState<string | undefined>(undefined);
  const editEventPdfRef = useRef<HTMLInputElement | null>(null);

  // News inline edit state
  const [editingNewsId, setEditingNewsId] = useState<string | null>(null);
  const [enwTitle, setEnwTitle] = useState('');
  const [enwSummary, setEnwSummary] = useState('');
  const [enwContent, setEnwContent] = useState('');
  const [enwCategory, setEnwCategory] = useState('');
  const [enwAuthor, setEnwAuthor] = useState('');
  const [enwDate, setEnwDate] = useState('');
  const [enwImages, setEnwImages] = useState<string[]>([]);

  // Notification inline edit state
  const [editingNotifId, setEditingNotifId] = useState<string | null>(null);
  const [entfTitle, setEntfTitle] = useState('');
  const [entfMsg, setEntfMsg] = useState('');

  // Admin password/create state
  const [currPass, setCurrPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmNewPass, setConfirmNewPass] = useState('');
  const [newAdminUser, setNewAdminUser] = useState('');
  const [newAdminPass, setNewAdminPass] = useState('');
  const [newAdminRole, setNewAdminRole] = useState<StaffRole>('moderator');
  const [newAdminDivision, setNewAdminDivision] = useState('');
  const [updatingDivId, setUpdatingDivId] = useState<string | null>(null);

  // Site settings state
  const [settingsSection, setSettingsSection] = useState<SettingsSection | null>(null);
  const [appLink, setAppLink] = useState(state.settings.appDownloadUrl);
  const [fbLink, setFbLink] = useState(state.settings.facebookUrl);
  const [designerCredit, setDesignerCredit] = useState(state.settings.designerCredit);
  const [constitutionDraft, setConstitutionDraft] = useState(
    state.settings.constitution || DEFAULT_CONSTITUTION_TEXT,
  );
  const [savingConstitution, setSavingConstitution] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const logoRef = useRef<HTMLInputElement | null>(null);
  const csvRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isBootstrapping && !isCheckingAuth && !currentAdmin) {
      navigate('/admin/login');
    }
  }, [isBootstrapping, isCheckingAuth, currentAdmin, navigate]);

  useEffect(() => {
    const map: Record<string, PaymentMethod> = {};
    state.payments.forEach((p) => {
      map[p.id] = { ...p };
    });
    setPaymentDrafts(map);
  }, [state.payments]);

  useEffect(() => {
    setAppLink(state.settings.appDownloadUrl);
    setFbLink(state.settings.facebookUrl);
    setDesignerCredit(state.settings.designerCredit);
    setConstitutionDraft(state.settings.constitution || DEFAULT_CONSTITUTION_TEXT);
  }, [state.settings]);

  useEffect(() => {
    if (tab !== 'settings') {
      setSettingsSection(null);
    }
  }, [tab]);

  useEffect(() => {
    if (
      isDivisionalModerator &&
      tab &&
      tab !== 'committees' &&
      tab !== 'live_chat' &&
      tab !== 'bulk_notice' &&
      tab !== 'change_password'
    ) {
      setTab(null);
      return;
    }
    if (!isSuperAdmin && tab && TABS.some((t) => t.id === tab && t.adminOnly)) {
      setTab(null);
    }
    if (isSuperAdmin && tab === 'change_password') {
      setTab('admins');
    }
  }, [isSuperAdmin, isDivisionalModerator, tab]);

  useEffect(() => {
    if (tab === 'notifications' && currentAdmin) {
      void getPushStats().then((stats) => {
        if (stats) setPushStats(stats);
      });
    }
  }, [tab, currentAdmin, getPushStats]);

  useEffect(() => {
    if (!currentAdmin || !isCloudSynced) return;
    let active = true;
    fetch('/api/admin/chat/threads', {
      headers: getAuthHeaders(),
      credentials: 'include',
      cache: 'no-store',
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { threads?: { unreadByAdmin?: number }[] } | null) => {
        if (!active || !body?.threads) return;
        setChatUnreadCount(
          body.threads.reduce((acc, t) => acc + (Number(t.unreadByAdmin) || 0), 0),
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [currentAdmin, isCloudSynced, getAuthHeaders]);

  const gapMemberNos = useMemo(() => findAvailableGapMemberNos(state.members), [state.members]);

  const normalizedMemberNoPreview = normalizeMemberNoInput(mMemberNo);
  const memberNoConflict = useMemo(() => {
    if (!normalizedMemberNoPreview) return null;
    return (
      state.members.find(
        (m) =>
          m.id !== editingMemberId &&
          m.memberNo.toUpperCase() === normalizedMemberNoPreview.toUpperCase(),
      ) || null
    );
  }, [state.members, editingMemberId, normalizedMemberNoPreview]);

  if (isBootstrapping || isCheckingAuth) {
    return (
      <section className="py-20 bg-slate-50 min-h-[75vh] flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-blue-700 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm text-slate-600">এডমিন সেশন যাচাই করা হচ্ছে...</p>
        </div>
      </section>
    );
  }

  if (!currentAdmin) return null;

  const openNewMember = () => {
    setEditingMemberId(null);
    setMMemberNo('');
    setMName('');
    setMAge('');
    setMProf('');
    setMArea('');
    setMBloodGroup('');
    setMEdu('');
    setMPhone('');
    setMEmail('');
    setMHobbies('');
    setMAbout('');
    setMPhotoUrl(undefined);
    setMPhotoChanged(false);
    setMPhotoVisible(true);
    setMNewPassword('');
    setMemberFormOpen(true);
  };

  const openEditMember = (m: Member) => {
    setEditingMemberId(m.id);
    setMMemberNo(m.memberNo);
    setMName(m.name);
    setMAge(String(m.age));
    setMProf(m.profession);
    setMArea(m.area);
    setMBloodGroup(m.bloodGroup || '');
    setMEdu(m.education || '');
    setMPhone(m.phone || '');
    setMEmail(m.email || '');
    setMHobbies(m.hobbies || '');
    setMAbout(m.about || '');
    setMPhotoUrl(m.photoUrl);
    setMPhotoChanged(false);
    setMPhotoVisible(m.photoVisible);
    setMNewPassword('');
    setMemberFormOpen(true);
  };

  const handleAdminMemberPhotoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (memberPhotoRef.current) memberPhotoRef.current.value = '';
    if (!file) return;
    const res = await readImageFile(file, {
      preserveOriginal: true,
    });
    if (!res.ok) {
      showToast(res.error || 'ছবি পড়া যায়নি', 'error');
      return;
    }
    setMPhotoUrl(res.dataUrl);
    setMPhotoChanged(true);
    setMPhotoVisible(true);
    showToast('নতুন ছবি নির্বাচন হয়েছে — সংরক্ষণ করুন');
  };

  const runConfirmedAction = async () => {
    if (!pendingConfirm) return;
    setConfirmBusy(true);
    try {
      await pendingConfirm.action();
      setPendingConfirm(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  const saveMember = async (e: React.FormEvent) => {
    e.preventDefault();
    const ageNum = Number(mAge);
    if (!mName.trim() || !mAge.trim() || !mProf.trim() || !mArea.trim() || Number.isNaN(ageNum)) {
      showToast('অনুগ্রহ করে সকল বাধ্যতামূলক ক্ষেত্র পূরণ করুন', 'error');
      return;
    }

    const rawMemberNo = mMemberNo.trim();
    const normalizedNo = normalizeMemberNoInput(rawMemberNo);
    if (editingMemberId && !normalizedNo) {
      showToast('সদস্য নং ফাঁকা রাখা যাবে না (যেমন: CKS-105)', 'error');
      return;
    }
    if (rawMemberNo && !isValidMemberNoFormat(normalizedNo)) {
      showToast('সঠিক সদস্য নং দিন (যেমন: CKS-105)', 'error');
      return;
    }
    if (normalizedNo && memberNoConflict) {
      showToast(
        `সদস্য নং (${memberNoConflict.memberNo}) ইতিমধ্যে '${memberNoConflict.name}'-এর জন্য ব্যবহৃত হচ্ছে`,
        'error',
      );
      return;
    }

    const payload = {
      ...(normalizedNo ? { memberNo: normalizedNo } : {}),
      name: mName.trim(),
      age: ageNum,
      profession: mProf.trim(),
      area: mArea.trim(),
      bloodGroup: mBloodGroup.trim() || undefined,
      education: mEdu.trim() || undefined,
      phone: mPhone.trim() || undefined,
      email: mEmail.trim() || undefined,
      hobbies: mHobbies.trim() || undefined,
      about: mAbout.trim() || undefined,
      photoVisible: true,
      ...(mPhotoChanged ? { photoUrl: mPhotoUrl || '' } : {}),
    };
    if (editingMemberId) {
      const targetId = editingMemberId;
      const oldMember = state.members.find((m) => m.id === targetId);
      const numberChangedNote =
        oldMember && normalizedNo && oldMember.memberNo !== normalizedNo
          ? ` (সদস্য নং: ${oldMember.memberNo} -> ${normalizedNo})`
          : '';
      setPendingConfirm({
        title: 'সদস্যের তথ্য সংশোধন',
        message: `আপনি কি '${payload.name}'-এর সংশোধিত তথ্য${numberChangedNote} সেভ করতে চান?`,
        confirmLabel: 'হ্যাঁ, সেভ করুন',
        tone: 'primary',
        busyLabel: 'সেভ হচ্ছে...',
        action: async () => {
          const ok = await updateMember(targetId, payload);
          if (!ok) return;
          showToast('সদস্য আপডেট করা হয়েছে');
          setMemberFormOpen(false);
          setEditingMemberId(null);
          setMPhotoChanged(false);
        },
      });
      return;
    }
    setSavingSection('member_create');
    try {
      const created = await addMember({
        ...payload,
        photoUrl: mPhotoUrl || undefined,
      });
      if (!created) return;
      showToast('সদস্য যোগ করা হয়েছে');
      setMemberFormOpen(false);
      setEditingMemberId(null);
      setMPhotoChanged(false);
    } finally {
      setSavingSection(null);
    }
  };

  const renderMemberForm = (isInlineEdit: boolean) => (
    <form
      onSubmit={saveMember}
      className={`p-4 sm:p-5 rounded-lg border space-y-4 ${
        isInlineEdit
          ? 'border-blue-300 bg-blue-50/60 my-1'
          : 'border-slate-200 bg-slate-50'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm sm:text-base font-bold text-slate-900">
          {isInlineEdit ? `সদস্য সম্পাদন করুন — ${mName}` : 'নতুন সদস্য যোগ করুন'}
        </h3>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div className="sm:col-span-2 rounded-lg border border-slate-200 bg-white p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="admin-member-no" className="text-xs font-semibold text-slate-800">
              {isInlineEdit ? 'সদস্য নং (পরিবর্তনযোগ্য) *' : 'সদস্য নং (ঐচ্ছিক — ফাঁকা রাখলে স্বয়ংক্রিয় হবে)'}
            </label>
            <span className="text-[11px] text-slate-500">
              উদাহরণ: CKS-105 (শুধু ১০৫ লিখলেও CKS-105 হবে)
            </span>
          </div>
          <input
            id="admin-member-no"
            type="text"
            required={isInlineEdit}
            value={mMemberNo}
            onChange={(e) => setMMemberNo(e.target.value)}
            placeholder={isInlineEdit ? 'যেমন: CKS-105' : 'স্বয়ংক্রিয় অথবা খালি থাকা নম্বর দিন (যেমন: CKS-105)'}
            className={`w-full px-3 py-2 min-h-[40px] text-sm bg-white border rounded-lg font-mono tabular-nums ${
              memberNoConflict ? 'border-red-400 focus:outline-none' : 'border-slate-300'
            }`}
          />
          {memberNoConflict ? (
            <p className="text-xs font-medium text-red-700">
              সদস্য নং ({memberNoConflict.memberNo}) ইতিমধ্যে &ldquo;{memberNoConflict.name}&rdquo;-এর জন্য ব্যবহৃত হচ্ছে।
            </p>
          ) : null}
          {gapMemberNos.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span className="text-[11px] font-medium text-slate-600">
                ডিলিট হওয়া খালি নম্বর (ক্লিক করে বসান):
              </span>
              {gapMemberNos.map((gapNo) => (
                <button
                  key={gapNo}
                  type="button"
                  onClick={() => setMMemberNo(gapNo)}
                  className={`px-2 py-1 text-[11px] font-semibold font-mono rounded-md border cursor-pointer transition-colors ${
                    normalizedMemberNoPreview === gapNo
                      ? 'bg-blue-700 text-white border-blue-700'
                      : 'bg-blue-50 text-blue-800 border-blue-200 hover:bg-blue-100'
                  }`}
                >
                  {gapNo}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <input
          type="text"
          required
          value={mName}
          onChange={(e) => setMName(e.target.value)}
          placeholder="নাম *"
          className="px-3 py-2 min-h-[40px] text-sm bg-white border border-slate-300 rounded-lg"
        />
        <input
          type="number"
          required
          min={16}
          max={100}
          value={mAge}
          onChange={(e) => setMAge(e.target.value)}
          placeholder="বয়স *"
          className="px-3 py-2 min-h-[40px] text-sm bg-white border border-slate-300 rounded-lg tabular-nums"
        />
        <input
          type="text"
          required
          value={mProf}
          onChange={(e) => setMProf(e.target.value)}
          placeholder="পেশা *"
          className="px-3 py-2 min-h-[40px] text-sm bg-white border border-slate-300 rounded-lg"
        />
        <div className="sm:col-span-2">
          <BangladeshLocationPicker
            value={mArea}
            onChange={setMArea}
            required
            compact
          />
        </div>
        <select
          value={mBloodGroup}
          onChange={(e) => setMBloodGroup(e.target.value)}
          aria-label="রক্তের গ্রুপ"
          className="px-3 py-2 min-h-[40px] text-sm bg-white border border-slate-300 rounded-lg"
        >
          <option value="">রক্তের গ্রুপ (ঐচ্ছিক)</option>
          {BLOOD_GROUPS.map((bg) => (
            <option key={bg} value={bg}>
              {bg}
            </option>
          ))}
        </select>
        <input
          type="text"
          value={mEdu}
          onChange={(e) => setMEdu(e.target.value)}
          placeholder="শিক্ষাগত যোগ্যতা"
          className="px-3 py-2 min-h-[40px] text-sm bg-white border border-slate-300 rounded-lg"
        />
        <input
          type="tel"
          value={mPhone}
          onChange={(e) => setMPhone(e.target.value)}
          placeholder="ফোন নম্বর"
          className="px-3 py-2 min-h-[40px] text-sm bg-white border border-slate-300 rounded-lg tabular-nums"
        />
        <input
          type="email"
          value={mEmail}
          onChange={(e) => setMEmail(e.target.value)}
          placeholder="ইমেইল"
          className="px-3 py-2 min-h-[40px] text-sm bg-white border border-slate-300 rounded-lg"
        />
        <input
          type="text"
          value={mHobbies}
          onChange={(e) => setMHobbies(e.target.value)}
          placeholder="শখ"
          className="px-3 py-2 min-h-[40px] text-sm bg-white border border-slate-300 rounded-lg"
        />
        <textarea
          rows={2}
          value={mAbout}
          onChange={(e) => setMAbout(e.target.value)}
          placeholder="সম্পর্কে"
          className="sm:col-span-2 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
        />
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 flex flex-wrap items-center gap-4">
        <MemberAvatar
          src={mPhotoUrl}
          photoVisible={Boolean(mPhotoUrl)}
          alt={mName || 'সদস্যের ছবি'}
          className="w-16 h-16 rounded-full border border-slate-300 bg-white shrink-0"
        />
        <div className="flex-1 min-w-[200px] space-y-2">
          <input
            ref={memberPhotoRef}
            type="file"
            accept="image/*"
            onChange={handleAdminMemberPhotoFile}
            className="hidden"
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => memberPhotoRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>{mPhotoUrl ? 'ছবি পরিবর্তন করুন' : 'ছবি আপলোড করুন'}</span>
            </button>
            {mPhotoUrl ? (
              <button
                type="button"
                onClick={() => {
                  setMPhotoUrl(undefined);
                  setMPhotoChanged(true);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] text-xs font-medium text-red-600 bg-white border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>ছবি সরান</span>
              </button>
            ) : null}
          </div>
        </div>
      </div>
      {isInlineEdit && editingMemberId && isSuperAdmin ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs sm:text-sm font-bold text-emerald-950">
              সদস্য লগইন পাসওয়ার্ড ও ইমেইল সেট (শুধুমাত্র এডমিন)
            </p>
            <span className="text-[11px] text-emerald-800">
              উপরের ইমেইল ক্ষেত্রের ইমেইলসহ নতুন পাসওয়ার্ড সেট করুন
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={mNewPassword}
              onChange={(e) => setMNewPassword(e.target.value)}
              placeholder="নতুন পাসওয়ার্ড লিখুন (কমপক্ষে ৪ অক্ষর)"
              className="flex-1 min-w-[200px] px-3 py-1.5 min-h-[38px] text-xs sm:text-sm bg-white border border-slate-300 rounded-lg"
            />
            <button
              type="button"
              disabled={mCredBusy || !mNewPassword.trim()}
              onClick={() => {
                if (mNewPassword.trim().length < 4) {
                  showToast('নতুন পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে', 'error');
                  return;
                }
                const targetId = editingMemberId;
                const nextPass = mNewPassword.trim();
                const nextEmail = mEmail.trim();
                const shouldSend = mSendCredEmail;
                setPendingConfirm({
                  title: 'লগইন পাসওয়ার্ড পরিবর্তন',
                  message: `আপনি কি '${mName}'-এর নতুন পাসওয়ার্ড ও ইমেইল সেট করতে চান?`,
                  confirmLabel: 'হ্যাঁ, সেভ করুন',
                  tone: 'primary',
                  busyLabel: 'সেভ হচ্ছে...',
                  action: async () => {
                    setMCredBusy(true);
                    try {
                      const res = await adminUpdateMemberCredentials(targetId, {
                        email: nextEmail,
                        newPassword: nextPass,
                        sendEmail: shouldSend,
                      });
                      if (res.ok) {
                        setMNewPassword('');
                        showToast(
                          res.emailed
                            ? 'ইমেইল ও নতুন পাসওয়ার্ড সেট করে সদস্যের ইমেইলে পাঠানো হয়েছে'
                            : 'ইমেইল ও নতুন পাসওয়ার্ড সেট করা হয়েছে',
                        );
                      }
                    } finally {
                      setMCredBusy(false);
                    }
                  },
                });
              }}
              className="px-3 py-1.5 min-h-[38px] text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
            >
              {mCredBusy ? 'সেভ হচ্ছে...' : 'পাসওয়ার্ড সেট করুন'}
            </button>
            <button
              type="button"
              disabled={mCredBusy}
              onClick={() => {
                const targetId = editingMemberId;
                const nextEmail = mEmail.trim();
                const shouldSend = mSendCredEmail;
                setPendingConfirm({
                  title: 'ডিফল্ট পাসওয়ার্ড রিসেট',
                  message: `আপনি কি '${mName}'-এর পাসওয়ার্ড ডিফল্ট (১২৩৪)-এ রিসেট করতে চান?`,
                  confirmLabel: 'হ্যাঁ, রিসেট করুন',
                  tone: 'primary',
                  busyLabel: 'সেভ হচ্ছে...',
                  action: async () => {
                    setMCredBusy(true);
                    try {
                      const res = await adminUpdateMemberCredentials(targetId, {
                        email: nextEmail,
                        resetToDefault: true,
                        sendEmail: shouldSend,
                      });
                      if (res.ok) {
                        setMNewPassword('');
                        showToast('পাসওয়ার্ড ডিফল্ট (১২৩৪)-এ রিসেট করা হয়েছে');
                      }
                    } finally {
                      setMCredBusy(false);
                    }
                  },
                });
              }}
              className="px-3 py-1.5 min-h-[38px] text-xs font-semibold text-emerald-900 bg-white border border-emerald-300 rounded-lg hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
            >
              ডিফল্ট (১২৩৪) রিসেট
            </button>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={mSendCredEmail}
              onChange={(e) => setMSendCredEmail(e.target.checked)}
              className="accent-emerald-700"
            />
            <span>আপডেট করা পাসওয়ার্ড ও ইমেইল তথ্য সদস্যের ইমেইলেও পাঠান</span>
          </label>
        </div>
      ) : null}
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => {
            setMemberFormOpen(false);
            setEditingMemberId(null);
          }}
          className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg bg-white hover:bg-slate-50 cursor-pointer"
        >
          বাতিল
        </button>
        <button
          type="submit"
          disabled={savingSection === 'member_create'}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
        >
          {savingSection === 'member_create' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
          <span>{savingSection === 'member_create' ? 'সেভ হচ্ছে...' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>
    </form>
  );

  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const res = await readPdfFile(file);
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    setNPdfName(res.name);
    setNPdfData(res.dataUrl);
    showToast('PDF ফাইল সংযুক্ত হয়েছে');
  };

  const getItemImages = (item: { imageUrl?: string; images?: string[] }): string[] => {
    if (item.images && item.images.length > 0) return item.images;
    return item.imageUrl ? [item.imageUrl] : [];
  };

  const saveNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nTitle.trim() || !nDate.trim()) {
      showToast('অনুগ্রহ করে শিরোনাম ও তারিখ পূরণ করুন', 'error');
      return;
    }
    setSavingSection('notice_create');
    try {
      const ok = await addNotice({
        title: nTitle.trim(),
        description: nDesc.trim() || 'বিস্তারিত তথ্যের জন্য সংযুক্ত ফাইল দেখুন।',
        date: nDate,
        time: nTime.trim() || undefined,
        location: nLoc.trim() || undefined,
        imageUrl: nImages[0] || undefined,
        images: nImages.length > 0 ? nImages : undefined,
        pdfName: nPdfName,
        pdfDataUrl: nPdfData,
      });
      if (!ok) return;
      setNTitle('');
      setNDesc('');
      setNTime('');
      setNLoc('');
      setNImages([]);
      setNPdfName(undefined);
      setNPdfData(undefined);
      if (pdfRef.current) pdfRef.current.value = '';
      showToast('নতুন নোটিশ যোগ করা হয়েছে');
    } finally {
      setSavingSection(null);
    }
  };

  const saveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eTitle.trim() || !eDate.trim()) {
      showToast('অনুগ্রহ করে ইভেন্টের নাম ও তারিখ পূরণ করুন', 'error');
      return;
    }
    setSavingSection('event_create');
    try {
      const ok = await addEvent({
        title: eTitle.trim(),
        description: eDesc.trim() || 'সকল সদস্যের উপস্থিতি কাম্য।',
        date: eDate,
        time: eTime.trim() || 'বিকাল ৪:০০ মিনিট',
        location: eLoc.trim() || 'ঢাকা',
        imageUrl: eImages[0] || undefined,
        images: eImages.length > 0 ? eImages : undefined,
        pdfName: ePdfName,
        pdfDataUrl: ePdfData,
      });
      if (!ok) return;
      setETitle('');
      setEDesc('');
      setETime('');
      setELoc('');
      setEImages([]);
      setEPdfName(undefined);
      setEPdfData(undefined);
      if (eventPdfRef.current) eventPdfRef.current.value = '';
      showToast('নতুন ইভেন্ট যোগ করা হয়েছে');
    } finally {
      setSavingSection(null);
    }
  };

  const saveNews = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nwTitle.trim() || !nwContent.trim()) {
      showToast('অনুগ্রহ করে নিউজের শিরোনাম ও বিস্তারিত লিখুন', 'error');
      return;
    }
    setSavingSection('news_create');
    try {
      const ok = await addNews({
        title: nwTitle.trim(),
        summary: nwSummary.trim() || nwContent.trim().slice(0, 200),
        content: nwContent.trim(),
        category: nwCategory.trim() || 'সংবাদ',
        author: nwAuthor.trim() || 'সংবাদ ডেস্ক',
        publishedAt: nwDate || getTodayIso(),
        imageUrl: nwImages[0] || undefined,
        images: nwImages.length > 0 ? nwImages : undefined,
      });
      if (!ok) return;
      setNwTitle('');
      setNwSummary('');
      setNwContent('');
      setNwImages([]);
      showToast('নতুন নিউজ প্রকাশিত হয়েছে');
    } finally {
      setSavingSection(null);
    }
  };

  const handlePasswordChange = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currPass || !newPass || !confirmNewPass) {
      showToast('সকল ক্ষেত্র পূরণ করুন', 'error');
      return;
    }
    if (newPass.length < 4) {
      showToast('নতুন পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে', 'error');
      return;
    }
    if (newPass !== confirmNewPass) {
      showToast('নতুন পাসওয়ার্ড মিলছে না', 'error');
      return;
    }
    const cPass = currPass;
    const nPass = newPass;
    if (!isSuperAdmin) {
      setSavingSection('password');
      void changeAdminPassword(cPass, nPass)
        .then((res) => {
          if (!res.ok) {
            showToast(res.error || 'ত্রুটি হয়েছে', 'error');
            return;
          }
          setCurrPass('');
          setNewPass('');
          setConfirmNewPass('');
          showToast('পাসওয়ার্ড সাথে সাথে পরিবর্তন হয়েছে');
        })
        .finally(() => {
          setSavingSection(null);
        });
      return;
    }
    setPendingConfirm({
      title: 'এডমিন পাসওয়ার্ড পরিবর্তন',
      message: 'আপনি কি আপনার এডমিন লগইন পাসওয়ার্ড পরিবর্তন করে সেভ করতে চান?',
      confirmLabel: 'হ্যাঁ, পরিবর্তন করুন',
      tone: 'primary',
      busyLabel: 'সেভ হচ্ছে...',
      action: async () => {
        const res = await changeAdminPassword(cPass, nPass);
        if (!res.ok) {
          showToast(res.error || 'ত্রুটি হয়েছে', 'error');
          return;
        }
        setCurrPass('');
        setNewPass('');
        setConfirmNewPass('');
        showToast('পাসওয়ার্ড পরিবর্তন সফল');
      },
    });
  };

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSection('admin_create');
    try {
      const assignedDiv = newAdminRole === 'moderator' ? newAdminDivision || null : null;
      const res = await createAdminAccount(newAdminUser, newAdminPass, newAdminRole, assignedDiv);
      if (!res.ok) {
        showToast(res.error || 'ত্রুটি হয়েছে', 'error');
        return;
      }
      setNewAdminUser('');
      setNewAdminPass('');
      setNewAdminDivision('');
      showToast(
        newAdminRole === 'moderator'
          ? assignedDiv
            ? `${assignedDiv} বিভাগীয় মডারেটর যোগ করা হয়েছে`
            : 'নতুন মডারেটর যোগ করা হয়েছে'
          : 'নতুন এডমিন যোগ করা হয়েছে',
      );
    } finally {
      setSavingSection(null);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (logoRef.current) logoRef.current.value = '';
    if (!file) return;
    const res = await readImageFile(file, {
      preserveOriginal: true,
    });
    if (!res.ok) {
      showToast('লোগো আপলোড ব্যর্থ', 'error');
      return;
    }
    const logoDataUrl = res.dataUrl;
    setPendingConfirm({
      title: 'সাইট লোগো পরিবর্তন',
      message: 'আপনি কি নতুন লোগোটি ওয়েবসাইটে সেভ করতে চান?',
      confirmLabel: 'হ্যাঁ, সেভ করুন',
      tone: 'primary',
      busyLabel: 'সেভ হচ্ছে...',
      action: async () => {
        const ok = await updateSettings({ logoUrl: logoDataUrl });
        if (ok) {
          showToast('লোগো আপলোড সফল');
        }
      },
    });
  };

  return (
    <section className="py-10 lg:py-14 bg-slate-50 min-h-[75vh]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-8">
        {/* Top bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-200">
          <div>
            {isSuperAdmin ? (
              <>
                <p className="text-xs font-medium text-blue-700">
                  লগইনকৃত: {currentAdmin} · এডমিন
                </p>
                <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
                  এডমিন ড্যাশবোর্ড
                </h1>
              </>
            ) : isDivisionalModerator ? (
              <>
                <p className="text-xs font-semibold text-blue-700">
                  বিভাগীয় মডারেটর · {currentDivision} বিভাগ
                </p>
                <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
                  {currentAdmin}
                </h1>
              </>
            ) : (
              <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
                {currentAdmin}
              </h1>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              logoutAdmin();
              showToast('সফলভাবে লগআউট হয়েছেন', 'info');
              navigate('/');
            }}
            className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer self-start sm:self-auto"
          >
            <LogOut className="w-4 h-4" />
            <span>লগআউট</span>
          </button>
        </div>

        {isSuperAdmin && schemaPending && tab !== 'activities' ? (
          <SchemaMigrationNotice />
        ) : null}

        {tab === null ? (
          /* Card-Style Option Grid (Home of Admin Dashboard) */
          <nav
            aria-label="ড্যাশবোর্ড অপশনসমূহ"
            className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3"
          >
            {visibleTabs.map((item) => {
              const Icon = item.icon;
              let metaText = '';
              let highlightMeta = false;
              switch (item.id) {
                case 'members':
                  metaText = `${toBnDigits(state.members.length)} জন সদস্য`;
                  break;
                case 'edits':
                  metaText =
                    pendingEditsCount > 0
                      ? `${toBnDigits(pendingEditsCount)} টি অপেক্ষমাণ`
                      : memberEditRequests.length > 0
                        ? `${toBnDigits(memberEditRequests.length)} টি পরিবর্তন`
                        : 'স্বয়ংক্রিয় আপডেট লগ';
                  highlightMeta = pendingEditsCount > 0;
                  break;
                case 'password_resets':
                  metaText =
                    passwordResetPendingCount > 0
                      ? `${toBnDigits(passwordResetPendingCount)} টি অপেক্ষমাণ`
                      : 'বাল্ক ও ডিফল্ট রিসেট';
                  highlightMeta = passwordResetPendingCount > 0;
                  break;
                case 'live_chat':
                  metaText =
                    chatUnreadCount > 0
                      ? `${toBnDigits(chatUnreadCount)} টি নতুন মেসেজ`
                      : isDivisionalModerator
                        ? `${currentDivision} বিভাগের সদস্য চ্যাট`
                        : 'সাইট ও ফেসবুক ইনবক্স';
                  highlightMeta = chatUnreadCount > 0;
                  break;
                case 'bulk_notice':
                  metaText = isDivisionalModerator
                    ? `${currentDivision} বিভাগে ইমেইল`
                    : 'ইমেল ও হোয়াটসঅ্যাপ';
                  break;
                case 'notices':
                  metaText = `${toBnDigits(state.notices.length)} টি নোটিশ`;
                  break;
                case 'events':
                  metaText = `${toBnDigits(state.events.length)} টি ইভেন্ট`;
                  break;
                case 'news':
                  metaText = `${toBnDigits(state.news.length)} টি সংবাদ`;
                  break;
                case 'polls':
                  metaText = `${toBnDigits((state.polls || []).length)} টি জরিপ`;
                  break;
                case 'committees':
                  metaText =
                    pendingCommitteeRequestsCount > 0
                      ? `${toBnDigits(pendingCommitteeRequestsCount)} টি অনুমোদনের অপেক্ষায়`
                      : `${toBnDigits(scopedCommitteesCount)} টি কমিটি`;
                  highlightMeta = pendingCommitteeRequestsCount > 0;
                  break;
                case 'notifications':
                  metaText = `${toBnDigits(state.notifications.length + state.contactMessages.length)} টি বার্তা ও বিজ্ঞপ্তি`;
                  break;
                case 'donations':
                  metaText = `${toBnDigits(state.payments.length)} টি পেমেন্ট মাধ্যম`;
                  break;
                case 'activities':
                  metaText =
                    activeUndoCount > 0
                      ? `${toBnDigits(activeUndoCount)} টি রিস্টোরযোগ্য`
                      : 'কার্যক্রম ইতিহাস';
                  highlightMeta = activeUndoCount > 0;
                  break;
                case 'storage':
                  metaText = '৫০০ MB হিসাব ও ক্লিনআপ';
                  break;
                case 'admins':
                  metaText = `${toBnDigits(staffAccounts.length)} টি স্টাফ অ্যাকাউন্ট`;
                  break;
                case 'change_password':
                  metaText = 'নিজের লগইন পাসওয়ার্ড';
                  break;
                case 'settings':
                  metaText = 'স্লাইডার, গঠনতন্ত্র ও ব্যাকআপ';
                  break;
              }
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    if (item.id === 'activities') {
                      refreshModeratorActivities();
                    } else if (item.id === 'edits') {
                      refreshMemberEditRequests();
                    } else if (item.id === 'committees') {
                      refreshCommitteeChangeRequests();
                    }
                  }}
                  className="group flex flex-col justify-between gap-2.5 p-4 min-h-[100px] rounded-xl border border-slate-200 bg-white text-slate-900 text-left hover:border-blue-400 hover:bg-slate-50/70 transition-colors focus-visible:outline-2 focus-visible:outline-blue-700 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="w-9 h-9 rounded-lg bg-blue-50 text-blue-700 group-hover:bg-blue-100 flex items-center justify-center shrink-0 transition-colors">
                      <Icon className="w-4 h-4" />
                    </span>
                    {highlightMeta ? (
                      <span className="text-xs font-bold tabular-nums whitespace-nowrap text-amber-700">
                        {item.id === 'edits'
                          ? toBnDigits(pendingEditsCount)
                          : item.id === 'password_resets'
                            ? toBnDigits(passwordResetPendingCount)
                            : item.id === 'live_chat'
                              ? toBnDigits(chatUnreadCount)
                              : item.id === 'committees'
                                ? toBnDigits(pendingCommitteeRequestsCount)
                                : toBnDigits(activeUndoCount)}
                      </span>
                    ) : null}
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs sm:text-sm font-bold leading-snug text-slate-900">
                      {item.label}
                    </p>
                    <p
                      className={`text-[11px] leading-tight truncate tabular-nums ${
                        highlightMeta ? 'text-amber-700 font-semibold' : 'text-slate-500'
                      }`}
                    >
                      {metaText}
                    </p>
                  </div>
                </button>
              );
            })}
          </nav>
        ) : (
          /* Inside Selected Option View */
          <div className="space-y-6">
            {(() => {
              const currentTabMeta = visibleTabs.find((t) => t.id === tab);
              const ActiveIcon = currentTabMeta?.icon;
              return (
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => setTab(null)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs sm:text-sm font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:text-slate-900 hover:border-slate-300 transition-colors cursor-pointer shrink-0"
                    >
                      <ArrowLeft className="w-4 h-4 shrink-0" />
                      <span>ফিরে যান</span>
                    </button>
                    {currentTabMeta ? (
                      <div className="flex items-center gap-2 min-w-0">
                        {ActiveIcon ? <ActiveIcon className="w-4 h-4 text-blue-700 shrink-0" /> : null}
                        <span className="text-sm sm:text-base font-bold text-slate-900 truncate">
                          {currentTabMeta.label}
                        </span>
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })()}
            {/* 1. Members */}
            {tab === 'members' ? (
              <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">সদস্য ব্যবস্থাপনা</h2>
                    <p className="text-xs text-slate-500 tabular-nums">
                      মোট সদস্য: {toBnDigits(state.members.length)} জন
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {isSuperAdmin ? (
                      <>
                        <input
                          ref={csvRef}
                          type="file"
                          accept=".csv,text/csv"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            const reader = new FileReader();
                            reader.onload = async () => {
                              if (typeof reader.result !== 'string') return;
                              const parsed = parseMembersCsv(reader.result);
                              if (parsed.length === 0) {
                                showToast('CSV ফাইলে কোনো বৈধ সদস্য পাওয়া যায়নি', 'error');
                              } else {
                                const res = await importBackupJson(JSON.stringify({ members: parsed }));
                                if (!res.ok) {
                                  showToast(res.error || 'CSV ইমপোর্ট ব্যর্থ হয়েছে', 'error');
                                } else {
                                  showToast(`${toBnDigits(parsed.length)} জন সদস্য সফলভাবে ইমপোর্ট হয়েছে!`);
                                }
                              }
                              if (csvRef.current) csvRef.current.value = '';
                            };
                            reader.readAsText(file, 'utf-8');
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => csvRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-blue-700 border border-blue-200 bg-blue-50 rounded-lg hover:bg-blue-100 cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>CSV ইমপোর্ট</span>
                        </button>
                      </>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => {
                        downloadMembersCsv(state.members);
                        showToast('সদস্য তালিকা CSV ডাউনলোড হয়েছে');
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>CSV ডাউনলোড</span>
                    </button>
                    <button
                      type="button"
                      onClick={openNewMember}
                      className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>নতুন সদস্য</span>
                    </button>
                  </div>
                </div>

                {/* Top form ONLY when adding a brand new member */}
                {memberFormOpen && !editingMemberId ? renderMemberForm(false) : null}

                {/* Quick search bar & committee membership filter for members */}
                {(() => {
                  const committeesByMemberId = new Map<
                    string,
                    { committeeId: string; committeeName: string; role: string }[]
                  >();
                  for (const comm of state.committees) {
                    for (const a of comm.assignments) {
                      if (a.isExternal) continue;
                      const list = committeesByMemberId.get(a.memberId) || [];
                      list.push({
                        committeeId: comm.id,
                        committeeName: comm.name,
                        role: a.role || 'সদস্য',
                      });
                      committeesByMemberId.set(a.memberId, list);
                    }
                  }
                  const inCommitteeTotal = state.members.reduce(
                    (acc, m) => acc + ((committeesByMemberId.get(m.id)?.length || 0) > 0 ? 1 : 0),
                    0,
                  );
                  const noCommitteeTotal = Math.max(0, state.members.length - inCommitteeTotal);
                  const filteredAdminMembers = state.members.filter((m) => {
                    const memberComms = committeesByMemberId.get(m.id) || [];
                    if (adminMemberCommitteeFilter === 'in_committee' && memberComms.length === 0) {
                      return false;
                    }
                    if (adminMemberCommitteeFilter === 'no_committee' && memberComms.length > 0) {
                      return false;
                    }
                    const q = adminMemberQuery.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      m.name.toLowerCase().includes(q) ||
                      m.memberNo.toLowerCase().includes(q) ||
                      m.profession.toLowerCase().includes(q) ||
                      m.area.toLowerCase().includes(q) ||
                      memberComms.some(
                        (c) =>
                          c.committeeName.toLowerCase().includes(q) ||
                          c.role.toLowerCase().includes(q),
                      )
                    );
                  });

                  const allDuplicateGroups = findDuplicateMemberGroups(state.members);
                  const dismissedSet = new Set(dismissedDupGroups);
                  const activeDuplicateGroups = allDuplicateGroups.filter(
                    (g) => !dismissedSet.has(g.id),
                  );
                  const dismissedCount = allDuplicateGroups.length - activeDuplicateGroups.length;

                  return (
                    <>
                      <div className="space-y-3">
                        <div className="relative">
                          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            value={adminMemberQuery}
                            onChange={(e) => setAdminMemberQuery(e.target.value)}
                            placeholder="নাম, সদস্য নং, পেশা, এলাকা বা কমিটি দিয়ে খুঁজুন..."
                            className="w-full pl-10 pr-4 py-2 min-h-[40px] text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-blue-600"
                          />
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {(
                              [
                                {
                                  id: 'all',
                                  label: `সবাই (${toBnDigits(state.members.length)})`,
                                },
                                {
                                  id: 'in_committee',
                                  label: `কমিটিতে আছে (${toBnDigits(inCommitteeTotal)})`,
                                },
                                {
                                  id: 'no_committee',
                                  label: `কোনো কমিটিতে নেই (${toBnDigits(noCommitteeTotal)})`,
                                },
                              ] as const
                            ).map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => setAdminMemberCommitteeFilter(opt.id)}
                                className={`px-2.5 py-1.5 min-h-[32px] rounded-md border text-xs font-medium transition-colors cursor-pointer tabular-nums ${
                                  adminMemberCommitteeFilter === opt.id
                                    ? opt.id === 'in_committee'
                                      ? 'bg-amber-600 text-white border-amber-600'
                                      : opt.id === 'no_committee'
                                        ? 'bg-emerald-700 text-white border-emerald-700'
                                        : 'bg-blue-700 text-white border-blue-700'
                                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setShowDuplicateChecker((prev) => !prev)}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-md border text-xs font-semibold transition-colors cursor-pointer ${
                                showDuplicateChecker
                                  ? 'bg-amber-600 text-white border-amber-600'
                                  : activeDuplicateGroups.length > 0
                                    ? 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              <span>ডুপ্লিকেট চেক করুন</span>
                              {activeDuplicateGroups.length > 0 ? (
                                <span
                                  className={`px-1.5 py-0.5 rounded-full text-[10px] leading-none tabular-nums ${
                                    showDuplicateChecker
                                      ? 'bg-white/25 text-white'
                                      : 'bg-amber-600 text-white'
                                  }`}
                                >
                                  {toBnDigits(activeDuplicateGroups.length)}
                                </span>
                              ) : null}
                            </button>
                            {isSuperAdmin ? (
                              <button
                                type="button"
                                onClick={() => setTab('password_resets')}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-md border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 text-xs font-semibold transition-colors cursor-pointer"
                              >
                                <KeyRound className="w-3.5 h-3.5 shrink-0" />
                                <span>পাসওয়ার্ড রিসেট সেন্টার</span>
                              </button>
                            ) : null}
                            <span className="inline-flex items-center gap-1.5 text-xs text-amber-700">
                              <span className="w-2 h-2 rounded-full bg-amber-500" />
                              <span>কমিটিতে যুক্ত সদস্য</span>
                            </span>
                          </div>
                        </div>

                        {showDuplicateChecker ? (
                          <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 space-y-3">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="space-y-0.5">
                                <h3 className="text-sm font-bold text-slate-900">
                                  ডুপ্লিকেট সদস্য যাচাই ({toBnDigits(activeDuplicateGroups.length)}টি গ্রুপ)
                                </h3>
                                <p className="text-xs text-slate-600">
                                  সদস্যরা এখন ডুপ্লিকেট হলেও বায়োডাটা জমা দিতে পারেন। আপনি এখানে দেখে যে কোনোটি ডিলিট অথবা সবগুলো রাখতে পারেন।
                                </p>
                              </div>
                              <div className="flex items-center gap-2">
                                {dismissedCount > 0 ? (
                                  <button
                                    type="button"
                                    onClick={() => persistDismissedDupGroups([])}
                                    className="px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-white border border-blue-200 rounded-md hover:bg-blue-50 cursor-pointer"
                                  >
                                    উপেক্ষিত গ্রুপ পুনরায় দেখুন ({toBnDigits(dismissedCount)})
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  onClick={() => setShowDuplicateChecker(false)}
                                  className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-white rounded-md cursor-pointer"
                                  aria-label="বন্ধ করুন"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              </div>
                            </div>

                            {activeDuplicateGroups.length === 0 ? (
                              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs sm:text-sm font-medium text-emerald-800">
                                কোনো ডুপ্লিকেট সদস্য পাওয়া যায়নি।
                              </div>
                            ) : (
                              <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
                                {activeDuplicateGroups.map((group) => (
                                  <div
                                    key={group.id}
                                    className="rounded-lg border border-amber-200 bg-white overflow-hidden"
                                  >
                                    <div className="px-3.5 py-2.5 bg-amber-50/70 border-b border-amber-100 flex flex-wrap items-center justify-between gap-2">
                                      <div className="text-xs text-slate-700">
                                        <span className="font-bold text-amber-900 tabular-nums">
                                          {toBnDigits(group.members.length)}টি মিল
                                        </span>
                                        {group.matchedFields.length > 0 ? (
                                          <>
                                            <span className="mx-1.5 text-slate-400">•</span>
                                            <span>মিলে যাওয়া তথ্য: </span>
                                            <span className="font-semibold text-slate-900">
                                              {group.matchedFields.join(', ')}
                                            </span>
                                          </>
                                        ) : null}
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          persistDismissedDupGroups(
                                            Array.from(new Set([...dismissedDupGroups, group.id])),
                                          );
                                          showToast('এই গ্রুপের সবগুলো সদস্য রাখা হয়েছে', 'info');
                                        }}
                                        className="px-2.5 py-1 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100 cursor-pointer"
                                      >
                                        সবগুলো রাখুন
                                      </button>
                                    </div>
                                    <div className="divide-y divide-slate-100">
                                      {group.members.map((dm) => {
                                        const dmComms = committeesByMemberId.get(dm.id) || [];
                                        return (
                                          <div
                                            key={dm.id}
                                            className="px-3.5 py-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3"
                                          >
                                            <div className="flex items-center gap-3 min-w-0 flex-1">
                                              <MemberAvatar
                                                src={dm.photoUrl}
                                                photoVisible={Boolean(dm.photoUrl)}
                                                alt={dm.name}
                                                className="w-10 h-10 rounded-full border border-slate-200 bg-white shrink-0"
                                              />
                                              <div className="min-w-0 space-y-0.5">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                  <span className="text-sm font-bold text-slate-900 break-words">
                                                    {dm.name}
                                                  </span>
                                                  <span className="text-xs font-semibold text-blue-700 tabular-nums">
                                                    ({dm.memberNo})
                                                  </span>
                                                  {dmComms.length > 0 ? (
                                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-100 text-amber-800 border border-amber-200">
                                                      {dmComms[0].committeeName} ({dmComms[0].role})
                                                    </span>
                                                  ) : null}
                                                </div>
                                                <p className="text-[11px] text-slate-600 flex flex-wrap gap-x-2.5 gap-y-0.5">
                                                  {dm.area ? <span>{dm.area}</span> : null}
                                                  {dm.age ? (
                                                    <span>বয়স: {toBnDigits(dm.age)}</span>
                                                  ) : null}
                                                  {dm.profession ? <span>{dm.profession}</span> : null}
                                                  {dm.phone ? (
                                                    <span className="tabular-nums">{dm.phone}</span>
                                                  ) : null}
                                                  {dm.email ? (
                                                    <span className="break-all">{dm.email}</span>
                                                  ) : null}
                                                  {dm.joinedAt ? (
                                                    <span className="tabular-nums">
                                                      যুক্ত: {formatBnDate(dm.joinedAt)}
                                                    </span>
                                                  ) : null}
                                                </p>
                                              </div>
                                            </div>
                                            <div className="flex items-center gap-1.5 shrink-0">
                                              <button
                                                type="button"
                                                onClick={() => openEditMember(dm)}
                                                className="px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 cursor-pointer"
                                              >
                                                সম্পাদন
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  setPendingConfirm({
                                                    title: 'ডুপ্লিকেট সদস্য ডিলিট করুন',
                                                    message: `আপনি কি '${dm.name}' (${dm.memberNo})-কে তালিকা থেকে স্থায়ীভাবে ডিলিট করতে চান?`,
                                                    confirmLabel: 'হ্যাঁ, ডিলিট করুন',
                                                    tone: 'danger',
                                                    busyLabel: 'ডিলিট হচ্ছে...',
                                                    action: async () => {
                                                      const ok = await deleteMember(dm.id);
                                                      if (!ok) return;
                                                      showToast('ডুপ্লিকেট সদস্য মুছে ফেলা হয়েছে', 'info');
                                                    },
                                                  });
                                                }}
                                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-md hover:bg-red-100 cursor-pointer"
                                              >
                                                <Trash2 className="w-3.5 h-3.5" />
                                                <span>ডিলিট</span>
                                              </button>
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        ) : null}
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-sm text-left border-collapse">
                          <thead>
                            <tr className="border-b border-slate-200 text-xs text-slate-500">
                              <th className="py-2.5 pr-3 font-medium whitespace-nowrap">সদস্য নং</th>
                              <th className="py-2.5 pr-3 font-medium">নাম ও ছবি</th>
                              <th className="py-2.5 text-right font-medium whitespace-nowrap">
                                অ্যাকশন
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {filteredAdminMembers.length === 0 ? (
                              <tr>
                                <td
                                  colSpan={3}
                                  className="py-8 text-center text-xs text-slate-500"
                                >
                                  কোনো সদস্য পাওয়া যায়নি
                                </td>
                              </tr>
                            ) : (
                              filteredAdminMembers.map((m) => {
                                const isEditingThis = memberFormOpen && editingMemberId === m.id;
                                const memberComms = committeesByMemberId.get(m.id) || [];
                                const inCommittee = memberComms.length > 0;
                                const commSummary = memberComms
                                  .map((c) => `${c.committeeName} (${c.role})`)
                                  .join(', ');
                                return (
                                  <React.Fragment key={m.id}>
                                    <tr
                                      className={
                                        isEditingThis
                                          ? 'bg-blue-50/40'
                                          : inCommittee
                                            ? 'bg-amber-50/35 border-l-2 border-l-amber-400'
                                            : undefined
                                      }
                                    >
                                      <td className="py-3 pr-3 pl-2 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                                        {m.memberNo}
                                      </td>
                                      <td className="py-3 pr-3 font-medium text-slate-900">
                                        <div className="flex items-center gap-2.5 min-w-0">
                                          <MemberAvatar
                                            src={m.photoUrl}
                                            photoVisible={Boolean(m.photoUrl)}
                                            alt={m.name}
                                            className="w-8 h-8 rounded-full border border-slate-200 bg-white shrink-0"
                                          />
                                          <div className="min-w-0 space-y-0.5">
                                            <div className="flex flex-wrap items-center gap-1.5">
                                              <span className="truncate">{m.name}</span>
                                              {inCommittee ? (
                                                <span
                                                  title={commSummary}
                                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-medium bg-amber-100 text-amber-800 border border-amber-200 shrink-0"
                                                >
                                                  <Layers className="w-3 h-3 shrink-0" />
                                                  <span>
                                                    {memberComms.length === 1
                                                      ? 'কমিটিতে আছে'
                                                      : `${toBnDigits(memberComms.length)}টি কমিটিতে`}
                                                  </span>
                                                </span>
                                              ) : null}
                                            </div>
                                            {inCommittee ? (
                                              <p className="text-[11px] font-normal text-amber-800 truncate max-w-xs sm:max-w-md">
                                                {commSummary}
                                              </p>
                                            ) : null}
                                          </div>
                                        </div>
                                      </td>
                                      <td className="py-3 text-right whitespace-nowrap">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            if (isEditingThis) {
                                              setMemberFormOpen(false);
                                              setEditingMemberId(null);
                                            } else {
                                              openEditMember(m);
                                            }
                                          }}
                                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded cursor-pointer mr-1 ${
                                            isEditingThis
                                              ? 'bg-blue-700 text-white'
                                              : 'text-blue-700 hover:bg-blue-50'
                                          }`}
                                        >
                                          <Pencil className="w-3.5 h-3.5" />
                                          <span>{isEditingThis ? 'বন্ধ' : 'সম্পাদন'}</span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setPendingConfirm({
                                              title: 'সদস্য ডিলিট করুন',
                                              message: `আপনি কি '${m.name}' (${m.memberNo})-কে তালিকা থেকে স্থায়ীভাবে ডিলিট করতে চান?`,
                                              confirmLabel: 'হ্যাঁ, ডিলিট করুন',
                                              tone: 'danger',
                                              busyLabel: 'ডিলিট হচ্ছে...',
                                              action: async () => {
                                                const ok = await deleteMember(m.id);
                                                if (!ok) return;
                                                if (isEditingThis) {
                                                  setMemberFormOpen(false);
                                                  setEditingMemberId(null);
                                                }
                                                showToast('সদস্য মুছে ফেলা হয়েছে', 'info');
                                              },
                                            });
                                          }}
                                          aria-label={`${m.name} মুছুন`}
                                          className="inline-flex items-center p-1.5 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </td>
                                    </tr>
                                    {isEditingThis ? (
                                      <tr>
                                        <td colSpan={3} className="py-2">
                                          {renderMemberForm(true)}
                                        </td>
                                      </tr>
                                    ) : null}
                                  </React.Fragment>
                                );
                              })
                            )}
                          </tbody>
                        </table>
                      </div>
                    </>
                  );
                })()}
              </div>
            ) : null}

            {/* 1.5. Member Self-Edit Approval Requests ("সংশোধন" — Admin & Moderator) */}
            {tab === 'edits' ? <AdminMemberEditsPanel /> : null}

            {/* 1.6. Password Reset Center ("পাসওয়ার্ড রিসেট" — Super Admin) */}
            {tab === 'password_resets' && isSuperAdmin ? (
              <AdminPasswordResetPanel onPendingCountChange={setPasswordResetPendingCount} />
            ) : null}

            {/* 2. Notices */}
            {tab === 'notices' ? (
              <div className="space-y-6">
                <form
                  onSubmit={saveNotice}
                  className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
                >
                  <h2 className="text-lg font-bold text-slate-900">নতুন নোটিশ যোগ করুন</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <input
                      type="text"
                      required
                      value={nTitle}
                      onChange={(e) => setNTitle(e.target.value)}
                      placeholder="শিরোনাম *"
                      className="sm:col-span-2 px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      type="date"
                      required
                      value={nDate}
                      onChange={(e) => setNDate(e.target.value)}
                      className="px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg tabular-nums"
                    />
                    <input
                      type="text"
                      value={nTime}
                      onChange={(e) => setNTime(e.target.value)}
                      placeholder="সময় (ঐচ্ছিক)"
                      className="px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      type="text"
                      value={nLoc}
                      onChange={(e) => setNLoc(e.target.value)}
                      placeholder="স্থান (ঐচ্ছিক)"
                      className="sm:col-span-2 px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg"
                    />
                    <textarea
                      rows={3}
                      value={nDesc}
                      onChange={(e) => setNDesc(e.target.value)}
                      placeholder="বিবরণ"
                      className="sm:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <div className="sm:col-span-2">
                      <MultiImagePicker
                        label="নোটিশের ছবি (সব ফরম্যাট — একাধিক ছবি দেওয়া যাবে)"
                        images={nImages}
                        onChange={setNImages}
                        onError={(msg) => showToast(msg, 'error')}
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={pdfRef}
                        type="file"
                        accept="application/pdf"
                        onChange={handlePdfUpload}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => pdfRef.current?.click()}
                        className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{nPdfName || 'পিডিএফ ফাইল আপলোড করুন (ঐচ্ছিক)'}</span>
                      </button>
                      {nPdfName ? (
                        <button
                          type="button"
                          onClick={() => {
                            setNPdfName(undefined);
                            setNPdfData(undefined);
                            if (pdfRef.current) pdfRef.current.value = '';
                          }}
                          className="text-xs text-red-600 hover:underline cursor-pointer"
                        >
                          PDF সরান
                        </button>
                      ) : null}
                    </div>
                    <button
                      type="submit"
                      disabled={savingSection === 'notice_create'}
                      className="inline-flex items-center gap-1.5 px-5 py-2 min-h-[40px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                    >
                      {savingSection === 'notice_create' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : null}
                      <span>{savingSection === 'notice_create' ? 'সেভ হচ্ছে...' : 'নোটিশ যোগ করুন'}</span>
                    </button>
                  </div>
                </form>

                <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
                  <h3 className="text-base font-bold text-slate-900">নোটিশ তালিকা</h3>
                  {state.notices.length === 0 ? (
                    <p className="text-sm text-slate-500">কোনো নোটিশ নেই</p>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {state.notices.map((n) => {
                        const isEditing = editingNoticeId === n.id;
                        const itemImgs = getItemImages(n);
                        return (
                          <li key={n.id} className="py-3 space-y-3">
                            <div className="flex items-start justify-between gap-4">
                              <div className="flex items-start gap-3 min-w-0">
                                {itemImgs[0] ? (
                                  <div className="relative shrink-0">
                                    <ResilientImage
                                      src={itemImgs[0]}
                                      alt={n.title}
                                      className="w-16 h-11 rounded-md object-cover border border-slate-200 bg-slate-100"
                                    />
                                    {itemImgs.length > 1 ? (
                                      <span className="absolute -bottom-1 -right-1 px-1.5 py-0.5 text-[10px] font-bold bg-slate-900 text-white rounded tabular-nums">
                                        +{toBnDigits(itemImgs.length - 1)}
                                      </span>
                                    ) : null}
                                  </div>
                                ) : null}
                                <div className="space-y-0.5 min-w-0">
                                  <p className="text-sm font-semibold text-slate-900">{n.title}</p>
                                  <p className="text-xs text-slate-500 tabular-nums">
                                    {formatBnDate(n.date)}
                                    {n.time ? ` · ${n.time}` : ''}
                                    {itemImgs.length > 0 ? ` · ${toBnDigits(itemImgs.length)}টি ছবি` : ''}
                                    {n.pdfName ? ` · PDF: ${n.pdfName}` : ''}
                                    {` · (${toBnDigits(n.viewCount ?? 0)} জন দেখেছেন)`}
                                  </p>
                                  {n.description?.trim() ? (
                                    <p className="text-xs text-slate-600 line-clamp-1 pt-0.5">
                                      {n.description}
                                    </p>
                                  ) : null}
                                </div>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isEditing) {
                                      setEditingNoticeId(null);
                                    } else {
                                      setEditingNoticeId(n.id);
                                      setEnTitle(n.title);
                                      setEnDesc(n.description);
                                      setEnDate(n.date);
                                      setEnTime(n.time || '');
                                      setEnLoc(n.location || '');
                                      setEnImages(getItemImages(n));
                                      setEnPdfName(n.pdfName);
                                      setEnPdfData(undefined);
                                    }
                                  }}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded cursor-pointer ${
                                    isEditing
                                      ? 'bg-blue-700 text-white'
                                      : 'text-blue-700 hover:bg-blue-50'
                                  }`}
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                  <span>{isEditing ? 'বন্ধ' : 'সম্পাদন'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPendingConfirm({
                                      title: 'নোটিশ ডিলিট করুন',
                                      message: `আপনি কি '${n.title}' নোটিশটি ডিলিট করতে চান?`,
                                      confirmLabel: 'হ্যাঁ, ডিলিট করুন',
                                      tone: 'danger',
                                      busyLabel: 'ডিলিট হচ্ছে...',
                                      action: async () => {
                                        const ok = await deleteNotice(n.id);
                                        if (ok) {
                                          if (isEditing) setEditingNoticeId(null);
                                          showToast('নোটিশ মুছে ফেলা হয়েছে', 'info');
                                        }
                                      },
                                    });
                                  }}
                                  aria-label="নোটিশ মুছুন"
                                  className="p-1.5 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                            {isEditing ? (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  if (!enTitle.trim() || !enDate.trim()) return;
                                  const payload: Record<string, unknown> = {
                                    title: enTitle.trim(),
                                    description: enDesc.trim(),
                                    date: enDate,
                                    time: enTime.trim() || undefined,
                                    location: enLoc.trim() || undefined,
                                    imageUrl: enImages[0] || '',
                                    images: enImages,
                                  };
                                  if (enPdfData !== undefined) {
                                    payload.pdfName = enPdfName;
                                    payload.pdfDataUrl = enPdfData;
                                  } else if (enPdfName === undefined && n.pdfName) {
                                    payload.pdfName = '';
                                    payload.pdfDataUrl = '';
                                  }
                                  const noticeId = n.id;
                                  setPendingConfirm({
                                    title: 'নোটিশ সংশোধন নিশ্চিত করুন',
                                    message: `আপনি কি '${enTitle.trim()}' নোটিশের সংশোধন সেভ করতে চান?`,
                                    confirmLabel: 'হ্যাঁ, সেভ করুন',
                                    tone: 'primary',
                                    busyLabel: 'সেভ হচ্ছে...',
                                    action: async () => {
                                      const ok = await updateNotice(noticeId, payload);
                                      if (ok) {
                                        setEditingNoticeId(null);
                                        showToast('নোটিশ আপডেট করা হয়েছে');
                                      }
                                    },
                                  });
                                }}
                                className="p-4 rounded-lg border border-blue-200 bg-blue-50/50 space-y-3"
                              >
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                  <input
                                    type="text"
                                    required
                                    value={enTitle}
                                    onChange={(e) => setEnTitle(e.target.value)}
                                    placeholder="শিরোনাম *"
                                    className="sm:col-span-2 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                                  />
                                  <input
                                    type="date"
                                    required
                                    value={enDate}
                                    onChange={(e) => setEnDate(e.target.value)}
                                    className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg tabular-nums"
                                  />
                                  <input
                                    type="text"
                                    value={enTime}
                                    onChange={(e) => setEnTime(e.target.value)}
                                    placeholder="সময়"
                                    className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                                  />
                                  <input
                                    type="text"
                                    value={enLoc}
                                    onChange={(e) => setEnLoc(e.target.value)}
                                    placeholder="স্থান"
                                    className="sm:col-span-2 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                                  />
                                  <textarea
                                    rows={3}
                                    value={enDesc}
                                    onChange={(e) => setEnDesc(e.target.value)}
                                    placeholder="বিবরণ"
                                    className="sm:col-span-2 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                                  />
                                  <div className="sm:col-span-2 space-y-2.5">
                                    <MultiImagePicker
                                      label="নোটিশের ছবি (একাধিক)"
                                      images={enImages}
                                      onChange={setEnImages}
                                      onError={(msg) => showToast(msg, 'error')}
                                      compact
                                    />
                                    <div className="rounded-lg border border-blue-200 bg-white p-3 flex flex-wrap items-center gap-2">
                                      <input
                                        ref={editNoticePdfRef}
                                        type="file"
                                        accept="application/pdf"
                                        onChange={async (e) => {
                                          const file = e.target.files?.[0];
                                          if (!file) return;
                                          const res = await readPdfFile(file);
                                          if (editNoticePdfRef.current)
                                            editNoticePdfRef.current.value = '';
                                          if (!res.ok) {
                                            showToast(res.error, 'error');
                                            return;
                                          }
                                          setEnPdfName(res.name);
                                          setEnPdfData(res.dataUrl);
                                          showToast('নতুন PDF ফাইল নির্বাচন হয়েছে');
                                        }}
                                        className="hidden"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => editNoticePdfRef.current?.click()}
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                                      >
                                        <Upload className="w-3.5 h-3.5" />
                                        <span>{enPdfName ? `PDF: ${enPdfName}` : 'PDF আপলোড করুন'}</span>
                                      </button>
                                      {enPdfName ? (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEnPdfName(undefined);
                                            setEnPdfData('');
                                          }}
                                          className="text-xs text-red-600 hover:underline cursor-pointer"
                                        >
                                          PDF সরান
                                        </button>
                                      ) : null}
                                    </div>
                                  </div>
                                </div>
                                <div className="flex justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setEditingNoticeId(null)}
                                    className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
                                  >
                                    বাতিল
                                  </button>
                                  <button
                                    type="submit"
                                    className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
                                  >
                                    সংরক্ষণ করুন
                                  </button>
                                </div>
                              </form>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            ) : null}

            {/* 3. Events */}
            {tab === 'events' ? (
              <div className="space-y-6">
                <form
                  onSubmit={saveEvent}
                  className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
                >
                  <h2 className="text-lg font-bold text-slate-900">নতুন ইভেন্ট যোগ করুন</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <input
                      type="text"
                      required
                      value={eTitle}
                      onChange={(e) => setETitle(e.target.value)}
                      placeholder="ইভেন্টের নাম *"
                      className="sm:col-span-2 px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      type="date"
                      required
                      value={eDate}
                      onChange={(e) => setEDate(e.target.value)}
                      className="px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg tabular-nums"
                    />
                    <input
                      type="text"
                      value={eTime}
                      onChange={(e) => setETime(e.target.value)}
                      placeholder="সময় (যেমন: বিকাল ৪:৩০ মিনিট)"
                      className="px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      type="text"
                      value={eLoc}
                      onChange={(e) => setELoc(e.target.value)}
                      placeholder="স্থান"
                      className="sm:col-span-2 px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg"
                    />
                    <textarea
                      rows={3}
                      value={eDesc}
                      onChange={(e) => setEDesc(e.target.value)}
                      placeholder="বিবরণ"
                      className="sm:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <div className="sm:col-span-2">
                      <MultiImagePicker
                        label="ইভেন্টের ছবি (সব ফরম্যাট — একাধিক ছবি দেওয়া যাবে)"
                        images={eImages}
                        onChange={setEImages}
                        onError={(msg) => showToast(msg, 'error')}
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={eventPdfRef}
                        type="file"
                        accept="application/pdf"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const res = await readPdfFile(file);
                          if (eventPdfRef.current) eventPdfRef.current.value = '';
                          if (!res.ok) {
                            showToast(res.error, 'error');
                            return;
                          }
                          setEPdfName(res.name);
                          setEPdfData(res.dataUrl);
                          showToast('ইভেন্টে PDF ফাইল সংযুক্ত হয়েছে');
                        }}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => eventPdfRef.current?.click()}
                        className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{ePdfName || 'পিডিএফ ফাইল আপলোড করুন (ঐচ্ছিক)'}</span>
                      </button>
                      {ePdfName ? (
                        <button
                          type="button"
                          onClick={() => {
                            setEPdfName(undefined);
                            setEPdfData(undefined);
                          }}
                          className="text-xs text-red-600 hover:underline cursor-pointer"
                        >
                          PDF সরান
                        </button>
                      ) : null}
                    </div>
                    <button
                      type="submit"
                      disabled={savingSection === 'event_create'}
                      className="inline-flex items-center gap-1.5 px-5 py-2 min-h-[40px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                    >
                      {savingSection === 'event_create' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : null}
                      <span>{savingSection === 'event_create' ? 'সেভ হচ্ছে...' : 'ইভেন্ট যোগ করুন'}</span>
                    </button>
                  </div>
                </form>

                <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
                  <h3 className="text-base font-bold text-slate-900">ইভেন্ট তালিকা</h3>
                  {state.events.length === 0 ? (
                    <p className="text-sm text-slate-500">কোনো ইভেন্ট নেই</p>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {state.events.map((ev) => {
                        const isEditing = editingEventId === ev.id;
                        const itemImgs = getItemImages(ev);
                        return (
                          <li key={ev.id} className="py-3 space-y-3">
                            <div className="flex items-start justify-between gap-4">
                              <div className="flex items-start gap-3 min-w-0">
                                {itemImgs[0] ? (
                                  <div className="relative shrink-0">
                                    <ResilientImage
                                      src={itemImgs[0]}
                                      alt={ev.title}
                                      className="w-16 h-11 rounded-md object-cover border border-slate-200 bg-slate-100"
                                    />
                                    {itemImgs.length > 1 ? (
                                      <span className="absolute -bottom-1 -right-1 px-1.5 py-0.5 text-[10px] font-bold bg-slate-900 text-white rounded tabular-nums">
                                        +{toBnDigits(itemImgs.length - 1)}
                                      </span>
                                    ) : null}
                                  </div>
                                ) : null}
                                <div className="space-y-0.5 min-w-0">
                                  <p className="text-sm font-semibold text-slate-900">{ev.title}</p>
                                  <p className="text-xs text-slate-500 tabular-nums">
                                    {formatBnDate(ev.date)} · {ev.time} · {ev.location}
                                    {itemImgs.length > 0 ? ` · ${toBnDigits(itemImgs.length)}টি ছবি` : ''}
                                    {ev.pdfName ? ` · PDF: ${ev.pdfName}` : ''}
                                    {` · (${toBnDigits(ev.viewCount ?? 0)} জন দেখেছেন)`}
                                  </p>
                                </div>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isEditing) {
                                      setEditingEventId(null);
                                    } else {
                                      setEditingEventId(ev.id);
                                      setEeTitle(ev.title);
                                      setEeDesc(ev.description);
                                      setEeDate(ev.date);
                                      setEeTime(ev.time);
                                      setEeLoc(ev.location);
                                      setEeImages(getItemImages(ev));
                                      setEePdfName(ev.pdfName);
                                      setEePdfData(undefined);
                                    }
                                  }}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded cursor-pointer ${
                                    isEditing
                                      ? 'bg-blue-700 text-white'
                                      : 'text-blue-700 hover:bg-blue-50'
                                  }`}
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                  <span>{isEditing ? 'বন্ধ' : 'সম্পাদন'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPendingConfirm({
                                      title: 'ইভেন্ট ডিলিট করুন',
                                      message: `আপনি কি '${ev.title}' ইভেন্টটি ডিলিট করতে চান?`,
                                      confirmLabel: 'হ্যাঁ, ডিলিট করুন',
                                      tone: 'danger',
                                      busyLabel: 'ডিলিট হচ্ছে...',
                                      action: async () => {
                                        const ok = await deleteEvent(ev.id);
                                        if (ok) {
                                          if (isEditing) setEditingEventId(null);
                                          showToast('ইভেন্ট মুছে ফেলা হয়েছে', 'info');
                                        }
                                      },
                                    });
                                  }}
                                  aria-label="ইভেন্ট মুছুন"
                                  className="p-1.5 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                            {isEditing ? (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  if (!eeTitle.trim() || !eeDate.trim()) return;
                                  const payload: Record<string, unknown> = {
                                    title: eeTitle.trim(),
                                    description: eeDesc.trim(),
                                    date: eeDate,
                                    time: eeTime.trim() || 'বিকাল ৪:০০ মিনিট',
                                    location: eeLoc.trim() || 'ঢাকা',
                                    imageUrl: eeImages[0] || '',
                                    images: eeImages,
                                  };
                                  if (eePdfData !== undefined) {
                                    payload.pdfName = eePdfName;
                                    payload.pdfDataUrl = eePdfData;
                                  } else if (eePdfName === undefined && ev.pdfName) {
                                    payload.pdfName = '';
                                    payload.pdfDataUrl = '';
                                  }
                                  const eventId = ev.id;
                                  setPendingConfirm({
                                    title: 'ইভেন্ট সংশোধন নিশ্চিত করুন',
                                    message: `আপনি কি '${eeTitle.trim()}' ইভেন্টের সংশোধন সেভ করতে চান?`,
                                    confirmLabel: 'হ্যাঁ, সেভ করুন',
                                    tone: 'primary',
                                    busyLabel: 'সেভ হচ্ছে...',
                                    action: async () => {
                                      const ok = await updateEvent(eventId, payload);
                                      if (ok) {
                                        setEditingEventId(null);
                                        showToast('ইভেন্ট আপডেট করা হয়েছে');
                                      }
                                    },
                                  });
                                }}
                                className="p-4 rounded-lg border border-blue-200 bg-blue-50/50 space-y-3"
                              >
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                  <input
                                    type="text"
                                    required
                                    value={eeTitle}
                                    onChange={(e) => setEeTitle(e.target.value)}
                                    placeholder="ইভেন্টের নাম *"
                                    className="sm:col-span-2 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                                  />
                                  <input
                                    type="date"
                                    required
                                    value={eeDate}
                                    onChange={(e) => setEeDate(e.target.value)}
                                    className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg tabular-nums"
                                  />
                                  <input
                                    type="text"
                                    value={eeTime}
                                    onChange={(e) => setEeTime(e.target.value)}
                                    placeholder="সময়"
                                    className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                                  />
                                  <input
                                    type="text"
                                    value={eeLoc}
                                    onChange={(e) => setEeLoc(e.target.value)}
                                    placeholder="স্থান"
                                    className="sm:col-span-2 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                                  />
                                  <textarea
                                    rows={3}
                                    value={eeDesc}
                                    onChange={(e) => setEeDesc(e.target.value)}
                                    placeholder="বিবরণ"
                                    className="sm:col-span-2 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                                  />
                                  <div className="sm:col-span-2 space-y-2.5">
                                    <MultiImagePicker
                                      label="ইভেন্টের ছবি (একাধিক)"
                                      images={eeImages}
                                      onChange={setEeImages}
                                      onError={(msg) => showToast(msg, 'error')}
                                      compact
                                    />
                                    <div className="rounded-lg border border-blue-200 bg-white p-3 flex flex-wrap items-center gap-2">
                                      <input
                                        ref={editEventPdfRef}
                                        type="file"
                                        accept="application/pdf"
                                        onChange={async (e) => {
                                          const file = e.target.files?.[0];
                                          if (!file) return;
                                          const res = await readPdfFile(file);
                                          if (editEventPdfRef.current)
                                            editEventPdfRef.current.value = '';
                                          if (!res.ok) {
                                            showToast(res.error, 'error');
                                            return;
                                          }
                                          setEePdfName(res.name);
                                          setEePdfData(res.dataUrl);
                                          showToast('নতুন PDF ফাইল নির্বাচন হয়েছে');
                                        }}
                                        className="hidden"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => editEventPdfRef.current?.click()}
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                                      >
                                        <Upload className="w-3.5 h-3.5" />
                                        <span>{eePdfName ? `PDF: ${eePdfName}` : 'PDF আপলোড করুন'}</span>
                                      </button>
                                      {eePdfName ? (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEePdfName(undefined);
                                            setEePdfData('');
                                          }}
                                          className="text-xs text-red-600 hover:underline cursor-pointer"
                                        >
                                          PDF সরান
                                        </button>
                                      ) : null}
                                    </div>
                                  </div>
                                </div>
                                <div className="flex justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setEditingEventId(null)}
                                    className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
                                  >
                                    বাতিল
                                  </button>
                                  <button
                                    type="submit"
                                    className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
                                  >
                                    সংরক্ষণ করুন
                                  </button>
                                </div>
                              </form>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            ) : null}

            {/* 3.5. News Posts */}
            {tab === 'news' ? (
              <div className="space-y-6">
                <form
                  onSubmit={saveNews}
                  className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
                >
                  <h2 className="text-lg font-bold text-slate-900">নতুন নিউজ পোস্ট প্রকাশ করুন</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <input
                      type="text"
                      required
                      value={nwTitle}
                      onChange={(e) => setNwTitle(e.target.value)}
                      placeholder="নিউজের শিরোনাম (Headline) *"
                      className="sm:col-span-2 px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      type="text"
                      value={nwCategory}
                      onChange={(e) => setNwCategory(e.target.value)}
                      placeholder="বিভাগ (যেমন: সংবাদ, ঘোষণা, ভ্রমণ)"
                      className="px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      type="text"
                      value={nwAuthor}
                      onChange={(e) => setNwAuthor(e.target.value)}
                      placeholder="প্রতিবেদক / সূত্র"
                      className="px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      type="date"
                      value={nwDate}
                      onChange={(e) => setNwDate(e.target.value)}
                      className="px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg tabular-nums"
                    />
                    <input
                      type="text"
                      value={nwSummary}
                      onChange={(e) => setNwSummary(e.target.value)}
                      placeholder="সংক্ষিপ্ত বিবরণ (শেয়ার প্রিভিউতে দেখানো হবে)"
                      className="px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg"
                    />
                    <textarea
                      rows={5}
                      required
                      value={nwContent}
                      onChange={(e) => setNwContent(e.target.value)}
                      placeholder="বিস্তারিত সংবাদ লিখুন *"
                      className="sm:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <div className="sm:col-span-2">
                      <MultiImagePicker
                        label="নিউজের ছবি ও থাম্বনেইল (প্রথম ছবিটি শেয়ার প্রিভিউতে দেখা যাবে)"
                        images={nwImages}
                        onChange={setNwImages}
                        onError={(msg) => showToast(msg, 'error')}
                      />
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={savingSection === 'news_create'}
                      className="inline-flex items-center gap-1.5 px-5 py-2 min-h-[40px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                    >
                      {savingSection === 'news_create' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : null}
                      <span>{savingSection === 'news_create' ? 'সেভ হচ্ছে...' : 'নিউজ প্রকাশ করুন'}</span>
                    </button>
                  </div>
                </form>

                <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
                  <h3 className="text-base font-bold text-slate-900">প্রকাশিত নিউজ তালিকা</h3>
                  {(state.news || []).length === 0 ? (
                    <p className="text-sm text-slate-500">এখনও কোনো নিউজ প্রকাশ করা হয়নি</p>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {(state.news || []).map((post) => {
                        const isEditing = editingNewsId === post.id;
                        const itemImgs = getItemImages(post);
                        return (
                          <li key={post.id} className="py-3 space-y-3">
                            <div className="flex items-start justify-between gap-4">
                              <div className="flex items-start gap-3 min-w-0">
                                {itemImgs[0] ? (
                                  <div className="relative shrink-0">
                                    <ResilientImage
                                      src={itemImgs[0]}
                                      alt={post.title}
                                      className="w-16 h-11 rounded-md object-cover border border-slate-200 bg-slate-100"
                                    />
                                    {itemImgs.length > 1 ? (
                                      <span className="absolute -bottom-1 -right-1 px-1.5 py-0.5 text-[10px] font-bold bg-slate-900 text-white rounded tabular-nums">
                                        +{toBnDigits(itemImgs.length - 1)}
                                      </span>
                                    ) : null}
                                  </div>
                                ) : null}
                                <div className="space-y-0.5 min-w-0">
                                  <p className="text-sm font-semibold text-slate-900">{post.title}</p>
                                  <p className="text-xs text-slate-500 tabular-nums">
                                    {post.category || 'সংবাদ'} · {formatBnDate(post.publishedAt)}
                                    {post.author ? ` · ${post.author}` : ''}
                                    {itemImgs.length > 0 ? ` · ${toBnDigits(itemImgs.length)}টি ছবি` : ''}
                                    {` · (${toBnDigits(post.viewCount ?? 0)} জন দেখেছেন)`}
                                  </p>
                                </div>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isEditing) {
                                      setEditingNewsId(null);
                                    } else {
                                      setEditingNewsId(post.id);
                                      setEnwTitle(post.title);
                                      setEnwSummary(post.summary || '');
                                      setEnwContent(post.content);
                                      setEnwCategory(post.category || 'সংবাদ');
                                      setEnwAuthor(post.author || '');
                                      setEnwDate(post.publishedAt);
                                      setEnwImages(getItemImages(post));
                                    }
                                  }}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded cursor-pointer ${
                                    isEditing
                                      ? 'bg-blue-700 text-white'
                                      : 'text-blue-700 hover:bg-blue-50'
                                  }`}
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                  <span>{isEditing ? 'বন্ধ' : 'সম্পাদন'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPendingConfirm({
                                      title: 'নিউজ ডিলিট করুন',
                                      message: `আপনি কি '${post.title}' নিউজটি ডিলিট করতে চান?`,
                                      confirmLabel: 'হ্যাঁ, ডিলিট করুন',
                                      tone: 'danger',
                                      busyLabel: 'ডিলিট হচ্ছে...',
                                      action: async () => {
                                        const ok = await deleteNews(post.id);
                                        if (ok) {
                                          if (isEditing) setEditingNewsId(null);
                                          showToast('নিউজ মুছে ফেলা হয়েছে', 'info');
                                        }
                                      },
                                    });
                                  }}
                                  aria-label="নিউজ মুছুন"
                                  className="p-1.5 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>

                            {isEditing ? (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  if (!enwTitle.trim() || !enwContent.trim()) return;
                                  const newsId = post.id;
                                  const payload = {
                                    title: enwTitle.trim(),
                                    summary: enwSummary.trim() || enwContent.trim().slice(0, 200),
                                    content: enwContent.trim(),
                                    category: enwCategory.trim() || 'সংবাদ',
                                    author: enwAuthor.trim() || undefined,
                                    publishedAt: enwDate || getTodayIso(),
                                    imageUrl: enwImages[0] || '',
                                    images: enwImages,
                                  };
                                  setPendingConfirm({
                                    title: 'নিউজ সংশোধন নিশ্চিত করুন',
                                    message: `আপনি কি '${payload.title}' নিউজের সংশোধন সেভ করতে চান?`,
                                    confirmLabel: 'হ্যাঁ, সেভ করুন',
                                    tone: 'primary',
                                    busyLabel: 'সেভ হচ্ছে...',
                                    action: async () => {
                                      const ok = await updateNews(newsId, payload);
                                      if (ok) {
                                        setEditingNewsId(null);
                                        showToast('নিউজ আপডেট করা হয়েছে');
                                      }
                                    },
                                  });
                                }}
                                className="p-4 rounded-lg border border-blue-200 bg-blue-50/50 space-y-3"
                              >
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                  <input
                                    type="text"
                                    required
                                    value={enwTitle}
                                    onChange={(e) => setEnwTitle(e.target.value)}
                                    placeholder="শিরোনাম *"
                                    className="sm:col-span-2 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                                  />
                                  <input
                                    type="text"
                                    value={enwCategory}
                                    onChange={(e) => setEnwCategory(e.target.value)}
                                    placeholder="বিভাগ"
                                    className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                                  />
                                  <input
                                    type="text"
                                    value={enwAuthor}
                                    onChange={(e) => setEnwAuthor(e.target.value)}
                                    placeholder="প্রতিবেদক"
                                    className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                                  />
                                  <input
                                    type="date"
                                    value={enwDate}
                                    onChange={(e) => setEnwDate(e.target.value)}
                                    className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg tabular-nums"
                                  />
                                  <input
                                    type="text"
                                    value={enwSummary}
                                    onChange={(e) => setEnwSummary(e.target.value)}
                                    placeholder="সংক্ষিপ্ত বিবরণ"
                                    className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                                  />
                                  <textarea
                                    rows={4}
                                    required
                                    value={enwContent}
                                    onChange={(e) => setEnwContent(e.target.value)}
                                    placeholder="বিস্তারিত লেখা *"
                                    className="sm:col-span-2 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                                  />
                                  <div className="sm:col-span-2">
                                    <MultiImagePicker
                                      label="নিউজের ছবি ও থাম্বনেইল (একাধিক)"
                                      images={enwImages}
                                      onChange={setEnwImages}
                                      onError={(msg) => showToast(msg, 'error')}
                                      compact
                                    />
                                  </div>
                                </div>
                                <div className="flex justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setEditingNewsId(null)}
                                    className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
                                  >
                                    বাতিল
                                  </button>
                                  <button
                                    type="submit"
                                    className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
                                  >
                                    সংরক্ষণ করুন
                                  </button>
                                </div>
                              </form>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            ) : null}

            {/* 3.8. Member Polls ("ভোট ও মতামত") */}
            {tab === 'polls' ? (
              <div className="space-y-6">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const cleanOpts = pollOptions.map((o) => o.trim()).filter(Boolean);
                    if (!pollQuestion.trim()) {
                      showToast('অনুগ্রহ করে ভোটের প্রশ্ন লিখুন', 'error');
                      return;
                    }
                    if (cleanOpts.length < 2) {
                      showToast('কমপক্ষে ২টি অপশন দিন', 'error');
                      return;
                    }
                    setSavingPoll(true);
                    const ok = await createPoll({
                      question: pollQuestion.trim(),
                      description: pollDesc.trim() || undefined,
                      options: cleanOpts,
                      closesAt: pollClosesAt.trim() || undefined,
                    });
                    setSavingPoll(false);
                    if (!ok) return;
                    setPollQuestion('');
                    setPollDesc('');
                    setPollOptions(['', '']);
                    setPollClosesAt('');
                    showToast('নতুন ভোট/পোল তৈরি হয়েছে ও সবাইকে নোটিফিকেশন পাঠানো হয়েছে');
                  }}
                  className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
                >
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">নতুন ভোট / পোল তৈরি করুন</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      সদস্যরা তাদের সদস্য নম্বর ব্যবহার করে প্রতিটি পোলে একবার ভোট ও মতামত দিতে পারবেন।
                    </p>
                  </div>

                  <input
                    type="text"
                    required
                    value={pollQuestion}
                    onChange={(e) => setPollQuestion(e.target.value)}
                    placeholder="ভোটের প্রশ্ন লিখুন (যেমন: আগামী শীতকালীন ট্যুর কোথায় হবে?) *"
                    className="w-full px-3 py-2.5 min-h-[42px] text-sm border border-slate-300 rounded-lg"
                  />

                  <textarea
                    rows={2}
                    value={pollDesc}
                    onChange={(e) => setPollDesc(e.target.value)}
                    placeholder="অতিরিক্ত বিবরণ বা নির্দেশনা (ঐচ্ছিক)"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />

                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-700">
                        ভোটের অপশনসমূহ (২–৮টি) *
                      </span>
                      {pollOptions.length < 8 ? (
                        <button
                          type="button"
                          onClick={() => setPollOptions((prev) => [...prev, ''])}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>অপশন যোগ করুন</span>
                        </button>
                      ) : null}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {pollOptions.map((optVal, idx) => (
                        <div key={idx} className="flex items-center gap-1.5">
                          <input
                            type="text"
                            required={idx < 2}
                            value={optVal}
                            onChange={(e) =>
                              setPollOptions((prev) =>
                                prev.map((v, i) => (i === idx ? e.target.value : v)),
                              )
                            }
                            placeholder={`অপশন ${toBnDigits(idx + 1)}`}
                            className="flex-1 px-3 py-2 min-h-[40px] text-sm border border-slate-300 rounded-lg"
                          />
                          {pollOptions.length > 2 ? (
                            <button
                              type="button"
                              onClick={() =>
                                setPollOptions((prev) => prev.filter((_, i) => i !== idx))
                              }
                              aria-label="অপশন সরান"
                              className="p-2 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-end justify-between gap-4 pt-1">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        ভোট শেষের তারিখ (ঐচ্ছিক)
                      </label>
                      <input
                        type="date"
                        value={pollClosesAt}
                        onChange={(e) => setPollClosesAt(e.target.value)}
                        className="px-3 py-2 min-h-[40px] text-sm border border-slate-300 rounded-lg tabular-nums"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={savingPoll}
                      className="px-5 py-2.5 min-h-[42px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                    >
                      {savingPoll ? 'তৈরি হচ্ছে...' : 'পোল প্রকাশ করুন'}
                    </button>
                  </div>
                </form>

                <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                  <h3 className="text-base font-bold text-slate-900">
                    সকল পোল ({toBnDigits((state.polls || []).length)})
                  </h3>
                  {(state.polls || []).length === 0 ? (
                    <p className="text-sm text-slate-500">এখনও কোনো পোল তৈরি করা হয়নি</p>
                  ) : (
                    <div className="space-y-4">
                      {(state.polls || []).map((poll) => (
                        <div
                          key={poll.id}
                          className="rounded-lg border border-slate-200 p-4 space-y-3"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                <span
                                  className={`px-2 py-0.5 rounded-full font-semibold ${
                                    poll.status === 'active'
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : 'bg-slate-100 text-slate-700 border border-slate-200'
                                  }`}
                                >
                                  {poll.status === 'active' ? 'চলমান' : 'সমাপ্ত'}
                                </span>
                                <span className="text-slate-500 tabular-nums">
                                  মোট ভোট: {toBnDigits(poll.totalVotes)} · মতামত:{' '}
                                  {toBnDigits((poll.comments || []).length)}
                                </span>
                              </div>
                              <p className="text-sm sm:text-base font-bold text-slate-900">
                                {poll.question}
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  const nextStatus =
                                    poll.status === 'active' ? 'closed' : 'active';
                                  const pollId = poll.id;
                                  setPendingConfirm({
                                    title:
                                      nextStatus === 'closed'
                                        ? 'পোল বন্ধ করুন'
                                        : 'পোল পুনরায় চালু করুন',
                                    message: `আপনি কি '${poll.question}' পোলটির অবস্থা পরিবর্তন করতে চান?`,
                                    confirmLabel: 'হ্যাঁ, নিশ্চিত',
                                    tone: 'primary',
                                    busyLabel: 'সেভ হচ্ছে...',
                                    action: async () => {
                                      const ok = await togglePollStatus(pollId, nextStatus);
                                      if (ok) {
                                        showToast(
                                          nextStatus === 'closed'
                                            ? 'ভোট বন্ধ করা হয়েছে'
                                            : 'ভোট পুনরায় চালু করা হয়েছে',
                                        );
                                      }
                                    },
                                  });
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                              >
                                {poll.status === 'active' ? (
                                  <>
                                    <Lock className="w-3.5 h-3.5" />
                                    <span>ভোট বন্ধ করুন</span>
                                  </>
                                ) : (
                                  <>
                                    <Unlock className="w-3.5 h-3.5" />
                                    <span>চালু করুন</span>
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const pollId = poll.id;
                                  setPendingConfirm({
                                    title: 'পোল ডিলিট করুন',
                                    message: `আপনি কি '${poll.question}' পোলটি ডিলিট করতে চান?`,
                                    confirmLabel: 'হ্যাঁ, ডিলিট করুন',
                                    tone: 'danger',
                                    busyLabel: 'ডিলিট হচ্ছে...',
                                    action: async () => {
                                      const ok = await deletePoll(pollId);
                                      if (ok) showToast('পোল মুছে ফেলা হয়েছে', 'info');
                                    },
                                  });
                                }}
                                aria-label="পোল মুছুন"
                                className="p-1.5 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            {poll.options.map((opt) => {
                              const pct =
                                poll.totalVotes > 0
                                  ? Math.round((opt.votes / poll.totalVotes) * 100)
                                  : 0;
                              return (
                                <div key={opt.id} className="space-y-1">
                                  <div className="flex justify-between text-xs text-slate-700">
                                    <span>{opt.text}</span>
                                    <span className="font-semibold tabular-nums">
                                      {toBnDigits(pct)}% ({toBnDigits(opt.votes)})
                                    </span>
                                  </div>
                                  <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                                    <div
                                      className="h-full bg-blue-600 rounded-full"
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : null}

            {/* 4. Committees */}
            {tab === 'committees' ? <AdminCommitteeManager /> : null}

            {/* 5. Donations (Admin only) */}
            {tab === 'donations' && isSuperAdmin ? (
              <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
                <h2 className="text-lg font-bold text-slate-900">পেমেন্ট পদ্ধতি</h2>
                <div className="space-y-5 divide-y divide-slate-200">
                  {state.payments.map((pm) => {
                    const draft = paymentDrafts[pm.id] || pm;
                    return (
                      <div key={pm.id} className="pt-5 first:pt-0 space-y-3">
                        <h3 className="text-base font-bold text-slate-900">{pm.label}</h3>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <input
                            type="text"
                            value={draft.number}
                            onChange={(e) =>
                              setPaymentDrafts((prev) => ({
                                ...prev,
                                [pm.id]: { ...draft, number: e.target.value },
                              }))
                            }
                            placeholder={`${pm.label} নম্বর`}
                            className="sm:col-span-2 px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg tabular-nums"
                          />
                          <select
                            value={draft.type}
                            onChange={(e) =>
                              setPaymentDrafts((prev) => ({
                                ...prev,
                                [pm.id]: {
                                  ...draft,
                                  type: e.target.value as PaymentAccountType,
                                },
                              }))
                            }
                            className="px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg bg-white"
                          >
                            <option value="ব্যক্তিগত">ব্যক্তিগত</option>
                            <option value="এজেন্ট">এজেন্ট</option>
                          </select>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const draftSnapshot = { ...draft };
                            setPendingConfirm({
                              title: 'পেমেন্ট তথ্য সংশোধন',
                              message: `আপনি কি '${pm.label}' পেমেন্ট তথ্য সেভ করতে চান?`,
                              confirmLabel: 'হ্যাঁ, সেভ করুন',
                              tone: 'primary',
                              busyLabel: 'সেভ হচ্ছে...',
                              action: async () => {
                                const ok = await updatePayment(draftSnapshot);
                                if (ok) showToast(`${pm.label} তথ্য সংরক্ষিত হয়েছে`);
                              },
                            });
                          }}
                          className="px-4 py-2 min-h-[38px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
                        >
                          সংরক্ষণ করুন
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {/* 6. Notifications & Messages */}
            {tab === 'notifications' ? (
              <div className="space-y-6">
                {/* Website Browser & Installed PWA Push Summary */}
                <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <h2 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
                      <BellRing className="w-4 h-4 text-blue-700" />
                      <span>ওয়েবসাইট ও অ্যাপ পুশ সাবস্ক্রাইবার</span>
                    </h2>
                    <p className="text-xs text-slate-700 tabular-nums">
                      {pushStats
                        ? `মোট সক্রিয় ডিভাইস: ${toBnDigits(pushStats.total)}টি (ওয়েবসাইট ব্রাউজার: ${toBnDigits(pushStats.browserCount)}টি · ইনস্টল করা অ্যাপ: ${toBnDigits(pushStats.pwaCount)}টি)`
                        : 'নোটিশ, নিউজ, ইভেন্ট ও পোল প্রকাশ করলেই ওয়েবসাইট ও অ্যাপে পুশ নোটিফিকেশন চলে যাবে।'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={testingPush}
                    onClick={async () => {
                      setTestingPush(true);
                      const res = await sendTestPush({
                        title: 'চিরকুমার সংঘ বাংলাদেশ — টেস্ট নোটিফিকেশন',
                        message: 'আপনার ওয়েবসাইট ও অ্যাপ পুশ নোটিফিকেশন সঠিকভাবে কাজ করছে!',
                      });
                      setTestingPush(false);
                      if (!res.ok) {
                        showToast(res.error || 'টেস্ট পুশ পাঠানো যায়নি', 'error');
                        return;
                      }
                      showToast(
                        `টেস্ট পুশ পাঠানো হয়েছে: ${toBnDigits(res.sent || 0)}/${toBnDigits(res.total || 0)} ডিভাইস`,
                      );
                      const fresh = await getPushStats();
                      if (fresh) setPushStats(fresh);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 cursor-pointer shrink-0 self-start sm:self-center"
                  >
                    <BellRing className="w-3.5 h-3.5" />
                    <span>{testingPush ? 'পাঠানো হচ্ছে...' : 'টেস্ট পুশ পাঠান'}</span>
                  </button>
                </div>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!ntfTitle.trim() || !ntfMsg.trim()) {
                      showToast('অনুগ্রহ করে সকল ক্ষেত্র পূরণ করুন', 'error');
                      return;
                    }
                    setSavingSection('notif_create');
                    try {
                      const ok = await addNotification({
                        title: ntfTitle.trim(),
                        message: ntfMsg.trim(),
                        sendPush: ntfSendPush,
                      });
                      if (!ok) return;
                      setNtfTitle('');
                      setNtfMsg('');
                      showToast(
                        ntfSendPush
                          ? 'নতুন বিজ্ঞপ্তি প্রকাশিত হয়েছে ও ওয়েবসাইট/অ্যাপে পুশ পাঠানো হয়েছে'
                          : 'নতুন বিজ্ঞপ্তি প্রকাশিত হয়েছে',
                      );
                    } finally {
                      setSavingSection(null);
                    }
                  }}
                  className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
                >
                  <h2 className="text-lg font-bold text-slate-900">নতুন বিজ্ঞপ্তি পাঠান</h2>
                  <input
                    type="text"
                    required
                    value={ntfTitle}
                    onChange={(e) => setNtfTitle(e.target.value)}
                    placeholder="বিজ্ঞপ্তির শিরোনাম *"
                    className="w-full px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg"
                  />
                  <textarea
                    rows={2}
                    required
                    value={ntfMsg}
                    onChange={(e) => setNtfMsg(e.target.value)}
                    placeholder="বিবরণ *"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label className="inline-flex items-center gap-2 text-xs sm:text-sm text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ntfSendPush}
                        onChange={(e) => setNtfSendPush(e.target.checked)}
                        className="accent-blue-700"
                      />
                      <span>সবাইকে ওয়েবসাইট ও অ্যাপ পুশ নোটিফিকেশন পাঠান</span>
                    </label>
                    <button
                      type="submit"
                      disabled={savingSection === 'notif_create'}
                      className="inline-flex items-center gap-1.5 px-5 py-2 min-h-[40px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                    >
                      {savingSection === 'notif_create' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : null}
                      <span>{savingSection === 'notif_create' ? 'সেভ হচ্ছে...' : 'প্রকাশ করুন'}</span>
                    </button>
                  </div>
                </form>

                <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
                  <h3 className="text-base font-bold text-slate-900">প্রকাশিত বিজ্ঞপ্তি</h3>
                  {state.notifications.length === 0 ? (
                    <p className="text-sm text-slate-500">কোনো বিজ্ঞপ্তি নেই</p>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {state.notifications.map((n) => {
                        const isEditing = editingNotifId === n.id;
                        return (
                          <li key={n.id} className="py-3 space-y-2.5">
                            <div className="flex items-start justify-between gap-4">
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-slate-900">{n.title}</p>
                                <p className="text-xs text-slate-600">{n.message}</p>
                                <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                                  {formatBnDate(n.createdAt)} · ({toBnDigits(n.viewCount ?? 0)} জন দেখেছেন)
                                </p>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isEditing) {
                                      setEditingNotifId(null);
                                    } else {
                                      setEditingNotifId(n.id);
                                      setEntfTitle(n.title);
                                      setEntfMsg(n.message);
                                    }
                                  }}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded cursor-pointer ${
                                    isEditing
                                      ? 'bg-blue-700 text-white'
                                      : 'text-blue-700 hover:bg-blue-50'
                                  }`}
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                  <span>{isEditing ? 'বন্ধ' : 'সম্পাদন'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const notifId = n.id;
                                    setPendingConfirm({
                                      title: 'বিজ্ঞপ্তি ডিলিট করুন',
                                      message: `আপনি কি '${n.title}' বিজ্ঞপ্তিটি ডিলিট করতে চান?`,
                                      confirmLabel: 'হ্যাঁ, ডিলিট করুন',
                                      tone: 'danger',
                                      busyLabel: 'ডিলিট হচ্ছে...',
                                      action: async () => {
                                        const ok = await deleteNotification(notifId);
                                        if (ok) {
                                          if (isEditing) setEditingNotifId(null);
                                          showToast('বিজ্ঞপ্তি মুছে ফেলা হয়েছে', 'info');
                                        }
                                      },
                                    });
                                  }}
                                  aria-label="মুছুন"
                                  className="p-1.5 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                            {isEditing ? (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  if (!entfTitle.trim() || !entfMsg.trim()) return;
                                  const notifId = n.id;
                                  const nextTitle = entfTitle.trim();
                                  const nextMsg = entfMsg.trim();
                                  setPendingConfirm({
                                    title: 'বিজ্ঞপ্তি সংশোধন নিশ্চিত করুন',
                                    message: `আপনি কি '${nextTitle}' বিজ্ঞপ্তির সংশোধন সেভ করতে চান?`,
                                    confirmLabel: 'হ্যাঁ, সেভ করুন',
                                    tone: 'primary',
                                    busyLabel: 'সেভ হচ্ছে...',
                                    action: async () => {
                                      const ok = await updateNotification(notifId, {
                                        title: nextTitle,
                                        message: nextMsg,
                                      });
                                      if (ok) {
                                        setEditingNotifId(null);
                                        showToast('বিজ্ঞপ্তি আপডেট করা হয়েছে');
                                      }
                                    },
                                  });
                                }}
                                className="p-3.5 rounded-lg border border-blue-200 bg-blue-50/50 space-y-2.5"
                              >
                                <input
                                  type="text"
                                  required
                                  value={entfTitle}
                                  onChange={(e) => setEntfTitle(e.target.value)}
                                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                                />
                                <textarea
                                  rows={2}
                                  required
                                  value={entfMsg}
                                  onChange={(e) => setEntfMsg(e.target.value)}
                                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                                />
                                <div className="flex justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setEditingNotifId(null)}
                                    className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
                                  >
                                    বাতিল
                                  </button>
                                  <button
                                    type="submit"
                                    className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
                                  >
                                    সংরক্ষণ করুন
                                  </button>
                                </div>
                              </form>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
                  <h3 className="text-base font-bold text-slate-900">
                    যোগাযোগ বার্তা ({toBnDigits(state.contactMessages.length)})
                  </h3>
                  {state.contactMessages.length === 0 ? (
                    <p className="text-sm text-slate-500">এখনও কোনো বার্তা আসেনি</p>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {state.contactMessages.map((msg) => (
                        <li key={msg.id} className="py-3 flex items-start justify-between gap-4">
                          <div className="space-y-1">
                            <p className="text-sm font-semibold text-slate-900">
                              {msg.name}{' '}
                              <span className="text-xs font-normal text-slate-500">
                                · {msg.email} · {formatBnDate(msg.createdAt)}
                              </span>
                            </p>
                            <p className="text-sm text-slate-700">{msg.message}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const msgId = msg.id;
                              setPendingConfirm({
                                title: 'যোগাযোগ বার্তা ডিলিট করুন',
                                message: `আপনি কি '${msg.name}'-এর পাঠানো বার্তাটি ডিলিট করতে চান?`,
                                confirmLabel: 'হ্যাঁ, ডিলিট করুন',
                                tone: 'danger',
                                busyLabel: 'ডিলিট হচ্ছে...',
                                action: async () => {
                                  const ok = await deleteContactMessage(msgId);
                                  if (ok) showToast('বার্তা মুছে ফেলা হয়েছে', 'info');
                                },
                              });
                            }}
                            aria-label="বার্তা মুছুন"
                            className="p-1.5 text-red-600 hover:bg-red-50 rounded cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            ) : null}

            {/* 6.4. Live Chat & Facebook Page Bridge */}
            {tab === 'live_chat' ? (
              <AdminLiveChatPanel onUnreadChange={setChatUnreadCount} />
            ) : null}

            {/* 6.45. Bulk Notice (Email & WhatsApp — Admin & Moderator) */}
            {tab === 'bulk_notice' ? <AdminBulkNoticePanel /> : null}

            {/* 6.5. Moderator Activity Log (Admin only) */}
            {tab === 'activities' && isSuperAdmin ? <AdminActivityLog /> : null}

            {/* 6.6. Database Storage Stats & Cleanup (Admin only) */}
            {tab === 'storage' && isSuperAdmin ? <AdminStoragePanel /> : null}

            {/* 6.7. Moderator Self Password Change */}
            {tab === 'change_password' && !isSuperAdmin ? (
              <div className="max-w-lg">
                <form
                  onSubmit={handlePasswordChange}
                  className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
                >
                  <div>
                    <h2 className="text-base font-bold text-slate-900">পাসওয়ার্ড পরিবর্তন করুন</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      নতুন পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে। সাবমিট করলেই সাথে সাথে পরিবর্তন হয়ে যাবে।
                    </p>
                  </div>
                  <div className="space-y-3">
                    <input
                      type="password"
                      autoComplete="current-password"
                      value={currPass}
                      onChange={(e) => setCurrPass(e.target.value)}
                      placeholder="বর্তমান পাসওয়ার্ড"
                      className="w-full px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={newPass}
                      onChange={(e) => setNewPass(e.target.value)}
                      placeholder="নতুন পাসওয়ার্ড (কমপক্ষে ৪ অক্ষর)"
                      className="w-full px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={confirmNewPass}
                      onChange={(e) => setConfirmNewPass(e.target.value)}
                      placeholder="নতুন পাসওয়ার্ড নিশ্চিত করুন"
                      className="w-full px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={savingSection === 'password'}
                    className="w-full px-4 py-2 min-h-[42px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {savingSection === 'password' ? 'পরিবর্তন হচ্ছে...' : 'পাসওয়ার্ড পরিবর্তন করুন'}
                  </button>
                </form>
              </div>
            ) : null}

            {/* 7. Admin Settings (Admin only) */}
            {tab === 'admins' && isSuperAdmin ? (
              <div className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <form
                    onSubmit={handlePasswordChange}
                    className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
                  >
                    <div>
                      <h2 className="text-base font-bold text-slate-900">পাসওয়ার্ড পরিবর্তন করুন</h2>
                      <p className="text-xs text-slate-500">আপনার এডমিন পাসওয়ার্ড পরিবর্তন করুন।</p>
                    </div>
                    <input
                      type="password"
                      value={currPass}
                      onChange={(e) => setCurrPass(e.target.value)}
                      placeholder="বর্তমান পাসওয়ার্ড"
                      className="w-full px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      type="password"
                      value={newPass}
                      onChange={(e) => setNewPass(e.target.value)}
                      placeholder="নতুন পাসওয়ার্ড"
                      className="w-full px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      type="password"
                      value={confirmNewPass}
                      onChange={(e) => setConfirmNewPass(e.target.value)}
                      placeholder="নতুন পাসওয়ার্ড নিশ্চিত করুন"
                      className="w-full px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg"
                    />
                    <button
                      type="submit"
                      className="w-full px-4 py-2 min-h-[42px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
                    >
                      পাসওয়ার্ড পরিবর্তন করুন
                    </button>
                  </form>

                  <form
                    onSubmit={handleCreateAdmin}
                    className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
                  >
                    <div>
                      <h2 className="text-base font-bold text-slate-900">
                        নতুন এডমিন বা মডারেটর যোগ করুন
                      </h2>
                      <p className="text-xs text-slate-500">
                        সাধারণ মডারেটর সদস্য, নোটিশ, ইভেন্ট ও কমিটি পরিচালনা করতে পারবে। বিভাগীয় মডারেটর শুধু তার বিভাগের কমিটি (এডমিন অনুমোদন সাপেক্ষে), নিজ বিভাগের সদস্যদের ইমেইলে বাল্ক নোটিশ এবং ওই বিভাগের লগিন করা সদস্যদের লাইভ চ্যাট পরিচালনা করতে পারবে।
                      </p>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1.5">
                        ভূমিকা (রোল) নির্বাচন করুন
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setNewAdminRole('moderator')}
                          className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                            newAdminRole === 'moderator'
                              ? 'bg-blue-700 text-white border-blue-700'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          মডারেটর
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setNewAdminRole('admin');
                            setNewAdminDivision('');
                          }}
                          className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                            newAdminRole === 'admin'
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          এডমিন
                        </button>
                      </div>
                    </div>
                    {newAdminRole === 'moderator' ? (
                      <div>
                        <label
                          htmlFor="new-admin-division"
                          className="block text-xs font-medium text-slate-600 mb-1.5"
                        >
                          বিভাগীয় দায়িত্ব (ঐচ্ছিক)
                        </label>
                        <select
                          id="new-admin-division"
                          value={newAdminDivision}
                          onChange={(e) => setNewAdminDivision(e.target.value)}
                          className="w-full px-3 py-2 min-h-[42px] text-sm bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:bg-white focus:border-blue-600"
                        >
                          <option value="">সাধারণ মডারেটর (সকল বিভাগ)</option>
                          {BD_DIVISIONS.map((d) => (
                            <option key={d.name} value={d.name}>
                              বিভাগীয় মডারেটর — {d.name} বিভাগ
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : null}
                    <input
                      type="text"
                      required
                      value={newAdminUser}
                      onChange={(e) => setNewAdminUser(e.target.value)}
                      placeholder={newAdminRole === 'moderator' ? 'মডারেটর ইউজারনেম' : 'এডমিন ইউজারনেম'}
                      className="w-full px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      type="password"
                      required
                      minLength={4}
                      value={newAdminPass}
                      onChange={(e) => setNewAdminPass(e.target.value)}
                      placeholder="পাসওয়ার্ড (কমপক্ষে ৪ অক্ষর)"
                      className="w-full px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg"
                    />
                    <button
                      type="submit"
                      disabled={savingSection === 'admin_create'}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[42px] text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                    >
                      {savingSection === 'admin_create' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : null}
                      <span>
                        {savingSection === 'admin_create'
                          ? 'সেভ হচ্ছে...'
                          : newAdminRole === 'moderator'
                            ? 'মডারেটর যোগ করুন'
                            : 'এডমিন যোগ করুন'}
                      </span>
                    </button>
                  </form>
                </div>

                {/* Staff accounts list */}
                <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      বর্তমান এডমিন ও মডারেটর তালিকা ({toBnDigits(staffAccounts.length)})
                    </h3>
                    <p className="text-xs text-slate-500">
                      কোনো মডারেটর বা এডমিনকে সরিয়ে দিলে তার অ্যাক্সেস সাথে সাথেই বন্ধ হয়ে যাবে।
                    </p>
                  </div>
                  {staffAccounts.length === 0 ? (
                    <p className="text-sm text-slate-500">কোনো অ্যাকাউন্ট পাওয়া যায়নি</p>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {staffAccounts.map((acc) => {
                        const isSelf =
                          acc.username.toLowerCase() === (currentAdmin || '').toLowerCase();
                        return (
                          <li
                            key={acc.id}
                            className="py-3 flex flex-wrap items-center justify-between gap-3"
                          >
                            <div className="space-y-0.5 min-w-0">
                              <p className="text-sm font-semibold text-slate-900">
                                {acc.username}
                                {isSelf ? (
                                  <span className="text-xs font-normal text-slate-500"> (আপনি)</span>
                                ) : null}
                              </p>
                              <p className="text-xs text-slate-500 tabular-nums">
                                <span
                                  className={`font-semibold ${
                                    acc.role === 'admin'
                                      ? 'text-slate-900'
                                      : acc.division
                                        ? 'text-emerald-700'
                                        : 'text-blue-700'
                                  }`}
                                >
                                  {acc.role === 'admin'
                                    ? 'এডমিন'
                                    : acc.division
                                      ? `বিভাগীয় মডারেটর — ${acc.division}`
                                      : 'সাধারণ মডারেটর'}
                                </span>
                                {' · '}যুক্ত: {formatBnDate(acc.createdAt)}
                              </p>
                            </div>
                            {!isSelf ? (
                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                {acc.role === 'moderator' ? (
                                  <select
                                    aria-label={`${acc.username} এর বিভাগীয় দায়িত্ব`}
                                    value={acc.division || ''}
                                    disabled={updatingDivId === acc.id}
                                    onChange={async (e) => {
                                      const nextDiv = e.target.value || null;
                                      setUpdatingDivId(acc.id);
                                      const res = await updateStaffDivision(acc.id, nextDiv);
                                      setUpdatingDivId(null);
                                      if (!res.ok) {
                                        showToast(res.error || 'বিভাগ আপডেট করা যায়নি', 'error');
                                        return;
                                      }
                                      showToast(
                                        nextDiv
                                          ? `'${acc.username}' এখন ${nextDiv} বিভাগের মডারেটর`
                                          : `'${acc.username}' এখন সাধারণ মডারেটর`,
                                      );
                                    }}
                                    className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:border-blue-600 disabled:opacity-60"
                                  >
                                    <option value="">সাধারণ মডারেটর</option>
                                    {BD_DIVISIONS.map((d) => (
                                      <option key={d.name} value={d.name}>
                                        {d.name} বিভাগ
                                      </option>
                                    ))}
                                  </select>
                                ) : null}
                                <button
                                  type="button"
                                  onClick={() => {
                                    const accId = acc.id;
                                    const accName = acc.username;
                                    setPendingConfirm({
                                      title: 'অ্যাকাউন্ট ডিলিট করুন',
                                      message: `আপনি কি '${accName}' অ্যাকাউন্টটি ডিলিট করতে চান?`,
                                      confirmLabel: 'হ্যাঁ, ডিলিট করুন',
                                      tone: 'danger',
                                      busyLabel: 'ডিলিট হচ্ছে...',
                                      action: async () => {
                                        const res = await deleteStaffAccount(accId);
                                        if (!res.ok) {
                                          showToast(res.error || 'মুছে ফেলা যায়নি', 'error');
                                          return;
                                        }
                                        showToast(`'${accName}' অ্যাকাউন্ট মুছে ফেলা হয়েছে`, 'info');
                                      },
                                    });
                                  }}
                                  aria-label={`${acc.username} মুছুন`}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 rounded cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>সরান</span>
                                </button>
                              </div>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            ) : null}

            {/* 8. Site Settings (Admin only — Card-style option grid) */}
            {tab === 'settings' && isSuperAdmin ? (
              settingsSection === null ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                    {(
                      [
                        {
                          id: 'hero',
                          label: 'হোমপেজের ছবি ও স্লাইডশো',
                          meta: 'ব্যাকগ্রাউন্ড স্লাইডার ও ছবির সময়',
                          icon: ImageIcon,
                        },
                        {
                          id: 'slogans',
                          label: 'মূলমন্ত্র ব্যবস্থাপনা (হোমপেজ স্লাইডশো)',
                          meta: `${toBnDigits((state.settings.slogans || []).length || 4)}টি মূলমন্ত্র`,
                          icon: Sparkles,
                        },
                        {
                          id: 'ticker',
                          label: 'শিরোনাম (নিউজ টিকার) ব্যবস্থাপনা',
                          meta:
                            state.settings.headlineTicker?.enabled !== false
                              ? 'টিকার চালু রয়েছে'
                              : 'টিকার বন্ধ',
                          icon: Radio,
                        },
                        {
                          id: 'logo',
                          label: 'লোগো আপলোড করুন',
                          meta: 'হেডার ও অফিসিয়াল ব্র্যান্ডিং',
                          icon: Upload,
                        },
                        {
                          id: 'links',
                          label: 'অ্যাপ ডাউনলোড লিংক ও তথ্য',
                          meta: 'অ্যাপ, ফেসবুক ও ফুটার ক্রেডিট',
                          icon: Link2,
                        },
                        {
                          id: 'constitution',
                          label: 'গঠনতন্ত্র সংশোধন',
                          meta: 'কেন্দ্রীয় গঠনতন্ত্র ও নীতিমালা',
                          icon: BookOpen,
                        },
                        {
                          id: 'backup',
                          label: 'ডেটা ব্যাকআপ ও রিস্টোর',
                          meta: 'স্টোরেজ ও ব্যাকআপ ট্যাবে যান',
                          icon: Database,
                        },
                        ...(!isCloudSynced
                          ? [
                              {
                                id: 'reset' as const,
                                label: 'ডেমো ডেটা রিসেট',
                                meta: 'প্রাথমিক ডেমো তথ্যে ফিরুন',
                                icon: RotateCcw,
                              },
                            ]
                          : []),
                      ] as {
                        id: SettingsSection;
                        label: string;
                        meta: string;
                        icon: React.ComponentType<{ className?: string }>;
                      }[]
                    ).map((card) => {
                      const CardIcon = card.icon;
                      return (
                        <button
                          key={card.id}
                          type="button"
                          onClick={() => {
                            if (card.id === 'backup') {
                              setSettingsSection(null);
                              setTab('storage');
                              return;
                            }
                            setSettingsSection(card.id);
                          }}
                          className={`group flex flex-col justify-between gap-2.5 p-4 min-h-[104px] rounded-xl border bg-white text-slate-900 text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-700 ${
                            card.id === 'reset'
                              ? 'border-red-200 hover:border-red-400 hover:bg-red-50/40'
                              : 'border-slate-200 hover:border-blue-400 hover:bg-slate-50/70'
                          }`}
                        >
                          <span
                            className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                              card.id === 'reset'
                                ? 'bg-red-50 text-red-600 group-hover:bg-red-100'
                                : 'bg-blue-50 text-blue-700 group-hover:bg-blue-100'
                            }`}
                          >
                            <CardIcon className="w-4 h-4" />
                          </span>
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-xs sm:text-sm font-bold leading-snug text-slate-900">
                              {card.label}
                            </p>
                            <p className="text-[11px] leading-tight text-slate-500 truncate">
                              {card.meta}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setSettingsSection(null)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>সাইট সেটিংস কার্ডে ফিরুন</span>
                    </button>
                  </div>

                  {settingsSection === 'hero' ? <HeroSlideshowManager /> : null}
                  {settingsSection === 'slogans' ? (
                    <AdminSlogansAndTickerManager section="slogans" />
                  ) : null}
                  {settingsSection === 'ticker' ? (
                    <AdminSlogansAndTickerManager section="ticker" />
                  ) : null}

                  {settingsSection === 'logo' ? (
                    <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                      <div>
                        <h2 className="text-base font-bold text-slate-900">লোগো আপলোড করুন</h2>
                        <p className="text-xs text-slate-500">
                          হেডারে প্রদর্শিত হবে এমন একটি লোগো ইমেজ আপলোড করুন।
                        </p>
                      </div>
                      <div className="flex items-center gap-4">
                        <ResilientImage
                          src={state.settings.logoUrl || ASSETS.crest}
                          fallbackSrc={ASSETS.crest}
                          alt="বর্তমান লোগো"
                          className="w-16 h-16 rounded-lg border border-slate-200 p-1 object-contain bg-white"
                        />
                        <div className="space-y-2">
                          <p className="text-xs text-slate-500">বর্তমান লোগো</p>
                          <input
                            ref={logoRef}
                            type="file"
                            accept="image/jpeg,image/png,image/gif,image/webp"
                            onChange={handleLogoUpload}
                            className="hidden"
                          />
                          <button
                            type="button"
                            onClick={() => logoRef.current?.click()}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            <span>নতুন লোগো নির্বাচন</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : null}

                  {settingsSection === 'links' ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const nextAppLink = appLink.trim();
                        const nextFbLink = fbLink.trim() || state.settings.facebookUrl;
                        const nextCredit = designerCredit.trim();
                        setPendingConfirm({
                          title: 'লিংক ও তথ্য সংশোধন',
                          message: 'আপনি কি অ্যাপ, ফেসবুক লিংক ও ফুটার ক্রেডিটের পরিবর্তন সেভ করতে চান?',
                          confirmLabel: 'হ্যাঁ, সেভ করুন',
                          tone: 'primary',
                          busyLabel: 'সেভ হচ্ছে...',
                          action: async () => {
                            const ok = await updateSettings({
                              appDownloadUrl: nextAppLink,
                              facebookUrl: nextFbLink,
                              designerCredit: nextCredit,
                            });
                            if (ok) showToast('লিংক সংরক্ষিত হয়েছে');
                          },
                        });
                      }}
                      className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
                    >
                      <h2 className="text-base font-bold text-slate-900">অ্যাপ ডাউনলোড লিংক ও তথ্য</h2>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          অ্যাপ ডাউনলোড লিংক (ফুটার ও মোবাইল মেনুতে প্রদর্শিত হবে)
                        </label>
                        <input
                          type="url"
                          value={appLink}
                          onChange={(e) => setAppLink(e.target.value)}
                          placeholder="https://example.com/app.apk"
                          className="w-full px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          ফেসবুক পেজ লিংক
                        </label>
                        <input
                          type="url"
                          value={fbLink}
                          onChange={(e) => setFbLink(e.target.value)}
                          className="w-full px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          ফুটার ডিজাইনার ক্রেডিট
                        </label>
                        <input
                          type="text"
                          value={designerCredit}
                          onChange={(e) => setDesignerCredit(e.target.value)}
                          className="w-full px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                      <button
                        type="submit"
                        className="px-5 py-2 min-h-[40px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
                      >
                        সংরক্ষণ করুন
                      </button>
                    </form>
                  ) : null}

                  {settingsSection === 'constitution' ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const trimmed = constitutionDraft.trim();
                        if (!trimmed) {
                          showToast('গঠনতন্ত্র খালি রাখা যাবে না', 'error');
                          return;
                        }
                        setPendingConfirm({
                          title: 'গঠনতন্ত্র সংশোধন',
                          message: 'আপনি কি সংগঠনের সংশোধিত গঠনতন্ত্র সেভ করতে চান?',
                          confirmLabel: 'হ্যাঁ, সেভ করুন',
                          tone: 'primary',
                          busyLabel: 'সেভ হচ্ছে...',
                          action: async () => {
                            setSavingConstitution(true);
                            try {
                              const ok = await updateSettings({ constitution: trimmed });
                              if (ok) showToast('সংগঠনের গঠনতন্ত্র সংরক্ষিত হয়েছে');
                            } finally {
                              setSavingConstitution(false);
                            }
                          },
                        });
                      }}
                      className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h2 className="text-base font-bold text-slate-900">গঠনতন্ত্র সংশোধন</h2>
                          <p className="text-xs text-slate-500 mt-0.5">
                            এখান থেকে সংগঠনের কেন্দ্রীয় গঠনতন্ত্র ও নীতিমালা সংশোধন করলে তা গঠনতন্ত্র পেজে সাথে সাথে আপডেট হবে।
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => navigate('/constitution')}
                          className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                        >
                          গঠনতন্ত্র পেজ দেখুন
                        </button>
                      </div>
                      <textarea
                        rows={18}
                        value={constitutionDraft}
                        onChange={(e) => setConstitutionDraft(e.target.value)}
                        maxLength={45000}
                        className="w-full px-3.5 py-3 text-sm leading-relaxed border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 font-sans"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => setConstitutionDraft(DEFAULT_CONSTITUTION_TEXT)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>ডিফল্ট গঠনতন্ত্র ফিরুন</span>
                        </button>
                        <button
                          type="submit"
                          disabled={savingConstitution}
                          className="px-5 py-2 min-h-[40px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                        >
                          {savingConstitution ? 'সংরক্ষণ হচ্ছে...' : 'গঠনতন্ত্র সংরক্ষণ করুন'}
                        </button>
                      </div>
                    </form>
                  ) : null}

                  {settingsSection === 'backup' ? (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <h2 className="text-base font-bold text-slate-900">
                          ব্যাকআপ ও রিস্টোর এখন এক জায়গায়
                        </h2>
                        <p className="text-xs text-slate-600">
                          ছবিসহ সম্পূর্ণ JSON ব্যাকআপ, CSV ডাউনলোড এবং রিস্টোর এখন <strong>স্টোরেজ ও ব্যাকআপ</strong> ট্যাবে একত্রিত করা হয়েছে।
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSettingsSection(null);
                          setTab('storage');
                        }}
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer shrink-0"
                      >
                        <Database className="w-3.5 h-3.5" />
                        <span>স্টোরেজ ও ব্যাকআপ খুলুন</span>
                      </button>
                    </div>
                  ) : null}

                  {settingsSection === 'reset' && !isCloudSynced ? (
                    <div className="rounded-xl border border-red-200 bg-white p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <h2 className="text-base font-bold text-slate-900">ডেমো ডেটা রিসেট</h2>
                        <p className="text-xs text-slate-600">
                          সদস্য, নোটিশ, ইভেন্ট ও কমিটি প্রাথমিক অবস্থায় ফিরিয়ে আনুন (এডমিন অ্যাকাউন্ট থাকবে)।
                        </p>
                      </div>
                      {confirmReset ? (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setConfirmReset(false)}
                            className="px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
                          >
                            বাতিল
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              resetAllData();
                              setConfirmReset(false);
                              showToast('তথ্য প্রাথমিক অবস্থায় ফিরিয়ে আনা হয়েছে', 'info');
                            }}
                            className="px-3 py-2 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 cursor-pointer"
                          >
                            নিশ্চিত রিসেট
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmReset(true)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold text-red-700 border border-red-200 bg-red-50 rounded-lg hover:bg-red-100 whitespace-nowrap cursor-pointer self-start sm:self-auto"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>রিসেট করুন</span>
                        </button>
                      )}
                    </div>
                  ) : null}
                </div>
              )
            ) : null}
          </div>
        )}
      </div>

      <ConfirmActionModal
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title || ''}
        message={pendingConfirm?.message || ''}
        confirmLabel={pendingConfirm?.confirmLabel}
        tone={pendingConfirm?.tone || 'primary'}
        busy={confirmBusy}
        busyLabel={pendingConfirm?.busyLabel}
        onCancel={() => {
          if (!confirmBusy) setPendingConfirm(null);
        }}
        onConfirm={() => {
          void runConfirmedAction();
        }}
      />
    </section>
  );
}
