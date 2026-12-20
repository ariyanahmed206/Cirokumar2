const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

const BN_MONTHS = [
  'জানুয়ারি',
  'ফেব্রুয়ারি',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টেম্বর',
  'অক্টোবর',
  'নভেম্বর',
  'ডিসেম্বর',
];

export function toBnDigits(value: string | number): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export function formatBnDate(isoDate: string): string {
  if (!isoDate) return '';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return toBnDigits(isoDate);
  const year = parts[0];
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  if (Number.isNaN(monthIdx) || Number.isNaN(day) || !BN_MONTHS[monthIdx]) {
    return toBnDigits(isoDate);
  }
  return `${toBnDigits(day)} ${BN_MONTHS[monthIdx]} ${toBnDigits(year)}`;
}

export function getInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'চ';
  if (words.length === 1) return words[0].slice(0, 1);
  return `${words[0].slice(0, 1)}${words[words.length - 1].slice(0, 1)}`;
}

export function generateId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export async function hashPassword(password: string): Promise<string> {
  const data = new TextEncoder().encode(`cksb_v1_${password}`);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Fallback deterministic hash for non-secure contexts
  let hash = 5381;
  for (let i = 0; i < data.length; i += 1) {
    hash = ((hash << 5) + hash + data[i]) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const IMAGE_EXT_RE = /\.(jpe?g|png|gif|webp|bmp|svg|avif|heic|heif|ico|tiff?|jfif|pjpeg|pjp|apng)$/i;

function isImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) return true;
  return IMAGE_EXT_RE.test(file.name);
}

let cachedWebpSupport: boolean | null = null;

function supportsWebpEncoding(): boolean {
  if (cachedWebpSupport !== null) return cachedWebpSupport;
  try {
    const c = document.createElement('canvas');
    c.width = 2;
    c.height = 2;
    cachedWebpSupport = c.toDataURL('image/webp', 0.8).startsWith('data:image/webp');
  } catch {
    cachedWebpSupport = false;
  }
  return cachedWebpSupport;
}

function hasCanvasTransparency(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
): boolean {
  try {
    const data = ctx.getImageData(0, 0, width, height).data;
    const step = Math.max(4, Math.floor((data.length / 4) / 2000) * 4);
    for (let i = 3; i < data.length; i += step) {
      if (data[i] < 250) return true;
    }
  } catch {
    // Ignore tainted canvas errors
  }
  return false;
}

function loadImgElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function renderCanvasAtDim(
  img: HTMLImageElement,
  maxDim: number,
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; hasAlpha: boolean } | null {
  const ratio = Math.min(1, maxDim / Math.max(img.width, img.height));
  const width = Math.max(1, Math.round(img.width * ratio));
  const height = Math.max(1, Math.round(img.height * ratio));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);
  const hasAlpha = hasCanvasTransparency(ctx, width, height);
  return { canvas, ctx, hasAlpha };
}

async function compressDataUrl(
  dataUrl: string,
  maxDim = 1080,
  initialQuality = 0.8,
  targetBytes = 100_000,
): Promise<string> {
  const img = await loadImgElement(dataUrl);
  if (!img) return dataUrl;

  const targetChars = Math.round(targetBytes * 1.37);
  const webpOk = supportsWebpEncoding();
  const baseRender = renderCanvasAtDim(img, maxDim);
  if (!baseRender) return dataUrl;

  const mimeOut = webpOk
    ? 'image/webp'
    : baseRender.hasAlpha
      ? 'image/png'
      : 'image/jpeg';

  // If JPEG fallback is used on a transparent source, composite onto white background
  const encodeFromRender = (
    render: { canvas: HTMLCanvasElement; hasAlpha: boolean },
    q: number,
  ): string => {
    if (mimeOut === 'image/jpeg' && render.hasAlpha) {
      const flat = document.createElement('canvas');
      flat.width = render.canvas.width;
      flat.height = render.canvas.height;
      const fctx = flat.getContext('2d');
      if (fctx) {
        fctx.fillStyle = '#ffffff';
        fctx.fillRect(0, 0, flat.width, flat.height);
        fctx.drawImage(render.canvas, 0, 0);
        return flat.toDataURL('image/jpeg', q);
      }
    }
    return render.canvas.toDataURL(mimeOut, q);
  };

  if (mimeOut === 'image/png') {
    const pngOut = baseRender.canvas.toDataURL('image/png');
    if (pngOut.length <= targetChars * 2.2) return pngOut;
    const reduced = renderCanvasAtDim(img, Math.min(maxDim, 640));
    return reduced ? reduced.canvas.toDataURL('image/png') : pngOut;
  }

  // Step down quality first while keeping full target resolution crisp
  const qualitySteps = Array.from(
    new Set([initialQuality, 0.72, 0.62, 0.52, 0.44].filter((q) => q <= initialQuality)),
  ).sort((a, b) => b - a);

  let best = encodeFromRender(baseRender, qualitySteps[0] ?? 0.78);
  if (best.length <= targetChars) {
    return best;
  }

  for (let i = 1; i < qualitySteps.length; i += 1) {
    const candidate = encodeFromRender(baseRender, qualitySteps[i]);
    if (candidate.length < best.length) {
      best = candidate;
    }
    if (best.length <= targetChars) {
      return best;
    }
  }

  // Only scale resolution gently if the file still exceeds the target byte ceiling
  const naturalMax = Math.max(img.width, img.height);
  const clampedStart = Math.min(maxDim, naturalMax);
  for (const scale of [0.8, 0.65]) {
    const nextDim = Math.max(480, Math.round(clampedStart * scale));
    if (nextDim >= baseRender.canvas.width && nextDim >= baseRender.canvas.height) continue;
    const scaled = renderCanvasAtDim(img, nextDim);
    if (!scaled) continue;
    for (const q of [0.6, 0.48]) {
      const candidate = encodeFromRender(scaled, q);
      if (candidate.length < best.length) {
        best = candidate;
      }
      if (best.length <= targetChars) {
        return best;
      }
    }
  }

  return best;
}

const ORIGINAL_RAW_DATA_URL_LIMIT = 4_100_000; // ~3.0 MB binary (fits cleanly inside serverless 4.5 MB limit)

async function compressKeepFullResolution(
  dataUrl: string,
  targetChars = ORIGINAL_RAW_DATA_URL_LIMIT,
): Promise<string> {
  const img = await loadImgElement(dataUrl);
  if (!img) return dataUrl;

  const naturalMax = Math.max(img.width, img.height);
  const webpOk = supportsWebpEncoding();
  const baseRender = renderCanvasAtDim(img, naturalMax);
  if (!baseRender) return dataUrl;

  const mimeOut = webpOk
    ? 'image/webp'
    : baseRender.hasAlpha
      ? 'image/png'
      : 'image/jpeg';

  const encode = (render: { canvas: HTMLCanvasElement; hasAlpha: boolean }, q: number): string => {
    if (mimeOut === 'image/jpeg' && render.hasAlpha) {
      const flat = document.createElement('canvas');
      flat.width = render.canvas.width;
      flat.height = render.canvas.height;
      const fctx = flat.getContext('2d');
      if (fctx) {
        fctx.fillStyle = '#ffffff';
        fctx.fillRect(0, 0, flat.width, flat.height);
        fctx.drawImage(render.canvas, 0, 0);
        return flat.toDataURL('image/jpeg', q);
      }
    }
    return render.canvas.toDataURL(mimeOut, q);
  };

  if (mimeOut === 'image/png') {
    const pngOut = baseRender.canvas.toDataURL('image/png');
    if (pngOut.length <= targetChars) return pngOut;
    // Fallback to very high quality JPEG/WebP at full resolution so pixels stay sharp
    for (const q of [0.95, 0.9, 0.85, 0.8]) {
      const candidate = baseRender.canvas.toDataURL(webpOk ? 'image/webp' : 'image/jpeg', q);
      if (candidate.length <= targetChars) return candidate;
    }
  } else {
    for (const q of [0.95, 0.9, 0.85, 0.8]) {
      const candidate = encode(baseRender, q);
      if (candidate.length <= targetChars) return candidate;
    }
  }

  // Only scale gently as last resort for huge 10-12 MB camera originals
  for (const scale of [0.85, 0.72, 0.6]) {
    const nextDim = Math.max(1200, Math.round(naturalMax * scale));
    const scaled = renderCanvasAtDim(img, nextDim);
    if (!scaled) continue;
    for (const q of [0.9, 0.82]) {
      const candidate = encode(scaled, q);
      if (candidate.length <= targetChars) return candidate;
    }
  }

  return encode(baseRender, 0.78);
}

export function readImageFile(
  file: File,
  options?: {
    maxDim?: number;
    quality?: number;
    targetBytes?: number;
    preserveOriginal?: boolean;
  },
): Promise<{ ok: true; dataUrl: string } | { ok: false; error: string }> {
  const maxDim = options?.maxDim ?? 960;
  const quality = options?.quality ?? 0.8;
  const targetBytes = options?.targetBytes ?? 95_000;
  const preserveOriginal = Boolean(options?.preserveOriginal);
  return new Promise((resolve) => {
    if (!isImageFile(file)) {
      resolve({ ok: false, error: 'অনুগ্রহ করে একটি বৈধ ছবি ফাইল নির্বাচন করুন' });
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      resolve({ ok: false, error: 'ছবির সাইজ ১২ MB এর কম হতে হবে' });
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        const raw = reader.result;
        const lowerType = (file.type || '').toLowerCase();

        if (preserveOriginal && lowerType !== 'image/svg+xml') {
          const isStandardSafeRaster = /^data:image\/(jpeg|jpg|png|gif|webp);base64,/i.test(raw);
          if (isStandardSafeRaster && raw.length <= ORIGINAL_RAW_DATA_URL_LIMIT) {
            resolve({ ok: true, dataUrl: raw });
            return;
          }
          const highResOut = await compressKeepFullResolution(raw, ORIGINAL_RAW_DATA_URL_LIMIT);
          resolve({ ok: true, dataUrl: highResOut });
          return;
        }

        // Keep compact animated GIFs intact so animation plays properly
        if (lowerType === 'image/gif' && raw.length <= 450_000) {
          resolve({ ok: true, dataUrl: raw });
          return;
        }
        const output = await compressDataUrl(raw, maxDim, quality, targetBytes);
        const safeRaw =
          lowerType !== 'image/svg+xml' &&
          output.length >= raw.length &&
          raw.length <= Math.round(targetBytes * 1.45) &&
          /^data:image\/(jpeg|jpg|png|gif|webp);base64,/i.test(raw);
        resolve({ ok: true, dataUrl: safeRaw ? raw : output });
      } else {
        resolve({ ok: false, error: 'ছবি আপলোড করতে ত্রুটি হয়েছে' });
      }
    };
    reader.onerror = () => resolve({ ok: false, error: 'ছবি আপলোড করতে ত্রুটি হয়েছে' });
    reader.readAsDataURL(file);
  });
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function downloadMembersCsv(
  members: Array<{
    memberNo: string;
    name: string;
    age: number;
    profession: string;
    area: string;
    education?: string;
    phone?: string;
    email?: string;
    hobbies?: string;
    joinedAt: string;
    photoVisible: boolean;
  }>,
): void {
  const headers = [
    'সদস্য নং',
    'নাম',
    'বয়স',
    'পেশা',
    'এলাকা',
    'শিক্ষাগত যোগ্যতা',
    'ফোন',
    'ইমেইল',
    'শখ',
    'যোগদানের তারিখ',
    'ছবি দৃশ্যমান',
  ];
  const rows = members.map((m) =>
    [
      m.memberNo,
      m.name,
      m.age,
      m.profession,
      m.area,
      m.education || '',
      m.phone || '',
      m.email || '',
      m.hobbies || '',
      m.joinedAt,
      m.photoVisible ? 'হ্যাঁ' : 'না',
    ]
      .map(escapeCsvCell)
      .join(','),
  );
  const bom = '\uFEFF';
  const blob = new Blob([bom + [headers.join(','), ...rows].join('\n')], {
    type: 'text/csv;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `cksbd-members-${getTodayIso()}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadFullBackupJson(data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `cksbd-backup-${getTodayIso()}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function parseMembersCsv(rawText: string) {
  const text = rawText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  const nonEmpty = rows.filter((r) => r.some((c) => c.trim() !== ''));
  if (nonEmpty.length < 2) return [];
  const header = nonEmpty[0].map((h) => h.trim().toLowerCase());

  const pick = (r: string[], keys: string[]): string => {
    for (const k of keys) {
      const idx = header.indexOf(k.toLowerCase());
      if (idx !== -1 && r[idx] !== undefined) return r[idx].trim();
    }
    return '';
  };

  return nonEmpty.slice(1).map((r, idx) => {
    const rawPhone = pick(r, ['phone', 'ফোন', 'ফোন নম্বর']);
    const phone = /^1[3-9]\d{8}$/.test(rawPhone) ? `0${rawPhone}` : rawPhone;
    const rawPhoto = pick(r, ['photo_url', 'photourl', 'ছবি']).replace(/\s+/g, '');
    const photoUrl = /^https?:\/\//.test(rawPhoto) ? rawPhoto : undefined;
    const rawVis = pick(r, ['photo_visible', 'photovisible', 'ছবি দৃশ্যমান']).toLowerCase();
    const photoVisible = rawVis !== 'false' && rawVis !== '0' && rawVis !== 'না';
    const ageNum = parseInt(pick(r, ['age', 'বয়স']), 10);
    const joinedRaw = pick(r, ['joined_at', 'joinedat', 'যোগদানের তারিখ']);
    const joinedAt = /^\d{4}-\d{2}-\d{2}/.test(joinedRaw) ? joinedRaw.slice(0, 10) : getTodayIso();
    const rawId = pick(r, ['id']);

    return {
      id: rawId ? `mem_${rawId}` : generateId(`csv${idx}`),
      memberNo: pick(r, ['membernumber', 'member_no', 'memberno', 'সদস্য নং']) || `CKS-${101 + idx}`,
      name: pick(r, ['name', 'নাম']) || 'নাম নেই',
      age: Number.isFinite(ageNum) ? Math.min(100, Math.max(16, ageNum)) : 22,
      profession: pick(r, ['profession', 'পেশা']) || 'অনির্ধারিত',
      area: pick(r, ['area', 'এলাকা', 'ঠিকানা']) || 'বাংলাদেশ',
      education: pick(r, ['education', 'শিক্ষাগত যোগ্যতা', 'শিক্ষা']) || undefined,
      phone: phone || undefined,
      email: pick(r, ['email', 'ইমেইল']) || undefined,
      hobbies: pick(r, ['hobbies', 'শখ']) || undefined,
      about: pick(r, ['about', 'সম্পর্কে', 'আমার সম্পর্কে']) || undefined,
      photoUrl,
      photoVisible,
      joinedAt,
    };
  });
}

export function readPdfFile(file: File): Promise<{ ok: true; dataUrl: string; name: string } | { ok: false; error: string }> {
  return new Promise((resolve) => {
    if (file.type !== 'application/pdf') {
      resolve({ ok: false, error: 'শুধুমাত্র PDF ফাইল আপলোড করুন' });
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      resolve({ ok: false, error: 'PDF ফাইলের সাইজ ৩ MB এর কম হতে হবে' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve({ ok: true, dataUrl: reader.result, name: file.name });
      } else {
        resolve({ ok: false, error: 'ফাইল আপলোড ব্যর্থ' });
      }
    };
    reader.onerror = () => resolve({ ok: false, error: 'ফাইল আপলোড ব্যর্থ' });
    reader.readAsDataURL(file);
  });
}

export type MediaPreviewSize = 'thumb' | 'card' | 'hero' | 'full';

export function toMediaPreviewUrl(
  url: string | undefined,
  size: MediaPreviewSize = 'card',
): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (!trimmed || !trimmed.startsWith('/api/media/')) return trimmed;
  if (size === 'full') return toMediaOriginalUrl(trimmed, false);
  try {
    const parsed = new URL(trimmed, 'http://local');
    parsed.searchParams.set('size', size);
    parsed.searchParams.delete('download');
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return trimmed;
  }
}

export function toMediaOriginalUrl(
  url: string | undefined,
  forDownload = false,
): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (!trimmed || !trimmed.startsWith('/api/media/')) return trimmed;
  try {
    const parsed = new URL(trimmed, 'http://local');
    parsed.searchParams.delete('size');
    if (forDownload) {
      parsed.searchParams.set('download', '1');
    } else {
      parsed.searchParams.delete('download');
    }
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return trimmed;
  }
}

export function triggerImageDownload(imageUrl: string, baseName: string): void {
  const originalUrl = toMediaOriginalUrl(imageUrl, true) || imageUrl;
  const link = document.createElement('a');
  const extMatch = originalUrl.match(/^data:image\/([a-z0-9+.-]+);/i);
  const ext = extMatch ? extMatch[1].replace('jpeg', 'jpg') : 'jpg';
  const safeBase = baseName.replace(/[^a-zA-Z0-9\u0980-\u09FF_-]+/g, '_').slice(0, 60) || 'image';
  link.href = originalUrl;
  link.download = `${safeBase}.${ext}`;
  if (!originalUrl.startsWith('/api/media/') && !originalUrl.startsWith('data:')) {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function triggerNoticeDownload(notice: {
  id?: string;
  title: string;
  description: string;
  date: string;
  time?: string;
  location?: string;
  imageUrl?: string;
  pdfName?: string;
  pdfDataUrl?: string;
}): void {
  const link = document.createElement('a');
  if (notice.pdfDataUrl) {
    link.href = notice.pdfDataUrl;
    link.download = notice.pdfName || `${notice.title}.pdf`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return;
  }
  if (notice.pdfName && notice.id) {
    link.href = `/api/notices/${encodeURIComponent(notice.id)}/pdf`;
    link.download = notice.pdfName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return;
  }
  if (notice.imageUrl) {
    triggerImageDownload(notice.imageUrl, notice.title || `notice-${notice.date}`);
    return;
  }

  const lines = [
    'চিরকুমার সংঘ বাংলাদেশ',
    'অফিসিয়াল বিজ্ঞপ্তি / নোটিশ',
    '========================================',
    '',
    `শিরোনাম: ${notice.title}`,
    `তারিখ: ${formatBnDate(notice.date)}`,
    notice.time ? `সময়: ${notice.time}` : '',
    notice.location ? `স্থান: ${notice.location}` : '',
    '',
    'বিবরণ:',
    notice.description,
    '',
    '----------------------------------------',
    'প্রচারে: কেন্দ্রীয় কার্যনির্বাহী কমিটি',
    'চিরকুমার সংঘ বাংলাদেশ (প্রতিষ্ঠিত ২০২৫)',
  ].filter((l) => l !== '');

  const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = `notice-${notice.date}.txt`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function triggerEventDownload(evt: {
  id?: string;
  title: string;
  description: string;
  date: string;
  time?: string;
  location?: string;
  imageUrl?: string;
  pdfName?: string;
  pdfDataUrl?: string;
}): void {
  if (evt.pdfDataUrl) {
    const link = document.createElement('a');
    link.href = evt.pdfDataUrl;
    link.download = evt.pdfName || `${evt.title}.pdf`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return;
  }
  if (evt.pdfName && evt.id) {
    const link = document.createElement('a');
    link.href = `/api/events/${encodeURIComponent(evt.id)}/pdf`;
    link.download = evt.pdfName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return;
  }
  if (evt.imageUrl) {
    triggerImageDownload(evt.imageUrl, evt.title || `event-${evt.date}`);
    return;
  }
  const lines = [
    'চিরকুমার সংঘ বাংলাদেশ',
    'ইভেন্ট ও সভা',
    '========================================',
    '',
    `শিরোনাম: ${evt.title}`,
    `তারিখ: ${formatBnDate(evt.date)}`,
    evt.time ? `সময়: ${evt.time}` : '',
    evt.location ? `স্থান: ${evt.location}` : '',
    '',
    'বিবরণ:',
    evt.description,
  ].filter((l) => l !== '');
  const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `event-${evt.date}.txt`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function getTodayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
