import React, { useMemo, useRef, useState } from 'react';
import { Briefcase, Calendar, CheckCircle2, Gift, LogIn, Mail, MapPin, Phone, Trash2, Upload, UserCheck, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { getInitials, isValidEmail, readImageFile, toBnDigits } from '../utils/bengali';
import { hasEnglishLetters, translateEnglishToBengali } from '../utils/bnTransliterate';
import { findDuplicateMemberInList } from '../utils/memberDuplicate';
import { BLOOD_GROUPS, DuplicateMemberMatch, Member } from '../types';
import { BangladeshLocationPicker } from '../components/BangladeshLocationPicker';
import { ResilientImage } from '../components/ResilientImage';

interface BiodataPageProps {
  navigate: (path: string) => void;
}

export function BiodataPage({ navigate }: BiodataPageProps) {
  const { state, registerMemberBiodata, openLiveChat, showToast } = useStore();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const alertRef = useRef<HTMLDivElement | null>(null);

  const [name, setName] = useState('');
  const [age, setAge] = useState('');
  const [profession, setProfession] = useState('');
  const [area, setArea] = useState('');
  const [bloodGroup, setBloodGroup] = useState('');
  const [education, setEducation] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [hobbies, setHobbies] = useState('');
  const [about, setAbout] = useState('');
  const [photoUrl, setPhotoUrl] = useState<string | undefined>(undefined);
  const [photoVisible, setPhotoVisible] = useState(true);
  const [pledgeAccepted, setPledgeAccepted] = useState(false);
  const [loginPassword, setLoginPassword] = useState('');
  const [referralCode, setReferralCode] = useState(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return (params.get('ref') || params.get('invite') || '').trim();
    } catch {
      return '';
    }
  });

  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [duplicateModal, setDuplicateModal] = useState<DuplicateMemberMatch | null>(null);
  const [createdMember, setCreatedMember] = useState<Member | null>(null);

  const resolvedReferrer = useMemo(() => {
    const q = referralCode.trim();
    if (!q) return null;
    const upper = q.toUpperCase();
    const lowerNoAt = q.replace(/^@+/, '').toLowerCase();
    return (
      state.members.find(
        (m) =>
          m.id === q ||
          m.memberNo.toUpperCase() === upper ||
          (m.username && m.username.toLowerCase() === lowerNoAt),
      ) || null
    );
  }, [referralCode, state.members]);

  const normalizedNameCandidate = useMemo(
    () =>
      hasEnglishLetters(name) ? translateEnglishToBengali(name, 'name').trim() : name.trim(),
    [name],
  );
  const normalizedAreaCandidate = useMemo(
    () =>
      hasEnglishLetters(area) ? translateEnglishToBengali(area, 'location').trim() : area.trim(),
    [area],
  );

  const liveDuplicate = useMemo(() => {
    if (!normalizedNameCandidate && !phone.trim() && !email.trim()) return null;
    return findDuplicateMemberInList(state.members, {
      name: normalizedNameCandidate,
      age,
      profession,
      area: normalizedAreaCandidate,
      bloodGroup,
      education,
      phone,
      email,
      hobbies,
    });
  }, [
    state.members,
    normalizedNameCandidate,
    age,
    profession,
    normalizedAreaCandidate,
    bloodGroup,
    education,
    phone,
    email,
    hobbies,
  ]);

  const activeDuplicate = duplicateModal || liveDuplicate;

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError('');
    const result = await readImageFile(file, {
      maxDim: 720,
      quality: 0.8,
      targetBytes: 75_000,
    });
    setUploading(false);
    if (!result.ok) {
      setError(result.error);
      showToast(result.error, 'error');
      return;
    }
    setPhotoUrl(result.dataUrl);
    showToast('ছবি আপলোড হয়েছে');
  };

  const submitRegistration = async (allowDuplicateConfirmed: boolean) => {
    const parsedAge = Number(age);
    const normalizedName = normalizedNameCandidate;
    const normalizedArea = normalizedAreaCandidate;

    setSubmitting(true);
    const result = await registerMemberBiodata({
      name: normalizedName,
      age: parsedAge,
      profession: profession.trim(),
      area: normalizedArea,
      bloodGroup: bloodGroup || undefined,
      education: education.trim() || undefined,
      phone: phone.trim() || undefined,
      email: email.trim() || undefined,
      hobbies: hobbies.trim() || undefined,
      about: about.trim() || undefined,
      photoUrl,
      photoVisible,
      ...(loginPassword.trim() ? { password: loginPassword.trim() } : {}),
      ...(referralCode.trim() ? { referralCode: referralCode.trim() } : {}),
      ...(allowDuplicateConfirmed ? { allowDuplicateConfirmed: true } : {}),
    });
    setSubmitting(false);

    if (!result.ok) {
      if (result.duplicate && !allowDuplicateConfirmed) {
        setDuplicateModal(result.duplicate);
        return;
      }
      setError(result.error);
      setTimeout(() => alertRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 40);
      return;
    }

    setDuplicateModal(null);
    setCreatedMember(result.member);
    showToast('বায়োডাটা সফলভাবে জমা হয়েছে!');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const parsedAge = Number(age);
    if (!name.trim() || !age.trim() || !profession.trim() || !area.trim()) {
      const msg = 'অনুগ্রহ করে সকল বাধ্যতামূলক ক্ষেত্র পূরণ করুন';
      setError(msg);
      showToast(msg, 'error');
      return;
    }

    if (Number.isNaN(parsedAge) || parsedAge < 16 || parsedAge > 100) {
      setError('অনুগ্রহ করে সঠিক বয়স লিখুন (১৬–১০০ বছর)');
      return;
    }

    if (email.trim() && !isValidEmail(email)) {
      setError('অনুগ্রহ করে একটি সঠিক ইমেইল ঠিকানা লিখুন');
      return;
    }

    if (!pledgeAccepted) {
      setError('নিবন্ধনের জন্য চিরকুমার থাকার শপথ গ্রহণ করা আবশ্যক');
      return;
    }

    const normalizedName = normalizedNameCandidate;
    const normalizedArea = normalizedAreaCandidate;

    if (normalizedName !== name) setName(normalizedName);
    if (normalizedArea !== area) setArea(normalizedArea);

    if (loginPassword.trim() && loginPassword.trim().length < 4) {
      setError('লগইন পাসওয়ার্ড দিতে চাইলে কমপক্ষে ৪ অক্ষরের দিন (অথবা ফাঁকা রাখুন)');
      return;
    }

    if (liveDuplicate) {
      setDuplicateModal(liveDuplicate);
      return;
    }

    await submitRegistration(false);
  };

  if (createdMember) {
    return (
      <section className="py-16 lg:py-24">
        <div className="max-w-lg mx-auto px-4">
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center space-y-5">
            <div className="w-12 h-12 rounded-full bg-blue-50 text-blue-700 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div className="space-y-2">
              <h1 className="text-2xl font-bold text-slate-900">বায়োডাটা সফলভাবে জমা হয়েছে!</h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                অভিনন্দন, <span className="font-semibold text-slate-900">{createdMember.name}</span>। চিরকুমার সংঘ বাংলাদেশ-এ আপনাকে স্বাগতম।
              </p>
              <p className="text-sm font-semibold text-blue-700 tabular-nums pt-1">
                আপনার সদস্য নং: {createdMember.memberNo}
              </p>
              <p className="text-xs text-slate-600">
                সদস্য নং ({createdMember.memberNo}) ও {loginPassword.trim() ? 'আপনার সেট করা পাসওয়ার্ড' : 'ডিফল্ট পাসওয়ার্ড ১২৩৪'} দিয়ে সদস্য ড্যাশবোর্ডে লগইন করতে পারবেন।
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => navigate(`/member/${createdMember.id}`)}
                className="w-full sm:w-auto px-5 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
              >
                আপনার প্রোফাইল দেখুন
              </button>
              <button
                type="button"
                onClick={() => navigate(`/member/login?memberNo=${encodeURIComponent(createdMember.memberNo)}`)}
                className="w-full sm:w-auto px-5 py-2.5 min-h-[44px] text-sm font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer"
              >
                সদস্য লগইন করুন
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="py-12 lg:py-16 bg-slate-50">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 space-y-8">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-blue-700">সদস্যপদ আবেদন</p>
          <h1 className="text-3xl font-bold text-slate-900 tracking-tight">নতুন সদস্য নিবন্ধন</h1>
          <p className="text-sm text-slate-600">
            আপনার তথ্য দিয়ে আমাদের সাথে যুক্ত হন। এই নামে আগে কেউ নিবন্ধিত থাকলে যাচাইয়ের জন্য তার প্রোফাইল দেখানো হবে।
          </p>
        </div>

        {resolvedReferrer ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/90 px-4 py-3.5 flex items-center gap-3">
            <span className="w-9 h-9 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
              <Gift className="w-4 h-4" />
            </span>
            <p className="text-xs sm:text-sm text-emerald-950 leading-relaxed">
              আপনি সদস্য <span className="font-bold">{resolvedReferrer.name}</span> (সদস্য নং:{' '}
              <span className="font-bold tabular-nums">{resolvedReferrer.memberNo}</span>)-এর ইনভাইট লিংকের মাধ্যমে আবেদন করছেন।
            </p>
          </div>
        ) : null}

        <form
          onSubmit={handleSubmit}
          noValidate
          className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 space-y-6"
        >
          <div ref={alertRef} className="space-y-3">
            {error ? (
              <div
                role="alert"
                className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800"
              >
                {error}
              </div>
            ) : null}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="sm:col-span-2 space-y-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <label htmlFor="bio-name" className="block text-sm font-medium text-slate-800">
                  নাম *
                </label>
                <span className="text-[11px] text-slate-500">
                  ইংরেজিতে লিখলেও স্বয়ংক্রিয়ভাবে বাংলা হবে
                </span>
              </div>
              <input
                id="bio-name"
                type="text"
                required
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (duplicateModal) setDuplicateModal(null);
                }}
                onBlur={() => {
                  if (hasEnglishLetters(name)) {
                    const converted = translateEnglishToBengali(name, 'name').trim();
                    if (converted && converted !== name) setName(converted);
                  }
                }}
                placeholder="আপনার পূর্ণ নাম (যেমন: মোঃ নাজমুল সেখ অথবা Md Nazmul)"
                className="w-full px-3.5 py-2.5 min-h-[44px] text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
              />
              {hasEnglishLetters(name) ? (
                <div className="flex items-center justify-between gap-2 text-xs text-blue-700 bg-blue-50/70 border border-blue-200/80 rounded-lg px-3 py-1.5">
                  <span className="truncate">
                    বাংলা রূপান্তর: {translateEnglishToBengali(name, 'name')}
                  </span>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setName(translateEnglishToBengali(name, 'name').trim());
                    }}
                    className="font-semibold underline shrink-0 cursor-pointer"
                  >
                    বাংলা করুন
                  </button>
                </div>
              ) : null}
            </div>

            <div>
              <label htmlFor="bio-age" className="block text-sm font-medium text-slate-800 mb-1.5">
                বয়স *
              </label>
              <input
                id="bio-age"
                type="number"
                min={16}
                max={100}
                required
                value={age}
                onChange={(e) => {
                  setAge(e.target.value);
                  if (duplicateModal) setDuplicateModal(null);
                }}
                placeholder="যেমন: ২৫"
                className="w-full px-3.5 py-2.5 min-h-[44px] text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="bio-profession" className="block text-sm font-medium text-slate-800 mb-1.5">
                পেশা *
              </label>
              <input
                id="bio-profession"
                type="text"
                required
                value={profession}
                onChange={(e) => {
                  setProfession(e.target.value);
                  if (duplicateModal) setDuplicateModal(null);
                }}
                placeholder="আপনার পেশা"
                className="w-full px-3.5 py-2.5 min-h-[44px] text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <BangladeshLocationPicker
                value={area}
                onChange={(nextArea) => {
                  setArea(nextArea);
                  if (duplicateModal) setDuplicateModal(null);
                }}
                required
              />
            </div>

            <div>
              <label htmlFor="bio-blood-group" className="block text-sm font-medium text-slate-800 mb-1.5">
                রক্তের গ্রুপ (জরুরি রক্তদানের জন্য)
              </label>
              <select
                id="bio-blood-group"
                value={bloodGroup}
                onChange={(e) => {
                  setBloodGroup(e.target.value);
                  if (duplicateModal) setDuplicateModal(null);
                }}
                className="w-full px-3.5 py-2.5 min-h-[44px] text-sm bg-white border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
              >
                <option value="">রক্তের গ্রুপ নির্বাচন করুন (ঐচ্ছিক)</option>
                {BLOOD_GROUPS.map((bg) => (
                  <option key={bg} value={bg}>
                    {bg}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="bio-education" className="block text-sm font-medium text-slate-800 mb-1.5">
                শিক্ষাগত যোগ্যতা
              </label>
              <input
                id="bio-education"
                type="text"
                value={education}
                onChange={(e) => {
                  setEducation(e.target.value);
                  if (duplicateModal) setDuplicateModal(null);
                }}
                placeholder="ডিগ্রি, প্রতিষ্ঠান"
                className="w-full px-3.5 py-2.5 min-h-[44px] text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="bio-phone" className="block text-sm font-medium text-slate-800 mb-1.5">
                ফোন নম্বর
              </label>
              <input
                id="bio-phone"
                type="tel"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  if (duplicateModal) setDuplicateModal(null);
                }}
                placeholder="017XX-XXXXXX"
                className="w-full px-3.5 py-2.5 min-h-[44px] text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="bio-email" className="block text-sm font-medium text-slate-800 mb-1.5">
                ইমেইল (পাসওয়ার্ড রিসেটের জন্য গুরুত্বপূর্ণ)
              </label>
              <input
                id="bio-email"
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (duplicateModal) setDuplicateModal(null);
                }}
                placeholder="name@example.com"
                className="w-full px-3.5 py-2.5 min-h-[44px] text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="bio-password" className="block text-sm font-medium text-slate-800 mb-1.5">
                লগইন পাসওয়ার্ড (ঐচ্ছিক)
              </label>
              <input
                id="bio-password"
                type="password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="পছন্দের পাসওয়ার্ড দিন (ফাঁকা রাখলে ডিফল্ট ১২৩৪ হবে)"
                className="w-full px-3.5 py-2.5 min-h-[44px] text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="bio-referral" className="block text-sm font-medium text-slate-800 mb-1.5">
                রেফারেন্স সদস্য নম্বর (ঐচ্ছিক)
              </label>
              <input
                id="bio-referral"
                type="text"
                value={referralCode}
                onChange={(e) => setReferralCode(e.target.value)}
                placeholder="কেউ ইনভাইট করলে তার সদস্য নং (যেমন: CKS-101)"
                className="w-full px-3.5 py-2.5 min-h-[44px] text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none tabular-nums"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="bio-hobbies" className="block text-sm font-medium text-slate-800 mb-1.5">
                শখ
              </label>
              <input
                id="bio-hobbies"
                type="text"
                value={hobbies}
                onChange={(e) => {
                  setHobbies(e.target.value);
                  if (duplicateModal) setDuplicateModal(null);
                }}
                placeholder="বই পড়া, ভ্রমণ, গেমিং"
                className="w-full px-3.5 py-2.5 min-h-[44px] text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="bio-about" className="block text-sm font-medium text-slate-800 mb-1.5">
                আপনার সম্পর্কে
              </label>
              <textarea
                id="bio-about"
                rows={4}
                value={about}
                onChange={(e) => setAbout(e.target.value)}
                placeholder="আপনার সম্পর্কে কিছু বলুন..."
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none resize-y"
              />
            </div>
          </div>

          {/* Photo upload */}
          <div className="pt-4 border-t border-slate-200 space-y-4">
            <div>
              <span className="block text-sm font-medium text-slate-800 mb-1.5">ছবি আপলোড করুন</span>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/gif,image/webp"
                onChange={handlePhotoChange}
                className="hidden"
              />
              {photoUrl ? (
                <div className="flex items-center gap-4 p-3 rounded-lg border border-slate-200 bg-slate-50">
                  <img
                    src={photoUrl}
                    alt="প্রিভিউ"
                    className="w-16 h-16 rounded-lg object-cover border border-slate-200"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-slate-800">ছবি সংযুক্ত হয়েছে</p>
                    <p className="text-xs text-slate-500">পরিবর্তন বা মুছে ফেলতে পাশে ক্লিক করুন</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPhotoUrl(undefined);
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                    className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>মুছুন</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  className="w-full p-6 rounded-lg border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100/70 transition-colors flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer"
                >
                  <Upload className="w-5 h-5 text-slate-500" />
                  <span className="text-sm font-medium text-slate-700">
                    {uploading ? 'আপলোড হচ্ছে...' : 'ছবি নির্বাচন করতে ক্লিক করুন'}
                  </span>
                  <span className="text-xs text-slate-500">
                    JPG, PNG, GIF বা WebP (সর্বোচ্চ ৫ MB)
                  </span>
                </button>
              )}
            </div>

            {/* Photo visibility */}
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-slate-800">ছবি দৃশ্যমানতা</legend>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label
                  className={`flex items-start gap-2.5 p-3.5 rounded-lg border text-sm cursor-pointer transition-colors ${
                    photoVisible ? 'border-blue-700 bg-blue-50/50' : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="photoVisible"
                    checked={photoVisible}
                    onChange={() => setPhotoVisible(true)}
                    className="mt-1 accent-blue-700"
                  />
                  <span>দেখান (সদস্য তালিকায় ছবি প্রদর্শন করুন)</span>
                </label>
                <label
                  className={`flex items-start gap-2.5 p-3.5 rounded-lg border text-sm cursor-pointer transition-colors ${
                    !photoVisible ? 'border-blue-700 bg-blue-50/50' : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="photoVisible"
                    checked={!photoVisible}
                    onChange={() => setPhotoVisible(false)}
                    className="mt-1 accent-blue-700"
                  />
                  <span>লুকান (শুধুমাত্র কমিটিতে দেখান)</span>
                </label>
              </div>
            </fieldset>
          </div>

          {/* Pledge checkbox */}
          <div className="pt-4 border-t border-slate-200">
            <label className="flex items-start gap-3 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={pledgeAccepted}
                onChange={(e) => setPledgeAccepted(e.target.checked)}
                className="mt-1 w-4 h-4 accent-blue-700 shrink-0"
              />
              <span className="leading-relaxed">
                আমি সজ্ঞানে ঘোষণা করছি যে আমি বর্তমানে অবিবাহিত এবং চিরকুমার সংঘ বাংলাদেশ-এর সকল নিয়মাবলী মেনে চলার অঙ্গীকার করছি। *
              </span>
            </label>
          </div>

          {activeDuplicate ? (
            <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs sm:text-sm text-amber-950">
                <span className="font-bold">ডাবল এন্ট্রি বন্ধ করা হয়েছে:</span>{' '}
                <span>
                  {activeDuplicate.name} ({activeDuplicate.memberNo}) আগে থেকেই সদস্য। পুরানো প্রোফাইলে লগইন করুন।
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  navigate(`/member/login?memberNo=${encodeURIComponent(activeDuplicate.memberNo)}`)
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>পুরানো প্রোফাইলে লগইন</span>
              </button>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => navigate('/')}
              className="px-5 py-2.5 min-h-[44px] text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              বাতিল
            </button>
            <button
              type="submit"
              disabled={submitting || uploading}
              className="px-6 py-2.5 min-h-[44px] text-sm font-semibold text-white rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'জমা দিচ্ছি...' : 'বায়োডাটা জমা দিন'}
            </button>
          </div>
        </form>

        {/* Login guide for already registered members */}
        <div className="rounded-xl border border-blue-200 bg-white p-6 sm:p-7 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
              <LogIn className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h2 className="text-lg font-bold text-slate-900">
                আগে থেকেই সদস্য হলে? পুরানো প্রোফাইলে লগইন করার নিয়ম (প্রসেসিং)
              </h2>
              <p className="text-xs sm:text-sm text-slate-600">
                আপনার নাম, ফোন নম্বর, ইমেইল বা তথ্য আগে থেকেই নিবন্ধিত থাকলে নতুন ফর্ম জমা না দিয়ে নিচের ধাপগুলো অনুসরণ করে লগইন করুন:
              </p>
            </div>
          </div>

          <ol className="space-y-2.5 text-sm text-slate-700 list-decimal pl-5 leading-relaxed">
            <li>
              প্রথমে{' '}
              <button
                type="button"
                onClick={() =>
                  navigate(
                    activeDuplicate
                      ? `/member/login?memberNo=${encodeURIComponent(activeDuplicate.memberNo)}`
                      : '/member/login',
                  )
                }
                className="font-semibold text-blue-700 hover:underline cursor-pointer"
              >
                সদস্য লগইন
              </button>{' '}
              পাতায় যান (হোমপেজ বা প্রোফাইল কার্ডেও “সদস্য লগইন” বাটন রয়েছে)।
            </li>
            <li>
              লগইন ফর্মে আপনার <span className="font-semibold text-slate-900">সদস্য নম্বর</span> (যেমন:{' '}
              <span className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">CKS-101</span> অথবা আপনার নিবন্ধিত{' '}
              <span className="font-semibold text-slate-900">ইমেইল</span>) লিখুন। নিজের সদস্য নম্বর না জানলে{' '}
              <button
                type="button"
                onClick={() => navigate('/members')}
                className="font-semibold text-blue-700 hover:underline cursor-pointer"
              >
                সদস্য তালিকা
              </button>{' '}
              থেকে নাম দিয়ে খুঁজে প্রোফাইলে গেলেই সদস্য নম্বর দেখতে পাবেন।
            </li>
            <li>
              এরপর আপনার <span className="font-semibold text-slate-900">পাসওয়ার্ড</span> দিন। আপনি আগে কখনো পাসওয়ার্ড পরিবর্তন না করে থাকলে ডিফল্ট পাসওয়ার্ড{' '}
              <span className="font-semibold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded">১২৩৪</span> (অথবা <span className="font-mono text-xs">1234</span>) ব্যবহার করে লগইন করুন।
            </li>
            <li>
              সফলভাবে লগইন হলে আপনার <span className="font-semibold text-slate-900">সদস্য ড্যাশবোর্ড</span> খুলে যাবে — সেখান থেকে নাম, ছবি, ঠিকানা, রক্তের গ্রুপ বা অন্যান্য তথ্য আপডেট করার অনুরোধ পাঠাতে পারবেন এবং ইনবক্স ও চিঠি ব্যবহার করতে পারবেন।
            </li>
            <li>
              পাসওয়ার্ড ভুলে গেলে লগইন পাতায় <span className="font-semibold text-slate-900">“পাসওয়ার্ড ভুলে গেছেন?”</span> অপশন থেকে সরাসরি আপনার ইমেইলে পাসওয়ার্ড পুনরুদ্ধার করুন, অথবা{' '}
              <button
                type="button"
                onClick={() =>
                  openLiveChat({
                    memberNo: activeDuplicate?.memberNo,
                    draft: activeDuplicate?.memberNo
                      ? `আসসালামু আলাইকুম এডমিন, আমার সদস্য নম্বর ${activeDuplicate.memberNo}। পুরানো প্রোফাইলে লগইন করতে সাহায্য প্রয়োজন।`
                      : 'আসসালামু আলাইকুম এডমিন, আমার পুরানো সদস্য প্রোফাইলে লগইন করতে সাহায্য প্রয়োজন।',
                  })
                }
                className="font-semibold text-blue-700 hover:underline cursor-pointer"
              >
                লাইভ চ্যাটে এডমিনের সহায়তা নিন
              </button>
              ।
            </li>
          </ol>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() =>
                navigate(
                  activeDuplicate
                    ? `/member/login?memberNo=${encodeURIComponent(activeDuplicate.memberNo)}`
                    : '/member/login',
                )
              }
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>সদস্য লগইন পেজে যান</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/members')}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] text-sm font-semibold text-slate-700 bg-slate-50 border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
            >
              <UserCheck className="w-4 h-4" />
              <span>সদস্য তালিকায় খুঁজুন</span>
            </button>
          </div>
        </div>
      </div>

      {/* Duplicate Member Profile Confirmation Popup */}
      {duplicateModal ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="dup-member-modal-title"
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] p-4 flex items-center justify-center"
          onClick={() => setDuplicateModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 bg-slate-50">
              <div className="space-y-0.5">
                <h2
                  id="dup-member-modal-title"
                  className="text-base sm:text-lg font-bold text-slate-900"
                >
                  এই তথ্যে আগে থেকেই একটি প্রোফাইল আছে
                </h2>
                <p className="text-xs text-slate-600">
                  নিচের সদস্য প্রোফাইলটি কি আপনার?
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDuplicateModal(null)}
                aria-label="বন্ধ করুন"
                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 flex items-center gap-4">
                {duplicateModal.photoVisible !== false && duplicateModal.photoUrl ? (
                  <ResilientImage
                    src={duplicateModal.photoUrl}
                    alt={duplicateModal.name}
                    className="w-16 h-16 rounded-full object-cover border-2 border-blue-200 shrink-0"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-full bg-blue-100 text-blue-800 border-2 border-blue-200 font-bold text-xl flex items-center justify-center shrink-0">
                    {getInitials(duplicateModal.name)}
                  </div>
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-base font-bold text-slate-900 leading-snug break-words">
                    {duplicateModal.name}
                  </p>
                  <p className="text-xs font-bold text-blue-700 tabular-nums">
                    সদস্য নং: {duplicateModal.memberNo}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 pt-0.5">
                    {typeof duplicateModal.age === 'number' && duplicateModal.age > 0 ? (
                      <span>বয়স: {toBnDigits(duplicateModal.age)} বছর</span>
                    ) : null}
                    {duplicateModal.profession ? (
                      <span className="inline-flex items-center gap-1">
                        <Briefcase className="w-3 h-3 shrink-0" />
                        <span>{duplicateModal.profession}</span>
                      </span>
                    ) : null}
                    {duplicateModal.area ? (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3 h-3 shrink-0" />
                        <span>{duplicateModal.area}</span>
                      </span>
                    ) : null}
                    {duplicateModal.joinedAt ? (
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Calendar className="w-3 h-3 shrink-0" />
                        <span>যুক্ত: {toBnDigits(duplicateModal.joinedAt)}</span>
                      </span>
                    ) : null}
                  </div>
                  {(duplicateModal.phone || duplicateModal.email) ? (
                    <div className="pt-1.5 mt-1 border-t border-slate-200/80 space-y-1 text-xs text-slate-700">
                      {duplicateModal.phone ? (
                        <p className="inline-flex items-center gap-1.5 break-all tabular-nums mr-3">
                          <Phone className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                          <span>{duplicateModal.phone}</span>
                        </p>
                      ) : null}
                      {duplicateModal.email ? (
                        <p className="inline-flex items-center gap-1.5 break-all">
                          <Mail className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                          <span>{duplicateModal.email}</span>
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </div>

              {duplicateModal.matchedFields.length > 0 ? (
                <p className="text-xs text-slate-600">
                  মিলে যাওয়া তথ্য:{' '}
                  <span className="font-semibold text-slate-900">
                    {duplicateModal.matchedFields.join(', ')}
                  </span>
                </p>
              ) : null}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setDuplicateModal(null);
                    void submitRegistration(true);
                  }}
                  className="px-4 py-2.5 min-h-[44px] text-sm font-semibold text-slate-800 bg-white border border-slate-300 rounded-xl hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                >
                  এইটা আমি নই
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const targetMemberNo = duplicateModal.memberNo;
                    setDuplicateModal(null);
                    navigate(`/member/login?memberNo=${encodeURIComponent(targetMemberNo)}`);
                  }}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-700 rounded-xl hover:bg-blue-800 cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  <span>এইটা আমি</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
