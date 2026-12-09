import { useEffect, useState } from 'react';
import {
  Check,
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

interface ShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  summary?: string;
  url: string;
}

export function ShareModal({ isOpen, onClose, title, summary, url }: ShareModalProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setCopied(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const shareBody = summary ? `${title}\n\n${summary}` : title;
  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(`${shareBody}\n\n${url}`)}`;
  const facebookHref = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`;
  const telegramHref = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(title)}`;

  const handleCopy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const input = document.createElement('input');
        input.value = url;
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        document.body.removeChild(input);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2600);
    } catch {
      // ignore
    }
  };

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
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 sm:p-6 space-y-5 shadow-xl"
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
            onClick={handleCopy}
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

        {/* Share options grid */}
        <div className="space-y-2.5">
          {canNativeShare ? (
            <button
              type="button"
              onClick={handleNativeShare}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-xl transition-colors cursor-pointer"
            >
              <Share2 className="w-4 h-4" />
              <span>অন্যান্য অ্যাপে সরাসরি শেয়ার করুন (মেসেঞ্জার/ইত্যাদি)</span>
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
          </div>
        </div>

        <p className="text-[11px] text-slate-500 leading-relaxed">
          যেকোনো চ্যাটে (মেসেঞ্জার, হোয়াটসঅ্যাপ বা ফেসবুক) এই লিংক পাঠালে শিরোনাম ও থাম্বনেইল প্রিভিউসহ দেখা যাবে।
        </p>
      </div>
    </div>
  );
}

interface AttachmentPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  imageUrl?: string;
  pdfUrl?: string;
  pdfName?: string;
  onDownloadImage?: () => void;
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
  pdfUrl,
  pdfName,
  onDownloadImage,
  onDownloadPdf,
}: AttachmentPreviewModalProps) {
  const hasImage = Boolean(imageUrl && imageUrl.trim().length > 0);
  const hasPdf = Boolean(pdfUrl && pdfUrl.trim().length > 0);
  const [activeTab, setActiveTab] = useState<'image' | 'pdf'>(hasImage ? 'image' : 'pdf');
  const [resolvedPdfUrl, setResolvedPdfUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (hasImage && !hasPdf) setActiveTab('image');
    else if (!hasImage && hasPdf) setActiveTab('pdf');
    else if (hasImage) setActiveTab('image');
  }, [isOpen, hasImage, hasPdf]);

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
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen || (!hasImage && !hasPdf)) return null;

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
            {pdfName && activeTab === 'pdf' ? (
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
                <span>ছবি</span>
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

        <div className="flex-1 overflow-auto bg-slate-100 flex items-center justify-center p-3 sm:p-5 min-h-[320px]">
          {activeTab === 'image' && imageUrl ? (
            <ResilientImage
              src={imageUrl}
              alt={title}
              fallbackLabel={title}
              className="max-h-[72vh] w-auto max-w-full rounded-lg object-contain shadow-md bg-white"
            />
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
            {hasImage && onDownloadImage ? (
              <button
                type="button"
                onClick={onDownloadImage}
                className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>ছবি ডাউনলোড</span>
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
