import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  Move,
  RotateCcw,
  X,
} from 'lucide-react';
import { Committee, Member } from '../types';
import { ASSETS } from '../data/seed';
import { getInitials, readImageFile, toBnDigits } from '../utils/bengali';
import {
  CARD_FONT_FAMILY,
  ensureCardFontLoaded,
  loadMemberPhotoForCard,
  loadTemplateImage,
} from '../utils/photocardCache';
import { enhancePortraitImage } from '../utils/photoEnhance';

const CARD_SIZE = 960;
const BULK_EXPORT_SCALE = 2; // 1920x1920 HD PNG for ZIP export
const SINGLE_EXPORT_SCALE = 3; // 2880x2880 Ultra-HD PNG for single card download
const PHOTO_X = 258;
const PHOTO_Y = 282;
const PHOTO_W = 444;
const PHOTO_H = 444;
const PHOTO_R = 24;
const PILL_Y = 748;
const PILL_H = 84;
const PILL_R = 14;
function formatCommitteeCardFooterLinks(facebookUrl?: string): string {
  const host =
    typeof window !== 'undefined' &&
    window.location.hostname &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1' &&
    !window.location.hostname.includes('ai.studio') &&
    !window.location.hostname.includes('run.app')
      ? window.location.hostname.replace(/^www\./i, '')
      : 'cirokumarsanghabd.com';
  let fbPart = 'fb.com/cirokumarsanghabd';
  const rawFb = (facebookUrl || '').trim();
  if (rawFb) {
    try {
      const normalized = /^https?:\/\//i.test(rawFb) ? rawFb : `https://${rawFb}`;
      const u = new URL(normalized);
      const path = u.pathname.replace(/\/+$/, '');
      if (path && path !== '/') {
        fbPart = `fb.com${path}`;
      }
    } catch {
      const cleaned = rawFb
        .replace(/^https?:\/\/(www\.|m\.)?(facebook|fb)\.com/i, '')
        .replace(/^\/+/, '');
      if (cleaned) fbPart = `fb.com/${cleaned}`;
    }
  }
  return `${host}   •   ${fbPart}`;
}

interface FramingState {
  cx: number;
  cy: number;
  zoom: number;
  overrideDataUrl?: string;
}

const DEFAULT_FRAMING: FramingState = { cx: 500, cy: 380, zoom: 1.0 };

interface BulkCardEntry {
  memberId: string;
  name: string;
  role: string;
  isExternal: boolean;
  photoUrl?: string;
  photoVisible: boolean;
  memberObj: Member;
}

interface BulkCommitteePhotocardModalProps {
  committee: Committee;
  membersById: Map<string, Member>;
  logoUrl?: string;
  facebookUrl?: string;
  onClose: () => void;
  onDoneToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function safeFileSegment(value: string): string {
  return (value || '')
    .trim()
    .replace(/[/\\?%*:|"<>]/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 40);
}

function loadImageFromUrl(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (/^https?:\/\//i.test(src)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image load failed'));
    img.src = src;
  });
}

function renderCommitteeCardToCanvas(
  canvas: HTMLCanvasElement,
  templateImg: HTMLImageElement,
  defaultLogoImg: HTMLImageElement | null,
  photoImg: HTMLImageElement | null,
  committeeName: string,
  memberName: string,
  role: string,
  framing: FramingState,
  facebookUrl?: string,
  scale = 1,
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const pixelSize = Math.round(CARD_SIZE * scale);
  if (canvas.width !== pixelSize) canvas.width = pixelSize;
  if (canvas.height !== pixelSize) canvas.height = pixelSize;

  const fontStack = `"${CARD_FONT_FAMILY}", "LiShadhinata2Site", sans-serif`;
  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // 1. Blank committee template
  ctx.clearRect(0, 0, CARD_SIZE, CARD_SIZE);
  ctx.drawImage(templateImg, 0, 0, CARD_SIZE, CARD_SIZE);

  // Seamlessly cover bottom strip of template photo box
  ctx.save();
  ctx.drawImage(
    templateImg,
    PHOTO_X - 8,
    762,
    PHOTO_W + 16,
    52,
    PHOTO_X - 8,
    PHOTO_Y + PHOTO_H - 12,
    PHOTO_W + 16,
    52,
  );
  ctx.restore();

  // 2. Committee Name Header
  const abovePhotoLabel = committeeName.trim() || 'কমিটি';
  let topFontSize = 34;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  while (topFontSize > 22) {
    ctx.font = `400 ${topFontSize}px ${fontStack}`;
    if (ctx.measureText(abovePhotoLabel).width <= 820) break;
    topFontSize -= 2;
  }
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(abovePhotoLabel, CARD_SIZE / 2, 248);
  ctx.restore();

  // 3. Framed Member Photo
  ctx.save();
  drawRoundedRect(ctx, PHOTO_X, PHOTO_Y, PHOTO_W, PHOTO_H, PHOTO_R);
  ctx.clip();

  if (photoImg) {
    const iw = photoImg.naturalWidth || photoImg.width;
    const ih = photoImg.naturalHeight || photoImg.height;
    const baseSide = Math.min(iw, ih);
    const cropSide = baseSide / Math.max(0.85, framing.zoom);

    const targetCx = (framing.cx / 1000) * iw;
    const targetCy = (framing.cy / 1000) * ih;

    const maxSx = Math.max(0, iw - cropSide);
    const maxSy = Math.max(0, ih - cropSide);
    const sx = Math.min(maxSx, Math.max(0, targetCx - cropSide / 2));
    const sy = Math.min(maxSy, Math.max(0, targetCy - cropSide / 2));
    const sw = Math.min(iw, cropSide);
    const sh = Math.min(ih, cropSide);

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(PHOTO_X, PHOTO_Y, PHOTO_W, PHOTO_H);
    ctx.drawImage(photoImg, sx, sy, sw, sh, PHOTO_X, PHOTO_Y, PHOTO_W, PHOTO_H);
  } else if (defaultLogoImg) {
    const iw = defaultLogoImg.naturalWidth || defaultLogoImg.width || 1;
    const ih = defaultLogoImg.naturalHeight || defaultLogoImg.height || 1;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(PHOTO_X, PHOTO_Y, PHOTO_W, PHOTO_H);
    const pad = 28;
    const fit = Math.min((PHOTO_W - pad * 2) / iw, (PHOTO_H - pad * 2) / ih);
    const drawW = iw * fit;
    const drawH = ih * fit;
    ctx.drawImage(
      defaultLogoImg,
      PHOTO_X + (PHOTO_W - drawW) / 2,
      PHOTO_Y + (PHOTO_H - drawH) / 2,
      drawW,
      drawH,
    );
  } else {
    const grad = ctx.createRadialGradient(
      PHOTO_X + PHOTO_W / 2,
      PHOTO_Y + PHOTO_H / 2 - 40,
      30,
      PHOTO_X + PHOTO_W / 2,
      PHOTO_Y + PHOTO_H / 2,
      PHOTO_W * 0.65,
    );
    grad.addColorStop(0, '#1e4e79');
    grad.addColorStop(1, '#0f2d4a');
    ctx.fillStyle = grad;
    ctx.fillRect(PHOTO_X, PHOTO_Y, PHOTO_W, PHOTO_H);
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `400 155px ${fontStack}`;
    ctx.fillText(getInitials(memberName), PHOTO_X + PHOTO_W / 2, PHOTO_Y + PHOTO_H / 2 + 8);
  }
  ctx.restore();

  // Crisp frame border
  ctx.save();
  drawRoundedRect(ctx, PHOTO_X, PHOTO_Y, PHOTO_W, PHOTO_H, PHOTO_R);
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#EDE0AE';
  ctx.stroke();
  ctx.restore();

  // 4. Name Banner
  const cleanName = memberName.trim() || 'সদস্য';
  let nameFontSize = 48;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  while (nameFontSize > 26) {
    ctx.font = `400 ${nameFontSize}px ${fontStack}`;
    if (ctx.measureText(cleanName).width <= 680) break;
    nameFontSize -= 2;
  }
  const nameWidth = ctx.measureText(cleanName).width;
  const pillW = Math.min(780, Math.max(454, nameWidth + 104));
  const pillX = (CARD_SIZE - pillW) / 2;

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 4;
  drawRoundedRect(ctx, pillX, PILL_Y, pillW, PILL_H, PILL_R);
  ctx.fillStyle = '#0A3054';
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `400 ${nameFontSize}px ${fontStack}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(cleanName, CARD_SIZE / 2, PILL_Y + PILL_H / 2 + 3);
  ctx.restore();

  // 5. Role line
  const rawRole = role.trim() || 'সদস্য';
  const commName = committeeName.trim();
  const combinedRole = rawRole.includes(commName) ? rawRole : `${rawRole}, ${commName}`;
  ctx.font = `400 38px ${fontStack}`;
  const isLongDesignation =
    rawRole.length > 18 ||
    combinedRole.length > 34 ||
    ctx.measureText(combinedRole).width > 820;
  const roleLineText = isLongDesignation ? rawRole : combinedRole;

  let roleFontSize = 38;
  while (roleFontSize > 22) {
    ctx.font = `400 ${roleFontSize}px ${fontStack}`;
    if (ctx.measureText(roleLineText).width <= 860) break;
    roleFontSize -= 1;
  }
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.4)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(roleLineText, CARD_SIZE / 2, 880);
  ctx.restore();

  // 6. Website & Facebook Page Links (replaces bottom slogan on committee photocards)
  const footerLinks = formatCommitteeCardFooterLinks(facebookUrl);
  let footerFontSize = 20;
  ctx.save();
  while (footerFontSize > 14) {
    ctx.font = `600 ${footerFontSize}px "Inter", "Segoe UI", Arial, sans-serif`;
    if (ctx.measureText(footerLinks).width <= 880) break;
    footerFontSize -= 1;
  }
  ctx.shadowColor = 'rgba(0, 0, 0, 0.42)';
  ctx.shadowBlur = 5;
  ctx.shadowOffsetY = 1;
  ctx.fillStyle = '#E2E8F0';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(footerLinks, CARD_SIZE / 2, 932);
  ctx.restore();

  ctx.restore();
}

export function BulkCommitteePhotocardModal({
  committee,
  membersById,
  logoUrl,
  facebookUrl,
  onClose,
  onDoneToast,
}: BulkCommitteePhotocardModalProps) {
  const entries = useMemo<BulkCardEntry[]>(() => {
    return committee.assignments.map((a) => {
      const mem = a.isExternal ? undefined : membersById.get(a.memberId);
      const displayName = a.name?.trim() || mem?.name || 'নাম নেই';
      const displayPhoto = a.photoUrl || mem?.photoUrl;
      const memberObj: Member = mem || {
        id: a.memberId,
        memberNo: a.isExternal ? 'তালিকার বাইরে' : 'স্থায়ী সদস্য',
        name: displayName,
        age: 0,
        profession: a.role || 'সদস্য',
        area: '',
        photoUrl: displayPhoto,
        photoVisible: Boolean(displayPhoto),
        joinedAt: '',
      };
      return {
        memberId: a.memberId,
        name: displayName,
        role: a.role || 'সদস্য',
        isExternal: Boolean(a.isExternal || !mem),
        photoUrl: displayPhoto,
        photoVisible: Boolean(displayPhoto),
        memberObj,
      };
    });
  }, [committee.assignments, membersById]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [framings, setFramings] = useState<Record<string, FramingState>>({});
  const [visitedIds, setVisitedIds] = useState<Record<string, boolean>>({});
  const [templateImg, setTemplateImg] = useState<HTMLImageElement | null>(null);
  const [defaultLogoImg, setDefaultLogoImg] = useState<HTMLImageElement | null>(null);
  const [fontReady, setFontReady] = useState(false);
  const [currentPhotoImg, setCurrentPhotoImg] = useState<HTMLImageElement | null>(null);
  const [loadingPhoto, setLoadingPhoto] = useState(false);
  const [exportProgress, setExportProgress] = useState<{ done: number; total: number } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const photoCacheRef = useRef<Map<string, HTMLImageElement | null>>(new Map());
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    startCx: number;
    startCy: number;
  } | null>(null);

  const currentEntry = entries[currentIndex] || null;
  const currentFraming: FramingState = currentEntry
    ? framings[currentEntry.memberId] || DEFAULT_FRAMING
    : DEFAULT_FRAMING;

  useEffect(() => {
    if (!currentEntry) return;
    setVisitedIds((prev) =>
      prev[currentEntry.memberId] ? prev : { ...prev, [currentEntry.memberId]: true },
    );
  }, [currentEntry]);

  useEffect(() => {
    let active = true;
    void ensureCardFontLoaded().then(() => {
      if (active) setFontReady(true);
    });
    loadTemplateImage()
      .then((img) => {
        if (active) setTemplateImg(img);
      })
      .catch(() => {
        if (active) onDoneToast('ফটোকার্ড টেমপ্লেট লোড করা যায়নি', 'error');
      });
    const src = logoUrl || ASSETS.crest;
    loadImageFromUrl(src)
      .then((img) => {
        if (active) setDefaultLogoImg(img);
      })
      .catch(() => {
        if (src !== ASSETS.crest) {
          loadImageFromUrl(ASSETS.crest)
            .then((img) => {
              if (active) setDefaultLogoImg(img);
            })
            .catch(() => undefined);
        }
      });
    return () => {
      active = false;
    };
  }, [logoUrl, onDoneToast]);

  const loadPhotoForEntry = useCallback(
    async (entry: BulkCardEntry, overrideDataUrl?: string): Promise<HTMLImageElement | null> => {
      const cacheKey = overrideDataUrl
        ? `${entry.memberId}:ovr:${overrideDataUrl.length}:${overrideDataUrl.slice(-24)}`
        : `${entry.memberId}:${entry.photoUrl || ''}`;
      if (photoCacheRef.current.has(cacheKey)) {
        return photoCacheRef.current.get(cacheKey) || null;
      }
      try {
        let img: HTMLImageElement | null = null;
        if (overrideDataUrl) {
          img = await loadImageFromUrl(overrideDataUrl);
        } else if (entry.photoUrl) {
          img = await loadMemberPhotoForCard(entry.memberObj);
          if (!img && entry.photoUrl) {
            img = await loadImageFromUrl(entry.photoUrl).catch(() => null);
          }
        }
        photoCacheRef.current.set(cacheKey, img);
        return img;
      } catch {
        photoCacheRef.current.set(cacheKey, null);
        return null;
      }
    },
    [],
  );

  useEffect(() => {
    if (!currentEntry) return;
    let active = true;
    setLoadingPhoto(true);
    void loadPhotoForEntry(currentEntry, currentFraming.overrideDataUrl).then((img) => {
      if (!active) return;
      setCurrentPhotoImg(img);
      setLoadingPhoto(false);
    });
    return () => {
      active = false;
    };
  }, [currentEntry, currentFraming.overrideDataUrl, loadPhotoForEntry]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !templateImg || !currentEntry) return;
    renderCommitteeCardToCanvas(
      canvas,
      templateImg,
      defaultLogoImg,
      currentPhotoImg,
      committee.name,
      currentEntry.name,
      currentEntry.role,
      currentFraming,
      facebookUrl,
    );
  }, [
    templateImg,
    defaultLogoImg,
    currentPhotoImg,
    fontReady,
    committee.name,
    currentEntry,
    currentFraming,
    facebookUrl,
  ]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !exportProgress) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, exportProgress]);

  const updateCurrentFraming = (patch: Partial<FramingState>) => {
    if (!currentEntry) return;
    setFramings((prev) => ({
      ...prev,
      [currentEntry.memberId]: {
        ...(prev[currentEntry.memberId] || DEFAULT_FRAMING),
        ...patch,
      },
    }));
  };

  const handleOverridePhotoPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !currentEntry) return;
    try {
      const res = await readImageFile(file, { preserveOriginal: true });
      if (!res.ok) {
        onDoneToast(res.error || 'ছবি পড়া যায়নি', 'error');
        return;
      }
      updateCurrentFraming({
        overrideDataUrl: res.dataUrl,
        cx: 500,
        cy: 380,
        zoom: 1.0,
      });
    } catch (err: any) {
      onDoneToast(err?.message || 'ছবি পড়া যায়নি', 'error');
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!currentPhotoImg || !currentEntry) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startCx: currentFraming.cx,
      startCy: currentFraming.cy,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const sensitivity = 2.6 / Math.max(0.85, currentFraming.zoom);
    const nextCx = Math.max(0, Math.min(1000, Math.round(drag.startCx - dx * sensitivity)));
    const nextCy = Math.max(0, Math.min(1000, Math.round(drag.startCy - dy * sensitivity)));
    updateCurrentFraming({ cx: nextCx, cy: nextCy });
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const [downloadingSingle, setDownloadingSingle] = useState(false);

  const handleDownloadSingleHd = async () => {
    if (!templateImg || !currentEntry || downloadingSingle || exportProgress) return;
    setDownloadingSingle(true);
    try {
      await ensureCardFontLoaded();
      const rawImg = await loadPhotoForEntry(currentEntry, currentFraming.overrideDataUrl);
      let finalImg = rawImg;
      if (rawImg) {
        try {
          finalImg = await enhancePortraitImage(rawImg, 'balanced');
        } catch {
          finalImg = rawImg;
        }
      }
      const offscreen = document.createElement('canvas');
      renderCommitteeCardToCanvas(
        offscreen,
        templateImg,
        defaultLogoImg,
        finalImg,
        committee.name,
        currentEntry.name,
        currentEntry.role,
        currentFraming,
        facebookUrl,
        SINGLE_EXPORT_SCALE,
      );
      const blob = await new Promise<Blob | null>((resolve) =>
        offscreen.toBlob((b) => resolve(b), 'image/png'),
      );
      if (!blob) {
        onDoneToast('ফটোকার্ড তৈরি করা যায়নি', 'error');
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const safeName = safeFileSegment(currentEntry.name) || 'member';
      const safeRole = safeFileSegment(currentEntry.role) || 'role';
      a.href = url;
      a.download = `${safeName}_${safeRole}_HD.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      onDoneToast(`'${currentEntry.name}' এর হাই-রেজুলেশন (২৮৮০×২৮৮০) কার্ড ডাউনলোড হয়েছে!`);
    } catch {
      onDoneToast('ফটোকার্ড ডাউনলোড করতে সমস্যা হয়েছে', 'error');
    } finally {
      setDownloadingSingle(false);
    }
  };

  const handleDownloadAllZip = async () => {
    if (!templateImg || entries.length === 0) return;
    setExportProgress({ done: 0, total: entries.length });
    try {
      await ensureCardFontLoaded();
      const zip = new JSZip();
      const offscreen = document.createElement('canvas');

      for (let i = 0; i < entries.length; i += 1) {
        const entry = entries[i];
        const framing = framings[entry.memberId] || DEFAULT_FRAMING;
        const rawImg = await loadPhotoForEntry(entry, framing.overrideDataUrl);
        let finalImg = rawImg;
        if (rawImg) {
          const nw = rawImg.naturalWidth || rawImg.width || 0;
          const nh = rawImg.naturalHeight || rawImg.height || 0;
          if (nw > 0 && nh > 0 && Math.min(nw, nh) < 1000) {
            try {
              finalImg = await enhancePortraitImage(rawImg, 'balanced');
            } catch {
              finalImg = rawImg;
            }
          }
        }
        renderCommitteeCardToCanvas(
          offscreen,
          templateImg,
          defaultLogoImg,
          finalImg,
          committee.name,
          entry.name,
          entry.role,
          framing,
          facebookUrl,
          BULK_EXPORT_SCALE,
        );
        const blob = await new Promise<Blob | null>((resolve) =>
          offscreen.toBlob((b) => resolve(b), 'image/png'),
        );
        if (blob) {
          const idxLabel = String(i + 1).padStart(2, '0');
          const safeName = safeFileSegment(entry.name) || 'member';
          const safeRole = safeFileSegment(entry.role) || 'role';
          zip.file(`${idxLabel}_${safeName}_${safeRole}.png`, blob);
        }
        setExportProgress({ done: i + 1, total: entries.length });
      }

      const zipBlob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(zipBlob);
      const a = document.createElement('a');
      const safeComm = safeFileSegment(committee.name) || 'committee';
      a.href = url;
      a.download = `${safeComm}_photocards_HD.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      onDoneToast(
        `${toBnDigits(entries.length)}টি হাই-রেজুলেশন (১৯২০×১৯২০) ফটোকার্ড ZIP হিসেবে ডাউনলোড হয়েছে!`,
      );
    } catch {
      onDoneToast('ফটোকার্ড ZIP তৈরি করতে সমস্যা হয়েছে', 'error');
    } finally {
      setExportProgress(null);
    }
  };

  if (!currentEntry) {
    return null;
  }

  const isFirst = currentIndex === 0;
  const isLast = currentIndex === entries.length - 1;
  const visitedCount = Object.keys(visitedIds).length;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="বাল্ক কমিটি ফটোকার্ড"
    >
      <div className="w-full max-w-4xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden my-auto">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 bg-slate-900 text-white">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold truncate">
              বাল্ক ফটোকার্ড — {committee.name}
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-300 tabular-nums">
              সদস্য {toBnDigits(currentIndex + 1)} / {toBnDigits(entries.length)} · দেখা হয়েছে{' '}
              {toBnDigits(visitedCount)} জন
            </p>
          </div>
          <button
            type="button"
            disabled={Boolean(exportProgress)}
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer disabled:opacity-40"
            aria-label="বন্ধ করুন"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Member progress chips */}
        <div className="px-4 sm:px-6 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center gap-1.5 overflow-x-auto">
          {entries.map((e, idx) => {
            const active = idx === currentIndex;
            const visited = Boolean(visitedIds[e.memberId]);
            return (
              <button
                key={e.memberId}
                type="button"
                disabled={Boolean(exportProgress)}
                onClick={() => setCurrentIndex(idx)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                  active
                    ? 'bg-blue-700 text-white border-blue-700'
                    : visited
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {visited && !active ? <Check className="w-3 h-3" /> : null}
                <span>
                  {toBnDigits(idx + 1)}. {e.name.split(' ')[0]}
                </span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-[1fr_300px] gap-5 items-start">
          {/* Preview Canvas */}
          <div className="flex flex-col items-center gap-2.5">
            <div className="relative w-full max-w-[440px] aspect-square rounded-xl overflow-hidden border border-slate-200 bg-slate-100 shadow-inner">
              <canvas
                ref={canvasRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className={`w-full h-full block touch-none select-none ${
                  currentPhotoImg ? 'cursor-grab active:cursor-grabbing' : ''
                }`}
              />
              {!templateImg || loadingPhoto ? (
                <div className="absolute inset-0 bg-white/70 flex flex-col items-center justify-center gap-2 text-xs font-medium text-slate-700">
                  <Loader2 className="w-6 h-6 animate-spin text-blue-700" />
                  <span>{!templateImg ? 'টেমপ্লেট লোড হচ্ছে...' : 'ছবি লোড হচ্ছে...'}</span>
                </div>
              ) : null}
            </div>
            <p className="text-[11px] text-slate-500 inline-flex items-center gap-1.5">
              <Move className="w-3.5 h-3.5" />
              <span>ছবিটি ড্র্যাগ করে বা পাশের স্লাইডার দিয়ে ঠিক করুন</span>
            </p>
          </div>

          {/* Framing Controls */}
          <div className="space-y-4 bg-slate-50 border border-slate-200 rounded-xl p-4">
            <div className="space-y-0.5 pb-3 border-b border-slate-200">
              <p className="text-xs font-semibold text-blue-700">{currentEntry.role}</p>
              <h3 className="text-base font-bold text-slate-900 truncate">{currentEntry.name}</h3>
            </div>

            <div className="space-y-3">
              <div>
                <div className="flex justify-between text-xs font-semibold text-slate-700 mb-1">
                  <span>জুম</span>
                  <span className="tabular-nums">{toBnDigits(currentFraming.zoom.toFixed(2))}x</span>
                </div>
                <input
                  type="range"
                  min={0.85}
                  max={2.8}
                  step={0.05}
                  value={currentFraming.zoom}
                  onChange={(e) => updateCurrentFraming({ zoom: Number(e.target.value) })}
                  className="w-full accent-blue-700 cursor-pointer"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs font-semibold text-slate-700 mb-1">
                  <span>উঁচু-নিচু</span>
                  <span className="tabular-nums">{toBnDigits(currentFraming.cy)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1000}
                  step={10}
                  value={currentFraming.cy}
                  onChange={(e) => updateCurrentFraming({ cy: Number(e.target.value) })}
                  className="w-full accent-blue-700 cursor-pointer"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs font-semibold text-slate-700 mb-1">
                  <span>ডান-বাম</span>
                  <span className="tabular-nums">{toBnDigits(currentFraming.cx)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1000}
                  step={10}
                  value={currentFraming.cx}
                  onChange={(e) => updateCurrentFraming({ cx: Number(e.target.value) })}
                  className="w-full accent-blue-700 cursor-pointer"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => updateCurrentFraming({ cx: 500, cy: 380, zoom: 1.0 })}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>রিসেট</span>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleOverridePhotoPick}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>{currentPhotoImg ? 'ছবি বদলান' : 'ছবি দিন'}</span>
              </button>

              <button
                type="button"
                disabled={downloadingSingle || Boolean(exportProgress) || !templateImg}
                onClick={() => void handleDownloadSingleHd()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 cursor-pointer disabled:opacity-45"
              >
                {downloadingSingle ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>এই কার্ড HD ডাউনলোড</span>
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              একক ডাউনলোড: <strong>২৮৮০×২৮৮০ HD</strong> · বাল্ক ZIP: <strong>১৯২০×১৯২০ HD PNG</strong>
            </p>

            {exportProgress ? (
              <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 space-y-1.5">
                <p className="text-xs font-bold text-emerald-900 flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>
                    ZIP তৈরি হচ্ছে ({toBnDigits(exportProgress.done)} /{' '}
                    {toBnDigits(exportProgress.total)})...
                  </span>
                </p>
                <div className="h-2 w-full rounded-full bg-emerald-200 overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 transition-all"
                    style={{
                      width: `${Math.round((exportProgress.done / Math.max(1, exportProgress.total)) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            ) : null}
          </div>
        </div>

        {/* Footer navigation */}
        <div className="px-4 sm:px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
          <button
            type="button"
            disabled={isFirst || Boolean(exportProgress)}
            onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] text-xs sm:text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>পূর্ববর্তী</span>
          </button>

          <div className="flex items-center gap-2">
            {!isLast ? (
              <>
                <button
                  type="button"
                  disabled={Boolean(exportProgress) || !templateImg}
                  onClick={() => void handleDownloadAllZip()}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[42px] text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 cursor-pointer disabled:opacity-40"
                >
                  <Download className="w-4 h-4" />
                  <span>সব ডাউনলোড (ZIP)</span>
                </button>
                <button
                  type="button"
                  disabled={Boolean(exportProgress)}
                  onClick={() => setCurrentIndex((i) => Math.min(entries.length - 1, i + 1))}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 min-h-[42px] text-xs sm:text-sm font-bold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer disabled:opacity-40"
                >
                  <span>পরবর্তী</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={Boolean(exportProgress) || !templateImg}
                onClick={() => void handleDownloadAllZip()}
                className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[42px] text-xs sm:text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-sm cursor-pointer disabled:opacity-40"
              >
                {exportProgress ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                <span>সব ছবি ডাউনলোড (ZIP)</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
