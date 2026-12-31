import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BadgeCheck,
  Download,
  ImagePlus,
  LogIn,
  Move,
  RotateCcw,
  ShieldCheck,
  Trash2,
  UserPlus,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';

interface PhotocardPageProps {
  navigate: (path: string) => void;
  embedded?: boolean;
}

const TEMPLATE_SRC = '/assets/aistudio/1797996885777_1dbee6e2.jpg';
const CANVAS_SIZE = 1024;

// Measured directly from the 1024x1024 blank photocard template
const PHOTO_SLOT = {
  x: 276,
  y: 258,
  w: 471,
  h: 470,
  radius: 28,
  borderColor: '#E0C98E',
  borderWidth: 5,
  bgColor: '#FBF7EB',
};

// Measured directly from the 1024x1024 sample completed photocard
const NAME_PILL = {
  baseW: 484,
  maxW: 760,
  h: 80,
  y: 749,
  radius: 20,
  bgColor: '#072D50',
  textColor: '#FFFFFF',
  paddingX: 34,
};

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export function PhotocardPage({ navigate, embedded = false }: PhotocardPageProps) {
  const { currentMemberAuth, showToast } = useStore();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const templateImgRef = useRef<HTMLImageElement | null>(null);
  const userImgRef = useRef<HTMLImageElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);

  const [name, setName] = useState('');
  const [hasPhoto, setHasPhoto] = useState(false);
  const [templateReady, setTemplateReady] = useState(false);
  const [templateError, setTemplateError] = useState(false);
  const [fontReady, setFontReady] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [formHint, setFormHint] = useState('');

  // Active pointer tracking for smooth drag/pan and pinch-to-zoom on canvas
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    originOffsetX: number;
    originOffsetY: number;
  }>({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    originOffsetX: 0,
    originOffsetY: 0,
  });

  const pinchStateRef = useRef<{
    active: boolean;
    startDist: number;
    startZoom: number;
  }>({
    active: false,
    startDist: 0,
    startZoom: 1,
  });

  // Load blank template into memory (never saved to DB or storage)
  useEffect(() => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      templateImgRef.current = img;
      setTemplateReady(true);
      setTemplateError(false);
    };
    img.onerror = () => {
      setTemplateError(true);
    };
    img.src = TEMPLATE_SRC;

    return () => {
      templateImgRef.current = null;
    };
  }, []);

  // Ensure site Bengali display font is ready before rendering canvas text
  useEffect(() => {
    let active = true;
    const loadFont = async () => {
      try {
        if (typeof document !== 'undefined' && document.fonts?.load) {
          await document.fonts.load('700 44px "LiShadhinata2Site"');
          await document.fonts.ready;
        }
      } catch {
        // fallback gracefully to system Bengali font
      } finally {
        if (active) setFontReady(true);
      }
    };
    void loadFont();
    return () => {
      active = false;
    };
  }, []);

  // Always revoke temporary in-RAM blob URL on unmount so nothing lingers
  useEffect(() => {
    return () => {
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
      userImgRef.current = null;
    };
  }, []);

  const drawCardToCanvas = useCallback(
    (targetCanvas: HTMLCanvasElement, forExport: boolean) => {
      const ctx = targetCanvas.getContext('2d');
      if (!ctx) return;

      ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

      // 1. Blank template background
      const tpl = templateImgRef.current;
      if (tpl) {
        ctx.drawImage(tpl, 0, 0, CANVAS_SIZE, CANVAS_SIZE);
      } else {
        ctx.fillStyle = '#1E4364';
        ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
      }

      // 2. Clipped photo frame
      ctx.save();
      drawRoundedRectPath(
        ctx,
        PHOTO_SLOT.x,
        PHOTO_SLOT.y,
        PHOTO_SLOT.w,
        PHOTO_SLOT.h,
        PHOTO_SLOT.radius,
      );
      ctx.clip();

      ctx.fillStyle = PHOTO_SLOT.bgColor;
      ctx.fillRect(PHOTO_SLOT.x, PHOTO_SLOT.y, PHOTO_SLOT.w, PHOTO_SLOT.h);

      const userImg = userImgRef.current;
      if (userImg && userImg.naturalWidth > 0 && userImg.naturalHeight > 0) {
        const baseScale = Math.max(
          PHOTO_SLOT.w / userImg.naturalWidth,
          PHOTO_SLOT.h / userImg.naturalHeight,
        );
        const drawScale = baseScale * zoom;
        const drawW = userImg.naturalWidth * drawScale;
        const drawH = userImg.naturalHeight * drawScale;
        const cx = PHOTO_SLOT.x + PHOTO_SLOT.w / 2 + offsetX;
        const cy = PHOTO_SLOT.y + PHOTO_SLOT.h / 2 + offsetY;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(userImg, cx - drawW / 2, cy - drawH / 2, drawW, drawH);
      } else if (!forExport) {
        // Subtle upload hint inside blank preview slot (never included in exported file)
        ctx.fillStyle = '#64748B';
        ctx.font = '600 28px "LiShadhinata2Site", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          'আপনার ছবি এখানে দিন',
          PHOTO_SLOT.x + PHOTO_SLOT.w / 2,
          PHOTO_SLOT.y + PHOTO_SLOT.h / 2 - 14,
        );
        ctx.fillStyle = '#94A3B8';
        ctx.font = '500 21px "LiShadhinata2Site", system-ui, sans-serif';
        ctx.fillText(
          'উপরে "ছবি নির্বাচন করুন" বাটনে চাপ দিন',
          PHOTO_SLOT.x + PHOTO_SLOT.w / 2,
          PHOTO_SLOT.y + PHOTO_SLOT.h / 2 + 24,
        );
      }
      ctx.restore();

      // 3. Crisp golden border around rounded photo frame
      ctx.save();
      drawRoundedRectPath(
        ctx,
        PHOTO_SLOT.x,
        PHOTO_SLOT.y,
        PHOTO_SLOT.w,
        PHOTO_SLOT.h,
        PHOTO_SLOT.radius,
      );
      ctx.lineWidth = PHOTO_SLOT.borderWidth;
      ctx.strokeStyle = PHOTO_SLOT.borderColor;
      ctx.stroke();
      ctx.restore();

      // 4. Dark navy name pill & centered white Bengali name
      const trimmedName = name.trim();
      const displayText = trimmedName || (forExport ? '' : 'আপনার নাম');
      if (displayText) {
        let fontSize = 44;
        const maxTextWidth = NAME_PILL.maxW - NAME_PILL.paddingX * 2;
        ctx.save();
        while (fontSize > 24) {
          ctx.font = `700 ${fontSize}px "LiShadhinata2Site", system-ui, sans-serif`;
          if (ctx.measureText(displayText).width <= maxTextWidth) break;
          fontSize -= 2;
        }
        const measuredW = ctx.measureText(displayText).width;
        const pillW = Math.max(
          NAME_PILL.baseW,
          Math.min(NAME_PILL.maxW, measuredW + NAME_PILL.paddingX * 2),
        );
        const pillX = (CANVAS_SIZE - pillW) / 2;
        const pillY = NAME_PILL.y;

        // Soft drop shadow behind pill
        ctx.save();
        ctx.shadowColor = 'rgba(4, 21, 41, 0.35)';
        ctx.shadowBlur = 16;
        ctx.shadowOffsetY = 6;
        drawRoundedRectPath(ctx, pillX, pillY, pillW, NAME_PILL.h, NAME_PILL.radius);
        ctx.fillStyle = NAME_PILL.bgColor;
        ctx.fill();
        ctx.restore();

        // Name text
        ctx.font = `700 ${fontSize}px "LiShadhinata2Site", system-ui, sans-serif`;
        ctx.fillStyle = trimmedName ? NAME_PILL.textColor : 'rgba(255, 255, 255, 0.55)';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(displayText, CANVAS_SIZE / 2, pillY + NAME_PILL.h / 2 + 2);
        ctx.restore();
      }
    },
    [name, zoom, offsetX, offsetY],
  );

  // Redraw preview canvas whenever any state changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    drawCardToCanvas(canvas, false);
  }, [drawCardToCanvas, hasPhoto, templateReady, fontReady]);

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setFormHint('অনুগ্রহ করে একটি সঠিক ছবি (JPG, PNG বা WebP) নির্বাচন করুন।');
      return;
    }

    // Revoke previous blob URL so nothing stays in RAM
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }

    const nextUrl = URL.createObjectURL(file);
    objectUrlRef.current = nextUrl;

    const img = new Image();
    img.onload = () => {
      userImgRef.current = img;
      setHasPhoto(true);
      setZoom(1);
      setOffsetX(0);
      setOffsetY(0);
      setFormHint('');
    };
    img.onerror = () => {
      if (objectUrlRef.current === nextUrl) {
        URL.revokeObjectURL(nextUrl);
        objectUrlRef.current = null;
      }
      setFormHint('ছবিটি পড়া যায়নি। অন্য একটি ছবি দিয়ে চেষ্টা করুন।');
    };
    img.src = nextUrl;
  };

  const handleClearPhoto = () => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    userImgRef.current = null;
    setHasPhoto(false);
    setZoom(1);
    setOffsetX(0);
    setOffsetY(0);
    setFormHint('');
  };

  const handleResetPosition = () => {
    setZoom(1);
    setOffsetX(0);
    setOffsetY(0);
  };

  const nudge = (dx: number, dy: number) => {
    setOffsetX((prev) => Math.max(-420, Math.min(420, prev + dx)));
    setOffsetY((prev) => Math.max(-420, Math.min(420, prev + dy)));
  };

  const clampZoom = (val: number) => Math.max(0.6, Math.min(3, Number(val.toFixed(2))));

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!hasPhoto) return;
    if (pinchStateRef.current.active) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originOffsetX: offsetX,
      originOffsetY: offsetY,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragStateRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const scale = rect.width > 0 ? CANVAS_SIZE / rect.width : 1;
    const dx = (e.clientX - drag.startX) * scale;
    const dy = (e.clientY - drag.startY) * scale;
    setOffsetX(Math.max(-420, Math.min(420, Math.round(drag.originOffsetX + dx))));
    setOffsetY(Math.max(-420, Math.min(420, Math.round(drag.originOffsetY + dy))));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragStateRef.current.pointerId === e.pointerId) {
      dragStateRef.current.active = false;
      setIsDragging(false);
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (!hasPhoto || e.touches.length !== 2) return;
    dragStateRef.current.active = false;
    setIsDragging(false);
    const dx = e.touches[0].clientX - e.touches[1].clientX;
    const dy = e.touches[0].clientY - e.touches[1].clientY;
    pinchStateRef.current = {
      active: true,
      startDist: Math.hypot(dx, dy) || 1,
      startZoom: zoom,
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (!pinchStateRef.current.active || e.touches.length !== 2) return;
    const dx = e.touches[0].clientX - e.touches[1].clientX;
    const dy = e.touches[0].clientY - e.touches[1].clientY;
    const dist = Math.hypot(dx, dy);
    const ratio = dist / (pinchStateRef.current.startDist || 1);
    setZoom(clampZoom(pinchStateRef.current.startZoom * ratio));
  };

  const handleTouchEnd = () => {
    pinchStateRef.current.active = false;
  };

  const handleDownload = async () => {
    if (!hasPhoto) {
      setFormHint('ডাউনলোড করার আগে একটি ছবি নির্বাচন করুন।');
      showToast('প্রথমে আপনার ছবি আপলোড করুন', 'error');
      return;
    }
    if (!name.trim()) {
      setFormHint('ডাউনলোড করার আগে আপনার নাম লিখুন।');
      showToast('প্রথমে আপনার নাম লিখুন', 'error');
      return;
    }
    if (!templateImgRef.current) {
      showToast('ফটোকার্ড টেমপ্লেট এখনো লোড হয়নি, একটু অপেক্ষা করুন', 'error');
      return;
    }

    setDownloading(true);
    setFormHint('');
    try {
      if (typeof document !== 'undefined' && document.fonts?.load) {
        await document.fonts.load('700 44px "LiShadhinata2Site"').catch(() => undefined);
      }

      const out = document.createElement('canvas');
      out.width = CANVAS_SIZE;
      out.height = CANVAS_SIZE;
      drawCardToCanvas(out, true);

      const safeSlug = name
        .trim()
        .replace(/[^\p{L}\p{N}\s_-]/gu, '')
        .replace(/\s+/g, '-')
        .slice(0, 40);
      const fileName = `chirokumar-photocard-${safeSlug || 'member'}.png`;

      await new Promise<void>((resolve, reject) => {
        out.toBlob(
          (blob) => {
            if (!blob) {
              reject(new Error('PNG তৈরি করা যায়নি'));
              return;
            }
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = fileName;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            window.setTimeout(() => URL.revokeObjectURL(url), 4000);
            resolve();
          },
          'image/png',
          1,
        );
      });

      showToast('ফটোকার্ড সফলভাবে ডাউনলোড হয়েছে!');
    } catch {
      showToast('ফটোকার্ড ডাউনলোড করা যায়নি, আবার চেষ্টা করুন', 'error');
    } finally {
      setDownloading(false);
    }
  };

  const content = (
    <div className={embedded ? 'space-y-8' : 'max-w-5xl mx-auto px-4 sm:px-6 space-y-8'}>
      {/* Page Heading (hidden when embedded in StudioPage) */}
      {!embedded ? (
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">
            ফটোকার্ড বানান
          </h1>
          <p className="text-sm sm:text-base text-slate-600">
            শুধু আপনার নাম লিখুন এবং ছবি আপলোড করে পছন্দমতো জুম ও পজিশন ঠিক করে চিরকুমার সংঘ, বাংলাদেশের অফিসিয়াল ফটোকার্ড ডাউনলোড করুন।
          </p>
        </div>
      ) : null}

        {/* Main Editor Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Live 1:1 Photocard Canvas Preview */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-slate-800">লাইভ প্রিভিউ</span>
              {hasPhoto ? (
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                  <Move className="w-3.5 h-3.5" />
                  <span>ছবি টেনে ডানে-বামে বা উপরে-নিচে সরান</span>
                </span>
              ) : (
                <span className="text-xs text-slate-500">১০২৪ × ১০২৪ PNG</span>
              )}
            </div>

            {templateError ? (
              <div className="aspect-square w-full rounded-xl border border-red-200 bg-red-50 flex flex-col items-center justify-center p-6 text-center gap-2">
                <p className="text-sm font-semibold text-red-700">
                  ফটোকার্ড টেমপ্লেট লোড করা যায়নি
                </p>
                <p className="text-xs text-red-600">
                  পেজটি রিলোড করে আবার চেষ্টা করুন।
                </p>
              </div>
            ) : (
              <div className="relative aspect-square w-full max-w-[540px] mx-auto rounded-xl overflow-hidden border border-slate-200 bg-[#1e4364]">
                <canvas
                  ref={canvasRef}
                  width={CANVAS_SIZE}
                  height={CANVAS_SIZE}
                  aria-label="ফটোকার্ড প্রিভিউ"
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  onTouchStart={handleTouchStart}
                  onTouchMove={handleTouchMove}
                  onTouchEnd={handleTouchEnd}
                  className={`w-full h-full block touch-none select-none ${
                    hasPhoto ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-default'
                  }`}
                />
              </div>
            )}
          </div>

          {/* Right: Controls */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs space-y-5">
            {/* Name input */}
            <div className="space-y-1.5">
              <label
                htmlFor="photocard-name-input"
                className="block text-sm font-semibold text-slate-900"
              >
                আপনার নাম লিখুন
              </label>
              <input
                id="photocard-name-input"
                type="text"
                value={name}
                maxLength={50}
                onChange={(e) => {
                  setName(e.target.value);
                  if (formHint) setFormHint('');
                }}
                placeholder="যেমন: মোঃ নাজমুল সেখ"
                className="w-full px-3.5 py-2.5 min-h-[44px] text-sm sm:text-base border border-slate-300 rounded-xl bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            {/* Photo Upload */}
            <div className="space-y-2.5">
              <span className="block text-sm font-semibold text-slate-900">
                ছবি আপলোড করুন
              </span>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handlePhotoChange}
                className="hidden"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-[#10385e] hover:bg-[#0c2d4c] rounded-xl transition-colors cursor-pointer"
                >
                  <ImagePlus className="w-4 h-4 shrink-0" />
                  <span>{hasPhoto ? 'অন্য ছবি নির্বাচন করুন' : 'ছবি নির্বাচন করুন'}</span>
                </button>
                {hasPhoto ? (
                  <button
                    type="button"
                    onClick={handleClearPhoto}
                    aria-label="ছবি সরান"
                    title="ছবি সরান"
                    className="inline-flex items-center justify-center w-11 h-11 rounded-xl border border-red-200 bg-red-50 text-red-600 hover:bg-red-100 transition-colors cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                ) : null}
              </div>

              <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2.5 text-xs text-emerald-900 leading-relaxed">
                <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <span>
                  আপনার ছবি ও নাম শুধু আপনার ফোনে/ব্রাউজারেই প্রসেস হয় — ডাটাবেজ বা ক্যাশে কখনোই সেভ করা হয় না।
                </span>
              </div>
            </div>

            {/* Position & Zoom Controls */}
            <div className="space-y-4 pt-1 border-t border-slate-100">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-900">
                  ছবি জুম ও পজিশন ঠিক করুন
                </span>
                <button
                  type="button"
                  disabled={!hasPhoto}
                  onClick={handleResetPosition}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>রিসেট</span>
                </button>
              </div>

              {/* Zoom Slider */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span className="font-medium">জুম (ছোট / বড়)</span>
                  <span className="font-semibold tabular-nums">{Math.round(zoom * 100)}%</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    disabled={!hasPhoto}
                    aria-label="জুম আউট"
                    onClick={() => setZoom((z) => clampZoom(z - 0.1))}
                    className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-45 cursor-pointer shrink-0"
                  >
                    <ZoomOut className="w-4 h-4" />
                  </button>
                  <input
                    type="range"
                    min={0.6}
                    max={3}
                    step={0.02}
                    disabled={!hasPhoto}
                    value={zoom}
                    onChange={(e) => setZoom(clampZoom(Number(e.target.value)))}
                    className="flex-1 accent-[#10385e] disabled:opacity-45 cursor-pointer"
                  />
                  <button
                    type="button"
                    disabled={!hasPhoto}
                    aria-label="জুম ইন"
                    onClick={() => setZoom((z) => clampZoom(z + 0.1))}
                    className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-45 cursor-pointer shrink-0"
                  >
                    <ZoomIn className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Up/Down Slider */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span className="font-medium">উপরে / নিচে</span>
                  <span className="tabular-nums text-slate-500">{offsetY}</span>
                </div>
                <input
                  type="range"
                  min={-300}
                  max={300}
                  step={2}
                  disabled={!hasPhoto}
                  value={offsetY}
                  onChange={(e) => setOffsetY(Number(e.target.value))}
                  className="w-full accent-[#10385e] disabled:opacity-45 cursor-pointer"
                />
              </div>

              {/* Left/Right Slider */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span className="font-medium">ডানে / বামে</span>
                  <span className="tabular-nums text-slate-500">{offsetX}</span>
                </div>
                <input
                  type="range"
                  min={-300}
                  max={300}
                  step={2}
                  disabled={!hasPhoto}
                  value={offsetX}
                  onChange={(e) => setOffsetX(Number(e.target.value))}
                  className="w-full accent-[#10385e] disabled:opacity-45 cursor-pointer"
                />
              </div>

              {/* Quick directional nudge buttons */}
              <div className="grid grid-cols-4 gap-2">
                <button
                  type="button"
                  disabled={!hasPhoto}
                  onClick={() => nudge(0, -14)}
                  className="inline-flex items-center justify-center gap-1 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-45 cursor-pointer"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                  <span>উপরে</span>
                </button>
                <button
                  type="button"
                  disabled={!hasPhoto}
                  onClick={() => nudge(0, 14)}
                  className="inline-flex items-center justify-center gap-1 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-45 cursor-pointer"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                  <span>নিচে</span>
                </button>
                <button
                  type="button"
                  disabled={!hasPhoto}
                  onClick={() => nudge(-14, 0)}
                  className="inline-flex items-center justify-center gap-1 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-45 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>বামে</span>
                </button>
                <button
                  type="button"
                  disabled={!hasPhoto}
                  onClick={() => nudge(14, 0)}
                  className="inline-flex items-center justify-center gap-1 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-45 cursor-pointer"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                  <span>ডানে</span>
                </button>
              </div>
            </div>

            {formHint ? (
              <p className="text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5">
                {formHint}
              </p>
            ) : null}

            {/* Download Button */}
            <button
              type="button"
              disabled={downloading || !templateReady}
              onClick={() => void handleDownload()}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[48px] text-sm sm:text-base font-bold text-white bg-blue-700 hover:bg-blue-800 active:scale-[0.99] rounded-xl transition-all disabled:opacity-60 cursor-pointer"
            >
              <Download className="w-5 h-5" />
              <span>{downloading ? 'ডাউনলোড হচ্ছে...' : 'ফটোকার্ড ডাউনলোড করুন (PNG)'}</span>
            </button>
          </div>
        </div>

        {/* Instructions: How to generate official Digital ID Card from Member Dashboard */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-7 shadow-xs space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                <BadgeCheck className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                  ডিজিটাল আইডি কার্ড কীভাবে বানাবেন?
                </h2>
                <p className="text-xs sm:text-sm text-slate-600">
                  সদস্য নম্বর ও পদবীসহ অফিসিয়াল ডিজিটাল আইডি কার্ড তৈরি করতে সদস্য ড্যাশবোর্ডে লগইন করুন।
                </p>
              </div>
            </div>
          </div>

          <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <li className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-1.5">
              <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-[#10385e] text-white text-xs font-bold">
                ১
              </span>
              <h3 className="text-sm font-bold text-slate-900">সদস্য লগইন-এ যান</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                উপরের মেনু থেকে <strong>সদস্য লগইন</strong> পেজে প্রবেশ করুন। নিবন্ধন করা না থাকলে আগে বায়োডাটা জমা দিন।
              </p>
            </li>

            <li className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-1.5">
              <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-[#10385e] text-white text-xs font-bold">
                ২
              </span>
              <h3 className="text-sm font-bold text-slate-900">সদস্য নম্বর ও পাসওয়ার্ড দিন</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                আপনার সদস্য নম্বর (যেমন: <strong>CKS-101</strong>) এবং পাসওয়ার্ড দিন। প্রথমবার বা ডিফল্ট পাসওয়ার্ড হলো <strong>1234</strong>।
              </p>
            </li>

            <li className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-1.5">
              <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-[#10385e] text-white text-xs font-bold">
                ৩
              </span>
              <h3 className="text-sm font-bold text-slate-900">ডিজিটাল আইডি কার্ড খুলুন</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                <strong>সদস্য ড্যাশবোর্ডে</strong> ঢুকে <strong>&ldquo;ডিজিটাল আইডি কার্ড&rdquo;</strong> অপশনে ক্লিক করলেই আপনার অফিসিয়াল কার্ড দেখা যাবে।
              </p>
            </li>

            <li className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-1.5">
              <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-[#10385e] text-white text-xs font-bold">
                ৪
              </span>
              <h3 className="text-sm font-bold text-slate-900">ডাউনলোড ও শেয়ার করুন</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                প্রয়োজনে ছবি পরিবর্তন বা ঠিক করে আপনার অফিসিয়াল ডিজিটাল আইডি কার্ড হাই-কোয়ালিটি ইমেজ হিসেবে ডাউনলোড বা শেয়ার করুন।
              </p>
            </li>
          </ol>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <p className="text-xs text-slate-600">
              টিপস: নিরাপত্তার জন্য প্রথমবার <strong>1234</strong> দিয়ে লগইন করার পর ড্যাশবোর্ডের <strong>পাসওয়ার্ড পরিবর্তন</strong> থেকে নিজের পাসওয়ার্ড সেট করে নিন।
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => navigate(currentMemberAuth ? '/member/dashboard' : '/member/login')}
                className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs sm:text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>{currentMemberAuth ? 'সদস্য ড্যাশবোর্ডে যান' : 'সদস্য লগইন করুন'}</span>
              </button>
              {!currentMemberAuth ? (
                <button
                  type="button"
                  onClick={() => navigate('/biodata')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs sm:text-sm font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>বায়োডাটা জমা দিন</span>
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </div>
  );

  if (embedded) return content;
  return <section className="py-8 sm:py-12 bg-slate-50/70 min-h-[75vh]">{content}</section>;
}
