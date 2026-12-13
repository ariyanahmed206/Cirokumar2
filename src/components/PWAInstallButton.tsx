import React, { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  PlusSquare,
  Share,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'mobile' | 'footer';
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'header',
  className = '',
}) => {
  const {
    isInstallable,
    isInstalled,
    isIOS,
    isAndroid,
    isInAppBrowser,
    iosBrowser,
    install,
  } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  const handleCopySiteUrl = async () => {
    try {
      await navigator.clipboard?.writeText(window.location.href);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2500);
    } catch {
      // ignore clipboard errors
    }
  };

  const androidChromeIntentUrl =
    typeof window !== 'undefined'
      ? `intent://${window.location.host}${window.location.pathname}${window.location.search}#Intent;scheme=https;package=com.android.chrome;end`
      : '#';

  const buttonClasses =
    variant === 'header'
      ? 'inline-flex items-center gap-1 sm:gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold text-blue-700 transition hover:bg-blue-100 hover:border-blue-300 whitespace-nowrap shrink-0 cursor-pointer'
      : variant === 'mobile'
        ? 'flex w-full items-center justify-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm font-semibold text-blue-700 transition hover:bg-blue-100 cursor-pointer'
        : 'inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white transition hover:border-blue-500 hover:bg-blue-700 cursor-pointer';

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={`${buttonClasses} ${className}`}
        aria-label="অ্যাপ ইনস্টল করুন"
      >
        <Download className={variant === 'mobile' ? 'h-4 w-4' : 'h-3.5 w-3.5'} />
        <span>অ্যাপ ইনস্টল</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setShowGuide(false)}
          role="dialog"
          aria-modal="true"
          aria-label="অ্যাপ ইনস্টল করার নির্দেশিকা"
        >
          <div
            className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
                  <Smartphone className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {isIOS ? 'আইফোনে অ্যাপ ইনস্টল করুন' : 'অ্যাপ ইনস্টল করুন'}
                  </h3>
                  <p className="text-xs text-slate-500">চিরকুমার সংঘ বাংলাদেশ</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                aria-label="বন্ধ করুন"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="mt-4 space-y-4">
                <p className="text-xs leading-relaxed text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3">
                  অ্যাপল (iOS) নিরাপত্তার কারণে আইফোনের কোনো ব্রাউজার থেকেই ওয়েবসাইটের বাটনে এক ক্লিকে অটো ইনস্টল অনুমোদন দেয় না — নিচের ৩ সেকেন্ডের ধাপে হোম স্ক্রিনে অ্যাপ সেভ করুন।
                </p>

                {iosBrowser === 'inapp' ? (
                  <div className="space-y-3">
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 leading-relaxed">
                      আপনি এখন ফেসবুক, মেসেঞ্জার বা ইন-অ্যাপ ব্রাউজারে আছেন। এখান থেকে আইফোনে হোম স্ক্রিনে যোগ করা যায় না — প্রথমে <strong>Safari</strong> বা <strong>Chrome</strong>-এ খুলুন।
                    </div>
                    <ol className="space-y-2.5 text-sm text-slate-700">
                      <li className="flex items-start gap-2.5">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-700 text-xs font-bold text-white">
                          ১
                        </span>
                        <span>
                          নিচের বা উপরের <strong>•••</strong> / Safari আইকনে ট্যাপ করে{' '}
                          <strong>Open in Safari</strong> দিন (অথবা নিচের লিংক কপি করুন)।
                        </span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-700 text-xs font-bold text-white">
                          ২
                        </span>
                        <span>
                          ব্রাউজারের{' '}
                          <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                            <Share className="h-3.5 w-3.5 text-blue-700" /> Share
                          </span>{' '}
                          →{' '}
                          <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                            <PlusSquare className="h-3.5 w-3.5 text-blue-700" /> Add to Home Screen
                          </span>{' '}
                          → <strong>Add</strong> চাপুন।
                        </span>
                      </li>
                    </ol>
                    <button
                      type="button"
                      onClick={handleCopySiteUrl}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100 cursor-pointer"
                    >
                      {copiedUrl ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedUrl ? 'লিংক কপি হয়েছে — Safari-তে পেস্ট করুন' : 'ওয়েবসাইট লিংক কপি করুন'}</span>
                    </button>
                  </div>
                ) : iosBrowser === 'chrome' || iosBrowser === 'edge' ? (
                  <ol className="space-y-3 text-sm text-slate-700">
                    <li className="flex items-start gap-3">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-700 text-xs font-bold text-white">
                        ১
                      </span>
                      <span>
                        উপরের ডানদিকে অ্যাড্রেস বারের পাশে{' '}
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                          <Share className="h-3.5 w-3.5 text-blue-700" /> Share
                        </span>{' '}
                        আইকনে ট্যাপ করুন।
                      </span>
                    </li>
                    <li className="flex items-start gap-3">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-700 text-xs font-bold text-white">
                        ২
                      </span>
                      <span>
                        নিচে স্ক্রল করে{' '}
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                          <PlusSquare className="h-3.5 w-3.5 text-blue-700" /> Add to Home Screen
                        </span>{' '}
                        নির্বাচন করুন।
                      </span>
                    </li>
                    <li className="flex items-start gap-3">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-700 text-xs font-bold text-white">
                        ৩
                      </span>
                      <span>
                        উপরের ডানদিকে <strong className="text-slate-900">Add</strong> বাটনে চাপ দিন — অ্যাপটি হোম স্ক্রিনে চলে আসবে।
                      </span>
                    </li>
                  </ol>
                ) : iosBrowser === 'firefox' ? (
                  <ol className="space-y-3 text-sm text-slate-700">
                    <li className="flex items-start gap-3">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-700 text-xs font-bold text-white">
                        ১
                      </span>
                      <span>
                        নিচের ডানদিকে মেনু (<strong>☰</strong>) বা অ্যাড্রেস বারের{' '}
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                          <Share className="h-3.5 w-3.5 text-blue-700" /> Share
                        </span>{' '}
                        আইকনে ট্যাপ করুন।
                      </span>
                    </li>
                    <li className="flex items-start gap-3">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-700 text-xs font-bold text-white">
                        ২
                      </span>
                      <span>
                        নিচে{' '}
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                          <PlusSquare className="h-3.5 w-3.5 text-blue-700" /> Add to Home Screen
                        </span>{' '}
                        → <strong>Add</strong> চাপুন (অপশন না দেখালে Safari-তে খুলুন)।
                      </span>
                    </li>
                  </ol>
                ) : (
                  <ol className="space-y-3 text-sm text-slate-700">
                    <li className="flex items-start gap-3">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-700 text-xs font-bold text-white">
                        ১
                      </span>
                      <span>
                        ব্রাউজারের{' '}
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                          <Share className="h-3.5 w-3.5 text-blue-700" /> Share
                        </span>{' '}
                        বাটনে ট্যাপ করুন (Safari-তে নিচে মাঝখানে থাকে)।
                      </span>
                    </li>
                    <li className="flex items-start gap-3">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-700 text-xs font-bold text-white">
                        ২
                      </span>
                      <span>
                        নিচে স্ক্রল করে{' '}
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                          <PlusSquare className="h-3.5 w-3.5 text-blue-700" /> Add to Home Screen
                        </span>{' '}
                        নির্বাচন করুন।
                      </span>
                    </li>
                    <li className="flex items-start gap-3">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-700 text-xs font-bold text-white">
                        ৩
                      </span>
                      <span>
                        উপরের ডানদিকে <strong className="text-slate-900">Add</strong> বাটনে চাপ দিন — অ্যাপটি হোম স্ক্রিনে চলে আসবে।
                      </span>
                    </li>
                  </ol>
                )}
              </div>
            ) : isAndroid && isInAppBrowser ? (
              <div className="mt-4 space-y-3">
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 leading-relaxed">
                  আপনি এখন ফেসবুক, মেসেঞ্জার বা ইন-অ্যাপ ব্রাউজারে আছেন। সরাসরি Chrome-এ খুললে কোনো আলাদা পার্মিশন ছাড়াই এক ক্লিকে অ্যাপ ইনস্টল হবে।
                </div>
                <a
                  href={androidChromeIntentUrl}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 transition"
                >
                  <ExternalLink className="h-4 w-4" />
                  <span>Chrome ব্রাউজারে খুলুন</span>
                </a>
                <button
                  type="button"
                  onClick={handleCopySiteUrl}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100 cursor-pointer"
                >
                  {copiedUrl ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedUrl ? 'লিংক কপি হয়েছে' : 'ওয়েবসাইট লিংক কপি করুন'}</span>
                </button>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                <p className="text-xs leading-relaxed text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3">
                  এটি কোনো APK ফাইল নয় — তাই ফোনের স্টোরেজ বা Unknown Apps পার্মিশন ছাড়াই ব্রাউজার থেকে সরাসরি ইনস্টল হয়।
                </p>
                <ol className="space-y-3 text-sm text-slate-700">
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-700 text-xs font-bold text-white">
                      ১
                    </span>
                    <span>
                      Chrome বা Edge ব্রাউজারের উপরের মেনু (<strong>⋮</strong>) বা অ্যাড্রেস বারের ইনস্টল আইকনে ক্লিক করুন।
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-700 text-xs font-bold text-white">
                      ২
                    </span>
                    <span>
                      <strong className="text-slate-900">Install app</strong> বা{' '}
                      <strong className="text-slate-900">Add to Home screen</strong> চাপুন।
                    </span>
                  </li>
                </ol>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-6 w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 cursor-pointer"
            >
              বুঝেছি
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-900 shadow-lg"
    >
      <WifiOff className="h-4 w-4 text-amber-700" />
      <span>আপনি বর্তমানে অফলাইনে আছেন — সংরক্ষিত তথ্য দেখানো হচ্ছে</span>
    </div>
  );
};
