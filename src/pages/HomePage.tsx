import { memo, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Clock,
  Download,
  ExternalLink,
  Eye,
  LogIn,
  MapPin,
  Share2,
  Users,
  Vote,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { ASSETS, OFFICIAL_SLOGANS, ORGANIZATION_RULES } from '../data/seed';
import {
  BD_DIVISIONS,
  parseMemberLocation,
} from '../data/bdLocations';
import {
  formatBnDate,
  toBnDigits,
  triggerNoticeDownload,
} from '../utils/bengali';
import { buildShareUrl } from '../utils/shareUrl';
import { FittedThumbnail, ResilientImage } from '../components/ResilientImage';
import { PushNotificationCard } from '../components/PushNotificationCard';
import {
  AttachmentPreviewModal,
  ImageGalleryViewer,
  ShareModal,
} from '../components/ShareAndPreview';
import { NoticeItem } from '../types';

const OFFICIAL_FACEBOOK_PAGE_URL = 'https://www.facebook.com/cirokumarsanghabd';
const LEGACY_FACEBOOK_DEFAULT = 'https://www.facebook.com/profile.php?id=61576054679841';

function resolveFacebookPageUrl(configuredUrl: string | undefined): string {
  const candidate = (configuredUrl || '').trim();
  if (!candidate || candidate === LEGACY_FACEBOOK_DEFAULT) {
    return OFFICIAL_FACEBOOK_PAGE_URL;
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // fallback to official URL
  }
  return OFFICIAL_FACEBOOK_PAGE_URL;
}

interface TickerItem {
  id: string;
  label?: string;
  text: string;
  path?: string;
}

const HeadlineTickerBar = memo(function HeadlineTickerBar({
  items,
  onNavigate,
  className = '',
}: {
  items: TickerItem[];
  onNavigate: (path: string) => void;
  className?: string;
}) {
  if (items.length === 0) return null;
  const totalChars = items.reduce((sum, it) => sum + it.text.length + (it.label?.length || 0) + 6, 0);
  const durationSec = Math.max(14, Math.min(48, Math.round(totalChars * 0.24)));

  const renderGroup = (suffix: string) => (
    <div className="flex items-center shrink-0 min-w-full gap-6 pr-8">
      {items.map((item) => (
        <span key={`${item.id}-${suffix}`} className="inline-flex items-center gap-2 shrink-0">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" aria-hidden="true" />
          {item.label ? (
            <span className="text-[11px] font-bold text-amber-300">{item.label}:</span>
          ) : null}
          {item.path ? (
            <button
              type="button"
              onClick={() => onNavigate(item.path!)}
              className="text-xs sm:text-sm font-medium text-white hover:text-amber-300 transition-colors whitespace-nowrap cursor-pointer"
            >
              {item.text}
            </button>
          ) : (
            <span className="text-xs sm:text-sm font-medium text-white whitespace-nowrap">
              {item.text}
            </span>
          )}
        </span>
      ))}
    </div>
  );

  return (
    <div
      className={`flex items-stretch rounded-xl overflow-hidden border border-slate-300 bg-slate-900 shadow-xs ${className}`}
    >
      <div className="bg-red-700 text-white px-3 sm:px-3.5 py-2 text-xs font-bold tracking-wide shrink-0 flex items-center gap-1.5 select-none">
        <span className="w-2 h-2 rounded-full bg-white animate-pulse" aria-hidden="true" />
        <span>শিরোনাম</span>
      </div>
      <div className="flex-1 overflow-hidden flex items-center py-2">
        <div
          className="animate-cksb-ticker-rtl items-center"
          style={{ animationDuration: `${durationSec}s` }}
        >
          {renderGroup('a')}
          {renderGroup('b')}
        </div>
      </div>
    </div>
  );
});

const SloganRotator = memo(function SloganRotator({ slogans }: { slogans: string[] }) {
  const list = slogans.length > 0 ? slogans : OFFICIAL_SLOGANS;
  const [sloganIndex, setSloganIndex] = useState(0);

  useEffect(() => {
    setSloganIndex(0);
    if (list.length <= 1) return;
    const timer = window.setInterval(() => {
      setSloganIndex((prev) => (prev + 1) % list.length);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [list]);

  const safeIdx = sloganIndex % list.length;

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 px-5 py-4 overflow-hidden">
      <p
        key={`${safeIdx}-${list[safeIdx]}`}
        className="font-serif text-lg sm:text-xl font-semibold text-slate-900 leading-snug min-h-[3.25rem] flex items-center animate-cksb-slogan-enter"
      >
        “{list[safeIdx]}”
      </p>
    </div>
  );
});

const HeroSlideshow = memo(function HeroSlideshow({ slides }: { slides: string[] }) {
  const [heroSlideIndex, setHeroSlideIndex] = useState(0);

  useEffect(() => {
    setHeroSlideIndex(0);
    if (slides.length <= 1) return;
    const timer = window.setInterval(() => {
      setHeroSlideIndex((prev) => (prev + 1) % slides.length);
    }, 3200);
    return () => window.clearInterval(timer);
  }, [slides.length]);

  const nextSlideIndex = slides.length > 1 ? (heroSlideIndex + 1) % slides.length : -1;

  return (
    <div className="relative h-72 sm:h-96 lg:h-full min-h-[340px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
      {slides.map((src, idx) => {
        const shouldMount = idx === heroSlideIndex || idx === nextSlideIndex || idx === 0;
        if (!shouldMount) return null;
        return (
          <div
            key={`${idx}-${src.slice(0, 32)}`}
            aria-hidden={idx !== heroSlideIndex}
            className={`absolute inset-0 transition-opacity duration-300 ${
              idx === heroSlideIndex ? 'opacity-100 z-10' : 'opacity-0 z-0 pointer-events-none'
            }`}
          >
            <ResilientImage
              src={src}
              previewSize="hero"
              alt={`চিরকুমার সংঘ বাংলাদেশ — ছবি ${toBnDigits(idx + 1)}`}
              fallbackLabel="চিরকুমার সংঘ বাংলাদেশ"
              priority={idx === 0}
              className="w-full h-full object-cover"
            />
          </div>
        );
      })}
      <div className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/80 via-black/35 to-transparent p-5 sm:p-6 flex items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-white">
            বন্ধুত্ব, ভ্রাতৃত্ব ও চিন্তার স্বাধীনতা
          </p>
          <p className="text-xs text-slate-200 mt-0.5">
            সাপ্তাহিক আড্ডা · বার্ষিক ভ্রমণ · সারাদেশব্যাপী নেটওয়ার্ক
          </p>
        </div>
        {slides.length > 1 ? (
          <div className="flex items-center gap-1.5 shrink-0 pb-1">
            {slides.map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setHeroSlideIndex(idx)}
                aria-label={`ছবি ${toBnDigits(idx + 1)} দেখুন`}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  idx === heroSlideIndex ? 'w-5 bg-white' : 'w-1.5 bg-white/50 hover:bg-white/80'
                }`}
              />
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
});

interface HomePageProps {
  navigate: (path: string) => void;
}

export function HomePage({ navigate }: HomePageProps) {
  const { state, isBootstrapping, currentMemberAuth, recordContentViews } = useStore();
  const [activeNotice, setActiveNotice] = useState<NoticeItem | null>(null);
  const [shareNotice, setShareNotice] = useState<NoticeItem | null>(null);
  const [previewNoticeState, setPreviewNoticeState] = useState<{
    item: NoticeItem;
    index: number;
  } | null>(null);

  const currentActiveNotice = useMemo(
    () => (activeNotice ? state.notices.find((n) => n.id === activeNotice.id) || activeNotice : null),
    [activeNotice, state.notices],
  );

  useEffect(() => {
    if (activeNotice?.id) {
      recordContentViews([{ kind: 'notice', id: activeNotice.id }]);
    }
  }, [activeNotice?.id, recordContentViews]);

  const heroSlides = useMemo(
    () =>
      state.settings.heroImages && state.settings.heroImages.length > 0
        ? state.settings.heroImages
        : [ASSETS.hero],
    [state.settings.heroImages],
  );

  const parsedMemberLocations = useMemo(
    () => state.members.map((m) => parseMemberLocation(m.area)),
    [state.members],
  );

  const { divisionStats, unassignedDivisionCount } = useMemo(() => {
    const counts = new Map<string, number>();
    BD_DIVISIONS.forEach((d) => counts.set(d.name, 0));
    let unassigned = 0;
    parsedMemberLocations.forEach((loc) => {
      if (loc.division) {
        counts.set(loc.division, (counts.get(loc.division) || 0) + 1);
      } else {
        unassigned += 1;
      }
    });
    return {
      divisionStats: BD_DIVISIONS.map((d) => ({
        name: d.name,
        count: counts.get(d.name) || 0,
      })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
      unassignedDivisionCount: unassigned,
    };
  }, [parsedMemberLocations]);

  const activePolls = useMemo(
    () => (state.polls || []).filter((p) => p.status === 'active').slice(0, 2),
    [state.polls],
  );

  const recentEvents = state.events.slice(0, 3);
  const recentNotices = state.notices.slice(0, 3);
  const recentNews = (state.news || []).slice(0, 3);

  const getImages = (item: { imageUrl?: string; images?: string[] }): string[] => {
    if (item.images && item.images.length > 0) return item.images;
    return item.imageUrl ? [item.imageUrl] : [];
  };

  const hasNoticeAttachment = (notice: NoticeItem) =>
    Boolean(getImages(notice).length > 0 || notice.pdfName || notice.pdfDataUrl);

  const getNoticePdfInlineUrl = (notice: NoticeItem) => {
    if (notice.pdfDataUrl) return notice.pdfDataUrl;
    if (notice.pdfName) return `/api/notices/${encodeURIComponent(notice.id)}/pdf?inline=1`;
    return undefined;
  };

  const tickerItems = useMemo<TickerItem[]>(() => {
    const cfg = state.settings.headlineTicker;
    const enabled = cfg ? cfg.enabled !== false : true;
    const items: TickerItem[] = [];
    if (!enabled) return items;

    if (cfg) {
      (cfg.customHeadlines || []).forEach((text, i) => {
        if (text.trim()) items.push({ id: `c_${i}`, text: text.trim() });
      });
      const noticeMap = new Map(state.notices.map((n) => [n.id, n]));
      const eventMap = new Map(state.events.map((ev) => [ev.id, ev]));
      const newsMap = new Map((state.news || []).map((nw) => [nw.id, nw]));

      (cfg.selectedNoticeIds || []).forEach((id) => {
        const n = noticeMap.get(id);
        if (n) {
          items.push({
            id: `sn_${n.id}`,
            label: 'নোটিশ',
            text: n.title,
            path: `/notices/${encodeURIComponent(n.id)}`,
          });
        }
      });
      (cfg.selectedEventIds || []).forEach((id) => {
        const ev = eventMap.get(id);
        if (ev) {
          items.push({
            id: `se_${ev.id}`,
            label: 'ইভেন্ট',
            text: ev.title,
            path: `/events/${encodeURIComponent(ev.id)}`,
          });
        }
      });
      (cfg.selectedNewsIds || []).forEach((id) => {
        const nw = newsMap.get(id);
        if (nw) {
          items.push({
            id: `snw_${nw.id}`,
            label: 'নিউজ',
            text: nw.title,
            path: `/news/${encodeURIComponent(nw.id)}`,
          });
        }
      });
      if (cfg.includeLatestNotices) {
        state.notices.slice(0, 3).forEach((n) => {
          if (!items.some((it) => it.id === `sn_${n.id}`)) {
            items.push({
              id: `ln_${n.id}`,
              label: 'নোটিশ',
              text: n.title,
              path: `/notices/${encodeURIComponent(n.id)}`,
            });
          }
        });
      }
      if (cfg.includeLatestEvents) {
        state.events.slice(0, 3).forEach((ev) => {
          if (!items.some((it) => it.id === `se_${ev.id}`)) {
            items.push({
              id: `le_${ev.id}`,
              label: 'ইভেন্ট',
              text: ev.title,
              path: `/events/${encodeURIComponent(ev.id)}`,
            });
          }
        });
      }
      if (cfg.includeLatestNews) {
        (state.news || []).slice(0, 3).forEach((nw) => {
          if (!items.some((it) => it.id === `snw_${nw.id}`)) {
            items.push({
              id: `lnw_${nw.id}`,
              label: 'নিউজ',
              text: nw.title,
              path: `/news/${encodeURIComponent(nw.id)}`,
            });
          }
        });
      }
    } else {
      state.notices.slice(0, 3).forEach((n) => {
        items.push({
          id: `dn_${n.id}`,
          label: 'নোটিশ',
          text: n.title,
          path: `/notices/${encodeURIComponent(n.id)}`,
        });
      });
      (state.news || []).slice(0, 3).forEach((nw) => {
        items.push({
          id: `dnw_${nw.id}`,
          label: 'নিউজ',
          text: nw.title,
          path: `/news/${encodeURIComponent(nw.id)}`,
        });
      });
    }
    return items;
  }, [state.settings.headlineTicker, state.notices, state.events, state.news]);

  const activeSlogans =
    state.settings.slogans && state.settings.slogans.length > 0
      ? state.settings.slogans
      : OFFICIAL_SLOGANS;

  return (
    <div>
      {/* Browser & PWA Push Notification Opt-in Banner */}
      <PushNotificationCard compact dismissKey="cksb_hide_push_banner_v1" />

      {/* Hero Section — Balanced 2-column split */}
      <section className="border-b border-slate-200 bg-white">
        <div
          className={`max-w-6xl mx-auto px-4 sm:px-6 pb-12 lg:pb-20 ${
            tickerItems.length > 0 ? 'pt-5 sm:pt-6 lg:pt-8' : 'pt-12 lg:pt-20'
          }`}
        >
          <HeadlineTickerBar items={tickerItems} onNavigate={navigate} className="mb-6 lg:mb-8" />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-between space-y-8">
              <div className="space-y-5">
                <div className="flex items-center gap-3">
                  <ResilientImage
                    src={state.settings.logoUrl || ASSETS.crest}
                    fallbackSrc={ASSETS.crest}
                    alt="চিরকুমার সংঘ বাংলাদেশ লোগো"
                    priority
                    className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl border border-slate-200 bg-white p-1 object-contain shrink-0"
                  />
                  <p className="text-xs sm:text-sm font-medium text-blue-700">
                    অফিসিয়াল ওয়েবসাইট · প্রতিষ্ঠিত ২০২৫ · বাংলাদেশ
                  </p>
                </div>

                <h1
                  className="font-bold tracking-tight text-slate-900 leading-[1.15]"
                  style={{ fontSize: 'clamp(2.25rem, 4vw, 3.6rem)' }}
                >
                  চিরকুমার সংঘ বাংলাদেশ
                </h1>

                <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl">
                  চিরকুমার সংঘ এর অফিসিয়াল ওয়েবসাইটে আপনাকে স্বাগতম। যারা স্বাধীনতাকে ভালোবাসেন, তাদের জন্য একটি বিশেষ প্ল্যাটফর্ম।
                </p>

                <SloganRotator slogans={activeSlogans} />
              </div>

              {(() => {
                const pageUrl = resolveFacebookPageUrl(state.settings.facebookUrl);
                return (
                  <div className="pt-1.5 max-w-lg">
                    <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                      <button
                        type="button"
                        onClick={() => navigate('/biodata')}
                        className="w-full h-12 px-2.5 sm:px-4 inline-flex items-center justify-center gap-1.5 sm:gap-2 text-[12px] sm:text-sm font-semibold text-white bg-blue-700 rounded-xl shadow-xs hover:bg-blue-800 active:scale-[0.99] transition-all duration-150 whitespace-nowrap cursor-pointer"
                      >
                        <span className="truncate">বায়োডাটা জমা দিন</span>
                        <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate('/members')}
                        className="w-full h-12 px-2.5 sm:px-4 inline-flex items-center justify-center gap-1.5 sm:gap-2 text-[12px] sm:text-sm font-semibold text-slate-800 bg-white border border-slate-300 rounded-xl shadow-xs hover:bg-slate-50 hover:border-slate-400 active:scale-[0.99] transition-all duration-150 whitespace-nowrap cursor-pointer"
                      >
                        <Users className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-blue-700 shrink-0" />
                        <span className="truncate">সদস্যদের দেখুন</span>
                      </button>
                      <a
                        href={pageUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full h-12 px-2.5 sm:px-4 inline-flex items-center justify-center gap-1.5 sm:gap-2 text-[11.5px] sm:text-sm font-semibold text-white bg-[#1877F2] rounded-xl shadow-xs hover:bg-[#166FE5] active:scale-[0.99] transition-all duration-150 whitespace-nowrap"
                      >
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 24 24"
                          className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-current shrink-0"
                        >
                          <path d="M22.675 0h-21.35C.595 0 0 .593 0 1.326v21.348C0 23.407.595 24 1.325 24H12.82v-9.294H9.692v-3.622h3.128V8.413c0-3.1 1.893-4.788 4.659-4.788 1.325 0 2.463.099 2.795.143v3.24l-1.918.001c-1.504 0-1.795.715-1.795 1.763v2.313h3.587l-.467 3.622h-3.12V24h6.116C23.405 24 24 23.407 24 22.674V1.326C24 .593 23.405 0 22.675 0z" />
                        </svg>
                        <span className="truncate">ফেসবুক পেজে ফলো দিন</span>
                        <ExternalLink className="w-3 h-3 sm:w-3.5 sm:h-3.5 opacity-90 shrink-0 hidden sm:inline" />
                      </a>
                      <button
                        type="button"
                        onClick={() =>
                          navigate(currentMemberAuth ? '/member/dashboard' : '/member/login')
                        }
                        className="w-full h-12 px-2.5 sm:px-4 inline-flex items-center justify-center gap-1.5 sm:gap-2 text-[12px] sm:text-sm font-semibold text-blue-800 bg-blue-50 border border-blue-200 rounded-xl shadow-xs hover:bg-blue-100 active:scale-[0.99] transition-all duration-150 whitespace-nowrap cursor-pointer"
                      >
                        <LogIn className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                        <span className="truncate">
                          {currentMemberAuth ? 'সদস্য ড্যাশবোর্ড' : 'সদস্য লগিন'}
                        </span>
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>

            <div className="lg:col-span-6">
              <HeroSlideshow slides={heroSlides} />
            </div>
          </div>
        </div>
      </section>

      {/* Full-Width 4-Column KPI Strip */}
      <section className="border-b border-slate-200 bg-slate-50">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
            <div className="py-7 pr-4 sm:px-6 first:pl-0">
              <p className="text-xs font-medium text-slate-500">মোট সদস্য</p>
              <p className="mt-1.5 text-3xl sm:text-4xl font-bold text-slate-900 tabular-nums">
                {isBootstrapping ? '…' : toBnDigits(state.members.length)}
              </p>
              <button
                type="button"
                onClick={() => navigate('/members')}
                className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
              >
                <span>সদস্য দেখুন</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="py-7 pl-4 sm:px-6">
              <p className="text-xs font-medium text-slate-500">স্বাধীনতা</p>
              <p className="mt-1.5 text-3xl sm:text-4xl font-bold text-slate-900 tabular-nums">
                ১০০%
              </p>
              <p className="mt-2 text-xs text-slate-500">চিন্তা ও জীবনযাপনে</p>
            </div>

            <div className="py-7 pr-4 sm:px-6">
              <p className="text-xs font-medium text-slate-500">প্রতিষ্ঠিত</p>
              <p className="mt-1.5 text-3xl sm:text-4xl font-bold text-slate-900 tabular-nums">
                ২০২৫
              </p>
              <p className="mt-2 text-xs text-slate-500">ঢাকা, বাংলাদেশ</p>
            </div>

            <div className="py-7 pl-4 sm:px-6 last:pr-0">
              <p className="text-xs font-medium text-slate-500">মোট কমিটি</p>
              <p className="mt-1.5 text-3xl sm:text-4xl font-bold text-slate-900 tabular-nums">
                {isBootstrapping ? '…' : toBnDigits(state.committees.length)}
              </p>
              <button
                type="button"
                onClick={() => navigate('/committees')}
                className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
              >
                <span>কমিটি দেখুন</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Division Member Network Stats (click a division to see all members of that division) */}
      <section className="py-12 lg:py-16 bg-slate-50/70 border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-blue-700 mb-1.5">সারাদেশব্যাপী পরিসংখ্যান</p>
              <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
                বিভাগ ভিত্তিক সদস্য
              </h2>
            </div>
            <button
              type="button"
              onClick={() => navigate('/members')}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:underline cursor-pointer self-start sm:self-auto"
            >
              <span>সকল এলাকার সদস্য দেখুন</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {/* 8 Division Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
            {divisionStats.map((div) => (
              <button
                key={div.name}
                type="button"
                onClick={() => navigate(`/members?division=${encodeURIComponent(div.name)}`)}
                className="rounded-xl border border-slate-200 bg-white text-slate-900 p-3 text-left transition-all hover:border-blue-500 hover:bg-blue-50/40 cursor-pointer"
              >
                <p className="text-xs font-semibold truncate text-slate-600">{div.name}</p>
                <p className="text-xl font-bold mt-1 tabular-nums text-slate-900">
                  {isBootstrapping ? '…' : toBnDigits(div.count)}
                </p>
                <p className="text-[11px] mt-0.5 text-slate-500">জন সদস্য</p>
              </button>
            ))}
          </div>

          {!isBootstrapping && unassignedDivisionCount > 0 ? (
            <p className="text-xs text-slate-500 tabular-nums">
              আরও {toBnDigits(unassignedDivisionCount)} জন সদস্যের এলাকায় নির্দিষ্ট বিভাগ উল্লেখ করা নেই।
            </p>
          ) : null}
        </div>
      </section>

      {/* Active Polls Spotlight */}
      {activePolls.length > 0 ? (
        <section className="py-12 lg:py-14 bg-blue-50/50 border-b border-slate-200">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-blue-700 mb-1">সদস্যদের গণতান্ত্রিক মতামত</p>
                <h2 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
                  <Vote className="w-6 h-6 text-blue-700" />
                  <span>চলমান ভোট ও মতামত</span>
                </h2>
              </div>
              <button
                type="button"
                onClick={() => navigate('/polls')}
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:underline cursor-pointer self-start sm:self-auto"
              >
                <span>সকল ভোট ও মতামত দেখুন</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {activePolls.map((poll) => (
                <div
                  key={poll.id}
                  onClick={() => navigate('/polls')}
                  className="rounded-xl border border-blue-200 bg-white p-5 space-y-4 hover:border-blue-400 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse" />
                      ভোট চলছে
                    </span>
                    <span className="text-slate-500 tabular-nums">
                      মোট ভোট: {toBnDigits(poll.totalVotes)} টি
                    </span>
                  </div>
                  <h3 className="text-base sm:text-lg font-bold text-slate-900 leading-snug">
                    {poll.question}
                  </h3>
                  <div className="space-y-2">
                    {poll.options.slice(0, 3).map((opt) => {
                      const pct =
                        poll.totalVotes > 0
                          ? Math.round((opt.votes / poll.totalVotes) * 100)
                          : 0;
                      return (
                        <div key={opt.id} className="space-y-1">
                          <div className="flex items-center justify-between text-xs text-slate-700">
                            <span className="font-medium truncate pr-2">{opt.text}</span>
                            <span className="font-bold tabular-nums shrink-0">
                              {toBnDigits(pct)}%
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className="h-full bg-blue-600 rounded-full"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                    <span className="text-slate-500">
                      সদস্য নম্বর দিয়ে আপনার মতামত দিন
                    </span>
                    <span className="font-semibold text-blue-700">ভোট দিন →</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      {/* Recent News — Directly above Upcoming Events & Meetings */}
      <section className="defer-section py-16 lg:py-20 bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
            <div>
              <p className="text-xs font-medium text-blue-700 mb-1.5">সংবাদ ও প্রতিবেদন</p>
              <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
                সাম্প্রতিক নিউজ
              </h2>
            </div>
            <button
              type="button"
              onClick={() => navigate('/news')}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-800 hover:underline whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
            >
              <span>
                সকল নিউজ দেখুন
                {(state.news || []).length > 3 ? ` (${toBnDigits((state.news || []).length)})` : ''}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {isBootstrapping && recentNews.length === 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="rounded-xl border border-slate-200 bg-white overflow-hidden animate-pulse"
                >
                  <div className="aspect-[16/10] bg-slate-200" />
                  <div className="p-5 space-y-3">
                    <div className="h-3 w-24 bg-slate-200 rounded" />
                    <div className="h-5 w-4/5 bg-slate-200 rounded" />
                    <div className="h-4 w-full bg-slate-100 rounded" />
                  </div>
                </div>
              ))}
            </div>
          ) : recentNews.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-10 text-center text-sm text-slate-600">
              এখনও কোনো নিউজ প্রকাশিত হয়নি
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {recentNews.map((post) => (
                <article
                  key={post.id}
                  onClick={() => navigate(`/news/${encodeURIComponent(post.id)}`)}
                  className="group rounded-xl border border-slate-200 bg-white overflow-hidden hover:border-slate-300 transition-colors cursor-pointer flex flex-col"
                >
                  <div className="relative aspect-[16/10] bg-slate-100 overflow-hidden">
                    <FittedThumbnail
                      src={getImages(post)[0]}
                      alt={post.title}
                      fallbackLabel={post.title}
                      imgClassName="group-hover:scale-[1.02] transition-transform duration-300"
                    />
                    {getImages(post).length > 1 ? (
                      <span className="absolute bottom-2 right-2 px-2 py-0.5 text-[11px] font-bold bg-slate-900/80 text-white rounded-md tabular-nums">
                        +{toBnDigits(getImages(post).length - 1)} ছবি
                      </span>
                    ) : null}
                  </div>
                  <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 tabular-nums">
                        <span className="font-semibold text-blue-700">{post.category || 'সংবাদ'}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatBnDate(post.publishedAt)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-slate-500">
                          <Eye className="w-3.5 h-3.5 text-slate-400" />
                          <span>({toBnDigits(post.viewCount ?? 0)} জন দেখেছেন)</span>
                        </span>
                      </div>
                      <h3 className="text-lg font-bold text-slate-900 group-hover:text-blue-700 transition-colors line-clamp-2">
                        {post.title}
                      </h3>
                      <p className="text-sm text-slate-600 leading-relaxed line-clamp-2">
                        {post.summary || post.content}
                      </p>
                    </div>
                    <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
                      <span className="truncate pr-3">{post.author || 'সংবাদ ডেস্ক'}</span>
                      <span className="font-semibold text-blue-700 whitespace-nowrap shrink-0">
                        পুরোটা পড়ুন →
                      </span>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Upcoming Events & Meetings */}
      <section className="defer-section py-16 lg:py-20 bg-slate-50 border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
            <div>
              <p className="text-xs font-medium text-blue-700 mb-1.5">কার্যক্রম সূচি</p>
              <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
                আসন্ন ইভেন্ট ও সভা
              </h2>
            </div>
            <button
              type="button"
              onClick={() => navigate('/events')}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-800 hover:underline whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
            >
              <span>
                সকল ইভেন্ট দেখুন
                {state.events.length > 3 ? ` (${toBnDigits(state.events.length)})` : ''}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {isBootstrapping && recentEvents.length === 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="rounded-xl border border-slate-200 bg-white overflow-hidden animate-pulse"
                >
                  <div className="aspect-[16/10] bg-slate-200" />
                  <div className="p-5 space-y-3">
                    <div className="h-3 w-32 bg-slate-200 rounded" />
                    <div className="h-5 w-3/4 bg-slate-200 rounded" />
                    <div className="h-4 w-full bg-slate-100 rounded" />
                  </div>
                </div>
              ))}
            </div>
          ) : recentEvents.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-600">
              এখনও কোনো ইভেন্ট নির্ধারিত হয়নি
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {recentEvents.map((evt) => (
                <article
                  key={evt.id}
                  onClick={() => navigate(`/events/${encodeURIComponent(evt.id)}`)}
                  className="group rounded-xl border border-slate-200 bg-white overflow-hidden hover:border-slate-300 transition-colors cursor-pointer flex flex-col"
                >
                  <div className="relative aspect-[16/10] bg-slate-100 overflow-hidden">
                    <FittedThumbnail
                      src={getImages(evt)[0] || ASSETS.eventMeet}
                      alt={evt.title}
                      fallbackLabel={evt.title}
                      imgClassName="group-hover:scale-[1.02] transition-transform duration-300"
                    />
                    {getImages(evt).length > 1 ? (
                      <span className="absolute bottom-2 right-2 px-2 py-0.5 text-[11px] font-bold bg-slate-900/80 text-white rounded-md tabular-nums">
                        +{toBnDigits(getImages(evt).length - 1)} ছবি
                      </span>
                    ) : null}
                  </div>
                  <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 tabular-nums">
                        <span>{formatBnDate(evt.date)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{evt.time}</span>
                        <span aria-hidden="true">·</span>
                        <span>{toBnDigits(evt.rsvpCount)} জন আগ্রহী</span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-slate-500">
                          <Eye className="w-3.5 h-3.5 text-slate-400" />
                          <span>({toBnDigits(evt.viewCount ?? 0)} জন দেখেছেন)</span>
                        </span>
                      </div>
                      <h3 className="text-lg font-bold text-slate-900 group-hover:text-blue-700 transition-colors line-clamp-2">
                        {evt.title}
                      </h3>
                      <p className="text-sm text-slate-600 leading-relaxed line-clamp-2">
                        {evt.description}
                      </p>
                    </div>
                    <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
                      <span className="truncate pr-3">স্থান: {evt.location}</span>
                      <span className="font-semibold text-blue-700 whitespace-nowrap shrink-0">
                        বিস্তারিত →
                      </span>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Recent Notices */}
      <section className="defer-section py-16 lg:py-20 bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
            <div>
              <p className="text-xs font-medium text-blue-700 mb-1.5">কেন্দ্রীয় ঘোষণা</p>
              <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
                সাম্প্রতিক নোটিশ
              </h2>
            </div>
            <button
              type="button"
              onClick={() => navigate('/notices')}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-800 hover:underline whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
            >
              <span>
                সকল নোটিশ দেখুন
                {state.notices.length > 3 ? ` (${toBnDigits(state.notices.length)})` : ''}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {isBootstrapping && recentNotices.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-200">
              {[0, 1, 2].map((i) => (
                <div key={i} className="p-6 space-y-2.5 animate-pulse">
                  <div className="h-3 w-28 bg-slate-200 rounded" />
                  <div className="h-5 w-2/3 bg-slate-200 rounded" />
                  <div className="h-4 w-full bg-slate-100 rounded" />
                </div>
              ))}
            </div>
          ) : recentNotices.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-600">
              এখনও কোনো নোটিশ নেই
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-200">
              {recentNotices.map((notice) => (
                <div
                  key={notice.id}
                  onClick={() => setActiveNotice(notice)}
                  className="group p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors cursor-pointer"
                >
                  <div className="space-y-1.5 max-w-3xl">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 tabular-nums">
                      <span>{formatBnDate(notice.date)}</span>
                      {notice.time ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{notice.time}</span>
                        </>
                      ) : null}
                      {notice.location ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{notice.location}</span>
                        </>
                      ) : null}
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 text-slate-500">
                        <Eye className="w-3.5 h-3.5 text-slate-400" />
                        <span>({toBnDigits(notice.viewCount ?? 0)} জন দেখেছেন)</span>
                      </span>
                    </div>
                    <h3 className="text-lg font-semibold text-slate-900 group-hover:text-blue-700 transition-colors">
                      {notice.title}
                    </h3>
                    {notice.description?.trim() ? (
                      <p className="text-sm text-slate-600 line-clamp-2 leading-relaxed whitespace-pre-line break-words">
                        {notice.description}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-3 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => setActiveNotice(notice)}
                      className="px-4 py-2 min-h-[40px] text-xs font-semibold text-slate-800 border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      বিস্তারিত দেখুন
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Organization Rules — Editorial 2-column layout */}
      <section className="defer-section py-16 lg:py-20 bg-slate-50 border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
            <div className="lg:col-span-4 space-y-5">
              <ResilientImage
                src={state.settings.logoUrl || ASSETS.crest}
                fallbackSrc={ASSETS.crest}
                alt="সংগঠনের প্রতীক"
                className="w-20 h-20 rounded-lg border border-slate-200 p-2 bg-white object-contain"
              />
              <div>
                <p className="text-xs font-medium text-blue-700 mb-1.5">গঠনতন্ত্র ও শৃঙ্খলা</p>
                <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
                  সংগঠনের নিয়মাবলী
                </h2>
              </div>
              <p className="text-sm text-slate-600 leading-relaxed">
                চিরকুমার সংঘ বাংলাদেশ-এর প্রতিটি সদস্যের জন্য নিম্নোক্ত নীতিমালা অনুসরণ করা বাধ্যতামূলক। পারস্পরিক শ্রদ্ধা, ভ্রাতৃত্ব ও শৃঙ্খলাই আমাদের মূল শক্তি।
              </p>
            </div>

            <ol className="lg:col-span-8 divide-y divide-slate-200 border-t border-b border-slate-200">
              {ORGANIZATION_RULES.map((rule, idx) => (
                <li key={idx} className="py-5 flex items-baseline gap-5">
                  <span className="text-sm font-bold text-blue-700 tabular-nums w-7 shrink-0">
                    ০{toBnDigits(idx + 1)}.
                  </span>
                  <p className="text-base text-slate-800 leading-relaxed">{rule}</p>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      {/* Join CTA Band */}
      <section className="defer-section py-16 lg:py-20 bg-slate-900 text-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col lg:flex-row lg:items-center justify-between gap-8">
          <div className="space-y-3 max-w-2xl">
            <h2 className="text-2xl sm:text-4xl font-bold tracking-tight">
              আমাদের সাথে যোগ দিন
            </h2>
            <p className="text-base text-slate-300 leading-relaxed">
              আপনার তথ্য জমা দিয়ে আমাদের সংগঠনের অংশ হন। সারাদেশের অবিবাহিত ও স্বাধীনচেতা বন্ধুদের সাথে যুক্ত হয়ে গড়ে তুলুন একটি প্রাণবন্ত পরিবার।
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => navigate('/biodata')}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 min-h-[44px] text-sm font-semibold text-slate-900 bg-white rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>এখনই যোগ দিন</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => navigate('/donate')}
              className="inline-flex items-center justify-center px-6 py-3 min-h-[44px] text-sm font-semibold text-white border border-slate-600 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
            >
              অবদান রাখুন
            </button>
          </div>
        </div>
      </section>

      {/* Notice Detail Modal */}
      {currentActiveNotice ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="home-notice-title"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setActiveNotice(null)}
        >
          <div
            className="bg-white rounded-xl border border-slate-200 max-w-2xl w-full p-6 sm:p-8 space-y-5 shadow-lg max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 tabular-nums">
                <span className="inline-flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" />
                  {formatBnDate(currentActiveNotice.date)}
                </span>
                {currentActiveNotice.time ? (
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    {currentActiveNotice.time}
                  </span>
                ) : null}
                {currentActiveNotice.location ? (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" />
                    {currentActiveNotice.location}
                  </span>
                ) : null}
                <span className="inline-flex items-center gap-1 text-slate-500">
                  <Eye className="w-3.5 h-3.5 text-slate-400" />
                  <span>({toBnDigits(currentActiveNotice.viewCount ?? 0)} জন দেখেছেন)</span>
                </span>
              </div>
              <h3 id="home-notice-title" className="text-xl font-bold text-slate-900">
                {currentActiveNotice.title}
              </h3>
            </div>

            <ImageGalleryViewer
              images={getImages(currentActiveNotice)}
              title={currentActiveNotice.title}
              aspectClass="max-h-64"
              onOpenPreview={(idx) => setPreviewNoticeState({ item: currentActiveNotice, index: idx })}
            />

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-2 max-h-[40vh] overflow-y-auto">
              <p className="text-xs font-semibold text-slate-500">বিবরণ</p>
              {currentActiveNotice.description?.trim() ? (
                <p className="text-sm sm:text-base text-slate-800 leading-relaxed whitespace-pre-line break-words">
                  {currentActiveNotice.description}
                </p>
              ) : (
                <p className="text-sm text-slate-500 italic">
                  {currentActiveNotice.pdfName
                    ? 'এই নোটিশের বিস্তারিত তথ্য সংযুক্ত PDF ফাইলে রয়েছে।'
                    : 'এই নোটিশের কোনো অতিরিক্ত বিবরণ যুক্ত করা হয়নি।'}
                </p>
              )}
            </div>

            <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {hasNoticeAttachment(currentActiveNotice) ? (
                  <button
                    type="button"
                    onClick={() => setPreviewNoticeState({ item: currentActiveNotice, index: 0 })}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-slate-800 border border-slate-300 bg-white rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>প্রিভিউ দেখুন</span>
                  </button>
                ) : null}

                <button
                  type="button"
                  onClick={() => triggerNoticeDownload(currentActiveNotice)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-blue-700 border border-blue-200 bg-blue-50 rounded-lg hover:bg-blue-100 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>
                    {currentActiveNotice.pdfName
                      ? 'PDF ডাউনলোড'
                      : getImages(currentActiveNotice).length > 0
                        ? 'ছবি ডাউনলোড'
                        : 'ডাউনলোড'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setShareNotice(currentActiveNotice)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-emerald-700 border border-emerald-200 bg-emerald-50 rounded-lg hover:bg-emerald-100 transition-colors cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>শেয়ার করুন</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setActiveNotice(null)}
                className="px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                বন্ধ করুন
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <ShareModal
        isOpen={Boolean(shareNotice)}
        onClose={() => setShareNotice(null)}
        title={shareNotice?.title || ''}
        summary={shareNotice?.description?.slice(0, 140)}
        url={
          shareNotice
            ? buildShareUrl(`/notices/${encodeURIComponent(shareNotice.id)}`)
            : ''
        }
      />

      <AttachmentPreviewModal
        isOpen={Boolean(previewNoticeState)}
        onClose={() => setPreviewNoticeState(null)}
        title={previewNoticeState?.item.title || ''}
        images={previewNoticeState ? getImages(previewNoticeState.item) : undefined}
        initialImageIndex={previewNoticeState?.index || 0}
        pdfUrl={previewNoticeState ? getNoticePdfInlineUrl(previewNoticeState.item) : undefined}
        pdfName={previewNoticeState?.item.pdfName}
        onDownloadPdf={
          previewNoticeState && (previewNoticeState.item.pdfName || previewNoticeState.item.pdfDataUrl)
            ? () => triggerNoticeDownload({ ...previewNoticeState.item, imageUrl: undefined })
            : undefined
        }
      />
    </div>
  );
}
