import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Download,
  Loader2,
  Printer,
  RotateCcw,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { Member } from '../types';
import { getInitials, readImageFile } from '../utils/bengali';

const BLANK_TEMPLATE_URL = '/assets/aistudio/image_f3c3222e.png';
const CARD_W = 904;
const CARD_H = 1280;
// Exact measured center & radius of the teal circle on the 904x1280 blank card template
const CIRCLE_CX = 451.5;
const CIRCLE_CY = 485.5;
const CIRCLE_PHOTO_R = 239.5; // Leaves crisp ~8px #0C7EA2 teal border ring matching reference card

interface SmartCrop {
  faceDetected: boolean;
  cx: number; // 0..1000
  cy: number; // 0..1000
  cropScale: number; // 250..1000 relative to min(imgW, imgH)
}

interface DigitalIdCardModalProps {
  member: Member;
  onClose: () => void;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image load failed'));
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function DigitalIdCardModal({ member, onClose }: DigitalIdCardModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const uploadRef = useRef<HTMLInputElement | null>(null);

  const [templateImg, setTemplateImg] = useState<HTMLImageElement | null>(null);
  const [photoImg, setPhotoImg] = useState<HTMLImageElement | null>(null);
  const [loadingCrop, setLoadingCrop] = useState(false);
  const [geminiActive, setGeminiActive] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);

  // Crop controls (initialized by Gemini or centered upper-body default)
  const [cx, setCx] = useState(500);
  const [cy, setCy] = useState(360);
  const [zoom, setZoom] = useState(1.15); // 1 = full shorter side, higher = closer crop
  const [showAdjust, setShowAdjust] = useState(false);

  // Load blank card template once
  useEffect(() => {
    let active = true;
    loadImage(BLANK_TEMPLATE_URL)
      .then((img) => {
        if (active) setTemplateImg(img);
      })
      .catch(() => {
        if (active) setStatusNote('আইডি কার্ড টেমপ্লেট লোড করা যায়নি');
      });
    return () => {
      active = false;
    };
  }, []);

  // Close on Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const runSmartCrop = useCallback(
    async (payload: { photoUrl?: string; photoDataUrl?: string }) => {
      setLoadingCrop(true);
      setStatusNote('Gemini দিয়ে ছবি ও মুখ অটো-ক্রপ করা হচ্ছে...');
      setGeminiActive(false);
      try {
        const res = await fetch('/api/id-card/smart-crop', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !body.imageDataUrl) {
          setStatusNote(body.error || 'ছবিটি লোড করা যায়নি — চাইলে নিজের ছবি আপলোড করুন');
          setPhotoImg(null);
          return;
        }
        const loaded = await loadImage(body.imageDataUrl);
        setPhotoImg(loaded);

        if (body.usedGemini && body.crop) {
          const c = body.crop as SmartCrop;
          setCx(Math.round(c.cx));
          setCy(Math.round(c.cy));
          const computedZoom = Math.min(2.8, Math.max(1, 1000 / Math.max(280, c.cropScale)));
          setZoom(Number(computedZoom.toFixed(2)));
          setGeminiActive(true);
          setStatusNote(
            c.faceDetected
              ? 'Gemini দিয়ে ফেস শনাক্ত করে গোল ফ্রেমে বসানো হয়েছে'
              : 'Gemini দিয়ে ছবিটি অটো-ফ্রেম করা হয়েছে',
          );
        } else {
          setCx(500);
          setCy(360);
          setZoom(1.1);
          setStatusNote(body.geminiError || 'সাধারণ ক্রপ ব্যবহার করা হয়েছে');
        }
      } catch {
        setStatusNote('ছবি প্রসেস করতে ত্রুটি হয়েছে — নিজের ছবি আপলোড করে চেষ্টা করুন');
      } finally {
        setLoadingCrop(false);
      }
    },
    [],
  );

  // Auto-run Gemini smart crop when modal opens for a member with a visible photo
  useEffect(() => {
    const url = member.photoVisible && member.photoUrl ? member.photoUrl.trim() : '';
    if (!url) {
      setPhotoImg(null);
      setStatusNote('এই সদস্যের ছবি যুক্ত নেই — চাইলে নিচে থেকে ছবি আপলোড করতে পারেন');
      return;
    }
    if (url.startsWith('data:image/')) {
      runSmartCrop({ photoDataUrl: url });
    } else {
      runSmartCrop({ photoUrl: url });
    }
  }, [member.id, member.photoUrl, member.photoVisible, runSmartCrop]);

  // Render high-res 904x1280 card on canvas whenever inputs change
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !templateImg) return;

    let cancelled = false;
    const render = async () => {
      if (document.fonts && document.fonts.ready) {
        try {
          await document.fonts.ready;
        } catch {
          // ignore
        }
      }
      if (cancelled) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      canvas.width = CARD_W;
      canvas.height = CARD_H;

      // 1. Blank template background
      ctx.clearRect(0, 0, CARD_W, CARD_H);
      ctx.drawImage(templateImg, 0, 0, CARD_W, CARD_H);

      // 2. Circular portrait photo (leaves crisp ~8px teal ring from template)
      ctx.save();
      ctx.beginPath();
      ctx.arc(CIRCLE_CX, CIRCLE_CY, CIRCLE_PHOTO_R, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();

      if (photoImg) {
        const iw = photoImg.naturalWidth || photoImg.width;
        const ih = photoImg.naturalHeight || photoImg.height;
        const baseSide = Math.min(iw, ih);
        const cropSide = baseSide / Math.max(0.85, zoom);

        const targetCx = (cx / 1000) * iw;
        const targetCy = (cy / 1000) * ih;

        // Clamp source rectangle inside image bounds so there are no empty gaps inside circle
        const maxSx = Math.max(0, iw - cropSide);
        const maxSy = Math.max(0, ih - cropSide);
        const sx = Math.min(maxSx, Math.max(0, targetCx - cropSide / 2));
        const sy = Math.min(maxSy, Math.max(0, targetCy - cropSide / 2));
        const sw = Math.min(iw, cropSide);
        const sh = Math.min(ih, cropSide);

        ctx.fillStyle = '#0c7ea2';
        ctx.fillRect(
          CIRCLE_CX - CIRCLE_PHOTO_R,
          CIRCLE_CY - CIRCLE_PHOTO_R,
          CIRCLE_PHOTO_R * 2,
          CIRCLE_PHOTO_R * 2,
        );
        ctx.drawImage(
          photoImg,
          sx,
          sy,
          sw,
          sh,
          CIRCLE_CX - CIRCLE_PHOTO_R,
          CIRCLE_CY - CIRCLE_PHOTO_R,
          CIRCLE_PHOTO_R * 2,
          CIRCLE_PHOTO_R * 2,
        );
      } else {
        // Fallback crisp monogram inside teal circle
        const grad = ctx.createRadialGradient(
          CIRCLE_CX,
          CIRCLE_CY - 60,
          30,
          CIRCLE_CX,
          CIRCLE_CY,
          CIRCLE_PHOTO_R,
        );
        grad.addColorStop(0, '#1497be');
        grad.addColorStop(1, '#095f7b');
        ctx.fillStyle = grad;
        ctx.fillRect(
          CIRCLE_CX - CIRCLE_PHOTO_R,
          CIRCLE_CY - CIRCLE_PHOTO_R,
          CIRCLE_PHOTO_R * 2,
          CIRCLE_PHOTO_R * 2,
        );

        ctx.fillStyle = 'rgba(255,255,255,0.92)';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '700 175px "Hind Siliguri", "Noto Serif Bengali", sans-serif';
        ctx.fillText(getInitials(member.name), CIRCLE_CX, CIRCLE_CY + 12);
      }
      ctx.restore();

      // 3. Member Name in bold yellow matching the filled reference card
      const nameText = member.name.trim() || 'সদস্য';
      const maxNameWidth = 790;
      let fontSize = 80;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      while (fontSize > 36) {
        ctx.font = `700 ${fontSize}px "Hind Siliguri", "Noto Serif Bengali", sans-serif`;
        if (ctx.measureText(nameText).width <= maxNameWidth) break;
        fontSize -= 3;
      }

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
      ctx.shadowBlur = 14;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 4;
      ctx.fillStyle = '#FDE047';
      ctx.fillText(nameText, CARD_W / 2, 872);
      ctx.restore();

      // 4. Member Number directly underneath the name
      const noText = `সদস্য নং: ${member.memberNo}`;
      ctx.font = '600 32px "Hind Siliguri", sans-serif';
      const noMetrics = ctx.measureText(noText);
      const pillW = Math.min(560, noMetrics.width + 64);
      const pillH = 56;
      const pillX = (CARD_W - pillW) / 2;
      const pillY = 944;

      ctx.save();
      drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 12);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.55)';
      ctx.stroke();

      ctx.fillStyle = '#F8FAFC';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(noText, CARD_W / 2, pillY + pillH / 2 + 2);
      ctx.restore();

      try {
        setPreviewDataUrl(canvas.toDataURL('image/png'));
      } catch {
        setPreviewDataUrl(null);
      }
    };

    render();
    return () => {
      cancelled = true;
    };
  }, [templateImg, photoImg, member.name, member.memberNo, cx, cy, zoom]);

  const handleDownloadPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    const safeNo = member.memberNo.replace(/[^a-zA-Z0-9_-]+/g, '_');
    a.href = dataUrl;
    a.download = `CKS_ID_${safeNo || member.id}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handlePrintCard = () => {
    window.print();
  };

  const handleShareCard = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const safeNo = member.memberNo.replace(/[^a-zA-Z0-9_-]+/g, '_');
    const filename = `CKS_ID_${safeNo || member.id}.png`;
    const profileUrl = `${window.location.origin}/member/${encodeURIComponent(member.id)}`;
    const shareTitle = `${member.name} — ডিজিটাল আইডি কার্ড`;
    const shareText = `${member.name} (${member.memberNo}) — চিরকুমার সংঘ বাংলাদেশ`;

    try {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png'),
      );

      if (blob && typeof File !== 'undefined') {
        const file = new File([blob], filename, { type: 'image/png' });
        if (
          typeof navigator.canShare === 'function' &&
          navigator.canShare({ files: [file] }) &&
          typeof navigator.share === 'function'
        ) {
          await navigator.share({
            files: [file],
            title: shareTitle,
            text: shareText,
          });
          setStatusNote('আইডি কার্ড সফলভাবে শেয়ার করা হয়েছে।');
          return;
        }
      }

      if (typeof navigator.share === 'function') {
        await navigator.share({
          title: shareTitle,
          text: shareText,
          url: profileUrl,
        });
        setStatusNote('প্রোফাইল লিংক শেয়ার করা হয়েছে।');
        return;
      }

      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(profileUrl);
        setStatusNote('প্রোফাইল লিংক কপি হয়েছে — কার্ডের ছবি শেয়ার করতে ডাউনলোড বাটন ব্যবহার করুন।');
      } else {
        handleDownloadPng();
        setStatusNote('ব্রাউজারে সরাসরি শেয়ার সমর্থিত নয় — কার্ডের ছবি ডাউনলোড করা হয়েছে।');
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(profileUrl);
          setStatusNote('প্রোফাইল লিংক কপি হয়েছে — ছবি শেয়ার করতে ডাউনলোড করুন।');
          return;
        }
      } catch {
        // fall through
      }
      setStatusNote('শেয়ার করা যায়নি — ডাউনলোড বাটন দিয়ে কার্ড সংরক্ষণ করে শেয়ার করুন।');
    }
  };

  const handleLocalUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const res = await readImageFile(file, {
      maxDim: 720,
      quality: 0.82,
      targetBytes: 75_000,
    });
    if (!res.ok) {
      setStatusNote(res.error);
      return;
    }
    if (uploadRef.current) uploadRef.current.value = '';
    await runSmartCrop({ photoDataUrl: res.dataUrl });
  };

  return (
    <>
      {/* Dedicated print-only full-size ID card (avoids window.open inside iframe) */}
      {previewDataUrl ? (
        <div className="hidden print:flex fixed inset-0 z-[9999] bg-white items-center justify-center p-4">
          <img
            src={previewDataUrl}
            alt={`${member.name} ডিজিটাল আইডি কার্ড`}
            className="max-h-[96vh] max-w-full object-contain"
          />
        </div>
      ) : null}

      {/* Modal Overlay */}
      <div
        className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 no-print"
        onClick={onClose}
      >
        <div
          className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg max-h-[94vh] overflow-y-auto flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 sticky top-0 bg-white z-10">
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                ডিজিটাল আইডি কার্ড
              </h2>
              <p className="text-xs text-slate-500 truncate tabular-nums">
                {member.name} · {member.memberNo}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="বন্ধ করুন"
              className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Card Preview */}
          <div className="p-4 sm:p-5 space-y-4">
            <div className="relative mx-auto w-full max-w-[330px] aspect-[904/1280] rounded-xl overflow-hidden border border-slate-200 bg-slate-900 shadow-lg">
              <canvas
                ref={canvasRef}
                className="w-full h-full block object-contain"
                aria-label={`${member.name} এর ডিজিটাল আইডি কার্ড প্রিভিউ`}
              />
              {loadingCrop ? (
                <div className="absolute inset-0 bg-slate-950/55 flex flex-col items-center justify-center gap-2.5 text-white px-6 text-center">
                  <Loader2 className="w-7 h-7 animate-spin text-yellow-300" />
                  <p className="text-xs font-medium">Gemini দিয়ে ছবি অটো-ক্রপ হচ্ছে...</p>
                </div>
              ) : null}
            </div>

            {statusNote ? (
              <div
                className={`px-3.5 py-2 rounded-lg text-xs flex items-center gap-2 ${
                  geminiActive
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : 'bg-slate-50 text-slate-600 border border-slate-200'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>{statusNote}</span>
              </div>
            ) : null}

            {/* Photo Upload & Adjust Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                ref={uploadRef}
                type="file"
                accept="image/*"
                onChange={handleLocalUpload}
                className="hidden"
              />
              <button
                type="button"
                disabled={loadingCrop}
                onClick={() => uploadRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{photoImg ? 'অন্য ছবি দিন' : 'ছবি আপলোড করুন'}</span>
              </button>

              {photoImg ? (
                <button
                  type="button"
                  onClick={() => setShowAdjust((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>{showAdjust ? 'স্লাইডার বন্ধ' : 'ক্রপ অ্যাডজাস্ট'}</span>
                </button>
              ) : null}
            </div>

            {showAdjust && photoImg ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-700">ছবি ঠিক করুন</span>
                  <button
                    type="button"
                    onClick={() => {
                      setCx(500);
                      setCy(360);
                      setZoom(1.1);
                    }}
                    className="inline-flex items-center gap-1 text-blue-700 hover:underline cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>রিসেট</span>
                  </button>
                </div>
                <label className="block space-y-1">
                  <span className="text-slate-600 flex justify-between">
                    <span>জুম</span>
                    <span className="tabular-nums">{zoom.toFixed(2)}×</span>
                  </span>
                  <input
                    type="range"
                    min={1}
                    max={3}
                    step={0.05}
                    value={zoom}
                    onChange={(e) => setZoom(Number(e.target.value))}
                    className="w-full accent-blue-600"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-slate-600">উপর – নিচ</span>
                  <input
                    type="range"
                    min={50}
                    max={950}
                    step={5}
                    value={cy}
                    onChange={(e) => setCy(Number(e.target.value))}
                    className="w-full accent-blue-600"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-slate-600">বাম – ডান</span>
                  <input
                    type="range"
                    min={50}
                    max={950}
                    step={5}
                    value={cx}
                    onChange={(e) => setCx(Number(e.target.value))}
                    className="w-full accent-blue-600"
                  />
                </label>
              </div>
            ) : null}

            {/* Download, Print & Share Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              <button
                type="button"
                disabled={!templateImg || loadingCrop}
                onClick={handleDownloadPng}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>ডাউনলোড</span>
              </button>
              <button
                type="button"
                disabled={!templateImg || loadingCrop}
                onClick={handlePrintCard}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[44px] text-sm font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                <Printer className="w-4 h-4 shrink-0" />
                <span>প্রিন্ট করুন</span>
              </button>
              <button
                type="button"
                disabled={!templateImg || loadingCrop}
                onClick={handleShareCard}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[44px] text-sm font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                <Share2 className="w-4 h-4 shrink-0" />
                <span>শেয়ার করুন</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
