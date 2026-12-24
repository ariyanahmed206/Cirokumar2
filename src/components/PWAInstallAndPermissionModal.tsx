import React, { useCallback, useEffect, useState } from 'react';
import {
  BellRing,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Lock,
  Mic,
  PhoneCall,
  PlusSquare,
  Share,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { usePushNotifications } from '../hooks/usePushNotifications';

const DAILY_INSTALL_NOTICE_DATE_KEY = 'cksb_pwa_daily_install_notice_date_v1';
const PWA_PERM_COMPLETED_KEY = 'cksb_pwa_perm_completed_v1';
const PWA_PERM_DISMISSED_DATE_KEY = 'cksb_pwa_perm_dismissed_date_v1';
const MIC_GRANTED_STORAGE_KEY = 'cksb_mic_permission_granted_v1';

function getTodayLocalDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches ||
    window.matchMedia('(display-mode: window-controls-overlay)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true ||
    document.referrer.startsWith('android-app://')
  );
}

async function requestMicForPermissionWarmup(): Promise<{ granted: boolean; denied: boolean }> {
  try {
    if (typeof window !== 'undefined' && typeof window.focus === 'function') {
      window.focus();
    }
    await new Promise<void>((resolve) => {
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => resolve());
      } else {
        setTimeout(resolve, 16);
      }
    });
  } catch {
    // ignore focus errors
  }

  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return { granted: false, denied: false };
  }

  let stream: MediaStream | null = null;
  let errorName = '';
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
  } catch (err) {
    errorName = err instanceof DOMException ? err.name : 'NotAllowedError';
  }

  if (stream) {
    for (const track of stream.getTracks()) {
      try {
        track.stop();
      } catch {
        // ignore stop errors
      }
    }
    try {
      localStorage.setItem(MIC_GRANTED_STORAGE_KEY, '1');
    } catch {
      // ignore storage errors
    }
    window.dispatchEvent(new CustomEvent('cksb:mic-permission-updated'));
    return { granted: true, denied: false };
  }

  return {
    granted: false,
    denied: errorName === 'NotAllowedError' || errorName === 'PermissionDeniedError',
  };
}

interface PWAInstallAndPermissionModalProps {
  currentPath: string;
}

export const PWAInstallAndPermissionModal: React.FC<PWAInstallAndPermissionModalProps> = ({
  currentPath,
}) => {
  const { showToast } = useStore();
  const {
    isInstallable,
    isInstalled,
    isIOS,
    isAndroid,
    isInAppBrowser,
    iosBrowser,
    install,
  } = usePWAInstall();
  const {
    supported: notifSupported,
    permission: notifPermission,
    isSubscribed: notifSubscribed,
    enableNotifications,
  } = usePushNotifications();

  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [installBusy, setInstallBusy] = useState(false);
  const [showManualGuide, setShowManualGuide] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const [permModalOpen, setPermModalOpen] = useState(false);
  const [permBusy, setPermBusy] = useState(false);
  const [micState, setMicState] = useState<'granted' | 'denied' | 'prompt' | 'unsupported'>(() => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return 'unsupported';
    }
    try {
      if (localStorage.getItem(MIC_GRANTED_STORAGE_KEY) === '1') {
        return 'granted';
      }
    } catch {
      // ignore
    }
    return 'prompt';
  });
  const [micBlockedHint, setMicBlockedHint] = useState(false);

  // Sync live microphone permission state cleanly
  useEffect(() => {
    let cancelled = false;
    let statusObj: PermissionStatus | null = null;

    const checkMic = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        if (!cancelled) setMicState('unsupported');
        return;
      }
      if (!navigator.permissions?.query) {
        try {
          if (localStorage.getItem(MIC_GRANTED_STORAGE_KEY) === '1' && !cancelled) {
            setMicState('granted');
          }
        } catch {
          // ignore
        }
        return;
      }
      try {
        const res = await navigator.permissions.query({ name: 'microphone' as PermissionName });
        if (cancelled) return;
        statusObj = res;
        setMicState(res.state);
        if (res.state === 'granted') {
          try {
            localStorage.setItem(MIC_GRANTED_STORAGE_KEY, '1');
          } catch {
            // ignore
          }
        }
        res.onchange = () => {
          if (cancelled) return;
          setMicState(res.state);
          if (res.state === 'granted') {
            try {
              localStorage.setItem(MIC_GRANTED_STORAGE_KEY, '1');
            } catch {
              // ignore
            }
          }
        };
      } catch {
        // browsers without microphone permission query support keep default state
      }
    };

    void checkMic();
    const onMicUpdated = () => {
      if (!cancelled) {
        setMicState('granted');
        setMicBlockedHint(false);
      }
    };
    window.addEventListener('cksb:mic-permission-updated', onMicUpdated);
    return () => {
      cancelled = true;
      if (statusObj) statusObj.onchange = null;
      window.removeEventListener('cksb:mic-permission-updated', onMicUpdated);
    };
  }, []);

  // 1. Browser visitors ONLY: show PWA install notice strictly ONCE per day
  useEffect(() => {
    if (isInstalled || isStandaloneMode() || currentPath.startsWith('/admin')) {
      setInstallModalOpen(false);
      return;
    }

    const todayKey = getTodayLocalDateKey();
    try {
      if (localStorage.getItem(DAILY_INSTALL_NOTICE_DATE_KEY) === todayKey) {
        return;
      }
    } catch {
      return;
    }

    // Delay briefly so getInstalledRelatedApps() & beforeinstallprompt settle cleanly
    const timer = window.setTimeout(() => {
      if (isStandaloneMode()) return;
      try {
        if (localStorage.getItem(DAILY_INSTALL_NOTICE_DATE_KEY) === todayKey) {
          return;
        }
        localStorage.setItem(DAILY_INSTALL_NOTICE_DATE_KEY, todayKey);
      } catch {
        // ignore storage failures
      }
      setShowManualGuide(false);
      setInstallModalOpen(true);
    }, 1100);

    return () => window.clearTimeout(timer);
  }, [isInstalled, currentPath]);

  // 2. Installed PWA users ONLY: request Call & Notification permissions cleanly on open
  useEffect(() => {
    const runningInPwa = isStandaloneMode();
    if (!runningInPwa || currentPath.startsWith('/admin')) {
      return;
    }

    try {
      if (localStorage.getItem(PWA_PERM_COMPLETED_KEY) === '1') {
        return;
      }
      const todayKey = getTodayLocalDateKey();
      if (localStorage.getItem(PWA_PERM_DISMISSED_DATE_KEY) === todayKey) {
        return;
      }
    } catch {
      // ignore storage read errors
    }

    const timer = window.setTimeout(async () => {
      let currentMic: 'granted' | 'denied' | 'prompt' | 'unsupported' = micState;
      if (navigator.permissions?.query) {
        try {
          const res = await navigator.permissions.query({ name: 'microphone' as PermissionName });
          currentMic = res.state;
          setMicState(res.state);
        } catch {
          // keep currentMic
        }
      }
      const currentNotifGranted =
        !notifSupported || notifPermission === 'granted' || notifSubscribed;
      const currentMicGranted = currentMic === 'granted' || currentMic === 'unsupported';

      if (currentNotifGranted && currentMicGranted) {
        try {
          localStorage.setItem(PWA_PERM_COMPLETED_KEY, '1');
        } catch {
          // ignore
        }
        return;
      }

      setPermModalOpen(true);
    }, 750);

    return () => window.clearTimeout(timer);
  }, [isInstalled, currentPath, micState, notifPermission, notifSubscribed, notifSupported]);

  const handleInstallNow = async () => {
    if (isInstallable) {
      setInstallBusy(true);
      try {
        const accepted = await install();
        if (accepted) {
          setInstallModalOpen(false);
          showToast('অ্যাপ ইনস্টল শুরু হয়েছে — হোম স্ক্রিন থেকে ওপেন করুন');
        }
      } finally {
        setInstallBusy(false);
      }
      return;
    }
    setShowManualGuide(true);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard?.writeText(window.location.href);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleGrantAllPermissions = useCallback(async () => {
    if (permBusy) return;
    setPermBusy(true);
    setMicBlockedHint(false);
    try {
      let nextNotifOk = !notifSupported || notifPermission === 'granted' || notifSubscribed;
      if (notifSupported && !nextNotifOk) {
        try {
          const permRes = await window.Notification.requestPermission();
          nextNotifOk = permRes === 'granted';
        } catch {
          nextNotifOk = false;
        }
      }

      let nextMicOk = micState === 'granted' || micState === 'unsupported';
      if (!nextMicOk) {
        const micRes = await requestMicForPermissionWarmup();
        nextMicOk = micRes.granted;
        if (micRes.granted) {
          setMicState('granted');
        } else if (micRes.denied) {
          setMicState('denied');
          setMicBlockedHint(true);
        }
      }

      // Sync Web Push subscription to backend cleanly after native prompts finish
      if (notifSupported && nextNotifOk && !notifSubscribed) {
        const pushRes = await enableNotifications();
        nextNotifOk = pushRes.ok || window.Notification?.permission === 'granted';
      }

      if (nextNotifOk && nextMicOk) {
        try {
          localStorage.setItem(PWA_PERM_COMPLETED_KEY, '1');
        } catch {
          // ignore
        }
        setPermModalOpen(false);
        showToast('কল ও নোটিফিকেশন অনুমতি সফলভাবে চালু হয়েছে!');
      } else if (nextNotifOk && !nextMicOk) {
        showToast(
          'নোটিফিকেশন চালু হয়েছে — কলের জন্য মাইক্রোফোন Allow দিন',
          'info',
        );
      } else if (!nextNotifOk && nextMicOk) {
        showToast(
          'কলের অনুমতি চালু হয়েছে — নোটিফিকেশন Allow দিন',
          'info',
        );
      } else {
        showToast('অনুগ্রহ করে পপআপে Allow চাপুন', 'error');
      }
    } finally {
      setPermBusy(false);
    }
  }, [
    permBusy,
    notifSupported,
    notifPermission,
    notifSubscribed,
    enableNotifications,
    micState,
    showToast,
  ]);

  const handleDismissPermissionsForToday = () => {
    setPermModalOpen(false);
    try {
      localStorage.setItem(PWA_PERM_DISMISSED_DATE_KEY, getTodayLocalDateKey());
    } catch {
      // ignore
    }
  };

  const androidChromeIntentUrl =
    typeof window !== 'undefined'
      ? `intent://${window.location.host}${window.location.pathname}${window.location.search}#Intent;scheme=https;package=com.android.chrome;end`
      : '#';

  const notifGrantedNow = !notifSupported || notifPermission === 'granted' || notifSubscribed;
  const micGrantedNow = micState === 'granted' || micState === 'unsupported';

  return (
    <>
      {/* 1. Daily Once-Per-Day Browser PWA Install Notice */}
      {installModalOpen && !isInstalled ? (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 p-3 sm:p-4 backdrop-blur-xs no-print"
          role="dialog"
          aria-modal="true"
          aria-label="অ্যাপ ইনস্টল নোটিশ"
          onClick={() => setInstallModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 text-slate-900 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt="চিরকুমার সংঘ বাংলাদেশ অ্যাপ"
                  className="w-12 h-12 rounded-xl border border-slate-200 object-cover shrink-0 shadow-xs"
                />
                <div>
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200/80 mb-1">
                    <Smartphone className="w-3 h-3" />
                    অফিশিয়াল অ্যাপ
                  </span>
                  <h2 className="text-base sm:text-lg font-bold text-slate-900 leading-snug">
                    চিরকুমার সংঘ অ্যাপ ইনস্টল করুন
                  </h2>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInstallModalOpen(false)}
                aria-label="বন্ধ করুন"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!showManualGuide ? (
              <>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  অ্যাপ হিসেবে ইনস্টল করলে লাইভ নোটিফিকেশন ও সব পেজ ব্রাউজারের চেয়ে বহুগুণ দ্রুত খুলবে এবং কম ডেটায় চলবে।
                </p>

                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-emerald-900">
                  <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  <span>
                    ব্রাউজার থেকেই সরাসরি ১ ক্লিকে ইনস্টল হবে — কোনো আলাদা APK বা ঝুঁকি নেই, আপনার তথ্য সম্পূর্ণ সুরক্ষিত থাকবে।
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={installBusy}
                    onClick={() => void handleInstallNow()}
                    className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-3 min-h-[46px] text-sm font-bold text-white shadow-sm hover:bg-blue-800 active:scale-[0.99] transition disabled:opacity-60 cursor-pointer"
                  >
                    <Download className="w-4 h-4 shrink-0" />
                    <span>{installBusy ? 'ইনস্টল শুরু হচ্ছে...' : 'এখনই ইনস্টল করুন'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setInstallModalOpen(false)}
                    className="inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    পরে করব
                  </button>
                </div>
              </>
            ) : isIOS ? (
              <div className="space-y-3">
                <p className="text-xs leading-relaxed text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3">
                  আইফোনে ইনস্টল করতে নিচের সহজ ২টি ধাপ অনুসরণ করুন:
                </p>
                {iosBrowser === 'inapp' ? (
                  <div className="space-y-2.5">
                    <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                      ইন-অ্যাপ ব্রাউজারের বদলে <strong>Safari</strong>-তে খুলুন, তারপর Share → Add to Home Screen চাপুন।
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleCopyUrl()}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 cursor-pointer"
                    >
                      {copiedUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedUrl ? 'লিংক কপি হয়েছে' : 'ওয়েবসাইট লিংক কপি করুন'}</span>
                    </button>
                  </div>
                ) : (
                  <ol className="space-y-2 text-xs sm:text-sm text-slate-700">
                    <li className="flex items-start gap-2.5">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-700 text-[11px] font-bold text-white">
                        ১
                      </span>
                      <span>
                        ব্রাউজারের{' '}
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                          <Share className="h-3.5 w-3.5 text-blue-700" /> Share
                        </span>{' '}
                        আইকনে ট্যাপ করুন।
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-700 text-[11px] font-bold text-white">
                        ২
                      </span>
                      <span>
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                          <PlusSquare className="h-3.5 w-3.5 text-blue-700" /> Add to Home Screen
                        </span>{' '}
                        → <strong>Add</strong> চাপুন।
                      </span>
                    </li>
                  </ol>
                )}
                <button
                  type="button"
                  onClick={() => setInstallModalOpen(false)}
                  className="w-full rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 cursor-pointer"
                >
                  বুঝেছি
                </button>
              </div>
            ) : isAndroid && isInAppBrowser ? (
              <div className="space-y-3">
                <p className="text-xs leading-relaxed text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-3">
                  আপনি মেসেঞ্জার/ফেসবুকের ভেতরের ব্রাউজারে আছেন। সরাসরি Chrome-এ খুললেই ১ ক্লিকে অ্যাপ ইনস্টল হবে।
                </p>
                <a
                  href={androidChromeIntentUrl}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-3 text-sm font-bold text-white hover:bg-blue-800 transition"
                >
                  <ExternalLink className="h-4 w-4" />
                  <span>Chrome ব্রাউজারে খুলুন</span>
                </a>
                <button
                  type="button"
                  onClick={() => setInstallModalOpen(false)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  বন্ধ করুন
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <ol className="space-y-2 text-xs sm:text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                  <li>
                    ১. ব্রাউজারের উপরের মেনু (<strong>⋮</strong>) বা অ্যাড্রেস বারের ইনস্টল আইকনে ট্যাপ করুন।
                  </li>
                  <li>
                    ২. <strong>Install app</strong> বা <strong>Add to Home screen</strong> চাপুন।
                  </li>
                </ol>
                <button
                  type="button"
                  onClick={() => setInstallModalOpen(false)}
                  className="w-full rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 cursor-pointer"
                >
                  বুঝেছি
                </button>
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* 2. Installed PWA First-Open Permission Onboarding (Call & Notification + Security Guarantee) */}
      {permModalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/65 p-3 sm:p-4 backdrop-blur-xs no-print"
          role="dialog"
          aria-modal="true"
          aria-label="অ্যাপ কল ও নোটিফিকেশন অনুমতি"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 text-slate-900 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-700 shrink-0">
                  <ShieldCheck className="w-6 h-6" />
                </div>
                <div>
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200 mb-1">
                    <Lock className="w-3 h-3" />
                    তথ্য সম্পূর্ণ সুরক্ষিত
                  </span>
                  <h2 className="text-base sm:text-lg font-bold text-slate-900 leading-snug">
                    কল ও নোটিফিকেশন অনুমতি দিন
                  </h2>
                </div>
              </div>
              <button
                type="button"
                onClick={handleDismissPermissionsForToday}
                aria-label="পরে অনুমতি দেব"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50/75 px-3.5 py-2.5 text-xs leading-relaxed text-emerald-950">
              <strong>আপনার তথ্য সম্পূর্ণ সুরক্ষিত থাকবে।</strong> কেবল ভয়েস মেসেজ রেকর্ড করার সময় মাইক্রোফোন এবং নতুন মেসেজ ও জরুরি নোটিশের অ্যালার্ট পাঠাতে নোটিফিকেশন অনুমতি প্রয়োজন।
            </div>

            <div className="space-y-2.5">
              {/* Call / Microphone Permission Status */}
              <div
                className={`rounded-xl border p-3 flex items-center justify-between gap-3 ${
                  micGrantedNow
                    ? 'border-emerald-200 bg-emerald-50/50'
                    : 'border-slate-200 bg-slate-50/70'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                      micGrantedNow
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-blue-100 text-blue-700'
                    }`}
                  >
                    <PhoneCall className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-bold text-slate-900">
                      মাইক্রোফোন অনুমতি (ভয়েস মেসেজ)
                    </p>
                    <p className="text-[11px] text-slate-600 leading-snug">
                      শুধুমাত্র ভয়েস মেসেজ রেকর্ডের সময় ব্যবহৃত হয়, অন্য সময় বন্ধ থাকে।
                    </p>
                  </div>
                </div>
                {micGrantedNow ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 shrink-0">
                    <CheckCircle2 className="w-4 h-4" />
                    চালু
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 shrink-0">
                    <Mic className="w-3.5 h-3.5" />
                    বাকি
                  </span>
                )}
              </div>

              {/* Notification Permission Status */}
              <div
                className={`rounded-xl border p-3 flex items-center justify-between gap-3 ${
                  notifGrantedNow
                    ? 'border-emerald-200 bg-emerald-50/50'
                    : 'border-slate-200 bg-slate-50/70'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                      notifGrantedNow
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-blue-100 text-blue-700'
                    }`}
                  >
                    <BellRing className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-bold text-slate-900">
                      নোটিফিকেশন অনুমতি
                    </p>
                    <p className="text-[11px] text-slate-600 leading-snug">
                      ইনকামিং কল, ইনবক্স মেসেজ ও নতুন নোটিশের রিয়েল-টাইম অ্যালার্ট।
                    </p>
                  </div>
                </div>
                {notifGrantedNow ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 shrink-0">
                    <CheckCircle2 className="w-4 h-4" />
                    চালু
                  </span>
                ) : (
                  <span className="text-[11px] font-semibold text-amber-700 shrink-0">বাকি</span>
                )}
              </div>
            </div>

            {micBlockedHint ? (
              <p className="text-[11px] leading-relaxed text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                স্ক্রিনে মেসেঞ্জার চ্যাট হেড বা ফ্লোটিং বাবল থাকলে অ্যান্ড্রয়েড মাইক্রোফোন Allow আটকে দেয় — বাবলটি সরিয়ে আবার বাটনে ট্যাপ করুন বা ব্রাউজার সেটিংস থেকে Allow দিন।
              </p>
            ) : null}

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                disabled={permBusy}
                onClick={() => void handleGrantAllPermissions()}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-3 min-h-[46px] text-sm font-bold text-white shadow-sm hover:bg-blue-800 active:scale-[0.99] transition disabled:opacity-60 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>{permBusy ? 'অনুমতি নেওয়া হচ্ছে...' : 'অনুমতি দিন (চালু করুন)'}</span>
              </button>
              <button
                type="button"
                onClick={handleDismissPermissionsForToday}
                className="inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                পরে করব
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
};
