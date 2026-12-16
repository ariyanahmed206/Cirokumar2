import { useEffect, useState } from 'react';
import {
  Calendar,
  Check,
  Clock,
  Download,
  Eye,
  FileText,
  MapPin,
  Share2,
  Users,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { ASSETS } from '../data/seed';
import {
  formatBnDate,
  toBnDigits,
  triggerEventDownload,
  triggerImageDownload,
} from '../utils/bengali';
import { buildShareUrl } from '../utils/shareUrl';
import { EventItem } from '../types';
import { FittedThumbnail } from '../components/ResilientImage';
import {
  AttachmentPreviewModal,
  ImageGalleryViewer,
  ShareModal,
} from '../components/ShareAndPreview';

interface EventsPageProps {
  selectedEventId?: string;
  navigate?: (path: string) => void;
}

export function EventsPage({ selectedEventId, navigate }: EventsPageProps) {
  const { state, isBootstrapping, toggleEventRsvp, recordContentViews, showToast } = useStore();
  const [selected, setSelected] = useState<EventItem | null>(null);
  const [shareTarget, setShareTarget] = useState<EventItem | null>(null);
  const [previewState, setPreviewState] = useState<{ item: EventItem; index: number } | null>(null);

  useEffect(() => {
    if (!selectedEventId) {
      setSelected(null);
      return;
    }
    const found = state.events.find((ev) => ev.id === selectedEventId) || null;
    setSelected(found);
  }, [selectedEventId, state.events]);

  useEffect(() => {
    if (selected?.title) {
      document.title = `${selected.title} — চিরকুমার সংঘ বাংলাদেশ`;
    }
  }, [selected]);

  useEffect(() => {
    if (selected?.id) {
      recordContentViews([{ kind: 'event', id: selected.id }]);
    }
  }, [selected?.id, recordContentViews]);

  const openEvent = (evt: EventItem) => {
    setSelected(evt);
    if (navigate) {
      navigate(`/events/${encodeURIComponent(evt.id)}`);
    }
  };

  const closeEvent = () => {
    setSelected(null);
    if (navigate && selectedEventId) {
      navigate('/events');
    }
  };

  const handleRsvp = (id: string, title: string, alreadyGoing: boolean) => {
    recordContentViews([{ kind: 'event', id }]);
    toggleEventRsvp(id);
    showToast(
      alreadyGoing
        ? `“${title}” থেকে অংশগ্রহণ বাতিল করা হয়েছে`
        : `“${title}”-এ আপনার অংশগ্রহণ নিশ্চিত হয়েছে!`,
      alreadyGoing ? 'info' : 'success',
    );
  };

  const getEventShareUrl = (evt: EventItem) =>
    buildShareUrl(`/events/${encodeURIComponent(evt.id)}`);

  const getEventImages = (evt: EventItem, index = 0): string[] => {
    if (evt.images && evt.images.length > 0) return evt.images;
    if (evt.imageUrl) return [evt.imageUrl];
    return [index % 2 === 1 ? ASSETS.eventTour : ASSETS.eventMeet];
  };

  const getEventImageSrc = (evt: EventItem, index = 0) => getEventImages(evt, index)[0];

  const getEventPdfInlineUrl = (evt: EventItem) => {
    if (evt.pdfDataUrl) return evt.pdfDataUrl;
    if (evt.pdfName) return `/api/events/${encodeURIComponent(evt.id)}/pdf?inline=1`;
    return undefined;
  };

  return (
    <section className="py-12 lg:py-16">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-8">
        <div className="pb-6 border-b border-slate-200 space-y-1.5">
          <p className="text-xs font-medium text-blue-700 tabular-nums">
            মোট ইভেন্ট: {toBnDigits(state.events.length)} টি
          </p>
          <h1 className="text-3xl font-bold text-slate-900 tracking-tight">আসন্ন ইভেন্ট ও সভা</h1>
          <p className="text-sm text-slate-600">
            মাসিক সভা, চা আড্ডা, বার্ষিক ভ্রমণ ও বিশেষ অনুষ্ঠানসমূহের সময়সূচি।
          </p>
        </div>

        {selectedEventId && !selected && !isBootstrapping ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-amber-900">এই লিংকের ইভেন্টটি খুঁজে পাওয়া যায়নি বা মুছে ফেলা হয়েছে।</p>
            <button
              type="button"
              onClick={closeEvent}
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              সকল ইভেন্ট দেখুন
            </button>
          </div>
        ) : null}

        {state.events.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-12 text-center text-sm text-slate-600">
            এখনও কোনো ইভেন্ট নির্ধারিত হয়নি
          </div>
        ) : (
          <div className="space-y-6">
            {state.events.map((evt, index) => {
              const going = state.rsvpEventIds.includes(evt.id);
              const imgs = getEventImages(evt, index);
              const imgSrc = imgs[0];
              return (
                <article
                  key={evt.id}
                  className="rounded-xl border border-slate-200 bg-white overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch"
                >
                  <div
                    onClick={() => openEvent(evt)}
                    className="relative lg:col-span-5 aspect-[16/10] lg:aspect-auto bg-slate-100 cursor-pointer overflow-hidden"
                  >
                    <FittedThumbnail
                      src={imgSrc}
                      alt={evt.title}
                      fallbackLabel={evt.title}
                      className="min-h-[220px]"
                      imgClassName="hover:scale-[1.02] transition-transform duration-300"
                    />
                    {imgs.length > 1 ? (
                      <span className="absolute bottom-2.5 right-2.5 px-2.5 py-1 text-xs font-bold bg-slate-900/80 text-white rounded-lg tabular-nums">
                        +{toBnDigits(imgs.length - 1)} ছবি
                      </span>
                    ) : null}
                  </div>
                  <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between space-y-6">
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center gap-2">
                        {evt.pdfName ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200">
                            <FileText className="w-3 h-3" />
                            PDF সংযুক্ত
                          </span>
                        ) : null}
                        {imgs.length > 1 ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 tabular-nums">
                            {toBnDigits(imgs.length)}টি ছবি
                          </span>
                        ) : null}
                      </div>
                      <h2
                        onClick={() => openEvent(evt)}
                        className="text-2xl font-bold text-slate-900 hover:text-blue-700 transition-colors cursor-pointer"
                      >
                        {evt.title}
                      </h2>
                      <p className="text-sm sm:text-base text-slate-600 leading-relaxed whitespace-pre-line break-words line-clamp-3">
                        {evt.description}
                      </p>

                      <dl className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm text-slate-700">
                        <div className="flex items-center gap-2">
                          <Calendar className="w-4 h-4 text-blue-700 shrink-0" />
                          <span className="tabular-nums">
                            <strong className="font-medium text-slate-900">তারিখ:</strong>{' '}
                            {formatBnDate(evt.date)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Clock className="w-4 h-4 text-blue-700 shrink-0" />
                          <span>
                            <strong className="font-medium text-slate-900">সময়:</strong> {evt.time}
                          </span>
                        </div>
                        <div className="sm:col-span-2 flex items-center gap-2">
                          <MapPin className="w-4 h-4 text-blue-700 shrink-0" />
                          <span>
                            <strong className="font-medium text-slate-900">স্থান:</strong>{' '}
                            {evt.location}
                          </span>
                        </div>
                      </dl>
                    </div>

                    <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600 tabular-nums">
                        <span className="inline-flex items-center gap-1.5">
                          <Users className="w-4 h-4 text-slate-400" />
                          <span>{toBnDigits(evt.rsvpCount)} জন আগ্রহী</span>
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                          <Eye className="w-3.5 h-3.5 text-slate-400" />
                          <span>({toBnDigits(evt.viewCount ?? 0)} জন দেখেছেন)</span>
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEvent(evt)}
                          className="px-3.5 py-2 min-h-[40px] text-xs font-semibold text-slate-800 border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap cursor-pointer"
                        >
                          বিস্তারিত দেখুন
                        </button>
                        <button
                          type="button"
                          onClick={() => setShareTarget(evt)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          <span>শেয়ার</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRsvp(evt.id, evt.title, going)}
                          className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                            going
                              ? 'bg-slate-900 text-white hover:bg-slate-800'
                              : 'bg-blue-700 text-white hover:bg-blue-800'
                          }`}
                        >
                          {going ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>নিশ্চিত হয়েছে</span>
                            </>
                          ) : (
                            <span>অংশগ্রহণ করুন</span>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Event Detail Modal */}
      {selected ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="event-modal-title"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={closeEvent}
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
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  {selected.time}
                </span>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5" />
                  {selected.location}
                </span>
                <span className="inline-flex items-center gap-1 text-slate-500">
                  <Eye className="w-3.5 h-3.5 text-slate-400" />
                  <span>({toBnDigits(selected.viewCount ?? 0)} জন দেখেছেন)</span>
                </span>
              </div>
              <h3 id="event-modal-title" className="text-xl sm:text-2xl font-bold text-slate-900">
                {selected.title}
              </h3>
            </div>

            <ImageGalleryViewer
              images={getEventImages(selected)}
              title={selected.title}
              aspectClass="max-h-[60vh]"
              contain={true}
              onOpenPreview={(idx) => setPreviewState({ item: selected, index: idx })}
            />

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-2">
              <p className="text-xs font-semibold text-slate-500">ইভেন্টের বিস্তারিত বিবরণ</p>
              <p className="text-sm sm:text-base text-slate-800 leading-relaxed whitespace-pre-line break-words">
                {selected.description}
              </p>
              <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/70 mt-3">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 tabular-nums">
                  <Users className="w-3.5 h-3.5 text-blue-700" />
                  {toBnDigits(selected.rsvpCount)} জন অংশগ্রহণে আগ্রহী
                </span>
                <button
                  type="button"
                  onClick={() =>
                    handleRsvp(
                      selected.id,
                      selected.title,
                      state.rsvpEventIds.includes(selected.id),
                    )
                  }
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                    state.rsvpEventIds.includes(selected.id)
                      ? 'bg-slate-900 text-white'
                      : 'bg-blue-700 text-white hover:bg-blue-800'
                  }`}
                >
                  {state.rsvpEventIds.includes(selected.id) ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>অংশগ্রহণ নিশ্চিত হয়েছে</span>
                    </>
                  ) : (
                    <span>অংশগ্রহণ নিশ্চিত করুন</span>
                  )}
                </button>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewState({ item: selected, index: 0 })}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-slate-800 border border-slate-300 bg-white rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>প্রিভিউ দেখুন</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    triggerEventDownload({
                      ...selected,
                      imageUrl: getEventImageSrc(selected),
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-blue-700 border border-blue-200 bg-blue-50 rounded-lg hover:bg-blue-100 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{selected.pdfName ? 'PDF ডাউনলোড' : 'ছবি ডাউনলোড'}</span>
                </button>

                {selected.pdfName ? (
                  <button
                    type="button"
                    onClick={() =>
                      triggerImageDownload(getEventImageSrc(selected), selected.title)
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-blue-700 border border-blue-200 bg-white rounded-lg hover:bg-blue-50 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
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
                onClick={closeEvent}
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
        url={shareTarget ? getEventShareUrl(shareTarget) : ''}
      />

      <AttachmentPreviewModal
        isOpen={Boolean(previewState)}
        onClose={() => setPreviewState(null)}
        title={previewState?.item.title || ''}
        images={previewState ? getEventImages(previewState.item) : undefined}
        initialImageIndex={previewState?.index || 0}
        pdfUrl={previewState ? getEventPdfInlineUrl(previewState.item) : undefined}
        pdfName={previewState?.item.pdfName}
        onDownloadPdf={
          previewState && (previewState.item.pdfName || previewState.item.pdfDataUrl)
            ? () => triggerEventDownload({ ...previewState.item, imageUrl: undefined })
            : undefined
        }
      />
    </section>
  );
}
