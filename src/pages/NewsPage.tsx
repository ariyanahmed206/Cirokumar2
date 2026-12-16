import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Download,
  Eye,
  Newspaper,
  Search,
  Share2,
  User,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatBnDate, toBnDigits, triggerImageDownload } from '../utils/bengali';
import { buildShareUrl } from '../utils/shareUrl';
import { NewsItem } from '../types';
import { FittedThumbnail } from '../components/ResilientImage';
import {
  AttachmentPreviewModal,
  ImageGalleryViewer,
  ShareModal,
} from '../components/ShareAndPreview';

interface NewsPageProps {
  selectedNewsId?: string;
  navigate: (path: string) => void;
}

export function NewsPage({ selectedNewsId, navigate }: NewsPageProps) {
  const { state, isBootstrapping, recordContentViews } = useStore();
  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('সকল');
  const [shareTarget, setShareTarget] = useState<NewsItem | null>(null);
  const [previewState, setPreviewState] = useState<{ item: NewsItem; index: number } | null>(null);

  const newsList = state.news || [];

  const activeArticle = useMemo(() => {
    if (!selectedNewsId) return null;
    return newsList.find((n) => n.id === selectedNewsId) || null;
  }, [selectedNewsId, newsList]);

  useEffect(() => {
    if (activeArticle?.title) {
      document.title = `${activeArticle.title} — চিরকুমার সংঘ বাংলাদেশ`;
    }
  }, [activeArticle]);

  useEffect(() => {
    if (activeArticle?.id) {
      recordContentViews([{ kind: 'news', id: activeArticle.id }]);
    }
  }, [activeArticle?.id, recordContentViews]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    newsList.forEach((n) => {
      if (n.category?.trim()) set.add(n.category.trim());
    });
    return ['সকল', ...Array.from(set)];
  }, [newsList]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return newsList.filter((item) => {
      const catOk = selectedCategory === 'সকল' || item.category === selectedCategory;
      if (!catOk) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.content.toLowerCase().includes(q) ||
        (item.author || '').toLowerCase().includes(q) ||
        (item.category || '').toLowerCase().includes(q)
      );
    });
  }, [newsList, query, selectedCategory]);

  const getNewsUrl = (post: NewsItem) =>
    buildShareUrl(`/news/${encodeURIComponent(post.id)}`);

  const getNewsImages = (post: NewsItem): string[] => {
    if (post.images && post.images.length > 0) return post.images;
    if (post.imageUrl) return [post.imageUrl];
    return [];
  };

  const getThumbnail = (post: NewsItem) => getNewsImages(post)[0];

  // Dedicated Single Article View (/news/:id)
  if (selectedNewsId) {
    if (!activeArticle && !isBootstrapping) {
      return (
        <section className="py-16">
          <div className="max-w-3xl mx-auto px-4 sm:px-6 text-center space-y-4">
            <h1 className="text-2xl font-bold text-slate-900">নিউজ পোস্টটি খুঁজে পাওয়া যায়নি</h1>
            <p className="text-sm text-slate-600">
              সম্ভবত এই নিউজটি সরানো হয়েছে অথবা লিংকটি সঠিক নয়।
            </p>
            <button
              type="button"
              onClick={() => navigate('/news')}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>সকল নিউজে ফিরে যান</span>
            </button>
          </div>
        </section>
      );
    }

    if (!activeArticle) {
      return (
        <section className="py-20">
          <div className="max-w-3xl mx-auto px-4 text-center text-sm text-slate-600">
            নিউজ লোড হচ্ছে...
          </div>
        </section>
      );
    }

    const otherNews = newsList.filter((n) => n.id !== activeArticle.id).slice(0, 3);

    return (
      <section className="py-10 lg:py-14 bg-white">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 space-y-8">
          <button
            type="button"
            onClick={() => navigate('/news')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>সকল নিউজ</span>
          </button>

          <article className="space-y-6">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 tabular-nums">
                <span className="px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 font-semibold border border-blue-200">
                  {activeArticle.category || 'সংবাদ'}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" />
                  {formatBnDate(activeArticle.publishedAt)}
                </span>
                {activeArticle.author ? (
                  <span className="inline-flex items-center gap-1">
                    <User className="w-3.5 h-3.5" />
                    {activeArticle.author}
                  </span>
                ) : null}
                <span className="inline-flex items-center gap-1 text-slate-500">
                  <Eye className="w-3.5 h-3.5 text-slate-400" />
                  <span>({toBnDigits(activeArticle.viewCount ?? 0)} জন দেখেছেন)</span>
                </span>
              </div>

              <h1 className="text-2xl sm:text-4xl font-bold text-slate-900 tracking-tight leading-snug">
                {activeArticle.title}
              </h1>

              {activeArticle.summary ? (
                <p className="text-base sm:text-lg text-slate-600 leading-relaxed font-medium">
                  {activeArticle.summary}
                </p>
              ) : null}
            </div>

            {getNewsImages(activeArticle).length > 0 ? (
              <ImageGalleryViewer
                images={getNewsImages(activeArticle)}
                title={activeArticle.title}
                aspectClass="max-h-[680px]"
                contain={true}
                onOpenPreview={(idx) => setPreviewState({ item: activeArticle, index: idx })}
              />
            ) : null}

            {/* Action toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-y border-slate-200">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShareTarget(activeArticle)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>শেয়ার করুন</span>
                </button>
                {getNewsImages(activeArticle).length > 0 ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setPreviewState({ item: activeArticle, index: 0 })}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-slate-800 border border-slate-300 bg-white rounded-lg hover:bg-slate-50 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>ছবি প্রিভিউ</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const thumb = getThumbnail(activeArticle);
                        if (thumb) triggerImageDownload(thumb, activeArticle.title);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-blue-700 border border-blue-200 bg-blue-50 rounded-lg hover:bg-blue-100 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>ছবি ডাউনলোড</span>
                    </button>
                  </>
                ) : null}
              </div>
            </div>

            <div className="prose prose-slate max-w-none">
              <div className="text-base sm:text-lg text-slate-800 leading-relaxed whitespace-pre-line break-words">
                {activeArticle.content}
              </div>
            </div>
          </article>

          {otherNews.length > 0 ? (
            <div className="pt-8 border-t border-slate-200 space-y-4">
              <h2 className="text-lg font-bold text-slate-900">আরও পড়ুন</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {otherNews.map((item) => (
                  <article
                    key={item.id}
                    onClick={() => navigate(`/news/${encodeURIComponent(item.id)}`)}
                    className="rounded-xl border border-slate-200 bg-white overflow-hidden hover:border-slate-300 transition-colors cursor-pointer flex flex-col"
                  >
                    <div className="aspect-[16/10] bg-slate-100 overflow-hidden">
                      <FittedThumbnail
                        src={getThumbnail(item)}
                        alt={item.title}
                        fallbackLabel={item.title}
                      />
                    </div>
                    <div className="p-3.5 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-blue-700 font-semibold">
                          {item.category || 'সংবাদ'}
                        </span>
                        <span className="text-slate-500 tabular-nums">
                          ({toBnDigits(item.viewCount ?? 0)} জন দেখেছেন)
                        </span>
                      </div>
                      <h3 className="text-sm font-bold text-slate-900 line-clamp-2">
                        {item.title}
                      </h3>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <ShareModal
          isOpen={Boolean(shareTarget)}
          onClose={() => setShareTarget(null)}
          title={shareTarget?.title || ''}
          summary={shareTarget?.summary || shareTarget?.content?.slice(0, 140)}
          url={shareTarget ? getNewsUrl(shareTarget) : ''}
        />

        <AttachmentPreviewModal
          isOpen={Boolean(previewState)}
          onClose={() => setPreviewState(null)}
          title={previewState?.item.title || ''}
          images={previewState ? getNewsImages(previewState.item) : undefined}
          initialImageIndex={previewState?.index || 0}
        />
      </section>
    );
  }

  // Main News Feed (/news)
  return (
    <section className="py-12 lg:py-16">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200">
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-blue-700 tabular-nums">
              মোট নিউজ: {toBnDigits(newsList.length)} টি
            </p>
            <h1 className="text-3xl font-bold text-slate-900 tracking-tight flex items-center gap-2.5">
              <Newspaper className="w-7 h-7 text-blue-700" />
              <span>নিউজ ও প্রতিবেদন</span>
            </h1>
            <p className="text-sm text-slate-600">
              চিরকুমার সংঘ বাংলাদেশ-এর সর্বশেষ সংবাদ, ঘোষণা ও বিশেষ প্রতিবেদন।
            </p>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="নিউজ খুঁজুন..."
              className="w-full pl-10 pr-4 py-2.5 min-h-[42px] text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
            />
          </div>
        </div>

        {categories.length > 1 ? (
          <div className="flex flex-wrap items-center gap-2">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  selectedCategory === cat
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        ) : null}

        {filtered.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-12 text-center text-sm text-slate-600">
            কোনো নিউজ পোস্ট পাওয়া যায়নি
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filtered.map((post) => (
              <article
                key={post.id}
                onClick={() => navigate(`/news/${encodeURIComponent(post.id)}`)}
                className="group rounded-xl border border-slate-200 bg-white overflow-hidden hover:border-slate-300 transition-colors cursor-pointer flex flex-col"
              >
                <div className="relative aspect-[16/10] bg-slate-100 overflow-hidden">
                  <FittedThumbnail
                    src={getThumbnail(post)}
                    alt={post.title}
                    fallbackLabel={post.title}
                    imgClassName="group-hover:scale-[1.02] transition-transform duration-300"
                  />
                  {getNewsImages(post).length > 1 ? (
                    <span className="absolute bottom-2 right-2 px-2 py-0.5 text-[11px] font-bold bg-slate-900/80 text-white rounded-md tabular-nums">
                      +{toBnDigits(getNewsImages(post).length - 1)} ছবি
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
                    <h2 className="text-lg font-bold text-slate-900 group-hover:text-blue-700 transition-colors line-clamp-2">
                      {post.title}
                    </h2>
                    <p className="text-sm text-slate-600 leading-relaxed line-clamp-3">
                      {post.summary || post.content}
                    </p>
                  </div>

                  <div
                    className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => navigate(`/news/${encodeURIComponent(post.id)}`)}
                      className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                    >
                      বিস্তারিত পড়ুন →
                    </button>
                    <button
                      type="button"
                      onClick={() => setShareTarget(post)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors cursor-pointer"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>শেয়ার</span>
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      <ShareModal
        isOpen={Boolean(shareTarget)}
        onClose={() => setShareTarget(null)}
        title={shareTarget?.title || ''}
        summary={shareTarget?.summary || shareTarget?.content?.slice(0, 140)}
        url={shareTarget ? getNewsUrl(shareTarget) : ''}
      />
    </section>
  );
}
