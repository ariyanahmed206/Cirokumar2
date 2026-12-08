import React, { useState } from 'react';
import { Download, Share, PlusSquare, WifiOff, X, Smartphone } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'mobile' | 'footer';
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'header',
  className = '',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  // In header only show when directly installable or on iOS to keep header clean;
  // in mobile menu & footer always allow opening install/instructions.
  if (variant === 'header' && !isInstallable && !isIOS) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuide(true);
    }
  };

  const buttonClasses =
    variant === 'header'
      ? 'inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 hover:border-blue-300'
      : variant === 'mobile'
        ? 'flex w-full items-center justify-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm font-semibold text-blue-700 transition hover:bg-blue-100'
        : 'inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white transition hover:border-blue-500 hover:bg-blue-700';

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
                  <h3 className="text-base font-bold text-slate-900">অ্যাপ ইনস্টল করুন</h3>
                  <p className="text-xs text-slate-500">চিরকুমার সংঘ বাংলাদেশ</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                aria-label="বন্ধ করুন"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="mt-5 space-y-3 text-sm text-slate-700">
                <li className="flex items-start gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-700 text-xs font-bold text-white">
                    ১
                  </span>
                  <span>
                    Safari ব্রাউজারের নিচে{' '}
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                      <Share className="h-3.5 w-3.5 text-blue-700" /> Share
                    </span>{' '}
                    বাটনে ট্যাপ করুন।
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
                    উপরের ডানদিকে <strong className="text-slate-900">Add</strong> বাটনে চাপ দিন।
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="mt-5 space-y-3 text-sm text-slate-700">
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
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-6 w-full rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800"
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
