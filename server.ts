import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { NextFunction, Request, Response } from 'express';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const SUPABASE_URL = (process.env.SUPABASE_URL || '').trim();
const SUPABASE_SERVICE_ROLE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const ENV_ADMIN_PASSWORD = (process.env.ADMIN_PASSWORD || '').trim();
// Keep session tokens valid across Vercel serverless cold starts/instances
const SESSION_SECRET =
  (process.env.SESSION_SECRET || '').trim() ||
  (SUPABASE_SERVICE_ROLE_KEY
    ? crypto
        .createHmac('sha256', SUPABASE_SERVICE_ROLE_KEY)
        .update('cksb-admin-session-v1')
        .digest('hex')
    : crypto.randomBytes(32).toString('hex'));
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const SESSION_COOKIE_NAME = 'cksb_admin_session';

const supabase: SupabaseClient | null =
  SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
    ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : null;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// --- Security Helpers ---

function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyPasswordScrypt(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexHash] = parts;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hexHash, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

function verifyConstantTime(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function signSessionToken(username: string): string {
  const payload = Buffer.from(
    JSON.stringify({ sub: username, exp: Date.now() + SESSION_TTL_MS }),
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  if (!verifyConstantTime(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sub?: string;
      exp?: number;
    };
    if (!parsed.sub || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) return null;
    return parsed.sub;
  } catch {
    return null;
  }
}

function parseCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(';');
  for (const part of pairs) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

function isSecureRequest(req: Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  return IS_PROD || Boolean(process.env.VERCEL) || proto === 'https' || req.secure;
}

function setSessionCookie(req: Request, res: Response, token: string) {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  const securePart = isSecureRequest(req) ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${securePart}`,
  );
}

function clearSessionCookie(req: Request, res: Response) {
  const securePart = isSecureRequest(req) ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${securePart}`,
  );
}

function extractAdminUser(req: Request): string | null {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    const user = verifySessionToken(auth.slice(7).trim());
    if (user) return user;
  }
  const cookieToken = parseCookieValue(req.headers.cookie, SESSION_COOKIE_NAME);
  if (cookieToken) {
    return verifySessionToken(cookieToken);
  }
  return null;
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const user = extractAdminUser(req);
  if (!user) {
    res.status(401).json({ error: 'অনুমতি নেই। অনুগ্রহ করে এডমিন লগইন করুন।' });
    return;
  }
  res.locals.adminUser = user;
  next();
}

function requireSupabase(_req: Request, res: Response, next: NextFunction) {
  if (!supabase) {
    res.status(503).json({ configured: false, error: 'Supabase সংযুক্ত করা হয়নি' });
    return;
  }
  next();
}

// Lightweight in-memory rate limiter for public write/auth endpoints
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(keyPrefix: string, maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || 'ip';
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || bucket.resetAt < now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (bucket.count >= maxRequests) {
      res.status(429).json({ error: 'অতিরিক্ত অনুরোধ পাঠানো হয়েছে। কিছুক্ষণ পর চেষ্টা করুন।' });
      return;
    }
    bucket.count += 1;
    next();
  };
}

function cleanText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function isSafeHttpUrl(val: string): boolean {
  if (!val) return true;
  try {
    const u = new URL(val);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function isSafeImageDataOrUrl(val: unknown): string | null {
  if (typeof val !== 'string' || !val.trim()) return null;
  const trimmed = val.trim();
  if (/^data:image\/(jpeg|png|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    if (trimmed.length > 900_000) return null; // ~650KB max compressed image
    return trimmed;
  }
  if (trimmed.startsWith('/src/assets/')) return trimmed;
  if (isSafeHttpUrl(trimmed) && trimmed.length <= 500) return trimmed;
  return null;
}

function isSafePdfDataUrl(val: unknown): string | null {
  if (typeof val !== 'string' || !val.trim()) return null;
  const trimmed = val.trim();
  if (/^data:application\/pdf;base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    if (trimmed.length > 11_000_000) return null;
    return trimmed;
  }
  return null;
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`;
}

function mapMemberRow(row: Record<string, any>, isAdmin: boolean) {
  const photoVisible = Boolean(row.photo_visible);
  return {
    id: row.id,
    memberNo: row.member_no,
    name: row.name,
    age: row.age,
    profession: row.profession,
    area: row.area,
    education: row.education || undefined,
    phone: row.phone || undefined,
    email: row.email || undefined,
    hobbies: row.hobbies || undefined,
    about: row.about || undefined,
    photoUrl: isAdmin || photoVisible ? row.photo_url || undefined : undefined,
    photoVisible,
    joinedAt: row.joined_at,
  };
}

async function computeNextMemberNo(client: SupabaseClient): Promise<string> {
  const { data } = await client.from('members').select('member_no');
  let max = 100;
  for (const row of data || []) {
    const match = String(row.member_no || '').match(/(\d+)/);
    if (match) {
      const n = Number(match[1]);
      if (n > max) max = n;
    }
  }
  return `CKS-${max + 1}`;
}

// --- Express App ---

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '12mb' }));

// Health / bootstrap
app.get('/api/bootstrap', async (req, res) => {
  if (!supabase) {
    res.json({ configured: false });
    return;
  }
  const adminUser = extractAdminUser(req);
  const isAdmin = Boolean(adminUser);

  try {
    const [
      membersRes,
      committeesRes,
      eventsRes,
      noticesRes,
      notifsRes,
      paymentsRes,
      settingsRes,
      adminsCountRes,
      contactRes,
    ] = await Promise.all([
      supabase.from('members').select('*').order('created_at', { ascending: false }).limit(2000),
      supabase.from('committees').select('*').order('created_at', { ascending: true }).limit(200),
      supabase.from('events').select('*').order('date', { ascending: true }).limit(200),
      supabase
        .from('notices')
        .select('id, title, description, date, time, location, pdf_name')
        .order('date', { ascending: false })
        .limit(300),
      supabase.from('notifications').select('*').order('inserted_at', { ascending: false }).limit(200),
      supabase.from('payments').select('*'),
      supabase.from('site_settings').select('*').eq('id', 1).maybeSingle(),
      supabase.from('admins').select('id', { count: 'exact', head: true }),
      isAdmin
        ? supabase.from('contact_messages').select('*').order('inserted_at', { ascending: false }).limit(300)
        : Promise.resolve({ data: [], error: null }),
    ]);

    const firstError =
      membersRes.error ||
      committeesRes.error ||
      eventsRes.error ||
      noticesRes.error ||
      notifsRes.error ||
      paymentsRes.error ||
      settingsRes.error ||
      adminsCountRes.error ||
      contactRes.error;

    if (firstError) {
      console.error('Supabase bootstrap error:', firstError.code, firstError.message);
      res.json({ configured: false, schemaPending: true });
      return;
    }

    const hasAdmins = Boolean(ENV_ADMIN_PASSWORD) || (adminsCountRes.count ?? 0) > 0;

    res.json({
      configured: true,
      hasAdmins,
      currentAdmin: adminUser,
      data: {
        members: (membersRes.data || []).map((r) => mapMemberRow(r, isAdmin)),
        committees: (committeesRes.data || []).map((c) => ({
          id: c.id,
          name: c.name,
          description: c.description || '',
          term: c.term || undefined,
          assignments: Array.isArray(c.assignments) ? c.assignments : [],
        })),
        events: (eventsRes.data || []).map((e) => ({
          id: e.id,
          title: e.title,
          description: e.description || '',
          date: e.date,
          time: e.time || '',
          location: e.location || '',
          imageUrl: e.image_url || undefined,
          rsvpCount: Number(e.rsvp_count) || 0,
        })),
        notices: (noticesRes.data || []).map((n) => ({
          id: n.id,
          title: n.title,
          description: n.description || '',
          date: n.date,
          time: n.time || undefined,
          location: n.location || undefined,
          pdfName: n.pdf_name || undefined,
        })),
        notifications: (notifsRes.data || []).map((n) => ({
          id: n.id,
          title: n.title,
          message: n.message,
          createdAt: n.created_at,
          read: false,
          link: n.link || undefined,
        })),
        payments: (paymentsRes.data || []).map((p) => ({
          id: p.id,
          label: p.label,
          number: p.number,
          type: p.type,
          accentHex: p.accent_hex || '#1D4ED8',
        })),
        contactMessages: isAdmin
          ? (contactRes.data || []).map((m: Record<string, any>) => ({
              id: m.id,
              name: m.name,
              email: m.email,
              message: m.message,
              createdAt: m.created_at,
            }))
          : [],
        settings: settingsRes.data
          ? {
              logoUrl: settingsRes.data.logo_url || undefined,
              appDownloadUrl: settingsRes.data.app_download_url || '',
              facebookUrl:
                settingsRes.data.facebook_url ||
                'https://www.facebook.com/profile.php?id=61576054679841',
              designerCredit: settingsRes.data.designer_credit || 'ডিজাইনারঃ মোঃ নাজমুল সেখ',
            }
          : {
              appDownloadUrl: '',
              facebookUrl: 'https://www.facebook.com/profile.php?id=61576054679841',
              designerCredit: 'ডিজাইনারঃ মোঃ নাজমুল সেখ',
            },
      },
    });
  } catch (err) {
    console.error('Bootstrap unexpected error:', err);
    res.status(500).json({ error: 'ডেটা লোড করতে সমস্যা হয়েছে' });
  }
});

// Public: Member registration (Biodata)
app.post('/api/members', requireSupabase, rateLimit('biodata', 15, 60_000), async (req, res) => {
  const b = req.body || {};
  const name = cleanText(b.name, 120);
  const age = Number(b.age);
  const profession = cleanText(b.profession, 120);
  const area = cleanText(b.area, 80);
  const email = cleanText(b.email, 160);

  if (!name || !profession || !area || !Number.isInteger(age) || age < 16 || age > 100) {
    res.status(400).json({ error: 'অনুগ্রহ করে সকল বাধ্যতামূলক ক্ষেত্র সঠিকভাবে পূরণ করুন' });
    return;
  }
  if (email && !isValidEmail(email)) {
    res.status(400).json({ error: 'অনুগ্রহ করে সঠিক ইমেইল ঠিকানা দিন' });
    return;
  }

  const photoUrl = isSafeImageDataOrUrl(b.photoUrl);
  const photoVisible = b.photoVisible !== false;
  const id = makeId('mem');
  const joinedAt = todayIso();

  try {
    const memberNo = await computeNextMemberNo(supabase!);
    const { data, error } = await supabase!
      .from('members')
      .insert({
        id,
        member_no: memberNo,
        name,
        age,
        profession,
        area,
        education: cleanText(b.education, 160) || null,
        phone: cleanText(b.phone, 40) || null,
        email: email || null,
        hobbies: cleanText(b.hobbies, 240) || null,
        about: cleanText(b.about, 1200) || null,
        photo_url: photoUrl,
        photo_visible: photoVisible,
        joined_at: joinedAt,
      })
      .select()
      .single();

    if (error) {
      console.error('Insert member error:', error.message);
      res.status(500).json({ error: 'বায়োডাটা সংরক্ষণ করা যায়নি' });
      return;
    }

    await supabase!.from('notifications').insert({
      id: makeId('ntf'),
      title: 'নতুন সদস্য যুক্ত হয়েছেন',
      message: `${name} (${area}) চিরকুমার সংঘ বাংলাদেশ-এ নিবন্ধন করেছেন।`,
      created_at: joinedAt,
      link: `/member/${id}`,
    });

    res.status(201).json({ member: mapMemberRow(data, Boolean(extractAdminUser(req))) });
  } catch (err) {
    console.error('Insert member failed:', err);
    res.status(500).json({ error: 'সার্ভার ত্রুটি হয়েছে' });
  }
});

// Admin: Update / Delete member
app.put('/api/members/:id', requireSupabase, requireAdmin, async (req, res) => {
  const id = cleanText(req.params.id, 80);
  const b = req.body || {};
  const updates: Record<string, any> = {};

  if (b.name !== undefined) updates.name = cleanText(b.name, 120);
  if (b.age !== undefined) {
    const age = Number(b.age);
    if (!Number.isInteger(age) || age < 16 || age > 100) {
      res.status(400).json({ error: 'সঠিক বয়স দিন' });
      return;
    }
    updates.age = age;
  }
  if (b.profession !== undefined) updates.profession = cleanText(b.profession, 120);
  if (b.area !== undefined) updates.area = cleanText(b.area, 80);
  if (b.education !== undefined) updates.education = cleanText(b.education, 160) || null;
  if (b.phone !== undefined) updates.phone = cleanText(b.phone, 40) || null;
  if (b.email !== undefined) {
    const email = cleanText(b.email, 160);
    if (email && !isValidEmail(email)) {
      res.status(400).json({ error: 'সঠিক ইমেইল দিন' });
      return;
    }
    updates.email = email || null;
  }
  if (b.hobbies !== undefined) updates.hobbies = cleanText(b.hobbies, 240) || null;
  if (b.about !== undefined) updates.about = cleanText(b.about, 1200) || null;
  if (b.photoVisible !== undefined) updates.photo_visible = Boolean(b.photoVisible);
  if (b.photoUrl !== undefined) updates.photo_url = isSafeImageDataOrUrl(b.photoUrl);

  const { data, error } = await supabase!
    .from('members')
    .update(updates)
    .eq('id', id)
    .select()
    .single();

  if (error) {
    res.status(500).json({ error: 'সদস্য আপডেট করা যায়নি' });
    return;
  }
  res.json({ member: mapMemberRow(data, true) });
});

app.delete('/api/members/:id', requireSupabase, requireAdmin, async (req, res) => {
  const id = cleanText(req.params.id, 80);
  const { error } = await supabase!.from('members').delete().eq('id', id);
  if (error) {
    res.status(500).json({ error: 'সদস্য মুছে ফেলা যায়নি' });
    return;
  }
  // Remove member from any committee assignments
  const { data: committees } = await supabase!.from('committees').select('id, assignments');
  for (const c of committees || []) {
    if (Array.isArray(c.assignments) && c.assignments.some((a: any) => a.memberId === id)) {
      await supabase!
        .from('committees')
        .update({ assignments: c.assignments.filter((a: any) => a.memberId !== id) })
        .eq('id', c.id);
    }
  }
  res.json({ ok: true });
});

// Notices (Admin)
app.post('/api/notices', requireSupabase, requireAdmin, async (req, res) => {
  const b = req.body || {};
  const title = cleanText(b.title, 200);
  const date = cleanText(b.date, 20);
  if (!title || !date) {
    res.status(400).json({ error: 'শিরোনাম ও তারিখ আবশ্যক' });
    return;
  }
  const id = makeId('not');
  const { data, error } = await supabase!
    .from('notices')
    .insert({
      id,
      title,
      description: cleanText(b.description, 4000),
      date,
      time: cleanText(b.time, 60) || null,
      location: cleanText(b.location, 160) || null,
      pdf_name: cleanText(b.pdfName, 160) || null,
      pdf_data_url: isSafePdfDataUrl(b.pdfDataUrl),
    })
    .select()
    .single();
  if (error) {
    console.error('Notice insert error:', error.code, error.message);
    res.status(500).json({ error: 'নোটিশ যোগ করা যায়নি' });
    return;
  }
  await supabase!.from('notifications').insert({
    id: makeId('ntf'),
    title: 'নতুন নোটিশ প্রকাশিত হয়েছে',
    message: title,
    created_at: todayIso(),
    link: '/notices',
  });
  res.status(201).json({
    notice: {
      id: data.id,
      title: data.title,
      description: data.description,
      date: data.date,
      time: data.time || undefined,
      location: data.location || undefined,
      pdfName: data.pdf_name || undefined,
      pdfDataUrl: data.pdf_data_url || undefined,
    },
  });
});

// Public: On-demand notice PDF download (keeps /api/bootstrap tiny & fast)
app.get('/api/notices/:id/pdf', requireSupabase, async (req, res) => {
  const id = cleanText(req.params.id, 80);
  const { data, error } = await supabase!
    .from('notices')
    .select('title, pdf_name, pdf_data_url')
    .eq('id', id)
    .maybeSingle();
  if (error || !data || !data.pdf_data_url) {
    res.status(404).json({ error: 'PDF ফাইল পাওয়া যায়নি' });
    return;
  }
  const match = String(data.pdf_data_url).match(/^data:application\/pdf;base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) {
    res.status(404).json({ error: 'বৈধ PDF ফাইল পাওয়া যায়নি' });
    return;
  }
  const buf = Buffer.from(match[1], 'base64');
  const rawName = (data.pdf_name || `${data.title || 'notice'}.pdf`).replace(/[\r\n"]/g, '');
  const asciiFallback = rawName.replace(/[^\x20-\x7E]/g, '_') || 'notice.pdf';
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(rawName)}`,
  );
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send(buf);
});

app.delete('/api/notices/:id', requireSupabase, requireAdmin, async (req, res) => {
  const { error } = await supabase!.from('notices').delete().eq('id', cleanText(req.params.id, 80));
  if (error) {
    res.status(500).json({ error: 'নোটিশ মুছে ফেলা যায়নি' });
    return;
  }
  res.json({ ok: true });
});

// Events
app.post('/api/events', requireSupabase, requireAdmin, async (req, res) => {
  const b = req.body || {};
  const title = cleanText(b.title, 200);
  const date = cleanText(b.date, 20);
  if (!title || !date) {
    res.status(400).json({ error: 'ইভেন্টের নাম ও তারিখ আবশ্যক' });
    return;
  }
  const id = makeId('evt');
  const location = cleanText(b.location, 200) || 'ঢাকা';
  const { data, error } = await supabase!
    .from('events')
    .insert({
      id,
      title,
      description: cleanText(b.description, 3000),
      date,
      time: cleanText(b.time, 80) || 'বিকাল ৪:০০ মিনিট',
      location,
      image_url: isSafeImageDataOrUrl(b.imageUrl),
      rsvp_count: 1,
    })
    .select()
    .single();
  if (error) {
    res.status(500).json({ error: 'ইভেন্ট যোগ করা যায়নি' });
    return;
  }
  await supabase!.from('notifications').insert({
    id: makeId('ntf'),
    title: 'নতুন ইভেন্ট ঘোষণা',
    message: `${title} — ${location}`,
    created_at: todayIso(),
    link: '/events',
  });
  res.status(201).json({
    event: {
      id: data.id,
      title: data.title,
      description: data.description,
      date: data.date,
      time: data.time,
      location: data.location,
      imageUrl: data.image_url || undefined,
      rsvpCount: data.rsvp_count,
    },
  });
});

app.delete('/api/events/:id', requireSupabase, requireAdmin, async (req, res) => {
  const { error } = await supabase!.from('events').delete().eq('id', cleanText(req.params.id, 80));
  if (error) {
    res.status(500).json({ error: 'ইভেন্ট মুছে ফেলা যায়নি' });
    return;
  }
  res.json({ ok: true });
});

app.post('/api/events/:id/rsvp', requireSupabase, rateLimit('rsvp', 40, 60_000), async (req, res) => {
  const id = cleanText(req.params.id, 80);
  const delta = req.body?.delta === -1 ? -1 : 1;
  const { data: existing, error: fetchErr } = await supabase!
    .from('events')
    .select('rsvp_count')
    .eq('id', id)
    .maybeSingle();
  if (fetchErr || !existing) {
    res.status(404).json({ error: 'ইভেন্ট পাওয়া যায়নি' });
    return;
  }
  const nextCount = Math.max(0, (Number(existing.rsvp_count) || 0) + delta);
  const { error } = await supabase!.from('events').update({ rsvp_count: nextCount }).eq('id', id);
  if (error) {
    res.status(500).json({ error: 'আপডেট ব্যর্থ হয়েছে' });
    return;
  }
  res.json({ rsvpCount: nextCount });
});

// Committees (Admin)
app.post('/api/committees', requireSupabase, requireAdmin, async (req, res) => {
  const b = req.body || {};
  const name = cleanText(b.name, 160);
  if (!name) {
    res.status(400).json({ error: 'কমিটির নাম আবশ্যক' });
    return;
  }
  const id = makeId('com');
  const { data, error } = await supabase!
    .from('committees')
    .insert({
      id,
      name,
      description: cleanText(b.description, 1200),
      term: cleanText(b.term, 60) || null,
      assignments: [],
    })
    .select()
    .single();
  if (error) {
    res.status(500).json({ error: 'কমিটি যোগ করা যায়নি' });
    return;
  }
  res.status(201).json({
    committee: {
      id: data.id,
      name: data.name,
      description: data.description,
      term: data.term || undefined,
      assignments: [],
    },
  });
});

app.delete('/api/committees/:id', requireSupabase, requireAdmin, async (req, res) => {
  const { error } = await supabase!
    .from('committees')
    .delete()
    .eq('id', cleanText(req.params.id, 80));
  if (error) {
    res.status(500).json({ error: 'কমিটি মুছে ফেলা যায়নি' });
    return;
  }
  res.json({ ok: true });
});

app.post('/api/committees/:id/members', requireSupabase, requireAdmin, async (req, res) => {
  const committeeId = cleanText(req.params.id, 80);
  const memberId = cleanText(req.body?.memberId, 80);
  const role = cleanText(req.body?.role, 80) || 'সদস্য';
  if (!memberId) {
    res.status(400).json({ error: 'সদস্য নির্বাচন করুন' });
    return;
  }
  const { data: com, error: getErr } = await supabase!
    .from('committees')
    .select('assignments')
    .eq('id', committeeId)
    .maybeSingle();
  if (getErr || !com) {
    res.status(404).json({ error: 'কমিটি পাওয়া যায়নি' });
    return;
  }
  const current = Array.isArray(com.assignments) ? com.assignments : [];
  const existsIdx = current.findIndex((a: any) => a.memberId === memberId);
  const next =
    existsIdx >= 0
      ? current.map((a: any, i: number) => (i === existsIdx ? { memberId, role } : a))
      : [...current, { memberId, role }];
  const { error } = await supabase!
    .from('committees')
    .update({ assignments: next })
    .eq('id', committeeId);
  if (error) {
    res.status(500).json({ error: 'সদস্য যুক্ত করা যায়নি' });
    return;
  }
  res.json({ assignments: next });
});

app.post('/api/committees/:id/members/bulk', requireSupabase, requireAdmin, async (req, res) => {
  const committeeId = cleanText(req.params.id, 80);
  const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
  const items = rawItems
    .slice(0, 500)
    .map((item: any) => ({
      memberId: cleanText(item?.memberId, 80),
      role: cleanText(item?.role, 80) || 'সদস্য',
    }))
    .filter((item: { memberId: string }) => item.memberId.length > 0);

  if (items.length === 0) {
    res.status(400).json({ error: 'কমপক্ষে একজন সদস্য নির্বাচন করুন' });
    return;
  }
  const { data: com, error: getErr } = await supabase!
    .from('committees')
    .select('assignments')
    .eq('id', committeeId)
    .maybeSingle();
  if (getErr || !com) {
    res.status(404).json({ error: 'কমিটি পাওয়া যায়নি' });
    return;
  }
  const current = Array.isArray(com.assignments) ? [...com.assignments] : [];
  const indexById = new Map<string, number>();
  current.forEach((a: any, idx: number) => {
    if (a?.memberId) indexById.set(a.memberId, idx);
  });
  for (const item of items) {
    const existingIdx = indexById.get(item.memberId);
    if (existingIdx !== undefined) {
      current[existingIdx] = item;
    } else {
      indexById.set(item.memberId, current.length);
      current.push(item);
    }
  }
  const { error } = await supabase!
    .from('committees')
    .update({ assignments: current })
    .eq('id', committeeId);
  if (error) {
    res.status(500).json({ error: 'সদস্যদের যুক্ত করা যায়নি' });
    return;
  }
  res.json({ assignments: current });
});

app.post('/api/committees/:id/members/bulk-remove', requireSupabase, requireAdmin, async (req, res) => {
  const committeeId = cleanText(req.params.id, 80);
  const rawIds = Array.isArray(req.body?.memberIds) ? req.body.memberIds : [];
  const removeSet = new Set(
    rawIds.slice(0, 500).map((id: any) => cleanText(id, 80)).filter(Boolean),
  );
  if (removeSet.size === 0) {
    res.status(400).json({ error: 'কমপক্ষে একজন সদস্য নির্বাচন করুন' });
    return;
  }
  const { data: com, error: getErr } = await supabase!
    .from('committees')
    .select('assignments')
    .eq('id', committeeId)
    .maybeSingle();
  if (getErr || !com) {
    res.status(404).json({ error: 'কমিটি পাওয়া যায়নি' });
    return;
  }
  const next = (Array.isArray(com.assignments) ? com.assignments : []).filter(
    (a: any) => !removeSet.has(a?.memberId),
  );
  const { error } = await supabase!
    .from('committees')
    .update({ assignments: next })
    .eq('id', committeeId);
  if (error) {
    res.status(500).json({ error: 'সদস্যদের অপসারণ করা যায়নি' });
    return;
  }
  res.json({ assignments: next });
});

app.delete('/api/committees/:id/members/:memberId', requireSupabase, requireAdmin, async (req, res) => {
  const committeeId = cleanText(req.params.id, 80);
  const memberId = cleanText(req.params.memberId, 80);
  const { data: com } = await supabase!
    .from('committees')
    .select('assignments')
    .eq('id', committeeId)
    .maybeSingle();
  if (!com) {
    res.status(404).json({ error: 'কমিটি পাওয়া যায়নি' });
    return;
  }
  const next = (Array.isArray(com.assignments) ? com.assignments : []).filter(
    (a: any) => a.memberId !== memberId,
  );
  const { error } = await supabase!
    .from('committees')
    .update({ assignments: next })
    .eq('id', committeeId);
  if (error) {
    res.status(500).json({ error: 'সদস্যকে কমিটি থেকে সরানো যায়নি' });
    return;
  }
  res.json({ assignments: next });
});

// Notifications (Admin)
app.post('/api/notifications', requireSupabase, requireAdmin, async (req, res) => {
  const title = cleanText(req.body?.title, 180);
  const message = cleanText(req.body?.message, 1000);
  const link = cleanText(req.body?.link, 120);
  if (!title || !message) {
    res.status(400).json({ error: 'সকল ক্ষেত্র পূরণ করুন' });
    return;
  }
  const id = makeId('ntf');
  const createdAt = todayIso();
  const { error } = await supabase!.from('notifications').insert({
    id,
    title,
    message,
    created_at: createdAt,
    link: link.startsWith('/') ? link : null,
  });
  if (error) {
    res.status(500).json({ error: 'বিজ্ঞপ্তি পাঠানো যায়নি' });
    return;
  }
  res.status(201).json({
    notification: { id, title, message, createdAt, read: false, link: link || undefined },
  });
});

app.delete('/api/notifications/:id', requireSupabase, requireAdmin, async (req, res) => {
  const { error } = await supabase!
    .from('notifications')
    .delete()
    .eq('id', cleanText(req.params.id, 80));
  if (error) {
    res.status(500).json({ error: 'বিজ্ঞপ্তি মুছে ফেলা যায়নি' });
    return;
  }
  res.json({ ok: true });
});

// Payments (Admin)
app.put('/api/payments/:id', requireSupabase, requireAdmin, async (req, res) => {
  const id = cleanText(req.params.id, 20);
  if (!['bkash', 'nagad', 'rocket'].includes(id)) {
    res.status(400).json({ error: 'অবৈধ পেমেন্ট পদ্ধতি' });
    return;
  }
  const type = req.body?.type === 'এজেন্ট' ? 'এজেন্ট' : 'ব্যক্তিগত';
  const number = cleanText(req.body?.number, 32);
  const label = cleanText(req.body?.label, 40) || id;
  const accentHex = /^#[0-9A-Fa-f]{6}$/.test(String(req.body?.accentHex || ''))
    ? req.body.accentHex
    : '#1D4ED8';

  const { error } = await supabase!
    .from('payments')
    .upsert({ id, label, number, type, accent_hex: accentHex });
  if (error) {
    res.status(500).json({ error: 'পেমেন্ট তথ্য সংরক্ষণ ব্যর্থ' });
    return;
  }
  res.json({ ok: true });
});

// Site Settings (Admin)
app.put('/api/settings', requireSupabase, requireAdmin, async (req, res) => {
  const b = req.body || {};
  const updates: Record<string, any> = { id: 1 };
  if (b.logoUrl !== undefined) updates.logo_url = isSafeImageDataOrUrl(b.logoUrl);
  if (b.appDownloadUrl !== undefined) {
    const url = cleanText(b.appDownloadUrl, 400);
    if (!isSafeHttpUrl(url)) {
      res.status(400).json({ error: 'অবৈধ অ্যাপ ডাউনলোড লিংক' });
      return;
    }
    updates.app_download_url = url;
  }
  if (b.facebookUrl !== undefined) {
    const url = cleanText(b.facebookUrl, 400);
    if (!isSafeHttpUrl(url)) {
      res.status(400).json({ error: 'অবৈধ ফেসবুক লিংক' });
      return;
    }
    updates.facebook_url = url;
  }
  if (b.designerCredit !== undefined) {
    updates.designer_credit = cleanText(b.designerCredit, 120);
  }
  const { error } = await supabase!.from('site_settings').upsert(updates);
  if (error) {
    res.status(500).json({ error: 'সেটিংস সংরক্ষণ ব্যর্থ' });
    return;
  }
  res.json({ ok: true });
});

// Public Contact Messages
app.post('/api/contact', requireSupabase, rateLimit('contact', 10, 60_000), async (req, res) => {
  const name = cleanText(req.body?.name, 120);
  const email = cleanText(req.body?.email, 160);
  const message = cleanText(req.body?.message, 2500);
  if (!name || !email || !message || !isValidEmail(email)) {
    res.status(400).json({ error: 'অনুগ্রহ করে সঠিক নাম, ইমেইল ও বার্তা দিন' });
    return;
  }
  const { error } = await supabase!.from('contact_messages').insert({
    id: makeId('msg'),
    name,
    email,
    message,
    created_at: todayIso(),
  });
  if (error) {
    res.status(500).json({ error: 'বার্তা পাঠানো যায়নি' });
    return;
  }
  res.status(201).json({ ok: true });
});

app.delete('/api/contact/:id', requireSupabase, requireAdmin, async (req, res) => {
  const { error } = await supabase!
    .from('contact_messages')
    .delete()
    .eq('id', cleanText(req.params.id, 80));
  if (error) {
    res.status(500).json({ error: 'বার্তা মুছে ফেলা যায়নি' });
    return;
  }
  res.json({ ok: true });
});

// Admin Auth Routes (scrypt + HMAC HttpOnly cookie + Bearer token)
app.post('/api/admin/bootstrap', requireSupabase, rateLimit('auth', 10, 60_000), async (req, res) => {
  if (ENV_ADMIN_PASSWORD) {
    res.status(403).json({ error: 'এডমিন পাসওয়ার্ড ইতিমধ্যে সার্ভার থেকে নির্ধারিত আছে' });
    return;
  }
  const { count } = await supabase!.from('admins').select('id', { count: 'exact', head: true });
  if ((count ?? 0) > 0) {
    res.status(403).json({ error: 'প্রথম এডমিন ইতিমধ্যে তৈরি হয়ে গেছে। লগইন করুন।' });
    return;
  }
  const username = cleanText(req.body?.username, 60);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!username || password.length < 4) {
    res.status(400).json({ error: 'ইউজারনেম এবং কমপক্ষে ৪ অক্ষরের পাসওয়ার্ড প্রয়োজন' });
    return;
  }
  const { error } = await supabase!.from('admins').insert({
    id: makeId('adm'),
    username,
    password_hash: hashPasswordScrypt(password),
    created_at: todayIso(),
  });
  if (error) {
    res.status(409).json({ error: 'এডমিন তৈরি করা যায়নি' });
    return;
  }
  const token = signSessionToken(username);
  setSessionCookie(req, res, token);
  res.status(201).json({ token, username });
});

app.post('/api/admin/login', requireSupabase, rateLimit('auth', 15, 60_000), async (req, res) => {
  const username = cleanText(req.body?.username, 60);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!username || !password) {
    res.status(400).json({ error: 'অনুগ্রহ করে সকল ক্ষেত্র পূরণ করুন' });
    return;
  }

  // Env override check
  if (ENV_ADMIN_PASSWORD && verifyConstantTime(password, ENV_ADMIN_PASSWORD)) {
    const token = signSessionToken(username);
    setSessionCookie(req, res, token);
    res.json({ token, username });
    return;
  }

  const { data: rows } = await supabase!.from('admins').select('username, password_hash');
  const target = (rows || []).find(
    (r) => String(r.username).toLowerCase() === username.toLowerCase(),
  );
  if (!target || !verifyPasswordScrypt(password, target.password_hash)) {
    res.status(401).json({ error: 'ব্যবহারকারীর নাম বা পাসওয়ার্ড ভুল' });
    return;
  }
  const token = signSessionToken(target.username);
  setSessionCookie(req, res, token);
  res.json({ token, username: target.username });
});

app.post('/api/admin/logout', (req, res) => {
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.post('/api/admin/password', requireSupabase, requireAdmin, async (req, res) => {
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (!currentPassword || newPassword.length < 4) {
    res.status(400).json({ error: 'নতুন পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে' });
    return;
  }
  const adminUser = res.locals.adminUser as string;
  const { data: row } = await supabase!
    .from('admins')
    .select('id, password_hash')
    .eq('username', adminUser)
    .maybeSingle();
  if (!row) {
    if (ENV_ADMIN_PASSWORD) {
      res.status(400).json({
        error: 'এই পাসওয়ার্ডটি সার্ভারের ADMIN_PASSWORD থেকে আসছে — নতুন ডাটাবেস এডমিন তৈরি করুন অথবা ভার্সেল থেকে পরিবর্তন করুন',
      });
      return;
    }
    res.status(400).json({ error: 'এডমিন অ্যাকাউন্ট পাওয়া যায়নি' });
    return;
  }
  if (!verifyPasswordScrypt(currentPassword, row.password_hash)) {
    res.status(400).json({ error: 'বর্তমান পাসওয়ার্ড ভুল' });
    return;
  }
  const { error } = await supabase!
    .from('admins')
    .update({ password_hash: hashPasswordScrypt(newPassword) })
    .eq('id', row.id);
  if (error) {
    res.status(500).json({ error: 'পাসওয়ার্ড পরিবর্তন করা যায়নি' });
    return;
  }
  res.json({ ok: true });
});

app.post('/api/admin/accounts', requireSupabase, requireAdmin, async (req, res) => {
  const username = cleanText(req.body?.username, 60);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!username || password.length < 4) {
    res.status(400).json({ error: 'ইউজারনেম এবং পাসওয়ার্ড প্রয়োজন' });
    return;
  }
  const { data: existing } = await supabase!.from('admins').select('username');
  if ((existing || []).some((r) => String(r.username).toLowerCase() === username.toLowerCase())) {
    res.status(409).json({ error: 'এই ইউজারনেম ইতিমধ্যে বিদ্যমান' });
    return;
  }
  const { error } = await supabase!.from('admins').insert({
    id: makeId('adm'),
    username,
    password_hash: hashPasswordScrypt(password),
    created_at: todayIso(),
  });
  if (error) {
    res.status(500).json({ error: 'এডমিন যোগ করা যায়নি' });
    return;
  }
  res.status(201).json({ ok: true });
});

// Admin: Bulk import JSON backup into Supabase
app.post('/api/admin/import', requireSupabase, requireAdmin, async (req, res) => {
  const b = req.body || {};
  if (!Array.isArray(b.members)) {
    res.status(400).json({ error: 'সঠিক ব্যাকআপ ফাইল নয়' });
    return;
  }
  try {
    const memberRows = b.members.slice(0, 2000).map((m: any, i: number) => ({
      id: cleanText(m.id, 80) || makeId(`imp${i}`),
      member_no: cleanText(m.memberNo, 40) || `CKS-${200 + i}`,
      name: cleanText(m.name, 120) || 'নাম নেই',
      age: Math.min(100, Math.max(16, Number(m.age) || 24)),
      profession: cleanText(m.profession, 120) || 'অনির্ধারিত',
      area: cleanText(m.area, 80) || 'ঢাকা',
      education: cleanText(m.education, 160) || null,
      phone: cleanText(m.phone, 40) || null,
      email: cleanText(m.email, 160) || null,
      hobbies: cleanText(m.hobbies, 240) || null,
      about: cleanText(m.about, 1200) || null,
      photo_url: isSafeImageDataOrUrl(m.photoUrl),
      photo_visible: m.photoVisible !== false,
      joined_at: cleanText(m.joinedAt, 20) || todayIso(),
    }));
    if (memberRows.length > 0) {
      await supabase!.from('members').upsert(memberRows);
    }
    if (Array.isArray(b.committees) && b.committees.length > 0) {
      await supabase!.from('committees').upsert(
        b.committees.slice(0, 100).map((c: any) => ({
          id: cleanText(c.id, 80) || makeId('com'),
          name: cleanText(c.name, 160) || 'কমিটি',
          description: cleanText(c.description, 1200),
          term: cleanText(c.term, 60) || null,
          assignments: Array.isArray(c.assignments) ? c.assignments : [],
        })),
      );
    }
    if (Array.isArray(b.events) && b.events.length > 0) {
      await supabase!.from('events').upsert(
        b.events.slice(0, 200).map((e: any) => ({
          id: cleanText(e.id, 80) || makeId('evt'),
          title: cleanText(e.title, 200) || 'ইভেন্ট',
          description: cleanText(e.description, 3000),
          date: cleanText(e.date, 20) || todayIso(),
          time: cleanText(e.time, 80),
          location: cleanText(e.location, 200),
          image_url: isSafeImageDataOrUrl(e.imageUrl),
          rsvp_count: Math.max(0, Number(e.rsvpCount) || 0),
        })),
      );
    }
    if (Array.isArray(b.notices) && b.notices.length > 0) {
      await supabase!.from('notices').upsert(
        b.notices.slice(0, 300).map((n: any) => ({
          id: cleanText(n.id, 80) || makeId('not'),
          title: cleanText(n.title, 200) || 'নোটিশ',
          description: cleanText(n.description, 4000),
          date: cleanText(n.date, 20) || todayIso(),
          time: cleanText(n.time, 60) || null,
          location: cleanText(n.location, 160) || null,
          pdf_name: cleanText(n.pdfName, 160) || null,
          pdf_data_url: isSafePdfDataUrl(n.pdfDataUrl),
        })),
      );
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('Import error:', err);
    res.status(500).json({ error: 'ব্যাকআপ ইমপোর্ট ব্যর্থ হয়েছে' });
  }
});

// Digital ID Card: CORS-safe image proxy + Gemini smart face crop
function isBlockedHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (
    h === 'localhost' ||
    h === '::1' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h.startsWith('127.') ||
    h.startsWith('10.') ||
    h.startsWith('192.168.') ||
    h.startsWith('169.254.') ||
    h === '0.0.0.0'
  ) {
    return true;
  }
  const m172 = h.match(/^172\.(\d+)\./);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

app.post('/api/id-card/smart-crop', rateLimit('idcrop', 30, 60_000), async (req, res) => {
  const rawPhotoUrl = typeof req.body?.photoUrl === 'string' ? req.body.photoUrl.trim() : '';
  const rawDataUrl = typeof req.body?.photoDataUrl === 'string' ? req.body.photoDataUrl.trim() : '';

  let mimeType = '';
  let base64Data = '';

  if (rawDataUrl) {
    const match = rawDataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/i);
    if (!match || rawDataUrl.length > 8_000_000) {
      res.status(400).json({ error: 'ছবির ফরম্যাট সঠিক নয় বা ফাইলটি অনেক বড়' });
      return;
    }
    mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
    base64Data = match[2];
  } else if (rawPhotoUrl) {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawPhotoUrl);
    } catch {
      res.status(400).json({ error: 'ছবির লিংকটি সঠিক নয়' });
      return;
    }
    if ((parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') || isBlockedHost(parsedUrl.hostname)) {
      res.status(400).json({ error: 'অননুমোদিত ছবির লিংক' });
      return;
    }
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12_000);
      const imgRes = await fetch(parsedUrl.toString(), {
        signal: controller.signal,
        headers: { Accept: 'image/*' },
      });
      clearTimeout(timer);
      if (!imgRes.ok) {
        res.status(422).json({ error: 'সদস্যের ছবিটি লোড করা যায়নি' });
        return;
      }
      const ct = (imgRes.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!ct.startsWith('image/')) {
        res.status(422).json({ error: 'লিংকটি কোনো বৈধ ছবি নয়' });
        return;
      }
      const arrayBuf = await imgRes.arrayBuffer();
      if (arrayBuf.byteLength > 8 * 1024 * 1024) {
        res.status(413).json({ error: 'ছবির আকার ৮ এমবি-র বেশি' });
        return;
      }
      mimeType = ct === 'image/jpg' ? 'image/jpeg' : ct;
      base64Data = Buffer.from(arrayBuf).toString('base64');
    } catch {
      res.status(422).json({ error: 'সদস্যের ছবিটি ডাউনলোড করতে সময় শেষ হয়েছে বা ত্রুটি হয়েছে' });
      return;
    }
  } else {
    res.status(400).json({ error: 'কোনো ছবি পাওয়া যায়নি' });
    return;
  }

  const imageDataUrl = `data:${mimeType};base64,${base64Data}`;
  const ai = getGeminiClient();
  if (!ai) {
    res.json({
      imageDataUrl,
      usedGemini: false,
      crop: null,
      geminiError: 'সার্ভারে GEMINI_API_KEY যুক্ত নেই — সাধারণ ক্রপ ব্যবহার করা হয়েছে',
    });
    return;
  }

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType,
              data: base64Data,
            },
          },
          {
            text:
              'Locate the main person in this photo for a circular digital ID card portrait frame. ' +
              'Return normalized 0-1000 coordinates for the ideal square crop that centers the person face nicely inside a circle, ' +
              'keeping the full head (with comfortable headroom above the hair) and upper shoulders/chest visible. ' +
              'cx is horizontal center (0=left, 1000=right), cy is vertical center (0=top, 1000=bottom), ' +
              'and cropScale is the square crop side length relative to the shorter side of the image (250 to 1000; smaller zooms closer to the face).',
          },
        ],
      },
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            faceDetected: { type: Type.BOOLEAN },
            cx: { type: Type.NUMBER, description: 'Horizontal center 0-1000' },
            cy: { type: Type.NUMBER, description: 'Vertical center 0-1000' },
            cropScale: {
              type: Type.NUMBER,
              description: 'Square side length relative to min(width, height), 250-1000',
            },
          },
          required: ['faceDetected', 'cx', 'cy', 'cropScale'],
        },
      },
    });

    const rawText = (response.text ?? '').trim();
    const parsed = JSON.parse(rawText) as {
      faceDetected?: boolean;
      cx?: number;
      cy?: number;
      cropScale?: number;
    };
    const cx = Math.min(950, Math.max(50, Number(parsed.cx) || 500));
    const cy = Math.min(950, Math.max(50, Number(parsed.cy) || 350));
    const cropScale = Math.min(1000, Math.max(250, Number(parsed.cropScale) || 800));

    res.json({
      imageDataUrl,
      usedGemini: true,
      crop: {
        faceDetected: Boolean(parsed.faceDetected),
        cx,
        cy,
        cropScale,
      },
    });
  } catch (err: any) {
    console.error('Gemini smart-crop error:', err?.message || err);
    res.json({
      imageDataUrl,
      usedGemini: false,
      crop: null,
      geminiError: 'Gemini অটো-ক্রপ এই মুহূর্তে করা যায়নি — ম্যানুয়ালি অ্যাডজাস্ট করে ডাউনলোড করুন',
    });
  }
});

// Start Vite dev middleware or serve static production build
async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*path}', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

if (!process.env.VERCEL) {
  startServer();
}

export default app;
