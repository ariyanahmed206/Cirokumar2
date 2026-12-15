import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  LogIn,
  Mail,
  MessageCircle,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { ASSETS } from '../data/seed';
import { ResilientImage } from '../components/ResilientImage';
import { getInitials } from '../utils/bengali';

interface MemberLoginPageProps {
  navigate: (path: string) => void;
}

type PageMode = 'login' | 'reset';
type ResetStep = 'request' | 'verify';

export function MemberLoginPage({ navigate }: MemberLoginPageProps) {
  const {
    state,
    currentMemberAuth,
    isCheckingMemberAuth,
    loginMember,
    logoutMember,
    requestMemberPinReset,
    verifyMemberPinReset,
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

  // Forgot password PIN flow
  const [resetStep, setResetStep] = useState<ResetStep>('request');
  const [resetMemberNo, setResetMemberNo] = useState('');
  const [pin, setPin] = useState('');
  const [maskedEmail, setMaskedEmail] = useState('');
  const [needsAdminHelp, setNeedsAdminHelp] = useState(false);

  useEffect(() => {
    setError('');
  }, [mode, resetStep]);

  useEffect(() => {
    try {
      const qNo = new URLSearchParams(window.location.search || '').get('memberNo');
      if (qNo && qNo.trim()) {
        setMemberNo(qNo.trim());
        setResetMemberNo(qNo.trim());
      }
    } catch {
      // ignore invalid query
    }
  }, []);

  const triggerLiveChatHelp = (numHint?: string) => {
    const cleanNo = (numHint || resetMemberNo || memberNo).trim();
    openLiveChat({
      draft: cleanNo
        ? `আসসালামু আলাইকুম এডমিন, আমার সদস্য নম্বর ${cleanNo}। আমার ইমেইল পরিবর্তন / পাসওয়ার্ড রিসেট করে দিতে সাহায্য করুন।`
        : 'আসসালামু আলাইকুম এডমিন, আমার সদস্য অ্যাকাউন্টের ইমেইল পরিবর্তন ও নতুন পাসওয়ার্ড সেট করতে সাহায্য করুন।',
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
            {currentMemberAuth.photoVisible && currentMemberAuth.photoUrl ? (
              <ResilientImage
                src={currentMemberAuth.photoUrl}
                alt={currentMemberAuth.name}
                className="w-16 h-16 rounded-full object-cover border-2 border-blue-200 mx-auto"
              />
            ) : (
              <div className="w-16 h-16 rounded-full bg-blue-100 text-blue-700 font-bold text-xl flex items-center justify-center mx-auto">
                {getInitials(currentMemberAuth.name)}
              </div>
            )}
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
      showToast('সফলভাবে সদস্য ড্যাশবোর্ডে লগইন হয়েছে');
      navigate('/member/dashboard');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessBanner('');
    setNeedsAdminHelp(false);
    const targetNo = resetMemberNo.trim();
    if (!targetNo) {
      setError('অনুগ্রহ করে আপনার সদস্য নম্বর লিখুন');
      return;
    }
    setSubmitting(true);
    try {
      const res = await requestMemberPinReset(targetNo);
      if (!res.ok) {
        setError(res.error || 'ইমেইলে পিন পাঠানো যায়নি');
        if (res.noEmail || res.emailUnconfigured) {
          setNeedsAdminHelp(true);
        }
        return;
      }
      setMaskedEmail(res.maskedEmail || '');
      if (res.memberNo) setResetMemberNo(res.memberNo);
      setPin('');
      setResetStep('verify');
      showToast('আপনার ইমেইলে ৬ সংখ্যার পিন পাঠানো হয়েছে');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await verifyMemberPinReset(resetMemberNo.trim(), pin.trim());
      if (!res.ok) {
        setError(res.error || 'পিন যাচাই করা যায়নি');
        return;
      }
      setSuccessBanner(
        `আপনার নতুন পাসওয়ার্ড ${res.maskedEmail || maskedEmail} ইমেইলে পাঠানো হয়েছে! ইমেইল দেখে নতুন পাসওয়ার্ড দিয়ে লগইন করুন।`,
      );
      if (res.memberNo) setMemberNo(res.memberNo);
      setPassword('');
      setResetStep('request');
      setMode('login');
      showToast('নতুন পাসওয়ার্ড ইমেইলে পাঠানো হয়েছে');
    } finally {
      setSubmitting(false);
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

          {/* Mode Tabs */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-slate-100 border border-slate-200">
            <button
              type="button"
              onClick={() => setMode('login')}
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
                if (memberNo.trim() && !resetMemberNo.trim()) {
                  setResetMemberNo(memberNo.trim());
                }
                setMode('reset');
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
              {needsAdminHelp ? (
                <button
                  type="button"
                  onClick={() => triggerLiveChatHelp(resetMemberNo)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 cursor-pointer"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>লাইভ চ্যাটে এডমিনকে জানান</span>
                </button>
              ) : null}
            </div>
          ) : null}

          {mode === 'login' ? (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="mem-login-no"
                  className="block text-sm font-medium text-slate-800 mb-1.5"
                >
                  সদস্য নম্বর
                </label>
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
                      if (memberNo.trim()) setResetMemberNo(memberNo.trim());
                      setResetStep('request');
                      setMode('reset');
                    }}
                    className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    পাসওয়ার্ড ভুলে গেছেন?
                  </button>
                </div>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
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
          ) : resetStep === 'request' ? (
            <form onSubmit={handleRequestPin} className="space-y-4">
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700 leading-relaxed">
                আপনার সদস্য নম্বর দিলে আপনার নিবন্ধিত ইমেইলে একটি ৬ সংখ্যার পিন পাঠানো হবে। পিন যাচাই করার পর ইমেইলে আপনার নতুন পাসওয়ার্ড যাবে।
              </div>
              <div>
                <label
                  htmlFor="mem-reset-no"
                  className="block text-sm font-medium text-slate-800 mb-1.5"
                >
                  সদস্য নম্বর
                </label>
                <input
                  id="mem-reset-no"
                  type="text"
                  required
                  value={resetMemberNo}
                  onChange={(e) => setResetMemberNo(e.target.value)}
                  placeholder="যেমন: CKS-101 বা ১০১"
                  className="w-full px-3.5 py-2.5 min-h-[44px] text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
              >
                <Mail className="w-4 h-4" />
                <span>{submitting ? 'ইমেইলে পিন পাঠানো হচ্ছে...' : 'ইমেইলে পিন পাঠান'}</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyPin} className="space-y-4">
              <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-900 leading-relaxed">
                আপনার নিবন্ধিত ইমেইল{' '}
                <span className="font-bold">{maskedEmail || 'প্রদত্ত ঠিকানায়'}</span>-এ একটি ৬
                সংখ্যার পিন পাঠানো হয়েছে। নিচে পিনটি লিখুন — পিন সঠিক হলে আপনার ইমেইলে নতুন পাসওয়ার্ড পাঠানো হবে।
              </div>
              <div>
                <label
                  htmlFor="mem-reset-pin"
                  className="block text-sm font-medium text-slate-800 mb-1.5"
                >
                  ৬ সংখ্যার পিন
                </label>
                <input
                  id="mem-reset-pin"
                  type="text"
                  inputMode="numeric"
                  required
                  maxLength={8}
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  placeholder="ইমেইলে প্রাপ্ত ৬ সংখ্যার পিন"
                  className="w-full px-3.5 py-2.5 min-h-[44px] text-sm tracking-widest font-semibold text-center border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none tabular-nums"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
              >
                {submitting ? 'যাচাই হচ্ছে...' : 'পিন যাচাই করে নতুন পাসওয়ার্ড নিন'}
              </button>
              <div className="flex items-center justify-between text-xs pt-1">
                <button
                  type="button"
                  onClick={() => setResetStep('request')}
                  className="text-slate-600 hover:text-slate-900 hover:underline cursor-pointer"
                >
                  আবার পিন পাঠান
                </button>
                <button
                  type="button"
                  onClick={() => setMode('login')}
                  className="text-blue-700 font-semibold hover:underline cursor-pointer"
                >
                  লগইনে ফিরুন
                </button>
              </div>
            </form>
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
    </section>
  );
}
