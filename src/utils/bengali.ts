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

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function compressDataUrl(dataUrl: string, maxDim = 400, quality = 0.78): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const ratio = Math.min(1, maxDim / Math.max(img.width, img.height));
      const width = Math.max(1, Math.round(img.width * ratio));
      const height = Math.max(1, Math.round(img.height * ratio));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      const compressed = canvas.toDataURL('image/jpeg', quality);
      resolve(compressed.length < dataUrl.length ? compressed : dataUrl);
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export function readImageFile(
  file: File,
  options?: { maxDim?: number; quality?: number },
): Promise<{ ok: true; dataUrl: string } | { ok: false; error: string }> {
  const maxDim = options?.maxDim ?? 400;
  const quality = options?.quality ?? 0.78;
  return new Promise((resolve) => {
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      resolve({ ok: false, error: 'শুধুমাত্র JPG, PNG, GIF বা WebP ছবি আপলোড করুন' });
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      resolve({ ok: false, error: 'ছবির সাইজ ৫ MB এর কম হতে হবে' });
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        const output =
          file.type === 'image/gif'
            ? reader.result
            : await compressDataUrl(reader.result, maxDim, quality);
        resolve({ ok: true, dataUrl: output });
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

export function triggerNoticeDownload(notice: {
  id?: string;
  title: string;
  description: string;
  date: string;
  time?: string;
  location?: string;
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
