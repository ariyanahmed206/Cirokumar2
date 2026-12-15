import React, { useRef, useState } from 'react';
import { CheckCircle2, Trash2, Upload } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { isValidEmail, readImageFile } from '../utils/bengali';
import { hasEnglishLetters, translateEnglishToBengali } from '../utils/bnTransliterate';
import { BLOOD_GROUPS, Member } from '../types';
import { BangladeshLocationPicker } from '../components/BangladeshLocationPicker';

interface BiodataPageProps {
  navigate: (path: string) => void;
}

export function BiodataPage({ navigate }: BiodataPageProps) {
  const { addMember, showToast } = useStore();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [createdMember, setCreatedMember] = useState<Member | null>(null);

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

    const normalizedName = hasEnglishLetters(name)
      ? translateEnglishToBengali(name, 'name').trim()
      : name.trim();
    const normalizedArea = hasEnglishLetters(area)
      ? translateEnglishToBengali(area, 'location').trim()
      : area.trim();

    if (normalizedName !== name) setName(normalizedName);
    if (normalizedArea !== area) setArea(normalizedArea);

    if (loginPassword.trim() && loginPassword.trim().length < 4) {
      setError('লগইন পাসওয়ার্ড দিতে চাইলে কমপক্ষে ৪ অক্ষরের দিন (অথবা ফাঁকা রাখুন)');
      return;
    }

    setSubmitting(true);
    const created = await addMember({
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
    });
    setSubmitting(false);
    if (!created) return;
    setCreatedMember(created);
    showToast('বায়োডাটা সফলভাবে জমা হয়েছে!');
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
                onClick={() => navigate('/member/login')}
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
          <p className="text-sm text-slate-600">আপনার তথ্য দিয়ে আমাদের সাথে যুক্ত হন।</p>
        </div>

        <form
          onSubmit={handleSubmit}
          noValidate
          className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 space-y-6"
        >
          {error ? (
            <div
              role="alert"
              className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800"
            >
              {error}
            </div>
          ) : null}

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
                onChange={(e) => setName(e.target.value)}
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
                onChange={(e) => setAge(e.target.value)}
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
                onChange={(e) => setProfession(e.target.value)}
                placeholder="আপনার পেশা"
                className="w-full px-3.5 py-2.5 min-h-[44px] text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <BangladeshLocationPicker
                value={area}
                onChange={setArea}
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
                onChange={(e) => setBloodGroup(e.target.value)}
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
                onChange={(e) => setEducation(e.target.value)}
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
                onChange={(e) => setPhone(e.target.value)}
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
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="w-full px-3.5 py-2.5 min-h-[44px] text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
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

            <div className="sm:col-span-2">
              <label htmlFor="bio-hobbies" className="block text-sm font-medium text-slate-800 mb-1.5">
                শখ
              </label>
              <input
                id="bio-hobbies"
                type="text"
                value={hobbies}
                onChange={(e) => setHobbies(e.target.value)}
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
              className="px-6 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'জমা দিচ্ছি...' : 'বায়োডাটা জমা দিন'}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
