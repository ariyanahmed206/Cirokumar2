import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Eye,
  MapPin,
  Share2,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { ASSETS, OFFICIAL_SLOGANS, ORGANIZATION_RULES } from '../data/seed';
import {
  formatBnDate,
  toBnDigits,
  triggerImageDownload,
  triggerNoticeDownload,
} from '../utils/bengali';
import { ResilientImage } from '../components/ResilientImage';
import {
  AttachmentPreviewModal,
  ImageGalleryViewer,
  ShareModal,
} from '../components/ShareAndPreview';
import { NoticeItem } from '../types';

interface HomePageProps {
  navigate: (path: string) => void;
}

export function HomePage({ navigate }: HomePageProps) {
  const { state, isBootstrapping } = useStore();
  const [sloganIndex, setSloganIndex] = useState(0);
  const [heroSlideIndex, setHeroSlideIndex] = useState(0);
  const [activeNotice, setActiveNotice] = useState<NoticeItem | null>(null);
  const [shareNotice, setShareNotice] = useState<NoticeItem | null>(null);
  const [previewNoticeState, setPreviewNoticeState] = useState<{
    item: NoticeItem;
    index: number;
  } | null>(null);

  const heroSlides =
    state.settings.heroImages && state.settings.heroImages.length > 0
      ? state.settings.heroImages
      : [ASSETS.hero];

  useEffect(() => {
    const timer = window.setInterval(() => {
      setSloganIndex((prev) => (prev + 1) % OFFICIAL_SLOGANS.length);
    }, 5200);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    setHeroSlideIndex(0);
    if (heroSlides.length <= 1) return;
    const timer = window.setInterval(() => {
      setHeroSlideIndex((prev) => (prev + 1) % heroSlides.length);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [heroSlides.length]);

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

  return (
    <div>
      {/* Hero Section — Balanced 2-column split */}
      <section className="border-b border-slate-200 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-between space-y-8">
              <div className="space-y-5">
                <p className="text-xs sm:text-sm font-medium text-blue-700">
                  অফিসিয়াল ওয়েবসাইট · প্রতিষ্ঠিত ২০২৫ · বাংলাদেশ
                </p>

                <h1
                  className="font-bold tracking-tight text-slate-900 leading-[1.15]"
                  style={{ fontSize: 'clamp(2.25rem, 4vw, 3.6rem)' }}
                >
                  চিরকুমার সংঘ বাংলাদেশ
                </h1>

                <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl">
                  চিরকুমার সংঘ এর অফিসিয়াল ওয়েবসাইটে আপনাকে স্বাগতম। যারা স্বাধীনতাকে ভালোবাসেন, তাদের জন্য একটি বিশেষ প্ল্যাটফর্ম।
                </p>

                {/* Rotating Official Slogan Box */}
                <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-5">
                  <div className="flex items-center justify-between gap-4 mb-2">
                    <span className="text-xs font-medium text-slate-500">
                      মূলমন্ত্র {toBnDigits(sloganIndex + 1)} / {toBnDigits(OFFICIAL_SLOGANS.length)}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          setSloganIndex((prev) => (prev - 1 + OFFICIAL_SLOGANS.length) % OFFICIAL_SLOGANS.length)
                        }
                        aria-label="পূর্ববর্তী স্লোগান"
                        className="w-8 h-8 inline-flex items-center justify-center rounded-md text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 transition-colors cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setSloganIndex((prev) => (prev + 1) % OFFICIAL_SLOGANS.length)}
                        aria-label="পরবর্তী স্লোগান"
                        className="w-8 h-8 inline-flex items-center justify-center rounded-md text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 transition-colors cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <p className="font-serif text-lg sm:text-xl font-semibold text-slate-900 leading-snug min-h-[3.25rem]">
                    “{OFFICIAL_SLOGANS[sloganIndex]}”
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => navigate('/biodata')}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 min-h-[44px] text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 active:scale-[0.99] transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>বায়োডাটা জমা দিন</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/members')}
                  className="inline-flex items-center justify-center px-6 py-3 min-h-[44px] text-sm font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 hover:border-slate-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  সদস্যদের দেখুন
                </button>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative h-72 sm:h-96 lg:h-full min-h-[340px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                {heroSlides.map((src, idx) => (
                  <div
                    key={`${idx}-${src.slice(0, 32)}`}
                    aria-hidden={idx !== heroSlideIndex}
                    className={`absolute inset-0 transition-opacity duration-300 ${
                      idx === heroSlideIndex ? 'opacity-100 z-10' : 'opacity-0 z-0 pointer-events-none'
                    }`}
                  >
                    <ResilientImage
                      src={src}
                      alt={`চিরকুমার সংঘ বাংলাদেশ — ছবি ${toBnDigits(idx + 1)}`}
                      fallbackLabel="চিরকুমার সংঘ বাংলাদেশ"
                      priority={idx === 0}
                      className="w-full h-full object-cover"
                    />
                  </div>
                ))}
                <div className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/80 via-black/35 to-transparent p-5 sm:p-6 flex items-end justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-white">
                      বন্ধুত্ব, ভ্রাতৃত্ব ও চিন্তার স্বাধীনতা
                    </p>
                    <p className="text-xs text-slate-200 mt-0.5">
                      সাপ্তাহিক আড্ডা · বার্ষিক ভ্রমণ · সারাদেশব্যাপী নেটওয়ার্ক
                    </p>
                  </div>
                  {heroSlides.length > 1 ? (
                    <div className="flex items-center gap-1.5 shrink-0 pb-1">
                      {heroSlides.map((_, idx) => (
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

      {/* Recent News — Directly above Upcoming Events & Meetings */}
      <section className="py-16 lg:py-20 bg-white border-b border-slate-200">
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
                    <ResilientImage
                      src={getImages(post)[0] || ASSETS.hero}
                      alt={post.title}
                      fallbackLabel={post.title}
                      className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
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
      <section className="py-16 lg:py-20 bg-slate-50 border-b border-slate-200">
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
                    <ResilientImage
                      src={getImages(evt)[0] || ASSETS.eventMeet}
                      alt={evt.title}
                      fallbackLabel={evt.title}
                      className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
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
      <section className="py-16 lg:py-20 bg-white border-b border-slate-200">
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
      <section className="py-16 lg:py-20 bg-slate-50 border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
            <div className="lg:col-span-4 space-y-5">
              <ResilientImage
                src={state.settings.logoUrl || ASSETS.crest}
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
      <section className="py-16 lg:py-20 bg-slate-900 text-white">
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
      {activeNotice ? (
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
                  {formatBnDate(activeNotice.date)}
                </span>
                {activeNotice.time ? (
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    {activeNotice.time}
                  </span>
                ) : null}
                {activeNotice.location ? (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" />
                    {activeNotice.location}
                  </span>
                ) : null}
              </div>
              <h3 id="home-notice-title" className="text-xl font-bold text-slate-900">
                {activeNotice.title}
              </h3>
            </div>

            <ImageGalleryViewer
              images={getImages(activeNotice)}
              title={activeNotice.title}
              aspectClass="max-h-64"
              onOpenPreview={(idx) => setPreviewNoticeState({ item: activeNotice, index: idx })}
            />

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-2 max-h-[40vh] overflow-y-auto">
              <p className="text-xs font-semibold text-slate-500">বিবরণ</p>
              {activeNotice.description?.trim() ? (
                <p className="text-sm sm:text-base text-slate-800 leading-relaxed whitespace-pre-line break-words">
                  {activeNotice.description}
                </p>
              ) : (
                <p className="text-sm text-slate-500 italic">
                  {activeNotice.pdfName
                    ? 'এই নোটিশের বিস্তারিত তথ্য সংযুক্ত PDF ফাইলে রয়েছে।'
                    : 'এই নোটিশের কোনো অতিরিক্ত বিবরণ যুক্ত করা হয়নি।'}
                </p>
              )}
            </div>

            <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {hasNoticeAttachment(activeNotice) ? (
                  <button
                    type="button"
                    onClick={() => setPreviewNoticeState({ item: activeNotice, index: 0 })}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-slate-800 border border-slate-300 bg-white rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>প্রিভিউ দেখুন</span>
                  </button>
                ) : null}

                <button
                  type="button"
                  onClick={() => triggerNoticeDownload(activeNotice)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-blue-700 border border-blue-200 bg-blue-50 rounded-lg hover:bg-blue-100 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>
                    {activeNotice.pdfName
                      ? 'PDF ডাউনলোড'
                      : getImages(activeNotice).length > 0
                        ? 'ছবি ডাউনলোড'
                        : 'ডাউনলোড'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setShareNotice(activeNotice)}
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
            ? `${window.location.origin}/notices/${encodeURIComponent(shareNotice.id)}`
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
