import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  MessageCircle,
  Share2,
  X,
} from 'lucide-react';
import { ResilientImage } from './ResilientImage';
import { toBnDigits, toMediaOriginalUrl, triggerImageDownload } from '../utils/bengali';

interface ShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  summary?: string;
  url: string;
  previewImageUrl?: string;
  onDownloadImage?: () => void | Promise<void>;
  onShareImage?: () => void | Promise<void>;
  imageBusy?: boolean;
}

export function ShareModal({
  isOpen,
  onClose,
  title,
  summary,
  url,
  previewImageUrl,
  onDownloadImage,
  onShareImage,
  imageBusy = false,
}: ShareModalProps) {
  const [copied, setCopied] = useState(false);
  const [copiedPreview, setCopiedPreview] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setCopied(false);
    setCopiedPreview(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const previewHostUrl = useMemo(() => {
    if (typeof window === 'undefined' || !url) return null;
    try {
      const parsed = new URL(url);
      if (parsed.origin !== window.location.origin) {
        return `${window.location.origin}${parsed.pathname}${parsed.search}${parsed.hash}`;
      }
    } catch {
      // ignore invalid URL
    }
    return null;
  }, [url]);

  if (!isOpen) return null;

  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const shareBody = summary ? `${title}\n\n${summary}` : title;
  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(`${shareBody}\n\n${url}`)}`;
  const facebookHref = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`;
  const telegramHref = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(title)}`;
  const twitterHref = `https://twitter.com/intent/tweet?text=${encodeURIComponent(title)}&url=${encodeURIComponent(url)}`;
  const linkedinHref = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`;
  const emailHref = `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(`${shareBody}\n\n${url}`)}`;

  const copyTextValue = async (value: string, markPreview = false) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        const input = document.createElement('input');
        input.value = value;
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        document.body.removeChild(input);
      }
      if (markPreview) {
        setCopiedPreview(true);
        window.setTimeout(() => setCopiedPreview(false), 2600);
      } else {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2600);
      }
    } catch {
      // ignore
    }
  };

  const handleCopy = () => copyTextValue(url, false);

  const handleNativeShare = async () => {
    if (!canNativeShare) return;
    try {
      await navigator.share({
        title,
        text: summary || title,
        url,
      });
    } catch {
      // User dismissed share sheet or unsupported in embedded frame
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 sm:p-6 space-y-4 shadow-xl my-auto max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 id="share-modal-title" className="text-lg font-bold text-slate-900">
              শেয়ার ও লিংক কপি করুন
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">{title}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {previewImageUrl ? (
          <div className="rounded-xl border border-slate-200 bg-[#0F1424] p-2.5 flex items-center justify-center overflow-hidden">
            <img
              src={previewImageUrl}
              alt={title}
              className="max-h-52 w-auto rounded-lg object-contain shadow-md"
            />
          </div>
        ) : null}

        {/* Clean copyable URL bar */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 flex items-center gap-2">
          <input
            type="text"
            readOnly
            value={url}
            onFocus={(e) => e.currentTarget.select()}
            aria-label="শেয়ার করার লিংক"
            className="flex-1 min-w-0 bg-transparent text-xs text-slate-700 font-mono px-1.5 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void handleCopy()}
            className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[36px] text-xs font-semibold rounded-lg transition-colors shrink-0 cursor-pointer ${
              copied
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-900 text-white hover:bg-slate-800'
            }`}
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'কপি হয়েছে' : 'লিংক কপি'}</span>
          </button>
        </div>

        {previewHostUrl ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3 space-y-2">
            <p className="text-[11px] font-medium text-amber-900 leading-relaxed">
              নোট: মূল ডোমেইন ({(() => {
                try {
                  return new URL(url).hostname;
                } catch {
                  return 'cirokumar.vercel.app';
                }
              })()}) আপডেট না হওয়া পর্যন্ত বর্তমান প্রিভিউ লিংকে খুলুন:
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void copyTextValue(previewHostUrl, true)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  copiedPreview
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white text-amber-950 border border-amber-300 hover:bg-amber-100'
                }`}
              >
                {copiedPreview ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedPreview ? 'প্রিভিউ লিংক কপি হয়েছে' : 'প্রিভিউ লিংক কপি'}</span>
              </button>
              <a
                href={previewHostUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs font-semibold text-blue-700 bg-white border border-blue-200 hover:bg-blue-50 rounded-lg"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>নতুন ট্যাবে খুলুন</span>
              </a>
            </div>
          </div>
        ) : null}

        {/* Image download & native file share when viewing a styled Chithi card */}
        {onDownloadImage || onShareImage ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {onShareImage ? (
              <button
                type="button"
                disabled={imageBusy}
                onClick={() => void onShareImage()}
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 min-h-[42px] text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl disabled:opacity-60 cursor-pointer"
              >
                <ImageIcon className="w-4 h-4" />
                <span>{imageBusy ? 'প্রস্তুত হচ্ছে...' : 'চিঠির ছবি শেয়ার করুন'}</span>
              </button>
            ) : null}
            {onDownloadImage ? (
              <button
                type="button"
                disabled={imageBusy}
                onClick={() => void onDownloadImage()}
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 min-h-[42px] text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-200 hover:bg-slate-200 rounded-xl disabled:opacity-60 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>{imageBusy ? 'অপেক্ষা করুন...' : 'ছবি ডাউনলোড (PNG)'}</span>
              </button>
            ) : null}
          </div>
        ) : null}

        {/* Share options grid */}
        <div className="space-y-2.5">
          {canNativeShare && !onShareImage ? (
            <button
              type="button"
              onClick={handleNativeShare}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-xl transition-colors cursor-pointer"
            >
              <Share2 className="w-4 h-4" />
              <span>সব অ্যাপে সরাসরি শেয়ার (মেসেঞ্জার/ইমো/ইত্যাদি)</span>
            </button>
          ) : null}

          <div className="grid grid-cols-3 gap-2.5">
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex flex-col items-center justify-center gap-1.5 px-3 py-3 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-xl transition-colors"
            >
              <MessageCircle className="w-4 h-4" />
              <span>হোয়াটসঅ্যাপ</span>
            </a>

            <a
              href={facebookHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex flex-col items-center justify-center gap-1.5 px-3 py-3 text-xs font-semibold text-blue-800 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-xl transition-colors"
            >
              <ExternalLink className="w-4 h-4" />
              <span>ফেসবুক</span>
            </a>

            <a
              href={telegramHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex flex-col items-center justify-center gap-1.5 px-3 py-3 text-xs font-semibold text-sky-800 bg-sky-50 border border-sky-200 hover:bg-sky-100 rounded-xl transition-colors"
            >
              <Share2 className="w-4 h-4" />
              <span>টেলিগ্রাম</span>
            </a>

            <a
              href={twitterHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex flex-col items-center justify-center gap-1.5 px-3 py-3 text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-200 hover:bg-slate-200 rounded-xl transition-colors"
            >
              <Share2 className="w-4 h-4" />
              <span>X / টুইটার</span>
            </a>

            <a
              href={linkedinHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex flex-col items-center justify-center gap-1.5 px-3 py-3 text-xs font-semibold text-indigo-800 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 rounded-xl transition-colors"
            >
              <ExternalLink className="w-4 h-4" />
              <span>লিঙ্কডইন</span>
            </a>

            <a
              href={emailHref}
              className="inline-flex flex-col items-center justify-center gap-1.5 px-3 py-3 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-xl transition-colors"
            >
              <Share2 className="w-4 h-4" />
              <span>ইমেইল</span>
            </a>
          </div>
        </div>

        <p className="text-[11px] text-slate-500 leading-relaxed">
          যেকোনো চ্যাটে (মেসেঞ্জার, হোয়াটসঅ্যাপ বা ফেসবুক) এই লিংক পাঠালে শিরোনাম ও থাম্বনেইল প্রিভিউসহ দেখা যাবে।
        </p>
      </div>
    </div>
  );
}

export function ImageGalleryViewer({
  images,
  title,
  onOpenPreview,
  aspectClass = 'max-h-72',
  contain = true,
}: {
  images: string[];
  title: string;
  onOpenPreview?: (index: number) => void;
  aspectClass?: string;
  contain?: boolean;
}) {
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    setActiveIndex(0);
  }, [images]);

  if (images.length === 0) return null;
  const safeIdx = Math.min(activeIndex, images.length - 1);
  const currentSrc = images[safeIdx];

  return (
    <div className="space-y-2.5">
      <div
        onClick={() => onOpenPreview?.(safeIdx)}
        className={`relative rounded-xl overflow-hidden border border-slate-200 bg-slate-100 ${
          onOpenPreview ? 'cursor-zoom-in' : ''
        }`}
      >
        <ResilientImage
          src={currentSrc}
          alt={`${title} — ছবি ${toBnDigits(safeIdx + 1)}`}
          fallbackLabel={title}
          className={`w-full ${aspectClass} ${contain ? 'object-contain mx-auto bg-slate-50' : 'object-cover'}`}
        />
        {images.length > 1 ? (
          <>
            <span className="absolute top-2.5 right-2.5 px-2.5 py-1 text-[11px] font-bold bg-slate-900/75 text-white rounded-full tabular-nums">
              {toBnDigits(safeIdx + 1)} / {toBnDigits(images.length)}
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setActiveIndex((prev) => (prev - 1 + images.length) % images.length);
              }}
              aria-label="আগের ছবি"
              className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-full bg-slate-900/70 text-white hover:bg-slate-900 transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setActiveIndex((prev) => (prev + 1) % images.length);
              }}
              aria-label="পরের ছবি"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-full bg-slate-900/70 text-white hover:bg-slate-900 transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </>
        ) : null}
      </div>

      {images.length > 1 ? (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {images.map((src, idx) => (
            <button
              key={`${idx}-${src.slice(0, 24)}`}
              type="button"
              onClick={() => setActiveIndex(idx)}
              className={`relative w-16 h-11 rounded-lg overflow-hidden border-2 shrink-0 transition-all cursor-pointer ${
                idx === safeIdx
                  ? 'border-blue-700 ring-2 ring-blue-700/20'
                  : 'border-slate-200 opacity-75 hover:opacity-100'
              }`}
            >
              <ResilientImage
                src={src}
                previewSize="thumb"
                alt={`${title} থাম্বনেইল ${toBnDigits(idx + 1)}`}
                className="w-full h-full object-cover"
              />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

interface AttachmentPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  imageUrl?: string;
  images?: string[];
  initialImageIndex?: number;
  pdfUrl?: string;
  pdfName?: string;
  onDownloadImage?: (imageUrl: string, index: number) => void;
  onDownloadPdf?: () => void;
}

function dataUrlToBlobUrl(dataUrl: string): string | null {
  try {
    const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/i);
    if (!match) return null;
    const binary = atob(match[2]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: match[1] || 'application/pdf' });
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

export function AttachmentPreviewModal({
  isOpen,
  onClose,
  title,
  imageUrl,
  images,
  initialImageIndex = 0,
  pdfUrl,
  pdfName,
  onDownloadImage,
  onDownloadPdf,
}: AttachmentPreviewModalProps) {
  const imageList = useMemo(() => {
    const out: string[] = [];
    if (Array.isArray(images)) {
      for (const item of images) {
        if (item && item.trim() && !out.includes(item.trim())) {
          out.push(item.trim());
        }
      }
    }
    if (imageUrl && imageUrl.trim() && !out.includes(imageUrl.trim())) {
      out.unshift(imageUrl.trim());
    }
    return out;
  }, [images, imageUrl]);

  const hasImage = imageList.length > 0;
  const hasPdf = Boolean(pdfUrl && pdfUrl.trim().length > 0);
  const [activeTab, setActiveTab] = useState<'image' | 'pdf'>(hasImage ? 'image' : 'pdf');
  const [activeIdx, setActiveIdx] = useState(0);
  const [resolvedPdfUrl, setResolvedPdfUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (hasImage && !hasPdf) setActiveTab('image');
    else if (!hasImage && hasPdf) setActiveTab('pdf');
    else if (hasImage) setActiveTab('image');
    setActiveIdx(Math.max(0, Math.min(initialImageIndex, Math.max(0, imageList.length - 1))));
  }, [isOpen, hasImage, hasPdf, initialImageIndex, imageList.length]);

  useEffect(() => {
    if (!isOpen || !pdfUrl) {
      setResolvedPdfUrl(null);
      return;
    }
    if (pdfUrl.startsWith('data:')) {
      const objectUrl = dataUrlToBlobUrl(pdfUrl);
      setResolvedPdfUrl(objectUrl);
      return () => {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
      };
    }
    setResolvedPdfUrl(pdfUrl);
  }, [isOpen, pdfUrl]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (activeTab === 'image' && imageList.length > 1) {
        if (e.key === 'ArrowLeft') {
          setActiveIdx((prev) => (prev - 1 + imageList.length) % imageList.length);
        } else if (e.key === 'ArrowRight') {
          setActiveIdx((prev) => (prev + 1) % imageList.length);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose, activeTab, imageList.length]);

  if (!isOpen || (!hasImage && !hasPdf)) return null;

  const safeIdx = Math.min(activeIdx, Math.max(0, imageList.length - 1));
  const currentImage = imageList[safeIdx];

  const handleDownloadCurrent = () => {
    if (!currentImage) return;
    const original = toMediaOriginalUrl(currentImage, true) || currentImage;
    if (onDownloadImage) {
      onDownloadImage(original, safeIdx);
    } else {
      triggerImageDownload(
        original,
        imageList.length > 1 ? `${title}-${safeIdx + 1}` : title,
      );
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="preview-modal-title"
      className="fixed inset-0 z-[60] bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 max-w-4xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-white">
          <div className="min-w-0 flex-1">
            <h3 id="preview-modal-title" className="text-base font-bold text-slate-900 truncate">
              প্রিভিউ — {title}
            </h3>
            {activeTab === 'image' && imageList.length > 1 ? (
              <p className="text-xs text-slate-500 tabular-nums">
                ছবি {toBnDigits(safeIdx + 1)} / {toBnDigits(imageList.length)}
              </p>
            ) : pdfName && activeTab === 'pdf' ? (
              <p className="text-xs text-slate-500 truncate">{pdfName}</p>
            ) : null}
          </div>

          {hasImage && hasPdf ? (
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setActiveTab('image')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                  activeTab === 'image'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>
                  ছবি{imageList.length > 1 ? ` (${toBnDigits(imageList.length)})` : ''}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('pdf')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                  activeTab === 'pdf'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>PDF</span>
              </button>
            </div>
          ) : null}

          <button
            type="button"
            onClick={onClose}
            aria-label="প্রিভিউ বন্ধ করুন"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="relative flex-1 overflow-auto bg-slate-100 flex flex-col items-center justify-center p-3 sm:p-5 min-h-[320px] gap-3">
          {activeTab === 'image' && currentImage ? (
            <>
              <div className="relative flex items-center justify-center w-full flex-1 min-h-0">
                <ResilientImage
                  src={toMediaOriginalUrl(currentImage)}
                  previewSize="full"
                  alt={`${title} — ছবি ${toBnDigits(safeIdx + 1)}`}
                  fallbackLabel={title}
                  className="max-h-[62vh] w-auto max-w-full rounded-lg object-contain shadow-md bg-white"
                />
                {imageList.length > 1 ? (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setActiveIdx((prev) => (prev - 1 + imageList.length) % imageList.length)
                      }
                      aria-label="আগের ছবি"
                      className="absolute left-1 sm:left-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-slate-900/75 text-white hover:bg-slate-900 shadow-md cursor-pointer"
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveIdx((prev) => (prev + 1) % imageList.length)}
                      aria-label="পরের ছবি"
                      className="absolute right-1 sm:right-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-slate-900/75 text-white hover:bg-slate-900 shadow-md cursor-pointer"
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>
                  </>
                ) : null}
              </div>

              {imageList.length > 1 ? (
                <div className="flex items-center gap-2 overflow-x-auto max-w-full py-1 px-1">
                  {imageList.map((src, idx) => (
                    <button
                      key={`${idx}-${src.slice(0, 24)}`}
                      type="button"
                      onClick={() => setActiveIdx(idx)}
                      className={`w-14 h-10 rounded-md overflow-hidden border-2 shrink-0 transition-all cursor-pointer ${
                        idx === safeIdx
                          ? 'border-blue-700 ring-2 ring-blue-700/25'
                          : 'border-white opacity-70 hover:opacity-100'
                      }`}
                    >
                      <ResilientImage
                        src={src}
                        previewSize="thumb"
                        alt={`প্রিভিউ থাম্বনেইল ${toBnDigits(idx + 1)}`}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              ) : null}
            </>
          ) : null}

          {activeTab === 'pdf' && resolvedPdfUrl ? (
            <iframe
              src={resolvedPdfUrl}
              title={pdfName || title}
              className="w-full h-[70vh] rounded-lg border border-slate-200 bg-white"
            />
          ) : null}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {hasImage && activeTab === 'image' ? (
              <button
                type="button"
                onClick={handleDownloadCurrent}
                className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>
                  {imageList.length > 1
                    ? `এই ছবিটি ডাউনলোড (${toBnDigits(safeIdx + 1)}/${toBnDigits(imageList.length)})`
                    : 'ছবি ডাউনলোড'}
                </span>
              </button>
            ) : null}
            {hasImage && imageList.length > 1 && activeTab === 'image' ? (
              <button
                type="button"
                onClick={() => {
                  imageList.forEach((src, i) => {
                    window.setTimeout(() => {
                      triggerImageDownload(toMediaOriginalUrl(src, true) || src, `${title}-${i + 1}`);
                    }, i * 180);
                  });
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>সব ছবি ডাউনলোড ({toBnDigits(imageList.length)})</span>
              </button>
            ) : null}
            {hasPdf && onDownloadPdf ? (
              <button
                type="button"
                onClick={onDownloadPdf}
                className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>PDF ডাউনলোড</span>
              </button>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 min-h-[40px] text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            বন্ধ করুন
          </button>
        </div>
      </div>
    </div>
  );
}
