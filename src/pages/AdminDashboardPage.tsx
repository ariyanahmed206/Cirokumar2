import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Calendar,
  CreditCard,
  Download,
  FileText,
  Globe,
  LogOut,
  Pencil,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  UsersRound,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { Member, PaymentAccountType, PaymentMethod } from '../types';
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
import { ASSETS } from '../data/seed';

interface AdminDashboardPageProps {
  navigate: (path: string) => void;
}

type AdminTab =
  | 'members'
  | 'notices'
  | 'events'
  | 'committees'
  | 'donations'
  | 'notifications'
  | 'admins'
  | 'settings';

const TABS: { id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'members', label: 'সদস্য ব্যবস্থাপনা', icon: Users },
  { id: 'notices', label: 'নোটিশ ব্যবস্থাপনা', icon: FileText },
  { id: 'events', label: 'ইভেন্ট ব্যবস্থাপনা', icon: Calendar },
  { id: 'committees', label: 'কমিটি ব্যবস্থাপনা', icon: UsersRound },
  { id: 'donations', label: 'ডোনেশন ব্যবস্থাপনা', icon: CreditCard },
  { id: 'notifications', label: 'বিজ্ঞপ্তি ও বার্তা', icon: Bell },
  { id: 'admins', label: 'এডমিন সেটিংস', icon: ShieldCheck },
  { id: 'settings', label: 'সাইট সেটিংস', icon: Globe },
];

export function AdminDashboardPage({ navigate }: AdminDashboardPageProps) {
  const {
    state,
    currentAdmin,
    logoutAdmin,
    showToast,
    addMember,
    updateMember,
    deleteMember,
    addNotice,
    deleteNotice,
    addEvent,
    deleteEvent,
    addCommittee,
    deleteCommittee,
    assignCommitteeMember,
    removeCommitteeMember,
    addNotification,
    deleteNotification,
    deleteContactMessage,
    updatePayment,
    updateSettings,
    changeAdminPassword,
    createAdminAccount,
    importBackupJson,
    resetAllData,
  } = useStore();

  const [tab, setTab] = useState<AdminTab>('members');

  // Member modal/form state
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
  const [nPdfName, setNPdfName] = useState<string | undefined>(undefined);
  const [nPdfData, setNPdfData] = useState<string | undefined>(undefined);
  const pdfRef = useRef<HTMLInputElement | null>(null);

  // Event form state
  const [eTitle, setETitle] = useState('');
  const [eDesc, setEDesc] = useState('');
  const [eDate, setEDate] = useState(getTodayIso());
  const [eTime, setETime] = useState('');
  const [eLoc, setELoc] = useState('');

  // Committee form state
  const [cName, setCName] = useState('');
  const [cDesc, setCDesc] = useState('');
  const [cTerm, setCTerm] = useState('২০২৫–২০২৭');
  const [assignMemberId, setAssignMemberId] = useState<Record<string, string>>({});
  const [assignRole, setAssignRole] = useState<Record<string, string>>({});

  // Payment local drafts
  const [paymentDrafts, setPaymentDrafts] = useState<Record<string, PaymentMethod>>({});

  // Notification form state
  const [ntfTitle, setNtfTitle] = useState('');
  const [ntfMsg, setNtfMsg] = useState('');

  // Admin password/create state
  const [currPass, setCurrPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmNewPass, setConfirmNewPass] = useState('');
  const [newAdminUser, setNewAdminUser] = useState('');
  const [newAdminPass, setNewAdminPass] = useState('');

  // Site settings state
  const [appLink, setAppLink] = useState(state.settings.appDownloadUrl);
  const [fbLink, setFbLink] = useState(state.settings.facebookUrl);
  const [designerCredit, setDesignerCredit] = useState(state.settings.designerCredit);
  const [confirmReset, setConfirmReset] = useState(false);
  const logoRef = useRef<HTMLInputElement | null>(null);
  const backupRef = useRef<HTMLInputElement | null>(null);
  const csvRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!currentAdmin) {
      navigate('/admin/login');
    }
  }, [currentAdmin, navigate]);

  useEffect(() => {
    const map: Record<string, PaymentMethod> = {};
    state.payments.forEach((p) => {
      map[p.id] = { ...p };
    });
    setPaymentDrafts(map);
  }, [state.payments]);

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

  const saveMember = (e: React.FormEvent) => {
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
      updateMember(editingMemberId, payload);
      showToast('সদস্য আপডেট করা হয়েছে');
    } else {
      addMember(payload);
      showToast('সদস্য যোগ করা হয়েছে');
    }
    setMemberFormOpen(false);
  };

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

  const saveNotice = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nTitle.trim() || !nDate.trim()) {
      showToast('অনুগ্রহ করে শিরোনাম ও তারিখ পূরণ করুন', 'error');
      return;
    }
    addNotice({
      title: nTitle.trim(),
      description: nDesc.trim() || 'বিস্তারিত তথ্যের জন্য সংযুক্ত ফাইল দেখুন।',
      date: nDate,
      time: nTime.trim() || undefined,
      location: nLoc.trim() || undefined,
      pdfName: nPdfName,
      pdfDataUrl: nPdfData,
    });
    setNTitle('');
    setNDesc('');
    setNTime('');
    setNLoc('');
    setNPdfName(undefined);
    setNPdfData(undefined);
    if (pdfRef.current) pdfRef.current.value = '';
    showToast('নতুন নোটিশ যোগ করা হয়েছে');
  };

  const saveEvent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!eTitle.trim() || !eDate.trim()) {
      showToast('অনুগ্রহ করে ইভেন্টের নাম ও তারিখ পূরণ করুন', 'error');
      return;
    }
    addEvent({
      title: eTitle.trim(),
      description: eDesc.trim() || 'সকল সদস্যের উপস্থিতি কাম্য।',
      date: eDate,
      time: eTime.trim() || 'বিকাল ৪:০০ মিনিট',
      location: eLoc.trim() || 'ঢাকা',
    });
    setETitle('');
    setEDesc('');
    setETime('');
    setELoc('');
    showToast('নতুন ইভেন্ট যোগ করা হয়েছে');
  };

  const saveCommittee = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cName.trim()) {
      showToast('অনুগ্রহ করে কমিটির নাম পূরণ করুন', 'error');
      return;
    }
    addCommittee({
      name: cName.trim(),
      description: cDesc.trim(),
      term: cTerm.trim() || undefined,
    });
    setCName('');
    setCDesc('');
    showToast('কমিটি যোগ করা হয়েছে');
  };

  const handleAssign = (committeeId: string) => {
    const mid = assignMemberId[committeeId];
    const role = assignRole[committeeId] || 'সদস্য';
    if (!mid) {
      showToast('অনুগ্রহ করে একজন সদস্য নির্বাচন করুন', 'error');
      return;
    }
    assignCommitteeMember(committeeId, mid, role);
    setAssignRole((prev) => ({ ...prev, [committeeId]: '' }));
    showToast('সদস্য কমিটিতে যুক্ত হয়েছে');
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
    const res = await createAdminAccount(newAdminUser, newAdminPass);
    if (!res.ok) {
      showToast(res.error || 'ত্রুটি হয়েছে', 'error');
      return;
    }
    setNewAdminUser('');
    setNewAdminPass('');
    showToast('নতুন এডমিন যোগ করা হয়েছে');
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const res = await readImageFile(file);
    if (!res.ok) {
      showToast('লোগো আপলোড ব্যর্থ', 'error');
      return;
    }
    updateSettings({ logoUrl: res.dataUrl });
    showToast('লোগো আপলোড সফল');
  };

  return (
    <section className="py-10 lg:py-14 bg-slate-50 min-h-[75vh]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-8">
        {/* Top bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-200">
          <div>
            <p className="text-xs font-medium text-blue-700">লগইনকৃত: {currentAdmin}</p>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
              এডমিন ড্যাশবোর্ড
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
            {TABS.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 min-h-[42px] rounded-lg text-sm font-medium text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-blue-700 text-white font-semibold'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </aside>

          {/* Content Panel */}
          <div className="lg:col-span-9 space-y-6">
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

                {memberFormOpen ? (
                  <form
                    onSubmit={saveMember}
                    className="p-5 rounded-lg border border-slate-200 bg-slate-50 space-y-4"
                  >
                    <h3 className="text-base font-bold text-slate-900">
                      {editingMemberId ? 'সদস্য সম্পাদন করুন' : 'নতুন সদস্য যোগ করুন'}
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                        onClick={() => setMemberFormOpen(false)}
                        className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg bg-white cursor-pointer"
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
                ) : null}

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
                      {state.members.map((m) => (
                        <tr key={m.id}>
                          <td className="py-3 pr-4 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                            {m.memberNo}
                          </td>
                          <td className="py-3 pr-4 font-medium text-slate-900 whitespace-nowrap">
                            {m.name}
                          </td>
                          <td className="py-3 pr-4 text-slate-600">{m.profession}</td>
                          <td className="py-3 pr-4 text-slate-600 whitespace-nowrap">{m.area}</td>
                          <td className="py-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openEditMember(m)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 rounded cursor-pointer mr-1"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              <span>সম্পাদন</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                deleteMember(m.id);
                                showToast('সদস্য মুছে ফেলা হয়েছে', 'info');
                              }}
                              aria-label={`${m.name} মুছুন`}
                              className="inline-flex items-center p-1.5 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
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
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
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
                      {state.notices.map((n) => (
                        <li key={n.id} className="py-3 flex items-start justify-between gap-4">
                          <div className="space-y-0.5">
                            <p className="text-sm font-semibold text-slate-900">{n.title}</p>
                            <p className="text-xs text-slate-500 tabular-nums">
                              {formatBnDate(n.date)}
                              {n.pdfName ? ` · PDF: ${n.pdfName}` : ''}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              deleteNotice(n.id);
                              showToast('নোটিশ মুছে ফেলা হয়েছে', 'info');
                            }}
                            aria-label="নোটিশ মুছুন"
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
                  </div>
                  <div className="flex justify-end">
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
                      {state.events.map((ev) => (
                        <li key={ev.id} className="py-3 flex items-start justify-between gap-4">
                          <div className="space-y-0.5">
                            <p className="text-sm font-semibold text-slate-900">{ev.title}</p>
                            <p className="text-xs text-slate-500 tabular-nums">
                              {formatBnDate(ev.date)} · {ev.time} · {ev.location}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              deleteEvent(ev.id);
                              showToast('ইভেন্ট মুছে ফেলা হয়েছে', 'info');
                            }}
                            aria-label="ইভেন্ট মুছুন"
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

            {/* 4. Committees */}
            {tab === 'committees' ? (
              <div className="space-y-6">
                <form
                  onSubmit={saveCommittee}
                  className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
                >
                  <h2 className="text-lg font-bold text-slate-900">নতুন কমিটি যোগ করুন</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <input
                      type="text"
                      required
                      value={cName}
                      onChange={(e) => setCName(e.target.value)}
                      placeholder="কমিটির নাম *"
                      className="px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      type="text"
                      value={cTerm}
                      onChange={(e) => setCTerm(e.target.value)}
                      placeholder="মেয়াদ (যেমন: ২০২৫–২০২৭)"
                      className="px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg"
                    />
                    <textarea
                      rows={2}
                      value={cDesc}
                      onChange={(e) => setCDesc(e.target.value)}
                      placeholder="বর্ণনা"
                      className="sm:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      className="px-5 py-2 min-h-[40px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
                    >
                      কমিটি যোগ করুন
                    </button>
                  </div>
                </form>

                <div className="space-y-4">
                  {state.committees.map((com) => (
                    <div
                      key={com.id}
                      className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <h3 className="text-base font-bold text-slate-900">{com.name}</h3>
                          <p className="text-xs text-slate-500">{com.description}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            deleteCommittee(com.id);
                            showToast('কমিটি মুছে ফেলা হয়েছে', 'info');
                          }}
                          aria-label="কমিটি মুছুন"
                          className="p-1.5 text-red-600 hover:bg-red-50 rounded cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      {com.assignments.length > 0 ? (
                        <ul className="divide-y divide-slate-100 border-t border-slate-100">
                          {com.assignments.map((a) => {
                            const mem = state.members.find((m) => m.id === a.memberId);
                            return (
                              <li
                                key={a.memberId}
                                className="py-2 flex items-center justify-between text-sm"
                              >
                                <span>
                                  <strong className="font-medium text-slate-900">
                                    {mem?.name || 'নাম নেই'}
                                  </strong>{' '}
                                  <span className="text-xs text-slate-500">· {a.role}</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => removeCommitteeMember(com.id, a.memberId)}
                                  className="text-xs text-red-600 hover:underline cursor-pointer"
                                >
                                  অপসারণ
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      ) : null}

                      <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row gap-2">
                        <select
                          value={assignMemberId[com.id] || ''}
                          onChange={(e) =>
                            setAssignMemberId((prev) => ({ ...prev, [com.id]: e.target.value }))
                          }
                          className="flex-1 px-3 py-2 min-h-[40px] text-xs border border-slate-300 rounded-lg bg-white"
                        >
                          <option value="">সদস্য নির্বাচন করুন...</option>
                          {state.members.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name} ({m.memberNo})
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={assignRole[com.id] || ''}
                          onChange={(e) =>
                            setAssignRole((prev) => ({ ...prev, [com.id]: e.target.value }))
                          }
                          placeholder="পদবি (যেমন: সভাপতি)"
                          className="sm:w-44 px-3 py-2 min-h-[40px] text-xs border border-slate-300 rounded-lg"
                        />
                        <button
                          type="button"
                          onClick={() => handleAssign(com.id)}
                          className="px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                        >
                          যুক্ত করুন
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {/* 5. Donations */}
            {tab === 'donations' ? (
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
                            updatePayment(draft);
                            showToast(`${pm.label} তথ্য সংরক্ষিত হয়েছে`);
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
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!ntfTitle.trim() || !ntfMsg.trim()) {
                      showToast('অনুগ্রহ করে সকল ক্ষেত্র পূরণ করুন', 'error');
                      return;
                    }
                    addNotification({ title: ntfTitle.trim(), message: ntfMsg.trim() });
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
                      {state.notifications.map((n) => (
                        <li key={n.id} className="py-3 flex items-start justify-between gap-4">
                          <div>
                            <p className="text-sm font-semibold text-slate-900">{n.title}</p>
                            <p className="text-xs text-slate-600">{n.message}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => deleteNotification(n.id)}
                            aria-label="মুছুন"
                            className="p-1.5 text-red-600 hover:bg-red-50 rounded cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </li>
                      ))}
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
                            onClick={() => deleteContactMessage(msg.id)}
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

            {/* 7. Admin Settings */}
            {tab === 'admins' ? (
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
                    <h2 className="text-base font-bold text-slate-900">নতুন এডমিন যোগ করুন</h2>
                    <p className="text-xs text-slate-500">নতুন এডমিন ব্যবহারকারী তৈরি করুন।</p>
                  </div>
                  <input
                    type="text"
                    value={newAdminUser}
                    onChange={(e) => setNewAdminUser(e.target.value)}
                    placeholder="এডমিন ইউজারনেম"
                    className="w-full px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg"
                  />
                  <input
                    type="password"
                    value={newAdminPass}
                    onChange={(e) => setNewAdminPass(e.target.value)}
                    placeholder="এডমিন পাসওয়ার্ড"
                    className="w-full px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg"
                  />
                  <button
                    type="submit"
                    className="w-full px-4 py-2 min-h-[42px] text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                  >
                    এডমিন যোগ করুন
                  </button>
                </form>
              </div>
            ) : null}

            {/* 8. Site Settings */}
            {tab === 'settings' ? (
              <div className="space-y-6">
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
                  onSubmit={(e) => {
                    e.preventDefault();
                    updateSettings({
                      appDownloadUrl: appLink.trim(),
                      facebookUrl: fbLink.trim() || state.settings.facebookUrl,
                      designerCredit: designerCredit.trim(),
                    });
                    showToast('লিংক সংরক্ষিত');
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
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
