import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  LogIn,
  Mail,
  MessageCircle,
  PlayCircle,
  Search,
  ShieldCheck,
  UserCheck,
  UserX,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { ASSETS } from '../data/seed';
import { ResilientImage } from '../components/ResilientImage';
import { MemberAvatar } from '../components/MemberAvatar';
import { VideoGuideModal } from '../components/VideoGuideModal';

interface MemberLoginPageProps {
  navigate: (path: string) => void;
}

type PageMode = 'login' | 'reset' | 'find_id';

export function MemberLoginPage({ navigate }: MemberLoginPageProps) {
  const {
    state,
    currentMemberAuth,
    isCheckingMemberAuth,
    loginMember,
    logoutMember,
    openLiveChat,
    showToast,
  } = useStore();

  const [mode, setMode] = useState<PageMode>('login');
  const [memberNo, setMemberNo] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successBanner, setSuccessBanner] = useState('');

  // Self-service phone/email lookup + auto-reset to default 1234 flow
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [resetLookupBusy, setResetLookupBusy] = useState(false);
  const [resetConfirmBusy, setResetConfirmBusy] = useState(false);
  const [resetPreview, setResetPreview] = useState<{
    id: string;
    memberNo: string;
    name: string;
    photoUrl?: string;
    hasEmail?: boolean;
  } | null>(null);
  const [showNotMeHelp, setShowNotMeHelp] = useState(false);
  const [newResetPassword, setNewResetPassword] = useState('');
  const [showNewResetPassword, setShowNewResetPassword] = useState(false);
  const [resetGuideOpen, setResetGuideOpen] = useState(false);

  // Email-to-memberNo lookup state
  const [lookupEmail, setLookupEmail] = useState('');
  const [lookupMatches, setLookupMatches] = useState<Array<{ memberNo: string; name: string }>>([]);
  const [lookupBusy, setLookupBusy] = useState(false);

  const passwordInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setError('');
  }, [mode]);

  useEffect(() => {
    try {
      const sp = new URLSearchParams(window.location.search || '');
      const qTab = (sp.get('tab') || '').trim().toLowerCase();
      if (qTab === 'reset') {
        setMode('reset');
      } else if (qTab === 'find_id' || qTab === 'find-id') {
        setMode('find_id');
      }
      const qNo = sp.get('memberNo');
      if (qNo && qNo.trim()) {
        setMemberNo(qNo.trim());
        if (qTab !== 'reset') {
          window.setTimeout(() => {
            passwordInputRef.current?.focus({ preventScroll: true });
          }, 120);
        }
      }
    } catch {
      // ignore invalid query
    }
  }, []);

  const triggerLiveChatHelp = (numHint?: string, customDraft?: string) => {
    if (customDraft) {
      openLiveChat({ draft: customDraft });
      return;
    }
    const cleanNo = (numHint || resetPreview?.memberNo || memberNo).trim();
    openLiveChat({
      draft: cleanNo
        ? `আসসালামু আলাইকুম এডমিন, আমার সদস্য নম্বর ${cleanNo}। আমার অ্যাকাউন্ট / পাসওয়ার্ড রিসেট করতে সাহায্য করুন।`
        : 'আসসালামু আলাইকুম এডমিন, আমি আমার সদস্য নম্বর খুঁজে পাচ্ছি না। দয়া করে আমার সদস্য নম্বর খুঁজে দিতে সাহায্য করুন।',
    });
  };

  if (isCheckingMemberAuth) {
    return (
      <section className="py-20 bg-slate-50/70 min-h-[75vh] flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-blue-700 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm text-slate-600">সদস্য সেশন যাচাই করা হচ্ছে...</p>
        </div>
      </section>
    );
  }

  if (currentMemberAuth) {
    return (
      <section className="py-16 bg-slate-50/70 min-h-[75vh] flex items-center">
        <div className="max-w-md w-full mx-auto px-4">
          <div className="rounded-xl border border-slate-200 bg-white p-8 shadow-xs text-center space-y-5">
            <MemberAvatar
              src={currentMemberAuth.photoUrl}
              photoVisible={currentMemberAuth.photoVisible}
              alt={currentMemberAuth.name}
              className="w-16 h-16 rounded-full border-2 border-blue-200 bg-white mx-auto"
            />
            <div className="space-y-1">
              <p className="text-xs font-semibold text-blue-700">আপনি লগইন করা আছেন</p>
              <h1 className="text-xl font-bold text-slate-900">{currentMemberAuth.name}</h1>
              <p className="text-xs text-slate-500 tabular-nums">
                সদস্য নং: {currentMemberAuth.memberNo}
              </p>
            </div>
            <div className="space-y-2.5 pt-2">
              <button
                type="button"
                onClick={() => navigate('/member/dashboard')}
                className="w-full py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
              >
                সদস্য ড্যাশবোর্ডে যান
              </button>
              <button
                type="button"
                onClick={() => {
                  logoutMember();
                  showToast('সদস্য অ্যাকাউন্ট থেকে লগআউট সম্পন্ন হয়েছে');
                }}
                className="w-full py-2.5 min-h-[44px] text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                লগআউট করুন
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessBanner('');
    setSubmitting(true);
    try {
      const res = await loginMember(memberNo, password);
      if (!res.ok) {
        setError(res.error || 'লগইন ব্যর্থ হয়েছে');
        return;
      }
      try {
        sessionStorage.setItem('cksb_show_edit_guide', '1');
      } catch {
        // ignore storage errors
      }
      showToast('সফলভাবে সদস্য ড্যাশবোর্ডে লগইন হয়েছে');
      navigate('/member/dashboard');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLookupForReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessBanner('');
    setResetPreview(null);
    setShowNotMeHelp(false);
    const cleanIdentifier = resetIdentifier.trim();
    if (!cleanIdentifier) {
      setError('অনুগ্রহ করে আপনার ফোন নাম্বার অথবা ইমেইল লিখুন');
      return;
    }
    setResetLookupBusy(true);
    try {
      const res = await fetch('/api/member-auth/lookup-for-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: cleanIdentifier }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || !data?.member) {
        setError(
          data?.error ||
            'এই ফোন নাম্বার বা ইমেইলে কোনো সদস্য পাওয়া যায়নি। সঠিক তথ্য দিন অথবা এডমিনকে মেসেজ দিন।',
        );
        setShowNotMeHelp(true);
        return;
      }
      setResetPreview(data.member);
    } catch {
      setError('সার্ভারে যোগাযোগ করা যায়নি, একটু পর চেষ্টা করুন');
    } finally {
      setResetLookupBusy(false);
    }
  };

  const handleConfirmDefaultReset = async () => {
    if (!resetPreview) return;
    setError('');
    setSuccessBanner('');
    const customPass = newResetPassword.trim();
    if (customPass && customPass.length < 4) {
      setError('নতুন পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে');
      return;
    }
    setResetConfirmBusy(true);
    try {
      const res = await fetch('/api/member-auth/confirm-reset-default', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          memberId: resetPreview.id,
          identifier: resetIdentifier.trim(),
          ...(customPass ? { newPassword: customPass } : {}),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setError(data?.error || 'পাসওয়ার্ড রিসেট করা যায়নি, একটু পর চেষ্টা করুন');
        return;
      }
      const nextMemberNo = data.memberNo || resetPreview.memberNo;
      const usedCustom = Boolean(data.isCustomPassword);
      setMemberNo(nextMemberNo);
      setPassword('');
      setNewResetPassword('');
      setShowNewResetPassword(false);
      setResetPreview(null);
      setShowNotMeHelp(false);
      setResetIdentifier('');
      const emailMsg = data.emailSent
        ? ` এবং আপনার নিবন্ধিত ইমেইলে (${data.maskedEmail || 'ইমেইল'}) নিশ্চিতকরণ মেইল পাঠানো হয়েছে।`
        : '।';
      setSuccessBanner(
        usedCustom
          ? `আপনার নতুন পাসওয়ার্ড সফলভাবে সেট হয়েছে${emailMsg} এখন সদস্য নং ${nextMemberNo} ও আপনার নতুন পাসওয়ার্ড দিয়ে লগইন করুন।`
          : `আপনার পাসওয়ার্ড সফলভাবে ডিফল্ট ১২৩৪ (1234)-এ রিসেট হয়েছে${emailMsg} এখন সদস্য নং ${nextMemberNo} ও পাসওয়ার্ড ১২৩৪ দিয়ে লগইন করুন।`,
      );
      setMode('login');
      showToast(usedCustom ? 'নতুন পাসওয়ার্ড সফলভাবে সেট হয়েছে!' : 'পাসওয়ার্ড সফলভাবে ১২৩৪-এ রিসেট হয়েছে!');
      window.setTimeout(() => {
        passwordInputRef.current?.focus({ preventScroll: true });
      }, 120);
    } catch {
      setError('সার্ভারে যোগাযোগ করা যায়নি, একটু পর চেষ্টা করুন');
    } finally {
      setResetConfirmBusy(false);
    }
  };

  const handleFindMemberByEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessBanner('');
    setLookupMatches([]);
    const cleanEmail = lookupEmail.trim();
    if (!cleanEmail) {
      setError('অনুগ্রহ করে আপনার নিবন্ধিত ইমেইল ঠিকানা লিখুন');
      return;
    }
    setLookupBusy(true);
    try {
      const res = await fetch('/api/member-auth/find-member-by-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setError(data?.error || 'এই ইমেইলে কোনো সদস্য পাওয়া যায়নি');
        return;
      }
      const list = Array.isArray(data.matches) ? data.matches : [];
      setLookupMatches(list);
      if (list.length > 0) {
        showToast('আপনার সদস্য নম্বর পাওয়া গেছে!');
      }
    } catch {
      setError('ইমেইল যাচাই করা যায়নি, একটু পর চেষ্টা করুন');
    } finally {
      setLookupBusy(false);
    }
  };

  return (
    <section className="py-12 lg:py-16 bg-slate-50/70 min-h-[75vh] flex items-center">
      <div className="max-w-md w-full mx-auto px-4 space-y-5">
        <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 shadow-xs space-y-6">
          <div className="text-center space-y-2">
            <div className="w-12 h-12 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center mx-auto p-1.5">
              <ResilientImage
                src={state.settings.logoUrl || ASSETS.crest}
                fallbackSrc={ASSETS.crest}
                alt="চিরকুমার সংঘ লোগো"
                className="w-full h-full object-contain"
              />
            </div>
            <h1 className="text-2xl font-bold text-slate-900">সদস্য লগইন</h1>
            <p className="text-sm text-slate-600">
              সদস্য নম্বর ও পাসওয়ার্ড দিয়ে আপনার অ্যাকাউন্টে প্রবেশ করুন
            </p>
          </div>

          {/* Mode Tabs — login and reset side by side */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200">
            <button
              type="button"
              onClick={() => {
                setResetPreview(null);
                setShowNotMeHelp(false);
                setMode('login');
              }}
              className={`py-2 px-3 rounded-md text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              লগইন করুন
            </button>
            <button
              type="button"
              onClick={() => {
                setResetPreview(null);
                setShowNotMeHelp(false);
                setMode('reset');
                setResetGuideOpen(true);
              }}
              className={`py-2 px-3 rounded-md text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                mode === 'reset'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              পাসওয়ার্ড রিসেট
            </button>
          </div>

          {successBanner ? (
            <div
              role="status"
              className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs sm:text-sm text-emerald-900 flex items-start gap-2.5"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{successBanner}</span>
            </div>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs sm:text-sm text-red-800 space-y-2"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                <span className="leading-relaxed">{error}</span>
              </div>
            </div>
          ) : null}

          {mode === 'login' ? (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label
                    htmlFor="mem-login-no"
                    className="block text-sm font-medium text-slate-800"
                  >
                    সদস্য নম্বর
                  </label>
                  <button
                    type="button"
                    onClick={() => setMode('find_id')}
                    className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    সদস্য নং ভুলে গেছেন?
                  </button>
                </div>
                <div className="relative">
                  <UserCheck className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="mem-login-no"
                    type="text"
                    required
                    value={memberNo}
                    onChange={(e) => setMemberNo(e.target.value)}
                    placeholder="যেমন: CKS-101 বা ১০১"
                    className="w-full pl-10 pr-3.5 py-2.5 min-h-[44px] text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label htmlFor="mem-login-pass" className="block text-sm font-medium text-slate-800">
                    পাসওয়ার্ড
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setResetPreview(null);
                      setShowNotMeHelp(false);
                      setMode('reset');
                      setResetGuideOpen(true);
                    }}
                    className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    পাসওয়ার্ড ভুলে গেছেন?
                  </button>
                </div>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={passwordInputRef}
                    id="mem-login-pass"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="পুরানো সদস্যদের ডিফল্ট: ১২৩৪"
                    className="w-full pl-10 pr-11 py-2.5 min-h-[44px] text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="rounded-lg bg-blue-50/70 border border-blue-200/80 p-3 text-xs text-blue-900 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  পুরানো সকল সদস্যদের ডিফল্ট পাসওয়ার্ড{' '}
                  <span className="font-bold">১২৩৪</span> (বা <span className="font-bold">1234</span>)।
                  লগইন করে সদস্য ড্যাশবোর্ড থেকে পাসওয়ার্ড পরিবর্তন করতে পারবেন।
                </p>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>{submitting ? 'যাচাই হচ্ছে...' : 'লগইন করুন'}</span>
              </button>
            </form>
          ) : mode === 'reset' ? (
            <div className="space-y-4">
              <button
                type="button"
                onClick={() => setResetGuideOpen(true)}
                className="w-full inline-flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 text-xs font-bold text-amber-900 cursor-pointer transition-colors"
              >
                <PlayCircle className="w-4 h-4 text-amber-700 shrink-0" />
                <span>পাসওয়ার্ড রিসেটের গাইড ভিডিও দেখুন (অডিওসহ)</span>
              </button>
              {!resetPreview ? (
                <form onSubmit={handleLookupForReset} className="space-y-4">
                  <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700 leading-relaxed">
                    আপনার নিবন্ধিত <span className="font-semibold">ফোন নাম্বার</span> অথবা{' '}
                    <span className="font-semibold">ইমেইল</span> লিখে রিসেট বাটনে ক্লিক করুন। এরপর প্রোফাইল কনফার্ম করে নিজের পছন্দমতো নতুন পাসওয়ার্ড সেট করতে পারবেন।
                  </div>
                  <div>
                    <label
                      htmlFor="mem-reset-identifier"
                      className="block text-sm font-medium text-slate-800 mb-1.5"
                    >
                      ফোন নাম্বার বা ইমেইল
                    </label>
                    <input
                      id="mem-reset-identifier"
                      type="text"
                      required
                      value={resetIdentifier}
                      onChange={(e) => {
                        setResetIdentifier(e.target.value);
                        if (showNotMeHelp) setShowNotMeHelp(false);
                      }}
                      placeholder="যেমন: 017XXXXXXXX অথবা example@gmail.com"
                      className="w-full px-3.5 py-2.5 min-h-[44px] text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={resetLookupBusy}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                  >
                    <KeyRound className="w-4 h-4" />
                    <span>{resetLookupBusy ? 'খোঁজা হচ্ছে...' : 'রিসেট করুন'}</span>
                  </button>
                </form>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-4 space-y-3 text-center">
                    <p className="text-xs font-semibold text-blue-800">
                      এটি কি আপনার প্রোফাইল? নিশ্চিত করুন
                    </p>
                    <MemberAvatar
                      memberId={resetPreview.id}
                      src={resetPreview.photoUrl}
                      photoVisible={Boolean(resetPreview.photoUrl)}
                      alt={resetPreview.name}
                      className="w-20 h-20 rounded-full border-2 border-white shadow-sm bg-white mx-auto"
                    />
                    <div className="space-y-0.5">
                      <p className="text-xs font-bold text-blue-700 tabular-nums">
                        সদস্য নং: {resetPreview.memberNo}
                      </p>
                      <h2 className="text-lg font-bold text-slate-900">{resetPreview.name}</h2>
                    </div>
                    <div className="pt-2 text-left space-y-1.5">
                      <label
                        htmlFor="mem-reset-new-password"
                        className="block text-xs font-semibold text-slate-800"
                      >
                        নতুন পাসওয়ার্ড সেট করুন (কমপক্ষে ৪ অক্ষর)
                      </label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="mem-reset-new-password"
                          type={showNewResetPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={newResetPassword}
                          onChange={(e) => setNewResetPassword(e.target.value)}
                          placeholder="নিজের মতো পাসওয়ার্ড দিন (খালি রাখলে ১২৩৪)"
                          className="w-full pl-9 pr-10 py-2.5 min-h-[42px] text-sm bg-white border border-blue-200 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowNewResetPassword((v) => !v)}
                          aria-label={showNewResetPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-slate-800 cursor-pointer"
                        >
                          {showNewResetPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-600 leading-relaxed">
                        {newResetPassword.trim()
                          ? 'কনফার্ম করলে আপনার দেওয়া এই নতুন পাসওয়ার্ড সেট হবে'
                          : 'খালি রাখলে ডিফল্ট ১২৩৪ (1234) সেট হবে'}
                        {resetPreview.hasEmail
                          ? ' এবং আপনার নিবন্ধিত ইমেইলে নিশ্চিতকরণ মেইল যাবে।'
                          : '।'}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={resetConfirmBusy}
                      onClick={() => {
                        setResetPreview(null);
                        setNewResetPassword('');
                        setShowNewResetPassword(false);
                        setShowNotMeHelp(true);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 py-2.5 min-h-[44px] text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                    >
                      <UserX className="w-4 h-4" />
                      <span>আমি নই</span>
                    </button>
                    <button
                      type="button"
                      disabled={resetConfirmBusy}
                      onClick={() => void handleConfirmDefaultReset()}
                      className="inline-flex items-center justify-center gap-1.5 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{resetConfirmBusy ? 'সেভ হচ্ছে...' : 'কনফার্ম রিসেট'}</span>
                    </button>
                  </div>
                </div>
              )}

              {showNotMeHelp ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 space-y-2.5">
                  <p className="text-xs text-amber-900 leading-relaxed">
                    আপনার সঠিক সদস্য নম্বর বা তথ্য খুঁজে না পেলে সরাসরি এডমিনকে মেসেজ দিয়ে আপনার সদস্য নম্বর খুঁজে নিন।
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      triggerLiveChatHelp(
                        undefined,
                        'আসসালামু আলাইকুম এডমিন, আমি পাসওয়ার্ড রিসেট করতে গিয়ে আমার সঠিক সদস্য প্রোফাইল পাইনি। দয়া করে আমার সদস্য নম্বর খুঁজে দিতে সাহায্য করুন।',
                      )
                    }
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 min-h-[40px] text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>এডমিনকে মেসেজ দিয়ে সদস্য নং খুঁজুন</span>
                  </button>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="space-y-4">
              <form onSubmit={handleFindMemberByEmail} className="space-y-4">
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700 leading-relaxed">
                  সদস্য নম্বর ভুলে গেলে আপনার প্রোফাইলে যুক্ত ইমেইল ঠিকানা লিখুন — আমরা যাচাই করে আপনার সদস্য নম্বর খুঁজে দেব।
                </div>
                <div>
                  <label
                    htmlFor="mem-lookup-email"
                    className="block text-sm font-medium text-slate-800 mb-1.5"
                  >
                    নিবন্ধিত ইমেইল ঠিকানা
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="mem-lookup-email"
                      type="email"
                      required
                      value={lookupEmail}
                      onChange={(e) => setLookupEmail(e.target.value)}
                      placeholder="example@gmail.com"
                      className="w-full pl-10 pr-3.5 py-2.5 min-h-[44px] text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={lookupBusy}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                >
                  <Search className="w-4 h-4" />
                  <span>{lookupBusy ? 'খোঁজা হচ্ছে...' : 'ইমেইল দিয়ে সদস্য নং খুঁজুন'}</span>
                </button>
              </form>

              {lookupMatches.length > 0 ? (
                <div className="space-y-2 pt-1">
                  {lookupMatches.map((m) => (
                    <div
                      key={m.memberNo}
                      className="rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-emerald-800 truncate">{m.name}</p>
                        <p className="text-base font-bold text-emerald-950 tabular-nums">
                          {m.memberNo}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setMemberNo(m.memberNo);
                          setMode('login');
                          window.setTimeout(() => {
                            passwordInputRef.current?.focus({ preventScroll: true });
                          }, 80);
                        }}
                        className="shrink-0 px-3 py-1.5 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer"
                      >
                        লগইনে বসান
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          )}
        </div>

        {/* Live Chat Help Box for forgotten/wrong email */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2.5 shadow-xs">
          <div className="flex items-start gap-2.5">
            <MessageCircle className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-slate-900">
                ইমেইল ভুলে গেছেন বা ভুল ইমেইল দেওয়া আছে?
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                যদি আপনার ইমেইল মনে না থাকে বা প্রোফাইলে ভুল ইমেইল দেওয়া থাকে, তবে লাইভ চ্যাটে এডমিনকে মেসেজ দিন। এডমিন আপনার ইমেইল পরিবর্তন করে নতুন পাসওয়ার্ড সেট করে দেবেন।
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => triggerLiveChatHelp()}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 min-h-[40px] text-xs sm:text-sm font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer"
          >
            <MessageCircle className="w-4 h-4" />
            <span>লাইভ চ্যাটে এডমিনকে মেসেজ দিন</span>
          </button>
        </div>
      </div>

      <VideoGuideModal
        isOpen={resetGuideOpen}
        onClose={() => setResetGuideOpen(false)}
        title="পাসওয়ার্ড রিসেট করার গাইড ভিডিও"
        subtitle="অডিওসহ দেখে নিন কীভাবে সহজে পাসওয়ার্ড রিসেট করবেন"
        videoSrc="/downloads/how-to-reset-password.mp4?v=3"
      />
    </section>
  );
}
