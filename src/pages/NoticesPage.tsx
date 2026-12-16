import { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Clock,
  Download,
  Eye,
  FileText,
  Image as ImageIcon,
  MapPin,
  Search,
  Share2,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import {
  formatBnDate,
  toBnDigits,
  triggerImageDownload,
  triggerNoticeDownload,
} from '../utils/bengali';
import { buildShareUrl } from '../utils/shareUrl';
import { NoticeItem } from '../types';
import { FittedThumbnail } from '../components/ResilientImage';
import {
  AttachmentPreviewModal,
  ImageGalleryViewer,
  ShareModal,
} from '../components/ShareAndPreview';

interface NoticesPageProps {
  selectedNoticeId?: string;
  navigate?: (path: string) => void;
}

export function NoticesPage({ selectedNoticeId, navigate }: NoticesPageProps) {
  const { state, isBootstrapping, recordContentViews } = useStore();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<NoticeItem | null>(null);
  const [shareTarget, setShareTarget] = useState<NoticeItem | null>(null);
  const [previewState, setPreviewState] = useState<{ item: NoticeItem; index: number } | null>(null);

  useEffect(() => {
    if (!selectedNoticeId) {
      setSelected(null);
      return;
    }
    const found = state.notices.find((n) => n.id === selectedNoticeId) || null;
    setSelected(found);
  }, [selectedNoticeId, state.notices]);

  useEffect(() => {
    if (selected?.title) {
      document.title = `${selected.title} — চিরকুমার সংঘ বাংলাদেশ`;
    }
  }, [selected]);

  useEffect(() => {
    if (selected?.id) {
      recordContentViews([{ kind: 'notice', id: selected.id }]);
    }
  }, [selected?.id, recordContentViews]);

  const openNotice = (notice: NoticeItem) => {
    setSelected(notice);
    if (navigate) {
      navigate(`/notices/${encodeURIComponent(notice.id)}`);
    }
  };

  const closeNotice = () => {
    setSelected(null);
    if (navigate && selectedNoticeId) {
      navigate('/notices');
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return state.notices;
    return state.notices.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.description.toLowerCase().includes(q) ||
        (n.location || '').toLowerCase().includes(q),
    );
  }, [state.notices, query]);

  const getNoticeShareUrl = (notice: NoticeItem) =>
    buildShareUrl(`/notices/${encodeURIComponent(notice.id)}`);

  const getNoticePdfInlineUrl = (notice: NoticeItem) => {
    if (notice.pdfDataUrl) return notice.pdfDataUrl;
    if (notice.pdfName) return `/api/notices/${encodeURIComponent(notice.id)}/pdf?inline=1`;
    return undefined;
  };

  const getNoticeImages = (notice: NoticeItem): string[] => {
    if (notice.images && notice.images.length > 0) return notice.images;
    return notice.imageUrl ? [notice.imageUrl] : [];
  };

  const hasAttachment = (notice: NoticeItem) =>
    Boolean(getNoticeImages(notice).length > 0 || notice.pdfName || notice.pdfDataUrl);

  return (
    <section className="py-12 lg:py-16">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200">
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-blue-700 tabular-nums">
              মোট নোটিশ: {toBnDigits(state.notices.length)} টি
            </p>
            <h1 className="text-3xl font-bold text-slate-900 tracking-tight">নোটিশ বোর্ড</h1>
            <p className="text-sm text-slate-600">
              কেন্দ্রীয় কার্যনির্বাহী কমিটির অফিসিয়াল ঘোষণা ও নির্দেশাবলী।
            </p>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="নোটিশ খুঁজুন..."
              className="w-full pl-10 pr-4 py-2.5 min-h-[42px] text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
            />
          </div>
        </div>

        {selectedNoticeId && !selected && !isBootstrapping ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-amber-900">এই লিংকের নোটিশটি খুঁজে পাওয়া যায়নি বা মুছে ফেলা হয়েছে।</p>
            <button
              type="button"
              onClick={closeNotice}
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              সকল নোটিশ দেখুন
            </button>
          </div>
        ) : null}

        {filtered.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-12 text-center text-sm text-slate-600">
            কোনো নোটিশ পাওয়া যায়নি
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-200">
            {filtered.map((notice) => (
              <article
                key={notice.id}
                onClick={() => openNotice(notice)}
                className="group p-6 space-y-3 hover:bg-slate-50/70 transition-colors cursor-pointer"
              >
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 tabular-nums">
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
                  {notice.pdfName ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 text-blue-700 font-medium">
                        <FileText className="w-3.5 h-3.5" />
                        PDF সংযুক্ত
                      </span>
                    </>
                  ) : null}
                  {getNoticeImages(notice).length > 0 ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                        <ImageIcon className="w-3.5 h-3.5" />
                        {getNoticeImages(notice).length > 1
                          ? `${toBnDigits(getNoticeImages(notice).length)}টি ছবি`
                          : 'ছবি সংযুক্ত'}
                      </span>
                    </>
                  ) : null}
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-slate-500">
                    <Eye className="w-3.5 h-3.5 text-slate-400" />
                    <span>({toBnDigits(notice.viewCount ?? 0)} জন দেখেছেন)</span>
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-2 flex-1 min-w-0">
                    <h2 className="text-xl font-bold text-slate-900 group-hover:text-blue-700 transition-colors">
                      {notice.title}
                    </h2>
                    {notice.description?.trim() ? (
                      <p className="text-sm sm:text-base text-slate-600 leading-relaxed whitespace-pre-line break-words line-clamp-3">
                        {notice.description}
                      </p>
                    ) : null}
                  </div>
                  {getNoticeImages(notice).length > 0 ? (
                    <div className="relative w-full sm:w-36 aspect-[16/10] rounded-lg overflow-hidden border border-slate-200 bg-slate-100 shrink-0">
                      <FittedThumbnail
                        src={getNoticeImages(notice)[0]}
                        alt={notice.title}
                        fallbackLabel={notice.title}
                      />
                      {getNoticeImages(notice).length > 1 ? (
                        <span className="absolute bottom-1.5 right-1.5 px-2 py-0.5 text-[11px] font-bold bg-slate-900/80 text-white rounded-md tabular-nums">
                          +{toBnDigits(getNoticeImages(notice).length - 1)} ছবি
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                <div
                  className="pt-2 flex flex-wrap items-center gap-2.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => openNotice(notice)}
                    className="px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    বিস্তারিত দেখুন
                  </button>
                  {hasAttachment(notice) ? (
                    <button
                      type="button"
                      onClick={() => {
                        recordContentViews([{ kind: 'notice', id: notice.id }]);
                        setPreviewState({ item: notice, index: 0 });
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>প্রিভিউ</span>
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => {
                      recordContentViews([{ kind: 'notice', id: notice.id }]);
                      triggerNoticeDownload(notice);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>ডাউনলোড</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShareTarget(notice)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>শেয়ার</span>
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Notice Detail Modal */}
      {selected ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="notice-modal-title"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={closeNotice}
        >
          <div
            className="bg-white rounded-xl border border-slate-200 max-w-2xl w-full p-6 sm:p-8 space-y-5 shadow-lg max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 tabular-nums">
                <span className="inline-flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" />
                  {formatBnDate(selected.date)}
                </span>
                {selected.time ? (
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    {selected.time}
                  </span>
                ) : null}
                {selected.location ? (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" />
                    {selected.location}
                  </span>
                ) : null}
                <span className="inline-flex items-center gap-1 text-slate-500">
                  <Eye className="w-3.5 h-3.5 text-slate-400" />
                  <span>({toBnDigits(selected.viewCount ?? 0)} জন দেখেছেন)</span>
                </span>
              </div>
              <h3 id="notice-modal-title" className="text-xl font-bold text-slate-900">
                {selected.title}
              </h3>
            </div>

            <ImageGalleryViewer
              images={getNoticeImages(selected)}
              title={selected.title}
              onOpenPreview={(idx) => setPreviewState({ item: selected, index: idx })}
            />

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-2">
              <p className="text-xs font-semibold text-slate-500">বিবরণ</p>
              {selected.description?.trim() ? (
                <p className="text-sm sm:text-base text-slate-800 leading-relaxed whitespace-pre-line break-words">
                  {selected.description}
                </p>
              ) : (
                <p className="text-sm text-slate-500 italic">
                  {selected.pdfName
                    ? 'এই নোটিশের বিস্তারিত তথ্য সংযুক্ত PDF ফাইলে রয়েছে।'
                    : 'এই নোটিশের কোনো অতিরিক্ত বিবরণ যুক্ত করা হয়নি।'}
                </p>
              )}
            </div>

            <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {hasAttachment(selected) ? (
                  <button
                    type="button"
                    onClick={() => setPreviewState({ item: selected, index: 0 })}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-slate-800 border border-slate-300 bg-white rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>প্রিভিউ দেখুন</span>
                  </button>
                ) : null}

                <button
                  type="button"
                  onClick={() => triggerNoticeDownload(selected)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-blue-700 border border-blue-200 bg-blue-50 rounded-lg hover:bg-blue-100 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>
                    {selected.pdfName
                      ? 'PDF ডাউনলোড'
                      : getNoticeImages(selected).length > 0
                        ? 'ছবি ডাউনলোড'
                        : 'ডাউনলোড'}
                  </span>
                </button>

                {selected.pdfName && getNoticeImages(selected).length > 0 ? (
                  <button
                    type="button"
                    onClick={() => triggerImageDownload(getNoticeImages(selected)[0], selected.title)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-blue-700 border border-blue-200 bg-white rounded-lg hover:bg-blue-50 cursor-pointer"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>ছবি ডাউনলোড</span>
                  </button>
                ) : null}

                <button
                  type="button"
                  onClick={() => setShareTarget(selected)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-emerald-700 border border-emerald-200 bg-emerald-50 rounded-lg hover:bg-emerald-100 cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>শেয়ার করুন</span>
                </button>
              </div>

              <button
                type="button"
                onClick={closeNotice}
                className="px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                বন্ধ করুন
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <ShareModal
        isOpen={Boolean(shareTarget)}
        onClose={() => setShareTarget(null)}
        title={shareTarget?.title || ''}
        summary={shareTarget?.description?.slice(0, 140)}
        url={shareTarget ? getNoticeShareUrl(shareTarget) : ''}
      />

      <AttachmentPreviewModal
        isOpen={Boolean(previewState)}
        onClose={() => setPreviewState(null)}
        title={previewState?.item.title || ''}
        images={previewState ? getNoticeImages(previewState.item) : undefined}
        initialImageIndex={previewState?.index || 0}
        pdfUrl={previewState ? getNoticePdfInlineUrl(previewState.item) : undefined}
        pdfName={previewState?.item.pdfName}
        onDownloadPdf={
          previewState && (previewState.item.pdfName || previewState.item.pdfDataUrl)
            ? () => triggerNoticeDownload({ ...previewState.item, imageUrl: undefined })
            : undefined
        }
      />
    </section>
  );
}
