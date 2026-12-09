import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Calendar,
  CreditCard,
  Download,
  FileText,
  Globe,
  History,
  ImagePlus,
  LogOut,
  Newspaper,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  UsersRound,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { Member, PaymentAccountType, PaymentMethod, StaffRole } from '../types';
import {
  downloadFullBackupJson,
  downloadMembersCsv,
  formatBnDate,
  getTodayIso,
  parseMembersCsv,
  readImageFile,
  readPdfFile,
  toBnDigits,
} from '../utils/bengali';
import { ResilientImage } from '../components/ResilientImage';
import { AdminCommitteeManager } from '../components/AdminCommitteeManager';
import { AdminActivityLog, SchemaMigrationNotice } from '../components/AdminActivityLog';
import { HeroSlideshowManager } from '../components/HeroSlideshowManager';
import { ASSETS } from '../data/seed';

interface AdminDashboardPageProps {
  navigate: (path: string) => void;
}

type AdminTab =
  | 'members'
  | 'notices'
  | 'events'
  | 'news'
  | 'committees'
  | 'donations'
  | 'notifications'
  | 'activities'
  | 'admins'
  | 'settings';

const TABS: {
  id: AdminTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
}[] = [
  { id: 'members', label: 'সদস্য ব্যবস্থাপনা', icon: Users },
  { id: 'notices', label: 'নোটিশ ব্যবস্থাপনা', icon: FileText },
  { id: 'events', label: 'ইভেন্ট ব্যবস্থাপনা', icon: Calendar },
  { id: 'news', label: 'নিউজ ব্যবস্থাপনা', icon: Newspaper },
  { id: 'committees', label: 'কমিটি ব্যবস্থাপনা', icon: UsersRound },
  { id: 'notifications', label: 'বিজ্ঞপ্তি ও বার্তা', icon: Bell },
  { id: 'donations', label: 'ডোনেশন ব্যবস্থাপনা', icon: CreditCard, adminOnly: true },
  { id: 'activities', label: 'মডারেটর অ্যাক্টিভিটি', icon: History, adminOnly: true },
  { id: 'admins', label: 'এডমিন সেটিংস', icon: ShieldCheck, adminOnly: true },
  { id: 'settings', label: 'সাইট সেটিংস', icon: Globe, adminOnly: true },
];

export function AdminDashboardPage({ navigate }: AdminDashboardPageProps) {
  const {
    state,
    isBootstrapping,
    isCloudSynced,
    currentAdmin,
    currentRole,
    schemaPending,
    staffAccounts,
    moderatorActivities,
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
    deleteContactMessage,
    updatePayment,
    updateSettings,
    changeAdminPassword,
    createAdminAccount,
    deleteStaffAccount,
    refreshModeratorActivities,
    importBackupJson,
    resetAllData,
  } = useStore();

  const isSuperAdmin = currentRole !== 'moderator';
  const visibleTabs = TABS.filter((item) => isSuperAdmin || !item.adminOnly);
  const activeUndoCount = moderatorActivities.filter(
    (a) => !a.restoredAt && new Date(a.expiresAt).getTime() > Date.now(),
  ).length;

  const [tab, setTab] = useState<AdminTab>('members');

  // Member modal/form state
  const [adminMemberQuery, setAdminMemberQuery] = useState('');
  const [memberFormOpen, setMemberFormOpen] = useState(false);
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [mName, setMName] = useState('');
  const [mAge, setMAge] = useState('');
  const [mProf, setMProf] = useState('');
  const [mArea, setMArea] = useState('');
  const [mEdu, setMEdu] = useState('');
  const [mPhone, setMPhone] = useState('');
  const [mEmail, setMEmail] = useState('');
  const [mHobbies, setMHobbies] = useState('');
  const [mAbout, setMAbout] = useState('');
  const [mPhotoVisible, setMPhotoVisible] = useState(true);

  // Notice form state
  const [nTitle, setNTitle] = useState('');
  const [nDesc, setNDesc] = useState('');
  const [nDate, setNDate] = useState(getTodayIso());
  const [nTime, setNTime] = useState('');
  const [nLoc, setNLoc] = useState('');
  const [nImageUrl, setNImageUrl] = useState('');
  const [nPdfName, setNPdfName] = useState<string | undefined>(undefined);
  const [nPdfData, setNPdfData] = useState<string | undefined>(undefined);
  const pdfRef = useRef<HTMLInputElement | null>(null);
  const noticeImgRef = useRef<HTMLInputElement | null>(null);

  // Event form state
  const [eTitle, setETitle] = useState('');
  const [eDesc, setEDesc] = useState('');
  const [eDate, setEDate] = useState(getTodayIso());
  const [eTime, setETime] = useState('');
  const [eLoc, setELoc] = useState('');
  const [eImageUrl, setEImageUrl] = useState('');
  const [ePdfName, setEPdfName] = useState<string | undefined>(undefined);
  const [ePdfData, setEPdfData] = useState<string | undefined>(undefined);
  const eventImgRef = useRef<HTMLInputElement | null>(null);
  const eventPdfRef = useRef<HTMLInputElement | null>(null);

  // News form state
  const [nwTitle, setNwTitle] = useState('');
  const [nwSummary, setNwSummary] = useState('');
  const [nwContent, setNwContent] = useState('');
  const [nwCategory, setNwCategory] = useState('সংবাদ');
  const [nwAuthor, setNwAuthor] = useState('সংবাদ ডেস্ক');
  const [nwDate, setNwDate] = useState(getTodayIso());
  const [nwImageUrl, setNwImageUrl] = useState('');
  const newsImgRef = useRef<HTMLInputElement | null>(null);

  // Payment local drafts
  const [paymentDrafts, setPaymentDrafts] = useState<Record<string, PaymentMethod>>({});

  // Notification form state
  const [ntfTitle, setNtfTitle] = useState('');
  const [ntfMsg, setNtfMsg] = useState('');

  // Notice inline edit state
  const [editingNoticeId, setEditingNoticeId] = useState<string | null>(null);
  const [enTitle, setEnTitle] = useState('');
  const [enDesc, setEnDesc] = useState('');
  const [enDate, setEnDate] = useState('');
  const [enTime, setEnTime] = useState('');
  const [enLoc, setEnLoc] = useState('');
  const [enImageUrl, setEnImageUrl] = useState('');
  const [enPdfName, setEnPdfName] = useState<string | undefined>(undefined);
  const [enPdfData, setEnPdfData] = useState<string | undefined>(undefined);
  const editNoticeImgRef = useRef<HTMLInputElement | null>(null);
  const editNoticePdfRef = useRef<HTMLInputElement | null>(null);

  // Event inline edit state
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [eeTitle, setEeTitle] = useState('');
  const [eeDesc, setEeDesc] = useState('');
  const [eeDate, setEeDate] = useState('');
  const [eeTime, setEeTime] = useState('');
  const [eeLoc, setEeLoc] = useState('');
  const [eeImageUrl, setEeImageUrl] = useState('');
  const [eePdfName, setEePdfName] = useState<string | undefined>(undefined);
  const [eePdfData, setEePdfData] = useState<string | undefined>(undefined);
  const editEventImgRef = useRef<HTMLInputElement | null>(null);
  const editEventPdfRef = useRef<HTMLInputElement | null>(null);

  // News inline edit state
  const [editingNewsId, setEditingNewsId] = useState<string | null>(null);
  const [enwTitle, setEnwTitle] = useState('');
  const [enwSummary, setEnwSummary] = useState('');
  const [enwContent, setEnwContent] = useState('');
  const [enwCategory, setEnwCategory] = useState('');
  const [enwAuthor, setEnwAuthor] = useState('');
  const [enwDate, setEnwDate] = useState('');
  const [enwImageUrl, setEnwImageUrl] = useState('');
  const editNewsImgRef = useRef<HTMLInputElement | null>(null);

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

  // Site settings state
  const [appLink, setAppLink] = useState(state.settings.appDownloadUrl);
  const [fbLink, setFbLink] = useState(state.settings.facebookUrl);
  const [designerCredit, setDesignerCredit] = useState(state.settings.designerCredit);
  const [confirmReset, setConfirmReset] = useState(false);
  const logoRef = useRef<HTMLInputElement | null>(null);
  const backupRef = useRef<HTMLInputElement | null>(null);
  const csvRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isBootstrapping && !currentAdmin) {
      navigate('/admin/login');
    }
  }, [isBootstrapping, currentAdmin, navigate]);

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
  }, [state.settings]);

  useEffect(() => {
    if (!isSuperAdmin && TABS.some((t) => t.id === tab && t.adminOnly)) {
      setTab('members');
    }
  }, [isSuperAdmin, tab]);

  if (isBootstrapping) {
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
    setMName('');
    setMAge('');
    setMProf('');
    setMArea('');
    setMEdu('');
    setMPhone('');
    setMEmail('');
    setMHobbies('');
    setMAbout('');
    setMPhotoVisible(true);
    setMemberFormOpen(true);
  };

  const openEditMember = (m: Member) => {
    setEditingMemberId(m.id);
    setMName(m.name);
    setMAge(String(m.age));
    setMProf(m.profession);
    setMArea(m.area);
    setMEdu(m.education || '');
    setMPhone(m.phone || '');
    setMEmail(m.email || '');
    setMHobbies(m.hobbies || '');
    setMAbout(m.about || '');
    setMPhotoVisible(m.photoVisible);
    setMemberFormOpen(true);
  };

  const saveMember = async (e: React.FormEvent) => {
    e.preventDefault();
    const ageNum = Number(mAge);
    if (!mName.trim() || !mAge.trim() || !mProf.trim() || !mArea.trim() || Number.isNaN(ageNum)) {
      showToast('অনুগ্রহ করে সকল বাধ্যতামূলক ক্ষেত্র পূরণ করুন', 'error');
      return;
    }
    const payload = {
      name: mName.trim(),
      age: ageNum,
      profession: mProf.trim(),
      area: mArea.trim(),
      education: mEdu.trim() || undefined,
      phone: mPhone.trim() || undefined,
      email: mEmail.trim() || undefined,
      hobbies: mHobbies.trim() || undefined,
      about: mAbout.trim() || undefined,
      photoVisible: mPhotoVisible,
    };
    if (editingMemberId) {
      const ok = await updateMember(editingMemberId, payload);
      if (!ok) return;
      showToast('সদস্য আপডেট করা হয়েছে');
    } else {
      const created = await addMember(payload);
      if (!created) return;
      showToast('সদস্য যোগ করা হয়েছে');
    }
    setMemberFormOpen(false);
    setEditingMemberId(null);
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
        <input
          type="text"
          required
          value={mArea}
          onChange={(e) => setMArea(e.target.value)}
          placeholder="এলাকা *"
          className="px-3 py-2 min-h-[40px] text-sm bg-white border border-slate-300 rounded-lg"
        />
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
      <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
        <input
          type="checkbox"
          checked={mPhotoVisible}
          onChange={(e) => setMPhotoVisible(e.target.checked)}
          className="accent-blue-700"
        />
        <span>সদস্য তালিকায় ছবি দেখান</span>
      </label>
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
          className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
        >
          সংরক্ষণ করুন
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

  const saveNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nTitle.trim() || !nDate.trim()) {
      showToast('অনুগ্রহ করে শিরোনাম ও তারিখ পূরণ করুন', 'error');
      return;
    }
    const ok = await addNotice({
      title: nTitle.trim(),
      description: nDesc.trim() || 'বিস্তারিত তথ্যের জন্য সংযুক্ত ফাইল দেখুন।',
      date: nDate,
      time: nTime.trim() || undefined,
      location: nLoc.trim() || undefined,
      imageUrl: nImageUrl.trim() || undefined,
      pdfName: nPdfName,
      pdfDataUrl: nPdfData,
    });
    if (!ok) return;
    setNTitle('');
    setNDesc('');
    setNTime('');
    setNLoc('');
    setNImageUrl('');
    setNPdfName(undefined);
    setNPdfData(undefined);
    if (pdfRef.current) pdfRef.current.value = '';
    if (noticeImgRef.current) noticeImgRef.current.value = '';
    showToast('নতুন নোটিশ যোগ করা হয়েছে');
  };

  const handleEventImagePick = async (
    file: File | undefined,
    onDone: (dataUrl: string) => void,
    inputEl: HTMLInputElement | null,
  ) => {
    if (!file) return;
    let res = await readImageFile(file, { maxDim: 1100, quality: 0.8 });
    if (res.ok && res.dataUrl.length > 980_000) {
      res = await readImageFile(file, { maxDim: 780, quality: 0.68 });
    }
    if (inputEl) inputEl.value = '';
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    if (res.dataUrl.length > 1_450_000) {
      showToast('ছবিটি অনেক বড় — অনুগ্রহ করে ছোট ছবি নির্বাচন করুন', 'error');
      return;
    }
    onDone(res.dataUrl);
  };

  const saveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eTitle.trim() || !eDate.trim()) {
      showToast('অনুগ্রহ করে ইভেন্টের নাম ও তারিখ পূরণ করুন', 'error');
      return;
    }
    const ok = await addEvent({
      title: eTitle.trim(),
      description: eDesc.trim() || 'সকল সদস্যের উপস্থিতি কাম্য।',
      date: eDate,
      time: eTime.trim() || 'বিকাল ৪:০০ মিনিট',
      location: eLoc.trim() || 'ঢাকা',
      imageUrl: eImageUrl.trim() || undefined,
      pdfName: ePdfName,
      pdfDataUrl: ePdfData,
    });
    if (!ok) return;
    setETitle('');
    setEDesc('');
    setETime('');
    setELoc('');
    setEImageUrl('');
    setEPdfName(undefined);
    setEPdfData(undefined);
    if (eventImgRef.current) eventImgRef.current.value = '';
    if (eventPdfRef.current) eventPdfRef.current.value = '';
    showToast('নতুন ইভেন্ট যোগ করা হয়েছে');
  };

  const saveNews = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nwTitle.trim() || !nwContent.trim()) {
      showToast('অনুগ্রহ করে নিউজের শিরোনাম ও বিস্তারিত লিখুন', 'error');
      return;
    }
    const ok = await addNews({
      title: nwTitle.trim(),
      summary: nwSummary.trim() || nwContent.trim().slice(0, 200),
      content: nwContent.trim(),
      category: nwCategory.trim() || 'সংবাদ',
      author: nwAuthor.trim() || 'সংবাদ ডেস্ক',
      publishedAt: nwDate || getTodayIso(),
      imageUrl: nwImageUrl.trim() || undefined,
    });
    if (!ok) return;
    setNwTitle('');
    setNwSummary('');
    setNwContent('');
    setNwImageUrl('');
    if (newsImgRef.current) newsImgRef.current.value = '';
    showToast('নতুন নিউজ প্রকাশিত হয়েছে');
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currPass || !newPass || !confirmNewPass) {
      showToast('সকল ক্ষেত্র পূরণ করুন', 'error');
      return;
    }
    if (newPass !== confirmNewPass) {
      showToast('নতুন পাসওয়ার্ড মিলছে না', 'error');
      return;
    }
    const res = await changeAdminPassword(currPass, newPass);
    if (!res.ok) {
      showToast(res.error || 'ত্রুটি হয়েছে', 'error');
      return;
    }
    setCurrPass('');
    setNewPass('');
    setConfirmNewPass('');
    showToast('পাসওয়ার্ড পরিবর্তন সফল');
  };

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await createAdminAccount(newAdminUser, newAdminPass, newAdminRole);
    if (!res.ok) {
      showToast(res.error || 'ত্রুটি হয়েছে', 'error');
      return;
    }
    setNewAdminUser('');
    setNewAdminPass('');
    showToast(
      newAdminRole === 'moderator'
        ? 'নতুন মডারেটর যোগ করা হয়েছে'
        : 'নতুন এডমিন যোগ করা হয়েছে',
    );
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const res = await readImageFile(file);
    if (!res.ok) {
      showToast('লোগো আপলোড ব্যর্থ', 'error');
      return;
    }
    const ok = await updateSettings({ logoUrl: res.dataUrl });
    if (ok) {
      showToast('লোগো আপলোড সফল');
    }
  };

  return (
    <section className="py-10 lg:py-14 bg-slate-50 min-h-[75vh]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-8">
        {/* Top bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-200">
          <div>
            <p className="text-xs font-medium text-blue-700">
              লগইনকৃত: {currentAdmin} · {isSuperAdmin ? 'এডমিন' : 'মডারেটর'}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
              {isSuperAdmin ? 'এডমিন ড্যাশবোর্ড' : 'মডারেটর ড্যাশবোর্ড'}
            </h1>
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

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Sidebar Navigation */}
          <aside className="lg:col-span-3 rounded-xl border border-slate-200 bg-white p-2 space-y-1">
            {visibleTabs.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    if (item.id === 'activities') {
                      refreshModeratorActivities();
                    }
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 min-h-[42px] rounded-lg text-sm font-medium text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-blue-700 text-white font-semibold'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === 'activities' && activeUndoCount > 0 ? (
                    <span
                      className={`text-[11px] font-bold tabular-nums shrink-0 ${
                        active ? 'text-blue-100' : 'text-blue-700'
                      }`}
                    >
                      {toBnDigits(activeUndoCount)}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </aside>

          {/* Content Panel */}
          <div className="lg:col-span-9 space-y-6">
            {isSuperAdmin && schemaPending && tab !== 'activities' ? (
              <SchemaMigrationNotice />
            ) : null}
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

                {/* Quick search bar for 136+ members */}
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={adminMemberQuery}
                    onChange={(e) => setAdminMemberQuery(e.target.value)}
                    placeholder="নাম, সদস্য নং, পেশা বা এলাকা দিয়ে খুঁজুন..."
                    className="w-full pl-10 pr-4 py-2 min-h-[40px] text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-blue-600"
                  />
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs text-slate-500">
                        <th className="py-2.5 pr-4 font-medium">সদস্য নং</th>
                        <th className="py-2.5 pr-4 font-medium">নাম</th>
                        <th className="py-2.5 pr-4 font-medium">পেশা</th>
                        <th className="py-2.5 pr-4 font-medium">এলাকা</th>
                        <th className="py-2.5 text-right font-medium">অ্যাকশন</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {state.members
                        .filter((m) => {
                          const q = adminMemberQuery.trim().toLowerCase();
                          if (!q) return true;
                          return (
                            m.name.toLowerCase().includes(q) ||
                            m.memberNo.toLowerCase().includes(q) ||
                            m.profession.toLowerCase().includes(q) ||
                            m.area.toLowerCase().includes(q)
                          );
                        })
                        .map((m) => {
                          const isEditingThis = memberFormOpen && editingMemberId === m.id;
                          return (
                            <React.Fragment key={m.id}>
                              <tr className={isEditingThis ? 'bg-blue-50/40' : undefined}>
                                <td className="py-3 pr-4 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                                  {m.memberNo}
                                </td>
                                <td className="py-3 pr-4 font-medium text-slate-900 whitespace-nowrap">
                                  {m.name}
                                </td>
                                <td className="py-3 pr-4 text-slate-600">{m.profession}</td>
                                <td className="py-3 pr-4 text-slate-600 whitespace-nowrap">
                                  {m.area}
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
                                    onClick={async () => {
                                      const ok = await deleteMember(m.id);
                                      if (!ok) return;
                                      if (isEditingThis) {
                                        setMemberFormOpen(false);
                                        setEditingMemberId(null);
                                      }
                                      showToast('সদস্য মুছে ফেলা হয়েছে', 'info');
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
                                  <td colSpan={5} className="py-2">
                                    {renderMemberForm(true)}
                                  </td>
                                </tr>
                              ) : null}
                            </React.Fragment>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              </div>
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
                    <div className="sm:col-span-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5">
                          <ImagePlus className="w-3.5 h-3.5 text-blue-700" />
                          নোটিশের ছবি (সব ফরম্যাট — ঐচ্ছিক)
                        </span>
                        <input
                          ref={noticeImgRef}
                          type="file"
                          accept="image/*"
                          onChange={(e) =>
                            void handleEventImagePick(
                              e.target.files?.[0],
                              setNImageUrl,
                              noticeImgRef.current,
                            )
                          }
                          className="hidden"
                        />
                        <button
                          type="button"
                          onClick={() => noticeImgRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-white border border-blue-200 rounded-lg hover:bg-blue-50 cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>{nImageUrl ? 'ছবি পরিবর্তন করুন' : 'ছবি আপলোড করুন'}</span>
                        </button>
                      </div>
                      <input
                        type="url"
                        value={nImageUrl.startsWith('data:') ? '' : nImageUrl}
                        onChange={(e) => setNImageUrl(e.target.value)}
                        placeholder="অথবা ছবির লিংক দিন (https://...)"
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                      />
                      {nImageUrl ? (
                        <div className="relative w-full max-w-xs aspect-[16/10] rounded-lg overflow-hidden border border-slate-200 bg-slate-100">
                          <img
                            src={nImageUrl}
                            alt="নোটিশের ছবি প্রিভিউ"
                            className="w-full h-full object-cover"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              setNImageUrl('');
                              if (noticeImgRef.current) noticeImgRef.current.value = '';
                            }}
                            aria-label="ছবি সরান"
                            className="absolute top-1.5 right-1.5 p-1 rounded-full bg-slate-900/80 text-white hover:bg-red-600 transition-colors cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : null}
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
                      className="px-5 py-2 min-h-[40px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
                    >
                      নোটিশ যোগ করুন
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
                        return (
                          <li key={n.id} className="py-3 space-y-3">
                            <div className="flex items-start justify-between gap-4">
                              <div className="flex items-start gap-3 min-w-0">
                                {n.imageUrl ? (
                                  <ResilientImage
                                    src={n.imageUrl}
                                    alt={n.title}
                                    className="w-16 h-11 rounded-md object-cover border border-slate-200 shrink-0 bg-slate-100"
                                  />
                                ) : null}
                                <div className="space-y-0.5 min-w-0">
                                  <p className="text-sm font-semibold text-slate-900">{n.title}</p>
                                  <p className="text-xs text-slate-500 tabular-nums">
                                    {formatBnDate(n.date)}
                                    {n.time ? ` · ${n.time}` : ''}
                                    {n.pdfName ? ` · PDF: ${n.pdfName}` : ''}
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
                                      setEnImageUrl(n.imageUrl || '');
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
                                  onClick={async () => {
                                    const ok = await deleteNotice(n.id);
                                    if (ok) {
                                      if (isEditing) setEditingNoticeId(null);
                                      showToast('নোটিশ মুছে ফেলা হয়েছে', 'info');
                                    }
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
                                onSubmit={async (e) => {
                                  e.preventDefault();
                                  if (!enTitle.trim() || !enDate.trim()) return;
                                  const payload: Record<string, unknown> = {
                                    title: enTitle.trim(),
                                    description: enDesc.trim(),
                                    date: enDate,
                                    time: enTime.trim() || undefined,
                                    location: enLoc.trim() || undefined,
                                    imageUrl: enImageUrl.trim(),
                                  };
                                  if (enPdfData !== undefined) {
                                    payload.pdfName = enPdfName;
                                    payload.pdfDataUrl = enPdfData;
                                  } else if (enPdfName === undefined && n.pdfName) {
                                    payload.pdfName = '';
                                    payload.pdfDataUrl = '';
                                  }
                                  const ok = await updateNotice(n.id, payload);
                                  if (ok) {
                                    setEditingNoticeId(null);
                                    showToast('নোটিশ আপডেট করা হয়েছে');
                                  }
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
                                  <div className="sm:col-span-2 rounded-lg border border-blue-200 bg-white p-3 space-y-2.5">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <span className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5">
                                        <ImagePlus className="w-3.5 h-3.5 text-blue-700" />
                                        নোটিশের ছবি ও PDF
                                      </span>
                                      <div className="flex flex-wrap items-center gap-2">
                                        <input
                                          ref={editNoticeImgRef}
                                          type="file"
                                          accept="image/*"
                                          onChange={(e) =>
                                            void handleEventImagePick(
                                              e.target.files?.[0],
                                              setEnImageUrl,
                                              editNoticeImgRef.current,
                                            )
                                          }
                                          className="hidden"
                                        />
                                        <button
                                          type="button"
                                          onClick={() => editNoticeImgRef.current?.click()}
                                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 cursor-pointer"
                                        >
                                          <Upload className="w-3 h-3" />
                                          <span>{enImageUrl ? 'ছবি বদলান' : 'ছবি আপলোড'}</span>
                                        </button>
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
                                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                                        >
                                          <Upload className="w-3 h-3" />
                                          <span>{enPdfName ? `PDF: ${enPdfName}` : 'PDF আপলোড'}</span>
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
                                    <input
                                      type="url"
                                      value={enImageUrl.startsWith('data:') ? '' : enImageUrl}
                                      onChange={(e) => setEnImageUrl(e.target.value)}
                                      placeholder="অথবা ছবির লিংক দিন (https://...)"
                                      className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                                    />
                                    {enImageUrl ? (
                                      <div className="relative w-full max-w-[240px] aspect-[16/10] rounded-md overflow-hidden border border-slate-200 bg-slate-100">
                                        <img
                                          src={enImageUrl}
                                          alt="নোটিশের ছবি প্রিভিউ"
                                          className="w-full h-full object-cover"
                                        />
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEnImageUrl('');
                                            if (editNoticeImgRef.current)
                                              editNoticeImgRef.current.value = '';
                                          }}
                                          aria-label="ছবি সরান"
                                          className="absolute top-1 right-1 p-1 rounded-full bg-slate-900/80 text-white hover:bg-red-600 transition-colors cursor-pointer"
                                        >
                                          <X className="w-3 h-3" />
                                        </button>
                                      </div>
                                    ) : null}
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
                    <div className="sm:col-span-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5">
                          <ImagePlus className="w-3.5 h-3.5 text-blue-700" />
                          ইভেন্টের ছবি (ঐচ্ছিক)
                        </span>
                        <input
                          ref={eventImgRef}
                          type="file"
                          accept="image/*"
                          onChange={(e) =>
                            void handleEventImagePick(
                              e.target.files?.[0],
                              setEImageUrl,
                              eventImgRef.current,
                            )
                          }
                          className="hidden"
                        />
                        <button
                          type="button"
                          onClick={() => eventImgRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-white border border-blue-200 rounded-lg hover:bg-blue-50 cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>{eImageUrl ? 'ছবি পরিবর্তন করুন' : 'ছবি আপলোড করুন'}</span>
                        </button>
                      </div>
                      <input
                        type="url"
                        value={eImageUrl.startsWith('data:') ? '' : eImageUrl}
                        onChange={(e) => setEImageUrl(e.target.value)}
                        placeholder="অথবা ছবির লিংক দিন (https://...)"
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                      />
                      {eImageUrl ? (
                        <div className="relative w-full max-w-xs aspect-[16/10] rounded-lg overflow-hidden border border-slate-200 bg-slate-100">
                          <img
                            src={eImageUrl}
                            alt="ইভেন্টের ছবি প্রিভিউ"
                            className="w-full h-full object-cover"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              setEImageUrl('');
                              if (eventImgRef.current) eventImgRef.current.value = '';
                            }}
                            aria-label="ছবি সরান"
                            className="absolute top-1.5 right-1.5 p-1 rounded-full bg-slate-900/80 text-white hover:bg-red-600 transition-colors cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : null}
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
                      className="px-5 py-2 min-h-[40px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
                    >
                      ইভেন্ট যোগ করুন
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
                        return (
                          <li key={ev.id} className="py-3 space-y-3">
                            <div className="flex items-start justify-between gap-4">
                              <div className="flex items-start gap-3 min-w-0">
                                {ev.imageUrl ? (
                                  <ResilientImage
                                    src={ev.imageUrl}
                                    alt={ev.title}
                                    className="w-16 h-11 rounded-md object-cover border border-slate-200 shrink-0 bg-slate-100"
                                  />
                                ) : null}
                                <div className="space-y-0.5 min-w-0">
                                  <p className="text-sm font-semibold text-slate-900">{ev.title}</p>
                                  <p className="text-xs text-slate-500 tabular-nums">
                                    {formatBnDate(ev.date)} · {ev.time} · {ev.location}
                                    {ev.pdfName ? ` · PDF: ${ev.pdfName}` : ''}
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
                                      setEeImageUrl(ev.imageUrl || '');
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
                                  onClick={async () => {
                                    const ok = await deleteEvent(ev.id);
                                    if (ok) {
                                      if (isEditing) setEditingEventId(null);
                                      showToast('ইভেন্ট মুছে ফেলা হয়েছে', 'info');
                                    }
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
                                onSubmit={async (e) => {
                                  e.preventDefault();
                                  if (!eeTitle.trim() || !eeDate.trim()) return;
                                  const payload: Record<string, unknown> = {
                                    title: eeTitle.trim(),
                                    description: eeDesc.trim(),
                                    date: eeDate,
                                    time: eeTime.trim() || 'বিকাল ৪:০০ মিনিট',
                                    location: eeLoc.trim() || 'ঢাকা',
                                    imageUrl: eeImageUrl.trim(),
                                  };
                                  if (eePdfData !== undefined) {
                                    payload.pdfName = eePdfName;
                                    payload.pdfDataUrl = eePdfData;
                                  } else if (eePdfName === undefined && ev.pdfName) {
                                    payload.pdfName = '';
                                    payload.pdfDataUrl = '';
                                  }
                                  const ok = await updateEvent(ev.id, payload);
                                  if (ok) {
                                    setEditingEventId(null);
                                    showToast('ইভেন্ট আপডেট করা হয়েছে');
                                  }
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
                                  <div className="sm:col-span-2 rounded-lg border border-blue-200 bg-white p-3 space-y-2.5">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <span className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5">
                                        <ImagePlus className="w-3.5 h-3.5 text-blue-700" />
                                        ইভেন্টের ছবি ও PDF
                                      </span>
                                      <div className="flex flex-wrap items-center gap-2">
                                        <input
                                          ref={editEventImgRef}
                                          type="file"
                                          accept="image/*"
                                          onChange={(e) =>
                                            void handleEventImagePick(
                                              e.target.files?.[0],
                                              setEeImageUrl,
                                              editEventImgRef.current,
                                            )
                                          }
                                          className="hidden"
                                        />
                                        <button
                                          type="button"
                                          onClick={() => editEventImgRef.current?.click()}
                                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 cursor-pointer"
                                        >
                                          <Upload className="w-3 h-3" />
                                          <span>{eeImageUrl ? 'ছবি বদলান' : 'ছবি আপলোড'}</span>
                                        </button>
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
                                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                                        >
                                          <Upload className="w-3 h-3" />
                                          <span>{eePdfName ? `PDF: ${eePdfName}` : 'PDF আপলোড'}</span>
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
                                    <input
                                      type="url"
                                      value={eeImageUrl.startsWith('data:') ? '' : eeImageUrl}
                                      onChange={(e) => setEeImageUrl(e.target.value)}
                                      placeholder="অথবা ছবির লিংক দিন (https://...)"
                                      className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                                    />
                                    {eeImageUrl ? (
                                      <div className="relative w-full max-w-[240px] aspect-[16/10] rounded-md overflow-hidden border border-slate-200 bg-slate-100">
                                        <img
                                          src={eeImageUrl}
                                          alt="ইভেন্টের ছবি প্রিভিউ"
                                          className="w-full h-full object-cover"
                                        />
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEeImageUrl('');
                                            if (editEventImgRef.current)
                                              editEventImgRef.current.value = '';
                                          }}
                                          aria-label="ছবি সরান"
                                          className="absolute top-1 right-1 p-1 rounded-full bg-slate-900/80 text-white hover:bg-red-600 transition-colors cursor-pointer"
                                        >
                                          <X className="w-3 h-3" />
                                        </button>
                                      </div>
                                    ) : null}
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
                    <div className="sm:col-span-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5">
                          <ImagePlus className="w-3.5 h-3.5 text-blue-700" />
                          থাম্বনেইল ছবি (লিংক শেয়ার করলে প্রিভিউতে দেখা যাবে)
                        </span>
                        <input
                          ref={newsImgRef}
                          type="file"
                          accept="image/*"
                          onChange={(e) =>
                            void handleEventImagePick(
                              e.target.files?.[0],
                              setNwImageUrl,
                              newsImgRef.current,
                            )
                          }
                          className="hidden"
                        />
                        <button
                          type="button"
                          onClick={() => newsImgRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-white border border-blue-200 rounded-lg hover:bg-blue-50 cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>{nwImageUrl ? 'থাম্বনেইল বদলান' : 'থাম্বনেইল আপলোড করুন'}</span>
                        </button>
                      </div>
                      <input
                        type="url"
                        value={nwImageUrl.startsWith('data:') ? '' : nwImageUrl}
                        onChange={(e) => setNwImageUrl(e.target.value)}
                        placeholder="অথবা ছবির লিংক দিন (https://...)"
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                      />
                      {nwImageUrl ? (
                        <div className="relative w-full max-w-xs aspect-[16/10] rounded-lg overflow-hidden border border-slate-200 bg-slate-100">
                          <img
                            src={nwImageUrl}
                            alt="থাম্বনেইল প্রিভিউ"
                            className="w-full h-full object-cover"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              setNwImageUrl('');
                              if (newsImgRef.current) newsImgRef.current.value = '';
                            }}
                            aria-label="থাম্বনেইল সরান"
                            className="absolute top-1.5 right-1.5 p-1 rounded-full bg-slate-900/80 text-white hover:bg-red-600 transition-colors cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      className="px-5 py-2 min-h-[40px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
                    >
                      নিউজ প্রকাশ করুন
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
                        return (
                          <li key={post.id} className="py-3 space-y-3">
                            <div className="flex items-start justify-between gap-4">
                              <div className="flex items-start gap-3 min-w-0">
                                {post.imageUrl ? (
                                  <ResilientImage
                                    src={post.imageUrl}
                                    alt={post.title}
                                    className="w-16 h-11 rounded-md object-cover border border-slate-200 shrink-0 bg-slate-100"
                                  />
                                ) : null}
                                <div className="space-y-0.5 min-w-0">
                                  <p className="text-sm font-semibold text-slate-900">{post.title}</p>
                                  <p className="text-xs text-slate-500 tabular-nums">
                                    {post.category || 'সংবাদ'} · {formatBnDate(post.publishedAt)}
                                    {post.author ? ` · ${post.author}` : ''}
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
                                      setEnwImageUrl(post.imageUrl || '');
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
                                  onClick={async () => {
                                    const ok = await deleteNews(post.id);
                                    if (ok) {
                                      if (isEditing) setEditingNewsId(null);
                                      showToast('নিউজ মুছে ফেলা হয়েছে', 'info');
                                    }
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
                                onSubmit={async (e) => {
                                  e.preventDefault();
                                  if (!enwTitle.trim() || !enwContent.trim()) return;
                                  const ok = await updateNews(post.id, {
                                    title: enwTitle.trim(),
                                    summary: enwSummary.trim() || enwContent.trim().slice(0, 200),
                                    content: enwContent.trim(),
                                    category: enwCategory.trim() || 'সংবাদ',
                                    author: enwAuthor.trim() || undefined,
                                    publishedAt: enwDate || getTodayIso(),
                                    imageUrl: enwImageUrl.trim(),
                                  });
                                  if (ok) {
                                    setEditingNewsId(null);
                                    showToast('নিউজ আপডেট করা হয়েছে');
                                  }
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
                                  <div className="sm:col-span-2 rounded-lg border border-blue-200 bg-white p-3 space-y-2.5">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <span className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5">
                                        <ImagePlus className="w-3.5 h-3.5 text-blue-700" />
                                        থাম্বনেইল ছবি
                                      </span>
                                      <input
                                        ref={editNewsImgRef}
                                        type="file"
                                        accept="image/*"
                                        onChange={(e) =>
                                          void handleEventImagePick(
                                            e.target.files?.[0],
                                            setEnwImageUrl,
                                            editNewsImgRef.current,
                                          )
                                        }
                                        className="hidden"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => editNewsImgRef.current?.click()}
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 cursor-pointer"
                                      >
                                        <Upload className="w-3 h-3" />
                                        <span>{enwImageUrl ? 'ছবি বদলান' : 'ছবি আপলোড'}</span>
                                      </button>
                                    </div>
                                    <input
                                      type="url"
                                      value={enwImageUrl.startsWith('data:') ? '' : enwImageUrl}
                                      onChange={(e) => setEnwImageUrl(e.target.value)}
                                      placeholder="অথবা ছবির লিংক দিন (https://...)"
                                      className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                                    />
                                    {enwImageUrl ? (
                                      <div className="relative w-full max-w-[240px] aspect-[16/10] rounded-md overflow-hidden border border-slate-200 bg-slate-100">
                                        <img
                                          src={enwImageUrl}
                                          alt="থাম্বনেইল প্রিভিউ"
                                          className="w-full h-full object-cover"
                                        />
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEnwImageUrl('');
                                            if (editNewsImgRef.current)
                                              editNewsImgRef.current.value = '';
                                          }}
                                          aria-label="ছবি সরান"
                                          className="absolute top-1 right-1 p-1 rounded-full bg-slate-900/80 text-white hover:bg-red-600 transition-colors cursor-pointer"
                                        >
                                          <X className="w-3 h-3" />
                                        </button>
                                      </div>
                                    ) : null}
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
                          onClick={async () => {
                            const ok = await updatePayment(draft);
                            if (ok) showToast(`${pm.label} তথ্য সংরক্ষিত হয়েছে`);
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
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!ntfTitle.trim() || !ntfMsg.trim()) {
                      showToast('অনুগ্রহ করে সকল ক্ষেত্র পূরণ করুন', 'error');
                      return;
                    }
                    const ok = await addNotification({
                      title: ntfTitle.trim(),
                      message: ntfMsg.trim(),
                    });
                    if (!ok) return;
                    setNtfTitle('');
                    setNtfMsg('');
                    showToast('নতুন বিজ্ঞপ্তি প্রকাশিত হয়েছে');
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
                  <button
                    type="submit"
                    className="px-5 py-2 min-h-[40px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
                  >
                    প্রকাশ করুন
                  </button>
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
                                  onClick={async () => {
                                    const ok = await deleteNotification(n.id);
                                    if (ok) {
                                      if (isEditing) setEditingNotifId(null);
                                      showToast('বিজ্ঞপ্তি মুছে ফেলা হয়েছে', 'info');
                                    }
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
                                onSubmit={async (e) => {
                                  e.preventDefault();
                                  if (!entfTitle.trim() || !entfMsg.trim()) return;
                                  const ok = await updateNotification(n.id, {
                                    title: entfTitle.trim(),
                                    message: entfMsg.trim(),
                                  });
                                  if (ok) {
                                    setEditingNotifId(null);
                                    showToast('বিজ্ঞপ্তি আপডেট করা হয়েছে');
                                  }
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
                            onClick={async () => {
                              const ok = await deleteContactMessage(msg.id);
                              if (ok) showToast('বার্তা মুছে ফেলা হয়েছে', 'info');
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

            {/* 6.5. Moderator Activity Log (Admin only) */}
            {tab === 'activities' && isSuperAdmin ? <AdminActivityLog /> : null}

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
                        মডারেটর শুধুমাত্র সদস্য, নোটিশ, ইভেন্ট, কমিটি এবং বিজ্ঞপ্তি ও বার্তা পরিচালনা করতে পারবে।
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
                          onClick={() => setNewAdminRole('admin')}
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
                      className="w-full px-4 py-2 min-h-[42px] text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                    >
                      {newAdminRole === 'moderator' ? 'মডারেটর যোগ করুন' : 'এডমিন যোগ করুন'}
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
                            className="py-3 flex items-center justify-between gap-4"
                          >
                            <div className="space-y-0.5">
                              <p className="text-sm font-semibold text-slate-900">
                                {acc.username}
                                {isSelf ? (
                                  <span className="text-xs font-normal text-slate-500"> (আপনি)</span>
                                ) : null}
                              </p>
                              <p className="text-xs text-slate-500 tabular-nums">
                                <span
                                  className={`font-semibold ${
                                    acc.role === 'admin' ? 'text-slate-900' : 'text-blue-700'
                                  }`}
                                >
                                  {acc.role === 'admin' ? 'এডমিন' : 'মডারেটর'}
                                </span>
                                {' · '}যুক্ত: {formatBnDate(acc.createdAt)}
                              </p>
                            </div>
                            {!isSelf ? (
                              <button
                                type="button"
                                onClick={async () => {
                                  const res = await deleteStaffAccount(acc.id);
                                  if (!res.ok) {
                                    showToast(res.error || 'মুছে ফেলা যায়নি', 'error');
                                    return;
                                  }
                                  showToast(`'${acc.username}' অ্যাকাউন্ট মুছে ফেলা হয়েছে`, 'info');
                                }}
                                aria-label={`${acc.username} মুছুন`}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 rounded cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>সরান</span>
                              </button>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            ) : null}

            {/* 8. Site Settings (Admin only) */}
            {tab === 'settings' && isSuperAdmin ? (
              <div className="space-y-6">
                <HeroSlideshowManager />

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

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const ok = await updateSettings({
                      appDownloadUrl: appLink.trim(),
                      facebookUrl: fbLink.trim() || state.settings.facebookUrl,
                      designerCredit: designerCredit.trim(),
                    });
                    if (ok) showToast('লিংক সংরক্ষিত হয়েছে');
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

                <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">ডেটা ব্যাকআপ ও রিস্টোর</h2>
                    <p className="text-xs text-slate-600">
                      যেকোনো সময় সকল সদস্য (CSV/JSON), নোটিশ, ইভেন্ট ও কমিটির নিরাপদ ব্যাকআপ ডাউনলোড বা পুনরুদ্ধার করুন।
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        const { admins: _admins, ...exportable } = state;
                        downloadFullBackupJson(exportable);
                        showToast('সম্পূর্ণ JSON ব্যাকআপ ডাউনলোড হয়েছে');
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>সম্পূর্ণ ব্যাকআপ (JSON)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        downloadMembersCsv(state.members);
                        showToast('সদস্য তালিকা CSV ডাউনলোড হয়েছে');
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>সদস্য তালিকা (CSV)</span>
                    </button>
                    <input
                      ref={backupRef}
                      type="file"
                      accept="application/json,.json"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = async () => {
                          if (typeof reader.result !== 'string') return;
                          const res = await importBackupJson(reader.result);
                          if (!res.ok) {
                            showToast(res.error || 'রিস্টোর ব্যর্থ হয়েছে', 'error');
                          } else {
                            showToast('ব্যাকআপ সফলভাবে রিস্টোর হয়েছে!');
                          }
                          if (backupRef.current) backupRef.current.value = '';
                        };
                        reader.readAsText(file);
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => backupRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold text-blue-700 border border-blue-200 bg-blue-50 rounded-lg hover:bg-blue-100 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>ব্যাকআপ রিস্টোর (JSON)</span>
                    </button>
                  </div>
                </div>

                {!isCloudSynced ? (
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
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
