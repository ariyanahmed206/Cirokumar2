import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Download,
  ImagePlus,
  Loader2,
  Move,
  Quote,
  RotateCcw,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { removePhotoBackground } from '../utils/bgRemoval';

// Exact dimensions of the official blank quote poster template
const CANVAS_W = 1022;
const CANVAS_H = 1280;
const QUOTE_TEMPLATE_SRC = '/assets/aistudio/20261231_235742_82cb87c6.jpg';

// Safe measured regions matching the filled sample poster
const PORTRAIT_CLIP = {
  x: 420,
  y: 174, // strictly below top-right circular avatar badge (~y=160)
  w: CANVAS_W - 420,
  h: 1222 - 174, // strictly above white footer bar (y=1237..1252)
};

const PORTRAIT_ANCHOR = {
  cx: 774,
  bottomY: 1222,
  defaultMaxW: 548,
  defaultMaxH: 954,
};

const QUOTE_BOX = {
  x: 34,
  y: 210,
  maxW: 540,
  maxH: 540,
};

const AUTHOR_NAME_BOX = {
  x: 46,
  centerY: 944, // cleanly above yellow horizontal line at y=994
  maxW: 468,
};

function wrapBengaliLines(
  ctx: CanvasRenderingContext2D,
  rawText: string,
  maxWidth: number,
): string[] {
  const paragraphs = rawText.split(/\r?\n/);
  const lines: string[] = [];
  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        if (ctx.measureText(word).width > maxWidth) {
          let chunk = '';
          for (const ch of Array.from(word)) {
            if (ctx.measureText(chunk + ch).width <= maxWidth) {
              chunk += ch;
            } else {
              if (chunk) lines.push(chunk);
              chunk = ch;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

export function QuotePosterMaker() {
  const { showToast } = useStore();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const tplImgRef = useRef<HTMLImageElement | null>(null);

  // Kept strictly in browser RAM — never saved to DB, localStorage, or server
  const rawPhotoRef = useRef<HTMLImageElement | null>(null);
  const cutoutCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const processTokenRef = useRef(0);

  const [authorName, setAuthorName] = useState('');
  const [quoteText, setQuoteText] = useState('');
  const [hasPhoto, setHasPhoto] = useState(false);
  const [autoRemoveBg, setAutoRemoveBg] = useState(true);
  const [isRemovingBg, setIsRemovingBg] = useState(false);
  const [cutoutReady, setCutoutReady] = useState(false);
  const [cutoutMethod, setCutoutMethod] = useState<'ai' | 'fallback' | null>(null);

  const [zoom, setZoom] = useState(1);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const [fontReady, setFontReady] = useState(false);
  const [tplReady, setTplReady] = useState(false);
  const [tplError, setTplError] = useState(false);
  const [busyAction, setBusyAction] = useState<'download' | 'share' | null>(null);
  const [hint, setHint] = useState('');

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

  // Load Bengali display font
  useEffect(() => {
    let active = true;
    const loadFont = async () => {
      try {
        if (typeof document !== 'undefined' && document.fonts?.load) {
          await document.fonts.load('700 46px "LiShadhinata2Site"');
          await document.fonts.ready;
        }
      } catch {
        // graceful fallback to system Bengali font
      } finally {
        if (active) setFontReady(true);
      }
    };
    void loadFont();
    return () => {
      active = false;
    };
  }, []);

  // Load official blank quote-poster template
  useEffect(() => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      tplImgRef.current = img;
      setTplReady(true);
      setTplError(false);
    };
    img.onerror = () => {
      tplImgRef.current = null;
      setTplError(true);
    };
    img.src = QUOTE_TEMPLATE_SRC;
    return () => {
      tplImgRef.current = null;
    };
  }, []);

  // Release temporary RAM resources on unmount
  useEffect(() => {
    return () => {
      processTokenRef.current += 1;
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
      rawPhotoRef.current = null;
      cutoutCanvasRef.current = null;
    };
  }, []);

  const runBgRemoval = useCallback(
    async (img: HTMLImageElement, token: number) => {
      setIsRemovingBg(true);
      try {
        const res = await removePhotoBackground(img);
        if (processTokenRef.current !== token) return;
        cutoutCanvasRef.current = res.canvas;
        setCutoutMethod(res.method);
        setCutoutReady(true);
      } catch {
        if (processTokenRef.current !== token) return;
        cutoutCanvasRef.current = null;
        setCutoutReady(false);
        setCutoutMethod(null);
        showToast('ব্যাকগ্রাউন্ড রিমুভ করা যায়নি, মূল ছবি দেখানো হচ্ছে', 'info');
      } finally {
        if (processTokenRef.current === token) {
          setIsRemovingBg(false);
        }
      }
    },
    [showToast],
  );

  const drawPoster = useCallback(
    (canvas: HTMLCanvasElement, forExport: boolean) => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

      // 1. Official blank template background
      if (tplImgRef.current) {
        ctx.drawImage(tplImgRef.current, 0, 0, CANVAS_W, CANVAS_H);
      } else {
        ctx.fillStyle = '#0f3f67';
        ctx.fillRect(0, 0, CANVAS_W, 831);
        ctx.fillStyle = '#d10000';
        ctx.fillRect(0, 831, CANVAS_W, CANVAS_H - 831);
      }

      // 2. Uploaded portrait (auto background removed when enabled), clipped safely above footer & below top-right badge
      const activeSource: CanvasImageSource | null = autoRemoveBg
        ? cutoutCanvasRef.current || rawPhotoRef.current
        : rawPhotoRef.current;

      const srcW =
        activeSource instanceof HTMLCanvasElement
          ? activeSource.width
          : activeSource instanceof HTMLImageElement
            ? activeSource.naturalWidth
            : 0;
      const srcH =
        activeSource instanceof HTMLCanvasElement
          ? activeSource.height
          : activeSource instanceof HTMLImageElement
            ? activeSource.naturalHeight
            : 0;

      if (activeSource && srcW > 0 && srcH > 0) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(PORTRAIT_CLIP.x, PORTRAIT_CLIP.y, PORTRAIT_CLIP.w, PORTRAIT_CLIP.h);
        ctx.clip();

        const baseScale = Math.min(
          PORTRAIT_ANCHOR.defaultMaxW / srcW,
          PORTRAIT_ANCHOR.defaultMaxH / srcH,
        );
        const drawScale = baseScale * zoom;
        const drawW = srcW * drawScale;
        const drawH = srcH * drawScale;
        const drawX = PORTRAIT_ANCHOR.cx - drawW / 2 + offsetX;
        const drawY = PORTRAIT_ANCHOR.bottomY - drawH + offsetY;

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(activeSource, drawX, drawY, drawW, drawH);
        ctx.restore();
      } else if (!forExport) {
        // Subtle dashed silhouette guide in preview only (never exported)
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
        ctx.setLineDash([10, 8]);
        ctx.lineWidth = 2;
        ctx.strokeRect(560, 290, 412, 870);
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
        ctx.font = '600 26px "LiShadhinata2Site", "Noto Sans Bengali", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('আপনার ছবি', 766, 700);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.48)';
        ctx.font = '500 20px "LiShadhinata2Site", "Noto Sans Bengali", sans-serif';
        ctx.fillText('(অটো ব্যাকগ্রাউন্ড রিমুভ হবে)', 766, 742);
        ctx.restore();
      }

      // 3. Quote text (left-aligned crisp bold white Bengali on navy area)
      const trimmedQuote = quoteText.trim();
      const displayQuote =
        trimmedQuote ||
        (forExport
          ? ''
          : 'এখানে আপনার পছন্দের উক্তি বা বার্তা লিখুন। সাথে সাথেই সুন্দর পোস্টার তৈরি হয়ে যাবে।');

      if (displayQuote) {
        const effectiveMaxW = hasPhoto ? QUOTE_BOX.maxW : 880;
        let fontSize = hasPhoto ? 50 : 54;
        let lines: string[] = [];
        let lineHeight = fontSize * 1.36;

        ctx.save();
        while (fontSize >= 24) {
          ctx.font = `700 ${fontSize}px "LiShadhinata2Site", "Noto Sans Bengali", system-ui, sans-serif`;
          lines = wrapBengaliLines(ctx, displayQuote, effectiveMaxW);
          lineHeight = fontSize * 1.36;
          if (lines.length * lineHeight <= QUOTE_BOX.maxH) break;
          fontSize -= 2;
        }

        const totalH = lines.length * lineHeight;
        // Upper-middle positioning inside navy zone matching the sample poster
        const topStartY = Math.max(QUOTE_BOX.y, 455 - totalH / 2);
        let y = topStartY + lineHeight / 2;

        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.font = `700 ${fontSize}px "LiShadhinata2Site", "Noto Sans Bengali", system-ui, sans-serif`;
        ctx.fillStyle = trimmedQuote ? '#FFFFFF' : 'rgba(255, 255, 255, 0.48)';
        ctx.shadowColor = 'rgba(4, 20, 44, 0.48)';
        ctx.shadowBlur = 10;
        ctx.shadowOffsetY = 2;

        for (const line of lines) {
          ctx.fillText(line, QUOTE_BOX.x, y);
          y += lineHeight;
        }
        ctx.restore();
      }

      // 4. Author name (left-aligned crisp bold white right above the yellow line at y=994)
      const trimmedName = authorName.trim();
      const displayName = trimmedName || (forExport ? '' : 'আপনার নাম');
      if (displayName) {
        ctx.save();
        let nameSize = 46;
        while (nameSize > 24) {
          ctx.font = `700 ${nameSize}px "LiShadhinata2Site", "Noto Sans Bengali", system-ui, sans-serif`;
          if (ctx.measureText(displayName).width <= AUTHOR_NAME_BOX.maxW) break;
          nameSize -= 2;
        }

        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.font = `700 ${nameSize}px "LiShadhinata2Site", "Noto Sans Bengali", system-ui, sans-serif`;
        ctx.fillStyle = trimmedName ? '#FFFFFF' : 'rgba(255, 255, 255, 0.56)';
        ctx.shadowColor = 'rgba(80, 0, 0, 0.35)';
        ctx.shadowBlur = 8;
        ctx.shadowOffsetY = 2;
        ctx.fillText(displayName, AUTHOR_NAME_BOX.x, AUTHOR_NAME_BOX.centerY);
        ctx.restore();
      }
    },
    [authorName, autoRemoveBg, hasPhoto, offsetX, offsetY, quoteText, zoom],
  );

  // Redraw preview canvas whenever any visual state changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    drawPoster(canvas, false);
  }, [drawPoster, fontReady, tplReady, cutoutReady, isRemovingBg]);

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setHint('অনুগ্রহ করে একটি সঠিক ছবি (JPG, PNG বা WebP) নির্বাচন করুন।');
      return;
    }

    processTokenRef.current += 1;
    const token = processTokenRef.current;

    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }

    const nextUrl = URL.createObjectURL(file);
    objectUrlRef.current = nextUrl;

    const img = new Image();
    img.onload = () => {
      if (processTokenRef.current !== token) return;
      rawPhotoRef.current = img;
      cutoutCanvasRef.current = null;
      setCutoutReady(false);
      setCutoutMethod(null);
      setHasPhoto(true);
      setZoom(1);
      setOffsetX(0);
      setOffsetY(0);
      setHint('');

      if (autoRemoveBg) {
        void runBgRemoval(img, token);
      }
    };
    img.onerror = () => {
      if (objectUrlRef.current === nextUrl) {
        URL.revokeObjectURL(nextUrl);
        objectUrlRef.current = null;
      }
      setHint('ছবিটি পড়া যায়নি। অন্য একটি ছবি দিয়ে চেষ্টা করুন।');
    };
    img.src = nextUrl;
  };

  const handleToggleAutoBg = () => {
    const next = !autoRemoveBg;
    setAutoRemoveBg(next);
    if (next && hasPhoto && rawPhotoRef.current && !cutoutCanvasRef.current && !isRemovingBg) {
      processTokenRef.current += 1;
      void runBgRemoval(rawPhotoRef.current, processTokenRef.current);
    }
  };

  const handleClearPhoto = () => {
    processTokenRef.current += 1;
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    rawPhotoRef.current = null;
    cutoutCanvasRef.current = null;
    setHasPhoto(false);
    setCutoutReady(false);
    setCutoutMethod(null);
    setIsRemovingBg(false);
    setZoom(1);
    setOffsetX(0);
    setOffsetY(0);
  };

  const handleResetPosition = () => {
    setZoom(1);
    setOffsetX(0);
    setOffsetY(0);
  };

  const clampZoom = (val: number) => Math.max(0.5, Math.min(3, Number(val.toFixed(2))));

  const nudge = (dx: number, dy: number) => {
    setOffsetX((prev) => Math.max(-360, Math.min(360, prev + dx)));
    setOffsetY((prev) => Math.max(-360, Math.min(360, prev + dy)));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!hasPhoto || pinchStateRef.current.active) return;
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
    const scale = rect.width > 0 ? CANVAS_W / rect.width : 1;
    const dx = (e.clientX - drag.startX) * scale;
    const dy = (e.clientY - drag.startY) * scale;
    setOffsetX(Math.max(-360, Math.min(360, Math.round(drag.originOffsetX + dx))));
    setOffsetY(Math.max(-360, Math.min(360, Math.round(drag.originOffsetY + dy))));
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

  const buildExportBlob = async (): Promise<{ blob: Blob; fileName: string }> => {
    if (typeof document !== 'undefined' && document.fonts?.load) {
      await document.fonts.load('700 46px "LiShadhinata2Site"').catch(() => undefined);
    }
    const out = document.createElement('canvas');
    out.width = CANVAS_W;
    out.height = CANVAS_H;
    drawPoster(out, true);

    const safeSlug = authorName
      .trim()
      .replace(/[^\p{L}\p{N}\s_-]/gu, '')
      .replace(/\s+/g, '-')
      .slice(0, 40);
    const fileName = `chirokumar-quote-${safeSlug || 'poster'}.png`;

    const blob = await new Promise<Blob>((resolve, reject) => {
      out.toBlob(
        (b) => {
          if (!b) reject(new Error('PNG তৈরি করা যায়নি'));
          else resolve(b);
        },
        'image/png',
        1,
      );
    });
    return { blob, fileName };
  };

  const triggerDownload = (blob: Blob, fileName: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const validateInputs = (): boolean => {
    if (!tplImgRef.current) {
      showToast('টেম্পলেট এখনো লোড হচ্ছে, একটু অপেক্ষা করুন', 'error');
      return false;
    }
    if (!quoteText.trim()) {
      setHint('পোস্টার তৈরি করতে প্রথমে উক্তি বা টেক্সট লিখুন।');
      showToast('প্রথমে উক্তি বা টেক্সট লিখুন', 'error');
      return false;
    }
    if (!authorName.trim()) {
      setHint('পোস্টার তৈরি করতে আপনার নাম লিখুন।');
      showToast('প্রথমে আপনার নাম লিখুন', 'error');
      return false;
    }
    if (isRemovingBg) {
      showToast('ছবির ব্যাকগ্রাউন্ড রিমুভ হচ্ছে, একটু অপেক্ষা করুন', 'info');
      return false;
    }
    setHint('');
    return true;
  };

  const handleDownload = async () => {
    if (!validateInputs()) return;
    setBusyAction('download');
    try {
      const { blob, fileName } = await buildExportBlob();
      triggerDownload(blob, fileName);
      showToast('উক্তির পোস্টার সফলভাবে ডাউনলোড হয়েছে!');
    } catch {
      showToast('পোস্টার ডাউনলোড করা যায়নি, আবার চেষ্টা করুন', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleShare = async () => {
    if (!validateInputs()) return;
    setBusyAction('share');
    try {
      const { blob, fileName } = await buildExportBlob();
      const file = new File([blob], fileName, { type: 'image/png' });
      const nav = navigator as Navigator & {
        canShare?: (data?: ShareData) => boolean;
      };
      if (nav.share && (!nav.canShare || nav.canShare({ files: [file] }))) {
        await nav.share({
          files: [file],
          title: 'চিরকুমার সংঘ বাংলাদেশ — উক্তির পোস্টার',
          text: `${quoteText.trim()}\n— ${authorName.trim()}`,
        });
        showToast('পোস্টার শেয়ার সম্পন্ন হয়েছে!');
      } else {
        triggerDownload(blob, fileName);
        showToast('এই ব্রাউজারে সরাসরি শেয়ার সাপোর্ট করে না — পোস্টারটি ডাউনলোড করা হয়েছে।', 'info');
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        showToast('শেয়ার করা যায়নি, ডাউনলোড বাটন ব্যবহার করুন', 'error');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleResetAll = () => {
    setAuthorName('');
    setQuoteText('');
    handleClearPhoto();
    setHint('');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Live Poster Canvas Preview */}
      <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-800">
            <Quote className="w-4 h-4 text-red-600" />
            <span>লাইভ প্রিভিউ</span>
          </span>
          {hasPhoto ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
              <Move className="w-3.5 h-3.5" />
              <span>ছবি টেনে ডানে-বামে বা উপরে-নিচে সরান</span>
            </span>
          ) : (
            <span className="text-xs text-slate-500">১০২২ × ১২৮০ PNG</span>
          )}
        </div>

        {tplError ? (
          <div className="aspect-[1022/1280] w-full max-w-[480px] mx-auto rounded-xl border border-red-200 bg-red-50 flex flex-col items-center justify-center p-6 text-center gap-2">
            <p className="text-sm font-semibold text-red-700">
              পোস্টার টেম্পলেট লোড করা যায়নি
            </p>
            <p className="text-xs text-red-600">পেজটি রিলোড করে আবার চেষ্টা করুন।</p>
          </div>
        ) : (
          <div className="relative aspect-[1022/1280] w-full max-w-[480px] mx-auto rounded-xl overflow-hidden border border-slate-200 bg-[#0f3f67] shadow-sm">
            <canvas
              ref={canvasRef}
              width={CANVAS_W}
              height={CANVAS_H}
              aria-label="উক্তির পোস্টার প্রিভিউ"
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

            {isRemovingBg ? (
              <div className="absolute inset-0 bg-slate-950/55 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2.5 text-white p-4 text-center">
                <Loader2 className="w-8 h-8 animate-spin text-amber-400" />
                <p className="text-sm font-bold">ছবির ব্যাকগ্রাউন্ড রিমুভ হচ্ছে...</p>
                <p className="text-xs text-slate-200">
                  সব কাজ আপনার ব্রাউজারেই হচ্ছে, একটু অপেক্ষা করুন
                </p>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {/* Right: Inputs, Photo Cutout, Position & Actions */}
      <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs space-y-5">
        {/* Author Name */}
        <div className="space-y-1.5">
          <label
            htmlFor="quote-poster-name"
            className="block text-sm font-semibold text-slate-900"
          >
            আপনার নাম লিখুন
          </label>
          <input
            id="quote-poster-name"
            type="text"
            value={authorName}
            maxLength={50}
            onChange={(e) => {
              setAuthorName(e.target.value);
              if (hint) setHint('');
            }}
            placeholder="যেমন: মোঃ নাজমুল সেখ"
            className="w-full px-3.5 py-2.5 min-h-[44px] text-sm sm:text-base border border-slate-300 rounded-xl bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
          />
        </div>

        {/* Quote Text */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="quote-poster-text"
              className="block text-sm font-semibold text-slate-900"
            >
              উক্তি / টেক্সট লিখুন
            </label>
            <span className="text-xs text-slate-500 tabular-nums">
              {quoteText.length}/৩৫০
            </span>
          </div>
          <textarea
            id="quote-poster-text"
            rows={4}
            value={quoteText}
            maxLength={350}
            onChange={(e) => {
              setQuoteText(e.target.value);
              if (hint) setHint('');
            }}
            placeholder="আপনার পছন্দের উক্তি বা বার্তা লিখুন..."
            className="w-full px-3.5 py-2.5 text-sm sm:text-base border border-slate-300 rounded-xl bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 resize-none leading-relaxed"
          />
        </div>

        {/* Photo Upload & Auto Background Removal */}
        <div className="space-y-2.5 pt-1 border-t border-slate-100">
          <div className="flex items-center justify-between gap-2">
            <span className="block text-sm font-semibold text-slate-900">
              ছবি আপলোড করুন
            </span>
            {hasPhoto && cutoutReady && autoRemoveBg ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {cutoutMethod === 'ai' ? 'ব্যাকগ্রাউন্ড রিমুভ হয়েছে' : 'ব্যাকগ্রাউন্ড পরিষ্কার হয়েছে'}
                </span>
              </span>
            ) : null}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handlePhotoChange}
            className="hidden"
          />

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isRemovingBg}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-[#10385e] hover:bg-[#0c2d4c] rounded-xl transition-colors disabled:opacity-60 cursor-pointer"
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

          {/* Auto Background Removal Toggle */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 select-none">
            <span className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-800">
              <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
              <span>স্বয়ংক্রিয় ব্যাকগ্রাউন্ড রিমুভ</span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={autoRemoveBg}
              aria-label="স্বয়ংক্রিয় ব্যাকগ্রাউন্ড রিমুভ"
              onClick={handleToggleAutoBg}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                autoRemoveBg ? 'bg-blue-700' : 'bg-slate-300'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                  autoRemoveBg ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Position & Zoom Controls */}
        <div className="space-y-3.5 pt-1 border-t border-slate-100">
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
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span className="font-medium">জুম (ছোট / বড়)</span>
              <span className="font-semibold tabular-nums">{Math.round(zoom * 100)}%</span>
            </div>
            <div className="flex items-center gap-2">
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
                min={0.5}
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

          {/* Directional Nudge Buttons */}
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

        {/* Privacy Notice */}
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2.5 text-xs text-emerald-900 leading-relaxed">
          <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          <span>
            আপনার নাম, উক্তি ও ছবি শুধু আপনার ফোনে/ব্রাউজারেই প্রসেস হয় — ডাটাবেজ বা ক্যাশে কখনোই সেভ করা হয় না।
          </span>
        </div>

        {hint ? (
          <p className="text-xs font-semibold text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
            {hint}
          </p>
        ) : null}

        {/* Download & Share Actions */}
        <div className="space-y-2.5 pt-1">
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => void handleDownload()}
              disabled={busyAction !== null || isRemovingBg}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-3 min-h-[46px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-bold disabled:opacity-60 cursor-pointer transition-colors"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>{busyAction === 'download' ? 'তৈরি হচ্ছে...' : 'ডাউনলোড'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleShare()}
              disabled={busyAction !== null || isRemovingBg}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-3 min-h-[46px] rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-bold disabled:opacity-60 cursor-pointer transition-colors"
            >
              <Share2 className="w-4 h-4 shrink-0" />
              <span>{busyAction === 'share' ? 'অপেক্ষা...' : 'শেয়ার'}</span>
            </button>
          </div>

          {authorName || quoteText || hasPhoto ? (
            <button
              type="button"
              onClick={handleResetAll}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>সব রিসেট করুন</span>
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
