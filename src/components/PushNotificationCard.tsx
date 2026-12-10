import { Bell, BellOff, BellRing, CheckCircle2, X } from 'lucide-react';
import { useState } from 'react';
import { usePushNotifications } from '../hooks/usePushNotifications';
import { useStore } from '../context/StoreContext';

interface PushNotificationCardProps {
  compact?: boolean;
  dismissKey?: string;
}

export function PushNotificationCard({
  compact = false,
  dismissKey,
}: PushNotificationCardProps) {
  const { showToast } = useStore();
  const {
    supported,
    permission,
    isSubscribed,
    busy,
    enableNotifications,
    disableNotifications,
  } = usePushNotifications();

  const [dismissed, setDismissed] = useState(() => {
    if (!dismissKey) return false;
    try {
      return localStorage.getItem(dismissKey) === '1';
    } catch {
      return false;
    }
  });

  if (!supported) return null;
  if (compact && (isSubscribed || dismissed || permission === 'denied')) return null;

  const handleEnable = async () => {
    const res = await enableNotifications();
    showToast(res.message, res.ok ? 'success' : 'error');
  };

  const handleDisable = async () => {
    await disableNotifications();
    showToast('পুশ নোটিফিকেশন বন্ধ করা হয়েছে', 'info');
  };

  const handleDismiss = () => {
    setDismissed(true);
    if (dismissKey) {
      try {
        localStorage.setItem(dismissKey, '1');
      } catch {
        // ignore
      }
    }
  };

  if (compact) {
    return (
      <div className="bg-blue-50 border-b border-blue-200/80">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <BellRing className="w-4 h-4 text-blue-700 shrink-0" />
            <p className="text-xs sm:text-sm text-slate-800 truncate">
              <strong className="font-semibold text-blue-900">সরাসরি আপডেট পান:</strong>{' '}
              নতুন নোটিশ, নিউজ ও ইভেন্টের তাৎক্ষণিক ওয়েবসাইট/অ্যাপ নোটিফিকেশন চালু করুন।
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={busy}
              onClick={handleEnable}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap disabled:opacity-60 cursor-pointer"
            >
              {busy ? 'চালু হচ্ছে...' : 'চালু করুন'}
            </button>
            <button
              type="button"
              onClick={handleDismiss}
              aria-label="বন্ধ করুন"
              className="p-1 text-slate-500 hover:text-slate-800 rounded cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`rounded-xl border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
        isSubscribed
          ? 'border-emerald-200 bg-emerald-50/60'
          : permission === 'denied'
            ? 'border-amber-200 bg-amber-50/70'
            : 'border-blue-200 bg-blue-50/60'
      }`}
    >
      <div className="flex items-start gap-3">
        <div
          className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
            isSubscribed
              ? 'bg-emerald-100 text-emerald-700'
              : permission === 'denied'
                ? 'bg-amber-100 text-amber-700'
                : 'bg-blue-100 text-blue-700'
          }`}
        >
          {isSubscribed ? (
            <CheckCircle2 className="w-5 h-5" />
          ) : permission === 'denied' ? (
            <BellOff className="w-5 h-5" />
          ) : (
            <Bell className="w-5 h-5" />
          )}
        </div>
        <div className="space-y-0.5">
          <h2 className="text-sm sm:text-base font-bold text-slate-900">
            {isSubscribed
              ? 'ওয়েবসাইট ও অ্যাপ নোটিফিকেশন চালু আছে'
              : permission === 'denied'
                ? 'ব্রাউজার থেকে নোটিফিকেশন ব্লক করা আছে'
                : 'ওয়েবসাইট ও অ্যাপ পুশ নোটিফিকেশন চালু করুন'}
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            {isSubscribed
              ? 'সংগঠনের নতুন নোটিশ, নিউজ, ইভেন্ট বা ভোট প্রকাশ হলেই আপনি তাৎক্ষণিক নোটিফিকেশন পাবেন।'
              : permission === 'denied'
                ? 'নোটিফিকেশন পেতে আপনার ব্রাউজারের অ্যাড্রেস বার বা সাইট সেটিংস থেকে Notification অনুমতি Allow করুন।'
                : 'অ্যাপ ইনস্টল করা না থাকলেও সরাসরি ব্রাউজার/ওয়েবসাইট এবং ইনস্টল করা অ্যাপ—উভয় মাধ্যমেই তাৎক্ষণিক অ্যালার্ট পাবেন।'}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
        {isSubscribed ? (
          <button
            type="button"
            disabled={busy}
            onClick={handleDisable}
            className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <BellOff className="w-3.5 h-3.5" />
            <span>{busy ? 'অপেক্ষা করুন...' : 'বন্ধ করুন'}</span>
          </button>
        ) : permission !== 'denied' ? (
          <button
            type="button"
            disabled={busy}
            onClick={handleEnable}
            className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <BellRing className="w-3.5 h-3.5" />
            <span>{busy ? 'চালু হচ্ছে...' : 'নোটিফিকেশন চালু করুন'}</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}
