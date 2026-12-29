import React, { useEffect, useState } from 'react';
import { Award, Download, Loader2, Printer, RefreshCw, X } from 'lucide-react';
import { Member } from '../types';

interface CertificateModalProps {
  isOpen: boolean;
  onClose: () => void;
  member: Member;
  getAuthHeaders: () => Record<string, string>;
  onError?: (msg: string) => void;
}

export function CertificateModal({
  isOpen,
  onClose,
  member,
  getAuthHeaders,
  onError,
}: CertificateModalProps) {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const safeFileNo = String(member.memberNo || 'member').replace(/[^a-zA-Z0-9_-]/g, '');
  const fileName = `CKS-Certificate-${safeFileNo || 'member'}.png`;

  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;
    let localUrl: string | null = null;
    setLoading(true);
    setErrorMsg('');

    fetch('/api/member-certificate', {
      method: 'GET',
      headers: getAuthHeaders(),
      credentials: 'include',
    })
      .then(async (res) => {
        if (!res.ok) {
          const data = await res.json().catch(() => null);
          throw new Error(data?.error || 'সার্টিফিকেট লোড করা যায়নি');
        }
        return res.blob();
      })
      .then((blob) => {
        if (cancelled) return;
        localUrl = URL.createObjectURL(blob);
        setBlobUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return localUrl;
        });
      })
      .catch((err) => {
        if (cancelled) return;
        const msg = err?.message || 'সার্টিফিকেট তৈরি করা যায়নি, একটু পর চেষ্টা করুন';
        setErrorMsg(msg);
        onError?.(msg);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, reloadKey, member.id, member.name, member.area, member.bloodGroup, member.username]);

  useEffect(() => {
    return () => {
      setBlobUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handlePrint = () => {
    if (!blobUrl) return;
    const frame = document.createElement('iframe');
    frame.style.position = 'fixed';
    frame.style.right = '0';
    frame.style.bottom = '0';
    frame.style.width = '0';
    frame.style.height = '0';
    frame.style.border = '0';
    document.body.appendChild(frame);
    const doc = frame.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(`
        <!doctype html>
        <html>
          <head>
            <title>${fileName}</title>
            <style>
              @page { size: A4 landscape; margin: 0; }
              body { margin: 0; display: flex; align-items: center; justify-content: center; background: #fff; }
              img { width: 100%; height: auto; display: block; }
            </style>
          </head>
          <body>
            <img src="${blobUrl}" onload="window.focus(); window.print(); setTimeout(() => window.frameElement?.remove(), 600);" />
          </body>
        </html>
      `);
      doc.close();
    } else {
      frame.remove();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="সদস্য সম্মাননা সার্টিফিকেট"
      className="fixed inset-0 z-[70] bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 no-print"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl overflow-hidden flex flex-col max-h-[94vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 bg-gradient-to-r from-emerald-950 to-emerald-800 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Award className="w-5 h-5 text-amber-300 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold truncate">
                আপনার অফিশিয়াল সদস্য সার্টিফিকেট
              </h2>
              <p className="text-[11px] sm:text-xs text-emerald-100 truncate">
                {member.name} • {member.memberNo}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white shrink-0 cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Certificate Preview Area */}
        <div className="p-3 sm:p-5 bg-slate-100 flex-1 min-h-0 flex items-center justify-center overflow-auto">
          {loading ? (
            <div className="py-16 text-center space-y-3">
              <Loader2 className="w-9 h-9 text-emerald-800 animate-spin mx-auto" />
              <p className="text-sm font-semibold text-slate-700">
                আপনার সার্টিফিকেট তৈরি হচ্ছে...
              </p>
            </div>
          ) : errorMsg ? (
            <div className="py-12 px-4 text-center space-y-3 max-w-sm">
              <p className="text-sm font-semibold text-red-700">{errorMsg}</p>
              <button
                type="button"
                onClick={() => setReloadKey((k) => k + 1)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>আবার চেষ্টা করুন</span>
              </button>
            </div>
          ) : blobUrl ? (
            <img
              src={blobUrl}
              alt={`${member.name} — চিরকুমার সংঘ বাংলাদেশ সার্টিফিকেট`}
              className="w-full max-w-3xl h-auto rounded-lg shadow-lg border border-amber-300/60 bg-white"
            />
          ) : null}
        </div>

        {/* Actions Footer */}
        <div className="px-4 sm:px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 min-h-[42px] text-xs sm:text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-100 cursor-pointer"
          >
            বন্ধ করুন
          </button>
          {blobUrl ? (
            <>
              <button
                type="button"
                onClick={handlePrint}
                className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[42px] text-xs sm:text-sm font-semibold text-emerald-900 bg-amber-200 hover:bg-amber-300 border border-amber-400/70 rounded-xl cursor-pointer transition-colors"
              >
                <Printer className="w-4 h-4" />
                <span>প্রিন্ট করুন</span>
              </button>
              <a
                href={blobUrl}
                download={fileName}
                className="inline-flex items-center gap-1.5 px-5 py-2 min-h-[42px] text-xs sm:text-sm font-bold text-white bg-emerald-800 hover:bg-emerald-900 rounded-xl cursor-pointer transition-colors shadow-sm"
              >
                <Download className="w-4 h-4" />
                <span>সার্টিফিকেট ডাউনলোড করুন</span>
              </a>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
