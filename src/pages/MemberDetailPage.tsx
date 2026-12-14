import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Briefcase,
  CheckCircle2,
  Download,
  Droplets,
  Heart,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Printer,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { BLOOD_GROUPS } from '../types';
import { formatBnDate, getInitials, readImageFile, toBnDigits } from '../utils/bengali';
import { hasEnglishLetters, translateEnglishToBengali } from '../utils/bnTransliterate';
import { preloadPhotocardAssets } from '../utils/photocardCache';
import { ResilientImage } from '../components/ResilientImage';
import { BangladeshLocationPicker } from '../components/BangladeshLocationPicker';

const DigitalIdCardModal = lazy(() =>
  import('../components/DigitalIdCardModal').then((m) => ({ default: m.DigitalIdCardModal })),
);

interface MemberDetailPageProps {
  memberId: string;
  navigate: (path: string) => void;
}

export function MemberDetailPage({ memberId, navigate }: MemberDetailPageProps) {
  const { state, submitMemberEditRequest, showToast } = useStore();
  const [idCardOpen, setIdCardOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [submittingEdit, setSubmittingEdit] = useState(false);
  const [submittedNotice, setSubmittedNotice] = useState(false);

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

  const member = state.members.find((m) => m.id === memberId);

  useEffect(() => {
    if (member) {
      preloadPhotocardAssets(member);
    }
  }, [member]);

  if (!member) {
    return (
      <section className="py-20">
        <div className="max-w-xl mx-auto px-4 text-center space-y-4">
          <h1 className="text-2xl font-bold text-slate-900">সদস্য পাওয়া যায়নি</h1>
          <p className="text-sm text-slate-600">
            আপনি যে সদস্যের প্রোফাইল খুঁজছেন তা সরানো হয়েছে বা বিদ্যমান নেই।
          </p>
          <button
            type="button"
            onClick={() => navigate('/members')}
            className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>ফিরে যান</span>
          </button>
        </div>
      </section>
    );
  }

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

  const memberCommittees = state.committees
    .map((c) => {
      const found = c.assignments.find((a) => a.memberId === member.id);
      return found ? { committeeId: c.id, committeeName: c.name, role: found.role } : null;
    })
    .filter(
      (item): item is { committeeId: string; committeeName: string; role: string } =>
        item !== null,
    );

  const previewPhotoSrc =
    photoAction === 'remove'
      ? undefined
      : photoAction === 'replace' && eNewPhotoUrl
        ? eNewPhotoUrl
        : member.photoVisible
          ? member.photoUrl
          : undefined;

  return (
    <section className="py-12 lg:py-16 bg-slate-50/60 min-h-[75vh]">
      <div
        className={`max-w-3xl mx-auto px-4 sm:px-6 space-y-6 ${
          idCardOpen || editOpen ? 'no-print' : ''
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 no-print">
          <button
            type="button"
            onClick={() => navigate('/members')}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 min-h-[40px] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>সদস্য তালিকায় ফিরে যান</span>
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openEditModal}
              className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>তথ্য / ছবি সংশোধন</span>
            </button>
            <button
              type="button"
              onMouseEnter={() => preloadPhotocardAssets(member)}
              onTouchStart={() => preloadPhotocardAssets(member)}
              onFocus={() => preloadPhotocardAssets(member)}
              onClick={() => setIdCardOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>ডিজিটাল আইডি কার্ড</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>প্রোফাইল প্রিন্ট</span>
            </button>
          </div>
        </div>

        {submittedNotice ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 flex items-start gap-3 text-sm text-emerald-900 no-print">
            <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">তথ্য সংশোধনের আবেদন এডমিনের কাছে পাঠানো হয়েছে</p>
              <p className="text-xs text-emerald-800 mt-0.5">
                এডমিন ড্যাশবোর্ড থেকে অনুমোদন (Approve) দিলে আপনার নতুন তথ্য ও ছবি প্রোফাইলে প্রদর্শিত হবে। রিজেক্ট করলে পূর্বের তথ্যই বহাল থাকবে।
              </p>
            </div>
          </div>
        ) : null}

        <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          {/* Blue Header */}
          <div className="p-6 sm:p-8 bg-blue-600 flex items-center justify-between gap-6">
            <div className="space-y-1 min-w-0">
              <h1 className="text-2xl sm:text-3xl font-bold text-white leading-tight">
                {member.name}
              </h1>
              <p className="text-sm text-blue-100 tabular-nums">
                সদস্য নং: {member.memberNo}
                {!member.photoVisible ? ' · ছবি সংরক্ষিত' : ''}
              </p>
            </div>

            {member.photoVisible && member.photoUrl ? (
              <ResilientImage
                src={member.photoUrl}
                alt={member.name}
                className="w-20 h-20 sm:w-24 sm:h-24 rounded-full object-cover border-3 border-white bg-white shrink-0 shadow-sm"
              />
            ) : (
              <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-white text-blue-700 font-bold text-3xl border-3 border-white flex items-center justify-center shrink-0">
                {getInitials(member.name)}
              </div>
            )}
          </div>

          {/* Details Grid */}
          <div className="p-6 sm:p-8 space-y-6">
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-6 text-sm">
              <div className="flex items-start gap-3">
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
              <div className="flex items-start gap-3">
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
                <div className="flex items-start gap-3">
                  <Droplets className="w-4 h-4 text-red-600 mt-1 shrink-0" />
                  <div>
                    <dt className="text-xs font-medium text-slate-500">রক্তের গ্রুপ</dt>
                    <dd className="mt-0.5 font-bold text-red-700">{member.bloodGroup}</dd>
                  </div>
                </div>
              ) : null}
              {member.education ? (
                <div className="flex items-start gap-3">
                  <BookOpen className="w-4 h-4 text-blue-600 mt-1 shrink-0" />
                  <div>
                    <dt className="text-xs font-medium text-slate-500">শিক্ষা</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">{member.education}</dd>
                  </div>
                </div>
              ) : null}
              {member.hobbies ? (
                <div className="flex items-start gap-3">
                  <Heart className="w-4 h-4 text-blue-600 mt-1 shrink-0" />
                  <div>
                    <dt className="text-xs font-medium text-slate-500">শখ</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">{member.hobbies}</dd>
                  </div>
                </div>
              ) : null}
            </dl>

            {member.about ? (
              <div className="pt-6 border-t border-slate-100 space-y-1.5">
                <h2 className="text-base font-bold text-slate-900">আমার সম্পর্কে</h2>
                <p className="text-sm sm:text-base text-slate-700 leading-relaxed whitespace-pre-line">
                  {member.about}
                </p>
              </div>
            ) : null}

            {member.phone || member.email ? (
              <div className="pt-6 border-t border-slate-100 space-y-3">
                <h2 className="text-base font-bold text-slate-900">যোগাযোগ</h2>
                <div className="flex flex-wrap items-center gap-3">
                  {member.phone ? (
                    <a
                      href={`tel:${member.phone}`}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium text-blue-700 bg-blue-50/70 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors tabular-nums"
                    >
                      <Phone className="w-4 h-4" />
                      <span>{member.phone}</span>
                    </a>
                  ) : null}
                  {member.email ? (
                    <a
                      href={`mailto:${member.email}`}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium text-blue-700 bg-blue-50/70 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors break-all"
                    >
                      <Mail className="w-4 h-4 shrink-0" />
                      <span>{member.email}</span>
                    </a>
                  ) : null}
                </div>
              </div>
            ) : null}

            {memberCommittees.length > 0 ? (
              <div className="pt-6 border-t border-slate-100 space-y-3">
                <h2 className="text-base font-bold text-slate-900">সাংগঠনিক দায়িত্ব</h2>
                <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {memberCommittees.map((item) => (
                    <li
                      key={item.committeeId}
                      className="px-4 py-3 flex items-center justify-between gap-4 text-sm"
                    >
                      <button
                        type="button"
                        onClick={() => navigate(`/committee/${item.committeeId}`)}
                        className="font-semibold text-blue-700 hover:underline text-left cursor-pointer"
                      >
                        {item.committeeName}
                      </button>
                      <span className="text-slate-600 shrink-0">{item.role}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </div>
      </div>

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
                  className="px-5 py-2 min-h-[40px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                >
                  {submittingEdit ? 'জমা হচ্ছে...' : 'অনুমোদনের জন্য জমা দিন'}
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
    </section>
  );
}
