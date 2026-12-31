import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowUp,
  Bell,
  BookOpen,
  Calendar,
  CheckCircle2,
  Download,
  Droplets,
  FileText,
  HeartHandshake,
  Home,
  Info,
  Mail,
  Menu,
  Newspaper,
  Palette,
  PlayCircle,
  Share2,
  ShieldCheck,
  Trophy,
  UserCheck,
  UserPlus,
  Users,
  UsersRound,
  Vote,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { ASSETS } from '../data/seed';
import { toBnDigits } from '../utils/bengali';
import { ResilientImage } from './ResilientImage';
import { OfflineIndicator, PWAInstallButton } from './PWAInstallButton';
import { PWAInstallAndPermissionModal } from './PWAInstallAndPermissionModal';
import { LiveChatWidget } from './LiveChatWidget';
import { ShareModal } from './ShareAndPreview';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { buildShareUrl } from '../utils/shareUrl';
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
  { label: 'ডিজাইন স্টুডিও', path: '/studio' },
  { label: 'রক্ত সন্ধান', path: '/blood-search' },
  { label: 'গঠনতন্ত্র', path: '/constitution' },
  { label: 'কমিটি', path: '/committees' },
  { label: 'নোটিশ', path: '/notices' },
  { label: 'গাইডলাইন', path: '/guidelines' },
  { label: 'ভোট', path: '/polls' },
];

interface MenuCardItem {
  label: string;
  subtitle: string;
  path: string;
  icon: React.ComponentType<{ className?: string }>;
  accent?: 'red' | 'blue';
}

const MENU_CARDS: MenuCardItem[] = [
  { label: 'হোম', subtitle: 'প্রধান পাতা ও সারসংক্ষেপ', path: '/', icon: Home },
  { label: 'সদস্য প্রোফাইল', subtitle: 'সকল নিবন্ধিত সদস্য', path: '/members', icon: Users },
  {
    label: 'ডিজাইন স্টুডিও',
    subtitle: 'ফটোকার্ড, পোস্টার ও ছবি এডিট',
    path: '/studio',
    icon: Palette,
    accent: 'blue',
  },
  {
    label: 'জরুরি রক্ত সন্ধান',
    subtitle: 'রক্তদাতা খুঁজুন ও গ্রুপ যোগ',
    path: '/blood-search',
    icon: Droplets,
    accent: 'red',
  },
  {
    label: 'গঠনতন্ত্র',
    subtitle: 'কেন্দ্রীয় নীতিমালা ও ধারা',
    path: '/constitution',
    icon: BookOpen,
  },
  {
    label: 'গাইডলাইন',
    subtitle: 'সব কাজের বাংলা ভিডিও গাইড',
    path: '/guidelines',
    icon: PlayCircle,
    accent: 'blue',
  },
  { label: 'বায়োডাটা জমা দিন', subtitle: 'নতুন সদস্য নিবন্ধন', path: '/biodata', icon: UserPlus },
  { label: 'কমিটি', subtitle: 'কেন্দ্রীয় ও শাখা কমিটি', path: '/committees', icon: UsersRound },
  { label: 'নোটিশ বোর্ড', subtitle: 'অফিশিয়াল ঘোষণা', path: '/notices', icon: FileText },
  { label: 'ইভেন্ট ও সভা', subtitle: 'আসন্ন ও পূর্বের অনুষ্ঠান', path: '/events', icon: Calendar },
  { label: 'নিউজ ও সংবাদ', subtitle: 'সংগঠনের খবর ও আপডেট', path: '/news', icon: Newspaper },
  { label: 'ভোট ও মতামত', subtitle: 'সদস্য জরিপ ও নির্বাচন', path: '/polls', icon: Vote },
  { label: 'বিজ্ঞপ্তি', subtitle: 'জরুরি বার্তা ও অ্যালার্ট', path: '/notifications', icon: Bell },
  { label: 'ডোনেট', subtitle: 'সামাজিক কাজে সহযোগিতা', path: '/donate', icon: HeartHandshake },
  { label: 'যোগাযোগ', subtitle: 'কার্যালয় ও সরাসরি বার্তা', path: '/contact', icon: Mail },
  {
    label: 'রেফারেন্স মেম্বার র‍্যাংকিং',
    subtitle: 'ইনভাইট ও রেফার লিডারবোর্ড',
    path: '/referral-ranking',
    icon: Trophy,
  },
  {
    label: 'সদস্য লগইন',
    subtitle: 'ড্যাশবোর্ড ও পাসওয়ার্ড',
    path: '/member/login',
    icon: UserCheck,
  },
  { label: 'এডমিন প্যানেল', subtitle: 'পরিচালনা ও সাইট সেটিংস', path: '/admin', icon: ShieldCheck },
];

export function Layout({ currentPath, navigate, onGoBack, children }: LayoutProps) {
  const { state, currentAdmin, currentMemberAuth, toasts, dismissToast } = useStore();
  const { isIOS } = usePWAInstall();
  const [menuOpen, setMenuOpen] = useState(false);
  const [pageShareOpen, setPageShareOpen] = useState(false);
  const [showScrollTop, setShowScrollTop] = useState(false);

  const showDirectAppDownload =
    Boolean(state.settings.appDownloadUrl) &&
    (!isIOS || !/\.apk(\?|$)/i.test(state.settings.appDownloadUrl));

  const unreadCount = useMemo(
    () => state.notifications.filter((n) => !n.read).length,
    [state.notifications],
  );

  useEffect(() => {
    setMenuOpen(false);
    setPageShareOpen(false);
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
    if (path === '/member/login') {
      return currentPath === '/member/login' || currentPath === '/member/dashboard';
    }
    if (path === '/members') {
      return (
        currentPath === '/members' ||
        (currentPath.startsWith('/member/') &&
          currentPath !== '/member/login' &&
          currentPath !== '/member/dashboard')
      );
    }
    if (path === '/studio') {
      return (
        currentPath === '/studio' ||
        currentPath === '/photocard' ||
        currentPath === '/photocard-maker' ||
        currentPath === '/quote-poster' ||
        currentPath === '/poster'
      );
    }
    if (path === '/committees') return currentPath === '/committees' || currentPath.startsWith('/committee/');
    return currentPath === path || currentPath.startsWith(`${path}/`);
  };

  const handleLinkClick = (e: React.MouseEvent, path: string) => {
    e.preventDefault();
    setMenuOpen(false);
    try {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
    } catch {
      window.scrollTo(0, 0);
    }
    navigate(path);
  };

  return (
    <div className="min-h-screen flex flex-col bg-white text-slate-900">
      {/* Strict 1-row, 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-slate-200 no-print">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-4 lg:gap-6">
          {/* Zone 1: Brand wordmark (single link element) */}
          <a
            href="/"
            onClick={(e) => handleLinkClick(e, '/')}
            className="flex items-center gap-1.5 sm:gap-2.5 text-[14px] sm:text-base lg:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-700 rounded"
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
          <nav aria-label="প্রধান মেনু" className="hidden lg:flex items-center gap-3 xl:gap-5 text-[13px] xl:text-sm font-medium">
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

          {/* Zone 3: PWA install + bell + primary CTA + card menu trigger */}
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
              className="hidden sm:inline-flex items-center justify-center px-3.5 py-2 min-h-[40px] text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 active:scale-[0.99] transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer"
            >
              যোগ দিন
            </button>
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label={menuOpen ? 'মেনু বন্ধ করুন' : 'মেনু খুলুন'}
              aria-expanded={menuOpen}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 h-10 rounded-lg border text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                menuOpen
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {menuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
              <span className="hidden sm:inline">মেনু</span>
            </button>
          </div>
        </div>

        {/* Admin-Dashboard-style Card Menu Drawer */}
        {menuOpen ? (
          <nav
            aria-label="সাইট মেনু কার্ডসমূহ"
            className="border-t border-slate-200 bg-slate-50/95 backdrop-blur-sm max-h-[82vh] overflow-y-auto"
          >
            <div className="max-w-6xl mx-auto px-3 sm:px-6 py-4 space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5">
                {MENU_CARDS.map((item) => {
                  const Icon = item.icon;
                  const targetPath =
                    item.path === '/admin'
                      ? currentAdmin
                        ? '/admin'
                        : '/admin/login'
                      : item.path === '/member/login'
                        ? currentMemberAuth
                          ? '/member/dashboard'
                          : '/member/login'
                        : item.path;
                  const displayLabel =
                    item.path === '/member/login' && currentMemberAuth
                      ? 'সদস্য ড্যাশবোর্ড'
                      : item.label;
                  const displaySubtitle =
                    item.path === '/member/login' && currentMemberAuth
                      ? `${currentMemberAuth.name} (${currentMemberAuth.memberNo})`
                      : item.subtitle;
                  const active = isActive(item.path);
                  const isBlood = item.accent === 'red';
                  return (
                    <a
                      key={item.path}
                      href={targetPath}
                      onMouseEnter={() => preloadRoute(targetPath)}
                      onTouchStart={() => preloadRoute(targetPath)}
                      onClick={(e) => handleLinkClick(e, targetPath)}
                      className={`group flex flex-col justify-between gap-2 p-3.5 min-h-[92px] rounded-xl border text-left transition-colors ${
                        active
                          ? 'border-blue-600 bg-blue-50/70 text-slate-900'
                          : 'border-slate-200 bg-white text-slate-900 hover:border-blue-400 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                            isBlood
                              ? 'bg-red-50 text-red-600 group-hover:bg-red-100'
                              : active
                                ? 'bg-blue-700 text-white'
                                : 'bg-blue-50 text-blue-700 group-hover:bg-blue-100'
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                        </span>
                        {item.path === '/notifications' && unreadCount > 0 ? (
                          <span className="text-[11px] font-bold text-red-600 tabular-nums whitespace-nowrap">
                            {toBnDigits(unreadCount)} নতুন
                          </span>
                        ) : null}
                      </div>
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-xs sm:text-sm font-bold leading-snug text-slate-900 truncate">
                          {displayLabel}
                        </p>
                        <p className="text-[11px] leading-tight text-slate-500 truncate">
                          {displaySubtitle}
                        </p>
                      </div>
                    </a>
                  );
                })}
              </div>

              <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <PWAInstallButton variant="mobile" />
                {showDirectAppDownload ? (
                  <a
                    href={state.settings.appDownloadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-3.5 py-2 min-h-[40px] rounded-lg border border-blue-200 bg-white text-xs sm:text-sm font-semibold text-blue-700 hover:bg-blue-50"
                  >
                    <Download className="w-4 h-4" />
                    <span>ডাউনলোড অ্যাপ</span>
                  </a>
                ) : null}
              </div>
            </div>
          </nav>
        ) : null}
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {(() => {
          const lowerPath = currentPath.toLowerCase();
          const hideGlobalBar =
            lowerPath === '/' ||
            lowerPath.startsWith('/letter/') ||
            lowerPath.startsWith('/admin') ||
            lowerPath === '/member/dashboard' ||
            lowerPath === '/dashboard';
          const hideShareOnRoute =
            lowerPath === '/member/login' || lowerPath === '/login' || lowerPath === '/biodata' || lowerPath === '/register' || lowerPath === '/join';
          if (hideGlobalBar) return null;
          return (
            <div className="border-b border-slate-200/80 bg-slate-50/70 no-print">
              <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => (onGoBack ? onGoBack() : navigate('/'))}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs sm:text-sm font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 hover:text-slate-900 hover:border-slate-300 rounded-lg transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4 shrink-0" />
                  <span>ফিরে যান</span>
                </button>

                {!hideShareOnRoute ? (
                  <button
                    type="button"
                    onClick={() => setPageShareOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs sm:text-sm font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200 rounded-lg transition-colors cursor-pointer"
                  >
                    <Share2 className="w-4 h-4 shrink-0" />
                    <span>শেয়ার</span>
                  </button>
                ) : null}
              </div>
            </div>
          );
        })()}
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
                  <a
                    href="/blood-search"
                    onClick={(e) => handleLinkClick(e, '/blood-search')}
                    className="hover:text-slate-900 hover:underline font-medium text-red-700"
                  >
                    জরুরি রক্ত সন্ধান
                  </a>
                </li>
                <li>
                  <a href="/biodata" onClick={(e) => handleLinkClick(e, '/biodata')} className="hover:text-slate-900 hover:underline">
                    বায়োডাটা জমা দিন
                  </a>
                </li>
                <li>
                  <a
                    href="/referral-ranking"
                    onClick={(e) => handleLinkClick(e, '/referral-ranking')}
                    className="hover:text-slate-900 hover:underline"
                  >
                    রেফারেন্স মেম্বার র‍্যাংকিং
                  </a>
                </li>
                <li>
                  <a
                    href={currentMemberAuth ? '/member/dashboard' : '/member/login'}
                    onClick={(e) =>
                      handleLinkClick(e, currentMemberAuth ? '/member/dashboard' : '/member/login')
                    }
                    className="hover:text-slate-900 hover:underline font-medium text-blue-700"
                  >
                    {currentMemberAuth ? 'সদস্য ড্যাশবোর্ড' : 'সদস্য লগইন'}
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
                    href="/guidelines"
                    onClick={(e) => handleLinkClick(e, '/guidelines')}
                    className="hover:text-slate-900 hover:underline font-medium text-blue-700"
                  >
                    গাইডলাইন (ভিডিও)
                  </a>
                </li>
                <li>
                  <a
                    href="/constitution"
                    onClick={(e) => handleLinkClick(e, '/constitution')}
                    className="hover:text-slate-900 hover:underline"
                  >
                    গঠনতন্ত্র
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
          className="fixed bottom-20 right-4 sm:right-5 z-30 inline-flex items-center justify-center w-10 h-10 rounded-full bg-white text-slate-700 border border-slate-200 shadow-md hover:bg-slate-900 hover:text-white hover:border-slate-900 transition-colors cursor-pointer no-print"
        >
          <ArrowUp className="w-4 h-4" />
        </button>
      ) : null}

      {!currentPath.startsWith('/admin') ? (
        <LiveChatWidget navigate={navigate} />
      ) : null}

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
      <PWAInstallAndPermissionModal currentPath={currentPath} />

      <ShareModal
        isOpen={pageShareOpen}
        onClose={() => setPageShareOpen(false)}
        title={
          (typeof document !== 'undefined' && document.title) || 'চিরকুমার সংঘ বাংলাদেশ'
        }
        url={(() => {
          if (
            currentPath.startsWith('/member/') &&
            currentPath !== '/member/login' &&
            currentPath !== '/member/dashboard'
          ) {
            const rawId = decodeURIComponent(currentPath.slice('/member/'.length)).trim().toLowerCase();
            const rawNoAt = rawId.replace(/^@+/, '');
            const matched = state.members.find(
              (m) =>
                m.id.toLowerCase() === rawId ||
                m.memberNo.toLowerCase() === rawId ||
                (m.username && m.username.toLowerCase() === rawNoAt),
            );
            if (matched?.username) {
              return buildShareUrl(`/member/${matched.username}`);
            }
          }
          return buildShareUrl(currentPath, typeof window !== 'undefined' ? window.location.search : '');
        })()}
      />
    </div>
  );
}
