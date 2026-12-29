import './fontSetup.ts';
import fs from 'node:fs';
import path from 'node:path';
import sharp, { type OverlayOptions } from 'sharp';
import QRCode from 'qrcode';
import { parseMemberLocation } from '../src/data/bdLocations.ts';
import { formatBnDate, toBnDigits } from '../src/utils/bengali.ts';

const W = 2400;
const H = 1700;
const SERIF = 'Noto Serif Bengali, Noto Serif, serif';
const SANS = 'Noto Sans Bengali, Noto Sans, sans-serif';

const LOGO_RELATIVE_PATH = path.join('public', 'assets', 'aistudio', '1796828501866_1e3fcc6d.png');
const GS_SIGNATURE_RELATIVE_PATH = path.join(
  'public',
  'assets',
  'aistudio',
  '1771419384109_96e45fbf.png',
);
const PRESIDENT_SIGNATURE_RELATIVE_PATH = path.join(
  'public',
  'assets',
  'aistudio',
  '1796740667045_4505db03.png',
);
const SITE_ORIGIN = 'https://cirokumar.vercel.app';

export interface CertificateMemberData {
  id: string;
  memberNo: string;
  name: string;
  area?: string | null;
  bloodGroup?: string | null;
  joinedAt?: string | null;
  username?: string | null;
}

let cachedLogoOverlay: Promise<Buffer> | null = null;
let cachedWatermarkDataUri: Promise<string | null> | null = null;
let cachedGsSignature: Promise<{ buffer: Buffer; width: number; height: number } | null> | null =
  null;
let cachedPresidentSignature: Promise<{
  buffer: Buffer;
  width: number;
  height: number;
} | null> | null = null;

function escapeXml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function extractMemberDistrict(area?: string | null): string {
  const cleanArea = String(area || '').trim();
  if (!cleanArea) return 'বাংলাদেশ';
  try {
    const parsed = parseMemberLocation(cleanArea);
    if (parsed.district && parsed.district.trim()) {
      return parsed.district.trim();
    }
    if (parsed.division && parsed.division.trim()) {
      return parsed.division.trim();
    }
  } catch {
    // fall through to simple fallback
  }
  const tokens = cleanArea
    .replace(/\([^)]*\)/g, ' ')
    .split(/[,/|·–—-]+/)
    .map((t) => t.replace(/\s*(জেলা|বিভাগ)$/g, '').trim())
    .filter(Boolean);
  return tokens[tokens.length - 1] || cleanArea;
}

function buildMemberProfileUrl(member: CertificateMemberData): string {
  const slug = String(member.username || '').trim() || String(member.id || '').trim();
  return `${SITE_ORIGIN}/member/${encodeURIComponent(slug)}`;
}

function buildCertificateCode(memberNo: string): string {
  const digits = String(memberNo || '')
    .replace(/[^\d]/g, '')
    .padStart(4, '0');
  const year = new Date().getFullYear();
  return `CKS-CERT-${year}-${digits || '0000'}`;
}

function getLogoOverlayBuffer(): Promise<Buffer> {
  if (!cachedLogoOverlay) {
    cachedLogoOverlay = (async () => {
      const size = 160;
      const outer = size + 24;
      const logoPath = path.resolve(process.cwd(), LOGO_RELATIVE_PATH);
      const mask = Buffer.from(
        `<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#ffffff"/></svg>`,
      );

      let logoBuf: Buffer;
      if (fs.existsSync(logoPath)) {
        logoBuf = await sharp(logoPath)
          .resize(size, size, { fit: 'cover' })
          .composite([{ input: mask, blend: 'dest-in' }])
          .png()
          .toBuffer();
      } else {
        // Fallback to PWA icon if uploaded asset is missing
        const fallbackPath = path.resolve(process.cwd(), 'public', 'pwa-192x192.png');
        logoBuf = await sharp(fallbackPath)
          .resize(size, size, { fit: 'cover' })
          .composite([{ input: mask, blend: 'dest-in' }])
          .png()
          .toBuffer();
      }

      const ring = Buffer.from(
        `<svg width="${outer}" height="${outer}" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="ringG" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#f6dfa0"/>
              <stop offset="50%" stop-color="#c89b3c"/>
              <stop offset="100%" stop-color="#8f6a1c"/>
            </linearGradient>
          </defs>
          <circle cx="${outer / 2}" cy="${outer / 2}" r="${outer / 2 - 2}" fill="#063b2a" stroke="url(#ringG)" stroke-width="5"/>
          <circle cx="${outer / 2}" cy="${outer / 2}" r="${size / 2 + 4}" fill="#ffffff" stroke="#f0cf7b" stroke-width="2.5"/>
        </svg>`,
      );

      return sharp(ring)
        .composite([{ input: logoBuf, left: 12, top: 12 }])
        .png()
        .toBuffer();
    })().catch((err) => {
      cachedLogoOverlay = null;
      throw err;
    });
  }
  return cachedLogoOverlay;
}

function getWatermarkLogoDataUri(): Promise<string | null> {
  if (!cachedWatermarkDataUri) {
    cachedWatermarkDataUri = (async () => {
      const size = 560;
      const logoPath = path.resolve(process.cwd(), LOGO_RELATIVE_PATH);
      const fallbackPath = path.resolve(process.cwd(), 'public', 'pwa-192x192.png');
      const sourcePath = fs.existsSync(logoPath) ? logoPath : fallbackPath;
      if (!fs.existsSync(sourcePath)) return null;

      const mask = Buffer.from(
        `<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#ffffff"/></svg>`,
      );

      const { data, info } = await sharp(sourcePath)
        .resize(size, size, { fit: 'cover' })
        .modulate({ saturation: 0.25, brightness: 1.04 })
        .ensureAlpha()
        .composite([{ input: mask, blend: 'dest-in' }])
        .raw()
        .toBuffer({ resolveWithObject: true });

      // Bake subtle watermark opacity directly into alpha channel for consistent rendering in librsvg
      const out = Buffer.from(data);
      const watermarkOpacity = 0.11;
      for (let i = 3; i < out.length; i += 4) {
        out[i] = Math.round(out[i] * watermarkOpacity);
      }

      const pngBuf = await sharp(out, {
        raw: { width: info.width, height: info.height, channels: 4 },
      })
        .png({ compressionLevel: 8 })
        .toBuffer();

      return `data:image/png;base64,${pngBuf.toString('base64')}`;
    })().catch((err) => {
      cachedWatermarkDataUri = null;
      console.error('Watermark logo processing error:', err);
      return null;
    });
  }
  return cachedWatermarkDataUri;
}

function applyBlackPenInk(
  out: Buffer,
  pixelIndex: number,
  inkStrength: number,
): void {
  const t = Math.max(0, Math.min(1, inkStrength));
  // Rich black gel/ballpoint pen ink with subtle natural density variation
  // (deeper black in dense pen-pressure cores, dark graphite-black on fine tapered edges)
  const outIdx = pixelIndex * 4;
  out[outIdx] = Math.round(28 - 20 * t);
  out[outIdx + 1] = Math.round(29 - 20 * t);
  out[outIdx + 2] = Math.round(33 - 22 * t);
  out[outIdx + 3] = Math.round(t * 255);
}

function getGsSignatureOverlay(): Promise<{ buffer: Buffer; width: number; height: number } | null> {
  if (!cachedGsSignature) {
    cachedGsSignature = (async () => {
      const sigPath = path.resolve(process.cwd(), GS_SIGNATURE_RELATIVE_PATH);
      if (!fs.existsSync(sigPath)) return null;

      // Convert scanned/white-background signature into crisp transparent black pen ink
      const { data, info } = await sharp(sigPath)
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });

      const out = Buffer.alloc(info.width * info.height * 4);
      for (let i = 0; i < info.width * info.height; i++) {
        const idx = i * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const a = data[idx + 3];
        if (a < 16) continue;
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const rawInk = (232 - lum) / 138;
        const clamped = Math.max(0, Math.min(1, rawInk));
        const strength = Math.pow(clamped, 0.72) * (a / 255);
        applyBlackPenInk(out, i, strength);
      }

      // Trim cleanly, scale to match visual letter-body height with President's signature, and sharpen
      const resized = await sharp(out, {
        raw: { width: info.width, height: info.height, channels: 4 },
      })
        .trim({ threshold: 14 })
        .resize({ width: 224, height: 97, fit: 'inside', kernel: 'lanczos3' })
        .sharpen({ sigma: 0.75 })
        .raw()
        .toBuffer({ resolveWithObject: true });

      // Crisp smoothstep edge tightening so upscaled edges look like real pen ink, not soft blur
      const crisp = Buffer.alloc(resized.info.width * resized.info.height * 4);
      for (let i = 0; i < resized.info.width * resized.info.height; i++) {
        const a = resized.data[i * 4 + 3] / 255;
        const s = Math.max(0, Math.min(1, (a - 0.12) / 0.70));
        const smooth = s * s * (3 - 2 * s);
        const inkStrength = Math.min(1, Math.pow(smooth, 0.85) * 0.96);
        applyBlackPenInk(crisp, i, inkStrength);
      }

      const finalPng = await sharp(crisp, {
        raw: {
          width: resized.info.width,
          height: resized.info.height,
          channels: 4,
        },
      })
        .png()
        .toBuffer({ resolveWithObject: true });

      return {
        buffer: finalPng.data,
        width: finalPng.info.width,
        height: finalPng.info.height,
      };
    })().catch((err) => {
      cachedGsSignature = null;
      console.error('GS signature processing error:', err);
      return null;
    });
  }
  return cachedGsSignature;
}

function getPresidentSignatureOverlay(): Promise<{
  buffer: Buffer;
  width: number;
  height: number;
} | null> {
  if (!cachedPresidentSignature) {
    cachedPresidentSignature = (async () => {
      const sigPath = path.resolve(process.cwd(), PRESIDENT_SIGNATURE_RELATIVE_PATH);
      if (!fs.existsSync(sigPath)) return null;

      // Adaptive background-removal (subtract blurred local paper tone) to eliminate gray paper crease/shadow
      const [origRes, bgRes] = await Promise.all([
        sharp(sigPath).grayscale().raw().toBuffer({ resolveWithObject: true }),
        sharp(sigPath).grayscale().blur(26).raw().toBuffer({ resolveWithObject: true }),
      ]);

      const { width, height } = origRes.info;
      const orig = origRes.data;
      const bg = bgRes.data;

      // Detect true ink bounding box via row/column density so isolated fold-crease specks are discarded
      let y0 = height;
      let y1 = 0;
      for (let y = 0; y < height; y++) {
        let count = 0;
        const rowOff = y * width;
        for (let x = 0; x < width; x++) {
          if (bg[rowOff + x] - orig[rowOff + x] > 30) count++;
        }
        if (count >= 5) {
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }

      if (y1 <= y0) return null;

      let x0 = width;
      let x1 = 0;
      for (let x = 0; x < width; x++) {
        let count = 0;
        for (let y = y0; y <= y1; y++) {
          if (bg[y * width + x] - orig[y * width + x] > 30) count++;
        }
        if (count >= 2) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
        }
      }

      const pad = 8;
      const cx0 = Math.max(0, x0 - pad);
      const cy0 = Math.max(0, y0 - pad);
      const cx1 = Math.min(width - 1, x1 + pad);
      const cy1 = Math.min(height - 1, y1 + pad);
      const cw = cx1 - cx0 + 1;
      const ch = cy1 - cy0 + 1;

      const ink = new Float32Array(cw * ch);
      for (let y = 0; y < ch; y++) {
        const srcRow = (cy0 + y) * width + cx0;
        const dstRow = y * cw;
        for (let x = 0; x < cw; x++) {
          const diff = bg[srcRow + x] - orig[srcRow + x];
          const norm = (diff - 26) / 50;
          const clamped = Math.max(0, Math.min(1, norm));
          ink[dstRow + x] = Math.pow(clamped, 0.62);
        }
      }

      // Subtle organic dilation (radius 1.6px on 914px wide image) so fine ballpoint strokes hold real pen weight after downscaling
      const dilated = new Float32Array(cw * ch);
      const r = 2;
      for (let y = 0; y < ch; y++) {
        const ry0 = Math.max(0, y - r);
        const ry1 = Math.min(ch - 1, y + r);
        for (let x = 0; x < cw; x++) {
          let best = ink[y * cw + x];
          const rx0 = Math.max(0, x - r);
          const rx1 = Math.min(cw - 1, x + r);
          for (let yy = ry0; yy <= ry1; yy++) {
            const dy = yy - y;
            for (let xx = rx0; xx <= rx1; xx++) {
              const dx = xx - x;
              if (dx * dx + dy * dy <= 3) {
                const v = ink[yy * cw + xx];
                if (v > best) best = v;
              }
            }
          }
          // Preserve subtle inner pen-pressure variation by blending original with dilated stroke
          dilated[y * cw + x] = Math.min(1, best * 0.78 + ink[y * cw + x] * 0.34);
        }
      }

      const out = Buffer.alloc(cw * ch * 4);
      for (let i = 0; i < cw * ch; i++) {
        applyBlackPenInk(out, i, dilated[i] * 0.96);
      }

      const trimmed = await sharp(out, {
        raw: { width: cw, height: ch, channels: 4 },
      })
        .trim({ threshold: 16 })
        .resize({ width: 320, height: 70, fit: 'inside', kernel: 'lanczos3' })
        .png()
        .toBuffer({ resolveWithObject: true });

      return {
        buffer: trimmed.data,
        width: trimmed.info.width,
        height: trimmed.info.height,
      };
    })().catch((err) => {
      cachedPresidentSignature = null;
      console.error('President signature processing error:', err);
      return null;
    });
  }
  return cachedPresidentSignature;
}

function cornerOrnament(tx: number, ty: number, sx: number, sy: number): string {
  return `<g transform="translate(${tx},${ty}) scale(${sx},${sy})">
    <path d="M0 0 L156 0 C112 8 92 26 84 64 C78 30 56 14 26 14 L26 26 C14 56 30 78 64 84 C26 92 8 112 0 156 Z" fill="#c89b3c" opacity="0.95"/>
    <path d="M18 18 L114 18 M18 18 L18 114" stroke="#063b2a" stroke-width="3.5" fill="none"/>
    <path d="M36 36 C78 36 92 52 92 78 C52 78 36 62 36 36 Z" fill="#064e3b" stroke="#f0cf7b" stroke-width="2.5"/>
    <circle cx="24" cy="24" r="9" fill="#fdfaf0" stroke="#a87d24" stroke-width="3"/>
    <circle cx="64" cy="64" r="6" fill="#f0cf7b"/>
    <circle cx="136" cy="18" r="5" fill="#064e3b"/>
    <circle cx="18" cy="136" r="5" fill="#064e3b"/>
  </g>`;
}

function goldSeal(cx: number, cy: number): string {
  const points = 32;
  const rOuter = 110;
  const rInner = 95;
  let d = '';
  for (let i = 0; i < points * 2; i++) {
    const angle = (i * Math.PI) / points - Math.PI / 2;
    const r = i % 2 === 0 ? rOuter : rInner;
    const x = (cx + Math.cos(angle) * r).toFixed(1);
    const y = (cy + Math.sin(angle) * r).toFixed(1);
    d += `${i === 0 ? 'M' : 'L'}${x},${y} `;
  }
  d += 'Z';

  return `
    <g>
      <path d="M${cx - 42},${cy + 58} L${cx - 94},${cy + 188} L${cx - 52},${cy + 166} L${cx - 12},${cy + 196} L${cx - 4},${cy + 74} Z" fill="#064e3b" stroke="#c89b3c" stroke-width="3"/>
      <path d="M${cx + 42},${cy + 58} L${cx + 94},${cy + 188} L${cx + 52},${cy + 166} L${cx + 12},${cy + 196} L${cx + 4},${cy + 74} Z" fill="#063b2a" stroke="#c89b3c" stroke-width="3"/>
      <path d="M${cx - 30},${cy + 70} L${cx - 72},${cy + 172}" stroke="#f0cf7b" stroke-width="2" opacity="0.7"/>
      <path d="M${cx + 30},${cy + 70} L${cx + 72},${cy + 172}" stroke="#f0cf7b" stroke-width="2" opacity="0.7"/>
    </g>
    <g filter="url(#sealShadow)">
      <path d="${d}" fill="url(#goldSealGrad)" stroke="#8f6a1c" stroke-width="3"/>
      <circle cx="${cx}" cy="${cy}" r="86" fill="#064e3b" stroke="#f6dfa0" stroke-width="4"/>
      <circle cx="${cx}" cy="${cy}" r="75" fill="none" stroke="#c89b3c" stroke-width="2" stroke-dasharray="6 4"/>
      <circle cx="${cx}" cy="${cy}" r="65" fill="url(#goldInnerGrad)"/>
      <text x="${cx}" y="${cy - 17}" text-anchor="middle" font-family="${SANS}" font-weight="700" font-size="21" fill="#063b2a">যাচাইকৃত</text>
      <text x="${cx}" y="${cy + 14}" text-anchor="middle" font-family="Noto Serif, serif" font-weight="700" font-size="24" letter-spacing="1.5" fill="#063b2a">CKS•BD</text>
      <text x="${cx}" y="${cy + 39}" text-anchor="middle" font-family="${SANS}" font-weight="700" font-size="17" fill="#7c2d12">অফিশিয়াল</text>
    </g>
  `;
}

function makeDiamondPattern(): string {
  return `<pattern id="guilloche" width="60" height="60" patternUnits="userSpaceOnUse">
    <path d="M30 0 L60 30 L30 60 L0 30 Z" fill="none" stroke="#c89b3c" stroke-width="0.9" opacity="0.12"/>
    <circle cx="30" cy="30" r="2.2" fill="#064e3b" opacity="0.06"/>
  </pattern>`;
}

function makeSideTicks(): string {
  let out = '';
  for (let x = 280; x <= 2120; x += 92) {
    out += `<circle cx="${x}" cy="84" r="3.5" fill="#f0cf7b"/>`;
    out += `<circle cx="${x}" cy="1616" r="3.5" fill="#f0cf7b"/>`;
  }
  for (let y = 260; y <= 1440; y += 92) {
    out += `<circle cx="84" cy="${y}" r="3.5" fill="#f0cf7b"/>`;
    out += `<circle cx="2316" cy="${y}" r="3.5" fill="#f0cf7b"/>`;
  }
  return out;
}

function getRecipientFontSize(name: string): number {
  const len = [...name].length;
  if (len <= 18) return 90;
  if (len <= 24) return 76;
  if (len <= 30) return 64;
  return 54;
}

function formatIssueDateBn(): string {
  try {
    const nowIso = new Date().toISOString().slice(0, 10);
    return formatBnDate(nowIso);
  } catch {
    return toBnDigits(new Date().getFullYear());
  }
}

export async function renderMemberCertificatePng(
  member: CertificateMemberData,
): Promise<Buffer> {
  const name = (member.name || 'সদস্য').trim();
  const memberNo = (member.memberNo || 'CKS').trim();
  const district = extractMemberDistrict(member.area);
  const bloodGroup = (member.bloodGroup || '').trim() || 'সংযুক্ত নেই';
  const joinedLabel = member.joinedAt ? formatBnDate(member.joinedAt) : 'সংযুক্ত নেই';
  const certCode = buildCertificateCode(memberNo);
  const issueDate = formatIssueDateBn();
  const profileUrl = buildMemberProfileUrl(member);

  const [logoOverlay, watermarkDataUri, presidentSig, gsSig, qrPng] = await Promise.all([
    getLogoOverlayBuffer(),
    getWatermarkLogoDataUri(),
    getPresidentSignatureOverlay(),
    getGsSignatureOverlay(),
    QRCode.toBuffer(profileUrl, {
      type: 'png',
      width: 176,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#063b2a',
        light: '#ffffff',
      },
    }),
  ]);

  const nameFontSize = getRecipientFontSize(name);
  const metaLine = `সদস্য নং: ${memberNo}   •   জেলা: ${district}   •   রক্তের গ্রুপ: ${bloodGroup}   •   যোগদান: ${joinedLabel}`;
  const metaFontSize = metaLine.length > 82 ? 22 : metaLine.length > 68 ? 24 : 26;

  const svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <radialGradient id="parchment" cx="50%" cy="46%" r="65%">
        <stop offset="0%" stop-color="#fffdf6"/>
        <stop offset="68%" stop-color="#fcf5e3"/>
        <stop offset="100%" stop-color="#f2e4c2"/>
      </radialGradient>
      <linearGradient id="goldBorder" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#f3d689"/>
        <stop offset="30%" stop-color="#b8892a"/>
        <stop offset="55%" stop-color="#f6e0a2"/>
        <stop offset="80%" stop-color="#9e711d"/>
        <stop offset="100%" stop-color="#e8c366"/>
      </linearGradient>
      <linearGradient id="goldRuleLeft" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#c89b3c" stop-opacity="0.2"/>
        <stop offset="100%" stop-color="#a87d24"/>
      </linearGradient>
      <linearGradient id="goldRuleRight" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#a87d24"/>
        <stop offset="100%" stop-color="#c89b3c" stop-opacity="0.2"/>
      </linearGradient>
      <linearGradient id="goldSealGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#fae4a2"/>
        <stop offset="45%" stop-color="#d4a33a"/>
        <stop offset="100%" stop-color="#946818"/>
      </linearGradient>
      <linearGradient id="goldInnerGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#fdf1c7"/>
        <stop offset="55%" stop-color="#e4b956"/>
        <stop offset="100%" stop-color="#c3922c"/>
      </linearGradient>
      <linearGradient id="emeraldBanner" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#063b2a"/>
        <stop offset="50%" stop-color="#0a5f43"/>
        <stop offset="100%" stop-color="#063b2a"/>
      </linearGradient>
      <filter id="sealShadow" x="-20%" y="-20%" width="140%" height="145%">
        <feDropShadow dx="0" dy="8" stdDeviation="10" flood-color="#063b2a" flood-opacity="0.32"/>
      </filter>
      <filter id="bannerShadow" x="-10%" y="-20%" width="120%" height="150%">
        <feDropShadow dx="0" dy="6" stdDeviation="8" flood-color="#063b2a" flood-opacity="0.24"/>
      </filter>
      <filter id="qrShadow" x="-15%" y="-15%" width="130%" height="135%">
        <feDropShadow dx="0" dy="5" stdDeviation="7" flood-color="#063b2a" flood-opacity="0.18"/>
      </filter>
      ${makeDiamondPattern()}
    </defs>

    <!-- Outer emerald border mat -->
    <rect width="${W}" height="${H}" fill="#063b2a"/>

    <!-- Fine gold frame inside outer emerald -->
    <rect x="34" y="34" width="${W - 68}" height="${H - 68}" fill="none" stroke="url(#goldBorder)" stroke-width="10"/>
    <rect x="58" y="58" width="${W - 116}" height="${H - 116}" fill="url(#parchment)" stroke="#c89b3c" stroke-width="3"/>

    <!-- Subtle decorative frame band on parchment -->
    <rect x="74" y="74" width="${W - 148}" height="${H - 148}" fill="none" stroke="#064e3b" stroke-width="20" opacity="0.92"/>
    <rect x="102" y="102" width="${W - 204}" height="${H - 204}" fill="url(#guilloche)" stroke="url(#goldBorder)" stroke-width="4.5"/>
    <rect x="116" y="116" width="${W - 232}" height="${H - 232}" fill="none" stroke="#064e3b" stroke-width="1.8" opacity="0.65"/>

    ${makeSideTicks()}

    <!-- Ornate Logo Watermark in center background -->
    <g transform="translate(1200, 860)">
      <circle r="326" fill="none" stroke="#064e3b" stroke-width="6" opacity="0.06"/>
      <circle r="300" fill="none" stroke="#c89b3c" stroke-width="3" stroke-dasharray="14 10" opacity="0.09"/>
      ${
        watermarkDataUri
          ? `<image href="${watermarkDataUri}" x="-280" y="-280" width="560" height="560"/>`
          : ''
      }
    </g>

    <!-- 4 Symmetrical Corner Ornaments -->
    ${cornerOrnament(114, 114, 1, 1)}
    ${cornerOrnament(W - 114, 114, -1, 1)}
    ${cornerOrnament(114, H - 114, 1, -1)}
    ${cornerOrnament(W - 114, H - 114, -1, -1)}

    <!-- Top-Left Certificate Code & Issue Date Card -->
    <g transform="translate(274, 168)">
      <rect width="318" height="92" rx="14" fill="rgba(255,253,246,0.9)" stroke="#c89b3c" stroke-width="2"/>
      <text x="159" y="34" text-anchor="middle" font-family="${SANS}" font-weight="700" font-size="19" fill="#8f6a1c">সনদ নম্বর</text>
      <text x="159" y="64" text-anchor="middle" font-family="Noto Sans, sans-serif" font-weight="700" font-size="21" fill="#063b2a">${escapeXml(certCode)}</text>
      <text x="159" y="84" text-anchor="middle" font-family="${SANS}" font-weight="600" font-size="15" fill="#475569">প্রদান: ${escapeXml(issueDate)}</text>
    </g>

    <!-- Top-Right QR Code Card (Member Profile Verification) -->
    <g transform="translate(1926, 154)" filter="url(#qrShadow)">
      <rect width="204" height="248" rx="16" fill="#ffffff" stroke="#c89b3c" stroke-width="2.5"/>
      <text x="102" y="210" text-anchor="middle" font-family="${SANS}" font-weight="700" font-size="18" fill="#063b2a">প্রোফাইল যাচাই করুন</text>
      <text x="102" y="233" text-anchor="middle" font-family="Noto Sans, sans-serif" font-weight="600" font-size="12" fill="#64748b">cirokumar.vercel.app</text>
    </g>

    <!-- Flanking gold lines beside logo -->
    <rect x="640" y="226" width="414" height="3.5" rx="1.75" fill="url(#goldRuleLeft)"/>
    <rect x="1346" y="226" width="414" height="3.5" rx="1.75" fill="url(#goldRuleRight)"/>
    <polygon points="1058,228 1070,216 1082,228 1070,240" fill="#c89b3c" stroke="#063b2a" stroke-width="1.5"/>
    <polygon points="1318,228 1330,216 1342,228 1330,240" fill="#c89b3c" stroke="#063b2a" stroke-width="1.5"/>
    <circle cx="640" cy="228" r="5" fill="#064e3b"/>
    <circle cx="1760" cy="228" r="5" fill="#064e3b"/>

    <!-- Organization Name -->
    <text x="1200" y="394" text-anchor="middle" font-family="${SERIF}" font-weight="700" font-size="74" fill="#063b2a">চিরকুমার সংঘ বাংলাদেশ</text>
    <text x="1200" y="448" text-anchor="middle" font-family="${SANS}" font-weight="600" font-size="27" fill="#8f6a1c">“সিঙ্গেল আছি, সিঙ্গেল থাকবো, পুঁজিবাদী প্রেমের বিরুদ্ধে লড়বো।”</text>

    <!-- Title Ribbon Banner -->
    <g filter="url(#bannerShadow)">
      <path d="M580 510 L660 510 L660 590 L580 590 L612 550 Z" fill="#04291d" stroke="#c89b3c" stroke-width="2.5"/>
      <path d="M1820 510 L1740 510 L1740 590 L1820 590 L1788 550 Z" fill="#04291d" stroke="#c89b3c" stroke-width="2.5"/>
      <rect x="646" y="486" width="1108" height="96" rx="14" fill="url(#emeraldBanner)" stroke="url(#goldBorder)" stroke-width="4.5"/>
      <rect x="658" y="496" width="1084" height="76" rx="10" fill="none" stroke="#f0cf7b" stroke-width="1.5" opacity="0.6"/>
      <text x="1200" y="550" text-anchor="middle" font-family="${SERIF}" font-weight="700" font-size="48" fill="#fae4a2">সম্মাননা ও সদস্য সনদপত্র</text>
    </g>

    <text x="1200" y="628" text-anchor="middle" font-family="Noto Serif, serif" font-weight="600" font-size="22" letter-spacing="7" fill="#8f6a1c">OFFICIAL CERTIFICATE OF MEMBERSHIP &amp; HONOR</text>

    <!-- Lead-in line -->
    <text x="1200" y="704" text-anchor="middle" font-family="${SANS}" font-weight="600" font-size="33" fill="#334155">এই মর্মে সাদরে প্রত্যয়ন করা যাচ্ছে যে,</text>

    <!-- Recipient Name -->
    <text x="1200" y="818" text-anchor="middle" font-family="${SERIF}" font-weight="700" font-size="${nameFontSize}" fill="#0b245c">${escapeXml(name)}</text>

    <!-- Flourish underline beneath recipient name -->
    <rect x="580" y="852" width="588" height="3.5" rx="1.75" fill="url(#goldRuleLeft)"/>
    <rect x="1232" y="852" width="588" height="3.5" rx="1.75" fill="url(#goldRuleRight)"/>
    <polygon points="1200,838 1218,854 1200,870 1182,854" fill="#064e3b" stroke="#c89b3c" stroke-width="2.5"/>

    <!-- Member Details Pill Strip -->
    <g transform="translate(420, 888)">
      <rect width="1560" height="58" rx="29" fill="rgba(6,78,59,0.07)" stroke="#c89b3c" stroke-width="2"/>
      <text x="780" y="38" text-anchor="middle" font-family="${SANS}" font-weight="700" font-size="${metaFontSize}" fill="#063b2a">${escapeXml(metaLine)}</text>
    </g>

    <!-- Body Citation -->
    <text x="1200" y="1008" text-anchor="middle" font-family="${SERIF}" font-weight="400" font-size="33" fill="#1e293b">তিনি চিরকুমার সংঘ বাংলাদেশের একজন নিষ্ঠাবান, শৃঙ্খলাবদ্ধ ও আদর্শবান সদস্য হিসেবে</text>
    <text x="1200" y="1064" text-anchor="middle" font-family="${SERIF}" font-weight="400" font-size="33" fill="#1e293b">সংগঠনের নীতিমালা মেনে ভ্রাতৃত্ব, ঐক্য ও সামাজিক কল্যাণে প্রশংসনীয় অবদান রেখে চলেছেন।</text>
    <text x="1200" y="1120" text-anchor="middle" font-family="${SERIF}" font-weight="700" font-size="33" fill="#064e3b">তাঁর অটুট আদর্শ ও সক্রিয় অংশগ্রহণের স্বীকৃতিস্বরূপ এই সম্মাননা সনদপত্র প্রদান করা হলো।</text>

    <!-- Left Signature Block: President (মোঃ নাজমুল সেখ) -->
    <g transform="translate(500, 1252)">
      ${
        presidentSig
          ? ''
          : `<path d="M-118 -2 C-108 -68 -64 -80 -72 -16 C-78 18 -38 -18 -22 -40 C-10 -56 -24 -2 -2 -18 C18 -30 22 -44 38 -18 C52 2 62 -26 84 -16 C98 -10 110 -22 128 -24" fill="none" stroke="#102a63" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>`
      }
      <line x1="-200" y1="22" x2="200" y2="22" stroke="#063b2a" stroke-width="3"/>
      <text x="0" y="64" text-anchor="middle" font-family="${SERIF}" font-weight="700" font-size="33" fill="#0b245c">মোঃ নাজমুল সেখ</text>
      <text x="0" y="100" text-anchor="middle" font-family="${SANS}" font-weight="700" font-size="24" fill="#063b2a">সভাপতি</text>
      <text x="0" y="129" text-anchor="middle" font-family="${SANS}" font-weight="500" font-size="20" fill="#475569">কেন্দ্রীয় কমিটি • চিরকুমার সংঘ বাংলাদেশ</text>
    </g>

    <!-- Center Gold Foil Seal -->
    ${goldSeal(1200, 1264)}

    <!-- Right Signature Block: General Secretary (সাইফ রৌদ্র) -->
    <g transform="translate(1900, 1252)">
      ${
        gsSig
          ? ''
          : `<path d="M-126 -14 C-112 -64 -78 -70 -84 -14 C-88 22 -42 -26 -24 -42 C-4 -62 -10 6 12 -18 C34 -44 42 -6 66 -28 C82 -44 92 -12 122 -20" fill="none" stroke="#102a63" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>`
      }
      <line x1="-200" y1="22" x2="200" y2="22" stroke="#063b2a" stroke-width="3"/>
      <text x="0" y="64" text-anchor="middle" font-family="${SERIF}" font-weight="700" font-size="33" fill="#0b245c">সাইফ রৌদ্র</text>
      <text x="0" y="100" text-anchor="middle" font-family="${SANS}" font-weight="700" font-size="24" fill="#063b2a">সাধারণ সম্পাদক</text>
      <text x="0" y="129" text-anchor="middle" font-family="${SANS}" font-weight="500" font-size="20" fill="#475569">কেন্দ্রীয় কমিটি • চিরকুমার সংঘ বাংলাদেশ</text>
    </g>

    <!-- Official Links Footer Strip (comfortably inside bottom ornaments) -->
    <rect x="250" y="1474" width="1900" height="2" fill="#c89b3c" opacity="0.7"/>
    <g transform="translate(250, 1492)">
      <rect width="1900" height="78" rx="14" fill="rgba(6,59,42,0.06)" stroke="#c89b3c" stroke-width="1.6"/>
      <text x="950" y="32" text-anchor="middle" font-family="${SANS}" font-weight="600" font-size="20" fill="#063b2a">ওয়েবসাইট: cirokumar.vercel.app     |     ফেসবুক পেজ: facebook.com/cirokumarsanghabd</text>
      <text x="950" y="61" text-anchor="middle" font-family="${SANS}" font-weight="600" font-size="19" fill="#334155">ফেসবুক গ্রুপ: facebook.com/share/g/1KX3TpsfPE/     |     মেসেঞ্জার কমিউনিটি: m.me/cm/kYWwecsOE60XpH3K</text>
    </g>
  </svg>`;

  const composites: OverlayOptions[] = [
    { input: logoOverlay, left: Math.round((W - 184) / 2), top: 136 },
    { input: qrPng, left: 1940, top: 168 },
  ];
  if (presidentSig) {
    composites.push({
      input: presidentSig.buffer,
      left: Math.round(500 - presidentSig.width / 2),
      top: Math.round(1262 - presidentSig.height),
      blend: 'multiply',
    });
  }
  if (gsSig) {
    composites.push({
      input: gsSig.buffer,
      left: Math.round(1900 - gsSig.width / 2),
      top: Math.round(1262 - gsSig.height),
      blend: 'multiply',
    });
  }

  return sharp(Buffer.from(svg))
    .resize(W, H)
    .composite(composites)
    .png({ compressionLevel: 7 })
    .toBuffer();
}
