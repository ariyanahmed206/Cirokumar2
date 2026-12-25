import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Download,
  IdCard,
  Loader2,
  Printer,
  RotateCcw,
  Share2,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { Member } from '../types';
import { useStore } from '../context/StoreContext';
import { ASSETS } from '../data/seed';
import { getInitials, readImageFile } from '../utils/bengali';
import { buildShareUrl } from '../utils/shareUrl';
import {
  CARD_FONT_FAMILY,
  ensureCardFontLoaded,
  getCachedMemberPhotoImage,
  getCachedTemplateImage,
  loadMemberPhotoForCard,
  loadTemplateImage,
} from '../utils/photocardCache';
import { enhancePortraitImage, PhotoEnhancePreset } from '../utils/photoEnhance';

const CARD_SIZE = 960;

// Raised rounded-square photo box aligned horizontally with the 960x960 blank photocard template
const PHOTO_X = 258;
const PHOTO_Y = 282;
const PHOTO_W = 444;
const PHOTO_H = 444;
const PHOTO_R = 24;

// Dark navy name pill positioned closer under the raised photo box
const PILL_Y = 748;
const PILL_H = 84;
const PILL_R = 14;
const MOTTO_TEXT = 'সিঙ্গেল আছি, থাকবো, পুঁজিবাদী প্রেমের বিরুদ্ধে লড়বো।';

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

// Unified general-member photocard template (matches /photocard 1024x1024 exactly)
const GENERAL_TEMPLATE_SRC = '/assets/aistudio/1797996885777_1dbee6e2.jpg';
const GENERAL_CANVAS_SIZE = 1024;
const GENERAL_PHOTO_SLOT = {
  x: 276,
  y: 258,
  w: 471,
  h: 470,
  radius: 28,
  borderColor: '#E0C98E',
  borderWidth: 5,
  bgColor: '#FBF7EB',
};
const GENERAL_NAME_PILL = {
  baseW: 484,
  maxW: 760,
  h: 80,
  y: 749,
  radius: 20,
  bgColor: '#072D50',
  textColor: '#FFFFFF',
  paddingX: 34,
};

interface CommitteeRoleEntry {
  committeeId: string;
  committeeName: string;
  role: string;
}

interface DigitalIdCardModalProps {
  member: Member;
  initialCommitteeId?: string;
  isExternal?: boolean;
  onClose: () => void;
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

export function DigitalIdCardModal({
  member,
  initialCommitteeId,
  isExternal = false,
  onClose,
}: DigitalIdCardModalProps) {
  const { state, submitMemberEditRequest, showToast } = useStore();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const uploadRef = useRef<HTMLInputElement | null>(null);

  const memberCommittees = useMemo<CommitteeRoleEntry[]>(() => {
    const list: CommitteeRoleEntry[] = [];
    for (const comm of state.committees) {
      const assignment = comm.assignments.find((a) => a.memberId === member.id);
      if (assignment) {
        list.push({
          committeeId: comm.id,
          committeeName: comm.name,
          role: assignment.role || 'সদস্য',
        });
      }
    }
    return list;
  }, [state.committees, member.id]);

  // Default to the specific committee if opened from a committee, otherwise first committee if any, else general member
  const defaultCardSelection = useMemo(() => {
    if (
      initialCommitteeId &&
      memberCommittees.some((c) => c.committeeId === initialCommitteeId)
    ) {
      return initialCommitteeId;
    }
    if (memberCommittees.length > 0) {
      return memberCommittees[0].committeeId;
    }
    return 'member';
  }, [initialCommitteeId, memberCommittees]);

  const [selectedCardId, setSelectedCardId] = useState<string>(defaultCardSelection);

  useEffect(() => {
    setSelectedCardId(defaultCardSelection);
  }, [defaultCardSelection]);

  const activeCommittee = useMemo(
    () => memberCommittees.find((c) => c.committeeId === selectedCardId) || null,
    [memberCommittees, selectedCardId],
  );

  // Initialize synchronously from in-memory decoded cache so cached photocards render on Frame 1
  const [templateImg, setTemplateImg] = useState<HTMLImageElement | null>(() =>
    getCachedTemplateImage(),
  );
  const [generalTemplateImg, setGeneralTemplateImg] = useState<HTMLImageElement | null>(null);
  const [fontReady, setFontReady] = useState(false);
  const [photoImg, setPhotoImg] = useState<HTMLImageElement | null>(() =>
    getCachedMemberPhotoImage(member),
  );
  const [loadingPhoto, setLoadingPhoto] = useState(() =>
    Boolean(member.photoVisible && member.photoUrl && !getCachedMemberPhotoImage(member)),
  );
  const [submittingPic, setSubmittingPic] = useState(false);
  const [picRequestSent, setPicRequestSent] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [enhancedPhotoImg, setEnhancedPhotoImg] = useState<HTMLImageElement | null>(null);
  const [enhancingPhoto, setEnhancingPhoto] = useState(false);
  const [downloadingCard, setDownloadingCard] = useState(false);
  const [useEnhanced, setUseEnhanced] = useState(false);
  const [enhancePreset, setEnhancePreset] = useState<PhotoEnhancePreset>('balanced');
  const enhancedCacheRef = useRef<Partial<Record<PhotoEnhancePreset, HTMLImageElement>>>({});
  const activePhotoImg = useEnhanced && enhancedPhotoImg ? enhancedPhotoImg : photoImg;

  // Manual crop controls (centered upper-body default, adjustable via sliders)
  const [cx, setCx] = useState(500);
  const [cy, setCy] = useState(380);
  const [zoom, setZoom] = useState(1.0);
  const [showAdjust, setShowAdjust] = useState(true);

  const [defaultLogoImg, setDefaultLogoImg] = useState<HTMLImageElement | null>(null);
  const logoSourceUrl = state.settings.logoUrl || ASSETS.crest;

  // Load blank photocard templates & fonts (committee template stays unchanged; general template matches /photocard)
  useEffect(() => {
    let active = true;
    void Promise.all([
      ensureCardFontLoaded(),
      typeof document !== 'undefined' && document.fonts?.load
        ? document.fonts.load('700 44px "LiShadhinata2Site"').catch(() => undefined)
        : Promise.resolve(undefined),
    ]).then(() => {
      if (active) setFontReady(true);
    });
    if (!templateImg) {
      loadTemplateImage()
        .then((img) => {
          if (active) setTemplateImg(img);
        })
        .catch(() => {
          if (active && activeCommittee) setStatusNote('ফটোকার্ড টেমপ্লেট লোড করা যায়নি');
        });
    }
    return () => {
      active = false;
    };
  }, [templateImg, activeCommittee]);

  useEffect(() => {
    if (generalTemplateImg) return;
    let active = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (active) setGeneralTemplateImg(img);
    };
    img.onerror = () => {
      if (active && !activeCommittee) {
        setStatusNote('সাধারণ সদস্য ফটোকার্ড টেমপ্লেট লোড করা যায়নি');
      }
    };
    img.src = GENERAL_TEMPLATE_SRC;
    return () => {
      active = false;
    };
  }, [generalTemplateImg, activeCommittee]);

  const activeTemplateReady = activeCommittee ? Boolean(templateImg) : Boolean(generalTemplateImg);

  // Preload official Chirokumar logo for cards where member has no uploaded photo
  useEffect(() => {
    let active = true;
    const loadLogo = (url: string, allowFallback: boolean) => {
      const img = new Image();
      if (/^https?:\/\//i.test(url)) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => {
        if (active) setDefaultLogoImg(img);
      };
      img.onerror = () => {
        if (allowFallback && url !== ASSETS.crest) {
          loadLogo(ASSETS.crest, false);
        } else if (active) {
          setDefaultLogoImg(null);
        }
      };
      img.src = url;
    };
    loadLogo(logoSourceUrl, true);
    return () => {
      active = false;
    };
  }, [logoSourceUrl]);

  // Close on Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const loadMemberPhoto = useCallback(async () => {
    const instant = getCachedMemberPhotoImage(member);
    if (instant) {
      setPhotoImg(instant);
      setLoadingPhoto(false);
      setStatusNote(null);
      return;
    }

    setLoadingPhoto(true);
    setStatusNote(null);

    try {
      const loaded = await loadMemberPhotoForCard(member);
      if (loaded) {
        setPhotoImg(loaded);
      } else {
        setStatusNote('ছবিটি লোড করা যায়নি — চাইলে "চেঞ্জ পিক" থেকে নতুন ছবি আবেদন করুন');
        setPhotoImg(null);
      }
    } catch {
      setStatusNote('ছবি লোড করতে ত্রুটি হয়েছে — চাইলে "চেঞ্জ পিক" থেকে নতুন ছবি আবেদন করুন');
      setPhotoImg(null);
    } finally {
      setLoadingPhoto(false);
    }
  }, [member]);

  useEffect(() => {
    setPicRequestSent(false);
    setEnhancedPhotoImg(null);
    setUseEnhanced(false);
    enhancedCacheRef.current = {};
    setCx(500);
    setCy(380);
    setZoom(1.0);

    const url = member.photoVisible && member.photoUrl ? member.photoUrl.trim() : '';
    if (!url) {
      setPhotoImg(null);
      setLoadingPhoto(false);
      setStatusNote(
        isExternal
          ? 'এই সদস্যের ছবি যুক্ত নেই — এডমিন প্যানেল থেকে ছবি আপলোড করুন'
          : 'এই সদস্যের অনুমোদিত ছবি যুক্ত নেই — ছবি যুক্ত করতে "চেঞ্জ পিক" এ ক্লিক করুন',
      );
      return;
    }

    const cached = getCachedMemberPhotoImage(member);
    if (cached) {
      setPhotoImg(cached);
      setLoadingPhoto(false);
      setStatusNote(null);
      return;
    }

    let cancelled = false;
    setPhotoImg(null);
    setLoadingPhoto(true);
    setStatusNote(null);
    void loadMemberPhotoForCard(member)
      .then((loaded) => {
        if (cancelled) return;
        if (loaded) {
          setPhotoImg(loaded);
        } else {
          setStatusNote('ছবিটি লোড করা যায়নি — চাইলে "চেঞ্জ পিক" থেকে নতুন ছবি আবেদন করুন');
          setPhotoImg(null);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setStatusNote('ছবি লোড করতে ত্রুটি হয়েছে — চাইলে "চেঞ্জ পিক" থেকে নতুন ছবি আবেদন করুন');
        setPhotoImg(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingPhoto(false);
      });

    return () => {
      cancelled = true;
    };
  }, [member, loadMemberPhoto]);

  // Automatically HD-enhance previously compressed low-resolution member photos (<= 900px)
  // while leaving new full-resolution original uploads untouched unless manually requested.
  useEffect(() => {
    if (!photoImg) return;
    const natW = photoImg.naturalWidth || photoImg.width;
    const natH = photoImg.naturalHeight || photoImg.height;
    const maxDim = Math.max(natW, natH);
    if (maxDim <= 0 || maxDim > 900) return;

    const cached = enhancedCacheRef.current.balanced;
    if (cached) {
      setEnhancedPhotoImg(cached);
      setUseEnhanced(true);
      return;
    }

    let cancelled = false;
    setEnhancingPhoto(true);
    const rafId = window.requestAnimationFrame(() => {
      if (cancelled) return;
      void enhancePortraitImage(photoImg, 'balanced')
        .then((result) => {
          if (cancelled) return;
          enhancedCacheRef.current.balanced = result;
          setEnhancedPhotoImg(result);
          setUseEnhanced(true);
          setStatusNote((prev) =>
            prev
              ? prev
              : 'আগের ছোট ছবিটি অটোমেটিক HD ক্লিয়ার করে দেখানো হচ্ছে — চাইলে «মূল ছবি» বাটনে তুলনা করুন।',
          );
        })
        .catch(() => {
          // Keep original photo silently if enhancement fails
        })
        .finally(() => {
          if (!cancelled) setEnhancingPhoto(false);
        });
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [photoImg]);

  // Clear stale print data URL whenever canvas changes (recomputed lazily on Print click)
  useEffect(() => {
    setPreviewDataUrl(null);
  }, [member.id, activeCommittee, activePhotoImg, cx, cy, zoom]);

  const drawCardToCanvas = useCallback(
    (canvas: HTMLCanvasElement, targetPhotoImg: HTMLImageElement | null, scale = 1) => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // General members (!activeCommittee): render the EXACT /photocard 1024x1024 design
      if (!activeCommittee) {
        if (!generalTemplateImg) return;
        const pixelSize = Math.round(GENERAL_CANVAS_SIZE * scale);
        if (canvas.width !== pixelSize) canvas.width = pixelSize;
        if (canvas.height !== pixelSize) canvas.height = pixelSize;

        ctx.save();
        ctx.setTransform(scale, 0, 0, scale, 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.clearRect(0, 0, GENERAL_CANVAS_SIZE, GENERAL_CANVAS_SIZE);
        ctx.drawImage(generalTemplateImg, 0, 0, GENERAL_CANVAS_SIZE, GENERAL_CANVAS_SIZE);

        // Rounded gold-bordered photo frame (matches /photocard)
        ctx.save();
        drawRoundedRect(
          ctx,
          GENERAL_PHOTO_SLOT.x,
          GENERAL_PHOTO_SLOT.y,
          GENERAL_PHOTO_SLOT.w,
          GENERAL_PHOTO_SLOT.h,
          GENERAL_PHOTO_SLOT.radius,
        );
        ctx.clip();
        ctx.fillStyle = GENERAL_PHOTO_SLOT.bgColor;
        ctx.fillRect(
          GENERAL_PHOTO_SLOT.x,
          GENERAL_PHOTO_SLOT.y,
          GENERAL_PHOTO_SLOT.w,
          GENERAL_PHOTO_SLOT.h,
        );

        if (targetPhotoImg) {
          const iw = targetPhotoImg.naturalWidth || targetPhotoImg.width;
          const ih = targetPhotoImg.naturalHeight || targetPhotoImg.height;
          const baseSide = Math.min(iw, ih);
          const cropSide = baseSide / Math.max(0.85, zoom);

          const targetCx = (cx / 1000) * iw;
          const targetCy = (cy / 1000) * ih;

          const maxSx = Math.max(0, iw - cropSide);
          const maxSy = Math.max(0, ih - cropSide);
          const sx = Math.min(maxSx, Math.max(0, targetCx - cropSide / 2));
          const sy = Math.min(maxSy, Math.max(0, targetCy - cropSide / 2));
          const sw = Math.min(iw, cropSide);
          const sh = Math.min(ih, cropSide);

          ctx.drawImage(
            targetPhotoImg,
            sx,
            sy,
            sw,
            sh,
            GENERAL_PHOTO_SLOT.x,
            GENERAL_PHOTO_SLOT.y,
            GENERAL_PHOTO_SLOT.w,
            GENERAL_PHOTO_SLOT.h,
          );
        } else if (defaultLogoImg) {
          const iw = defaultLogoImg.naturalWidth || defaultLogoImg.width || 1;
          const ih = defaultLogoImg.naturalHeight || defaultLogoImg.height || 1;
          const pad = 34;
          const maxW = GENERAL_PHOTO_SLOT.w - pad * 2;
          const maxH = GENERAL_PHOTO_SLOT.h - pad * 2;
          const fit = Math.min(maxW / iw, maxH / ih);
          const drawW = iw * fit;
          const drawH = ih * fit;
          ctx.drawImage(
            defaultLogoImg,
            GENERAL_PHOTO_SLOT.x + (GENERAL_PHOTO_SLOT.w - drawW) / 2,
            GENERAL_PHOTO_SLOT.y + (GENERAL_PHOTO_SLOT.h - drawH) / 2,
            drawW,
            drawH,
          );
        } else {
          const grad = ctx.createRadialGradient(
            GENERAL_PHOTO_SLOT.x + GENERAL_PHOTO_SLOT.w / 2,
            GENERAL_PHOTO_SLOT.y + GENERAL_PHOTO_SLOT.h / 2 - 40,
            30,
            GENERAL_PHOTO_SLOT.x + GENERAL_PHOTO_SLOT.w / 2,
            GENERAL_PHOTO_SLOT.y + GENERAL_PHOTO_SLOT.h / 2,
            GENERAL_PHOTO_SLOT.w * 0.65,
          );
          grad.addColorStop(0, '#1e4e79');
          grad.addColorStop(1, '#0f2d4a');
          ctx.fillStyle = grad;
          ctx.fillRect(
            GENERAL_PHOTO_SLOT.x,
            GENERAL_PHOTO_SLOT.y,
            GENERAL_PHOTO_SLOT.w,
            GENERAL_PHOTO_SLOT.h,
          );
          ctx.fillStyle = 'rgba(255,255,255,0.92)';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = '700 160px "LiShadhinata2Site", system-ui, sans-serif';
          ctx.fillText(
            getInitials(member.name),
            GENERAL_PHOTO_SLOT.x + GENERAL_PHOTO_SLOT.w / 2,
            GENERAL_PHOTO_SLOT.y + GENERAL_PHOTO_SLOT.h / 2 + 8,
          );
        }
        ctx.restore();

        // Crisp golden border around rounded photo frame
        ctx.save();
        drawRoundedRect(
          ctx,
          GENERAL_PHOTO_SLOT.x,
          GENERAL_PHOTO_SLOT.y,
          GENERAL_PHOTO_SLOT.w,
          GENERAL_PHOTO_SLOT.h,
          GENERAL_PHOTO_SLOT.radius,
        );
        ctx.lineWidth = GENERAL_PHOTO_SLOT.borderWidth;
        ctx.strokeStyle = GENERAL_PHOTO_SLOT.borderColor;
        ctx.stroke();
        ctx.restore();

        // Dark navy name pill & centered bold white Bengali name (matches /photocard)
        const displayName = member.name.trim() || 'সদস্য';
        let fontSize = 44;
        const maxTextWidth = GENERAL_NAME_PILL.maxW - GENERAL_NAME_PILL.paddingX * 2;
        ctx.save();
        while (fontSize > 24) {
          ctx.font = `700 ${fontSize}px "LiShadhinata2Site", system-ui, sans-serif`;
          if (ctx.measureText(displayName).width <= maxTextWidth) break;
          fontSize -= 2;
        }
        const measuredW = ctx.measureText(displayName).width;
        const pillW = Math.max(
          GENERAL_NAME_PILL.baseW,
          Math.min(GENERAL_NAME_PILL.maxW, measuredW + GENERAL_NAME_PILL.paddingX * 2),
        );
        const pillX = (GENERAL_CANVAS_SIZE - pillW) / 2;
        const pillY = GENERAL_NAME_PILL.y;

        ctx.save();
        ctx.shadowColor = 'rgba(4, 21, 41, 0.35)';
        ctx.shadowBlur = 16;
        ctx.shadowOffsetY = 6;
        drawRoundedRect(ctx, pillX, pillY, pillW, GENERAL_NAME_PILL.h, GENERAL_NAME_PILL.radius);
        ctx.fillStyle = GENERAL_NAME_PILL.bgColor;
        ctx.fill();
        ctx.restore();

        ctx.font = `700 ${fontSize}px "LiShadhinata2Site", system-ui, sans-serif`;
        ctx.fillStyle = GENERAL_NAME_PILL.textColor;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(displayName, GENERAL_CANVAS_SIZE / 2, pillY + GENERAL_NAME_PILL.h / 2 + 2);
        ctx.restore();
        ctx.restore();
        return;
      }

      // Committee members (activeCommittee): keep existing committee photocard design 100% unchanged
      if (!templateImg) return;

      const fontStack = `"${CARD_FONT_FAMILY}", "LiShadhinata2Site", sans-serif`;
      const pixelSize = Math.round(CARD_SIZE * scale);

      if (canvas.width !== pixelSize) canvas.width = pixelSize;
      if (canvas.height !== pixelSize) canvas.height = pixelSize;

      ctx.save();
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      // 1. Draw Blank Photocard Template
      ctx.clearRect(0, 0, CARD_SIZE, CARD_SIZE);
      ctx.drawImage(templateImg, 0, 0, CARD_SIZE, CARD_SIZE);

      // Seamlessly cover the exposed bottom strip of the template's baked-in white photo box (original bottom ~751)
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

      // 2. Draw Top Header Subtitle above photo ("সদস্য" OR Committee Name)
      const abovePhotoLabel = activeCommittee
        ? activeCommittee.committeeName.trim()
        : 'সদস্য';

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
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(abovePhotoLabel, CARD_SIZE / 2, 248);
      ctx.restore();

      // 3. Draw Photo inside the rounded-square frame
      ctx.save();
      drawRoundedRect(ctx, PHOTO_X, PHOTO_Y, PHOTO_W, PHOTO_H, PHOTO_R);
      ctx.clip();

      if (targetPhotoImg) {
        const iw = targetPhotoImg.naturalWidth || targetPhotoImg.width;
        const ih = targetPhotoImg.naturalHeight || targetPhotoImg.height;
        const baseSide = Math.min(iw, ih);
        const cropSide = baseSide / Math.max(0.85, zoom);

        const targetCx = (cx / 1000) * iw;
        const targetCy = (cy / 1000) * ih;

        const maxSx = Math.max(0, iw - cropSide);
        const maxSy = Math.max(0, ih - cropSide);
        const sx = Math.min(maxSx, Math.max(0, targetCx - cropSide / 2));
        const sy = Math.min(maxSy, Math.max(0, targetCy - cropSide / 2));
        const sw = Math.min(iw, cropSide);
        const sh = Math.min(ih, cropSide);

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(PHOTO_X, PHOTO_Y, PHOTO_W, PHOTO_H);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(targetPhotoImg, sx, sy, sw, sh, PHOTO_X, PHOTO_Y, PHOTO_W, PHOTO_H);
      } else if (defaultLogoImg) {
        const iw = defaultLogoImg.naturalWidth || defaultLogoImg.width || 1;
        const ih = defaultLogoImg.naturalHeight || defaultLogoImg.height || 1;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(PHOTO_X, PHOTO_Y, PHOTO_W, PHOTO_H);
        const pad = 28;
        const maxW = PHOTO_W - pad * 2;
        const maxH = PHOTO_H - pad * 2;
        const scale = Math.min(maxW / iw, maxH / ih);
        const drawW = iw * scale;
        const drawH = ih * scale;
        const drawX = PHOTO_X + (PHOTO_W - drawW) / 2;
        const drawY = PHOTO_Y + (PHOTO_H - drawH) / 2;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(defaultLogoImg, drawX, drawY, drawW, drawH);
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
        ctx.fillText(
          getInitials(member.name),
          PHOTO_X + PHOTO_W / 2,
          PHOTO_Y + PHOTO_H / 2 + 8,
        );
      }
      ctx.restore();

      // Re-stroke crisp gold-cream frame border around photo
      ctx.save();
      drawRoundedRect(ctx, PHOTO_X, PHOTO_Y, PHOTO_W, PHOTO_H, PHOTO_R);
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#EDE0AE';
      ctx.stroke();
      ctx.restore();

      // 4. Dark Navy Name Banner + Member Name
      const memberName = member.name.trim() || 'সদস্য';
      let nameFontSize = 48;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      while (nameFontSize > 26) {
        ctx.font = `400 ${nameFontSize}px ${fontStack}`;
        if (ctx.measureText(memberName).width <= 680) break;
        nameFontSize -= 2;
      }

      const nameWidth = ctx.measureText(memberName).width;
      const pillW = Math.min(780, Math.max(454, nameWidth + 104));
      const pillX = (CARD_SIZE - pillW) / 2;

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetX = 0;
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
      ctx.fillText(memberName, CARD_SIZE / 2, PILL_Y + PILL_H / 2 + 3);
      ctx.restore();

      // 5. Designation / Role Line under Name Banner (larger & clearer)
      let roleLineText = 'সাধারণ সদস্য';
      if (activeCommittee) {
        const rawRole = activeCommittee.role.trim() || 'সদস্য';
        const commName = activeCommittee.committeeName.trim();
        const combinedRole = rawRole.includes(commName) ? rawRole : `${rawRole}, ${commName}`;
        ctx.font = `400 38px ${fontStack}`;
        const isLongDesignation =
          rawRole.length > 18 ||
          combinedRole.length > 34 ||
          ctx.measureText(combinedRole).width > 820;
        roleLineText = isLongDesignation ? rawRole : combinedRole;
      }

      let roleFontSize = 38;
      while (roleFontSize > 22) {
        ctx.font = `400 ${roleFontSize}px ${fontStack}`;
        if (ctx.measureText(roleLineText).width <= 860) break;
        roleFontSize -= 1;
      }

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.4)';
      ctx.shadowBlur = 6;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(roleLineText, CARD_SIZE / 2, 880);
      ctx.restore();

      // 6. Bottom Line: Website & Facebook Page links on committee photocards, motto otherwise
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.38)';
      ctx.shadowBlur = 5;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 1;
      ctx.fillStyle = '#E2E8F0';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (activeCommittee) {
        const footerLinks = formatCommitteeCardFooterLinks(state.settings.facebookUrl);
        let footerFontSize = 20;
        while (footerFontSize > 14) {
          ctx.font = `600 ${footerFontSize}px "Inter", "Segoe UI", Arial, sans-serif`;
          if (ctx.measureText(footerLinks).width <= 880) break;
          footerFontSize -= 1;
        }
        ctx.fillText(footerLinks, CARD_SIZE / 2, 932);
      } else {
        ctx.font = `400 22px ${fontStack}`;
        ctx.fillText(MOTTO_TEXT, CARD_SIZE / 2, 932);
      }
      ctx.restore();
      ctx.restore();
    },
    [
      templateImg,
      generalTemplateImg,
      defaultLogoImg,
      member.name,
      activeCommittee,
      cx,
      cy,
      zoom,
      state.settings.facebookUrl,
    ],
  );

  // Render crisp photocard on canvas without blocking main thread on PNG encoding
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !activeTemplateReady) return;

    let cancelled = false;
    const render = async () => {
      if (!fontReady) {
        await ensureCardFontLoaded();
      }
      if (cancelled) return;
      drawCardToCanvas(canvas, activePhotoImg);
    };

    void render();
    return () => {
      cancelled = true;
    };
  }, [activeTemplateReady, fontReady, activePhotoImg, drawCardToCanvas]);

  const handleRunEnhance = async (preset: PhotoEnhancePreset = enhancePreset) => {
    if (!photoImg) return;
    setEnhancePreset(preset);

    const cached = enhancedCacheRef.current[preset];
    if (cached) {
      setEnhancedPhotoImg(cached);
      setUseEnhanced(true);
      setStatusNote('ছবিটি HD ক্লিয়ার করা হয়েছে — চাইলে «মূল ছবি» বাটনে গিয়ে তুলনা করতে পারেন।');
      return;
    }

    setEnhancingPhoto(true);
    setStatusNote(null);
    try {
      // Yield a paint frame so the loading spinner displays smoothly
      await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
      const result = await enhancePortraitImage(photoImg, preset);
      enhancedCacheRef.current[preset] = result;
      setEnhancedPhotoImg(result);
      setUseEnhanced(true);
      setStatusNote('ছবিটি HD ক্লিয়ার করা হয়েছে — ডাউনলোড, প্রিন্ট ও শেয়ারে এই ক্লিয়ার ছবিই যাবে।');
      showToast('ছবি ক্লিয়ার করা হয়েছে');
    } catch {
      setStatusNote('ছবিটি ক্লিয়ার করতে সমস্যা হয়েছে — মূল ছবিটিই থাকছে।');
      showToast('ছবি ক্লিয়ার করা যায়নি', 'error');
    } finally {
      setEnhancingPhoto(false);
    }
  };

  const buildDownloadFilename = () => {
    const safeNo = member.memberNo.replace(/[^a-zA-Z0-9_-]+/g, '_') || member.id;
    if (activeCommittee) {
      return `CKS_${activeCommittee.committeeId}_${safeNo}.png`;
    }
    return `CKS_ID_${safeNo}.png`;
  };

  const handleDownloadPng = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !activeTemplateReady || downloadingCard) return;

    setDownloadingCard(true);
    try {
      if (!fontReady) {
        await ensureCardFontLoaded();
      }

      let photoForDownload: HTMLImageElement | null = activePhotoImg;
      let autoEnhanced = false;

      if (photoImg) {
        const cached = enhancedCacheRef.current[enhancePreset];
        if (cached) {
          photoForDownload = cached;
          autoEnhanced = true;
          if (!useEnhanced || enhancedPhotoImg !== cached) {
            setEnhancedPhotoImg(cached);
            setUseEnhanced(true);
          }
        } else {
          setEnhancingPhoto(true);
          try {
            // Yield a frame so spinner appears immediately on click
            await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
            const result = await enhancePortraitImage(photoImg, enhancePreset);
            enhancedCacheRef.current[enhancePreset] = result;
            setEnhancedPhotoImg(result);
            setUseEnhanced(true);
            photoForDownload = result;
            autoEnhanced = true;
          } catch {
            // Fall back cleanly to original photo if enhancement fails
            photoForDownload = photoImg;
          } finally {
            setEnhancingPhoto(false);
          }
        }
      }

      drawCardToCanvas(canvas, photoForDownload, 1);

      const exportScale = activeCommittee ? 3 : 2;
      const exportCanvas = document.createElement('canvas');
      drawCardToCanvas(exportCanvas, photoForDownload, exportScale);
      const blob = await new Promise<Blob | null>((resolve) =>
        exportCanvas.toBlob((b) => resolve(b), 'image/png'),
      );
      if (blob) {
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = buildDownloadFilename();
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
      } else {
        const dataUrl = exportCanvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = buildDownloadFilename();
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }

      if (autoEnhanced) {
        setStatusNote(
          activeCommittee
            ? 'ছবিটি HD ক্লিয়ার করে আল্ট্রা হাই-রেজুলেশন (২৮৮০×২৮৮০) ফটোকার্ড ডাউনলোড করা হয়েছে।'
            : 'ছবিটি HD ক্লিয়ার করে হাই-রেজুলেশন ফটোকার্ড ডাউনলোড করা হয়েছে।',
        );
        showToast(
          activeCommittee
            ? 'আল্ট্রা হাই-রেজুলেশন (২৮৮০×২৮৮০) ফটোকার্ড ডাউনলোড হয়েছে'
            : 'হাই-রেজুলেশন ফটোকার্ড ডাউনলোড হয়েছে',
        );
      }
    } finally {
      setDownloadingCard(false);
    }
  };

  const handlePrintCard = () => {
    if (activeTemplateReady) {
      try {
        const exportCanvas = document.createElement('canvas');
        drawCardToCanvas(exportCanvas, activePhotoImg, 2);
        setPreviewDataUrl(exportCanvas.toDataURL('image/png'));
      } catch {
        setPreviewDataUrl(null);
      }
      window.setTimeout(() => window.print(), 50);
      return;
    }
    window.print();
  };

  const handleShareCard = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !activeTemplateReady) return;
    const filename = buildDownloadFilename();
    const profileUrl = isExternal
      ? buildShareUrl(
          activeCommittee
            ? `/committee/${encodeURIComponent(activeCommittee.committeeId)}`
            : '/committees',
        )
      : buildShareUrl(`/member/${encodeURIComponent(member.id)}`);
    const shareTitle = `${member.name} — ${activeCommittee ? activeCommittee.committeeName : 'ডিজিটাল ফটোকার্ড'}`;
    const shareText = activeCommittee
      ? `${member.name} (${activeCommittee.role}, ${activeCommittee.committeeName}) — চিরকুমার সংঘ, বাংলাদেশ`
      : `${member.name} (${member.memberNo}) — চিরকুমার সংঘ, বাংলাদেশ`;

    try {
      const exportCanvas = document.createElement('canvas');
      drawCardToCanvas(exportCanvas, activePhotoImg, 2);
      const blob = await new Promise<Blob | null>((resolve) =>
        exportCanvas.toBlob((b) => resolve(b), 'image/png'),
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
          setStatusNote('ফটোকার্ড সফলভাবে শেয়ার করা হয়েছে।');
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
        setStatusNote('ব্রাউজারে সরাসরি শেয়ার সমর্থিত নয় — ফটোকার্ড ডাউনলোড করা হয়েছে।');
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
      setStatusNote('শেয়ার করা যায়নি — ডাউনলোড বাটন দিয়ে ফটোকার্ড সংরক্ষণ করে শেয়ার করুন।');
    }
  };

  const handleChangePicRequest = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (uploadRef.current) uploadRef.current.value = '';
    if (!file) return;

    const res = await readImageFile(file, {
      preserveOriginal: true,
    });
    if (!res.ok) {
      setStatusNote(res.error);
      showToast(res.error || 'ছবি পড়া যায়নি', 'error');
      return;
    }

    setSubmittingPic(true);
    try {
      const submitRes = await submitMemberEditRequest({
        memberId: member.id,
        photoUrl: res.dataUrl,
        ...(member.photoVisible ? {} : { photoVisible: true }),
        reason: 'ডিজিটাল আইডি কার্ড / ফটোকার্ড থেকে চেঞ্জ পিক আবেদন',
      });
      if (!submitRes.ok) {
        const errMsg = submitRes.error || 'ছবি পরিবর্তনের আবেদন পাঠানো যায়নি';
        setStatusNote(errMsg);
        showToast(errMsg, 'error');
        return;
      }
      setPicRequestSent(true);
      setStatusNote(
        'নতুন ছবির আবেদন এডমিনের ড্যাশবোর্ডে (সংশোধন) পাঠানো হয়েছে — এডমিন এপ্রোভ করলে ছবি পরিবর্তন হবে।',
      );
      showToast('নতুন ছবির আবেদন জমা হয়েছে — এডমিন এপ্রোভ দিলে পরিবর্তন হবে');
    } finally {
      setSubmittingPic(false);
    }
  };

  return (
    <>
      {/* Print-only view */}
      {previewDataUrl ? (
        <div className="hidden print:flex fixed inset-0 z-[9999] bg-white items-center justify-center p-4">
          <img
            src={previewDataUrl}
            alt={`${member.name} ফটোকার্ড`}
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
              <h2 className="text-base sm:text-lg font-bold text-slate-900 truncate flex items-center gap-2">
                <IdCard className="w-4 h-4 text-blue-700 shrink-0" />
                <span>
                  {activeCommittee ? 'সাংগঠনিক ফটোকার্ড' : 'ডিজিটাল ফটোকার্ড'}
                </span>
              </h2>
              <p className="text-xs text-slate-500 truncate tabular-nums">
                {member.name} ·{' '}
                {activeCommittee
                  ? `${activeCommittee.role} (${activeCommittee.committeeName})`
                  : `${member.memberNo} · সাধারণ সদস্য`}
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

          <div className="p-4 sm:p-5 space-y-4">
            {/* Switch between multiple committee photocards or general member card */}
            {!isExternal && memberCommittees.length > 0 ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                <p className="text-xs font-semibold text-slate-700">
                  কার্ডের ধরন নির্বাচন করুন ({memberCommittees.length}টি কমিটিতে যুক্ত):
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {memberCommittees.map((c) => {
                    const active = selectedCardId === c.committeeId;
                    return (
                      <button
                        key={c.committeeId}
                        type="button"
                        onClick={() => setSelectedCardId(c.committeeId)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-blue-700 text-white border-blue-700'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {c.committeeName} ({c.role})
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setSelectedCardId('member')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                      selectedCardId === 'member'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    সাধারণ সদস্য কার্ড
                  </button>
                </div>
              </div>
            ) : null}

            {/* 1:1 Square Photocard Preview */}
            <div className="relative mx-auto w-full max-w-[380px] aspect-square rounded-xl overflow-hidden border border-slate-200 bg-[#2a4966] shadow-lg">
              <canvas
                ref={canvasRef}
                className="w-full h-full block object-contain"
                aria-label={`${member.name} এর ডিজিটাল ফটোকার্ড প্রিভিউ`}
              />
              {loadingPhoto ? (
                <div className="absolute inset-0 bg-slate-950/55 flex flex-col items-center justify-center gap-2.5 text-white px-6 text-center">
                  <Loader2 className="w-7 h-7 animate-spin text-yellow-300" />
                  <p className="text-xs font-medium">ছবি লোড হচ্ছে...</p>
                </div>
              ) : null}
            </div>

            {statusNote ? (
              <div
                className={`px-3.5 py-2.5 rounded-lg text-xs flex items-start gap-2 border ${
                  picRequestSent
                    ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                    : 'bg-slate-50 text-slate-600 border-slate-200'
                }`}
              >
                {picRequestSent ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : null}
                <span className="leading-relaxed">{statusNote}</span>
              </div>
            ) : null}

            {/* Change Pic (requires Admin approval) & Crop Adjust Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                ref={uploadRef}
                type="file"
                accept="image/*"
                onChange={handleChangePicRequest}
                className="hidden"
              />
              <div className="flex items-center gap-2">
                {!isExternal ? (
                  <button
                    type="button"
                    disabled={loadingPhoto || submittingPic}
                    onClick={() => uploadRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer disabled:opacity-50"
                  >
                    {submittingPic ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Camera className="w-3.5 h-3.5" />
                    )}
                    <span>{submittingPic ? 'পাঠানো হচ্ছে...' : 'চেঞ্জ পিক'}</span>
                  </button>
                ) : null}

                {!loadingPhoto && !photoImg && member.photoVisible && member.photoUrl ? (
                  <button
                    type="button"
                    onClick={() => void loadMemberPhoto()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>আবার চেষ্টা</span>
                  </button>
                ) : null}

                {photoImg ? (
                  <button
                    type="button"
                    disabled={loadingPhoto || enhancingPhoto}
                    onClick={() => {
                      if (useEnhanced && enhancedPhotoImg) {
                        setUseEnhanced(false);
                      } else {
                        void handleRunEnhance(enhancePreset);
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-semibold rounded-lg border transition-colors cursor-pointer disabled:opacity-50 ${
                      useEnhanced
                        ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
                        : 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100'
                    }`}
                  >
                    {enhancingPhoto ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {enhancingPhoto
                        ? 'ক্লিয়ার হচ্ছে...'
                        : useEnhanced
                          ? 'মূল ছবি দেখুন'
                          : 'ছবি ক্লিয়ার করুন'}
                    </span>
                  </button>
                ) : null}
              </div>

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

            {photoImg && (useEnhanced || enhancedPhotoImg) ? (
              <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-indigo-900">
                  <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                  <span>ক্লিয়ার মাত্রা:</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'soft', label: 'হালকা' },
                      { id: 'balanced', label: 'স্বাভাবিক' },
                      { id: 'strong', label: 'বেশি শার্প' },
                    ] as const
                  ).map((opt) => {
                    const active = useEnhanced && enhancePreset === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={enhancingPhoto}
                        onClick={() => void handleRunEnhance(opt.id)}
                        className={`px-2.5 py-1 rounded-md border font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                          active
                            ? 'bg-indigo-700 text-white border-indigo-700'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setUseEnhanced(false)}
                    className={`px-2.5 py-1 rounded-md border font-medium transition-colors cursor-pointer ${
                      !useEnhanced
                        ? 'bg-slate-800 text-white border-slate-800'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    মূল ছবি
                  </button>
                </div>
              </div>
            ) : null}

            {showAdjust && photoImg ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-700">ছবি ঠিক করুন</span>
                  <button
                    type="button"
                    onClick={() => {
                      setCx(500);
                      setCy(380);
                      setZoom(1.0);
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
                disabled={!activeTemplateReady || loadingPhoto || downloadingCard}
                onClick={() => void handleDownloadPng()}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                {downloadingCard ? (
                  <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
                ) : (
                  <Download className="w-4 h-4 shrink-0" />
                )}
                <span>{downloadingCard ? 'ক্লিয়ার হচ্ছে...' : 'ডাউনলোড'}</span>
              </button>
              <button
                type="button"
                disabled={!activeTemplateReady || loadingPhoto}
                onClick={handlePrintCard}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[44px] text-sm font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                <Printer className="w-4 h-4 shrink-0" />
                <span>প্রিন্ট করুন</span>
              </button>
              <button
                type="button"
                disabled={!activeTemplateReady || loadingPhoto}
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
