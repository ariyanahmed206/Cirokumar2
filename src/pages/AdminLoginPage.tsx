import React, { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import { useStore } from '../context/StoreContext';

interface AdminLoginPageProps {
  navigate: (path: string) => void;
}

export function AdminLoginPage({ navigate }: AdminLoginPageProps) {
  const {
    isBootstrapping,
    isCheckingAuth,
    isCloudSynced,
    hasAdmins,
    currentAdmin,
    setupFirstAdmin,
    loginAdmin,
    showToast,
  } = useStore();
  const isFirstSetup = !hasAdmins;

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (currentAdmin) {
      navigate('/admin');
    }
  }, [currentAdmin, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!username.trim() || !password) {
      setError('অনুগ্রহ করে সকল ক্ষেত্র পূরণ করুন');
      return;
    }

    if (isFirstSetup && password !== confirmPassword) {
      setError('পাসওয়ার্ড মিলছে না');
      return;
    }

    setLoading(true);
    const res = isFirstSetup
      ? await setupFirstAdmin(username, password)
      : await loginAdmin(username, password);
    setLoading(false);

    if (!res.ok) {
      setError(res.error || 'লগইন করতে ত্রুটি হয়েছে');
      return;
    }

    showToast(isFirstSetup ? 'এডমিন অ্যাকাউন্ট তৈরি ও লগইন সফল হয়েছে!' : 'সফলভাবে লগইন হয়েছেন!');
    navigate('/admin');
  };

  if (isBootstrapping || isCheckingAuth) {
    return (
      <section className="py-16 lg:py-24 bg-slate-50">
        <div className="max-w-md mx-auto px-4">
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center space-y-3">
            <div className="w-8 h-8 border-2 border-blue-700 border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-sm text-slate-600">ডাটাবেস যাচাই করা হচ্ছে...</p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="py-16 lg:py-24 bg-slate-50">
      <div className="max-w-md mx-auto px-4">
        <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 space-y-6">
          <div className="space-y-2 text-center">
            <div className="w-11 h-11 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 flex items-center justify-center mx-auto">
              <Lock className="w-5 h-5" />
            </div>
            <h1 className="text-2xl font-bold text-slate-900">
              {isFirstSetup ? 'এডমিন সেটআপ' : 'এডমিন লগইন'}
            </h1>
            <p className="text-sm text-slate-600">
              {isFirstSetup
                ? 'প্রথমবার প্রবেশের জন্য আপনার এডমিন ইউজারনেম ও পাসওয়ার্ড নির্ধারণ করুন।'
                : 'এডমিন ড্যাশবোর্ডে প্রবেশ করতে লগইন করুন।'}
            </p>
          </div>

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {error ? (
              <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
                {error}
              </div>
            ) : null}

            <div>
              <label htmlFor="adm-user" className="block text-sm font-medium text-slate-800 mb-1.5">
                ব্যবহারকারীর নাম
              </label>
              <input
                id="adm-user"
                type="text"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="ইউজারনেম লিখুন"
                className="w-full px-3.5 py-2.5 min-h-[44px] text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="adm-pass" className="block text-sm font-medium text-slate-800 mb-1.5">
                পাসওয়ার্ড
              </label>
              <input
                id="adm-pass"
                type="password"
                autoComplete={isFirstSetup ? 'new-password' : 'current-password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="পাসওয়ার্ড লিখুন"
                className="w-full px-3.5 py-2.5 min-h-[44px] text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
              />
            </div>

            {isFirstSetup ? (
              <div>
                <label htmlFor="adm-pass-confirm" className="block text-sm font-medium text-slate-800 mb-1.5">
                  পাসওয়ার্ড নিশ্চিত করুন
                </label>
                <input
                  id="adm-pass-confirm"
                  type="password"
                  autoComplete="new-password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="পুনরায় পাসওয়ার্ড লিখুন"
                  className="w-full px-3.5 py-2.5 min-h-[44px] text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                />
              </div>
            ) : null}

            <button
              type="submit"
              disabled={loading}
              className="w-full px-4 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 transition-colors cursor-pointer"
            >
              {loading
                ? 'লগইন করছি...'
                : isFirstSetup
                  ? 'অ্যাকাউন্ট তৈরি ও প্রবেশ করুন'
                  : 'লগইন'}
            </button>
          </form>

          <p className="text-xs text-slate-500 text-center leading-relaxed">
            {isCloudSynced
              ? 'এডমিন অ্যাকাউন্ট ও সকল তথ্য নিরাপদে Supabase ক্লাউড ডাটাবেসে সংরক্ষিত থাকে।'
              : 'অফলাইন মোড: ক্লাউড ডাটাবেস সংযুক্ত না থাকায় তথ্য এই ব্রাউজারে সংরক্ষিত হচ্ছে।'}
          </p>
        </div>
      </div>
    </section>
  );
}
