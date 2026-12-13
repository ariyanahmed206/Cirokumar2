import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowUp, Bell, CheckCircle2, Download, Menu, X, AlertCircle, Info } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { ASSETS } from '../data/seed';
import { toBnDigits } from '../utils/bengali';
import { ResilientImage } from './ResilientImage';
import { OfflineIndicator, PWAInstallButton } from './PWAInstallButton';
import { LiveChatWidget } from './LiveChatWidget';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { preloadRoute } from '../App';

interface LayoutProps {
  currentPath: string;
  navigate: (path: string) => void;
  onGoBack?: () => void;
  children: React.ReactNode;
}

const PRIMARY_NAV = [
  { label: 'হোম', path: '/' },
  { label: 'সদস্য', path: '/members' },
  { label: 'কমিটি', path: '/committees' },
  { label: 'ইভেন্ট', path: '/events' },
  { label: 'নোটিশ', path: '/notices' },
  { label: 'নিউজ', path: '/news' },
  { label: 'ভোট', path: '/polls' },
];

const ALL_NAV_MOBILE = [
  { label: 'হোম', path: '/' },
  { label: 'নিউজ', path: '/news' },
  { label: 'সদস্য প্রোফাইল', path: '/members' },
  { label: 'ভোট ও মতামত', path: '/polls' },
  { label: 'বায়োডাটা জমা দিন', path: '/biodata' },
  { label: 'কমিটি', path: '/committees' },
  { label: 'ইভেন্ট', path: '/events' },
  { label: 'নোটিশ বোর্ড', path: '/notices' },
  { label: 'বিজ্ঞপ্তি', path: '/notifications' },
  { label: 'ডোনেট', path: '/donate' },
  { label: 'যোগাযোগ', path: '/contact' },
  { label: 'এডমিন প্যানেল', path: '/admin' },
];

export function Layout({ currentPath, navigate, onGoBack, children }: LayoutProps) {
  const { state, currentAdmin, toasts, dismissToast } = useStore();
  const { isIOS } = usePWAInstall();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [showScrollTop, setShowScrollTop] = useState(false);

  const showDirectAppDownload =
    Boolean(state.settings.appDownloadUrl) &&
    (!isIOS || !/\.apk(\?|$)/i.test(state.settings.appDownloadUrl));

  const unreadCount = useMemo(
    () => state.notifications.filter((n) => !n.read).length,
    [state.notifications],
  );

  useEffect(() => {
    setMobileOpen(false);
  }, [currentPath]);

  useEffect(() => {
    const onScroll = () => {
      setShowScrollTop(window.scrollY > 360);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const isActive = (path: string) => {
    if (path === '/') return currentPath === '/';
    if (path === '/members') return currentPath === '/members' || currentPath.startsWith('/member/');
    if (path === '/committees') return currentPath === '/committees' || currentPath.startsWith('/committee/');
    return currentPath === path || currentPath.startsWith(`${path}/`);
  };

  const handleLinkClick = (e: React.MouseEvent, path: string) => {
    e.preventDefault();
    navigate(path);
  };

  return (
    <div className="min-h-screen flex flex-col bg-white text-slate-900">
      {/* Strict 1-row, 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-slate-200 no-print">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-6 lg:gap-8">
          {/* Zone 1: Brand wordmark (single link element) */}
          <a
            href="/"
            onClick={(e) => handleLinkClick(e, '/')}
            className="flex items-center gap-1.5 sm:gap-2.5 text-[14px] sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-700 rounded"
          >
            <ResilientImage
              src={state.settings.logoUrl || ASSETS.crest}
              fallbackSrc={ASSETS.crest}
              alt="চিরকুমার সংঘ বাংলাদেশ লোগো"
              priority
              className="w-7 h-7 sm:w-8 sm:h-8 rounded object-contain bg-white"
            />
            <span>চিরকুমার সংঘ বাংলাদেশ</span>
          </a>

          {/* Zone 2: concise single-line nav links */}
          <nav aria-label="প্রধান মেনু" className="hidden md:flex items-center gap-5 lg:gap-7 text-sm font-medium">
            {PRIMARY_NAV.map((item) => {
              const active = isActive(item.path);
              return (
                <a
                  key={item.path}
                  href={item.path}
                  onMouseEnter={() => preloadRoute(item.path)}
                  onFocus={() => preloadRoute(item.path)}
                  onTouchStart={() => preloadRoute(item.path)}
                  onClick={(e) => handleLinkClick(e, item.path)}
                  className={`py-1 transition-colors duration-150 whitespace-nowrap shrink-0 border-b-2 ${
                    active
                      ? 'text-blue-700 border-blue-700 font-semibold'
                      : 'text-slate-600 border-transparent hover:text-slate-900 hover:border-slate-300'
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
          </nav>

          {/* Zone 3: PWA install (hidden automatically if installed) + desktop bell + primary action + mobile menu */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <PWAInstallButton variant="header" className="min-h-[36px] sm:min-h-[40px]" />
            <button
              type="button"
              onMouseEnter={() => preloadRoute('/notifications')}
              onClick={() => navigate('/notifications')}
              aria-label="বিজ্ঞপ্তি"
              title="বিজ্ঞপ্তি"
              className="hidden sm:inline-flex relative items-center justify-center w-10 h-10 rounded-lg text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 ? (
                <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {unreadCount > 9 ? '৯+' : toBnDigits(unreadCount)}
                </span>
              ) : null}
            </button>
            <button
              type="button"
              onMouseEnter={() => preloadRoute('/biodata')}
              onClick={() => navigate('/biodata')}
              className="hidden sm:inline-flex items-center justify-center px-4 py-2 min-h-[40px] text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 active:scale-[0.99] transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer"
            >
              যোগ দিন
            </button>
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-label={mobileOpen ? 'মেনু বন্ধ করুন' : 'মেনু খুলুন'}
              aria-expanded={mobileOpen}
              className="md:hidden inline-flex items-center justify-center w-10 h-10 sm:w-11 sm:h-11 rounded-lg text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile navigation drawer */}
        {mobileOpen ? (
          <nav
            aria-label="মোবাইল মেনু"
            className="md:hidden border-t border-slate-200 bg-white px-4 py-3 space-y-1 max-h-[80vh] overflow-y-auto"
          >
            {ALL_NAV_MOBILE.map((item) => {
              const active = isActive(item.path);
              return (
                <a
                  key={item.path}
                  href={item.path}
                  onClick={(e) => handleLinkClick(e, item.path)}
                  className={`flex items-center justify-between px-3 py-2.5 min-h-[44px] rounded-lg text-sm font-medium transition-colors ${
                    active
                      ? 'bg-blue-50 text-blue-700 font-semibold'
                      : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <span>{item.label}</span>
                  {item.path === '/notifications' && unreadCount > 0 ? (
                    <span className="text-xs font-semibold text-blue-700 tabular-nums">
                      {toBnDigits(unreadCount)} নতুন
                    </span>
                  ) : null}
                </a>
              );
            })}
            <div className="pt-2 border-t border-slate-100">
              <PWAInstallButton variant="mobile" />
            </div>
            {showDirectAppDownload ? (
              <a
                href={state.settings.appDownloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 px-3 py-2.5 min-h-[44px] rounded-lg text-sm font-medium text-blue-700 hover:bg-blue-50"
              >
                <Download className="w-4 h-4" />
                <span>ডাউনলোড অ্যাপ</span>
              </a>
            ) : null}
          </nav>
        ) : null}
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {currentPath !== '/' ? (
          <div className="border-b border-slate-200 bg-white no-print">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => (onGoBack ? onGoBack() : navigate('/'))}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs sm:text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 hover:text-slate-900 rounded-lg transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4 shrink-0" />
                <span>ফিরে যান</span>
              </button>
            </div>
          </div>
        ) : null}
        {children}
      </main>

      {/* Quiet Institutional Footer */}
      <footer className="border-t border-slate-200 bg-slate-50 text-slate-600 no-print">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-10">
            <div className="md:col-span-5 space-y-3">
              <div className="flex items-center gap-2.5">
                <ResilientImage
                  src={state.settings.logoUrl || ASSETS.crest}
                  fallbackSrc={ASSETS.crest}
                  alt="চিরকুমার সংঘ বাংলাদেশ লোগো"
                  className="w-8 h-8 rounded object-contain bg-white border border-slate-200 p-0.5"
                />
                <span className="text-base font-bold text-slate-900">চিরকুমার সংঘ বাংলাদেশ</span>
              </div>
              <p className="text-sm leading-relaxed text-slate-600 max-w-sm">
                যারা স্বাধীনতাকে ভালোবাসেন, তাদের জন্য একটি বিশেষ প্ল্যাটফর্ম। প্রতিষ্ঠিত ২০২৫ সালে — অবিবাহিত ও চিরকুমার থাকার অঙ্গীকারে আবদ্ধ একটি সৌহার্দ্যপূর্ণ সংগঠন।
              </p>
              <div className="pt-2 flex flex-wrap items-center gap-3">
                <PWAInstallButton variant="footer" />
                {showDirectAppDownload ? (
                  <a
                    href={state.settings.appDownloadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 text-sm font-semibold text-blue-700 hover:text-blue-800 hover:underline"
                  >
                    <Download className="w-4 h-4" />
                    <span>ডাউনলোড অ্যাপ</span>
                  </a>
                ) : null}
              </div>
            </div>

            <div className="md:col-span-3 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">সংগঠন</h2>
              <ul className="space-y-2 text-sm">
                <li>
                  <a href="/" onClick={(e) => handleLinkClick(e, '/')} className="hover:text-slate-900 hover:underline">
                    হোম
                  </a>
                </li>
                <li>
                  <a href="/news" onClick={(e) => handleLinkClick(e, '/news')} className="hover:text-slate-900 hover:underline">
                    নিউজ ও সংবাদ
                  </a>
                </li>
                <li>
                  <a href="/members" onClick={(e) => handleLinkClick(e, '/members')} className="hover:text-slate-900 hover:underline">
                    সদস্য প্রোফাইল
                  </a>
                </li>
                <li>
                  <a href="/committees" onClick={(e) => handleLinkClick(e, '/committees')} className="hover:text-slate-900 hover:underline">
                    কমিটি
                  </a>
                </li>
                <li>
                  <a href="/events" onClick={(e) => handleLinkClick(e, '/events')} className="hover:text-slate-900 hover:underline">
                    ইভেন্ট ও সভা
                  </a>
                </li>
                <li>
                  <a href="/notices" onClick={(e) => handleLinkClick(e, '/notices')} className="hover:text-slate-900 hover:underline">
                    নোটিশ বোর্ড
                  </a>
                </li>
              </ul>
            </div>

            <div className="md:col-span-4 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">কার্যক্রম ও সহায়তা</h2>
              <ul className="space-y-2 text-sm">
                <li>
                  <a href="/biodata" onClick={(e) => handleLinkClick(e, '/biodata')} className="hover:text-slate-900 hover:underline">
                    বায়োডাটা জমা দিন
                  </a>
                </li>
                <li>
                  <a href="/polls" onClick={(e) => handleLinkClick(e, '/polls')} className="hover:text-slate-900 hover:underline">
                    ভোট ও মতামত
                  </a>
                </li>
                <li>
                  <a href="/notifications" onClick={(e) => handleLinkClick(e, '/notifications')} className="hover:text-slate-900 hover:underline">
                    বিজ্ঞপ্তি{unreadCount > 0 ? ` (${toBnDigits(unreadCount)} নতুন)` : ''}
                  </a>
                </li>
                <li>
                  <a href="/donate" onClick={(e) => handleLinkClick(e, '/donate')} className="hover:text-slate-900 hover:underline">
                    ডোনেট / অবদান রাখুন
                  </a>
                </li>
                <li>
                  <a href="/contact" onClick={(e) => handleLinkClick(e, '/contact')} className="hover:text-slate-900 hover:underline">
                    যোগাযোগ
                  </a>
                </li>
                <li>
                  <a
                    href={currentAdmin ? '/admin' : '/admin/login'}
                    onClick={(e) => handleLinkClick(e, currentAdmin ? '/admin' : '/admin/login')}
                    className="hover:text-slate-900 hover:underline"
                  >
                    এডমিন প্যানেল
                  </a>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-10 pt-6 border-t border-slate-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-slate-500">
            <p>© {toBnDigits(2025)}–{toBnDigits(2026)} চিরকুমার সংঘ বাংলাদেশ। সর্বাধিকার সংরক্ষিত।</p>
            <div className="flex flex-wrap items-center gap-3">
              <span>{state.settings.designerCredit || 'ডিজাইনারঃ মোঃ নাজমুল সেখ'}</span>
              <span aria-hidden="true">·</span>
              <a
                href={state.settings.facebookUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-700 hover:underline font-medium"
              >
                ফেসবুক পেজ
              </a>
            </div>
          </div>
        </div>
      </footer>

      {/* Scroll to top button */}
      {showScrollTop ? (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          aria-label="উপরে যান"
          title="উপরে যান"
          className="fixed bottom-20 right-5 z-30 inline-flex items-center justify-center w-11 h-11 rounded-full bg-slate-900 text-white shadow-md hover:bg-blue-700 transition-colors cursor-pointer no-print"
        >
          <ArrowUp className="w-4 h-4" />
        </button>
      ) : null}

      {!currentPath.startsWith('/admin') ? <LiveChatWidget /> : null}

      {/* Toast notifications */}
      <div
        aria-live="polite"
        className="fixed bottom-20 left-4 right-4 sm:left-auto sm:right-6 sm:w-96 z-50 flex flex-col gap-2 pointer-events-none no-print"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-start gap-2.5 px-4 py-3 rounded-lg border shadow-sm text-sm ${
              toast.kind === 'error'
                ? 'bg-red-50 border-red-200 text-red-900'
                : toast.kind === 'info'
                  ? 'bg-blue-50 border-blue-200 text-blue-900'
                  : 'bg-slate-900 border-slate-800 text-white'
            }`}
          >
            {toast.kind === 'error' ? (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
            ) : toast.kind === 'info' ? (
              <Info className="w-4 h-4 shrink-0 mt-0.5 text-blue-700" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-blue-300" />
            )}
            <span className="flex-1 leading-snug">{toast.text}</span>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="বন্ধ করুন"
              className="opacity-70 hover:opacity-100 p-0.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
      <OfflineIndicator />
    </div>
  );
}
