import './server/fontSetup.ts';
import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  createD1SupabaseAdapter,
  createFailoverD1SupabaseAdapter,
  type D1DualSyncResult,
  type D1FailoverStatus,
} from './d1Adapter.ts';
import * as webPush from 'web-push';
import nodemailer from 'nodemailer';
import sharp from 'sharp';
import { WebSocketServer, type WebSocket } from 'ws';
import { renderMemberCertificatePng } from './server/certificateRenderer.ts';
import { BD_DIVISIONS, formatLocationArea, parseMemberLocation } from './src/data/bdLocations.ts';
import {
  type BootstrapDeltaResponse,
  type CollectionDelta,
  type SyncEntityCollection,
  hashCommittee,
  hashContactMessages,
  hashEvent,
  hashMember,
  hashNews,
  hashNotice,
  hashNotification,
  hashPayments,
  hashPoll,
  hashSettings,
  hashesMatch,
  splitSyncHash,
} from './src/utils/syncHash.ts';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const SUPABASE_URL = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
const SUPABASE_SERVICE_ROLE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const CLOUDFLARE_ACCOUNT_ID = (process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
const CLOUDFLARE_D1_DATABASE_ID = (process.env.CLOUDFLARE_D1_DATABASE_ID || '').trim();
const CLOUDFLARE_API_TOKEN = (process.env.CLOUDFLARE_API_TOKEN || '').trim();
const HAS_CLOUDFLARE_D1 = Boolean(
  CLOUDFLARE_ACCOUNT_ID && CLOUDFLARE_D1_DATABASE_ID && CLOUDFLARE_API_TOKEN,
);
const CLOUDFLARE_BACKUP_ACCOUNT_ID = (process.env.CLOUDFLARE_BACKUP_ACCOUNT_ID || '').trim();
const CLOUDFLARE_BACKUP_D1_DATABASE_ID = (
  process.env.CLOUDFLARE_BACKUP_D1_DATABASE_ID || ''
).trim();
const CLOUDFLARE_BACKUP_API_TOKEN = (process.env.CLOUDFLARE_BACKUP_API_TOKEN || '').trim();
const HAS_CLOUDFLARE_D1_BACKUP = Boolean(
  CLOUDFLARE_BACKUP_ACCOUNT_ID &&
    CLOUDFLARE_BACKUP_D1_DATABASE_ID &&
    CLOUDFLARE_BACKUP_API_TOKEN,
);
const CLOUDFLARE_BACKUP2_ACCOUNT_ID = (process.env.CLOUDFLARE_BACKUP2_ACCOUNT_ID || '').trim();
const CLOUDFLARE_BACKUP2_D1_DATABASE_ID = (
  process.env.CLOUDFLARE_BACKUP2_D1_DATABASE_ID || ''
).trim();
const CLOUDFLARE_BACKUP2_API_TOKEN = (process.env.CLOUDFLARE_BACKUP2_API_TOKEN || '').trim();
const HAS_CLOUDFLARE_D1_BACKUP2 = Boolean(
  CLOUDFLARE_BACKUP2_ACCOUNT_ID &&
    CLOUDFLARE_BACKUP2_D1_DATABASE_ID &&
    CLOUDFLARE_BACKUP2_API_TOKEN,
);
const DB_PROVIDER: 'd1' | 'supabase' | 'none' = HAS_CLOUDFLARE_D1
  ? 'd1'
  : SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
    ? 'supabase'
    : 'none';
const ENV_ADMIN_PASSWORD = (process.env.ADMIN_PASSWORD || '').trim();
// Keep session tokens valid across Vercel serverless cold starts/instances
const SESSION_SEED = SUPABASE_SERVICE_ROLE_KEY || CLOUDFLARE_API_TOKEN;
const SESSION_SECRET =
  (process.env.SESSION_SECRET || '').trim() ||
  (SESSION_SEED
    ? crypto
        .createHmac('sha256', SESSION_SEED)
        .update('cksb-admin-session-v1')
        .digest('hex')
    : crypto.randomBytes(32).toString('hex'));
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const SESSION_COOKIE_NAME = 'cksb_admin_session';

const d1FailoverController =
  DB_PROVIDER === 'd1' && HAS_CLOUDFLARE_D1_BACKUP
    ? createFailoverD1SupabaseAdapter(
        {
          accountId: CLOUDFLARE_ACCOUNT_ID,
          databaseId: CLOUDFLARE_D1_DATABASE_ID,
          apiToken: CLOUDFLARE_API_TOKEN,
          timeoutMs: 15_000,
        },
        {
          accountId: CLOUDFLARE_BACKUP_ACCOUNT_ID,
          databaseId: CLOUDFLARE_BACKUP_D1_DATABASE_ID,
          apiToken: CLOUDFLARE_BACKUP_API_TOKEN,
          timeoutMs: 15_000,
        },
        HAS_CLOUDFLARE_D1_BACKUP2
          ? {
              accountId: CLOUDFLARE_BACKUP2_ACCOUNT_ID,
              databaseId: CLOUDFLARE_BACKUP2_D1_DATABASE_ID,
              apiToken: CLOUDFLARE_BACKUP2_API_TOKEN,
              timeoutMs: 15_000,
            }
          : undefined,
      )
    : null;

const getD1FailoverStatus = (): D1FailoverStatus =>
  d1FailoverController
    ? d1FailoverController.getStatus()
    : {
        hasBackup: false,
        hasBackup2: false,
        activeSource: 'primary',
        primaryQuotaBlocked: false,
        backupQuotaBlocked: false,
        backup2QuotaBlocked: false,
        backupSchemaReady: false,
        backup2SchemaReady: false,
        lastFailoverAt: null,
        lastFailoverReason: null,
      };

let lastDualMemberCounts: {
  primaryMembers: number | null;
  backupMembers: number | null;
  backup2Members?: number | null;
} | null = null;
let lastDualSyncAt: string | null = null;
let lastDualSyncResult: D1DualSyncResult | null = null;
let dualSyncInProgress = false;
const AUTO_D1_SYNC_INTERVAL_MS = 60 * 60 * 1000; // 1 hour
const CRON_SECRET = (process.env.CRON_SECRET || '').trim();
let lastAutoD1SyncAttemptMs = Date.now();

function maybeRunHourlyD1AutoSync() {
  if (!d1FailoverController || dualSyncInProgress) return;
  const now = Date.now();
  if (now - lastAutoD1SyncAttemptMs < AUTO_D1_SYNC_INTERVAL_MS) return;
  const st = getD1FailoverStatus();
  if (st.primaryQuotaBlocked && st.backupQuotaBlocked) return;
  lastAutoD1SyncAttemptMs = now;
  void runDualD1Sync({ dryRun: false })
    .then((res) => {
      if (res.ok) {
        invalidateBootstrapCache();
        console.log(
          `Hourly D1 auto-sync complete — primary: ${res.primaryMembersAfter}, backup1: ${res.backupMembersAfter}${res.backup2MembersAfter !== undefined && res.backup2MembersAfter !== null ? `, backup2: ${res.backup2MembersAfter}` : ''}`,
        );
      } else {
        console.warn('Hourly D1 auto-sync skipped/failed:', res.error || 'unknown');
      }
    })
    .catch(() => undefined);
}

async function runDualD1Sync(opts?: { dryRun?: boolean }): Promise<D1DualSyncResult> {
  if (!d1FailoverController) {
    return {
      ok: false,
      winner: 'primary',
      dryRun: Boolean(opts?.dryRun),
      primaryMembersBefore: 0,
      backupMembersBefore: 0,
      primaryMembersAfter: 0,
      backupMembersAfter: 0,
      tables: [],
      error: 'ব্যাকাপ Cloudflare D1 কনফিগার করা হয়নি।',
    };
  }
  if (dualSyncInProgress) {
    return {
      ok: false,
      winner: 'primary',
      dryRun: Boolean(opts?.dryRun),
      primaryMembersBefore: lastDualMemberCounts?.primaryMembers ?? 0,
      backupMembersBefore: lastDualMemberCounts?.backupMembers ?? 0,
      primaryMembersAfter: lastDualMemberCounts?.primaryMembers ?? 0,
      backupMembersAfter: lastDualMemberCounts?.backupMembers ?? 0,
      tables: [],
      error: 'ইতিমধ্যেই একটি সিঙ্ক চলছে। অনুগ্রহ করে কয়েক সেকেন্ড পর আবার চেষ্টা করুন।',
    };
  }
  dualSyncInProgress = true;
  try {
    const result = await d1FailoverController.syncBothDatabases({
      dryRun: Boolean(opts?.dryRun),
    });
    lastDualSyncAt = new Date().toISOString();
    lastDualSyncResult = result;
    if (result.ok) {
      lastDualMemberCounts = {
        primaryMembers: result.primaryMembersAfter,
        backupMembers: result.backupMembersAfter,
        ...(result.backup2MembersAfter !== undefined
          ? { backup2Members: result.backup2MembersAfter }
          : {}),
      };
    }
    return result;
  } finally {
    dualSyncInProgress = false;
  }
}

const supabase: SupabaseClient | null =
  d1FailoverController
    ? d1FailoverController.client
    : DB_PROVIDER === 'd1'
      ? createD1SupabaseAdapter({
          accountId: CLOUDFLARE_ACCOUNT_ID,
          databaseId: CLOUDFLARE_D1_DATABASE_ID,
          apiToken: CLOUDFLARE_API_TOKEN,
          timeoutMs: 15_000,
        })
      : DB_PROVIDER === 'supabase'
        ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
            auth: { persistSession: false, autoRefreshToken: false },
          })
        : null;

if (DB_PROVIDER === 'd1' && HAS_CLOUDFLARE_D1_BACKUP && HAS_CLOUDFLARE_D1_BACKUP2) {
  console.log('Database provider: Cloudflare D1 (Primary + Backup 1 + Backup 2 Failover)');
} else if (DB_PROVIDER === 'd1' && HAS_CLOUDFLARE_D1_BACKUP) {
  console.log('Database provider: Cloudflare D1 (Primary + Automatic Backup Failover)');
} else if (DB_PROVIDER === 'd1') {
  console.log('Database provider: Cloudflare D1');
} else if (DB_PROVIDER === 'supabase') {
  console.log('Database provider: Supabase');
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

type StaffRole = 'admin' | 'moderator';

interface StaffSession {
  username: string;
  role: StaffRole;
  division?: string | null;
}

const SEVEN_DAYS_MS = 1000 * 60 * 60 * 24 * 7;

const CENTRAL_COMMITTEE_ID = 'com_mxdfuy4i_464a78d3';

function normalizeDivisionName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .trim()
    .replace(/\s*বিভাগ\s*$/u, '')
    .replace(/\s*division\s*$/i, '')
    .trim();
  if (!cleaned) return null;
  const exact = BD_DIVISIONS.find((d) => d.name === cleaned);
  if (exact) return exact.name;
  const parsed = parseMemberLocation(cleaned);
  return parsed.division || null;
}

function detectDivisionFromMemberArea(area: unknown): string | null {
  if (typeof area !== 'string' || !area.trim()) return null;
  return parseMemberLocation(area.trim()).division || null;
}

function detectDivisionFromCommittee(com: {
  id?: string;
  name?: string | null;
  description?: string | null;
}): string | null {
  if (com.id && com.id === CENTRAL_COMMITTEE_ID) return null;
  const fromName = com.name ? parseMemberLocation(String(com.name)).division : undefined;
  if (fromName) return fromName;
  const fromDesc = com.description ? parseMemberLocation(String(com.description)).division : undefined;
  return fromDesc || null;
}

function signSessionToken(
  username: string,
  role: StaffRole = 'admin',
  division?: string | null,
): string {
  const normDiv = role === 'moderator' ? normalizeDivisionName(division) : null;
  const payload = Buffer.from(
    JSON.stringify({
      sub: username,
      role,
      ...(normDiv ? { div: normDiv } : {}),
      exp: Date.now() + SESSION_TTL_MS,
    }),
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionTokenWithExp(
  token: string,
): { session: StaffSession; exp: number } | null {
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
      role?: string;
      div?: string;
      exp?: number;
    };
    if (!parsed.sub || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) return null;
    const role: StaffRole = parsed.role === 'moderator' ? 'moderator' : 'admin';
    const division = role === 'moderator' ? normalizeDivisionName(parsed.div) : null;
    return { session: { username: parsed.sub, role, division }, exp: parsed.exp };
  } catch {
    return null;
  }
}

function verifySessionToken(token: string): StaffSession | null {
  return verifySessionTokenWithExp(token)?.session || null;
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
  if (isSecureRequest(req)) {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=None; Secure; Partitioned; Max-Age=${maxAgeSec}`,
    );
    return;
  }
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`,
  );
}

function clearSessionCookie(req: Request, res: Response) {
  if (isSecureRequest(req)) {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=None; Secure; Partitioned; Max-Age=0`,
    );
    return;
  }
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
  );
}

function extractTokenSession(
  req: Request,
): { session: StaffSession; viaCookie: boolean; exp: number } | null {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    const verified = verifySessionTokenWithExp(auth.slice(7).trim());
    if (verified) return { session: verified.session, viaCookie: false, exp: verified.exp };
  }
  const cookieToken = parseCookieValue(req.headers.cookie, SESSION_COOKIE_NAME);
  if (cookieToken) {
    const verified = verifySessionTokenWithExp(cookieToken);
    if (verified) return { session: verified.session, viaCookie: true, exp: verified.exp };
  }
  return null;
}

function isSameOriginAllowed(req: Request): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (!expectedHost) return true;
  try {
    return new URL(origin).host.toLowerCase() === expectedHost;
  } catch {
    return false;
  }
}

const staffRoleCache = new Map<
  string,
  { username: string; role: StaffRole; division: string | null; exp: number }
>();

function clearStaffRoleCache(username?: string) {
  if (username) {
    staffRoleCache.delete(username.toLowerCase());
  } else {
    staffRoleCache.clear();
  }
}

async function resolveStaffSessionWithMeta(
  req: Request,
): Promise<{ session: StaffSession; viaCookie: boolean; exp: number } | null> {
  const extracted = extractTokenSession(req);
  if (!extracted) return null;
  if (
    extracted.viaCookie &&
    req.method !== 'GET' &&
    req.method !== 'HEAD' &&
    !isSameOriginAllowed(req)
  ) {
    return null;
  }
  if (!supabase) return extracted;
  const cacheKey = extracted.session.username.toLowerCase();
  const cachedRole = staffRoleCache.get(cacheKey);
  if (cachedRole && cachedRole.exp > Date.now()) {
    return {
      session: {
        username: cachedRole.username,
        role: cachedRole.role,
        division: cachedRole.division,
      },
      viaCookie: extracted.viaCookie,
      exp: extracted.exp,
    };
  }
  const { data: rows, error } = await supabase
    .from('admins')
    .select('username, role')
    .ilike('username', extracted.session.username)
    .limit(5);
  if (error) return extracted;
  const matched =
    (rows || []).find((r) => String(r.username) === extracted.session.username) ||
    (rows || []).find(
      (r) => String(r.username).toLowerCase() === extracted.session.username.toLowerCase(),
    );
  if (matched) {
    const role: StaffRole = matched.role === 'moderator' ? 'moderator' : 'admin';
    const resolvedUsername = String(matched.username);
    let division: string | null = null;
    if (role === 'moderator') {
      const extras = await loadSiteExtras();
      division = normalizeDivisionName(extras.staffDivisions?.[resolvedUsername.toLowerCase()]);
    }
    staffRoleCache.set(cacheKey, {
      username: resolvedUsername,
      role,
      division,
      exp: Date.now() + 30_000,
    });
    return {
      session: { username: resolvedUsername, role, division },
      viaCookie: extracted.viaCookie,
      exp: extracted.exp,
    };
  }
  // Account not in DB — only valid when logged in via server ENV_ADMIN_PASSWORD
  if (ENV_ADMIN_PASSWORD && extracted.session.role === 'admin') {
    return extracted;
  }
  return null;
}

async function resolveStaffSession(req: Request): Promise<StaffSession | null> {
  const resolved = await resolveStaffSessionWithMeta(req);
  return resolved?.session || null;
}

// --- Member Session Auth Helpers ---
const MEMBER_SESSION_COOKIE_NAME = 'cksb_member_session';
const MEMBER_DEFAULT_PASSWORD = '1234';

function normalizeAsciiDigits(raw: unknown): string {
  if (typeof raw !== 'string' && typeof raw !== 'number') return '';
  const bnMap: Record<string, string> = {
    '০': '0',
    '১': '1',
    '২': '2',
    '৩': '3',
    '৪': '4',
    '৫': '5',
    '৬': '6',
    '৭': '7',
    '৮': '8',
    '৯': '9',
  };
  return String(raw).replace(/[০-৯]/g, (d) => bnMap[d] || d);
}

function maskEmailAddress(email: string): string {
  const trimmed = email.trim();
  const atIdx = trimmed.indexOf('@');
  if (atIdx <= 1) return trimmed;
  const local = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx);
  const head = local.slice(0, 2);
  const tail = local.length > 4 ? local.slice(-1) : '';
  return `${head}***${tail}${domain}`;
}

interface MemberTokenPayload {
  typ: 'member';
  sub: string;
  memberNo: string;
  ver: number;
  exp: number;
}

function signMemberSessionToken(memberId: string, memberNo: string, ver = 1): string {
  const payload = Buffer.from(
    JSON.stringify({
      typ: 'member',
      sub: memberId,
      memberNo,
      ver,
      exp: Date.now() + SESSION_TTL_MS,
    } satisfies MemberTokenPayload),
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyMemberSessionTokenWithExp(
  token: string,
): { memberId: string; memberNo: string; ver: number; exp: number } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  if (!verifyConstantTime(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    ) as Partial<MemberTokenPayload>;
    if (
      parsed.typ !== 'member' ||
      !parsed.sub ||
      !parsed.memberNo ||
      typeof parsed.exp !== 'number' ||
      parsed.exp < Date.now()
    ) {
      return null;
    }
    return {
      memberId: String(parsed.sub),
      memberNo: String(parsed.memberNo),
      ver: typeof parsed.ver === 'number' && Number.isFinite(parsed.ver) ? parsed.ver : 1,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

function setMemberSessionCookie(req: Request, res: Response, token: string) {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  if (isSecureRequest(req)) {
    res.setHeader(
      'Set-Cookie',
      `${MEMBER_SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=None; Secure; Partitioned; Max-Age=${maxAgeSec}`,
    );
    return;
  }
  res.setHeader(
    'Set-Cookie',
    `${MEMBER_SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`,
  );
}

function clearMemberSessionCookie(req: Request, res: Response) {
  if (isSecureRequest(req)) {
    res.setHeader(
      'Set-Cookie',
      `${MEMBER_SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=None; Secure; Partitioned; Max-Age=0`,
    );
    return;
  }
  res.setHeader(
    'Set-Cookie',
    `${MEMBER_SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
  );
}

function extractMemberTokenSession(
  req: Request,
): { memberId: string; memberNo: string; ver: number; viaCookie: boolean; exp: number } | null {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    const verified = verifyMemberSessionTokenWithExp(auth.slice(7).trim());
    if (verified) return { ...verified, viaCookie: false };
  }
  const cookieToken = parseCookieValue(req.headers.cookie, MEMBER_SESSION_COOKIE_NAME);
  if (cookieToken) {
    const verified = verifyMemberSessionTokenWithExp(cookieToken);
    if (verified) return { ...verified, viaCookie: true };
  }
  return null;
}

async function resolveMemberSessionWithMeta(req: Request): Promise<{
  memberRow: Record<string, any>;
  usingDefaultPassword: boolean;
  ver: number;
  viaCookie: boolean;
  exp: number;
  extras: StoredSiteExtras;
} | null> {
  if (!supabase) return null;
  const extracted = extractMemberTokenSession(req);
  if (!extracted) return null;
  if (
    extracted.viaCookie &&
    req.method !== 'GET' &&
    req.method !== 'HEAD' &&
    !isSameOriginAllowed(req)
  ) {
    return null;
  }
  const [memberRes, initialExtras] = await Promise.all([
    supabase.from('members').select('*').eq('id', extracted.memberId).maybeSingle(),
    loadSiteExtras(),
  ]);
  if (memberRes.error || !memberRes.data) return null;
  let extras = initialExtras;
  let currentVer = Number(extras.memberAuthVersions?.[extracted.memberId] || 1);
  if (extracted.ver !== currentVer) {
    // Retry once against fresh DB state so a stale in-memory cache never kicks out a valid member session
    extras = await loadSiteExtras(true);
    currentVer = Number(extras.memberAuthVersions?.[extracted.memberId] || 1);
    if (extracted.ver !== currentVer) return null;
  }
  const usingDefaultPassword = !extras.memberAuthHashes?.[extracted.memberId];
  return {
    memberRow: memberRes.data as Record<string, any>,
    usingDefaultPassword,
    ver: currentVer,
    viaCookie: extracted.viaCookie,
    exp: extracted.exp,
    extras,
  };
}

async function requireMember(req: Request, res: Response, next: NextFunction) {
  const session = await resolveMemberSessionWithMeta(req);
  if (!session) {
    res.status(401).json({ error: 'সদস্য লগইন করা নেই। অনুগ্রহ করে সদস্য নম্বর দিয়ে লগইন করুন।' });
    return;
  }
  touchMemberPresence(String(session.memberRow.id));
  res.locals.memberSession = session;
  next();
}

function isDivisionalAllowedPath(req: Request): boolean {
  const rawPath = (req.originalUrl || req.url || req.path || '').split('?')[0];
  return (
    rawPath.startsWith('/api/committees') ||
    rawPath === '/api/admin/committee-requests' ||
    rawPath.startsWith('/api/admin/chat/threads') ||
    rawPath === '/api/admin/bulk-channels' ||
    rawPath === '/api/admin/bulk-email' ||
    rawPath === '/api/admin/password' ||
    rawPath === '/api/admin/warm-thumb-bundle'
  );
}

async function requireStaff(req: Request, res: Response, next: NextFunction) {
  const session = await resolveStaffSession(req);
  if (!session) {
    res.status(401).json({ error: 'অনুমতি নেই। অনুগ্রহ করে লগইন করুন।' });
    return;
  }
  if (session.role === 'moderator' && session.division && !isDivisionalAllowedPath(req)) {
    res.status(403).json({
      error: 'বিভাগীয় মডারেটর শুধুমাত্র নিজ বিভাগের কমিটি ব্যবস্থাপনা ও লাইভ চ্যাট পরিচালনা করতে পারবেন।',
    });
    return;
  }
  res.locals.adminUser = session.username;
  res.locals.adminRole = session.role;
  res.locals.adminDivision = session.division || null;
  next();
}

async function requireSuperAdmin(req: Request, res: Response, next: NextFunction) {
  const session = await resolveStaffSession(req);
  if (!session) {
    res.status(401).json({ error: 'অনুমতি নেই। অনুগ্রহ করে এডমিন লগইন করুন।' });
    return;
  }
  if (session.role !== 'admin') {
    res.status(403).json({ error: 'এই কাজটি শুধুমাত্র এডমিন করতে পারবেন।' });
    return;
  }
  res.locals.adminUser = session.username;
  res.locals.adminRole = session.role;
  res.locals.adminDivision = null;
  next();
}

function isMissingSchemaError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42703' ||
    code === '42P01' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the')
  );
}

function isTransientUpstreamError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || '').toLowerCase();
  return (
    code === 'TIMEOUT' ||
    code === '57014' ||
    code === 'PGRST002' ||
    code === 'PGRST003' ||
    code === 'ECONNRESET' ||
    code === 'ETIMEDOUT' ||
    code === 'ECONNREFUSED' ||
    code === '502' ||
    code === '503' ||
    code === '504' ||
    code === '520' ||
    code === '521' ||
    code === '522' ||
    code === '523' ||
    code === '524' ||
    msg.includes('upstream request timeout') ||
    msg.includes('statement timeout') ||
    msg.includes('gateway timeout') ||
    msg.includes('error code 522') ||
    msg.includes('error code 524') ||
    msg.includes('error code 521') ||
    msg.includes('error code 520') ||
    msg.includes('error code 502') ||
    msg.includes('error code 503') ||
    msg.includes('error code 504') ||
    msg.includes('connection timed out') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('fetch failed') ||
    msg.includes('networkerror') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('too many connections') ||
    msg.includes('connection terminated') ||
    msg.includes('service unavailable') ||
    msg.includes('bad gateway')
  );
}

function isInvalidApiKeyError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || '').toLowerCase();
  return (
    code === 'UNAUTHORIZED_INVALID_API_KEY' ||
    code === 'UNAUTHORIZED_MISSING_API_KEY' ||
    code === '401' ||
    msg.includes('invalid api key') ||
    msg.includes('unauthorized_invalid_api_key') ||
    msg.includes('invalid jwt') ||
    msg.includes('no api key found')
  );
}

function isD1QuotaError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || '').toLowerCase();
  return (
    code === 'D1_QUOTA_EXCEEDED' ||
    msg.includes('daily row read limit') ||
    msg.includes('daily row write limit') ||
    msg.includes('exceeded d1')
  );
}

function summarizeUpstreamError(err: { code?: string; message?: string } | null | undefined): string {
  if (!err) return 'unknown error';
  const code = err.code ? String(err.code) : '';
  const raw = String(err.message || '').trim();
  const cfMatch = raw.match(/error\s+code\s+(\d{3})/i);
  if (cfMatch) {
    return `Cloudflare HTTP ${cfMatch[1]} (upstream timeout)`;
  }
  if (raw.toLowerCase().startsWith('<!doctype html') || raw.toLowerCase().startsWith('<html')) {
    return code ? `${code}: HTML upstream error` : 'HTML upstream error';
  }
  const compact = raw.replace(/\s+/g, ' ').slice(0, 140);
  return code ? `${code}: ${compact}` : compact || 'unknown error';
}

async function withQueryTimeout<T>(
  promiseLike: PromiseLike<T>,
  timeoutMs: number,
  fallback: T,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      Promise.resolve(promiseLike),
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), timeoutMs);
      }),
    ]);
  } catch {
    return fallback;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function recordModeratorActivity(
  res: Response,
  entry: {
    action: 'create' | 'update' | 'delete' | 'bulk_add' | 'bulk_remove';
    entityType:
      | 'member'
      | 'notice'
      | 'event'
      | 'news'
      | 'committee'
      | 'committee_member'
      | 'committee_change_request'
      | 'notification'
      | 'contact_message'
      | 'live_chat_reply'
      | 'live_chat_status'
      | 'live_chat_delete'
      | 'bulk_email'
      | 'bulk_whatsapp'
      | 'moderator_login'
      | 'moderator_password';
    entityId: string;
    summary: string;
    beforeData?: Record<string, any> | null;
    afterData?: Record<string, any> | null;
  },
  overrideSession?: StaffSession | null,
) {
  if (!supabase) return;
  const role = overrideSession ? overrideSession.role : (res.locals.adminRole as StaffRole | undefined);
  const username = overrideSession
    ? overrideSession.username
    : (res.locals.adminUser as string | undefined);
  const division = overrideSession
    ? overrideSession.division || null
    : ((res.locals.adminDivision as string | null | undefined) || null);
  if (role !== 'moderator' || !username) return;

  const enrichedAfterData = division
    ? { ...(entry.afterData && typeof entry.afterData === 'object' ? entry.afterData : {}), division }
    : (entry.afterData ?? null);

  const now = Date.now();
  const { error } = await supabase.from('moderator_activities').insert({
    id: makeId('act'),
    actor_username: username,
    action: entry.action,
    entity_type: entry.entityType,
    entity_id: entry.entityId,
    summary: entry.summary.slice(0, 300),
    before_data: entry.beforeData ?? null,
    after_data: enrichedAfterData,
    created_at: new Date(now).toISOString(),
    expires_at: new Date(now + SEVEN_DAYS_MS).toISOString(),
  });
  if (error && !isMissingSchemaError(error)) {
    console.error('Moderator activity log error:', error.code, error.message);
  }
}

function sanitizeActivitySnapshot(val: any): any {
  if (!val || typeof val !== 'object') return val;
  if (Array.isArray(val)) return val.slice(0, 50).map(sanitizeActivitySnapshot);
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(val)) {
    if (k === 'pdf_data_url' && typeof v === 'string' && v.length > 0) {
      out[k] = '[PDF সংরক্ষিত]';
    } else if (
      (k === 'photo_url' || k === 'image_url') &&
      typeof v === 'string' &&
      (v.startsWith('data:image/') || v.startsWith('{'))
    ) {
      out[k] = '[ছবি সংরক্ষিত]';
    } else if (k === 'images' && Array.isArray(v)) {
      out[k] = v.map((img) =>
        typeof img === 'string' && img.startsWith('data:image/') ? '[ছবি সংরক্ষিত]' : img,
      );
    } else {
      out[k] = sanitizeActivitySnapshot(v);
    }
  }
  return out;
}

function requireSupabase(_req: Request, res: Response, next: NextFunction) {
  if (!supabase) {
    res.status(503).json({ configured: false, error: 'ডাটাবেজ (Cloudflare D1 / Supabase) সংযুক্ত করা হয়নি' });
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
  if (
    /^data:image\/(jpeg|jpg|png|gif|webp|bmp|avif|tiff|x-icon|vnd\.microsoft\.icon|heic|heif);base64,[A-Za-z0-9+/=]+$/i.test(
      trimmed,
    )
  ) {
    if (trimmed.length > 8_000_000) return null; // ~6MB ceiling; server sharp resizes down to crisp ~120KB WebP
    return trimmed;
  }
  if (trimmed.startsWith('/src/assets/') || trimmed.startsWith('/assets/')) return trimmed;
  if (isSafeHttpUrl(trimmed) && trimmed.length <= 500) return trimmed;
  return null;
}

function sanitizeImageList(rawImages: unknown, fallbackSingle?: unknown, maxCount = 8): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  const pushIfSafe = (candidate: unknown) => {
    if (result.length >= maxCount) return;
    const safe = isSafeImageDataOrUrl(candidate);
    if (safe && !seen.has(safe)) {
      seen.add(safe);
      result.push(safe);
    }
  };
  if (Array.isArray(rawImages)) {
    for (const item of rawImages) pushIfSafe(item);
  }
  pushIfSafe(fallbackSingle);
  return result;
}

function encodeGalleryFallback(images: string[]): string | null {
  if (images.length === 0) return null;
  if (images.length === 1) return images[0];
  return JSON.stringify({ __gallery: images });
}

function decodeRowImages(row: { image_url?: unknown; images?: unknown } | null | undefined): {
  imageUrl?: string;
  images?: string[];
} {
  if (!row) return {};
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (val: unknown) => {
    if (typeof val !== 'string') return;
    const trimmed = val.trim();
    if (!trimmed || trimmed.startsWith('{') || seen.has(trimmed)) return;
    seen.add(trimmed);
    out.push(trimmed);
  };

  if (Array.isArray(row.images)) {
    for (const img of row.images) push(img);
  }
  if (typeof row.image_url === 'string') {
    const trimmed = row.image_url.trim();
    if (trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed) as { __gallery?: unknown };
        if (Array.isArray(parsed.__gallery)) {
          for (const img of parsed.__gallery) push(img);
        }
      } catch {
        // ignore invalid JSON
      }
    } else {
      push(trimmed);
    }
  }
  if (out.length === 0) return {};
  return { imageUrl: out[0], images: out };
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

const ALLOWED_BLOOD_GROUPS = new Set(['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-']);

function cleanBloodGroup(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const normalized = val.trim().toUpperCase().replace(/\s+/g, '');
  return ALLOWED_BLOOD_GROUPS.has(normalized) ? normalized : undefined;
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

function shortMediaHash(val: string): string {
  return crypto.createHash('sha1').update(val).digest('hex').slice(0, 10);
}

function upgradeExternalImageToHdUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return trimmed;
    const host = parsed.hostname.toLowerCase();

    // Upgrade Blogger / Google CDN resized paths (e.g. /s320/, /s531/, /s1070/) to /s0/ (original)
    const isGoogleCdn =
      host.endsWith('.googleusercontent.com') ||
      host.endsWith('.blogspot.com') ||
      host === 'lh3.google.com';
    if (isGoogleCdn) {
      const updatedPath = parsed.pathname.replace(/\/(s|w|h)(\d+)([^/]*)\//, (m, _k, num) => {
        if (Number(num) === 0) return m;
        return '/s0/';
      });
      if (updatedPath !== parsed.pathname) {
        parsed.pathname = updatedPath;
        return parsed.toString();
      }
      // Also strip =sNNN / =wNNN downsize suffixes on /img/a/ URLs if present
      if (/\/img\/a\/.*=(s|w|h)\d+/i.test(parsed.pathname)) {
        parsed.pathname = parsed.pathname.replace(/=(s|w|h)\d+[^/]*$/i, '=s0');
        return parsed.toString();
      }
      return trimmed;
    }

    // Upgrade Wikimedia thumbnails (e.g. thumb.wikimedia.org/.../thumb/a/ab/File.jpg/250px-File.jpg) to full upload URL
    if (
      (host === 'thumb.wikimedia.org' || host === 'upload.wikimedia.org') &&
      parsed.pathname.includes('/commons/thumb/')
    ) {
      const match = parsed.pathname.match(/^(\/wikipedia\/commons)\/thumb\/([^/]+\/[^/]+\/[^/]+)\/\d+px-[^/]+$/i);
      if (match) {
        return `https://upload.wikimedia.org${match[1]}/${match[2]}`;
      }
    }
  } catch {
    return trimmed;
  }
  return trimmed;
}

function toMediaRef(rawUrl: string | undefined | null, endpointPath: string): string | undefined {
  if (!rawUrl || typeof rawUrl !== 'string') return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('data:image/')) {
    return `${endpointPath}?v=${shortMediaHash(trimmed)}`;
  }
  return upgradeExternalImageToHdUrl(trimmed);
}

function resolveIncomingSingleImage(val: unknown, existingRaw?: string | null): string | null {
  if (typeof val !== 'string' || !val.trim()) return null;
  const trimmed = val.trim();
  if (trimmed.startsWith('/api/media/')) {
    return existingRaw && typeof existingRaw === 'string' ? existingRaw.trim() : null;
  }
  return isSafeImageDataOrUrl(trimmed);
}

const STORAGE_IMAGE_TARGET_BYTES = 100_000;
const STORAGE_IMAGE_SKIP_CHARS = 136_000; // ~100 KB binary in base64

function isUnsupportedSharpHeif(buf: Buffer | null, mime?: string): boolean {
  const lower = (mime || '').toLowerCase();
  if (
    lower === 'image/heic' ||
    lower === 'image/heif' ||
    lower === 'image/heic-sequence' ||
    lower === 'image/heif-sequence'
  ) {
    return true;
  }
  if (buf && buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii').toLowerCase();
    if (
      ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1'].includes(
        brand,
      )
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Server-side iterative resize & compression safety net.
 * Shrinks any oversized uploaded data URI down to <= ~100 KB crisp WebP
 * so database storage, egress, and page loads stay lightweight even for huge photos.
 */
async function normalizeUploadedImageForStorage(
  raw: string | null,
  options?: { maxDim?: number; quality?: number; maxBytes?: number; skipBelowChars?: number },
): Promise<string | null> {
  if (!raw || !raw.startsWith('data:image/')) return raw;
  const maxDim = options?.maxDim ?? 960;
  const initialQuality = options?.quality ?? 76;
  const maxBytes = options?.maxBytes ?? STORAGE_IMAGE_TARGET_BYTES;
  const skipBelowChars = options?.skipBelowChars ?? Math.round(maxBytes * 1.36);
  const dataMatch = raw.match(/^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i);
  if (!dataMatch) return raw;
  const mime = dataMatch[1].toLowerCase();
  if (mime === 'image/svg+xml' && raw.length <= 50_000) return raw;
  if (mime === 'image/gif' && raw.length <= 136_000) return raw;
  if (raw.length <= skipBelowChars && (mime === 'image/webp' || mime === 'image/jpeg')) return raw;

  try {
    const inputBuf = Buffer.from(dataMatch[2], 'base64');
    if (inputBuf.length === 0) return raw;
    if (isUnsupportedSharpHeif(inputBuf, mime)) return raw;
    if (inputBuf.length <= maxBytes && (mime === 'image/webp' || mime === 'image/jpeg')) return raw;

    let bestBuf: Buffer | null = null;

    const encodeAt = async (dim: number, q: number): Promise<Buffer> => {
      return sharp(inputBuf)
        .rotate()
        .resize({
          width: dim,
          height: dim,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .webp({ quality: q, effort: 3 })
        .toBuffer();
    };

    const qualitySteps = Array.from(
      new Set([initialQuality, 66, 56, 46, 38].filter((q) => q <= initialQuality)),
    ).sort((a, b) => b - a);

    for (const q of qualitySteps) {
      const candidate = await encodeAt(maxDim, q);
      if (!bestBuf || candidate.length < bestBuf.length) bestBuf = candidate;
      if (candidate.length <= maxBytes) {
        return candidate.length < inputBuf.length
          ? `data:image/webp;base64,${candidate.toString('base64')}`
          : raw;
      }
    }

    for (const scale of [0.8, 0.65, 0.5]) {
      const nextDim = Math.max(380, Math.round(maxDim * scale));
      if (nextDim >= maxDim) continue;
      for (const q of [58, 46, 36]) {
        const candidate = await encodeAt(nextDim, q);
        if (!bestBuf || candidate.length < bestBuf.length) bestBuf = candidate;
        if (candidate.length <= maxBytes) {
          return candidate.length < inputBuf.length
            ? `data:image/webp;base64,${candidate.toString('base64')}`
            : raw;
        }
      }
    }

    if (bestBuf && bestBuf.length > 0 && bestBuf.length < inputBuf.length) {
      return `data:image/webp;base64,${bestBuf.toString('base64')}`;
    }
  } catch (err) {
    console.warn('Server image resize failed, storing validated original:', (err as Error)?.message);
  }
  return raw;
}

async function normalizeImageListForStorage(
  list: string[],
  options?: { maxDim?: number; quality?: number; maxBytes?: number },
): Promise<string[]> {
  if (list.length === 0) return [];
  const out: string[] = [];
  for (const item of list) {
    const resized = await normalizeUploadedImageForStorage(item, options);
    if (resized) out.push(resized);
  }
  return out;
}

function resolveIncomingImageList(
  rawImages: unknown,
  fallbackSingle: unknown,
  existingImages: string[] = [],
  maxCount = 8,
): string[] {
  const resolveCandidate = (candidate: unknown): unknown => {
    if (typeof candidate !== 'string') return candidate;
    const trimmed = candidate.trim();
    if (trimmed.startsWith('/api/media/')) {
      const idxMatch = trimmed.match(/\/(\d+)(?:\?|$)/);
      if (idxMatch) {
        const idx = Number(idxMatch[1]);
        if (Number.isInteger(idx) && existingImages[idx]) {
          return existingImages[idx];
        }
      }
      return null;
    }
    return trimmed;
  };

  const mappedArr = Array.isArray(rawImages) ? rawImages.map(resolveCandidate) : rawImages;
  const mappedFallback = resolveCandidate(fallbackSingle);
  return sanitizeImageList(mappedArr, mappedFallback, maxCount);
}

function mapMemberRow(
  row: Record<string, any>,
  isAdmin: boolean,
  compactMedia = false,
  extrasBloodGroups?: Record<string, string>,
  extrasUsernames?: Record<string, string>,
  extrasReferrals?: Record<string, StoredMemberReferral>,
) {
  const photoVisible = true;
  const rawPhoto = row.photo_url || undefined;
  const photoUrl = compactMedia
    ? toMediaRef(rawPhoto, `/api/media/member/${encodeURIComponent(String(row.id))}`)
    : rawPhoto;
  const bloodGroup =
    cleanBloodGroup(row.blood_group) || cleanBloodGroup(extrasBloodGroups?.[String(row.id)]);
  const username = extrasUsernames?.[String(row.id)] || undefined;
  const refInfo = extrasReferrals?.[String(row.id)];
  return {
    id: row.id,
    memberNo: row.member_no,
    name: row.name,
    age: row.age,
    profession: row.profession,
    area: row.area,
    bloodGroup,
    education: row.education || undefined,
    phone: isAdmin ? row.phone || undefined : undefined,
    hasPhone: Boolean(row.phone && String(row.phone).trim()),
    email: isAdmin ? row.email || undefined : undefined,
    hobbies: row.hobbies || undefined,
    about: row.about || undefined,
    photoUrl,
    photoVisible,
    joinedAt: row.joined_at,
    username,
    ...(refInfo
      ? {
          referredByMemberId: refInfo.referrerId,
          referredByMemberNo: refInfo.referrerMemberNo,
          referredByName: refInfo.referrerName,
        }
      : {}),
  };
}

let cachedMaxMemberNo = 0;

async function computeNextMemberNo(client: SupabaseClient): Promise<string> {
  if (d1FailoverController) {
    const reserved = await d1FailoverController.reserveNextMemberNo(cachedMaxMemberNo || 100);
    if (reserved) {
      const m = reserved.match(/(\d+)/);
      if (m) cachedMaxMemberNo = Math.max(cachedMaxMemberNo, Number(m[1]));
      return reserved;
    }
  }
  // Fast path: check single indexed row for the next sequential number before doing a full scan
  if (cachedMaxMemberNo >= 100) {
    const candidate = `CKS-${cachedMaxMemberNo + 1}`;
    const { data: existing, error } = await client
      .from('members')
      .select('id')
      .ilike('member_no', candidate)
      .limit(1);
    if (!error && (!existing || existing.length === 0)) {
      cachedMaxMemberNo += 1;
      return candidate;
    }
  }
  const { data } = await client.from('members').select('member_no');
  let max = 100;
  for (const row of data || []) {
    const match = String(row.member_no || '').match(/(\d+)/);
    if (match) {
      const n = Number(match[1]);
      if (n > max) max = n;
    }
  }
  cachedMaxMemberNo = max + 1;
  return `CKS-${cachedMaxMemberNo}`;
}

function normalizeMemberNoInput(raw: unknown): string {
  const cleaned = normalizeAsciiDigits(cleanText(raw, 40))
    .replace(/\s+/g, '')
    .toUpperCase();
  if (!cleaned) return '';
  if (/^\d{1,6}$/.test(cleaned)) {
    return `CKS-${cleaned}`;
  }
  if (/^CKS\d{1,6}$/.test(cleaned)) {
    return `CKS-${cleaned.slice(3)}`;
  }
  return cleaned;
}

function isValidMemberNoFormat(memberNo: string): boolean {
  return /^[A-Z0-9][A-Z0-9_-]{1,29}$/.test(memberNo);
}

// --- Express App ---

const app = express();
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('Permissions-Policy', 'microphone=*');
  next();
});
app.use(
  express.json({
    limit: '12mb',
    verify: (req: any, _res, buf) => {
      if (typeof req.originalUrl === 'string' && req.originalUrl.startsWith('/api/facebook/webhook')) {
        req.rawBody = buf;
      }
    },
  }),
);

// --- Fast Bootstrap Cache, Async Media Manifest & RAM Binary Cache ---

interface BootstrapCacheEntry {
  body: Record<string, any>;
  gzipBuffer: Buffer;
  brotliBuffer: Buffer;
  jsonString: string;
  etag: string;
  freshUntil: number;
  staleUntil: number;
}

interface MediaManifestPayload {
  configured: true;
  members: Record<string, string>;
  events: Record<string, string[]>;
  notices: Record<string, string[]>;
  news: Record<string, string[]>;
  settings: {
    logoUrl?: string;
    heroImages?: string[];
  };
}

interface MediaManifestCacheEntry {
  publicManifest: MediaManifestPayload;
  staffMembers: Record<string, string>;
  hiddenMemberIds: Set<string>;
  gzipBuffer: Buffer;
  brotliBuffer: Buffer;
  jsonString: string;
  etag: string;
  freshUntil: number;
  staleUntil: number;
}

interface BinaryMediaEntry {
  buf?: Buffer;
  contentType?: string;
  externalUrl?: string;
  bytes: number;
  hash?: string;
  isHiddenMember?: boolean;
}

const IS_SERVERLESS = Boolean(process.env.VERCEL);
const BOOTSTRAP_CACHE_TTL_MS = IS_SERVERLESS ? 600_000 : 900_000;
const BOOTSTRAP_STALE_TTL_MS = IS_SERVERLESS ? 3_600_000 : 7_200_000;
const MEDIA_MANIFEST_TTL_MS = IS_SERVERLESS ? 1_200_000 : 1_800_000;
const MEDIA_MANIFEST_STALE_TTL_MS = IS_SERVERLESS ? 5_400_000 : 10_800_000;
const SITE_EXTRAS_CACHE_TTL_MS = IS_SERVERLESS ? 900_000 : 1_800_000;
const SITE_EXTRAS_STALE_TTL_MS = IS_SERVERLESS ? 3_600_000 : 7_200_000;
const CONTENT_VIEWS_CACHE_TTL_MS = IS_SERVERLESS ? 600_000 : 900_000;
const CONTENT_VIEWS_STALE_TTL_MS = IS_SERVERLESS ? 1_800_000 : 3_600_000;
const POLLS_CACHE_TTL_MS = IS_SERVERLESS ? 600_000 : 900_000;
const POLLS_STALE_TTL_MS = IS_SERVERLESS ? 1_800_000 : 3_600_000;
const MAX_BINARY_CACHE_BYTES = 48 * 1024 * 1024;
const MAX_SINGLE_BINARY_CACHE_BYTES = 6 * 1024 * 1024;

let cacheEpoch = 0;
let hasAdminsConfirmed = false;
type BootstrapFetchResult =
  | { kind: 'ok'; payload: BootstrapPayloadBody; cacheEntry?: BootstrapCacheEntry }
  | { kind: 'error'; status: number; body: Record<string, unknown> };

let publicBootstrapCache: BootstrapCacheEntry | null = null;
let publicBootstrapInFlight: Promise<BootstrapFetchResult> | null = null;
let publicBootstrapBgRefreshing = false;
let mediaManifestCache: MediaManifestCacheEntry | null = null;
let mediaWarmupPromise: Promise<MediaManifestCacheEntry | null> | null = null;
let mediaBgRefreshing = false;
let mediaManifestErrorCooldownUntil = 0;
let siteExtrasCache: { data: StoredSiteExtras; freshUntil: number; staleUntil: number } | null = null;
let siteExtrasInFlight: Promise<StoredSiteExtras> | null = null;
let siteExtrasBgRefreshing = false;
let pollsCache: { data: { polls: any[]; schemaPending: boolean }; freshUntil: number; staleUntil: number } | null = null;
let pollsInFlight: Promise<{ polls: any[]; schemaPending: boolean }> | null = null;
let pollsBgRefreshing = false;
const publicMemberCache = new Map<
  string,
  {
    payload: Record<string, any>;
    gzipBuffer: Buffer;
    brotliBuffer: Buffer;
    jsonString: string;
    etag: string;
    freshUntil: number;
    staleUntil: number;
  }
>();
const binaryMediaCache = new Map<string, BinaryMediaEntry>();
let binaryCacheBytes = 0;

let eventsSelectMode: 'full' | 'no_images' | 'minimal' = 'full';
let noticesSelectMode: 'full' | 'no_images' | 'minimal' = 'full';
let eventsMediaMode: 'full' | 'no_images' = 'full';
let noticesMediaMode: 'full' | 'no_images' | 'minimal' = 'full';
let newsMediaMode: 'full' | 'no_images' | 'none' = 'full';

function putBinaryCache(key: string, entry: BinaryMediaEntry) {
  if (entry.bytes > MAX_SINGLE_BINARY_CACHE_BYTES) return;
  const existing = binaryMediaCache.get(key);
  if (existing) {
    binaryCacheBytes = Math.max(0, binaryCacheBytes - existing.bytes);
    binaryMediaCache.delete(key);
  }
  while (
    binaryCacheBytes + entry.bytes > MAX_BINARY_CACHE_BYTES &&
    binaryMediaCache.size > 0
  ) {
    const oldestKey = binaryMediaCache.keys().next().value;
    if (!oldestKey) break;
    const oldest = binaryMediaCache.get(oldestKey);
    binaryMediaCache.delete(oldestKey);
    if (oldest) {
      binaryCacheBytes = Math.max(0, binaryCacheBytes - oldest.bytes);
    }
  }
  binaryMediaCache.set(key, entry);
  binaryCacheBytes += entry.bytes;
}

function getBinaryCache(key: string): BinaryMediaEntry | undefined {
  const hit = binaryMediaCache.get(key);
  if (!hit) return undefined;
  binaryMediaCache.delete(key);
  binaryMediaCache.set(key, hit);
  return hit;
}

function parseAndCacheRawMedia(
  cacheKey: string,
  rawImageUrl: string | null | undefined,
  options?: { isHiddenMember?: boolean },
): BinaryMediaEntry | null {
  const val = typeof rawImageUrl === 'string' ? rawImageUrl.trim() : '';
  if (!val) return null;
  const dataMatch = val.match(/^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i);
  if (dataMatch) {
    const buf = Buffer.from(dataMatch[2], 'base64');
    const entry: BinaryMediaEntry = {
      buf,
      contentType: dataMatch[1],
      bytes: buf.length,
      hash: shortMediaHash(val),
      isHiddenMember: options?.isHiddenMember,
    };
    putBinaryCache(cacheKey, entry);
    return entry;
  }
  if (/^https?:\/\//i.test(val) || val.startsWith('/')) {
    const entry: BinaryMediaEntry = {
      externalUrl: val,
      bytes: 128,
      isHiddenMember: options?.isHiddenMember,
    };
    putBinaryCache(cacheKey, entry);
    return entry;
  }
  return null;
}

type MediaSizeVariant = 'thumb' | 'card' | 'hero' | 'full';

function parseMediaSizeVariant(raw: unknown): MediaSizeVariant {
  const val = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (val === 'thumb' || val === 'card' || val === 'hero' || val === 'full') return val;
  return 'full';
}

function parseDownloadFlag(raw: unknown): boolean {
  const val = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return val === '1' || val === 'true' || val === 'yes';
}

const VARIANT_SPEC: Record<Exclude<MediaSizeVariant, 'full'>, { maxDim: number; quality: number }> = {
  thumb: { maxDim: 240, quality: 70 },
  card: { maxDim: 680, quality: 76 },
  hero: { maxDim: 1200, quality: 76 },
};

const MAX_VARIANT_CACHE_BYTES = 24 * 1024 * 1024;
const mediaVariantCache = new Map<string, { buf: Buffer; contentType: string; bytes: number }>();
let mediaVariantCacheBytes = 0;

function putVariantCache(key: string, val: { buf: Buffer; contentType: string; bytes: number }) {
  if (val.bytes > 2 * 1024 * 1024) return;
  const prev = mediaVariantCache.get(key);
  if (prev) {
    mediaVariantCacheBytes -= prev.bytes;
    mediaVariantCache.delete(key);
  }
  while (mediaVariantCacheBytes + val.bytes > MAX_VARIANT_CACHE_BYTES && mediaVariantCache.size > 0) {
    const oldestKey = mediaVariantCache.keys().next().value;
    if (!oldestKey) break;
    const oldest = mediaVariantCache.get(oldestKey);
    if (oldest) mediaVariantCacheBytes -= oldest.bytes;
    mediaVariantCache.delete(oldestKey);
  }
  mediaVariantCache.set(key, val);
  mediaVariantCacheBytes += val.bytes;
}

async function generateMediaVariantBuffer(
  entry: BinaryMediaEntry,
  size: Exclude<MediaSizeVariant, 'full'>,
  cacheKey?: string,
): Promise<{ buf: Buffer; contentType: string } | null> {
  if (!entry.buf || !entry.contentType) return null;
  const lowerCt = entry.contentType.toLowerCase();
  // Keep animated GIFs, vector SVGs, and unsupported HEIF/HEIC untouched (prebuilt sharp lacks libde265)
  if (
    lowerCt === 'image/gif' ||
    lowerCt === 'image/svg+xml' ||
    isUnsupportedSharpHeif(entry.buf, lowerCt)
  ) {
    return { buf: entry.buf, contentType: entry.contentType };
  }
  const hash = entry.hash || shortMediaHash(entry.buf.toString('base64').slice(0, 200));
  const vKey = `${cacheKey || 'anon'}:${hash}:${size}`;
  const hit = mediaVariantCache.get(vKey);
  if (hit) {
    // LRU touch
    mediaVariantCache.delete(vKey);
    mediaVariantCache.set(vKey, hit);
    return { buf: hit.buf, contentType: hit.contentType };
  }
  const spec = VARIANT_SPEC[size];
  try {
    const resized = await sharp(entry.buf)
      .rotate()
      .resize({
        width: spec.maxDim,
        height: spec.maxDim,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: spec.quality, effort: 2 })
      .toBuffer();
    if (resized.length > 0 && resized.length < entry.buf.length) {
      putVariantCache(vKey, { buf: resized, contentType: 'image/webp', bytes: resized.length });
      return { buf: resized, contentType: 'image/webp' };
    }
  } catch (err) {
    console.warn('sharp variant resize failed, serving original:', (err as Error)?.message);
  }
  return { buf: entry.buf, contentType: entry.contentType };
}

function guessExtFromContentType(ct: string | undefined): string {
  const lower = (ct || '').toLowerCase();
  if (lower.includes('png')) return 'png';
  if (lower.includes('webp')) return 'webp';
  if (lower.includes('gif')) return 'gif';
  if (lower.includes('svg')) return 'svg';
  return 'jpg';
}

async function serveBinaryEntry(
  res: Response,
  entry: BinaryMediaEntry,
  hasVersionQuery: boolean,
  verifiedVersionMatch = false,
  options?: { size?: MediaSizeVariant; download?: boolean; cacheKey?: string; downloadName?: string },
): Promise<boolean> {
  const wantsDownload = Boolean(options?.download);
  const requestedSize: MediaSizeVariant = wantsDownload ? 'full' : options?.size || 'full';
  const isImmutable = !entry.isHiddenMember && hasVersionQuery && verifiedVersionMatch && !wantsDownload;
  const cacheControl = entry.isHiddenMember
    ? 'private, no-store'
    : isImmutable
      ? 'public, max-age=31536000, s-maxage=604800, immutable'
      : 'no-store, no-cache, must-revalidate, proxy-revalidate';
  if (!entry.isHiddenMember) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    if (isImmutable) {
      res.setHeader('CDN-Cache-Control', 'public, s-maxage=604800, immutable');
      res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=604800, immutable');
      res.removeHeader('Vary');
    }
  }
  if (entry.hash) {
    res.setHeader('X-CKSB-Media-Hash', entry.hash);
  }
  if (entry.buf && entry.contentType) {
    if (wantsDownload) {
      const ext = guessExtFromContentType(entry.contentType);
      const safeBase = (options?.downloadName || 'photo').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 60) || 'photo';
      res.setHeader('Content-Disposition', `attachment; filename="${safeBase}.${ext}"`);
      res.setHeader('Content-Type', entry.contentType);
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.send(entry.buf);
      return true;
    }
    if (requestedSize !== 'full') {
      const variant = await generateMediaVariantBuffer(entry, requestedSize, options?.cacheKey);
      if (variant) {
        res.setHeader('Content-Type', variant.contentType);
        res.setHeader('X-CKSB-Media-Variant', requestedSize);
        res.setHeader('Cache-Control', cacheControl);
        res.send(variant.buf);
        return true;
      }
    }
    res.setHeader('Content-Type', entry.contentType);
    res.setHeader('X-CKSB-Media-Variant', 'full');
    res.setHeader('Cache-Control', cacheControl);
    res.send(entry.buf);
    return true;
  }
  if (entry.externalUrl) {
    let targetUrl = entry.externalUrl;
    if (!wantsDownload && requestedSize !== 'full' && isAllowedGoogleImageHost(targetUrl)) {
      const dim = VARIANT_SPEC[requestedSize].maxDim;
      targetUrl = /=[^/]+$/.test(targetUrl)
        ? targetUrl.replace(/=[^/]+$/, `=s${dim}-rw`)
        : `${targetUrl}=s${dim}-rw`;
    }
    res.setHeader('Cache-Control', cacheControl);
    res.redirect(302, targetUrl);
    return true;
  }
  return false;
}

let currentSyncRev = `${Date.now().toString(36)}-0`;
let currentMediaRev = `${Date.now().toString(36)}-m0`;
let lastSyncRevFetchAt = 0;
let syncRevLoadedFromDb = false;

function persistSyncRevision(rev: string, mediaRev: string): void {
  syncRevLoadedFromDb = true;
  if (!supabase) return;
  void (async () => {
    try {
      await supabase.from('moderator_activities').upsert({
        id: 'sys_sync_rev_v1',
        actor_username: 'system',
        action: 'update',
        entity_type: 'site_config_extra',
        entity_id: 'sync_rev',
        summary: 'Sync Revision',
        after_data: { rev, mediaRev, updatedAt: Date.now() },
      });
    } catch {
      // Ignore background revision write failures
    }
  })();
}

function clearLocalRamCachesOnly(keepMedia = false) {
  cacheEpoch += 1;
  publicBootstrapCache = null;
  publicBootstrapInFlight = null;
  publicBootstrapBgRefreshing = false;
  publicMemberCache.clear();
  membersLookupCache = null;
  membersLookupInFlight = null;
  chatMemberSummaryCache.clear();
  // Only wipe media caches when media actually changed (saves huge D1 reads on text-only edits)
  if (!keepMedia) {
    mediaManifestCache = null;
    mediaWarmupPromise = null;
    mediaBgRefreshing = false;
    binaryMediaCache.clear();
    binaryCacheBytes = 0;
    mediaVariantCache.clear();
    mediaVariantCacheBytes = 0;
  }
}

let syncRevFetchInFlight: Promise<string> | null = null;

async function readSharedSyncRevision(): Promise<string> {
  if (!supabase) return currentSyncRev;
  const now = Date.now();
  const ttlMs = IS_SERVERLESS ? 300_000 : 600_000;
  if (lastSyncRevFetchAt > 0 && now - lastSyncRevFetchAt < ttlMs) {
    return currentSyncRev;
  }
  if (syncRevFetchInFlight) {
    return syncRevFetchInFlight;
  }
  syncRevFetchInFlight = (async () => {
    try {
      const queryPromise = supabase!
        .from('moderator_activities')
        .select('after_data')
        .eq('id', 'sys_sync_rev_v1')
        .maybeSingle();
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      const timeoutPromise = new Promise<{ data: null }>((resolve) => {
        timeoutId = setTimeout(() => resolve({ data: null }), 3_500);
      });
      const result = await Promise.race([queryPromise, timeoutPromise]);
      if (timeoutId) clearTimeout(timeoutId);
      const afterData = (result as { data?: { after_data?: unknown } | null })?.data?.after_data as
        | { rev?: unknown; mediaRev?: unknown }
        | null;
      const dbRev = afterData?.rev;
      const dbMediaRev =
        typeof afterData?.mediaRev === 'string' && afterData.mediaRev.trim()
          ? afterData.mediaRev.trim()
          : '';
      if (typeof dbRev === 'string' && dbRev.trim()) {
        syncRevLoadedFromDb = true;
        const normalized = dbRev.trim();
        const mediaChanged = Boolean(dbMediaRev) && dbMediaRev !== currentMediaRev;
        if (mediaChanged) {
          currentMediaRev = dbMediaRev;
        }
        if (normalized !== currentSyncRev) {
          currentSyncRev = normalized;
          // Preserve hot binary/variant RAM caches when only text/data changed
          clearLocalRamCachesOnly(!mediaChanged);
        }
      }
      lastSyncRevFetchAt = Date.now();
    } catch {
      lastSyncRevFetchAt = Date.now();
    } finally {
      syncRevFetchInFlight = null;
    }
    return currentSyncRev;
  })();
  return syncRevFetchInFlight;
}

const liveEventClients = new Set<Response>();

function broadcastLiveUpdate() {
  if (liveEventClients.size === 0) return;
  const payload = `event: update\ndata: ${JSON.stringify({ epoch: cacheEpoch, rev: currentSyncRev, mediaRev: currentMediaRev, ts: Date.now() })}\n\n`;
  for (const client of Array.from(liveEventClients)) {
    try {
      client.write(payload);
    } catch {
      liveEventClients.delete(client);
    }
  }
}

function bumpSyncRevisionOnly() {
  cacheEpoch += 1;
  currentSyncRev = `${Date.now().toString(36)}-${cacheEpoch}`;
  lastSyncRevFetchAt = Date.now();
  persistSyncRevision(currentSyncRev, currentMediaRev);
  broadcastLiveUpdate();
}

function invalidateBootstrapCache(opts?: { mediaChanged?: boolean }) {
  const nextEpoch = cacheEpoch + 1;
  currentSyncRev = `${Date.now().toString(36)}-${nextEpoch}`;
  const mediaChanged = opts?.mediaChanged !== false;
  if (mediaChanged) {
    currentMediaRev = `${Date.now().toString(36)}-m${nextEpoch}`;
  }
  lastSyncRevFetchAt = Date.now();
  clearLocalRamCachesOnly(!mediaChanged);
  persistSyncRevision(currentSyncRev, currentMediaRev);
  broadcastLiveUpdate();
}

function buildPrecomputedPayload(payload: unknown): {
  jsonString: string;
  gzipBuffer: Buffer;
  brotliBuffer: Buffer;
  etag: string;
} {
  const jsonString = JSON.stringify(payload);
  const rawBuf = Buffer.from(jsonString, 'utf8');
  const gzipBuffer = zlib.gzipSync(rawBuf, { level: 6 });
  const brotliBuffer = zlib.brotliCompressSync(rawBuf, {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
  });
  const etag = `"${crypto.createHash('sha1').update(rawBuf).digest('base64url').slice(0, 16)}"`;
  return { jsonString, gzipBuffer, brotliBuffer, etag };
}

function sendCompressedJson(
  req: Request,
  res: Response,
  payload: unknown,
  cacheControl = 'no-store',
  precomputed?: {
    gzipBuffer: Buffer;
    brotliBuffer?: Buffer;
    jsonString: string;
    etag?: string;
  },
  varyHeader = 'Accept-Encoding',
) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Vary', varyHeader);
  res.setHeader('Cache-Control', cacheControl);

  const acceptEnc = String(req.headers['accept-encoding'] || '').toLowerCase();
  const isNoStore = cacheControl.toLowerCase().includes('no-store');
  if (precomputed) {
    if (!isNoStore && precomputed.etag) {
      res.setHeader('ETag', precomputed.etag);
      const ifNoneMatch = String(req.headers['if-none-match'] || '').trim();
      if (ifNoneMatch && ifNoneMatch === precomputed.etag) {
        res.status(304).end();
        return;
      }
    }
    if (acceptEnc.includes('br') && precomputed.brotliBuffer) {
      res.setHeader('Content-Encoding', 'br');
      res.send(precomputed.brotliBuffer);
      return;
    }
    if (acceptEnc.includes('gzip')) {
      res.setHeader('Content-Encoding', 'gzip');
      res.send(precomputed.gzipBuffer);
      return;
    }
    res.send(precomputed.jsonString);
    return;
  }

  const jsonString = JSON.stringify(payload);
  if (jsonString.length >= 1024) {
    const rawBuf = Buffer.from(jsonString, 'utf8');
    if (acceptEnc.includes('br')) {
      res.setHeader('Content-Encoding', 'br');
      res.send(
        zlib.brotliCompressSync(rawBuf, {
          params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
        }),
      );
      return;
    }
    if (acceptEnc.includes('gzip')) {
      res.setHeader('Content-Encoding', 'gzip');
      res.send(zlib.gzipSync(rawBuf, { level: 6 }));
      return;
    }
  }
  res.send(jsonString);
}

async function fetchCollectionMediaRowsSafely(
  table: 'events' | 'notices' | 'news',
  cols: string,
  limit: number,
): Promise<{ rows: Record<string, any>[]; error: any | null }> {
  const timeoutErr = { data: null, error: { code: 'TIMEOUT', message: 'upstream request timeout' } };
  const primary = await withQueryTimeout(
    supabase!.from(table).select(cols).limit(limit),
    IS_SERVERLESS ? 4_500 : 12_000,
    timeoutErr as any,
  );
  if (!primary.error) {
    return { rows: primary.data || [], error: null };
  }
  if (isMissingSchemaError(primary.error)) {
    return { rows: [], error: primary.error };
  }
  // Never trigger a fallback batch storm when Supabase/Cloudflare returns 522/504/timeout!
  if (isTransientUpstreamError(primary.error)) {
    return { rows: [], error: primary.error };
  }

  console.warn(`Media manifest bulk query failed for ${table}, falling back to batches:`, summarizeUpstreamError(primary.error));
  const idRes = await withQueryTimeout(
    supabase!.from(table).select('id').limit(limit),
    IS_SERVERLESS ? 4_000 : 6_000,
    timeoutErr as any,
  );
  if (idRes.error || !Array.isArray(idRes.data)) {
    console.warn(`Media manifest ID query failed for ${table}:`, summarizeUpstreamError(idRes.error || primary.error));
    return { rows: [], error: idRes.error || primary.error };
  }

  const ids = idRes.data.map((r: any) => String(r.id)).filter(Boolean);
  const collected: Record<string, any>[] = [];
  const BATCH_SIZE = 3;
  for (let i = 0; i < ids.length; i += BATCH_SIZE) {
    const slice = ids.slice(i, i + BATCH_SIZE);
    const batchRes = await withQueryTimeout(
      supabase!.from(table).select(cols).in('id', slice),
      IS_SERVERLESS ? 4_000 : 6_000,
      timeoutErr as any,
    );
    if (!batchRes.error && Array.isArray(batchRes.data)) {
      collected.push(...batchRes.data);
      continue;
    }
    if (isTransientUpstreamError(batchRes.error)) {
      console.warn(`Media manifest batch aborted for ${table} (upstream timeout):`, summarizeUpstreamError(batchRes.error));
      return { rows: collected, error: batchRes.error };
    }
    // Retry rows individually only for non-transient errors (e.g. single oversized row)
    for (const rowId of slice) {
      const singleRes = await withQueryTimeout(
        supabase!.from(table).select(cols).eq('id', rowId).maybeSingle(),
        IS_SERVERLESS ? 3_500 : 5_000,
        timeoutErr as any,
      );
      if (!singleRes.error && singleRes.data) {
        collected.push(singleRes.data);
      } else if (singleRes.error) {
        if (isTransientUpstreamError(singleRes.error)) {
          return { rows: collected, error: singleRes.error };
        }
        console.warn(`Media manifest row query failed for ${table}/${rowId}:`, summarizeUpstreamError(singleRes.error));
      }
    }
  }
  return { rows: collected, error: null };
}

async function runMediaManifestQuery(startEpoch: number): Promise<MediaManifestCacheEntry | null> {
  if (!supabase) return null;
  mediaWarmupPromise = (async () => {
    try {
      const evCols = eventsMediaMode === 'full' ? 'id, image_url, images' : 'id, image_url';
      const ntCols = noticesMediaMode === 'full' ? 'id, image_url, images' : 'id, image_url';
      const nwCols = newsMediaMode === 'full' ? 'id, image_url, images' : 'id, image_url';
      const timeoutErr = { data: null, error: { code: 'TIMEOUT', message: 'upstream request timeout' } };

      // Wave A: lightweight members metadata + site_settings (keeps peak Disk IO low on NANO instances)
      const [membersRes, settingsRes] = await Promise.all([
        withQueryTimeout(
          supabase!
            .from('members')
            .select('id, photo_visible')
            .not('photo_url', 'is', null)
            .neq('photo_url', '')
            .limit(2000),
          IS_SERVERLESS ? 4_000 : 8_000,
          timeoutErr as any,
        ),
        withQueryTimeout(
          supabase!.from('site_settings').select('logo_url, hero_images').eq('id', 1).maybeSingle(),
          IS_SERVERLESS ? 4_000 : 8_000,
          timeoutErr as any,
        ),
      ]);

      const waveATransientErr = [membersRes.error, settingsRes.error].find(
        (e) => e && isTransientUpstreamError(e),
      );
      if (waveATransientErr) {
        mediaManifestErrorCooldownUntil = Date.now() + 30_000;
        console.warn('Media manifest deferred due to upstream timeout:', summarizeUpstreamError(waveATransientErr));
        return mediaManifestCache;
      }

      // Wave B: collection images in a separate wave so they do not compete with hero banners for Disk IO
      const [eventsPrimaryRes, noticesPrimaryRes, newsPrimaryRes] = await Promise.all([
        fetchCollectionMediaRowsSafely('events', evCols, 200),
        noticesMediaMode === 'minimal'
          ? Promise.resolve({ rows: [], error: null })
          : fetchCollectionMediaRowsSafely('notices', ntCols, 300),
        newsMediaMode === 'none'
          ? Promise.resolve({ rows: [], error: null })
          : fetchCollectionMediaRowsSafely('news', nwCols, 200),
      ]);

      const eventsTransient = Boolean(eventsPrimaryRes.error && isTransientUpstreamError(eventsPrimaryRes.error));
      const noticesTransient = Boolean(noticesPrimaryRes.error && isTransientUpstreamError(noticesPrimaryRes.error));
      const newsTransient = Boolean(newsPrimaryRes.error && isTransientUpstreamError(newsPrimaryRes.error));
      const anyWaveBTransient = eventsTransient || noticesTransient || newsTransient;
      if (anyWaveBTransient && !mediaManifestCache) {
        // Still allow returning members/settings/working collections, just keep a short fresh TTL & cooldown
        mediaManifestErrorCooldownUntil = Date.now() + 20_000;
        const timedOutTables = [
          eventsTransient ? 'events' : '',
          noticesTransient ? 'notices' : '',
          newsTransient ? 'news' : '',
        ].filter(Boolean);
        console.warn(
          `Media manifest partial timeout (${timedOutTables.join(', ')}): serving available media`,
        );
      }

      let memberMetaRows: Record<string, any>[] = [];
      if (membersRes.error) {
        console.warn('Media manifest member metadata query failed, trying id+photo_visible fallback:', summarizeUpstreamError(membersRes.error));
        const fbMembers = await withQueryTimeout(
          supabase!
            .from('members')
            .select('id, photo_visible')
            .not('photo_url', 'is', null)
            .limit(2000),
          IS_SERVERLESS ? 4_000 : 6_000,
          timeoutErr as any,
        );
        if (fbMembers.error) {
          console.warn('Media manifest member fallback failed:', summarizeUpstreamError(fbMembers.error));
          if (isTransientUpstreamError(fbMembers.error)) {
            mediaManifestErrorCooldownUntil = Date.now() + 30_000;
            return mediaManifestCache;
          }
        } else {
          memberMetaRows = fbMembers.data || [];
        }
      } else {
        memberMetaRows = membersRes.data || [];
      }

      let eventsRows: Record<string, any>[] = [];
      if (eventsPrimaryRes.error && isMissingSchemaError(eventsPrimaryRes.error)) {
        eventsMediaMode = 'no_images';
        const fb = await fetchCollectionMediaRowsSafely('events', 'id, image_url', 200);
        eventsRows = fb.rows;
      } else {
        eventsRows = eventsPrimaryRes.rows;
      }

      let noticesRows: Record<string, any>[] = [];
      if (noticesPrimaryRes.error && isMissingSchemaError(noticesPrimaryRes.error)) {
        noticesMediaMode = 'no_images';
        const fb = await fetchCollectionMediaRowsSafely('notices', 'id, image_url', 300);
        if (!fb.error) {
          noticesRows = fb.rows;
        } else if (isMissingSchemaError(fb.error)) {
          noticesMediaMode = 'minimal';
        }
      } else {
        noticesRows = noticesPrimaryRes.rows;
      }

      let newsRows: Record<string, any>[] = [];
      if (newsPrimaryRes.error && isMissingSchemaError(newsPrimaryRes.error)) {
        newsMediaMode = 'no_images';
        const fb = await fetchCollectionMediaRowsSafely('news', 'id, image_url', 200);
        if (!fb.error) {
          newsRows = fb.rows;
        } else if (isMissingSchemaError(fb.error)) {
          newsMediaMode = 'none';
        }
      } else if (!newsPrimaryRes.error) {
        newsRows = newsPrimaryRes.rows;
      }

      if (cacheEpoch !== startEpoch) {
        return null;
      }

      const publicMembers: Record<string, string> = {};
      const staffMembers: Record<string, string> = {};
      const hiddenMemberIds = new Set<string>();

      for (const r of memberMetaRows) {
        const id = String(r.id);
        const baseRef = `/api/media/member/${encodeURIComponent(id)}`;
        staffMembers[id] = baseRef;
        publicMembers[id] = baseRef;
      }

      const buildCollectionRefs = (
        type: 'event' | 'notice' | 'news',
        rows: Record<string, any>[],
      ): Record<string, string[]> => {
        const map: Record<string, string[]> = {};
        for (const row of rows) {
          const id = String(row.id);
          const media = decodeRowImages(row);
          if (!media.images || media.images.length === 0) continue;
          const refs: string[] = [];
          media.images.forEach((rawImg, idx) => {
            parseAndCacheRawMedia(`${type}:${id}:${idx}`, rawImg);
            const ref = toMediaRef(rawImg, `/api/media/${type}/${encodeURIComponent(id)}/${idx}`);
            if (ref) refs.push(ref);
          });
          if (refs.length > 0) {
            map[id] = refs;
          }
        }
        return map;
      };

      const eventsMap = eventsTransient && mediaManifestCache
        ? mediaManifestCache.publicManifest.events
        : buildCollectionRefs('event', eventsRows);
      const noticesMap = noticesTransient && mediaManifestCache
        ? mediaManifestCache.publicManifest.notices
        : buildCollectionRefs('notice', noticesRows);
      const newsMap = newsTransient && mediaManifestCache
        ? mediaManifestCache.publicManifest.news
        : buildCollectionRefs('news', newsRows);

      const rawHeroList: string[] = Array.isArray(settingsRes.data?.hero_images)
        ? settingsRes.data.hero_images.filter(
            (item: unknown): item is string => typeof item === 'string' && item.trim().length > 0,
          )
        : [];
      const heroImages = rawHeroList
        .map((img: string, idx: number) => {
          parseAndCacheRawMedia(`hero:${idx}`, img);
          return toMediaRef(img, `/api/media/hero/${idx}`);
        })
        .filter((img: string | undefined): img is string => Boolean(img));

      const rawLogo = settingsRes.data?.logo_url;
      if (typeof rawLogo === 'string' && rawLogo.trim()) {
        parseAndCacheRawMedia('logo', rawLogo);
      }
      const logoUrl = toMediaRef(rawLogo, '/api/media/logo');

      const publicManifest: MediaManifestPayload = {
        configured: true,
        members: publicMembers,
        events: eventsMap,
        notices: noticesMap,
        news: newsMap,
        settings: {
          logoUrl,
          heroImages,
        },
      };

      const now = Date.now();
      const encodedManifest = buildPrecomputedPayload(publicManifest);
      const entry: MediaManifestCacheEntry = {
        publicManifest,
        staffMembers,
        hiddenMemberIds,
        ...encodedManifest,
        freshUntil: anyWaveBTransient ? now + Math.min(MEDIA_MANIFEST_TTL_MS, 20_000) : now + MEDIA_MANIFEST_TTL_MS,
        staleUntil: now + MEDIA_MANIFEST_STALE_TTL_MS,
      };
      if (MEDIA_MANIFEST_TTL_MS > 0) {
        mediaManifestCache = entry;
      }
      if (BOOTSTRAP_CACHE_TTL_MS > 0 && publicBootstrapCache?.body?.mediaPending && publicBootstrapCache.body.data) {
        const prevBody = publicBootstrapCache.body;
        const prevData = prevBody.data;
        const nextSettings = {
          ...(prevData.settings || {}),
          logoUrl: logoUrl || prevData.settings?.logoUrl,
          heroImages: heroImages.length > 0 ? heroImages : prevData.settings?.heroImages || [],
        };
        const hydratedBody = {
          ...prevBody,
          mediaPending: false,
          syncHashes: {
            ...(prevBody.syncHashes || {}),
            settings: hashSettings(nextSettings),
          },
          data: {
            ...prevData,
            members: (prevData.members || []).map((m: Record<string, any>) => ({
              ...m,
              photoUrl: publicMembers[String(m.id)] || m.photoUrl,
            })),
            events: (prevData.events || []).map((ev: Record<string, any>) => {
              const imgs = eventsMap[String(ev.id)];
              return imgs ? { ...ev, imageUrl: imgs[0], images: imgs } : ev;
            }),
            notices: (prevData.notices || []).map((nt: Record<string, any>) => {
              const imgs = noticesMap[String(nt.id)];
              return imgs ? { ...nt, imageUrl: imgs[0], images: imgs } : nt;
            }),
            news: (prevData.news || []).map((nw: Record<string, any>) => {
              const imgs = newsMap[String(nw.id)];
              return imgs ? { ...nw, imageUrl: imgs[0], images: imgs } : nw;
            }),
            settings: nextSettings,
          },
        };
        const encodedBoot = buildPrecomputedPayload(hydratedBody);
        const updatedNow = Date.now();
        publicBootstrapCache = {
          body: hydratedBody,
          ...encodedBoot,
          freshUntil: updatedNow + BOOTSTRAP_CACHE_TTL_MS,
          staleUntil: updatedNow + BOOTSTRAP_STALE_TTL_MS,
        };
      }
      return entry;
    } catch (err) {
      console.error('Warm media manifest error:', err);
      return null;
    } finally {
      mediaWarmupPromise = null;
      mediaBgRefreshing = false;
    }
  })();

  return mediaWarmupPromise;
}

async function warmMediaManifestCache(forceFresh = false): Promise<MediaManifestCacheEntry | null> {
  if (!supabase) return null;
  const now = Date.now();
  if (!forceFresh && mediaManifestErrorCooldownUntil > now) {
    return mediaManifestCache;
  }
  if (!forceFresh && MEDIA_MANIFEST_TTL_MS > 0 && mediaManifestCache && mediaManifestCache.staleUntil > now) {
    if (mediaManifestCache.freshUntil <= now && !mediaBgRefreshing && !mediaWarmupPromise) {
      mediaBgRefreshing = true;
      void runMediaManifestQuery(cacheEpoch).catch(() => undefined);
    }
    return mediaManifestCache;
  }
  if (mediaWarmupPromise) {
    return mediaWarmupPromise;
  }
  return runMediaManifestQuery(cacheEpoch);
}

function mapBootstrapMemberRow(
  row: Record<string, any>,
  photoUrl?: string,
  extrasBloodGroups?: Record<string, string>,
  extrasUsernames?: Record<string, string>,
  extrasReferrals?: Record<string, StoredMemberReferral>,
  isStaff = false,
) {
  const bloodGroup =
    cleanBloodGroup(row.blood_group) || cleanBloodGroup(extrasBloodGroups?.[String(row.id)]);
  const username = extrasUsernames?.[String(row.id)] || undefined;
  const refInfo = extrasReferrals?.[String(row.id)];
  return {
    id: row.id,
    memberNo: row.member_no,
    name: row.name,
    age: row.age,
    profession: row.profession,
    area: row.area,
    bloodGroup,
    education: row.education || undefined,
    phone: isStaff ? row.phone || undefined : undefined,
    hasPhone: Boolean(row.phone && String(row.phone).trim()),
    email: isStaff ? row.email || undefined : undefined,
    hobbies: row.hobbies || undefined,
    about: row.about || undefined,
    photoUrl,
    photoVisible: true,
    joinedAt: row.joined_at,
    username,
    ...(refInfo
      ? {
          referredByMemberId: refInfo.referrerId,
          referredByMemberNo: refInfo.referrerMemberNo,
          referredByName: refInfo.referrerName,
        }
      : {}),
  };
}

interface MemberPinResetRecord {
  pinHash: string;
  expiresAt: number;
  attempts: number;
  requestedAt: number;
  targetEmail?: string;
}

interface LiveChatThreadMeta {
  memberId?: string;
  memberNo?: string;
  memberName?: string;
  visitorMemberNo?: string;
  adminDeletedAt?: string;
  visitorExpiresAt?: string;
}

interface StoredDmThreadState {
  status: 'pending' | 'accepted' | 'rejected';
  initiatorId: string;
  recipientId: string;
  updatedAt: string;
  actedBy?: string;
}

interface StoredMemberReferral {
  referrerId: string;
  referrerMemberNo: string;
  referrerName: string;
  referredAt?: string;
}

interface StoredSiteExtras {
  slogans?: string[];
  constitution?: string;
  memberBloodGroups?: Record<string, string>;
  // Share-only usernames (stored in extras so members table remains unchanged)
  memberUsernames?: Record<string, string>;
  // Strictly server-side member auth credentials (never exposed in bootstrap/public APIs)
  memberAuthHashes?: Record<string, string>;
  memberAuthVersions?: Record<string, number>;
  memberPinResets?: Record<string, MemberPinResetRecord>;
  passwordResetRequests?: Array<{
    id: string;
    memberId?: string;
    memberNo?: string;
    name?: string;
    email?: string;
    source: 'login' | 'live_chat';
    note?: string;
    createdAt: string;
    status: 'pending' | 'resolved';
    resolvedAt?: string;
    resolvedBy?: string;
  }>;
  liveChatThreadMeta?: Record<string, LiveChatThreadMeta>;
  memberDmThreadStates?: Record<string, StoredDmThreadState>;
  memberReferrals?: Record<string, StoredMemberReferral>;
  // Maps lowercase moderator username -> canonical BD division name (empty/absent = general moderator)
  staffDivisions?: Record<string, string>;
  referralBackfillNazmulCks101Done?: boolean;
  referralCapNazmul579Done?: boolean;
  noisySignupNotifsCleanedDone?: boolean;
  allMemberPhotosVisibleDone?: boolean;
  headlineTicker?: {
    enabled: boolean;
    customHeadlines: string[];
    selectedNoticeIds: string[];
    selectedEventIds: string[];
    selectedNewsIds: string[];
    includeLatestNotices?: boolean;
    includeLatestEvents?: boolean;
    includeLatestNews?: boolean;
  };
}

async function fetchFreshSiteExtras(): Promise<StoredSiteExtras> {
  if (!supabase) return {};
  if (siteExtrasInFlight) return siteExtrasInFlight;
  const startEpoch = cacheEpoch;
  siteExtrasInFlight = (async () => {
    try {
      const { data, error } = await supabase
        .from('moderator_activities')
        .select('after_data')
        .eq('id', 'sys_site_extras_v1')
        .maybeSingle();
      if (error || !data?.after_data || typeof data.after_data !== 'object') {
        return siteExtrasCache?.data || {};
      }
      const parsed = data.after_data as StoredSiteExtras;
      if (cacheEpoch === startEpoch) {
        const now = Date.now();
        siteExtrasCache = {
          data: parsed,
          freshUntil: now + SITE_EXTRAS_CACHE_TTL_MS,
          staleUntil: now + SITE_EXTRAS_STALE_TTL_MS,
        };
      }
      return parsed;
    } catch {
      return siteExtrasCache?.data || {};
    } finally {
      siteExtrasInFlight = null;
      siteExtrasBgRefreshing = false;
    }
  })();
  return siteExtrasInFlight;
}

async function loadSiteExtras(bypassCache = false): Promise<StoredSiteExtras> {
  if (!supabase) return {};
  const now = Date.now();
  if (!bypassCache && siteExtrasCache && siteExtrasCache.staleUntil > now) {
    if (siteExtrasCache.freshUntil <= now && !siteExtrasBgRefreshing && !siteExtrasInFlight) {
      siteExtrasBgRefreshing = true;
      void fetchFreshSiteExtras().catch(() => undefined);
    }
    return siteExtrasCache.data;
  }
  return fetchFreshSiteExtras();
}

async function saveSiteExtras(patch: Partial<StoredSiteExtras>): Promise<boolean> {
  if (!supabase) return false;
  siteExtrasCache = null;
  siteExtrasInFlight = null;
  const current = await loadSiteExtras(true);
  const next: StoredSiteExtras = { ...current, ...patch };
  const { error } = await supabase.from('moderator_activities').upsert({
    id: 'sys_site_extras_v1',
    actor_username: 'system',
    action: 'update',
    entity_type: 'site_config_extra',
    entity_id: 'site_extras',
    summary: 'Site Config Extras',
    after_data: next,
    expires_at: new Date(Date.now() + 1000 * 60 * 60 * 24 * 3650).toISOString(),
  });
  if (!error) {
    const now = Date.now();
    siteExtrasCache = {
      data: next,
      freshUntil: now + SITE_EXTRAS_CACHE_TTL_MS,
      staleUntil: now + SITE_EXTRAS_STALE_TTL_MS,
    };
  }
  return !error;
}

async function saveMemberBloodGroupExtra(memberId: string, bloodGroup: string | null): Promise<boolean> {
  const current = await loadSiteExtras(true);
  const nextMap: Record<string, string> = { ...(current.memberBloodGroups || {}) };
  if (bloodGroup) {
    nextMap[memberId] = bloodGroup;
  } else {
    delete nextMap[memberId];
  }
  return saveSiteExtras({ memberBloodGroups: nextMap });
}

type ContentViewKind = 'notice' | 'event' | 'news' | 'notification';
type ContentViewsStore = Record<ContentViewKind, Record<string, number>>;

const CONTENT_VIEW_KINDS: readonly ContentViewKind[] = ['notice', 'event', 'news', 'notification'];
const CONTENT_VIEW_KIND_SET = new Set<string>(CONTENT_VIEW_KINDS);
let contentViewsCache: { data: ContentViewsStore; freshUntil: number; staleUntil: number } | null = null;
let contentViewsInFlight: Promise<ContentViewsStore> | null = null;
let contentViewsBgRefreshing = false;
let contentViewsWriteQueue: Promise<void> = Promise.resolve();

function createEmptyContentViewsStore(): ContentViewsStore {
  return {
    notice: {},
    event: {},
    news: {},
    notification: {},
  };
}

function normalizeContentViewsStore(raw: unknown): ContentViewsStore {
  const out = createEmptyContentViewsStore();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const obj = raw as Record<string, unknown>;
  for (const kind of CONTENT_VIEW_KINDS) {
    const bucket = obj[kind];
    if (!bucket || typeof bucket !== 'object' || Array.isArray(bucket)) continue;
    for (const [id, count] of Object.entries(bucket as Record<string, unknown>)) {
      if (!id || id.length > 80) continue;
      const num = Math.floor(Number(count) || 0);
      if (num > 0) {
        out[kind][id] = num;
      }
    }
  }
  return out;
}

async function fetchFreshContentViews(): Promise<ContentViewsStore> {
  if (!supabase) return createEmptyContentViewsStore();
  if (contentViewsInFlight) return contentViewsInFlight;
  contentViewsInFlight = (async () => {
    try {
      const { data, error } = await supabase
        .from('moderator_activities')
        .select('after_data')
        .eq('id', 'sys_content_views_v1')
        .maybeSingle();
      if (error || !data?.after_data || typeof data.after_data !== 'object') {
        return contentViewsCache?.data || createEmptyContentViewsStore();
      }
      const parsed = normalizeContentViewsStore(data.after_data);
      const now = Date.now();
      contentViewsCache = {
        data: parsed,
        freshUntil: now + CONTENT_VIEWS_CACHE_TTL_MS,
        staleUntil: now + CONTENT_VIEWS_STALE_TTL_MS,
      };
      return parsed;
    } catch {
      return contentViewsCache?.data || createEmptyContentViewsStore();
    } finally {
      contentViewsInFlight = null;
      contentViewsBgRefreshing = false;
    }
  })();
  return contentViewsInFlight;
}

async function loadContentViews(bypassCache = false): Promise<ContentViewsStore> {
  if (!supabase) return createEmptyContentViewsStore();
  const now = Date.now();
  if (!bypassCache && contentViewsCache && contentViewsCache.staleUntil > now) {
    if (contentViewsCache.freshUntil <= now && !contentViewsBgRefreshing && !contentViewsInFlight) {
      contentViewsBgRefreshing = true;
      void fetchFreshContentViews().catch(() => undefined);
    }
    return contentViewsCache.data;
  }
  return fetchFreshContentViews();
}

const pendingViewDeltas = new Map<string, { kind: ContentViewKind; id: string; delta: number }>();
let pendingViewFlushTimer: ReturnType<typeof setTimeout> | null = null;
const VIEW_FLUSH_INTERVAL_MS = IS_SERVERLESS ? 120_000 : 300_000;
const VIEW_FLUSH_THRESHOLD = 40;

async function flushPendingContentViews(): Promise<void> {
  if (pendingViewFlushTimer) {
    clearTimeout(pendingViewFlushTimer);
    pendingViewFlushTimer = null;
  }
  if (!supabase || pendingViewDeltas.size === 0) return;

  const batch = Array.from(pendingViewDeltas.values());
  pendingViewDeltas.clear();

  const run = contentViewsWriteQueue.then(async () => {
    const current = await loadContentViews(false);
    const next: ContentViewsStore = {
      notice: { ...current.notice },
      event: { ...current.event },
      news: { ...current.news },
      notification: { ...current.notification },
    };

    for (const item of batch) {
      next[item.kind][item.id] = (next[item.kind][item.id] || 0) + item.delta;
    }

    const { error } = await supabase!.from('moderator_activities').upsert({
      id: 'sys_content_views_v1',
      actor_username: 'system',
      action: 'update',
      entity_type: 'site_views_store',
      entity_id: 'content_views',
      summary: 'Content View Counts',
      after_data: next,
      expires_at: new Date(Date.now() + 1000 * 60 * 60 * 24 * 3650).toISOString(),
    });

    if (!error) {
      const now = Date.now();
      contentViewsCache = {
        data: next,
        freshUntil: now + CONTENT_VIEWS_CACHE_TTL_MS,
        staleUntil: now + CONTENT_VIEWS_STALE_TTL_MS,
      };
      // IMPORTANT: Do NOT wipe publicBootstrapCache on routine view-count flushes!
    } else {
      // Re-queue failed deltas safely
      for (const item of batch) {
        const key = `${item.kind}:${item.id}`;
        const prev = pendingViewDeltas.get(key);
        pendingViewDeltas.set(key, {
          kind: item.kind,
          id: item.id,
          delta: (prev?.delta || 0) + item.delta,
        });
      }
    }
  });

  contentViewsWriteQueue = run.catch(() => undefined);
  await run;
}

async function incrementContentViewsBatch(
  items: Array<{ kind: ContentViewKind; id: string }>,
): Promise<Array<{ kind: ContentViewKind; id: string; viewCount: number }>> {
  if (!supabase || items.length === 0) return [];
  const base = contentViewsCache?.data || createEmptyContentViewsStore();
  const recorded: Array<{ kind: ContentViewKind; id: string; viewCount: number }> = [];

  for (const item of items) {
    const key = `${item.kind}:${item.id}`;
    const prev = pendingViewDeltas.get(key);
    const nextDelta = (prev?.delta || 0) + 1;
    pendingViewDeltas.set(key, { kind: item.kind, id: item.id, delta: nextDelta });
    recorded.push({
      kind: item.kind,
      id: item.id,
      viewCount: (base[item.kind][item.id] || 0) + nextDelta,
    });
  }

  // Update cached view counts immediately in RAM so responses stay live
  if (contentViewsCache) {
    const now = Date.now();
    const updated: ContentViewsStore = {
      notice: { ...contentViewsCache.data.notice },
      event: { ...contentViewsCache.data.event },
      news: { ...contentViewsCache.data.news },
      notification: { ...contentViewsCache.data.notification },
    };
    for (const item of items) {
      updated[item.kind][item.id] = (updated[item.kind][item.id] || 0) + 1;
    }
    contentViewsCache = {
      data: updated,
      freshUntil: Math.max(contentViewsCache.freshUntil, now + 30_000),
      staleUntil: contentViewsCache.staleUntil,
    };
  }

  if (pendingViewDeltas.size >= VIEW_FLUSH_THRESHOLD) {
    void flushPendingContentViews();
  } else if (!pendingViewFlushTimer) {
    pendingViewFlushTimer = setTimeout(() => {
      void flushPendingContentViews();
    }, VIEW_FLUSH_INTERVAL_MS);
  }

  return recorded;
}

type BootstrapPayloadBody = {
  configured: true;
  hasAdmins: boolean;
  schemaPending: boolean;
  mediaPending: boolean;
  syncRev?: string;
  mediaRev?: string;
  currentAdmin: string | null;
  currentRole: 'admin' | 'moderator' | null;
  currentDivision?: string | null;
  syncHashes: {
    settings: string;
    payments: string;
    contactMessages?: string;
  };
  data: {
    members: any[];
    committees: any[];
    events: any[];
    notices: any[];
    news: any[];
    notifications: any[];
    polls: any[];
    payments: any[];
    contactMessages: any[];
    settings: Record<string, any>;
  };
};

async function fetchFreshBootstrapPayload(options: {
  isStaff: boolean;
  staffSession: StaffSession | null;
  startEpoch: number;
}): Promise<BootstrapFetchResult> {
  if (!supabase) {
    return { kind: 'error', status: 200, body: { configured: false } };
  }
  const { isStaff, staffSession, startEpoch } = options;

  const returnStaleOrTransient = (errLike?: { code?: string; message?: string } | null): BootstrapFetchResult => {
    if (!isStaff && publicBootstrapCache) {
      return {
        kind: 'ok',
        payload: publicBootstrapCache.body as BootstrapPayloadBody,
        cacheEntry: publicBootstrapCache,
      };
    }
    if (errLike) {
      console.warn('Supabase bootstrap transient issue:', errLike.code || 'TIMEOUT', errLike.message);
    }
    return {
      kind: 'error',
      status: 503,
      body: {
        configured: true,
        transient: true,
        error: 'সার্ভার সাময়িকভাবে ব্যস্ত, কিছুক্ষণ পর আবার চেষ্টা করুন',
      },
    };
  };

  try {
    let schemaPending = false;
    const QUERY_TIMEOUT_MS = IS_SERVERLESS ? 5_000 : 7_000;
    const SECONDARY_TIMEOUT_MS = IS_SERVERLESS ? 3_500 : 5_000;
    const timeoutErr = { data: null, error: { code: 'TIMEOUT', message: 'upstream request timeout' } };

    const memberTextFields =
      'id, member_no, name, age, profession, area, education, phone, email, hobbies, about, photo_visible, joined_at';
    const eventTextFields =
      eventsSelectMode === 'minimal'
        ? 'id, title, description, date, time, location, rsvp_count'
        : 'id, title, description, date, time, location, pdf_name, rsvp_count';
    const noticeTextFields =
      noticesSelectMode === 'minimal'
        ? 'id, title, description, date, time, location'
        : 'id, title, description, date, time, location, pdf_name';

    // Wave 1: essential text & structure only (NO logo_url / hero_images blobs in bootstrap)
    const [
      membersPrimaryRes,
      committeesRes,
      eventsPrimaryRes,
      noticesPrimaryRes,
      settingsRes,
    ] = await Promise.all([
      withQueryTimeout(
        supabase
          .from('members')
          .select(`${memberTextFields}, blood_group`)
          .order('created_at', { ascending: false })
          .limit(2000),
        QUERY_TIMEOUT_MS,
        timeoutErr as any,
      ),
      withQueryTimeout(
        supabase
          .from('committees')
          .select('id, name, description, term, assignments')
          .order('created_at', { ascending: true })
          .limit(200),
        QUERY_TIMEOUT_MS,
        timeoutErr as any,
      ),
      withQueryTimeout(
        supabase
          .from('events')
          .select(eventTextFields)
          .order('created_at', { ascending: false })
          .limit(200),
        QUERY_TIMEOUT_MS,
        timeoutErr as any,
      ),
      withQueryTimeout(
        supabase
          .from('notices')
          .select(noticeTextFields)
          .order('created_at', { ascending: false })
          .limit(300),
        QUERY_TIMEOUT_MS,
        timeoutErr as any,
      ),
      withQueryTimeout(
        supabase
          .from('site_settings')
          .select('id, app_download_url, facebook_url, designer_credit')
          .eq('id', 1)
          .maybeSingle(),
        QUERY_TIMEOUT_MS,
        timeoutErr as any,
      ),
    ]);

    // Fail fast if Wave 1 hit a transient upstream timeout (avoid wasting another wave)
    const wave1Err =
      membersPrimaryRes.error ||
      committeesRes.error ||
      eventsPrimaryRes.error ||
      noticesPrimaryRes.error ||
      settingsRes.error;
    if (wave1Err && isTransientUpstreamError(wave1Err)) {
      return returnStaleOrTransient(wave1Err);
    }

    // Wave 2: secondary & optional data (keeps peak simultaneous DB connections low)
    const cachedExtrasFallback: StoredSiteExtras = siteExtrasCache?.data || {};
    const cachedPollsFallback: { polls: any[]; schemaPending: boolean } = pollsCache?.data || {
      polls: [],
      schemaPending: false,
    };
    const cachedViewsFallback: ContentViewsStore = contentViewsCache?.data || createEmptyContentViewsStore();

    const [
      newsPrimaryRes,
      notifsRes,
      paymentsRes,
      adminsSampleRes,
      contactRes,
      siteExtras,
      pollsBundle,
      contentViews,
    ] = await Promise.all([
      withQueryTimeout(
        supabase
          .from('news')
          .select('id, title, summary, content, category, author, published_at')
          .order('published_at', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(200),
        SECONDARY_TIMEOUT_MS,
        timeoutErr as any,
      ),
      withQueryTimeout(
        supabase
          .from('notifications')
          .select('id, title, message, created_at, link')
          .order('inserted_at', { ascending: false })
          .limit(30),
        SECONDARY_TIMEOUT_MS,
        timeoutErr as any,
      ),
      withQueryTimeout(
        supabase.from('payments').select('id, label, number, type, accent_hex'),
        SECONDARY_TIMEOUT_MS,
        timeoutErr as any,
      ),
      hasAdminsConfirmed || Boolean(ENV_ADMIN_PASSWORD)
        ? Promise.resolve({ data: [{ id: 'cached' }], error: null })
        : withQueryTimeout(
            supabase.from('admins').select('id').limit(1),
            SECONDARY_TIMEOUT_MS,
            timeoutErr as any,
          ),
      isStaff
        ? withQueryTimeout(
            supabase
              .from('contact_messages')
              .select('id, name, email, message, created_at')
              .order('inserted_at', { ascending: false })
              .limit(300),
            SECONDARY_TIMEOUT_MS,
            timeoutErr as any,
          )
        : Promise.resolve({ data: [], error: null }),
      withQueryTimeout(loadSiteExtras(), SECONDARY_TIMEOUT_MS, cachedExtrasFallback),
      withQueryTimeout(loadAllPollsWithVotes(), SECONDARY_TIMEOUT_MS, cachedPollsFallback),
      withQueryTimeout(loadContentViews(), SECONDARY_TIMEOUT_MS, cachedViewsFallback),
    ]);

    let membersRes: { data: Record<string, any>[] | null; error: any } = membersPrimaryRes as any;
    if (membersRes.error && isMissingSchemaError(membersRes.error)) {
      membersRes = await withQueryTimeout(
        supabase
          .from('members')
          .select(memberTextFields)
          .order('created_at', { ascending: false })
          .limit(2000),
        QUERY_TIMEOUT_MS,
        timeoutErr as any,
      );
    }

    let eventsRes: { data: Record<string, any>[] | null; error: any } = eventsPrimaryRes as any;
    if (eventsRes.error && isMissingSchemaError(eventsRes.error)) {
      eventsSelectMode = 'minimal';
      schemaPending = true;
      eventsRes = await withQueryTimeout(
        supabase
          .from('events')
          .select('id, title, description, date, time, location, rsvp_count')
          .order('created_at', { ascending: false })
          .limit(200),
        QUERY_TIMEOUT_MS,
        timeoutErr as any,
      );
    }

    let noticesRes: { data: Record<string, any>[] | null; error: any } = noticesPrimaryRes as any;
    if (noticesRes.error && isMissingSchemaError(noticesRes.error)) {
      noticesSelectMode = 'minimal';
      schemaPending = true;
      noticesRes = await withQueryTimeout(
        supabase
          .from('notices')
          .select('id, title, description, date, time, location')
          .order('created_at', { ascending: false })
          .limit(300),
        QUERY_TIMEOUT_MS,
        timeoutErr as any,
      );
    }

    let newsRows: Record<string, any>[] = [];
    if (newsPrimaryRes.error) {
      if (isMissingSchemaError(newsPrimaryRes.error)) {
        schemaPending = true;
      }
    } else {
      newsRows = newsPrimaryRes.data || [];
    }

    const firstCoreError =
      membersRes.error ||
      committeesRes.error ||
      eventsRes.error ||
      noticesRes.error ||
      notifsRes.error ||
      paymentsRes.error ||
      settingsRes.error ||
      adminsSampleRes.error ||
      contactRes.error;

    if (firstCoreError) {
      if (isD1QuotaError(firstCoreError)) {
        console.error('D1 quota exceeded during bootstrap:', summarizeUpstreamError(firstCoreError));
        const fallback = returnStaleOrTransient(firstCoreError);
        if (fallback.kind === 'ok' || fallback.status === 200) return fallback;
        return {
          kind: 'error',
          status: 503,
          body: {
            configured: true,
            quotaExceeded: true,
            error:
              'Cloudflare D1 ফ্রি প্ল্যানের দৈনিক Row Read সীমা শেষ হয়ে গেছে। রাত ১২:০০ UTC-তে (বাংলাদেশ সময় সকাল ৬:০০টা) সীমা রিসেট হবে অথবা Cloudflare ড্যাশবোর্ড থেকে প্ল্যান আপগ্রেড করুন।',
          },
        };
      }
      if (isTransientUpstreamError(firstCoreError)) {
        return returnStaleOrTransient(firstCoreError);
      }
      if (isInvalidApiKeyError(firstCoreError)) {
        console.error('Supabase bootstrap auth error:', summarizeUpstreamError(firstCoreError));
        return {
          kind: 'error',
          status: 503,
          body: {
            configured: true,
            authError: true,
            error:
              DB_PROVIDER === 'd1'
                ? 'Cloudflare D1 API টোকেন বা Database ID সঠিক নয়। CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_D1_DATABASE_ID ও CLOUDFLARE_API_TOKEN আবার যাচাই করুন।'
                : 'Supabase API key সঠিক নয় অথবা নতুন প্রজেক্টের সাথে মিলছে না। SUPABASE_URL ও SUPABASE_SERVICE_ROLE_KEY আবার যাচাই করুন।',
          },
        };
      }
      console.error('Supabase bootstrap error:', firstCoreError.code, firstCoreError.message);
      return { kind: 'error', status: 200, body: { configured: false, schemaPending: true } };
    }

    const nowMedia = Date.now();
    const warmManifest =
      MEDIA_MANIFEST_TTL_MS > 0 && mediaManifestCache && mediaManifestCache.staleUntil > nowMedia
        ? mediaManifestCache
        : null;
    const mediaPending = !warmManifest;
    if (mediaPending && MEDIA_MANIFEST_TTL_MS > 0) {
      void warmMediaManifestCache().catch(() => undefined);
    } else if (warmManifest && warmManifest.freshUntil <= nowMedia && !mediaBgRefreshing && !mediaWarmupPromise) {
      mediaBgRefreshing = true;
      void runMediaManifestQuery(cacheEpoch).catch(() => undefined);
    }

    const memberPhotoMap = warmManifest
      ? isStaff
        ? warmManifest.staffMembers
        : warmManifest.publicManifest.members
      : {};
    const eventImgMap = warmManifest ? warmManifest.publicManifest.events : {};
    const noticeImgMap = warmManifest ? warmManifest.publicManifest.notices : {};
    const newsImgMap = warmManifest ? warmManifest.publicManifest.news : {};

    const heroImages = warmManifest?.publicManifest.settings.heroImages || [];
    const logoUrl = warmManifest?.publicManifest.settings.logoUrl;

    const hasAdmins =
      hasAdminsConfirmed ||
      Boolean(ENV_ADMIN_PASSWORD) ||
      (Array.isArray(adminsSampleRes.data) && adminsSampleRes.data.length > 0);
    if (hasAdmins) {
      hasAdminsConfirmed = true;
    }

    const mappedPayments = (paymentsRes.data || []).map((p: Record<string, any>) => ({
      id: p.id,
      label: p.label,
      number: p.number,
      type: p.type,
      accentHex: p.accent_hex || '#1D4ED8',
    }));
    const mappedContactMessages = isStaff
      ? (contactRes.data || []).map((m: Record<string, any>) => ({
          id: m.id,
          name: m.name,
          email: m.email,
          message: m.message,
          createdAt: m.created_at,
        }))
      : [];
    const mappedSettings = settingsRes.data
      ? {
          logoUrl,
          heroImages,
          appDownloadUrl: settingsRes.data.app_download_url || '',
          facebookUrl:
            settingsRes.data.facebook_url &&
            settingsRes.data.facebook_url !== 'https://www.facebook.com/profile.php?id=61576054679841'
              ? settingsRes.data.facebook_url
              : 'https://www.facebook.com/cirokumarsanghabd',
          designerCredit: settingsRes.data.designer_credit || 'ডিজাইনারঃ মোঃ নাজমুল সেখ',
          ...(Array.isArray(siteExtras.slogans) ? { slogans: siteExtras.slogans } : {}),
          ...(siteExtras.headlineTicker ? { headlineTicker: siteExtras.headlineTicker } : {}),
          ...(typeof siteExtras.constitution === 'string' && siteExtras.constitution.trim()
            ? { constitution: siteExtras.constitution }
            : {}),
        }
      : {
          heroImages: [],
          appDownloadUrl: '',
          facebookUrl: 'https://www.facebook.com/cirokumarsanghabd',
          designerCredit: 'ডিজাইনারঃ মোঃ নাজমুল সেখ',
          ...(Array.isArray(siteExtras.slogans) ? { slogans: siteExtras.slogans } : {}),
          ...(siteExtras.headlineTicker ? { headlineTicker: siteExtras.headlineTicker } : {}),
          ...(typeof siteExtras.constitution === 'string' && siteExtras.constitution.trim()
            ? { constitution: siteExtras.constitution }
            : {}),
        };

    const payload: BootstrapPayloadBody = {
      configured: true,
      hasAdmins,
      schemaPending,
      mediaPending,
      syncRev: currentSyncRev,
      mediaRev: currentMediaRev,
      currentAdmin: staffSession?.username || null,
      currentRole: staffSession?.role || null,
      currentDivision: staffSession?.division || null,
      syncHashes: {
        settings: hashSettings(mappedSettings),
        payments: hashPayments(mappedPayments),
        ...(isStaff ? { contactMessages: hashContactMessages(mappedContactMessages) } : {}),
      },
      data: {
        members: (membersRes.data || []).map((r: Record<string, any>) =>
          mapBootstrapMemberRow(
            r,
            memberPhotoMap[String(r.id)],
            siteExtras.memberBloodGroups,
            siteExtras.memberUsernames,
            siteExtras.memberReferrals,
            isStaff,
          ),
        ),
        committees: (committeesRes.data || []).map((c: Record<string, any>) => ({
          id: c.id,
          name: c.name,
          description: c.description || '',
          term: c.term || undefined,
          assignments: mapCommitteeAssignmentsForClient(String(c.id), c.assignments),
        })),
        events: (eventsRes.data || []).map((e: Record<string, any>) => {
          const imgs = eventImgMap[String(e.id)];
          return {
            id: e.id,
            title: e.title,
            description: e.description || '',
            date: e.date,
            time: e.time || '',
            location: e.location || '',
            imageUrl: imgs?.[0],
            images: imgs,
            pdfName: e.pdf_name || undefined,
            rsvpCount: Number(e.rsvp_count) || 0,
            viewCount: contentViews.event[String(e.id)] || 0,
          };
        }),
        notices: (noticesRes.data || []).map((n: Record<string, any>) => {
          const imgs = noticeImgMap[String(n.id)];
          return {
            id: n.id,
            title: n.title,
            description: n.description || '',
            date: n.date,
            time: n.time || undefined,
            location: n.location || undefined,
            imageUrl: imgs?.[0],
            images: imgs,
            pdfName: n.pdf_name || undefined,
            viewCount: contentViews.notice[String(n.id)] || 0,
          };
        }),
        news: newsRows.map((n: Record<string, any>) => {
          const imgs = newsImgMap[String(n.id)];
          return {
            id: n.id,
            title: n.title,
            summary: n.summary || '',
            content: n.content || '',
            category: n.category || 'সংবাদ',
            author: n.author || undefined,
            imageUrl: imgs?.[0],
            images: imgs,
            publishedAt: n.published_at || todayIso(),
            viewCount: contentViews.news[String(n.id)] || 0,
          };
        }),
        notifications: (notifsRes.data || []).map((n: Record<string, any>) => ({
          id: n.id,
          title: n.title,
          message: n.message,
          createdAt: n.created_at,
          read: false,
          link: n.link || undefined,
          viewCount: contentViews.notification[String(n.id)] || 0,
        })),
        polls: pollsBundle.polls,
        payments: mappedPayments,
        contactMessages: mappedContactMessages,
        settings: mappedSettings,
      },
    };

    if (!isStaff && cacheEpoch === startEpoch) {
      const encoded = buildPrecomputedPayload(payload);
      const now = Date.now();
      const cacheEntry: BootstrapCacheEntry = {
        body: payload,
        ...encoded,
        freshUntil: now + BOOTSTRAP_CACHE_TTL_MS,
        staleUntil: now + BOOTSTRAP_STALE_TTL_MS,
      };
      if (BOOTSTRAP_CACHE_TTL_MS > 0) {
        publicBootstrapCache = cacheEntry;
      }
      return {
        kind: 'ok',
        payload,
        cacheEntry,
      };
    }

    return { kind: 'ok', payload };
  } catch (err: any) {
    if (isTransientUpstreamError(err)) {
      return returnStaleOrTransient(err);
    }
    console.error('Bootstrap unexpected error:', err);
    return { kind: 'error', status: 500, body: { error: 'ডেটা লোড করতে সমস্যা হয়েছে' } };
  }
}

function triggerBackgroundPublicBootstrapRefresh(): void {
  if (!supabase || publicBootstrapBgRefreshing || publicBootstrapInFlight) return;
  publicBootstrapBgRefreshing = true;
  const startEpoch = cacheEpoch;
  void fetchFreshBootstrapPayload({
    isStaff: false,
    staffSession: null,
    startEpoch,
  })
    .catch(() => undefined)
    .finally(() => {
      publicBootstrapBgRefreshing = false;
    });
}

async function resolveBootstrapState(
  req: Request,
  res: Response,
): Promise<
  | { kind: 'ok'; payload: BootstrapPayloadBody; isStaff: boolean; hasAuthAttempt: boolean; cacheEntry?: BootstrapCacheEntry }
  | { kind: 'error'; status: number; body: Record<string, unknown> }
> {
  if (!supabase) {
    return { kind: 'error', status: 200, body: { configured: false } };
  }
  const resolvedAuth = await resolveStaffSessionWithMeta(req);
  const staffSession = resolvedAuth?.session || null;
  const isStaff = Boolean(staffSession);
  if (
    resolvedAuth &&
    resolvedAuth.viaCookie &&
    resolvedAuth.exp - Date.now() < SESSION_TTL_MS * 0.75
  ) {
    setSessionCookie(
      req,
      res,
      signSessionToken(resolvedAuth.session.username, resolvedAuth.session.role),
    );
  }

  const hasAuthAttempt =
    Boolean(req.headers.authorization) ||
    Boolean(parseCookieValue(req.headers.cookie, SESSION_COOKIE_NAME));

  if (IS_SERVERLESS && publicBootstrapCache) {
    await readSharedSyncRevision();
  }

  const now = Date.now();
  if (
    !isStaff &&
    !hasAuthAttempt &&
    BOOTSTRAP_CACHE_TTL_MS > 0 &&
    publicBootstrapCache &&
    publicBootstrapCache.staleUntil > now
  ) {
    if (publicBootstrapCache.freshUntil <= now) {
      triggerBackgroundPublicBootstrapRefresh();
    }
    return {
      kind: 'ok',
      payload: publicBootstrapCache.body as BootstrapPayloadBody,
      isStaff,
      hasAuthAttempt,
      cacheEntry: publicBootstrapCache,
    };
  }

  if (!isStaff && !hasAuthAttempt && publicBootstrapInFlight) {
    const awaited = await publicBootstrapInFlight;
    if (awaited.kind === 'error') {
      return awaited;
    }
    return {
      kind: 'ok',
      payload: awaited.payload,
      isStaff,
      hasAuthAttempt,
      cacheEntry: awaited.cacheEntry,
    };
  }

  const startEpoch = cacheEpoch;
  if (!isStaff && !hasAuthAttempt) {
    const pendingPromise = fetchFreshBootstrapPayload({
      isStaff: false,
      staffSession: null,
      startEpoch,
    }).finally(() => {
      if (publicBootstrapInFlight === pendingPromise) {
        publicBootstrapInFlight = null;
      }
    });
    publicBootstrapInFlight = pendingPromise;
    const result = await pendingPromise;
    if (result.kind === 'error') {
      return result;
    }
    return {
      kind: 'ok',
      payload: result.payload,
      isStaff,
      hasAuthAttempt,
      cacheEntry: result.cacheEntry,
    };
  }

  const direct = await fetchFreshBootstrapPayload({
    isStaff,
    staffSession,
    startEpoch,
  });
  if (direct.kind === 'error') {
    return direct;
  }
  return {
    kind: 'ok',
    payload: direct.payload,
    isStaff,
    hasAuthAttempt,
    cacheEntry: hasAuthAttempt ? undefined : direct.cacheEntry,
  };
}

// Health / bootstrap (text & structure first — zero image blobs queried from DB)
app.get('/api/db-status', (_req, res) => {
  const lastSyncSummary = lastDualSyncResult
    ? {
        ok: lastDualSyncResult.ok,
        winner: lastDualSyncResult.winner,
        dryRun: lastDualSyncResult.dryRun,
        primaryMembersBefore: lastDualSyncResult.primaryMembersBefore,
        backupMembersBefore: lastDualSyncResult.backupMembersBefore,
        backup2MembersBefore: lastDualSyncResult.backup2MembersBefore ?? null,
        primaryMembersAfter: lastDualSyncResult.primaryMembersAfter,
        backupMembersAfter: lastDualSyncResult.backupMembersAfter,
        backup2MembersAfter: lastDualSyncResult.backup2MembersAfter ?? null,
        copiedToBackup: lastDualSyncResult.tables.reduce((acc, t) => acc + t.copiedToBackup, 0),
        copiedToPrimary: lastDualSyncResult.tables.reduce((acc, t) => acc + t.copiedToPrimary, 0),
        skippedConflicts: lastDualSyncResult.tables.reduce((acc, t) => acc + t.skippedConflicts, 0),
        at: lastDualSyncAt,
        error: lastDualSyncResult.error || null,
      }
    : null;
  maybeRunHourlyD1AutoSync();
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    provider: DB_PROVIDER,
    ...getD1FailoverStatus(),
    memberCounts: lastDualMemberCounts,
    dualSyncInProgress,
    autoSyncIntervalMinutes: d1FailoverController ? 60 : null,
    nextAutoSyncAt: d1FailoverController
      ? new Date(lastAutoD1SyncAttemptMs + AUTO_D1_SYNC_INTERVAL_MS).toISOString()
      : null,
    lastSync: lastSyncSummary,
  });
});

// Protected hourly D1 sync trigger (accepts CRON_SECRET Bearer token OR Super Admin session)
app.get('/api/cron/sync-d1', requireSupabase, async (req, res) => {
  const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const cronOk = Boolean(CRON_SECRET && bearerToken && verifyConstantTime(bearerToken, CRON_SECRET));
  if (!cronOk) {
    const staff = await resolveStaffSession(req).catch(() => null);
    if (!staff || staff.role !== 'admin') {
      res.status(401).json({ ok: false, error: 'অনুমতি নেই' });
      return;
    }
  }
  if (!d1FailoverController) {
    res.status(400).json({ ok: false, error: 'ব্যাকাপ Cloudflare D1 কনফিগার করা হয়নি।' });
    return;
  }
  lastAutoD1SyncAttemptMs = Date.now();
  const result = await runDualD1Sync({ dryRun: false });
  if (result.ok) {
    invalidateBootstrapCache();
  }
  res.status(result.ok ? 200 : 409).json(result);
});

app.get('/api/admin/dual-d1-counts', requireSupabase, requireSuperAdmin, async (_req, res) => {
  if (!d1FailoverController) {
    res.status(400).json({ error: 'ব্যাকাপ Cloudflare D1 কনফিগার করা হয়নি।' });
    return;
  }
  const counts = await d1FailoverController.getCounts();
  lastDualMemberCounts = counts;
  res.json({
    ...counts,
    status: getD1FailoverStatus(),
  });
});

app.post('/api/admin/sync-dual-d1', requireSupabase, requireSuperAdmin, async (req, res) => {
  if (!d1FailoverController) {
    res.status(400).json({ error: 'ব্যাকাপ Cloudflare D1 কনফিগার করা হয়নি।' });
    return;
  }
  const dryRun = req.body?.dryRun === true;
  const result = await runDualD1Sync({ dryRun });
  if (result.ok && !dryRun) {
    invalidateBootstrapCache();
  }
  res.status(result.ok ? 200 : 409).json(result);
});

app.get('/api/bootstrap', async (req, res) => {
  const result = await resolveBootstrapState(req, res);
  if (result.kind === 'error') {
    res.setHeader('Cache-Control', 'no-store');
    res.status(result.status).json(result.body);
    return;
  }
  if (!result.isStaff && !result.hasAuthAttempt) {
    // Public bootstrap response: Edge CDN caches 15m with 2h SWR to drastically reduce D1 row reads
    res.setHeader('CDN-Cache-Control', 'public, s-maxage=900, stale-while-revalidate=7200');
    res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=900, stale-while-revalidate=7200');
    sendCompressedJson(
      req,
      res,
      result.payload,
      'public, max-age=30, s-maxage=900, stale-while-revalidate=7200',
      result.cacheEntry,
      'Accept-Encoding',
    );
    return;
  }
  sendCompressedJson(
    req,
    res,
    result.payload,
    'private, no-store',
    undefined,
    'Cookie, Authorization, Accept-Encoding',
  );
});

function sanitizeClientHashMap(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  const entries = Object.entries(raw as Record<string, unknown>);
  for (let i = 0; i < entries.length && i < 4000; i += 1) {
    const [k, v] = entries[i];
    if (typeof k === 'string' && k.length > 0 && k.length <= 100 && typeof v === 'string' && v.length <= 40) {
      out[k] = v;
    }
  }
  return out;
}

function buildCollectionDelta<T extends { id: string }>(
  serverItems: T[],
  clientMap: Record<string, string>,
  hashFn: (item: T) => string,
  mediaPending: boolean,
): CollectionDelta<T> | undefined {
  const serverIds = new Set<string>();
  const upserted: T[] = [];
  const order: string[] = [];

  for (const item of serverItems) {
    serverIds.add(item.id);
    order.push(item.id);
    const sHash = hashFn(item);
    if (!hashesMatch(sHash, clientMap[item.id], mediaPending)) {
      upserted.push(item);
    }
  }

  const removedIds: string[] = [];
  for (const cid of Object.keys(clientMap)) {
    if (!serverIds.has(cid)) {
      removedIds.push(cid);
    }
  }

  if (upserted.length === 0 && removedIds.length === 0) {
    return undefined;
  }
  return { upserted, removedIds, order };
}

// Incremental Delta Sync: compares client browser-cached record hashes & returns ONLY new/changed items
app.post('/api/bootstrap-delta', async (req, res) => {
  const result = await resolveBootstrapState(req, res);
  if (result.kind === 'error') {
    res.status(result.status).json(result.body);
    return;
  }

  const { payload, isStaff } = result;
  const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, any>) : {};
  const collections =
    body.collections && typeof body.collections === 'object' ? (body.collections as Record<string, unknown>) : {};

  const deltas: NonNullable<BootstrapDeltaResponse['deltas']> = {};

  const membersDelta = buildCollectionDelta(
    payload.data.members,
    sanitizeClientHashMap(collections.members),
    hashMember,
    payload.mediaPending,
  );
  if (membersDelta) deltas.members = membersDelta;

  const committeesDelta = buildCollectionDelta(
    payload.data.committees,
    sanitizeClientHashMap(collections.committees),
    hashCommittee,
    payload.mediaPending,
  );
  if (committeesDelta) deltas.committees = committeesDelta;

  const eventsDelta = buildCollectionDelta(
    payload.data.events,
    sanitizeClientHashMap(collections.events),
    hashEvent,
    payload.mediaPending,
  );
  if (eventsDelta) deltas.events = eventsDelta;

  const noticesDelta = buildCollectionDelta(
    payload.data.notices,
    sanitizeClientHashMap(collections.notices),
    hashNotice,
    payload.mediaPending,
  );
  if (noticesDelta) deltas.notices = noticesDelta;

  const newsDelta = buildCollectionDelta(
    payload.data.news,
    sanitizeClientHashMap(collections.news),
    hashNews,
    payload.mediaPending,
  );
  if (newsDelta) deltas.news = newsDelta;

  const notificationsDelta = buildCollectionDelta(
    payload.data.notifications,
    sanitizeClientHashMap(collections.notifications),
    hashNotification,
    payload.mediaPending,
  );
  if (notificationsDelta) deltas.notifications = notificationsDelta;

  const pollsDelta = buildCollectionDelta(
    payload.data.polls,
    sanitizeClientHashMap(collections.polls),
    hashPoll,
    payload.mediaPending,
  );
  if (pollsDelta) deltas.polls = pollsDelta;

  const clientPaymentsHash = typeof body.paymentsHash === 'string' ? body.paymentsHash : '';
  if (payload.syncHashes.payments !== clientPaymentsHash) {
    deltas.payments = payload.data.payments;
  }

  const clientSettingsHash = typeof body.settingsHash === 'string' ? body.settingsHash : '';
  const settingsChanged = payload.mediaPending
    ? splitSyncHash(payload.syncHashes.settings).text !== splitSyncHash(clientSettingsHash).text
    : payload.syncHashes.settings !== clientSettingsHash;
  if (settingsChanged) {
    deltas.settings = payload.data.settings as any;
  }

  if (isStaff) {
    const clientContactHash =
      typeof body.contactMessagesHash === 'string' ? body.contactMessagesHash : '';
    if (payload.syncHashes.contactMessages !== clientContactHash) {
      deltas.contactMessages = payload.data.contactMessages;
    }
  }

  const metaChanged =
    Boolean(body.hasAdmins) !== payload.hasAdmins ||
    Boolean(body.schemaPending) !== payload.schemaPending;
  const hasEntityDeltas = Object.keys(deltas).length > 0;

  if (!hasEntityDeltas && !metaChanged) {
    const unchangedResp: BootstrapDeltaResponse = {
      configured: true,
      unchanged: true,
      hasAdmins: payload.hasAdmins,
      schemaPending: payload.schemaPending,
      mediaPending: payload.mediaPending,
      syncRev: currentSyncRev,
      mediaRev: currentMediaRev,
      currentAdmin: payload.currentAdmin,
      currentRole: payload.currentRole,
      currentDivision: payload.currentDivision || null,
    };
    sendCompressedJson(
      req,
      res,
      unchangedResp,
      'private, no-store',
      undefined,
      'Cookie, Authorization, Accept-Encoding',
    );
    return;
  }

  const deltaResp: BootstrapDeltaResponse = {
    configured: true,
    unchanged: false,
    hasAdmins: payload.hasAdmins,
    schemaPending: payload.schemaPending,
    mediaPending: payload.mediaPending,
    syncRev: currentSyncRev,
    mediaRev: currentMediaRev,
    currentAdmin: payload.currentAdmin,
    currentRole: payload.currentRole,
    currentDivision: payload.currentDivision || null,
    syncHashes: payload.syncHashes,
    deltas,
  };
  sendCompressedJson(
    req,
    res,
    deltaResp,
    'private, no-store',
    undefined,
    'Cookie, Authorization, Accept-Encoding',
  );
});

// Lightweight cross-instance sync revision endpoint (powers fast live updates on all devices & browsers)
app.get('/api/sync-version', async (req, res) => {
  const hasAuthAttempt =
    Boolean(req.headers.authorization) ||
    Boolean(parseCookieValue(req.headers.cookie, SESSION_COOKIE_NAME));
  const [rev, staffSession] = await Promise.all([
    readSharedSyncRevision(),
    hasAuthAttempt ? resolveStaffSession(req) : Promise.resolve(null),
  ]);
  // If DB hasn't confirmed the shared revision yet (cold start / timeout), return empty strings
  // so clients DO NOT wipe their caches or trigger a massive egress storm on a fake boot revision!
  const safeRev = syncRevLoadedFromDb ? rev : '';
  const safeMediaRev = syncRevLoadedFromDb ? currentMediaRev : '';
  if (!hasAuthAttempt) {
    // Pure public version probe: Edge CDN caches 5m (SWR 30m) so visitors never hammer D1
    res.setHeader(
      'Cache-Control',
      syncRevLoadedFromDb ? 'public, max-age=60, s-maxage=300, stale-while-revalidate=1800' : 'no-store',
    );
    if (syncRevLoadedFromDb) {
      res.setHeader('CDN-Cache-Control', 'public, s-maxage=300, stale-while-revalidate=1800');
      res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=300, stale-while-revalidate=1800');
    }
    res.setHeader('Vary', 'Accept-Encoding');
    res.json({
      ok: true,
      rev: safeRev,
      mediaRev: safeMediaRev,
      epoch: cacheEpoch,
      ts: Date.now(),
      currentAdmin: null,
      currentRole: null,
      currentDivision: null,
    });
    return;
  }
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  res.json({
    ok: true,
    rev: safeRev,
    mediaRev: safeMediaRev,
    epoch: cacheEpoch,
    ts: Date.now(),
    currentAdmin: staffSession?.username || null,
    currentRole: staffSession?.role || null,
    currentDivision: staffSession?.division || null,
  });
});

// Real-time Server-Sent Events stream for instant live updates across open browsers
app.get('/api/live-events', (req, res) => {
  if (IS_SERVERLESS) {
    res.status(204).end();
    return;
  }
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  res.write(`event: ready\ndata: ${JSON.stringify({ epoch: cacheEpoch, rev: currentSyncRev, ts: Date.now() })}\n\n`);
  liveEventClients.add(res);

  const pingTimer = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(pingTimer);
      liveEventClients.delete(res);
    }
  }, 25_000);

  req.on('close', () => {
    clearInterval(pingTimer);
    liveEventClients.delete(res);
  });
});

// --- Persistent Chunked Thumbnail Bundle Engine ---
// Stores compact 160px WebP thumbnails in moderator_activities (entity_type: site_config_extra)
// so cold Vercel serverless instances NEVER query 80+ full-resolution photo_url blobs individually.
const THUMB_BUNDLE_META_ID = 'sys_thumb_bundle_v1_meta';
const THUMB_BUNDLE_CHUNK_PREFIX = 'sys_thumb_bundle_v1_c';
const THUMB_CHUNK_TARGET_CHARS = 70_000;
const THUMB_AVATAR_MAX_DIM = 128;
const THUMB_AVATAR_QUALITY = 58;
const THUMB_LOGO_MAX_DIM = 112;
const THUMB_LOGO_QUALITY = 68;

interface ThumbBundleState {
  loadedFromDb: boolean;
  mediaRev: string;
  logo?: string;
  members: Record<string, string>;
  extMembers: Record<string, string>;
  complete: boolean;
  totalMembers: number;
  updatedAt: number;
  lastDbCheckAt: number;
}

const thumbBundleState: ThumbBundleState = {
  loadedFromDb: false,
  mediaRev: '',
  logo: undefined,
  members: {},
  extMembers: {},
  complete: false,
  totalMembers: 0,
  updatedAt: 0,
  lastDbCheckAt: 0,
};

let thumbBundleEncoded: ReturnType<typeof buildPrecomputedPayload> | null = null;
let thumbBundleLoadPromise: Promise<void> | null = null;
let thumbBundleBuildPromise: Promise<{ built: number; missing: number; complete: boolean }> | null = null;

function rebuildThumbBundleEncoded() {
  const builtMembers = Object.keys(thumbBundleState.members).length;
  const payload = {
    mediaRev: thumbBundleState.mediaRev || currentMediaRev,
    ...(thumbBundleState.logo ? { logo: thumbBundleState.logo } : {}),
    members: thumbBundleState.members,
    extMembers: thumbBundleState.extMembers,
    complete: thumbBundleState.complete,
    totalMembers: thumbBundleState.totalMembers || builtMembers,
    builtMembers,
    updatedAt: thumbBundleState.updatedAt || Date.now(),
  };
  thumbBundleEncoded = buildPrecomputedPayload(payload);
}

function isAllowedGoogleImageHost(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'blogger.googleusercontent.com' ||
      host.endsWith('.googleusercontent.com') ||
      host.endsWith('.ggpht.com')
    );
  } catch {
    return false;
  }
}

function toResizedGoogleImageUrl(urlStr: string, size = 160): string {
  const trimmed = urlStr.trim();
  if (!isAllowedGoogleImageHost(trimmed)) return trimmed;
  // Google image URLs ending with "=..." accept "=s160-c-rw"; replace existing size suffix or append
  if (/=[^/]+$/.test(trimmed)) {
    return trimmed.replace(/=[^/]+$/, `=s${size}-c-rw`);
  }
  return `${trimmed}=s${size}-c-rw`;
}

async function makeCompactThumbDataUrl(
  rawImageUrl: unknown,
  mode: 'avatar' | 'logo' = 'avatar',
): Promise<string | null> {
  const val = typeof rawImageUrl === 'string' ? rawImageUrl.trim() : '';
  if (!val) return null;

  // Handle Google/Blogger CDN hosted images: fetch tiny =s160-c-rw once and pack as ~3KB WebP data URI
  if (/^https:\/\//i.test(val)) {
    if (isAllowedGoogleImageHost(val)) {
      const sizedUrl = toResizedGoogleImageUrl(val, mode === 'logo' ? THUMB_LOGO_MAX_DIM : THUMB_AVATAR_MAX_DIM);
      try {
        const ac = new AbortController();
        const tid = setTimeout(() => ac.abort(), 5000);
        const resp = await fetch(sizedUrl, { signal: ac.signal, redirect: 'follow' });
        clearTimeout(tid);
        if (resp.ok) {
          const arrBuf = await resp.arrayBuffer();
          const inputBuf = Buffer.from(arrBuf);
          const respCt = resp.headers.get('content-type') || undefined;
          if (
            inputBuf.length > 0 &&
            inputBuf.length <= 2 * 1024 * 1024 &&
            !isUnsupportedSharpHeif(inputBuf, respCt)
          ) {
            const sharpImg = sharp(inputBuf).rotate();
            const outBuf =
              mode === 'logo'
                ? await sharpImg
                    .resize({
                      width: THUMB_LOGO_MAX_DIM,
                      height: THUMB_LOGO_MAX_DIM,
                      fit: 'inside',
                      withoutEnlargement: true,
                    })
                    .webp({ quality: THUMB_LOGO_QUALITY, effort: 2 })
                    .toBuffer()
                : await sharpImg
                    .resize({
                      width: THUMB_AVATAR_MAX_DIM,
                      height: THUMB_AVATAR_MAX_DIM,
                      fit: 'cover',
                      position: 'attention',
                      withoutEnlargement: true,
                    })
                    .webp({ quality: THUMB_AVATAR_QUALITY, effort: 2 })
                    .toBuffer();
            if (outBuf && outBuf.length > 0) {
              return `data:image/webp;base64,${outBuf.toString('base64')}`;
            }
          }
        }
      } catch {
        // Fallback to direct resized Google CDN URL (zero Vercel 302 hop!)
      }
      return sizedUrl;
    }
    // Other external HTTPS image URLs: store directly to eliminate serverless 302 redirect hop
    return val;
  }

  if (val.startsWith('/')) {
    return val;
  }

  const dataMatch = val.match(/^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i);
  if (!dataMatch) return null;
  const mime = dataMatch[1].toLowerCase();
  if (mime === 'image/svg+xml') {
    return val.length <= 24_000 ? val : null;
  }
  try {
    const inputBuf = Buffer.from(dataMatch[2], 'base64');
    if (inputBuf.length === 0) return null;
    if (isUnsupportedSharpHeif(inputBuf, mime)) {
      return null;
    }
    const sharpImg = sharp(inputBuf).rotate();
    const outBuf =
      mode === 'logo'
        ? await sharpImg
            .resize({
              width: THUMB_LOGO_MAX_DIM,
              height: THUMB_LOGO_MAX_DIM,
              fit: 'inside',
              withoutEnlargement: true,
            })
            .webp({ quality: THUMB_LOGO_QUALITY, effort: 2 })
            .toBuffer()
        : await sharpImg
            .resize({
              width: THUMB_AVATAR_MAX_DIM,
              height: THUMB_AVATAR_MAX_DIM,
              fit: 'cover',
              position: 'attention',
              withoutEnlargement: true,
            })
            .webp({ quality: THUMB_AVATAR_QUALITY, effort: 2 })
            .toBuffer();
    if (!outBuf || outBuf.length === 0) return null;
    // Keep smaller representation
    if (outBuf.length >= inputBuf.length && inputBuf.length <= 6_000) {
      return val;
    }
    return `data:image/webp;base64,${outBuf.toString('base64')}`;
  } catch (err) {
    const msg = (err as Error)?.message || '';
    if (!/heif|heic|hevc|libde265/i.test(msg)) {
      console.warn('thumb-bundle resize failed:', msg);
    }
    return null;
  }
}

async function persistThumbBundleToDb(): Promise<boolean> {
  if (!supabase) return false;
  try {
    const chunks: Array<{ members: Record<string, string>; extMembers?: Record<string, string>; logo?: string }> = [];
    let currentMembers: Record<string, string> = {};
    let currentSize = 0;

    for (const [id, dataUrl] of Object.entries(thumbBundleState.members)) {
      const entrySize = id.length + dataUrl.length + 8;
      if (currentSize > 0 && currentSize + entrySize > THUMB_CHUNK_TARGET_CHARS) {
        chunks.push({ members: currentMembers });
        currentMembers = {};
        currentSize = 0;
      }
      currentMembers[id] = dataUrl;
      currentSize += entrySize;
    }
    if (Object.keys(currentMembers).length > 0 || chunks.length === 0) {
      chunks.push({ members: currentMembers });
    }
    // Attach logo & external committee member thumbs to chunk 0 (or split if large)
    chunks[0].extMembers = thumbBundleState.extMembers;
    if (thumbBundleState.logo) {
      chunks[0].logo = thumbBundleState.logo;
    }

    const farFuture = new Date(Date.now() + 1000 * 60 * 60 * 24 * 3650).toISOString();
    const rows = chunks.map((chunk, idx) => ({
      id: `${THUMB_BUNDLE_CHUNK_PREFIX}${idx}`,
      actor_username: 'system',
      action: 'update',
      entity_type: 'site_config_extra',
      entity_id: `thumb_bundle_c${idx}`,
      summary: 'Thumb Bundle Chunk',
      after_data: chunk,
      expires_at: farFuture,
    }));

    const memberCount = Object.keys(thumbBundleState.members).length;
    const extCount = Object.keys(thumbBundleState.extMembers).length;
    const metaRow = {
      id: THUMB_BUNDLE_META_ID,
      actor_username: 'system',
      action: 'update',
      entity_type: 'site_config_extra',
      entity_id: 'thumb_bundle_meta',
      summary: 'Thumb Bundle Meta',
      after_data: {
        version: 1,
        mediaRev: thumbBundleState.mediaRev || currentMediaRev,
        chunkCount: chunks.length,
        memberCount,
        extCount,
        hasLogo: Boolean(thumbBundleState.logo),
        complete: thumbBundleState.complete,
        totalMembers: thumbBundleState.totalMembers || memberCount,
        updatedAt: thumbBundleState.updatedAt || Date.now(),
      },
      expires_at: farFuture,
    };

    // Upsert chunks first (in parallel batches of 3 so Supabase never stalls), then meta
    for (let i = 0; i < rows.length; i += 3) {
      const slice = rows.slice(i, i + 3);
      const { error } = await supabase.from('moderator_activities').upsert(slice);
      if (error) {
        console.warn('thumb-bundle chunk upsert failed:', error.message);
        return false;
      }
    }
    const { error: metaErr } = await supabase.from('moderator_activities').upsert(metaRow);
    if (metaErr) {
      console.warn('thumb-bundle meta upsert failed:', metaErr.message);
      return false;
    }

    // Best-effort cleanup of stale higher chunk indices
    const staleIds: string[] = [];
    for (let j = chunks.length; j < chunks.length + 8; j += 1) {
      staleIds.push(`${THUMB_BUNDLE_CHUNK_PREFIX}${j}`);
    }
    if (staleIds.length > 0) {
      void supabase.from('moderator_activities').delete().in('id', staleIds);
    }
    return true;
  } catch (err) {
    console.warn('thumb-bundle persist failed:', (err as Error)?.message);
    return false;
  }
}

async function loadThumbBundleFromDb(force = false): Promise<void> {
  if (!supabase) return;
  const now = Date.now();
  if (
    !force &&
    thumbBundleState.loadedFromDb &&
    thumbBundleState.complete &&
    thumbBundleState.mediaRev &&
    now - thumbBundleState.lastDbCheckAt < (IS_SERVERLESS ? 15_000 : 120_000)
  ) {
    return;
  }
  if (thumbBundleLoadPromise && !force) return thumbBundleLoadPromise;

  const p = (async () => {
    try {
      const { data: metaData, error: metaErr } = await supabase!
        .from('moderator_activities')
        .select('after_data')
        .eq('id', THUMB_BUNDLE_META_ID)
        .maybeSingle();

      thumbBundleState.lastDbCheckAt = Date.now();
      if (metaErr || !metaData?.after_data || typeof metaData.after_data !== 'object') {
        thumbBundleState.loadedFromDb = true;
        thumbBundleState.mediaRev = thumbBundleState.mediaRev || currentMediaRev;
        thumbBundleState.complete = false;
        if (!thumbBundleEncoded) rebuildThumbBundleEncoded();
        return;
      }

      const meta = metaData.after_data as {
        mediaRev?: string;
        chunkCount?: number;
        complete?: boolean;
        totalMembers?: number;
        updatedAt?: number;
      };
      const dbUpdatedAt = Number(meta.updatedAt) || 0;
      const chunkCount = Math.max(0, Math.min(30, Number(meta.chunkCount) || 0));

      // Skip refetching chunks if memory already has this exact DB snapshot
      if (
        !force &&
        thumbBundleState.loadedFromDb &&
        thumbBundleState.updatedAt > 0 &&
        thumbBundleState.updatedAt === dbUpdatedAt &&
        thumbBundleState.complete === Boolean(meta.complete) &&
        thumbBundleEncoded
      ) {
        return;
      }

      const nextMembers: Record<string, string> = {};
      const nextExtMembers: Record<string, string> = {};
      let nextLogo: string | undefined;

      if (chunkCount > 0) {
        const chunkIds = Array.from({ length: chunkCount }, (_, i) => `${THUMB_BUNDLE_CHUNK_PREFIX}${i}`);
        const { data: chunkRows, error: chunkErr } = await supabase!
          .from('moderator_activities')
          .select('id, after_data')
          .in('id', chunkIds);
        if (chunkErr) {
          console.warn('thumb-bundle chunk read failed:', chunkErr.message);
          return;
        }
        for (const row of chunkRows || []) {
          const payload = row?.after_data as {
            members?: Record<string, unknown>;
            extMembers?: Record<string, unknown>;
            logo?: unknown;
          } | null;
          if (!payload || typeof payload !== 'object') continue;
          if (payload.members && typeof payload.members === 'object') {
            for (const [k, v] of Object.entries(payload.members)) {
              if (typeof v === 'string' && (v.startsWith('data:image/') || v.startsWith('https://') || v.startsWith('/'))) {
                nextMembers[k] = v;
              }
            }
          }
          if (payload.extMembers && typeof payload.extMembers === 'object') {
            for (const [k, v] of Object.entries(payload.extMembers)) {
              if (typeof v === 'string' && (v.startsWith('data:image/') || v.startsWith('https://') || v.startsWith('/'))) {
                nextExtMembers[k] = v;
              }
            }
          }
          if (typeof payload.logo === 'string' && (payload.logo.startsWith('data:image/') || payload.logo.startsWith('https://') || payload.logo.startsWith('/'))) {
            nextLogo = payload.logo;
          }
        }
      }

      thumbBundleState.loadedFromDb = true;
      thumbBundleState.mediaRev =
        typeof meta.mediaRev === 'string' && meta.mediaRev.trim() ? meta.mediaRev.trim() : currentMediaRev;
      thumbBundleState.members = nextMembers;
      thumbBundleState.extMembers = nextExtMembers;
      thumbBundleState.logo = nextLogo;
      thumbBundleState.complete = Boolean(meta.complete);
      thumbBundleState.totalMembers = Number(meta.totalMembers) || Object.keys(nextMembers).length;
      thumbBundleState.updatedAt = dbUpdatedAt || Date.now();
      rebuildThumbBundleEncoded();
    } catch (err) {
      console.warn('thumb-bundle load failed:', (err as Error)?.message);
    } finally {
      thumbBundleLoadPromise = null;
    }
  })();

  thumbBundleLoadPromise = p;
  return p;
}

async function buildMissingThumbsStep(
  maxBatch = 6,
  forceRebuild = false,
): Promise<{ built: number; missing: number; complete: boolean }> {
  if (!supabase) return { built: 0, missing: 0, complete: false };
  if (thumbBundleBuildPromise) return thumbBundleBuildPromise;

  const p = (async () => {
    let built = 0;
    let missing = 0;
    try {
      await loadThumbBundleFromDb(forceRebuild);
      if (forceRebuild) {
        thumbBundleState.members = {};
        thumbBundleState.extMembers = {};
        thumbBundleState.logo = undefined;
        thumbBundleState.complete = false;
      }

      // Fast metadata-only query for public members with photos
      const [membersMetaRes, settingsRes, commRes] = await Promise.all([
        supabase!
          .from('members')
          .select('id, photo_visible')
          .not('photo_url', 'is', null)
          .neq('photo_url', '')
          .limit(2000),
        !thumbBundleState.logo
          ? supabase!.from('site_settings').select('logo_url').eq('id', 1).maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        supabase!.from('committees').select('id, assignments').limit(200),
      ]);

      const validPublicIds = new Set<string>();
      for (const r of membersMetaRes.data || []) {
        if (r) {
          validPublicIds.add(String(r.id));
        }
      }

      // Prune deleted or hidden members immediately (privacy guarantee)
      let pruned = false;
      for (const id of Object.keys(thumbBundleState.members)) {
        if (!validPublicIds.has(id)) {
          delete thumbBundleState.members[id];
          pruned = true;
        }
      }

      // Build logo if missing
      if (!thumbBundleState.logo && settingsRes.data?.logo_url) {
        const logoThumb = await makeCompactThumbDataUrl(settingsRes.data.logo_url, 'logo');
        if (logoThumb) {
          thumbBundleState.logo = logoThumb;
          built += 1;
        }
      }

      // Build external committee member thumbs if present
      if (Array.isArray(commRes.data)) {
        const validExtKeys = new Set<string>();
        for (const com of commRes.data) {
          const cid = String(com.id || '');
          if (!cid || !Array.isArray(com.assignments)) continue;
          for (const a of com.assignments) {
            if (!a || !a.isExternal || !a.memberId) continue;
            const rawPhoto = typeof a.photoUrl === 'string' ? a.photoUrl.trim() : '';
            if (!rawPhoto) continue;
            const extKey = `${cid}:${String(a.memberId)}`;
            validExtKeys.add(extKey);
            if (!thumbBundleState.extMembers[extKey]) {
              const t = await makeCompactThumbDataUrl(rawPhoto, 'avatar');
              if (t) {
                thumbBundleState.extMembers[extKey] = t;
                built += 1;
              }
            }
          }
        }
        for (const key of Object.keys(thumbBundleState.extMembers)) {
          if (!validExtKeys.has(key)) {
            delete thumbBundleState.extMembers[key];
            pruned = true;
          }
        }
      }

      const missingIds = Array.from(validPublicIds).filter((id) => !thumbBundleState.members[id]);
      const batchIds = missingIds.slice(0, Math.max(1, maxBatch));

      // Fetch photo_url in safe sub-batches of 4 (parallel-friendly & avoids 8s statement_timeout)
      const nonBundleableIds = new Set<string>();
      for (let i = 0; i < batchIds.length; i += 4) {
        const slice = batchIds.slice(i, i + 4);
        const batchRes = await supabase!
          .from('members')
          .select('id, photo_url, photo_visible')
          .in('id', slice);
        const rows = !batchRes.error && Array.isArray(batchRes.data) ? batchRes.data : [];
        if (batchRes.error) {
          // Retry one by one
          for (const singleId of slice) {
            const single = await supabase!
              .from('members')
              .select('id, photo_url, photo_visible')
              .eq('id', singleId)
              .maybeSingle();
            if (single.data) rows.push(single.data);
          }
        }
        for (const row of rows) {
          const mid = String(row.id);
          if (!row.photo_url) {
            nonBundleableIds.add(mid);
            continue;
          }
          const cachedBin = parseAndCacheRawMedia(`member:${mid}`, row.photo_url, {
            isHiddenMember: false,
          });
          const thumbUrl = await makeCompactThumbDataUrl(row.photo_url, 'avatar');
          if (!thumbUrl) {
            if (cachedBin?.externalUrl || typeof row.photo_url === 'string') {
              nonBundleableIds.add(mid);
            }
            continue;
          }
          thumbBundleState.members[mid] = thumbUrl;
          built += 1;
        }
      }

      for (const skippedId of nonBundleableIds) {
        validPublicIds.delete(skippedId);
      }

      missing = Array.from(validPublicIds).filter((id) => !thumbBundleState.members[id]).length;
      const isNowComplete = missing === 0;
      thumbBundleState.totalMembers = validPublicIds.size;
      thumbBundleState.complete = isNowComplete;
      thumbBundleState.mediaRev = currentMediaRev;
      if (built > 0 || pruned || isNowComplete) {
        thumbBundleState.updatedAt = Date.now();
        rebuildThumbBundleEncoded();
        await persistThumbBundleToDb();
      } else if (!thumbBundleEncoded) {
        rebuildThumbBundleEncoded();
      }

      return { built, missing, complete: isNowComplete };
    } catch (err) {
      console.warn('thumb-bundle build step failed:', (err as Error)?.message);
      return { built, missing, complete: thumbBundleState.complete };
    } finally {
      thumbBundleBuildPromise = null;
    }
  })();

  thumbBundleBuildPromise = p;
  return p;
}

async function updateThumbBundleForMember(
  memberId: string,
  rawPhotoUrl: unknown,
  photoVisible: boolean,
): Promise<void> {
  if (!supabase || !memberId) return;
  try {
    await loadThumbBundleFromDb();
    if (!rawPhotoUrl) {
      if (thumbBundleState.members[memberId]) {
        delete thumbBundleState.members[memberId];
        thumbBundleState.mediaRev = currentMediaRev;
        thumbBundleState.updatedAt = Date.now();
        thumbBundleState.totalMembers = Object.keys(thumbBundleState.members).length;
        rebuildThumbBundleEncoded();
        await persistThumbBundleToDb();
      }
      return;
    }
    const thumb = await makeCompactThumbDataUrl(rawPhotoUrl, 'avatar');
    if (thumb) {
      thumbBundleState.members[memberId] = thumb;
      thumbBundleState.mediaRev = currentMediaRev;
      thumbBundleState.updatedAt = Date.now();
      thumbBundleState.totalMembers = Math.max(
        thumbBundleState.totalMembers,
        Object.keys(thumbBundleState.members).length,
      );
      rebuildThumbBundleEncoded();
      await persistThumbBundleToDb();
    }
  } catch (err) {
    console.warn('updateThumbBundleForMember failed:', (err as Error)?.message);
  }
}

async function updateThumbBundleForExtMember(
  committeeId: string,
  memberId: string,
  rawPhotoUrl: unknown,
): Promise<void> {
  if (!supabase || !committeeId || !memberId) return;
  try {
    await loadThumbBundleFromDb();
    const key = `${committeeId}:${memberId}`;
    if (!rawPhotoUrl) {
      if (thumbBundleState.extMembers[key]) {
        delete thumbBundleState.extMembers[key];
        thumbBundleState.mediaRev = currentMediaRev;
        thumbBundleState.updatedAt = Date.now();
        rebuildThumbBundleEncoded();
        await persistThumbBundleToDb();
      }
      return;
    }
    const thumb = await makeCompactThumbDataUrl(rawPhotoUrl, 'avatar');
    if (thumb) {
      thumbBundleState.extMembers[key] = thumb;
      thumbBundleState.mediaRev = currentMediaRev;
      thumbBundleState.updatedAt = Date.now();
      rebuildThumbBundleEncoded();
      await persistThumbBundleToDb();
    }
  } catch (err) {
    console.warn('updateThumbBundleForExtMember failed:', (err as Error)?.message);
  }
}

async function updateThumbBundleForLogo(rawLogoUrl: unknown): Promise<void> {
  if (!supabase) return;
  try {
    await loadThumbBundleFromDb();
    if (!rawLogoUrl) {
      thumbBundleState.logo = undefined;
    } else {
      const thumb = await makeCompactThumbDataUrl(rawLogoUrl, 'logo');
      if (thumb) thumbBundleState.logo = thumb;
    }
    thumbBundleState.mediaRev = currentMediaRev;
    thumbBundleState.updatedAt = Date.now();
    rebuildThumbBundleEncoded();
    await persistThumbBundleToDb();
  } catch (err) {
    console.warn('updateThumbBundleForLogo failed:', (err as Error)?.message);
  }
}

let lastThumbBuildAttemptAt = 0;

// Single CDN-cached thumbnail bundle endpoint — returns ALL public member avatars + logo in ONE request
app.get('/api/media/thumb-bundle', requireSupabase, async (req, res) => {
  const requestedRev = typeof req.query.r === 'string' ? req.query.r.trim() : '';
  const now = Date.now();
  const canForceCheck = now - thumbBundleState.lastDbCheckAt > 20_000;
  const shouldForceReload =
    !thumbBundleState.loadedFromDb ||
    (canForceCheck &&
      Boolean(requestedRev) &&
      Boolean(thumbBundleState.mediaRev) &&
      requestedRev !== thumbBundleState.mediaRev);

  await withQueryTimeout(
    loadThumbBundleFromDb(shouldForceReload),
    IS_SERVERLESS ? 5_500 : 8_000,
    undefined,
  );

  // If DB timed out before loading any bundle at all, return transient 503 (never cache empty bundle on CDN)
  if (!thumbBundleState.loadedFromDb && Object.keys(thumbBundleState.members).length === 0) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(503).json({ ok: false, transient: true, error: 'থাম্বনেইল বান্ডেল সাময়িকভাবে ব্যস্ত' });
    return;
  }

  // If bundle is still incomplete, kick off one small incremental background batch (with 60s cooldown)
  if (!thumbBundleState.complete && !thumbBundleBuildPromise && now - lastThumbBuildAttemptAt > 60_000) {
    lastThumbBuildAttemptAt = now;
    void buildMissingThumbsStep(12).catch(() => undefined);
  }

  if (!thumbBundleEncoded) {
    rebuildThumbBundleEncoded();
  }

  const isImmutable =
    thumbBundleState.complete &&
    Boolean(requestedRev) &&
    requestedRev === thumbBundleState.mediaRev;
  const cacheControl = isImmutable
    ? 'public, max-age=31536000, s-maxage=604800, immutable'
    : 'public, max-age=15, s-maxage=60, stale-while-revalidate=300';

  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  if (isImmutable) {
    res.setHeader('CDN-Cache-Control', 'public, s-maxage=604800, immutable');
    res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=604800, immutable');
  } else {
    res.setHeader('CDN-Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
    res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
  }
  sendCompressedJson(
    req,
    res,
    null,
    cacheControl,
    thumbBundleEncoded!,
    'Accept-Encoding',
  );
});

// Staff/Admin endpoint to step-build or fully rebuild the persistent thumbnail bundle
app.post('/api/admin/warm-thumb-bundle', requireSupabase, requireStaff, async (req, res) => {
  const maxBatch = Math.max(1, Math.min(20, Number(req.body?.batchSize) || 10));
  const forceRebuild = Boolean(req.body?.forceRebuild);
  const result = await buildMissingThumbsStep(maxBatch, forceRebuild);
  res.json({
    ok: true,
    ...result,
    totalMembers: thumbBundleState.totalMembers,
    builtMembers: Object.keys(thumbBundleState.members).length,
    extCount: Object.keys(thumbBundleState.extMembers).length,
    hasLogo: Boolean(thumbBundleState.logo),
    mediaRev: thumbBundleState.mediaRev || currentMediaRev,
  });
});

// Async deferred media manifest (returns hashed /api/media/... URLs & pre-warms RAM binary cache)
app.get('/api/media-manifest', async (req, res) => {
  if (!supabase) {
    res.json({ configured: false });
    return;
  }
  const hasAuthAttempt =
    Boolean(req.headers.authorization) ||
    Boolean(parseCookieValue(req.headers.cookie, SESSION_COOKIE_NAME));
  const [staffSession, syncRev] = await Promise.all([
    hasAuthAttempt ? resolveStaffSession(req) : Promise.resolve(null),
    mediaManifestCache ? readSharedSyncRevision() : Promise.resolve(syncRevLoadedFromDb ? currentSyncRev : ''),
  ]);
  const isStaff = Boolean(staffSession);

  const entry = await withQueryTimeout(
    warmMediaManifestCache(),
    IS_SERVERLESS ? 8_500 : 14_000,
    mediaManifestCache,
  );
  if (!entry) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(503).json({ transient: true, error: 'মিডিয়া তালিকা সাময়িকভাবে ব্যস্ত' });
    return;
  }

  // Self-heal stale thumb_bundle whenever live manifest has more public photos or a logo
  const nowManifestCheck = Date.now();
  const manifestMemberCount = Object.keys(entry.publicManifest.members || {}).length;
  const manifestHasLogo = Boolean(entry.publicManifest.settings?.logoUrl);
  if (
    thumbBundleState.loadedFromDb &&
    !thumbBundleBuildPromise &&
    nowManifestCheck - lastThumbBuildAttemptAt > 600_000 &&
    (manifestMemberCount > Object.keys(thumbBundleState.members).length ||
      (manifestHasLogo && !thumbBundleState.logo))
  ) {
    thumbBundleState.complete = false;
    lastThumbBuildAttemptAt = nowManifestCheck;
    void buildMissingThumbsStep(10).catch(() => undefined);
  }

  if (!isStaff && !hasAuthAttempt) {
    res.setHeader('CDN-Cache-Control', 'public, s-maxage=1800, stale-while-revalidate=7200');
    res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=1800, stale-while-revalidate=7200');
    sendCompressedJson(
      req,
      res,
      { ...entry.publicManifest, syncRev, mediaRev: currentMediaRev },
      'public, max-age=60, s-maxage=1800, stale-while-revalidate=7200',
      undefined,
      'Accept-Encoding',
    );
    return;
  }
  if (!isStaff) {
    sendCompressedJson(
      req,
      res,
      { ...entry.publicManifest, syncRev, mediaRev: currentMediaRev },
      'private, no-store',
      undefined,
      'Cookie, Authorization, Accept-Encoding',
    );
    return;
  }

  const staffManifest: MediaManifestPayload & { syncRev: string; mediaRev: string } = {
    ...entry.publicManifest,
    syncRev,
    mediaRev: currentMediaRev,
    members: {
      ...entry.publicManifest.members,
      ...entry.staffMembers,
    },
  };
  sendCompressedJson(
    req,
    res,
    staffManifest,
    'private, no-store',
    undefined,
    'Cookie, Authorization, Accept-Encoding',
  );
});

// Binary Media Endpoints (original full-res on demand / download + fast sharp WebP preview variants)
async function sendBinaryMedia(
  res: Response,
  rawImageUrl: string | null | undefined,
  hasVersionQuery: boolean,
  cacheKey?: string,
  isHiddenMember = false,
  options?: { size?: MediaSizeVariant; download?: boolean; downloadName?: string },
) {
  const entry: BinaryMediaEntry | null = cacheKey
    ? parseAndCacheRawMedia(cacheKey, rawImageUrl, { isHiddenMember })
    : (() => {
        const val = typeof rawImageUrl === 'string' ? rawImageUrl.trim() : '';
        if (!val) return null;
        const dataMatch = val.match(/^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i);
        if (dataMatch) {
          const buf = Buffer.from(dataMatch[2], 'base64');
          return {
            buf,
            contentType: dataMatch[1],
            bytes: buf.length,
            hash: shortMediaHash(val),
            isHiddenMember,
          } satisfies BinaryMediaEntry;
        }
        if (/^https?:\/\//i.test(val) || val.startsWith('/')) {
          return { externalUrl: val, bytes: 128, isHiddenMember } satisfies BinaryMediaEntry;
        }
        return null;
      })();

  if (
    entry &&
    (await serveBinaryEntry(
      res,
      entry,
      hasVersionQuery,
      Boolean(hasVersionQuery && entry.hash),
      { ...options, cacheKey },
    ))
  ) {
    return;
  }
  res.status(404).end();
}

app.get('/api/media/member/:id', requireSupabase, async (req, res) => {
  const id = cleanText(req.params.id, 80);
  const cacheKey = `member:${id}`;
  const vParam = typeof req.query.v === 'string' ? req.query.v.trim() : '';
  const rParam = typeof req.query.r === 'string' ? req.query.r.trim() : '';
  const hasV = Boolean(vParam);
  const hasR = Boolean(rParam);
  const size = parseMediaSizeVariant(req.query.size);
  const download = parseDownloadFlag(req.query.download);
  const cached = hasV || hasR ? getBinaryCache(cacheKey) : null;
  if (cached && ((hasV && cached.hash && cached.hash === vParam) || (!hasV && hasR))) {
    if (
      await serveBinaryEntry(res, cached, true, true, {
        size,
        download,
        cacheKey,
        downloadName: `member_${id}`,
      })
    ) {
      return;
    }
  }

  const { data } = await supabase!
    .from('members')
    .select('photo_url, photo_visible')
    .eq('id', id)
    .maybeSingle();
  if (!data || !data.photo_url) {
    res.status(404).end();
    return;
  }
  const freshEntry = parseAndCacheRawMedia(cacheKey, data.photo_url, { isHiddenMember: false });
  if (
    freshEntry &&
    (await serveBinaryEntry(
      res,
      freshEntry,
      hasV || hasR,
      Boolean((vParam && freshEntry.hash && freshEntry.hash === vParam) || (!hasV && hasR)),
      { size, download, cacheKey, downloadName: `member_${id}` },
    ))
  ) {
    return;
  }
  res.status(404).end();
});

function mapCommitteeAssignmentsForClient(committeeId: string, rawAssignments: unknown): any[] {
  if (!Array.isArray(rawAssignments)) return [];
  return rawAssignments
    .filter((a: any) => a && typeof a === 'object' && typeof a.memberId === 'string' && a.memberId.trim())
    .map((a: any) => {
      const memberId = String(a.memberId).trim();
      const role = typeof a.role === 'string' && a.role.trim() ? a.role.trim() : 'সদস্য';
      const isExternal = Boolean(a.isExternal);
      const lockedAt = typeof a.lockedAt === 'string' && a.lockedAt.trim() ? a.lockedAt.trim() : undefined;
      const name = typeof a.name === 'string' ? a.name.trim() : '';
      const rawPhoto = typeof a.photoUrl === 'string' ? a.photoUrl.trim() : '';
      if (!isExternal && !name && !rawPhoto && !lockedAt) {
        return { memberId, role };
      }
      let photoUrl: string | undefined;
      if (rawPhoto) {
        const cacheKey = `comm-member:${committeeId}:${memberId}`;
        parseAndCacheRawMedia(cacheKey, rawPhoto);
        photoUrl = toMediaRef(
          rawPhoto,
          `/api/media/committee-member/${encodeURIComponent(committeeId)}/${encodeURIComponent(memberId)}`,
        );
      }
      return {
        memberId,
        role,
        ...(isExternal ? { isExternal: true } : {}),
        ...(name ? { name } : isExternal ? { name: 'নাম নেই' } : {}),
        ...(photoUrl ? { photoUrl } : {}),
        ...(lockedAt ? { lockedAt } : {}),
      };
    });
}

app.get('/api/media/committee-member/:committeeId/:memberId', requireSupabase, async (req, res) => {
  const committeeId = cleanText(req.params.committeeId, 80);
  const memberId = cleanText(req.params.memberId, 80);
  if (!committeeId || !memberId) {
    res.status(404).end();
    return;
  }
  const cacheKey = `comm-member:${committeeId}:${memberId}`;
  const vParam = typeof req.query.v === 'string' ? req.query.v.trim() : '';
  const rParam = typeof req.query.r === 'string' ? req.query.r.trim() : '';
  const hasV = Boolean(vParam);
  const hasR = Boolean(rParam);
  const size = parseMediaSizeVariant(req.query.size);
  const download = parseDownloadFlag(req.query.download);
  const cached = hasV || hasR ? getBinaryCache(cacheKey) : null;
  if (cached && ((hasV && cached.hash && cached.hash === vParam) || (!hasV && hasR))) {
    if (
      await serveBinaryEntry(res, cached, true, true, {
        size,
        download,
        cacheKey,
        downloadName: `committee_${memberId}`,
      })
    ) {
      return;
    }
  }

  const { data: com } = await supabase!
    .from('committees')
    .select('assignments')
    .eq('id', committeeId)
    .maybeSingle();
  if (!com || !Array.isArray(com.assignments)) {
    res.status(404).end();
    return;
  }
  const target = com.assignments.find(
    (a: any) => a && a.memberId === memberId && (a.isExternal || a.photoUrl),
  );
  const rawPhoto = target && typeof target.photoUrl === 'string' ? target.photoUrl.trim() : '';
  if (!rawPhoto) {
    res.status(404).end();
    return;
  }
  const freshEntry = parseAndCacheRawMedia(cacheKey, rawPhoto);
  if (
    freshEntry &&
    (await serveBinaryEntry(
      res,
      freshEntry,
      hasV || hasR,
      Boolean((vParam && freshEntry.hash && freshEntry.hash === vParam) || (!hasV && hasR)),
      { size, download, cacheKey, downloadName: `committee_${memberId}` },
    ))
  ) {
    return;
  }
  res.status(404).end();
});

app.get('/api/media/hero/:idx', requireSupabase, async (req, res) => {
  const idx = Number(req.params.idx);
  if (!Number.isInteger(idx) || idx < 0) {
    res.status(404).end();
    return;
  }
  const cacheKey = `hero:${idx}`;
  const vParam = typeof req.query.v === 'string' ? req.query.v.trim() : '';
  const rParam = typeof req.query.r === 'string' ? req.query.r.trim() : '';
  const hasV = Boolean(vParam);
  const hasR = Boolean(rParam);
  const size = parseMediaSizeVariant(req.query.size);
  const download = parseDownloadFlag(req.query.download);
  const cached = hasV || hasR ? getBinaryCache(cacheKey) : null;
  if (cached && ((hasV && cached.hash && cached.hash === vParam) || (!hasV && hasR))) {
    if (
      await serveBinaryEntry(res, cached, true, true, {
        size,
        download,
        cacheKey,
        downloadName: `hero_${idx + 1}`,
      })
    ) {
      return;
    }
  }

  const { data } = await supabase!
    .from('site_settings')
    .select('hero_images')
    .eq('id', 1)
    .maybeSingle();
  const list = Array.isArray(data?.hero_images) ? data.hero_images : [];
  await sendBinaryMedia(res, list[idx], hasV || hasR, cacheKey, false, {
    size,
    download,
    downloadName: `hero_${idx + 1}`,
  });
});

app.get('/api/media/logo', requireSupabase, async (req, res) => {
  const cacheKey = 'logo';
  const vParam = typeof req.query.v === 'string' ? req.query.v.trim() : '';
  const rParam = typeof req.query.r === 'string' ? req.query.r.trim() : '';
  const hasV = Boolean(vParam);
  const hasR = Boolean(rParam);
  const size = parseMediaSizeVariant(req.query.size);
  const download = parseDownloadFlag(req.query.download);
  const cached = hasV || hasR ? getBinaryCache(cacheKey) : null;
  if (cached && ((hasV && cached.hash && cached.hash === vParam) || (!hasV && hasR))) {
    if (
      await serveBinaryEntry(res, cached, true, true, {
        size,
        download,
        cacheKey,
        downloadName: 'logo',
      })
    ) {
      return;
    }
  }

  const { data } = await supabase!
    .from('site_settings')
    .select('logo_url')
    .eq('id', 1)
    .maybeSingle();
  await sendBinaryMedia(res, data?.logo_url, hasV || hasR, cacheKey, false, {
    size,
    download,
    downloadName: 'logo',
  });
});

app.get('/api/media/:type/:id/:idx', requireSupabase, async (req, res) => {
  const type = cleanText(req.params.type, 20);
  const id = cleanText(req.params.id, 80);
  const idx = Number(req.params.idx);
  const table =
    type === 'event' ? 'events' : type === 'notice' ? 'notices' : type === 'news' ? 'news' : '';
  if (!table || !Number.isInteger(idx) || idx < 0) {
    res.status(404).end();
    return;
  }
  const cacheKey = `${type}:${id}:${idx}`;
  const vParam = typeof req.query.v === 'string' ? req.query.v.trim() : '';
  const rParam = typeof req.query.r === 'string' ? req.query.r.trim() : '';
  const hasV = Boolean(vParam);
  const hasR = Boolean(rParam);
  const size = parseMediaSizeVariant(req.query.size);
  const download = parseDownloadFlag(req.query.download);
  const cached = hasV || hasR ? getBinaryCache(cacheKey) : null;
  if (cached && ((hasV && cached.hash && cached.hash === vParam) || (!hasV && hasR))) {
    if (
      await serveBinaryEntry(res, cached, true, true, {
        size,
        download,
        cacheKey,
        downloadName: `${type}_${id}_${idx + 1}`,
      })
    ) {
      return;
    }
  }

  let { data, error } = await supabase!
    .from(table)
    .select('image_url, images')
    .eq('id', id)
    .maybeSingle();
  if (error && isMissingSchemaError(error)) {
    ({ data, error } = await supabase!.from(table).select('image_url').eq('id', id).maybeSingle());
  }
  if (error || !data) {
    res.status(404).end();
    return;
  }
  const media = decodeRowImages(data);
  await sendBinaryMedia(res, media.images?.[idx], hasV || hasR, cacheKey, false, {
    size,
    download,
    downloadName: `${type}_${id}_${idx + 1}`,
  });
});

function normalizePhoneForMatch(raw: unknown): string {
  const digits = normalizeAsciiDigits(raw).replace(/\D/g, '');
  if (!digits) return '';
  let normalized = digits;
  if (normalized.startsWith('880') && normalized.length >= 13) {
    normalized = `0${normalized.slice(3)}`;
  } else if (normalized.startsWith('88') && normalized.length >= 12) {
    normalized = normalized.slice(2);
  }
  if (normalized.length === 10 && normalized.startsWith('1')) {
    normalized = `0${normalized}`;
  }
  return normalized;
}

function normalizeNameForMatch(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/^মো[.:ঃ]?\s+/i, 'মোঃ ')
    .replace(/[.:]+/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function normalizeTextForMatch(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

// Public: Member registration (Biodata)
app.post('/api/members', requireSupabase, rateLimit('biodata', 15, 60_000), async (req, res) => {
  const b = req.body || {};
  const name = cleanText(b.name, 120);
  const age = Number(normalizeAsciiDigits(b.age));
  const profession = cleanText(b.profession, 120);
  const area = cleanText(b.area, 80);
  const phone = cleanText(b.phone, 40);
  const email = cleanText(b.email, 160);
  const education = cleanText(b.education, 160);
  const hobbies = cleanText(b.hobbies, 240);

  if (!name || !profession || !area || !Number.isInteger(age) || age < 16 || age > 100) {
    res.status(400).json({ error: 'অনুগ্রহ করে সকল বাধ্যতামূলক ক্ষেত্র সঠিকভাবে পূরণ করুন' });
    return;
  }
  if (email && !isValidEmail(email)) {
    res.status(400).json({ error: 'অনুগ্রহ করে সঠিক ইমেইল ঠিকানা দিন' });
    return;
  }

  const rawPassword = typeof b.password === 'string' ? normalizeAsciiDigits(b.password).trim() : '';
  if (rawPassword && (rawPassword.length < 4 || rawPassword.length > 100)) {
    res.status(400).json({ error: 'লগইন পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে' });
    return;
  }

  const bloodGroup = cleanBloodGroup(b.bloodGroup);
  if (b.bloodGroup !== undefined && String(b.bloodGroup || '').trim() && !bloodGroup) {
    res.status(400).json({ error: 'অনুগ্রহ করে সঠিক রক্তের গ্রুপ নির্বাচন করুন' });
    return;
  }

  const rawSafePhoto = isSafeImageDataOrUrl(b.photoUrl);
  const photoUrl = await normalizeUploadedImageForStorage(rawSafePhoto, {
    maxDim: 960,
    quality: 76,
    maxBytes: STORAGE_IMAGE_TARGET_BYTES,
  });
  const photoVisible = true;
  const id = makeId('mem');
  const joinedAt = todayIso();

  try {
    // Public biodata duplicate checking is intentionally disabled so submissions never fail.
    // Admins can review and manage duplicate members from Admin Dashboard.

    const staffCaller = await resolveStaffSession(req);
    let memberNo = '';
    if (staffCaller && b.memberNo !== undefined && String(b.memberNo || '').trim()) {
      const requestedNo = normalizeMemberNoInput(b.memberNo);
      if (!requestedNo || !isValidMemberNoFormat(requestedNo)) {
        res.status(400).json({ error: 'সঠিক সদস্য নং দিন (যেমন: CKS-105)' });
        return;
      }
      const { data: conflictRows } = await supabase!
        .from('members')
        .select('id, name, member_no')
        .ilike('member_no', requestedNo)
        .limit(1);
      if (conflictRows && conflictRows.length > 0) {
        res.status(409).json({
          error: `সদস্য নং (${conflictRows[0].member_no}) ইতিমধ্যে '${conflictRows[0].name}'-এর জন্য ব্যবহৃত হচ্ছে`,
        });
        return;
      }
      memberNo = requestedNo;
    } else {
      memberNo = await computeNextMemberNo(supabase!);
    }
    const baseInsert: Record<string, unknown> = {
      id,
      member_no: memberNo,
      name,
      age,
      profession,
      area,
      education: education || null,
      phone: phone || null,
      email: email || null,
      hobbies: hobbies || null,
      about: cleanText(b.about, 1200) || null,
      photo_url: photoUrl,
      photo_visible: photoVisible,
      joined_at: joinedAt,
    };

    const insertPayload = bloodGroup ? { ...baseInsert, blood_group: bloodGroup } : baseInsert;

    let { data, error } = await supabase!
      .from('members')
      .insert(insertPayload as never)
      .select()
      .single();

    if (error && isMissingSchemaError(error) && bloodGroup) {
      const retry = await supabase!.from('members').insert(baseInsert as never).select().single();
      data = retry.data;
      error = retry.error;
    }

    if (error || !data) {
      console.error('Insert member error:', error?.message);
      res.status(500).json({ error: 'বায়োডাটা সংরক্ষণ করা যায়নি' });
      return;
    }

    if (bloodGroup) {
      await saveMemberBloodGroupExtra(id, bloodGroup);
    }

    const referralInput = cleanText(
      b.referralCode ?? b.referredByMemberNo ?? b.referredByMemberId,
      80,
    );
    let savedReferral: StoredMemberReferral | undefined;
    if (referralInput) {
      const normalizedRefNo = normalizeMemberNoInput(referralInput);
      const refLower = referralInput.trim().replace(/^@+/, '').toLowerCase();
      // Cached metadata-only referral lookup (avoids 2,000-row full scan on every signup)
      const { byId, usernames } = await loadMembersLookupMap();
      let matchedRefRow: Record<string, any> | undefined;
      for (const row of byId.values()) {
        const rNo = String(row.member_no || '').toUpperCase();
        const rId = String(row.id || '');
        const rUser = String(usernames?.[rId] || '').toLowerCase();
        if (
          rId === referralInput ||
          (normalizedRefNo && rNo === normalizedRefNo.toUpperCase()) ||
          rNo.toLowerCase() === refLower ||
          (rUser && rUser === refLower)
        ) {
          matchedRefRow = row;
          break;
        }
      }
      if (matchedRefRow && String(matchedRefRow.id) !== id) {
        savedReferral = {
          referrerId: String(matchedRefRow.id),
          referrerMemberNo: String(matchedRefRow.member_no || ''),
          referrerName: String(matchedRefRow.name || ''),
          referredAt: new Date().toISOString(),
        };
      }
    }

    if (rawPassword || savedReferral) {
      const extras = await loadSiteExtras();
      const extrasPatch: Partial<StoredSiteExtras> = {};
      if (rawPassword) {
        extrasPatch.memberAuthHashes = {
          ...(extras.memberAuthHashes || {}),
          [id]: hashPasswordScrypt(rawPassword),
        };
        extrasPatch.memberAuthVersions = {
          ...(extras.memberAuthVersions || {}),
          [id]: 1,
        };
      }
      if (savedReferral) {
        extrasPatch.memberReferrals = {
          ...(extras.memberReferrals || {}),
          [id]: savedReferral,
        };
      }
      await saveSiteExtras(extrasPatch);
    }

    const caller = await resolveStaffSession(req);
    if (caller?.role === 'moderator') {
      await recordModeratorActivity(
        res,
        {
          action: 'create',
          entityType: 'member',
          entityId: id,
          summary: `নতুন সদস্য '${name}' (${memberNo}) যোগ করেছেন`,
          afterData: { ...data },
        },
        caller,
      );
    }

    membersLookupCache = null;
    invalidateBootstrapCache({ mediaChanged: Boolean(photoUrl) });
    if (photoUrl && photoVisible) {
      parseAndCacheRawMedia(`member:${id}`, photoUrl, { isHiddenMember: false });
      void updateThumbBundleForMember(id, photoUrl, true);
    }

    // Welcome email with member number & login password (never fails or blocks signup)
    const emailConfigured = getBulkChannelEnv().emailConfigured;
    let emailSent = false;
    if (email && isValidEmail(email) && emailConfigured) {
      const passwordForEmail = rawPassword || MEMBER_DEFAULT_PASSWORD;
      const welcomeText = [
        `আসসালামু আলাইকুম ${name},`,
        '',
        'চিরকুমার সংঘ বাংলাদেশ-এ আপনার বায়োডাটা সফলভাবে জমা হয়েছে। আপনাকে আন্তরিক স্বাগতম!',
        '',
        'আপনার লগইন তথ্য নিচে দেওয়া হলো:',
        `সদস্য নম্বর: ${memberNo}`,
        `ইমেইল: ${email}`,
        `পাসওয়ার্ড: ${passwordForEmail}`,
        '',
        'নিরাপত্তার জন্য লগইন করার পর সদস্য ড্যাশবোর্ড থেকে আপনি নিজের পাসওয়ার্ড পরিবর্তন করে নিতে পারবেন।',
      ].join('\n');
      try {
        const emailResult = await Promise.race([
          sendTransactionalEmail({
            to: email,
            subject: `স্বাগতম! আপনার সদস্য নং ও লগইন তথ্য (${memberNo}) — চিরকুমার সংঘ বাংলাদেশ`,
            text: welcomeText,
            viewUrl: `${OFFICIAL_WEBSITE_URL}/member/login`,
          }),
          new Promise<{ ok: false; error: string }>((resolve) =>
            setTimeout(() => resolve({ ok: false, error: 'timeout' }), 4500),
          ),
        ]);
        emailSent = Boolean(emailResult?.ok);
      } catch {
        emailSent = false;
      }
    }

    res.status(201).json({
      member: mapMemberRow(
        data,
        Boolean(caller),
        true,
        bloodGroup ? { [id]: bloodGroup } : undefined,
        undefined,
        savedReferral ? { [id]: savedReferral } : undefined,
      ),
      emailSent,
      emailConfigured,
    });
  } catch (err) {
    console.error('Insert member failed:', err);
    res.status(500).json({ error: 'সার্ভার ত্রুটি হয়েছে' });
  }
});

// Public: Existing member sets or updates their blood group from Blood Search page
app.post(
  '/api/members/blood-group',
  requireSupabase,
  rateLimit('blood_group', 25, 60_000),
  async (req, res) => {
    const b = req.body || {};
    const memberId = cleanText(b.memberId, 80);
    const bloodGroup = cleanBloodGroup(b.bloodGroup);

    if (!memberId || !bloodGroup) {
      res.status(400).json({ error: 'সদস্য প্রোফাইল ও সঠিক রক্তের গ্রুপ নির্বাচন করুন' });
      return;
    }

    const { data: existing, error: findErr } = await supabase!
      .from('members')
      .select('id, name')
      .eq('id', memberId)
      .maybeSingle();

    if (findErr || !existing) {
      res.status(404).json({ error: 'সদস্য প্রোফাইল পাওয়া যায়নি' });
      return;
    }

    const updRes = await supabase!
      .from('members')
      .update({ blood_group: bloodGroup })
      .eq('id', memberId);

    const okExtras = await saveMemberBloodGroupExtra(memberId, bloodGroup);
    if (updRes.error && !isMissingSchemaError(updRes.error) && !okExtras) {
      res.status(500).json({ error: 'রক্তের গ্রুপ সংরক্ষণ করা যায়নি' });
      return;
    }

    invalidateBootstrapCache({ mediaChanged: false });
    res.json({ ok: true, memberId, bloodGroup });
  },
);

// Staff (Admin + Moderator): Update / Delete member
app.put('/api/members/:id', requireSupabase, requireStaff, async (req, res) => {
  const id = cleanText(req.params.id, 80);
  const b = req.body || {};
  const updates: Record<string, any> = {};

  if (b.memberNo !== undefined) {
    const requestedNo = normalizeMemberNoInput(b.memberNo);
    if (!requestedNo || !isValidMemberNoFormat(requestedNo)) {
      res.status(400).json({ error: 'সঠিক সদস্য নং দিন (যেমন: CKS-105)' });
      return;
    }
    const { data: conflictRows, error: conflictErr } = await supabase!
      .from('members')
      .select('id, name, member_no')
      .neq('id', id)
      .ilike('member_no', requestedNo)
      .limit(1);
    if (conflictErr) {
      res.status(500).json({ error: 'সদস্য নং যাচাই করা যায়নি' });
      return;
    }
    if (conflictRows && conflictRows.length > 0) {
      res.status(409).json({
        error: `সদস্য নং (${conflictRows[0].member_no}) ইতিমধ্যে '${conflictRows[0].name}'-এর জন্য ব্যবহৃত হচ্ছে`,
      });
      return;
    }
    updates.member_no = requestedNo;
  }

  if (b.name !== undefined) updates.name = cleanText(b.name, 120);
  if (b.age !== undefined) {
    const age = Number(normalizeAsciiDigits(b.age));
    if (!Number.isInteger(age) || age < 16 || age > 100) {
      res.status(400).json({ error: 'সঠিক বয়স দিন' });
      return;
    }
    updates.age = age;
  }
  if (b.profession !== undefined) updates.profession = cleanText(b.profession, 120);
  if (b.area !== undefined) updates.area = cleanText(b.area, 80);
  let nextBloodGroup: string | null | undefined;
  if (b.bloodGroup !== undefined) {
    const rawBg = String(b.bloodGroup || '').trim();
    if (!rawBg) {
      nextBloodGroup = null;
      updates.blood_group = null;
    } else {
      const parsedBg = cleanBloodGroup(rawBg);
      if (!parsedBg) {
        res.status(400).json({ error: 'সঠিক রক্তের গ্রুপ নির্বাচন করুন' });
        return;
      }
      nextBloodGroup = parsedBg;
      updates.blood_group = parsedBg;
    }
  }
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
  if (b.photoVisible !== undefined) updates.photo_visible = true;

  const needsFullBeforePhoto =
    res.locals.adminRole === 'moderator' ||
    (typeof b.photoUrl === 'string' && b.photoUrl.trim().startsWith('/api/media/'));
  const beforeRes = needsFullBeforePhoto
    ? await supabase!.from('members').select('*').eq('id', id).maybeSingle()
    : await supabase!.from('members').select('id, member_no, name, photo_visible').eq('id', id).maybeSingle();
  const beforeRow = (beforeRes.data as Record<string, any> | null) ?? null;

  if (b.photoUrl !== undefined) {
    const resolved = resolveIncomingSingleImage(b.photoUrl, beforeRow?.photo_url);
    updates.photo_url = await normalizeUploadedImageForStorage(resolved, {
      maxDim: 960,
      quality: 76,
      maxBytes: STORAGE_IMAGE_TARGET_BYTES,
    });
  }

  let { data, error } =
    Object.keys(updates).length > 0
      ? await supabase!.from('members').update(updates).eq('id', id).select().single()
      : { data: beforeRow, error: null };

  if (error && isMissingSchemaError(error) && 'blood_group' in updates) {
    const { blood_group: _ignore, ...fallbackUpdates } = updates;
    if (Object.keys(fallbackUpdates).length > 0) {
      const retry = await supabase!
        .from('members')
        .update(fallbackUpdates)
        .eq('id', id)
        .select()
        .single();
      data = retry.data;
      error = retry.error;
    } else {
      data = beforeRow;
      error = null;
    }
  }

  if (error || !data) {
    res.status(500).json({ error: 'সদস্য আপডেট করা যায়নি' });
    return;
  }

  if (nextBloodGroup !== undefined) {
    await saveMemberBloodGroupExtra(id, nextBloodGroup);
  }

  if (beforeRow && data.member_no && beforeRow.member_no !== data.member_no) {
    await supabase!
      .from('poll_votes')
      .update({ member_no: data.member_no })
      .eq('member_id', id);
  }

  if (beforeRow) {
    const numberNote =
      beforeRow.member_no !== data.member_no
        ? `${beforeRow.member_no} -> ${data.member_no}`
        : String(data.member_no || beforeRow.member_no || '');
    await recordModeratorActivity(res, {
      action: 'update',
      entityType: 'member',
      entityId: id,
      summary: `সদস্য '${beforeRow.name}' (${numberNote}) সম্পাদনা করেছেন`,
      beforeData: beforeRow,
      afterData: data,
    });
  }

  const extras = await loadSiteExtras();
  const memberMediaChanged = 'photo_url' in updates || 'photo_visible' in updates;
  invalidateBootstrapCache({
    mediaChanged: memberMediaChanged,
  });
  if (memberMediaChanged) {
    binaryMediaCache.delete(`member:${id}`);
    if (data.photo_url) {
      parseAndCacheRawMedia(`member:${id}`, data.photo_url, { isHiddenMember: false });
    }
    void updateThumbBundleForMember(id, data.photo_url, true);
  }
  res.json({
    member: mapMemberRow(
      data,
      true,
      true,
      extras.memberBloodGroups,
      extras.memberUsernames,
      extras.memberReferrals,
    ),
  });
});

app.delete('/api/members/:id', requireSupabase, requireStaff, async (req, res) => {
  const id = cleanText(req.params.id, 80);
  const { data: beforeRow } = await supabase!
    .from('members')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  const { error } = await supabase!.from('members').delete().eq('id', id);
  if (error) {
    res.status(500).json({ error: 'সদস্য মুছে ফেলা যায়নি' });
    return;
  }

  const affectedCommittees: { id: string; assignments: any[] }[] = [];
  const { data: committees } = await supabase!.from('committees').select('id, assignments');
  for (const c of committees || []) {
    if (!Array.isArray(c.assignments)) continue;
    const nextAssignments = c.assignments.filter((a: any) => {
      if (a?.memberId !== id) return true;
      // Keep permanently saved snapshot entries intact even if deleted from member biodata
      return Boolean(a?.lockedAt);
    });
    if (nextAssignments.length !== c.assignments.length) {
      affectedCommittees.push({ id: c.id, assignments: c.assignments });
      await supabase!
        .from('committees')
        .update({ assignments: nextAssignments })
        .eq('id', c.id);
    }
  }

  if (beforeRow) {
    await recordModeratorActivity(res, {
      action: 'delete',
      entityType: 'member',
      entityId: id,
      summary: `সদস্য '${beforeRow.name}' (${beforeRow.member_no}) মুছে ফেলেছেন`,
      beforeData: { member: beforeRow, affectedCommittees },
    });
  }

  invalidateBootstrapCache();
  void updateThumbBundleForMember(id, null, false);
  res.json({ ok: true });
});

// Notices (Staff: Admin + Moderator)
app.post('/api/notices', requireSupabase, requireStaff, async (req, res) => {
  const b = req.body || {};
  const title = cleanText(b.title, 200);
  const date = cleanText(b.date, 20);
  if (!title || !date) {
    res.status(400).json({ error: 'শিরোনাম ও তারিখ আবশ্যক' });
    return;
  }
  const id = makeId('not');
  const images = await normalizeImageListForStorage(sanitizeImageList(b.images, b.imageUrl), {
    maxDim: 1080,
    quality: 76,
    maxBytes: STORAGE_IMAGE_TARGET_BYTES,
  });
  const insertPayload: Record<string, any> = {
    id,
    title,
    description: cleanText(b.description, 4000),
    date,
    time: cleanText(b.time, 60) || null,
    location: cleanText(b.location, 160) || null,
    image_url: images[0] || null,
    images,
    pdf_name: cleanText(b.pdfName, 160) || null,
    pdf_data_url: isSafePdfDataUrl(b.pdfDataUrl),
  };

  let { data, error } = await supabase!.from('notices').insert(insertPayload).select().single();
  if (error && isMissingSchemaError(error)) {
    const noImagesColPayload: Record<string, any> = {
      ...insertPayload,
      image_url: encodeGalleryFallback(images),
    };
    delete noImagesColPayload.images;
    ({ data, error } = await supabase!.from('notices').insert(noImagesColPayload).select().single());
    if (error && isMissingSchemaError(error)) {
      const legacyPayload: Record<string, any> = { ...noImagesColPayload };
      delete legacyPayload.image_url;
      ({ data, error } = await supabase!.from('notices').insert(legacyPayload).select().single());
    }
  }
  if (error || !data) {
    console.error('Notice insert error:', error?.code, error?.message);
    res.status(500).json({ error: 'নোটিশ যোগ করা যায়নি' });
    return;
  }
  const notifId = makeId('ntf');
  await supabase!.from('notifications').insert({
    id: notifId,
    title: 'নতুন নোটিশ প্রকাশিত হয়েছে',
    message: title,
    created_at: todayIso(),
    link: `/notices/${id}`,
  });

  await recordModeratorActivity(res, {
    action: 'create',
    entityType: 'notice',
    entityId: id,
    summary: `নতুন নোটিশ '${title}' যোগ করেছেন`,
    afterData: {
      id: data.id,
      title: data.title,
      date: data.date,
      pdf_name: data.pdf_name,
      _autoNotificationId: notifId,
    },
  });

  invalidateBootstrapCache();
  await sendPushToAllSubscribers({
    title: 'নতুন নোটিশ প্রকাশিত হয়েছে',
    body: title,
    url: `/notices/${id}`,
    tag: `cksb-${notifId}`,
  });
  const media = decodeRowImages(data);
  res.status(201).json({
    notice: {
      id: data.id,
      title: data.title,
      description: data.description,
      date: data.date,
      time: data.time || undefined,
      location: data.location || undefined,
      imageUrl: media.imageUrl,
      images: media.images,
      pdfName: data.pdf_name || undefined,
    },
  });
});

app.put('/api/notices/:id', requireSupabase, requireStaff, async (req, res) => {
  const id = cleanText(req.params.id, 80);
  const b = req.body || {};

  const { data: beforeRow } = await supabase!
    .from('notices')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  const existingImages = decodeRowImages(beforeRow).images || [];

  const updates: Record<string, any> = {};
  if (b.title !== undefined) updates.title = cleanText(b.title, 200);
  if (b.description !== undefined) updates.description = cleanText(b.description, 4000);
  if (b.date !== undefined) updates.date = cleanText(b.date, 20);
  if (b.time !== undefined) updates.time = cleanText(b.time, 60) || null;
  if (b.location !== undefined) updates.location = cleanText(b.location, 160) || null;
  let parsedImages: string[] | null = null;
  if (b.images !== undefined || b.imageUrl !== undefined) {
    parsedImages = await normalizeImageListForStorage(
      resolveIncomingImageList(b.images, b.imageUrl, existingImages),
      { maxDim: 1080, quality: 76, maxBytes: STORAGE_IMAGE_TARGET_BYTES },
    );
    updates.image_url = parsedImages[0] || null;
    updates.images = parsedImages;
  }
  if (b.pdfName !== undefined) updates.pdf_name = cleanText(b.pdfName, 160) || null;
  if (b.pdfDataUrl !== undefined) updates.pdf_data_url = isSafePdfDataUrl(b.pdfDataUrl);

  let { data, error } = await supabase!
    .from('notices')
    .update(updates)
    .eq('id', id)
    .select('id, title, description, date, time, location, image_url, images, pdf_name')
    .single();
  if (error && isMissingSchemaError(error)) {
    const noImagesColUpdates = { ...updates };
    delete noImagesColUpdates.images;
    if (parsedImages !== null) {
      noImagesColUpdates.image_url = encodeGalleryFallback(parsedImages);
    }
    ({ data, error } = await supabase!
      .from('notices')
      .update(noImagesColUpdates)
      .eq('id', id)
      .select('id, title, description, date, time, location, image_url, pdf_name')
      .single());
    if (error && isMissingSchemaError(error)) {
      const legacyUpdates = { ...noImagesColUpdates };
      delete legacyUpdates.image_url;
      ({ data, error } = await supabase!
        .from('notices')
        .update(legacyUpdates)
        .eq('id', id)
        .select('id, title, description, date, time, location, pdf_name')
        .single());
    }
  }
  if (error || !data) {
    res.status(500).json({ error: 'নোটিশ আপডেট করা যায়নি' });
    return;
  }

  if (beforeRow) {
    await recordModeratorActivity(res, {
      action: 'update',
      entityType: 'notice',
      entityId: id,
      summary: `নোটিশ '${beforeRow.title}' সম্পাদনা করেছেন`,
      beforeData: beforeRow,
      afterData: data,
    });
  }

  invalidateBootstrapCache();
  const media = decodeRowImages(data);
  res.json({
    notice: {
      id: data.id,
      title: data.title,
      description: data.description,
      date: data.date,
      time: data.time || undefined,
      location: data.location || undefined,
      imageUrl: media.imageUrl,
      images: media.images,
      pdfName: data.pdf_name || undefined,
    },
  });
});

// Public: On-demand notice PDF download or inline preview (keeps /api/bootstrap tiny & fast)
app.get('/api/notices/:id/pdf', requireSupabase, async (req, res) => {
  const id = cleanText(req.params.id, 80);
  const inline = req.query.inline === '1';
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
  const disp = inline ? 'inline' : 'attachment';
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `${disp}; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(rawName)}`,
  );
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send(buf);
});

app.delete('/api/notices/:id', requireSupabase, requireStaff, async (req, res) => {
  const id = cleanText(req.params.id, 80);
  const { data: beforeRow } = await supabase!
    .from('notices')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  const { error } = await supabase!.from('notices').delete().eq('id', id);
  if (error) {
    res.status(500).json({ error: 'নোটিশ মুছে ফেলা যায়নি' });
    return;
  }
  if (beforeRow) {
    await recordModeratorActivity(res, {
      action: 'delete',
      entityType: 'notice',
      entityId: id,
      summary: `নোটিশ '${beforeRow.title}' মুছে ফেলেছেন`,
      beforeData: beforeRow,
    });
  }
  invalidateBootstrapCache();
  res.json({ ok: true });
});

// Events (Staff: Admin + Moderator)
app.post('/api/events', requireSupabase, requireStaff, async (req, res) => {
  const b = req.body || {};
  const title = cleanText(b.title, 200);
  const date = cleanText(b.date, 20);
  if (!title || !date) {
    res.status(400).json({ error: 'ইভেন্টের নাম ও তারিখ আবশ্যক' });
    return;
  }
  const id = makeId('evt');
  const location = cleanText(b.location, 200) || 'ঢাকা';
  const images = await normalizeImageListForStorage(sanitizeImageList(b.images, b.imageUrl), {
    maxDim: 1080,
    quality: 76,
    maxBytes: STORAGE_IMAGE_TARGET_BYTES,
  });
  const insertPayload: Record<string, any> = {
    id,
    title,
    description: cleanText(b.description, 3000),
    date,
    time: cleanText(b.time, 80) || 'বিকাল ৪:০০ মিনিট',
    location,
    image_url: images[0] || null,
    images,
    pdf_name: cleanText(b.pdfName, 160) || null,
    pdf_data_url: isSafePdfDataUrl(b.pdfDataUrl),
    rsvp_count: 1,
  };
  let { data, error } = await supabase!.from('events').insert(insertPayload).select().single();
  if (error && isMissingSchemaError(error)) {
    const noImagesColPayload: Record<string, any> = {
      ...insertPayload,
      image_url: encodeGalleryFallback(images),
    };
    delete noImagesColPayload.images;
    ({ data, error } = await supabase!.from('events').insert(noImagesColPayload).select().single());
    if (error && isMissingSchemaError(error)) {
      const legacyPayload: Record<string, any> = { ...noImagesColPayload };
      delete legacyPayload.pdf_name;
      delete legacyPayload.pdf_data_url;
      ({ data, error } = await supabase!.from('events').insert(legacyPayload).select().single());
    }
  }
  if (error || !data) {
    res.status(500).json({ error: 'ইভেন্ট যোগ করা যায়নি' });
    return;
  }
  const notifId = makeId('ntf');
  await supabase!.from('notifications').insert({
    id: notifId,
    title: 'নতুন ইভেন্ট ঘোষণা',
    message: `${title} — ${location}`,
    created_at: todayIso(),
    link: `/events/${id}`,
  });

  await recordModeratorActivity(res, {
    action: 'create',
    entityType: 'event',
    entityId: id,
    summary: `নতুন ইভেন্ট '${title}' যোগ করেছেন`,
    afterData: { ...data, _autoNotificationId: notifId },
  });

  invalidateBootstrapCache();
  await sendPushToAllSubscribers({
    title: 'নতুন ইভেন্ট ঘোষণা',
    body: `${title} — ${location}`,
    url: `/events/${id}`,
    tag: `cksb-${notifId}`,
  });
  const media = decodeRowImages(data);
  res.status(201).json({
    event: {
      id: data.id,
      title: data.title,
      description: data.description,
      date: data.date,
      time: data.time,
      location: data.location,
      imageUrl: media.imageUrl,
      images: media.images,
      pdfName: data.pdf_name || undefined,
      rsvpCount: data.rsvp_count,
    },
  });
});

app.put('/api/events/:id', requireSupabase, requireStaff, async (req, res) => {
  const id = cleanText(req.params.id, 80);
  const b = req.body || {};

  const { data: beforeRow } = await supabase!
    .from('events')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  const existingImages = decodeRowImages(beforeRow).images || [];

  const updates: Record<string, any> = {};
  if (b.title !== undefined) updates.title = cleanText(b.title, 200);
  if (b.description !== undefined) updates.description = cleanText(b.description, 3000);
  if (b.date !== undefined) updates.date = cleanText(b.date, 20);
  if (b.time !== undefined) updates.time = cleanText(b.time, 80);
  if (b.location !== undefined) updates.location = cleanText(b.location, 200);
  let parsedImages: string[] | null = null;
  if (b.images !== undefined || b.imageUrl !== undefined) {
    parsedImages = await normalizeImageListForStorage(
      resolveIncomingImageList(b.images, b.imageUrl, existingImages),
      { maxDim: 1080, quality: 76, maxBytes: STORAGE_IMAGE_TARGET_BYTES },
    );
    updates.image_url = parsedImages[0] || null;
    updates.images = parsedImages;
  }
  if (b.pdfName !== undefined) updates.pdf_name = cleanText(b.pdfName, 160) || null;
  if (b.pdfDataUrl !== undefined) updates.pdf_data_url = isSafePdfDataUrl(b.pdfDataUrl);

  let { data, error } = await supabase!
    .from('events')
    .update(updates)
    .eq('id', id)
    .select('id, title, description, date, time, location, image_url, images, pdf_name, rsvp_count')
    .single();
  if (error && isMissingSchemaError(error)) {
    const noImagesColUpdates = { ...updates };
    delete noImagesColUpdates.images;
    if (parsedImages !== null) {
      noImagesColUpdates.image_url = encodeGalleryFallback(parsedImages);
    }
    ({ data, error } = await supabase!
      .from('events')
      .update(noImagesColUpdates)
      .eq('id', id)
      .select('id, title, description, date, time, location, image_url, pdf_name, rsvp_count')
      .single());
    if (error && isMissingSchemaError(error)) {
      const legacyUpdates = { ...noImagesColUpdates };
      delete legacyUpdates.pdf_name;
      delete legacyUpdates.pdf_data_url;
      ({ data, error } = await supabase!
        .from('events')
        .update(legacyUpdates)
        .eq('id', id)
        .select('id, title, description, date, time, location, image_url, rsvp_count')
        .single());
    }
  }
  if (error || !data) {
    res.status(500).json({ error: 'ইভেন্ট আপডেট করা যায়নি' });
    return;
  }

  if (beforeRow) {
    await recordModeratorActivity(res, {
      action: 'update',
      entityType: 'event',
      entityId: id,
      summary: `ইভেন্ট '${beforeRow.title}' সম্পাদনা করেছেন`,
      beforeData: beforeRow,
      afterData: data,
    });
  }

  invalidateBootstrapCache();
  const media = decodeRowImages(data);
  res.json({
    event: {
      id: data.id,
      title: data.title,
      description: data.description,
      date: data.date,
      time: data.time,
      location: data.location,
      imageUrl: media.imageUrl,
      images: media.images,
      pdfName: (data as Record<string, any>).pdf_name || undefined,
      rsvpCount: Number(data.rsvp_count) || 0,
    },
  });
});

// Public: On-demand event PDF download or inline preview
app.get('/api/events/:id/pdf', requireSupabase, async (req, res) => {
  const id = cleanText(req.params.id, 80);
  const inline = req.query.inline === '1';
  const { data, error } = await supabase!
    .from('events')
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
  const rawName = (data.pdf_name || `${data.title || 'event'}.pdf`).replace(/[\r\n"]/g, '');
  const asciiFallback = rawName.replace(/[^\x20-\x7E]/g, '_') || 'event.pdf';
  const disp = inline ? 'inline' : 'attachment';
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `${disp}; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(rawName)}`,
  );
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send(buf);
});

app.delete('/api/events/:id', requireSupabase, requireStaff, async (req, res) => {
  const id = cleanText(req.params.id, 80);
  const { data: beforeRow } = await supabase!
    .from('events')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  const { error } = await supabase!.from('events').delete().eq('id', id);
  if (error) {
    res.status(500).json({ error: 'ইভেন্ট মুছে ফেলা যায়নি' });
    return;
  }
  if (beforeRow) {
    await recordModeratorActivity(res, {
      action: 'delete',
      entityType: 'event',
      entityId: id,
      summary: `ইভেন্ট '${beforeRow.title}' মুছে ফেলেছেন`,
      beforeData: beforeRow,
    });
  }
  invalidateBootstrapCache();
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
  invalidateBootstrapCache({ mediaChanged: false });
  res.json({ rsvpCount: nextCount });
});

app.post('/api/views', requireSupabase, rateLimit('content_views', 60, 60_000), async (req, res) => {
  const b = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const rawItems = Array.isArray(b.items)
    ? b.items.slice(0, 50)
    : b.kind && b.id
      ? [{ kind: b.kind, id: b.id }]
      : [];

  const deduped = new Map<string, { kind: ContentViewKind; id: string }>();
  for (const entry of rawItems) {
    if (!entry || typeof entry !== 'object') continue;
    const rawKind = typeof (entry as any).kind === 'string' ? (entry as any).kind.trim() : '';
    const rawId = cleanText((entry as any).id, 80);
    if (!CONTENT_VIEW_KIND_SET.has(rawKind) || !rawId || !/^[A-Za-z0-9_:-]{1,80}$/.test(rawId)) {
      continue;
    }
    const key = `${rawKind}:${rawId}`;
    if (!deduped.has(key)) {
      deduped.set(key, { kind: rawKind as ContentViewKind, id: rawId });
    }
  }

  if (deduped.size === 0) {
    res.status(400).json({ error: 'সঠিক তথ্য প্রদান করুন' });
    return;
  }

  const byKind: Record<ContentViewKind, string[]> = {
    notice: [],
    event: [],
    news: [],
    notification: [],
  };
  for (const item of deduped.values()) {
    byKind[item.kind].push(item.id);
  }

  const tableMap: Record<ContentViewKind, string> = {
    notice: 'notices',
    event: 'events',
    news: 'news',
    notification: 'notifications',
  };

  const existingValidItems: Array<{ kind: ContentViewKind; id: string }> = [];
  const cachedData = publicBootstrapCache?.body?.data;
  const cachedIdSets: Record<ContentViewKind, Set<string>> | null = cachedData
    ? {
        notice: new Set((cachedData.notices || []).map((x: any) => String(x?.id || ''))),
        event: new Set((cachedData.events || []).map((x: any) => String(x?.id || ''))),
        news: new Set((cachedData.news || []).map((x: any) => String(x?.id || ''))),
        notification: new Set(
          (cachedData.notifications || []).map((x: any) => String(x?.id || '')),
        ),
      }
    : null;

  await Promise.all(
    CONTENT_VIEW_KINDS.map(async (kind) => {
      const ids = byKind[kind];
      if (ids.length === 0) return;
      // Fast path: validate against warm RAM bootstrap cache (0 D1 queries!)
      if (cachedIdSets) {
        const missingIds: string[] = [];
        for (const id of ids) {
          if (cachedIdSets[kind].has(id)) {
            existingValidItems.push({ kind, id });
          } else {
            missingIds.push(id);
          }
        }
        if (missingIds.length === 0) return;
        const { data } = await supabase!.from(tableMap[kind]).select('id').in('id', missingIds);
        if (Array.isArray(data)) {
          for (const row of data) {
            if (row && typeof row.id === 'string') {
              existingValidItems.push({ kind, id: row.id });
            }
          }
        }
        return;
      }
      const { data } = await supabase!.from(tableMap[kind]).select('id').in('id', ids);
      if (Array.isArray(data)) {
        for (const row of data) {
          if (row && typeof row.id === 'string') {
            existingValidItems.push({ kind, id: row.id });
          }
        }
      }
    }),
  );

  if (existingValidItems.length === 0) {
    res.json({ ok: true, counts: [] });
    return;
  }

  const counts = await incrementContentViewsBatch(existingValidItems);
  res.json({ ok: true, counts });
});

// News Posts (Staff: Admin + Moderator)
app.post('/api/news', requireSupabase, requireStaff, async (req, res) => {
  const b = req.body || {};
  const title = cleanText(b.title, 240);
  const content = cleanText(b.content, 12000);
  if (!title || !content) {
    res.status(400).json({ error: 'নিউজের শিরোনাম ও বিস্তারিত লেখা আবশ্যক' });
    return;
  }
  const id = makeId('nws');
  const summary = cleanText(b.summary, 600) || content.slice(0, 220);
  const category = cleanText(b.category, 60) || 'সংবাদ';
  const author = cleanText(b.author, 100) || 'সংবাদ ডেস্ক';
  const images = await normalizeImageListForStorage(sanitizeImageList(b.images, b.imageUrl), {
    maxDim: 1080,
    quality: 76,
    maxBytes: STORAGE_IMAGE_TARGET_BYTES,
  });
  const publishedAt = cleanText(b.publishedAt, 20) || todayIso();

  const insertPayload: Record<string, any> = {
    id,
    title,
    summary,
    content,
    category,
    author,
    image_url: images[0] || null,
    images,
    published_at: publishedAt,
  };

  let { data, error } = await supabase!.from('news').insert(insertPayload).select().single();
  if (error && isMissingSchemaError(error)) {
    const noImagesColPayload: Record<string, any> = {
      ...insertPayload,
      image_url: encodeGalleryFallback(images),
    };
    delete noImagesColPayload.images;
    ({ data, error } = await supabase!.from('news').insert(noImagesColPayload).select().single());
  }

  if (error || !data) {
    if (isMissingSchemaError(error)) {
      res.status(400).json({
        error: 'নিউজ টেবিল এখনো ডাটাবেসে নেই — Supabase SQL Editor-এ নতুন SQL মাইগ্রেশন রান করুন',
        schemaPending: true,
      });
      return;
    }
    res.status(500).json({ error: 'নিউজ প্রকাশ করা যায়নি' });
    return;
  }

  const notifId = makeId('ntf');
  await supabase!.from('notifications').insert({
    id: notifId,
    title: 'নতুন নিউজ প্রকাশিত হয়েছে',
    message: title,
    created_at: todayIso(),
    link: `/news/${id}`,
  });

  await recordModeratorActivity(res, {
    action: 'create',
    entityType: 'news',
    entityId: id,
    summary: `নতুন নিউজ '${title}' প্রকাশ করেছেন`,
    afterData: { ...data, _autoNotificationId: notifId },
  });

  invalidateBootstrapCache();
  await sendPushToAllSubscribers({
    title: 'নতুন নিউজ প্রকাশিত হয়েছে',
    body: title,
    url: `/news/${id}`,
    tag: `cksb-${notifId}`,
  });
  const media = decodeRowImages(data);
  res.status(201).json({
    newsItem: {
      id: data.id,
      title: data.title,
      summary: data.summary || '',
      content: data.content || '',
      category: data.category || 'সংবাদ',
      author: data.author || undefined,
      imageUrl: media.imageUrl,
      images: media.images,
      publishedAt: data.published_at || publishedAt,
    },
  });
});

app.put('/api/news/:id', requireSupabase, requireStaff, async (req, res) => {
  const id = cleanText(req.params.id, 80);
  const b = req.body || {};

  const { data: beforeRow, error: fetchErr } = await supabase!
    .from('news')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (fetchErr && isMissingSchemaError(fetchErr)) {
    res.status(400).json({
      error: 'নিউজ টেবিল এখনো ডাটাবেসে নেই — Supabase SQL Editor-এ নতুন SQL মাইগ্রেশন রান করুন',
      schemaPending: true,
    });
    return;
  }

  const existingImages = decodeRowImages(beforeRow).images || [];

  const updates: Record<string, any> = {};
  if (b.title !== undefined) updates.title = cleanText(b.title, 240);
  if (b.summary !== undefined) updates.summary = cleanText(b.summary, 600);
  if (b.content !== undefined) updates.content = cleanText(b.content, 12000);
  if (b.category !== undefined) updates.category = cleanText(b.category, 60) || 'সংবাদ';
  if (b.author !== undefined) updates.author = cleanText(b.author, 100);
  let parsedImages: string[] | null = null;
  if (b.images !== undefined || b.imageUrl !== undefined) {
    parsedImages = await normalizeImageListForStorage(
      resolveIncomingImageList(b.images, b.imageUrl, existingImages),
      { maxDim: 1080, quality: 76, maxBytes: STORAGE_IMAGE_TARGET_BYTES },
    );
    updates.image_url = parsedImages[0] || null;
    updates.images = parsedImages;
  }
  if (b.publishedAt !== undefined) updates.published_at = cleanText(b.publishedAt, 20) || todayIso();

  let { data, error } = await supabase!.from('news').update(updates).eq('id', id).select().single();
  if (error && isMissingSchemaError(error)) {
    const noImagesColUpdates = { ...updates };
    delete noImagesColUpdates.images;
    if (parsedImages !== null) {
      noImagesColUpdates.image_url = encodeGalleryFallback(parsedImages);
    }
    ({ data, error } = await supabase!
      .from('news')
      .update(noImagesColUpdates)
      .eq('id', id)
      .select()
      .single());
  }
  if (error || !data) {
    res.status(500).json({ error: 'নিউজ আপডেট করা যায়নি' });
    return;
  }

  if (beforeRow) {
    await recordModeratorActivity(res, {
      action: 'update',
      entityType: 'news',
      entityId: id,
      summary: `নিউজ '${beforeRow.title}' সম্পাদনা করেছেন`,
      beforeData: beforeRow,
      afterData: data,
    });
  }

  invalidateBootstrapCache();
  const media = decodeRowImages(data);
  res.json({
    newsItem: {
      id: data.id,
      title: data.title,
      summary: data.summary || '',
      content: data.content || '',
      category: data.category || 'সংবাদ',
      author: data.author || undefined,
      imageUrl: media.imageUrl,
      images: media.images,
      publishedAt: data.published_at || todayIso(),
    },
  });
});

app.delete('/api/news/:id', requireSupabase, requireStaff, async (req, res) => {
  const id = cleanText(req.params.id, 80);
  const { data: beforeRow, error: fetchErr } = await supabase!
    .from('news')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (fetchErr && isMissingSchemaError(fetchErr)) {
    res.status(400).json({
      error: 'নিউজ টেবিল এখনো ডাটাবেসে নেই — Supabase SQL Editor-এ নতুন SQL মাইগ্রেশন রান করুন',
      schemaPending: true,
    });
    return;
  }

  const { error } = await supabase!.from('news').delete().eq('id', id);
  if (error) {
    res.status(500).json({ error: 'নিউজ মুছে ফেলা যায়নি' });
    return;
  }

  if (beforeRow) {
    await recordModeratorActivity(res, {
      action: 'delete',
      entityType: 'news',
      entityId: id,
      summary: `নিউজ '${beforeRow.title}' মুছে ফেলেছেন`,
      beforeData: beforeRow,
    });
  }
  invalidateBootstrapCache();
  res.json({ ok: true });
});

// --- Committee Change Request Helpers (Divisional Moderator -> Admin Approval Queue) ---
const COMMITTEE_REQ_ENTITY_TYPE = 'committee_change_request';

type CommitteeChangeAction =
  | 'add_member'
  | 'add_external_member'
  | 'update_member'
  | 'bulk_add'
  | 'remove_member'
  | 'bulk_remove'
  | 'reorder'
  | 'create_committee'
  | 'delete_committee';

interface StoredCommitteeChangeRequest {
  id: string;
  committeeId: string;
  committeeName: string;
  division: string;
  action: CommitteeChangeAction;
  requestedBy: string;
  summary: string;
  status: 'pending' | 'approved' | 'rejected';
  payload: Record<string, any>;
  createdAt: string;
  reviewedAt?: string | null;
  reviewedBy?: string | null;
  reviewNote?: string | null;
}

function getDivisionalModScope(res: Response): string | null {
  const role = res.locals.adminRole as StaffRole | undefined;
  const div = res.locals.adminDivision as string | null | undefined;
  return role === 'moderator' && div ? div : null;
}

function mapCommitteeReqRow(r: Record<string, any>): StoredCommitteeChangeRequest | null {
  const data = r.after_data;
  if (!data || typeof data !== 'object') return null;
  return {
    id: String(r.id),
    committeeId: String(data.committeeId || r.entity_id || ''),
    committeeName: String(data.committeeName || ''),
    division: String(data.division || ''),
    action: (data.action || 'add_member') as CommitteeChangeAction,
    requestedBy: String(data.requestedBy || r.actor_username || ''),
    summary: String(r.summary || data.summary || ''),
    status:
      data.status === 'approved' || data.status === 'rejected' ? data.status : 'pending',
    payload: data.payload && typeof data.payload === 'object' ? data.payload : {},
    createdAt: String(data.createdAt || r.created_at || new Date().toISOString()),
    reviewedAt: data.reviewedAt || r.restored_at || null,
    reviewedBy: data.reviewedBy || r.restored_by || null,
    reviewNote: data.reviewNote || null,
  };
}

async function createCommitteeChangeRequest(input: {
  committeeId: string;
  committeeName: string;
  division: string;
  action: CommitteeChangeAction;
  requestedBy: string;
  summary: string;
  payload: Record<string, any>;
}): Promise<StoredCommitteeChangeRequest | null> {
  if (!supabase) return null;
  const id = makeId('creq');
  const nowIso = new Date().toISOString();
  const record: StoredCommitteeChangeRequest = {
    id,
    committeeId: input.committeeId,
    committeeName: input.committeeName,
    division: input.division,
    action: input.action,
    requestedBy: input.requestedBy,
    summary: input.summary,
    status: 'pending',
    payload: input.payload,
    createdAt: nowIso,
    reviewedAt: null,
    reviewedBy: null,
    reviewNote: null,
  };
  const { error } = await supabase.from('moderator_activities').insert({
    id,
    actor_username: input.requestedBy,
    action: 'update',
    entity_type: COMMITTEE_REQ_ENTITY_TYPE,
    entity_id: input.committeeId,
    summary: input.summary,
    after_data: record,
    created_at: nowIso,
    expires_at: new Date(Date.now() + 1000 * 60 * 60 * 24 * 180).toISOString(),
  });
  if (error) return null;
  invalidateBootstrapCache({ mediaChanged: false });
  return record;
}

async function listCommitteeChangeRequests(
  divisionFilter?: string | null,
): Promise<StoredCommitteeChangeRequest[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('moderator_activities')
    .select('*')
    .eq('entity_type', COMMITTEE_REQ_ENTITY_TYPE)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error || !data) return [];
  const mapped = data
    .map((r: any) => mapCommitteeReqRow(r))
    .filter((x): x is StoredCommitteeChangeRequest => Boolean(x));
  if (divisionFilter) {
    return mapped.filter((r) => r.division === divisionFilter);
  }
  return mapped;
}

async function updateCommitteeChangeRequestRecord(
  reqItem: StoredCommitteeChangeRequest,
): Promise<boolean> {
  if (!supabase) return false;
  const { error } = await supabase
    .from('moderator_activities')
    .update({
      after_data: reqItem,
      restored_at: reqItem.reviewedAt || null,
      restored_by: reqItem.reviewedBy || null,
    })
    .eq('id', reqItem.id);
  return !error;
}

// Committees (Admin + General Moderator = direct; Divisional Moderator = division-scoped + Admin Approval Queue)
app.post('/api/committees', requireSupabase, requireStaff, async (req, res) => {
  const b = req.body || {};
  const name = cleanText(b.name, 160);
  const description = cleanText(b.description, 1200);
  const term = cleanText(b.term, 60) || null;
  if (!name) {
    res.status(400).json({ error: 'কমিটির নাম আবশ্যক' });
    return;
  }

  const divScope = getDivisionalModScope(res);
  if (divScope) {
    const detected = detectDivisionFromCommittee({ name, description });
    if (detected !== divScope) {
      res.status(403).json({
        error: `আপনি শুধুমাত্র '${divScope}' বিভাগের কমিটি তৈরি করতে পারবেন। কমিটির নামে বিভাগের/জেলার নাম উল্লেখ করুন।`,
      });
      return;
    }
    const createdReq = await createCommitteeChangeRequest({
      committeeId: makeId('com'),
      committeeName: name,
      division: divScope,
      action: 'create_committee',
      requestedBy: String(res.locals.adminUser || ''),
      summary: `নতুন কমিটি '${name}' তৈরির আবেদন করেছেন`,
      payload: { name, description, term },
    });
    if (!createdReq) {
      res.status(500).json({ error: 'অনুমোদনের আবেদন জমা দেওয়া যায়নি' });
      return;
    }
    res.status(202).json({
      pendingApproval: true,
      request: createdReq,
      message: 'নতুন কমিটি তৈরির আবেদন এডমিন অনুমোদনের জন্য পাঠানো হয়েছে',
    });
    return;
  }

  const id = makeId('com');
  const { data, error } = await supabase!
    .from('committees')
    .insert({
      id,
      name,
      description,
      term,
      assignments: [],
    })
    .select()
    .single();
  if (error) {
    res.status(500).json({ error: 'কমিটি যোগ করা যায়নি' });
    return;
  }

  await recordModeratorActivity(res, {
    action: 'create',
    entityType: 'committee',
    entityId: id,
    summary: `নতুন কমিটি '${name}' তৈরি করেছেন`,
    afterData: data,
  });

  invalidateBootstrapCache({ mediaChanged: false });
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

app.delete('/api/committees/:id', requireSupabase, requireStaff, async (req, res) => {
  const id = cleanText(req.params.id, 80);
  const { data: beforeRow } = await supabase!
    .from('committees')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  const divScope = getDivisionalModScope(res);
  if (divScope) {
    if (!beforeRow) {
      res.status(404).json({ error: 'কমিটি পাওয়া যায়নি' });
      return;
    }
    const comDiv = detectDivisionFromCommittee(beforeRow);
    if (comDiv !== divScope) {
      res.status(403).json({ error: `আপনি শুধুমাত্র '${divScope}' বিভাগের কমিটি পরিচালনা করতে পারবেন।` });
      return;
    }
    const createdReq = await createCommitteeChangeRequest({
      committeeId: id,
      committeeName: String(beforeRow.name || ''),
      division: divScope,
      action: 'delete_committee',
      requestedBy: String(res.locals.adminUser || ''),
      summary: `কমিটি '${beforeRow.name}' মুছে ফেলার আবেদন করেছেন`,
      payload: { committeeId: id, committeeName: String(beforeRow.name || '') },
    });
    if (!createdReq) {
      res.status(500).json({ error: 'অনুমোদনের আবেদন জমা দেওয়া যায়নি' });
      return;
    }
    res.status(202).json({
      pendingApproval: true,
      request: createdReq,
      message: 'কমিটি মুছে ফেলার আবেদন এডমিন অনুমোদনের জন্য পাঠানো হয়েছে',
    });
    return;
  }

  const { error } = await supabase!.from('committees').delete().eq('id', id);
  if (error) {
    res.status(500).json({ error: 'কমিটি মুছে ফেলা যায়নি' });
    return;
  }
  if (beforeRow) {
    await recordModeratorActivity(res, {
      action: 'delete',
      entityType: 'committee',
      entityId: id,
      summary: `কমিটি '${beforeRow.name}' মুছে ফেলেছেন`,
      beforeData: beforeRow,
    });
  }
  invalidateBootstrapCache({ mediaChanged: false });
  res.json({ ok: true });
});

// Permanent snapshot save: copies every committee member's name, role, and photo directly into the committee
// so deleting a member from biodata NEVER removes their name, designation, or photo from the committee.
app.post('/api/committees/:id/permanent-save', requireSupabase, requireStaff, async (req, res) => {
  if (getDivisionalModScope(res)) {
    res.status(403).json({ error: 'পার্মানেন্ট সেভ শুধুমাত্র এডমিন করতে পারবেন।' });
    return;
  }
  const committeeId = cleanText(req.params.id, 80);
  const { data: com, error: getErr } = await supabase!
    .from('committees')
    .select('name, assignments')
    .eq('id', committeeId)
    .maybeSingle();
  if (getErr || !com) {
    res.status(404).json({ error: 'কমিটি পাওয়া যায়নি' });
    return;
  }
  const current = Array.isArray(com.assignments) ? com.assignments : [];
  if (current.length === 0) {
    res.status(400).json({ error: 'এই কমিটিতে কোনো সদস্য নেই' });
    return;
  }

  const regularIds = Array.from(
    new Set(
      current
        .filter((a: any) => a && !a.isExternal && typeof a.memberId === 'string' && a.memberId.trim())
        .map((a: any) => String(a.memberId).trim()),
    ),
  );

  const memberById = new Map<string, { name: string; photo_url: string | null }>();
  for (let i = 0; i < regularIds.length; i += 40) {
    const slice = regularIds.slice(i, i + 40);
    const { data: mRows } = await supabase!
      .from('members')
      .select('id, name, photo_url')
      .in('id', slice);
    for (const m of mRows || []) {
      memberById.set(String(m.id), {
        name: String(m.name || '').trim(),
        photo_url: typeof m.photo_url === 'string' && m.photo_url.trim() ? m.photo_url.trim() : null,
      });
    }
  }

  const nowIso = new Date().toISOString();
  let withPhotoCount = 0;
  const nextAssignments = current
    .filter((a: any) => a && typeof a.memberId === 'string' && a.memberId.trim())
    .map((a: any) => {
      const memberId = String(a.memberId).trim();
      const role = typeof a.role === 'string' && a.role.trim() ? a.role.trim() : 'সদস্য';
      const isExternal = Boolean(a.isExternal);
      const existingName = typeof a.name === 'string' ? a.name.trim() : '';
      const existingPhoto = typeof a.photoUrl === 'string' ? a.photoUrl.trim() : '';

      if (isExternal) {
        if (existingPhoto) withPhotoCount += 1;
        return {
          memberId,
          role,
          isExternal: true,
          name: existingName || 'নাম নেই',
          ...(existingPhoto ? { photoUrl: existingPhoto } : {}),
          lockedAt: nowIso,
        };
      }

      const mem = memberById.get(memberId);
      const snapName = mem?.name || existingName || 'নাম নেই';
      const snapPhoto = mem?.photo_url || existingPhoto || '';
      if (snapPhoto) {
        withPhotoCount += 1;
        const cacheKey = `comm-member:${committeeId}:${memberId}`;
        parseAndCacheRawMedia(cacheKey, snapPhoto);
      }
      return {
        memberId,
        role,
        name: snapName,
        ...(snapPhoto ? { photoUrl: snapPhoto } : {}),
        lockedAt: nowIso,
      };
    });

  const { error: updateErr } = await supabase!
    .from('committees')
    .update({ assignments: nextAssignments })
    .eq('id', committeeId);
  if (updateErr) {
    res.status(500).json({ error: 'পার্মানেন্ট সেভ ব্যর্থ হয়েছে' });
    return;
  }

  const clientNext = mapCommitteeAssignmentsForClient(committeeId, nextAssignments);
  await recordModeratorActivity(res, {
    action: 'update',
    entityType: 'committee',
    entityId: committeeId,
    summary: `'${com.name}' কমিটির ${nextAssignments.length} জন সদস্যের নাম, পদবি ও ছবি পার্মানেন্টভাবে সংরক্ষণ করেছেন`,
    afterData: { committeeId, lockedCount: nextAssignments.length, withPhotoCount },
  });

  invalidateBootstrapCache();
  res.json({
    ok: true,
    assignments: clientNext,
    lockedCount: nextAssignments.length,
    withPhotoCount,
    lockedAt: nowIso,
  });
});

app.post('/api/committees/:id/members', requireSupabase, requireStaff, async (req, res) => {
  const committeeId = cleanText(req.params.id, 80);
  const isExternal = Boolean(req.body?.isExternal);
  const requestedMemberId = cleanText(req.body?.memberId, 80);
  const role = cleanText(req.body?.role, 80) || 'সদস্য';

  const { data: com, error: getErr } = await supabase!
    .from('committees')
    .select('id, name, description, assignments')
    .eq('id', committeeId)
    .maybeSingle();
  if (getErr || !com) {
    res.status(404).json({ error: 'কমিটি পাওয়া যায়নি' });
    return;
  }

  const divScope = getDivisionalModScope(res);
  if (divScope) {
    const comDiv = detectDivisionFromCommittee(com);
    if (comDiv !== divScope) {
      res.status(403).json({
        error: `আপনি শুধুমাত্র '${divScope}' বিভাগের কমিটি পরিচালনা করতে পারবেন।`,
      });
      return;
    }
  }

  const current = Array.isArray(com.assignments) ? com.assignments : [];

  if (divScope) {
    const existsIdx = requestedMemberId
      ? current.findIndex((a: any) => a?.memberId === requestedMemberId)
      : -1;
    const existingEntry = existsIdx >= 0 ? current[existsIdx] : null;
    const removePhoto = Boolean(req.body?.removePhoto);
    const hasPhotoField = Object.prototype.hasOwnProperty.call(req.body || {}, 'photoUrl');
    let safePhoto: string | null = null;
    if (!removePhoto && hasPhotoField && req.body?.photoUrl) {
      safePhoto = await normalizeUploadedImageForStorage(
        resolveIncomingSingleImage(req.body?.photoUrl, existingEntry?.photoUrl),
        { maxDim: 1200, quality: 84, maxBytes: 350_000 },
      );
      if (!safePhoto) {
        res.status(400).json({ error: 'অবৈধ ছবি ফরম্যাট — অনুগ্রহ করে বৈধ ছবি আপলোড করুন' });
        return;
      }
    }

    if (isExternal) {
      const extName = cleanText(req.body?.name, 160);
      if (!extName) {
        res.status(400).json({ error: 'সদস্যের নাম আবশ্যক' });
        return;
      }
      const memberId = requestedMemberId || makeId('ext');
      const createdReq = await createCommitteeChangeRequest({
        committeeId,
        committeeName: String(com.name || ''),
        division: divScope,
        action: existsIdx >= 0 ? 'update_member' : 'add_external_member',
        requestedBy: String(res.locals.adminUser || ''),
        summary:
          existsIdx >= 0
            ? `'${com.name}' কমিটিতে '${extName}' (${role})-এর তথ্য পরিবর্তনের আবেদন`
            : `'${com.name}' কমিটিতে '${extName}' (${role})-কে যুক্ত করার আবেদন`,
        payload: {
          memberId,
          role,
          isExternal: true,
          name: extName,
          ...(hasPhotoField ? { photoUrl: safePhoto } : {}),
          removePhoto,
        },
      });
      if (!createdReq) {
        res.status(500).json({ error: 'অনুমোদনের আবেদন জমা দেওয়া যায়নি' });
        return;
      }
      res.status(202).json({
        pendingApproval: true,
        request: createdReq,
        assignments: mapCommitteeAssignmentsForClient(committeeId, current),
        message: 'পরিবর্তনটি এডমিন অনুমোদনের জন্য পাঠানো হয়েছে',
      });
      return;
    }

    if (!requestedMemberId) {
      res.status(400).json({ error: 'সদস্য নির্বাচন করুন' });
      return;
    }
    const { data: memRow } = await supabase!
      .from('members')
      .select('id, name, member_no')
      .eq('id', requestedMemberId)
      .maybeSingle();
    const displayName =
      cleanText(req.body?.name, 160) || String(memRow?.name || existingEntry?.name || 'সদস্য');
    const displayNo = memRow?.member_no ? ` (${memRow.member_no})` : '';
    const hasNameField = Object.prototype.hasOwnProperty.call(req.body || {}, 'name');
    const createdReq = await createCommitteeChangeRequest({
      committeeId,
      committeeName: String(com.name || ''),
      division: divScope,
      action: existsIdx >= 0 ? 'update_member' : 'add_member',
      requestedBy: String(res.locals.adminUser || ''),
      summary:
        existsIdx >= 0
          ? `'${com.name}' কমিটিতে '${displayName}'${displayNo}-এর পদ/তথ্য (${role}) পরিবর্তনের আবেদন`
          : `'${com.name}' কমিটিতে '${displayName}'${displayNo} (${role})-কে যুক্ত করার আবেদন`,
      payload: {
        memberId: requestedMemberId,
        role,
        isExternal: false,
        memberName: displayName,
        memberNo: memRow?.member_no || undefined,
        ...(hasNameField ? { name: cleanText(req.body?.name, 160) } : {}),
        ...(hasPhotoField ? { photoUrl: safePhoto } : {}),
        removePhoto,
      },
    });
    if (!createdReq) {
      res.status(500).json({ error: 'অনুমোদনের আবেদন জমা দেওয়া যায়নি' });
      return;
    }
    res.status(202).json({
      pendingApproval: true,
      request: createdReq,
      assignments: mapCommitteeAssignmentsForClient(committeeId, current),
      message: 'পরিবর্তনটি এডমিন অনুমোদনের জন্য পাঠানো হয়েছে',
    });
    return;
  }

  if (isExternal) {
    const extName = cleanText(req.body?.name, 160);
    if (!extName) {
      res.status(400).json({ error: 'সদস্যের নাম আবশ্যক' });
      return;
    }
    const memberId = requestedMemberId || makeId('ext');
    const existsIdx = current.findIndex((a: any) => a?.memberId === memberId);
    const existingEntry = existsIdx >= 0 ? current[existsIdx] : null;
    const removePhoto = Boolean(req.body?.removePhoto);
    const hasPhotoField = Object.prototype.hasOwnProperty.call(req.body || {}, 'photoUrl');
    const nextPhotoUrl = removePhoto
      ? null
      : hasPhotoField
        ? await normalizeUploadedImageForStorage(
            resolveIncomingSingleImage(req.body?.photoUrl, existingEntry?.photoUrl),
            { maxDim: 1600, quality: 88, maxBytes: 450_000 },
          )
        : existingEntry?.photoUrl || null;

    if (!removePhoto && hasPhotoField && req.body?.photoUrl && !nextPhotoUrl) {
      res.status(400).json({ error: 'অবৈধ ছবি ফরম্যাট — অনুগ্রহ করে বৈধ ছবি আপলোড করুন' });
      return;
    }

    const entryRecord: Record<string, any> = {
      memberId,
      role,
      isExternal: true,
      name: extName,
      ...(nextPhotoUrl ? { photoUrl: nextPhotoUrl } : {}),
    };
    const next =
      existsIdx >= 0
        ? current.map((a: any, i: number) => (i === existsIdx ? entryRecord : a))
        : [...current, entryRecord];

    const { error } = await supabase!
      .from('committees')
      .update({ assignments: next })
      .eq('id', committeeId);
    if (error) {
      res.status(500).json({ error: 'সদস্য যুক্ত করা যায়নি' });
      return;
    }

    const cacheKey = `comm-member:${committeeId}:${memberId}`;
    if (nextPhotoUrl) {
      parseAndCacheRawMedia(cacheKey, nextPhotoUrl);
    } else {
      binaryMediaCache.delete(cacheKey);
    }

    const clientBefore = mapCommitteeAssignmentsForClient(committeeId, current);
    const clientNext = mapCommitteeAssignmentsForClient(committeeId, next);

    await recordModeratorActivity(res, {
      action: existsIdx >= 0 ? 'update' : 'create',
      entityType: 'committee_member',
      entityId: committeeId,
      summary:
        existsIdx >= 0
          ? `'${com.name}' কমিটিতে বাইরের সদস্য '${extName}'-এর তথ্য আপডেট করেছেন`
          : `'${com.name}' কমিটিতে তালিকার বাইরের সদস্য '${extName}' (${role}) যুক্ত করেছেন`,
      beforeData: { committeeId, assignments: clientBefore },
      afterData: { committeeId, assignments: clientNext },
    });

    invalidateBootstrapCache();
    void updateThumbBundleForExtMember(committeeId, memberId, nextPhotoUrl);
    res.json({ assignments: clientNext, memberId });
    return;
  }

  const memberId = requestedMemberId;
  if (!memberId) {
    res.status(400).json({ error: 'সদস্য নির্বাচন করুন' });
    return;
  }
  const existsIdx = current.findIndex((a: any) => a.memberId === memberId);
  const existingEntry = existsIdx >= 0 ? current[existsIdx] : null;
  const hasNameField = Object.prototype.hasOwnProperty.call(req.body || {}, 'name');
  const nextNameRaw = hasNameField ? cleanText(req.body?.name, 160) : existingEntry?.name || '';
  const nextName = nextNameRaw ? nextNameRaw : undefined;

  const removePhoto = Boolean(req.body?.removePhoto);
  const hasPhotoField = Object.prototype.hasOwnProperty.call(req.body || {}, 'photoUrl');
  const nextPhotoUrl = removePhoto
    ? null
    : hasPhotoField
      ? req.body?.photoUrl
        ? await normalizeUploadedImageForStorage(
            resolveIncomingSingleImage(req.body?.photoUrl, existingEntry?.photoUrl),
            { maxDim: 1600, quality: 88, maxBytes: 450_000 },
          )
        : null
      : existingEntry?.photoUrl || null;

  if (!removePhoto && hasPhotoField && req.body?.photoUrl && !nextPhotoUrl) {
    res.status(400).json({ error: 'অবৈধ ছবি ফরম্যাট — অনুগ্রহ করে বৈধ ছবি আপলোড করুন' });
    return;
  }

  const lockedAt =
    typeof existingEntry?.lockedAt === 'string' && existingEntry.lockedAt.trim()
      ? existingEntry.lockedAt.trim()
      : undefined;

  const entryRecord: Record<string, any> = {
    memberId,
    role,
    ...(nextName ? { name: nextName } : {}),
    ...(nextPhotoUrl ? { photoUrl: nextPhotoUrl } : {}),
    ...(lockedAt ? { lockedAt } : {}),
  };

  const next =
    existsIdx >= 0
      ? current.map((a: any, i: number) => (i === existsIdx ? entryRecord : a))
      : [...current, entryRecord];
  const { error } = await supabase!
    .from('committees')
    .update({ assignments: next })
    .eq('id', committeeId);
  if (error) {
    res.status(500).json({ error: 'সদস্য যুক্ত করা যায়নি' });
    return;
  }

  if (hasPhotoField || removePhoto) {
    const cacheKey = `comm-member:${committeeId}:${memberId}`;
    if (nextPhotoUrl) {
      parseAndCacheRawMedia(cacheKey, nextPhotoUrl);
    } else {
      binaryMediaCache.delete(cacheKey);
    }
    void updateThumbBundleForExtMember(committeeId, memberId, nextPhotoUrl);
  }

  const clientBefore = mapCommitteeAssignmentsForClient(committeeId, current);
  const clientNext = mapCommitteeAssignmentsForClient(committeeId, next);

  await recordModeratorActivity(res, {
    action: existsIdx >= 0 ? 'update' : 'create',
    entityType: 'committee_member',
    entityId: committeeId,
    summary:
      existsIdx >= 0
        ? `'${com.name}' কমিটিতে সদস্যের তথ্য/পদ (${role}) আপডেট করেছেন`
        : `'${com.name}' কমিটিতে সদস্য (${role}) যুক্ত করেছেন`,
    beforeData: { committeeId, assignments: clientBefore },
    afterData: { committeeId, assignments: clientNext },
  });

  invalidateBootstrapCache();
  res.json({ assignments: clientNext });
});

app.post('/api/committees/:id/members/bulk', requireSupabase, requireStaff, async (req, res) => {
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
    .select('id, name, description, assignments')
    .eq('id', committeeId)
    .maybeSingle();
  if (getErr || !com) {
    res.status(404).json({ error: 'কমিটি পাওয়া যায়নি' });
    return;
  }
  const beforeAssignments = Array.isArray(com.assignments) ? [...com.assignments] : [];
  const divScope = getDivisionalModScope(res);
  if (divScope) {
    if (detectDivisionFromCommittee(com) !== divScope) {
      res.status(403).json({
        error: `আপনি শুধুমাত্র '${divScope}' বিভাগের কমিটি পরিচালনা করতে পারবেন।`,
      });
      return;
    }
    const { data: mRows } = await supabase!
      .from('members')
      .select('id, name, member_no')
      .in('id', items.map((i: { memberId: string }) => i.memberId).slice(0, 200));
    const mNameById = new Map<string, string>();
    for (const m of mRows || []) {
      mNameById.set(String(m.id), `${m.name || ''}${m.member_no ? ` (${m.member_no})` : ''}`);
    }
    const createdReq = await createCommitteeChangeRequest({
      committeeId,
      committeeName: String(com.name || ''),
      division: divScope,
      action: 'bulk_add',
      requestedBy: String(res.locals.adminUser || ''),
      summary: `'${com.name}' কমিটিতে একসাথে ${items.length} জন সদস্য যুক্ত/আপডেটের আবেদন`,
      payload: {
        items: items.map((it: { memberId: string; role: string }) => ({
          ...it,
          memberName: mNameById.get(it.memberId) || it.memberId,
        })),
      },
    });
    if (!createdReq) {
      res.status(500).json({ error: 'অনুমোদনের আবেদন জমা দেওয়া যায়নি' });
      return;
    }
    res.status(202).json({
      pendingApproval: true,
      request: createdReq,
      assignments: mapCommitteeAssignmentsForClient(committeeId, beforeAssignments),
      message: 'সদস্য যুক্ত করার আবেদন এডমিন অনুমোদনের জন্য পাঠানো হয়েছে',
    });
    return;
  }
  const current = [...beforeAssignments];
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

  await recordModeratorActivity(res, {
    action: 'bulk_add',
    entityType: 'committee_member',
    entityId: committeeId,
    summary: `'${com.name}' কমিটিতে একসাথে ${items.length} জন সদস্য যুক্ত/আপডেট করেছেন`,
    beforeData: { committeeId, assignments: beforeAssignments },
    afterData: { committeeId, assignments: current },
  });

  invalidateBootstrapCache({ mediaChanged: false });
  res.json({ assignments: current });
});

app.post('/api/committees/:id/members/bulk-remove', requireSupabase, requireStaff, async (req, res) => {
  const committeeId = cleanText(req.params.id, 80);
  const rawIds = Array.isArray(req.body?.memberIds) ? req.body.memberIds : [];
  const removeSet = new Set<string>(
    rawIds.slice(0, 500).map((id: any) => cleanText(id, 80)).filter(Boolean),
  );
  if (removeSet.size === 0) {
    res.status(400).json({ error: 'কমপক্ষে একজন সদস্য নির্বাচন করুন' });
    return;
  }
  const { data: com, error: getErr } = await supabase!
    .from('committees')
    .select('id, name, description, assignments')
    .eq('id', committeeId)
    .maybeSingle();
  if (getErr || !com) {
    res.status(404).json({ error: 'কমিটি পাওয়া যায়নি' });
    return;
  }
  const beforeAssignments = Array.isArray(com.assignments) ? com.assignments : [];
  const divScope = getDivisionalModScope(res);
  if (divScope) {
    if (detectDivisionFromCommittee(com) !== divScope) {
      res.status(403).json({
        error: `আপনি শুধুমাত্র '${divScope}' বিভাগের কমিটি পরিচালনা করতে পারবেন।`,
      });
      return;
    }
    const targetIds = Array.from(removeSet);
    const { data: mRows } = await supabase!
      .from('members')
      .select('id, name, member_no')
      .in('id', targetIds.slice(0, 200));
    const mNameById = new Map<string, string>();
    for (const m of mRows || []) {
      mNameById.set(String(m.id), `${m.name || ''}${m.member_no ? ` (${m.member_no})` : ''}`);
    }
    const namesPreview = targetIds.map((mid) => {
      const assign = beforeAssignments.find((a: any) => a?.memberId === mid);
      return mNameById.get(mid) || assign?.name || mid;
    });
    const createdReq = await createCommitteeChangeRequest({
      committeeId,
      committeeName: String(com.name || ''),
      division: divScope,
      action: 'bulk_remove',
      requestedBy: String(res.locals.adminUser || ''),
      summary: `'${com.name}' কমিটি থেকে একসাথে ${targetIds.length} জন সদস্য সরানোর আবেদন`,
      payload: {
        memberIds: targetIds,
        memberNames: namesPreview,
      },
    });
    if (!createdReq) {
      res.status(500).json({ error: 'অনুমোদনের আবেদন জমা দেওয়া যায়নি' });
      return;
    }
    res.status(202).json({
      pendingApproval: true,
      request: createdReq,
      assignments: mapCommitteeAssignmentsForClient(committeeId, beforeAssignments),
      message: 'সদস্য সরানোর আবেদন এডমিন অনুমোদনের জন্য পাঠানো হয়েছে',
    });
    return;
  }
  const next = beforeAssignments.filter((a: any) => !removeSet.has(a?.memberId));
  const { error } = await supabase!
    .from('committees')
    .update({ assignments: next })
    .eq('id', committeeId);
  if (error) {
    res.status(500).json({ error: 'সদস্যদের অপসারণ করা যায়নি' });
    return;
  }

  for (const remId of removeSet) {
    binaryMediaCache.delete(`comm-member:${committeeId}:${remId}`);
  }
  const clientBefore = mapCommitteeAssignmentsForClient(committeeId, beforeAssignments);
  const clientNext = mapCommitteeAssignmentsForClient(committeeId, next);

  await recordModeratorActivity(res, {
    action: 'bulk_remove',
    entityType: 'committee_member',
    entityId: committeeId,
    summary: `'${com.name}' কমিটি থেকে একসাথে ${removeSet.size} জন সদস্য সরিয়েছেন`,
    beforeData: { committeeId, assignments: clientBefore },
    afterData: { committeeId, assignments: clientNext },
  });

  invalidateBootstrapCache({ mediaChanged: false });
  res.json({ assignments: clientNext });
});

app.delete('/api/committees/:id/members/:memberId', requireSupabase, requireStaff, async (req, res) => {
  const committeeId = cleanText(req.params.id, 80);
  const memberId = cleanText(req.params.memberId, 80);
  const { data: com } = await supabase!
    .from('committees')
    .select('id, name, description, assignments')
    .eq('id', committeeId)
    .maybeSingle();
  if (!com) {
    res.status(404).json({ error: 'কমিটি পাওয়া যায়নি' });
    return;
  }
  const beforeAssignments = Array.isArray(com.assignments) ? com.assignments : [];
  const divScope = getDivisionalModScope(res);
  if (divScope) {
    if (detectDivisionFromCommittee(com) !== divScope) {
      res.status(403).json({
        error: `আপনি শুধুমাত্র '${divScope}' বিভাগের কমিটি পরিচালনা করতে পারবেন।`,
      });
      return;
    }
    const existingEntry = beforeAssignments.find((a: any) => a?.memberId === memberId);
    const { data: memRow } = await supabase!
      .from('members')
      .select('id, name, member_no')
      .eq('id', memberId)
      .maybeSingle();
    const displayName =
      String(existingEntry?.name || memRow?.name || memberId) +
      (memRow?.member_no ? ` (${memRow.member_no})` : '');
    const createdReq = await createCommitteeChangeRequest({
      committeeId,
      committeeName: String(com.name || ''),
      division: divScope,
      action: 'remove_member',
      requestedBy: String(res.locals.adminUser || ''),
      summary: `'${com.name}' কমিটি থেকে '${displayName}' (${existingEntry?.role || 'সদস্য'})-কে সরানোর আবেদন`,
      payload: {
        memberId,
        memberName: displayName,
        role: existingEntry?.role || 'সদস্য',
      },
    });
    if (!createdReq) {
      res.status(500).json({ error: 'অনুমোদনের আবেদন জমা দেওয়া যায়নি' });
      return;
    }
    res.status(202).json({
      pendingApproval: true,
      request: createdReq,
      assignments: mapCommitteeAssignmentsForClient(committeeId, beforeAssignments),
      message: 'সদস্য সরানোর আবেদন এডমিন অনুমোদনের জন্য পাঠানো হয়েছে',
    });
    return;
  }
  const next = beforeAssignments.filter((a: any) => a.memberId !== memberId);
  const { error } = await supabase!
    .from('committees')
    .update({ assignments: next })
    .eq('id', committeeId);
  if (error) {
    res.status(500).json({ error: 'সদস্যকে কমিটি থেকে সরানো যায়নি' });
    return;
  }

  binaryMediaCache.delete(`comm-member:${committeeId}:${memberId}`);
  const clientBefore = mapCommitteeAssignmentsForClient(committeeId, beforeAssignments);
  const clientNext = mapCommitteeAssignmentsForClient(committeeId, next);

  await recordModeratorActivity(res, {
    action: 'delete',
    entityType: 'committee_member',
    entityId: committeeId,
    summary: `'${com.name}' কমিটি থেকে একজন সদস্য সরিয়েছেন`,
    beforeData: { committeeId, assignments: clientBefore },
    afterData: { committeeId, assignments: clientNext },
  });

  invalidateBootstrapCache({ mediaChanged: false });
  res.json({ assignments: clientNext });
});

app.put('/api/committees/:id/order', requireSupabase, requireStaff, async (req, res) => {
  const committeeId = cleanText(req.params.id, 80);
  const rawOrder = Array.isArray(req.body?.memberIds) ? req.body.memberIds : [];
  const orderedIds: string[] = Array.from(
    new Set(rawOrder.map((x: unknown) => cleanText(x, 80)).filter(Boolean)),
  );
  if (orderedIds.length === 0) {
    res.status(400).json({ error: 'সঠিক ক্রম তালিকা দিন' });
    return;
  }

  const { data: com, error: getErr } = await supabase!
    .from('committees')
    .select('id, name, description, assignments')
    .eq('id', committeeId)
    .maybeSingle();
  if (getErr || !com) {
    res.status(404).json({ error: 'কমিটি পাওয়া যায়নি' });
    return;
  }

  const beforeAssignments = Array.isArray(com.assignments) ? com.assignments : [];
  const divScope = getDivisionalModScope(res);
  if (divScope) {
    if (detectDivisionFromCommittee(com) !== divScope) {
      res.status(403).json({
        error: `আপনি শুধুমাত্র '${divScope}' বিভাগের কমিটি পরিচালনা করতে পারবেন।`,
      });
      return;
    }
    const createdReq = await createCommitteeChangeRequest({
      committeeId,
      committeeName: String(com.name || ''),
      division: divScope,
      action: 'reorder',
      requestedBy: String(res.locals.adminUser || ''),
      summary: `'${com.name}' কমিটির সিরিয়াল পরিবর্তনের আবেদন`,
      payload: { memberIds: orderedIds },
    });
    if (!createdReq) {
      res.status(500).json({ error: 'অনুমোদনের আবেদন জমা দেওয়া যায়নি' });
      return;
    }
    res.status(202).json({
      pendingApproval: true,
      request: createdReq,
      assignments: mapCommitteeAssignmentsForClient(committeeId, beforeAssignments),
      message: 'সিরিয়াল পরিবর্তনের আবেদন এডমিন অনুমোদনের জন্য পাঠানো হয়েছে',
    });
    return;
  }
  const byMemberId = new Map<string, any>();
  for (const a of beforeAssignments) {
    if (a?.memberId) byMemberId.set(String(a.memberId), a);
  }

  const next: any[] = [];
  const added = new Set<string>();
  for (const mid of orderedIds) {
    const found = byMemberId.get(mid);
    if (found && !added.has(mid)) {
      next.push(found);
      added.add(mid);
    }
  }
  for (const a of beforeAssignments) {
    const mid = String(a?.memberId || '');
    if (mid && !added.has(mid)) {
      next.push(a);
      added.add(mid);
    }
  }

  const { error } = await supabase!
    .from('committees')
    .update({ assignments: next })
    .eq('id', committeeId);
  if (error) {
    res.status(500).json({ error: 'কমিটির সিরিয়াল সেভ করা যায়নি' });
    return;
  }

  const clientNext = mapCommitteeAssignmentsForClient(committeeId, next);
  invalidateBootstrapCache({ mediaChanged: false });
  res.json({ assignments: clientNext });
});

// Committee Change Request Approval Queue APIs
app.get('/api/admin/committee-requests', requireSupabase, requireStaff, async (_req, res) => {
  const divScope = getDivisionalModScope(res);
  const requests = await listCommitteeChangeRequests(divScope);
  const pendingCount = requests.filter((r) => r.status === 'pending').length;
  res.json({ requests, pendingCount });
});

app.post(
  '/api/admin/committee-requests/:id/approve',
  requireSupabase,
  requireSuperAdmin,
  async (req, res) => {
    const reqId = cleanText(req.params.id, 80);
    const reviewNote = cleanText(req.body?.reviewNote, 400);
    const adminUser = String(res.locals.adminUser || 'admin');

    const { data: row } = await supabase!
      .from('moderator_activities')
      .select('*')
      .eq('id', reqId)
      .eq('entity_type', COMMITTEE_REQ_ENTITY_TYPE)
      .maybeSingle();
    const changeReq = row ? mapCommitteeReqRow(row) : null;
    if (!changeReq) {
      res.status(404).json({ error: 'অনুমোদনের আবেদন পাওয়া যায়নি' });
      return;
    }
    if (changeReq.status !== 'pending') {
      res.status(409).json({ error: 'এই আবেদনটি ইতিমধ্যে পর্যালোচনা করা হয়েছে' });
      return;
    }

    const p = changeReq.payload || {};
    if (changeReq.action === 'create_committee') {
      const name = cleanText(p.name, 160);
      if (!name) {
        res.status(400).json({ error: 'কমিটির নাম পাওয়া যায়নি' });
        return;
      }
      const { error } = await supabase!.from('committees').insert({
        id: changeReq.committeeId || makeId('com'),
        name,
        description: cleanText(p.description, 1200),
        term: cleanText(p.term, 60) || null,
        assignments: [],
      });
      if (error) {
        res.status(500).json({ error: 'কমিটি তৈরি করা যায়নি' });
        return;
      }
    } else if (changeReq.action === 'delete_committee') {
      const { error } = await supabase!.from('committees').delete().eq('id', changeReq.committeeId);
      if (error) {
        res.status(500).json({ error: 'কমিটি মুছে ফেলা যায়নি' });
        return;
      }
    } else {
      const { data: com, error: comErr } = await supabase!
        .from('committees')
        .select('id, name, assignments')
        .eq('id', changeReq.committeeId)
        .maybeSingle();
      if (comErr || !com) {
        res.status(404).json({ error: 'সংশ্লিষ্ট কমিটিটি পাওয়া যায়নি' });
        return;
      }
      const current = Array.isArray(com.assignments) ? [...com.assignments] : [];
      let next = current;

      if (
        changeReq.action === 'add_member' ||
        changeReq.action === 'add_external_member' ||
        changeReq.action === 'update_member'
      ) {
        const memberId = cleanText(p.memberId, 80);
        const role = cleanText(p.role, 80) || 'সদস্য';
        const isExternal = Boolean(p.isExternal);
        const existsIdx = current.findIndex((a: any) => a?.memberId === memberId);
        const existingEntry = existsIdx >= 0 ? current[existsIdx] : null;
        const removePhoto = Boolean(p.removePhoto);
        const hasPhoto = Object.prototype.hasOwnProperty.call(p, 'photoUrl');
        const nextPhoto = removePhoto
          ? null
          : hasPhoto
            ? p.photoUrl || null
            : existingEntry?.photoUrl || null;
        const nextName =
          Object.prototype.hasOwnProperty.call(p, 'name') && cleanText(p.name, 160)
            ? cleanText(p.name, 160)
            : existingEntry?.name || undefined;

        const record: Record<string, any> = {
          memberId,
          role,
          ...(isExternal ? { isExternal: true } : {}),
          ...(nextName ? { name: nextName } : {}),
          ...(nextPhoto ? { photoUrl: nextPhoto } : {}),
          ...(existingEntry?.lockedAt ? { lockedAt: existingEntry.lockedAt } : {}),
        };
        next =
          existsIdx >= 0
            ? current.map((a: any, i: number) => (i === existsIdx ? record : a))
            : [...current, record];

        if (hasPhoto || removePhoto) {
          const cacheKey = `comm-member:${changeReq.committeeId}:${memberId}`;
          if (nextPhoto) {
            parseAndCacheRawMedia(cacheKey, nextPhoto);
          } else {
            binaryMediaCache.delete(cacheKey);
          }
          void updateThumbBundleForExtMember(changeReq.committeeId, memberId, nextPhoto);
        }
      } else if (changeReq.action === 'bulk_add') {
        const items = Array.isArray(p.items) ? p.items : [];
        const indexById = new Map<string, number>();
        next = [...current];
        next.forEach((a: any, idx: number) => {
          if (a?.memberId) indexById.set(a.memberId, idx);
        });
        for (const it of items) {
          const mid = cleanText(it?.memberId, 80);
          const role = cleanText(it?.role, 80) || 'সদস্য';
          if (!mid) continue;
          const idx = indexById.get(mid);
          if (idx !== undefined) {
            next[idx] = { ...next[idx], memberId: mid, role };
          } else {
            indexById.set(mid, next.length);
            next.push({ memberId: mid, role });
          }
        }
      } else if (changeReq.action === 'remove_member') {
        const memberId = cleanText(p.memberId, 80);
        next = current.filter((a: any) => a?.memberId !== memberId);
        binaryMediaCache.delete(`comm-member:${changeReq.committeeId}:${memberId}`);
      } else if (changeReq.action === 'bulk_remove') {
        const removeSet = new Set<string>(
          (Array.isArray(p.memberIds) ? p.memberIds : [])
            .map((x: any) => cleanText(x, 80))
            .filter(Boolean),
        );
        next = current.filter((a: any) => !removeSet.has(a?.memberId));
        for (const remId of removeSet) {
          binaryMediaCache.delete(`comm-member:${changeReq.committeeId}:${remId}`);
        }
      } else if (changeReq.action === 'reorder') {
        const orderedIds: string[] = Array.isArray(p.memberIds)
          ? p.memberIds.map((x: any) => cleanText(x, 80)).filter(Boolean)
          : [];
        const byId = new Map<string, any>();
        for (const a of current) {
          if (a?.memberId) byId.set(String(a.memberId), a);
        }
        const reordered: any[] = [];
        const added = new Set<string>();
        for (const mid of orderedIds) {
          const found = byId.get(mid);
          if (found && !added.has(mid)) {
            reordered.push(found);
            added.add(mid);
          }
        }
        for (const a of current) {
          const mid = String(a?.memberId || '');
          if (mid && !added.has(mid)) {
            reordered.push(a);
            added.add(mid);
          }
        }
        next = reordered;
      }

      const { error: updErr } = await supabase!
        .from('committees')
        .update({ assignments: next })
        .eq('id', changeReq.committeeId);
      if (updErr) {
        res.status(500).json({ error: 'কমিটি আপডেট করা যায়নি' });
        return;
      }
    }

    changeReq.status = 'approved';
    changeReq.reviewedAt = new Date().toISOString();
    changeReq.reviewedBy = adminUser;
    if (reviewNote) changeReq.reviewNote = reviewNote;
    await updateCommitteeChangeRequestRecord(changeReq);

    invalidateBootstrapCache();
    res.json({ ok: true, request: changeReq });
  },
);

app.post(
  '/api/admin/committee-requests/:id/reject',
  requireSupabase,
  requireSuperAdmin,
  async (req, res) => {
    const reqId = cleanText(req.params.id, 80);
    const reviewNote = cleanText(req.body?.reviewNote, 400);
    const adminUser = String(res.locals.adminUser || 'admin');

    const { data: row } = await supabase!
      .from('moderator_activities')
      .select('*')
      .eq('id', reqId)
      .eq('entity_type', COMMITTEE_REQ_ENTITY_TYPE)
      .maybeSingle();
    const changeReq = row ? mapCommitteeReqRow(row) : null;
    if (!changeReq) {
      res.status(404).json({ error: 'অনুমোদনের আবেদন পাওয়া যায়নি' });
      return;
    }
    if (changeReq.status !== 'pending') {
      res.status(409).json({ error: 'এই আবেদনটি ইতিমধ্যে পর্যালোচনা করা হয়েছে' });
      return;
    }

    changeReq.status = 'rejected';
    changeReq.reviewedAt = new Date().toISOString();
    changeReq.reviewedBy = adminUser;
    if (reviewNote) changeReq.reviewNote = reviewNote;
    await updateCommitteeChangeRequestRecord(changeReq);

    invalidateBootstrapCache({ mediaChanged: false });
    res.json({ ok: true, request: changeReq });
  },
);

// Notifications (Staff: Admin + Moderator)
app.post('/api/notifications', requireSupabase, requireStaff, async (req, res) => {
  const title = cleanText(req.body?.title, 180);
  const message = cleanText(req.body?.message, 1000);
  const link = cleanText(req.body?.link, 120);
  if (!title || !message) {
    res.status(400).json({ error: 'সকল ক্ষেত্র পূরণ করুন' });
    return;
  }
  const id = makeId('ntf');
  const createdAt = todayIso();
  const row = {
    id,
    title,
    message,
    created_at: createdAt,
    link: link.startsWith('/') ? link : null,
  };
  const { error } = await supabase!.from('notifications').insert(row);
  if (error) {
    res.status(500).json({ error: 'বিজ্ঞপ্তি পাঠানো যায়নি' });
    return;
  }

  await recordModeratorActivity(res, {
    action: 'create',
    entityType: 'notification',
    entityId: id,
    summary: `নতুন বিজ্ঞপ্তি '${title}' প্রকাশ করেছেন`,
    afterData: row,
  });

  invalidateBootstrapCache({ mediaChanged: false });
  if (req.body?.sendPush !== false) {
    await sendPushToAllSubscribers({
      title,
      body: message,
      url: link.startsWith('/') ? link : '/notifications',
      tag: `cksb-${id}`,
    });
  }
  res.status(201).json({
    notification: { id, title, message, createdAt, read: false, link: link || undefined },
  });
});

app.put('/api/notifications/:id', requireSupabase, requireStaff, async (req, res) => {
  const id = cleanText(req.params.id, 80);
  const updates: Record<string, any> = {};
  if (req.body?.title !== undefined) updates.title = cleanText(req.body.title, 180);
  if (req.body?.message !== undefined) updates.message = cleanText(req.body.message, 1000);

  const { data: beforeRow } = await supabase!
    .from('notifications')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  const { data, error } = await supabase!
    .from('notifications')
    .update(updates)
    .eq('id', id)
    .select()
    .single();
  if (error) {
    res.status(500).json({ error: 'বিজ্ঞপ্তি আপডেট করা যায়নি' });
    return;
  }
  if (beforeRow) {
    await recordModeratorActivity(res, {
      action: 'update',
      entityType: 'notification',
      entityId: id,
      summary: `বিজ্ঞপ্তি '${beforeRow.title}' সম্পাদনা করেছেন`,
      beforeData: beforeRow,
      afterData: data,
    });
  }
  invalidateBootstrapCache({ mediaChanged: false });
  res.json({ ok: true });
});

app.delete('/api/notifications/:id', requireSupabase, requireStaff, async (req, res) => {
  const id = cleanText(req.params.id, 80);
  const { data: beforeRow } = await supabase!
    .from('notifications')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  const { error } = await supabase!.from('notifications').delete().eq('id', id);
  if (error) {
    res.status(500).json({ error: 'বিজ্ঞপ্তি মুছে ফেলা যায়নি' });
    return;
  }
  if (beforeRow) {
    await recordModeratorActivity(res, {
      action: 'delete',
      entityType: 'notification',
      entityId: id,
      summary: `বিজ্ঞপ্তি '${beforeRow.title}' মুছে ফেলেছেন`,
      beforeData: beforeRow,
    });
  }
  invalidateBootstrapCache({ mediaChanged: false });
  res.json({ ok: true });
});

// Payments (Super Admin ONLY)
app.put('/api/payments/:id', requireSupabase, requireSuperAdmin, async (req, res) => {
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
  invalidateBootstrapCache({ mediaChanged: false });
  res.json({ ok: true });
});

// Site Settings (Super Admin ONLY — includes heroImages slideshow)
app.put('/api/settings', requireSupabase, requireSuperAdmin, async (req, res) => {
  const b = req.body || {};
  const { data: existingSettings } = await supabase!
    .from('site_settings')
    .select('logo_url, hero_images')
    .eq('id', 1)
    .maybeSingle();
  const existingHeroes = Array.isArray(existingSettings?.hero_images)
    ? existingSettings.hero_images
    : [];

  const updates: Record<string, any> = { id: 1 };
  if (b.logoUrl !== undefined) {
    updates.logo_url = await normalizeUploadedImageForStorage(
      resolveIncomingSingleImage(b.logoUrl, existingSettings?.logo_url),
      { maxDim: 512, quality: 80, maxBytes: 85_000, skipBelowChars: 115_000 },
    );
  }
  if (b.heroImages !== undefined) {
    if (!Array.isArray(b.heroImages)) {
      res.status(400).json({ error: 'স্লাইডশো ছবির তালিকা সঠিক নয়' });
      return;
    }
    const resolvedHeroes = resolveIncomingImageList(b.heroImages, undefined, existingHeroes, 10);
    updates.hero_images = await normalizeImageListForStorage(resolvedHeroes, {
      maxDim: 1280,
      quality: 76,
      maxBytes: STORAGE_IMAGE_TARGET_BYTES,
    });
  }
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

  const extrasPatch: Partial<StoredSiteExtras> = {};
  let hasExtrasPatch = false;

  if (b.slogans !== undefined) {
    if (!Array.isArray(b.slogans)) {
      res.status(400).json({ error: 'মূলমন্ত্রের তালিকা সঠিক নয়' });
      return;
    }
    const cleanedSlogans = b.slogans
      .map((s: unknown) => cleanText(s, 300))
      .filter((s: string) => s.length > 0)
      .slice(0, 30);
    if (cleanedSlogans.length === 0) {
      res.status(400).json({ error: 'কমপক্ষে একটি মূলমন্ত্র থাকতে হবে' });
      return;
    }
    extrasPatch.slogans = cleanedSlogans;
    hasExtrasPatch = true;
  }

  if (b.headlineTicker !== undefined) {
    const raw = b.headlineTicker && typeof b.headlineTicker === 'object' ? b.headlineTicker : {};
    const cleanIdList = (arr: unknown): string[] =>
      Array.isArray(arr)
        ? arr
            .map((x) => cleanText(x, 80))
            .filter((x) => x.length > 0)
            .slice(0, 40)
        : [];
    extrasPatch.headlineTicker = {
      enabled: raw.enabled !== false,
      customHeadlines: Array.isArray(raw.customHeadlines)
        ? raw.customHeadlines
            .map((x: unknown) => cleanText(x, 220))
            .filter((x: string) => x.length > 0)
            .slice(0, 25)
        : [],
      selectedNoticeIds: cleanIdList(raw.selectedNoticeIds),
      selectedEventIds: cleanIdList(raw.selectedEventIds),
      selectedNewsIds: cleanIdList(raw.selectedNewsIds),
      includeLatestNotices: Boolean(raw.includeLatestNotices),
      includeLatestEvents: Boolean(raw.includeLatestEvents),
      includeLatestNews: Boolean(raw.includeLatestNews),
    };
    hasExtrasPatch = true;
  }

  if (b.constitution !== undefined) {
    const rawConstitution =
      typeof b.constitution === 'string' ? b.constitution.replace(/\r\n/g, '\n').trim() : '';
    if (rawConstitution.length > 45_000) {
      res.status(400).json({ error: 'গঠনতন্ত্রের লেখা অতিরিক্ত বড় (সর্বোচ্চ ৪৫,০০০ অক্ষর)' });
      return;
    }
    extrasPatch.constitution = rawConstitution;
    hasExtrasPatch = true;
  }

  if (Object.keys(updates).length > 1) {
    const { error } = await supabase!.from('site_settings').upsert(updates);
    if (error) {
      if (isMissingSchemaError(error)) {
        res.status(400).json({
          error: 'ডাটাবেস আপডেট প্রয়োজন — Supabase SQL Editor-এ নতুন SQL মাইগ্রেশন রান করুন',
          schemaPending: true,
        });
        return;
      }
      res.status(500).json({ error: 'সেটিংস সংরক্ষণ ব্যর্থ' });
      return;
    }
  }

  if (hasExtrasPatch) {
    const okExtras = await saveSiteExtras(extrasPatch);
    if (!okExtras) {
      res.status(500).json({ error: 'মূলমন্ত্র বা শিরোনাম সংরক্ষণ ব্যর্থ হয়েছে' });
      return;
    }
  }

  const settingsMediaChanged = 'logo_url' in updates || 'hero_images' in updates;
  invalidateBootstrapCache({
    mediaChanged: settingsMediaChanged,
  });
  if ('logo_url' in updates) {
    void updateThumbBundleForLogo(updates.logo_url);
  }
  const finalHeroes = Array.isArray(updates.hero_images)
    ? updates.hero_images
    : existingHeroes;
  const savedHeroRefs = finalHeroes
    .filter((img: unknown): img is string => typeof img === 'string' && img.trim().length > 0)
    .map((img: string, idx: number) => toMediaRef(img, `/api/media/hero/${idx}`))
    .filter((img: string | undefined): img is string => Boolean(img));
  const finalLogo =
    updates.logo_url !== undefined ? updates.logo_url : existingSettings?.logo_url;
  const savedLogoRef = toMediaRef(finalLogo, '/api/media/logo');
  res.json({ ok: true, heroImages: savedHeroRefs, logoUrl: savedLogoRef });
});

const CONTACT_FORWARD_EMAIL = 'cirokumarsanghabangladesh@gmail.com';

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

  let emailForwarded = false;
  const env = getBulkChannelEnv();
  if (env.emailConfigured) {
    const mailSubject = `ওয়েবসাইট যোগাযোগ বার্তা: ${name}`;
    const safeName = escapeHtmlAttr(name);
    const safeEmail = escapeHtmlAttr(email);
    const safeMsgHtml = message
      .split(/\r?\n/)
      .map((line) =>
        line.trim() ? `<p style="margin:0 0 8px 0;">${escapeHtmlAttr(line)}</p>` : '<br/>',
      )
      .join('');
    const plainText = [
      'চিরকুমার সংঘ বাংলাদেশ · যোগাযোগ ফর্ম থেকে নতুন বার্তা',
      `নাম: ${name}`,
      `ইমেইল: ${email}`,
      '',
      'বার্তা:',
      message,
    ].join('\n');
    const htmlBody = `<!doctype html>
<html lang="bn">
  <body style="font-family:sans-serif;background:#f8fafc;color:#0f172a;padding:20px;margin:0;">
    <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:24px;">
      <p style="font-size:12px;font-weight:700;color:#1d4ed8;margin:0 0 8px 0;">চিরকুমার সংঘ বাংলাদেশ · যোগাযোগ ফর্ম</p>
      <h2 style="font-size:18px;margin:0 0 14px 0;color:#0f172a;">নতুন বার্তা এসেছে</h2>
      <p style="font-size:14px;margin:0 0 6px 0;"><strong>নাম:</strong> ${safeName}</p>
      <p style="font-size:14px;margin:0 0 16px 0;"><strong>ইমেইল:</strong> <a href="mailto:${safeEmail}" style="color:#1d4ed8;">${safeEmail}</a></p>
      <div style="font-size:15px;line-height:1.65;color:#1e293b;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px;">${safeMsgHtml}</div>
    </div>
  </body>
</html>`;

    try {
      if (env.emailProvider === 'resend') {
        const resp = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${env.resendKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: env.emailFrom,
            to: [CONTACT_FORWARD_EMAIL],
            reply_to: email,
            subject: mailSubject,
            text: plainText,
            html: htmlBody,
          }),
        });
        emailForwarded = resp.ok;
      } else {
        const transporter = nodemailer.createTransport({
          host: env.smtpHost,
          port: env.smtpPort,
          secure: env.smtpPort === 465,
          auth: {
            user: env.smtpUser,
            pass: env.smtpPass,
          },
        });
        await transporter.sendMail({
          from: env.emailFrom || env.smtpUser,
          to: CONTACT_FORWARD_EMAIL,
          replyTo: email,
          subject: mailSubject,
          text: plainText,
          html: htmlBody,
        });
        emailForwarded = true;
      }
    } catch (mailErr) {
      console.error('Contact email forward error:', mailErr);
    }
  }

  res.status(201).json({ ok: true, emailForwarded });
});

app.delete('/api/contact/:id', requireSupabase, requireStaff, async (req, res) => {
  const id = cleanText(req.params.id, 80);
  const { data: beforeRow } = await supabase!
    .from('contact_messages')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  const { error } = await supabase!.from('contact_messages').delete().eq('id', id);
  if (error) {
    res.status(500).json({ error: 'বার্তা মুছে ফেলা যায়নি' });
    return;
  }
  if (beforeRow) {
    await recordModeratorActivity(res, {
      action: 'delete',
      entityType: 'contact_message',
      entityId: id,
      summary: `'${beforeRow.name}'-এর যোগাযোগ বার্তা মুছে ফেলেছেন`,
      beforeData: beforeRow,
    });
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
  const token = signSessionToken(username, 'admin');
  setSessionCookie(req, res, token);
  res.status(201).json({ token, username, role: 'admin' });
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
    const token = signSessionToken(username, 'admin');
    setSessionCookie(req, res, token);
    res.json({ token, username, role: 'admin' });
    return;
  }

  const { data: rows } = await supabase!.from('admins').select('*');
  const target = (rows || []).find(
    (r) => String(r.username).toLowerCase() === username.toLowerCase(),
  );
  if (!target || !verifyPasswordScrypt(password, target.password_hash)) {
    res.status(401).json({ error: 'ব্যবহারকারীর নাম বা পাসওয়ার্ড ভুল' });
    return;
  }
  const role: StaffRole = target.role === 'moderator' ? 'moderator' : 'admin';
  let division: string | null = null;
  if (role === 'moderator') {
    const extras = await loadSiteExtras();
    division = normalizeDivisionName(extras.staffDivisions?.[String(target.username).toLowerCase()]);
  }
  const token = signSessionToken(target.username, role, division);
  setSessionCookie(req, res, token);
  if (role === 'moderator') {
    await recordModeratorActivity(
      res,
      {
        action: 'update',
        entityType: 'moderator_login',
        entityId: target.id || target.username,
        summary: division
          ? `${division} বিভাগীয় মডারেটর ড্যাশবোর্ডে লগইন করেছেন`
          : 'সাধারণ মডারেটর ড্যাশবোর্ডে লগইন করেছেন',
        afterData: { division: division || null },
      },
      { username: target.username, role: 'moderator', division },
    );
  }
  res.json({ token, username: target.username, role, division });
});

app.post('/api/admin/logout', (req, res) => {
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.post('/api/admin/password', requireSupabase, requireStaff, async (req, res) => {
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
    res.status(400).json({ error: 'অ্যাকাউন্ট পাওয়া যায়নি' });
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
  await recordModeratorActivity(res, {
    action: 'update',
    entityType: 'moderator_password',
    entityId: row.id || adminUser,
    summary: 'নিজের লগইন পাসওয়ার্ড পরিবর্তন করেছেন',
  });
  res.json({ ok: true });
});

app.get('/api/admin/accounts', requireSupabase, requireSuperAdmin, async (_req, res) => {
  const [{ data, error }, extras] = await Promise.all([
    supabase!.from('admins').select('*').order('created_at', { ascending: true }),
    loadSiteExtras(),
  ]);
  if (error) {
    res.status(500).json({ error: 'অ্যাকাউন্ট তালিকা লোড করা যায়নি' });
    return;
  }
  const divMap = extras.staffDivisions || {};
  const accounts = (data || []).map((r: any) => {
    const role: StaffRole = r.role === 'moderator' ? 'moderator' : 'admin';
    return {
      id: r.id,
      username: r.username,
      role,
      division:
        role === 'moderator' ? normalizeDivisionName(divMap[String(r.username).toLowerCase()]) : null,
      createdAt: r.created_at,
    };
  });
  res.json({ accounts });
});

app.post('/api/admin/accounts', requireSupabase, requireSuperAdmin, async (req, res) => {
  const username = cleanText(req.body?.username, 60);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const role: StaffRole = req.body?.role === 'moderator' ? 'moderator' : 'admin';
  const division = role === 'moderator' ? normalizeDivisionName(req.body?.division) : null;
  if (!username || password.length < 4) {
    res.status(400).json({ error: 'ইউজারনেম এবং কমপক্ষে ৪ অক্ষরের পাসওয়ার্ড প্রয়োজন' });
    return;
  }
  const { data: existing } = await supabase!.from('admins').select('username');
  if ((existing || []).some((r) => String(r.username).toLowerCase() === username.toLowerCase())) {
    res.status(409).json({ error: 'এই ইউজারনেম ইতিমধ্যে বিদ্যমান' });
    return;
  }
  const payload: Record<string, any> = {
    id: makeId(role === 'moderator' ? 'mod' : 'adm'),
    username,
    password_hash: hashPasswordScrypt(password),
    role,
    created_at: todayIso(),
  };
  let { error } = await supabase!.from('admins').insert(payload);
  if (error && isMissingSchemaError(error)) {
    if (role === 'moderator') {
      res.status(400).json({
        error: 'মডারেটর যোগ করতে Supabase SQL Editor-এ নতুন মাইগ্রেশন SQL রান করুন',
        schemaPending: true,
      });
      return;
    }
    delete payload.role;
    ({ error } = await supabase!.from('admins').insert(payload));
  }
  if (error) {
    res.status(500).json({ error: 'অ্যাকাউন্ট যোগ করা যায়নি' });
    return;
  }
  if (role === 'moderator') {
    const extras = await loadSiteExtras(true);
    const nextMap = { ...(extras.staffDivisions || {}) };
    if (division) {
      nextMap[username.toLowerCase()] = division;
    } else {
      delete nextMap[username.toLowerCase()];
    }
    await saveSiteExtras({ staffDivisions: nextMap });
  }
  clearStaffRoleCache(username);
  res.status(201).json({ ok: true, division });
});

app.patch('/api/admin/accounts/:id/division', requireSupabase, requireSuperAdmin, async (req, res) => {
  const id = cleanText(req.params.id, 80);
  const { data: target } = await supabase!
    .from('admins')
    .select('id, username, role')
    .eq('id', id)
    .maybeSingle();
  if (!target) {
    res.status(404).json({ error: 'অ্যাকাউন্ট পাওয়া যায়নি' });
    return;
  }
  if (target.role !== 'moderator') {
    res.status(400).json({ error: 'শুধুমাত্র মডারেটর অ্যাকাউন্টে বিভাগ নির্ধারণ করা যায়' });
    return;
  }
  const division = normalizeDivisionName(req.body?.division);
  const extras = await loadSiteExtras(true);
  const nextMap = { ...(extras.staffDivisions || {}) };
  const key = String(target.username).toLowerCase();
  if (division) {
    nextMap[key] = division;
  } else {
    delete nextMap[key];
  }
  const saved = await saveSiteExtras({ staffDivisions: nextMap });
  if (!saved) {
    res.status(500).json({ error: 'বিভাগীয় দায়িত্ব আপডেট করা যায়নি' });
    return;
  }
  clearStaffRoleCache(String(target.username));
  res.json({ ok: true, division });
});

app.delete('/api/admin/accounts/:id', requireSupabase, requireSuperAdmin, async (req, res) => {
  const id = cleanText(req.params.id, 80);
  const currentUsername = res.locals.adminUser as string;
  const { data: all } = await supabase!.from('admins').select('*');
  const rows = all || [];
  const target = rows.find((r: any) => r.id === id);
  if (!target) {
    res.status(404).json({ error: 'অ্যাকাউন্ট পাওয়া যায়নি' });
    return;
  }
  if (String(target.username).toLowerCase() === currentUsername.toLowerCase()) {
    res.status(400).json({ error: 'নিজের অ্যাকাউন্ট মুছে ফেলা যাবে না' });
    return;
  }
  const targetRole: StaffRole = target.role === 'moderator' ? 'moderator' : 'admin';
  const adminCount = rows.filter((r: any) => (r.role === 'moderator' ? 'moderator' : 'admin') === 'admin').length;
  if (targetRole === 'admin' && adminCount <= 1 && !ENV_ADMIN_PASSWORD) {
    res.status(400).json({ error: 'কমপক্ষে একজন এডমিন থাকতে হবে' });
    return;
  }
  const { error } = await supabase!.from('admins').delete().eq('id', id);
  if (error) {
    res.status(500).json({ error: 'অ্যাকাউন্ট মুছে ফেলা যায়নি' });
    return;
  }
  const extras = await loadSiteExtras(true);
  const key = String(target.username).toLowerCase();
  if (extras.staffDivisions && key in extras.staffDivisions) {
    const nextMap = { ...extras.staffDivisions };
    delete nextMap[key];
    await saveSiteExtras({ staffDivisions: nextMap });
  }
  clearStaffRoleCache(String(target.username));
  res.json({ ok: true });
});

// Moderator Activity Log & 7-Day One-Click Undo (Super Admin ONLY)
const NON_RESTORABLE_ACTIVITY_TYPES = new Set([
  'committee_change_request',
  'live_chat_reply',
  'live_chat_status',
  'live_chat_delete',
  'bulk_email',
  'bulk_whatsapp',
  'moderator_login',
  'moderator_password',
  'public_blood_donor',
]);

app.get('/api/admin/activities', requireSupabase, requireSuperAdmin, async (_req, res) => {
  const [{ data, error }, extras] = await Promise.all([
    supabase!
      .from('moderator_activities')
      .select('*')
      .not(
        'entity_type',
        'in',
        '("member_edit_request","poll_record","poll_vote_record","push_config","push_subscription","live_chat_thread","live_chat_message","live_chat_fb_config","site_config_extra","member_dm_message","member_audio_call","public_blood_donor")',
      )
      .order('created_at', { ascending: false })
      .limit(300),
    loadSiteExtras(),
  ]);

  if (error) {
    if (isMissingSchemaError(error)) {
      res.json({ activities: [], schemaPending: true });
      return;
    }
    res.status(500).json({ error: 'অ্যাক্টিভিটি লগ লোড করা যায়নি' });
    return;
  }

  const divMap = extras.staffDivisions || {};
  const activities = (data || []).map((r: any) => {
    const actor = String(r.actor_username || '');
    const snapshotDiv =
      r.after_data && typeof r.after_data === 'object' && typeof r.after_data.division === 'string'
        ? normalizeDivisionName(r.after_data.division)
        : null;
    const currentDiv = actor ? normalizeDivisionName(divMap[actor.toLowerCase()]) : null;
    return {
      id: r.id,
      actorUsername: actor,
      actorDivision: snapshotDiv || currentDiv || null,
      action: r.action,
      entityType: r.entity_type,
      entityId: r.entity_id,
      summary: r.summary,
      beforeData: sanitizeActivitySnapshot(r.before_data),
      afterData: sanitizeActivitySnapshot(r.after_data),
      createdAt: r.created_at,
      expiresAt: r.expires_at,
      restoredAt: r.restored_at || null,
      restoredBy: r.restored_by || null,
    };
  });

  res.json({ activities, schemaPending: false });
});

app.post('/api/admin/activities/:id/restore', requireSupabase, requireSuperAdmin, async (req, res) => {
  const id = cleanText(req.params.id, 80);
  const adminUsername = res.locals.adminUser as string;

  const { data: act, error: fetchErr } = await supabase!
    .from('moderator_activities')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (fetchErr) {
    if (isMissingSchemaError(fetchErr)) {
      res.status(400).json({ error: 'ডাটাবেস আপডেট প্রয়োজন', schemaPending: true });
      return;
    }
    res.status(500).json({ error: 'অ্যাক্টিভিটি পাওয়া যায়নি' });
    return;
  }
  if (!act) {
    res.status(404).json({ error: 'অ্যাক্টিভিটি পাওয়া যায়নি' });
    return;
  }
  if (act.restored_at) {
    res.status(409).json({ error: 'এই পরিবর্তনটি ইতিমধ্যে রিস্টোর করা হয়েছে' });
    return;
  }
  if (new Date(act.expires_at).getTime() < Date.now()) {
    res.status(410).json({ error: '৭ দিনের সময়সীমা শেষ হয়ে গেছে — রিস্টোর করা যাবে না' });
    return;
  }

  const tableByEntity: Record<string, string> = {
    member: 'members',
    notice: 'notices',
    event: 'events',
    news: 'news',
    committee: 'committees',
    notification: 'notifications',
    contact_message: 'contact_messages',
  };

  try {
    const entityType = String(act.entity_type);
    const action = String(act.action);
    const beforeData = act.before_data;
    const afterData = act.after_data;

    if (entityType === 'committee_member') {
      const committeeId = beforeData?.committeeId || act.entity_id;
      const prevAssignments = Array.isArray(beforeData?.assignments) ? beforeData.assignments : [];
      const { error } = await supabase!
        .from('committees')
        .update({ assignments: prevAssignments })
        .eq('id', committeeId);
      if (error) throw error;
    } else if (entityType === 'member' && action === 'delete') {
      const memberRow = beforeData?.member || beforeData;
      if (!memberRow?.id) throw new Error('Missing member snapshot');
      const { error } = await supabase!.from('members').upsert(memberRow);
      if (error) throw error;
      if (Array.isArray(beforeData?.affectedCommittees)) {
        for (const ac of beforeData.affectedCommittees) {
          if (ac?.id && Array.isArray(ac.assignments)) {
            await supabase!
              .from('committees')
              .update({ assignments: ac.assignments })
              .eq('id', ac.id);
          }
        }
      }
    } else {
      const table = tableByEntity[entityType];
      if (!table) {
        res.status(400).json({
          error: NON_RESTORABLE_ACTIVITY_TYPES.has(entityType)
            ? 'এই অ্যাক্টিভিটি শুধুমাত্র পর্যবেক্ষণের জন্য — এটি আনডু করা যায় না'
            : 'অজানা অ্যাক্টিভিটি ধরন',
        });
        return;
      }
      if (action === 'create') {
        const { error } = await supabase!.from(table).delete().eq('id', act.entity_id);
        if (error) throw error;
        if (afterData?._autoNotificationId) {
          await supabase!
            .from('notifications')
            .delete()
            .eq('id', String(afterData._autoNotificationId));
        }
      } else if (action === 'update' || action === 'delete') {
        if (!beforeData || typeof beforeData !== 'object') {
          res.status(400).json({ error: 'আগের অবস্থার স্ন্যাপশট পাওয়া যায়নি' });
          return;
        }
        const { error } = await supabase!.from(table).upsert(beforeData);
        if (error) throw error;
      }
    }

    await supabase!
      .from('moderator_activities')
      .update({
        restored_at: new Date().toISOString(),
        restored_by: adminUsername,
      })
      .eq('id', id);

    invalidateBootstrapCache();
    res.json({ ok: true });
  } catch (err) {
    console.error('Restore activity error:', err);
    res.status(500).json({ error: 'আগের অবস্থায় ফিরিয়ে আনা যায়নি' });
  }
});

// Database Storage Usage Stats & Safe Cleanup (Super Admin ONLY)
const DB_FREE_LIMIT_BYTES =
  DB_PROVIDER === 'd1' ? 5 * 1024 * 1024 * 1024 : 500 * 1024 * 1024;
const SUPABASE_FREE_LIMIT_BYTES = DB_FREE_LIMIT_BYTES;
const SYSTEM_NON_UNDO_ENTITY_TYPES = new Set([
  'site_config_extra',
  'site_views_store',
  'push_config',
  'live_chat_fb_config',
  'member_edit_request',
  'poll_record',
  'poll_vote_record',
  'push_subscription',
  'live_chat_thread',
  'live_chat_message',
  'member_dm_message',
  'member_group',
  'member_group_message',
  'member_audio_call',
  'member_letter',
]);

type StorageCleanupTarget =
  | 'expired_activities'
  | 'old_calls'
  | 'old_dm_media'
  | 'old_dm_messages'
  | 'old_group_messages'
  | 'old_live_chat'
  | 'resolved_edit_requests';

const VALID_CLEANUP_TARGETS = new Set<StorageCleanupTarget>([
  'expired_activities',
  'old_calls',
  'old_dm_media',
  'old_dm_messages',
  'old_group_messages',
  'old_live_chat',
  'resolved_edit_requests',
]);

interface FetchAllTableOptions {
  pageSize?: number;
  timeoutMs?: number;
  softFail?: boolean;
  onError?: (err: any) => void;
}

const STORAGE_STATS_CACHE_TTL_MS = 600_000;
const storageStatsCacheByDays = new Map<number, { data: Record<string, any>; ts: number }>();
const storageStatsInFlight = new Map<number, Promise<{ status: number; body: Record<string, any> }>>();

function invalidateStorageStatsCache(): void {
  storageStatsCacheByDays.clear();
}

async function fetchAllTableRowsSafe(
  table: string,
  selectCols = '*',
  maxPages = 15,
  options?: FetchAllTableOptions,
): Promise<Record<string, any>[]> {
  if (!supabase) return [];
  const pageSize = Math.max(10, Math.min(1000, options?.pageSize ?? 500));
  const timeoutMs = Math.max(3000, Math.min(30_000, options?.timeoutMs ?? 12_000));
  const collected: Record<string, any>[] = [];
  for (let page = 0; page < maxPages; page++) {
    const from = page * pageSize;
    const to = from + pageSize - 1;
    const result = await withQueryTimeout(
      supabase.from(table).select(selectCols).range(from, to),
      timeoutMs,
      {
        data: null,
        error: { code: 'TIMEOUT', message: 'upstream request timeout' },
      } as any,
    );
    const { data, error } = (result || {}) as { data: any; error: any };
    if (error) {
      if (isMissingSchemaError(error)) return collected;
      if (options?.softFail) {
        options.onError?.(error);
        return collected;
      }
      throw error;
    }
    const batch = (data || []) as Record<string, any>[];
    collected.push(...batch);
    if (batch.length < pageSize) break;
  }
  return collected;
}

function estimateRowBytes(row: unknown): number {
  try {
    return Buffer.byteLength(JSON.stringify(row), 'utf8') + 64;
  } catch {
    return 128;
  }
}

function parseTimestampMs(row: Record<string, any>): number {
  const candidates = [
    row.created_at,
    row.updated_at,
    row.after_data?.createdAt,
    row.after_data?.updatedAt,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c) {
      const ms = Date.parse(c);
      if (Number.isFinite(ms)) return ms;
    }
  }
  return 0;
}

async function deleteModActivityIdsInBatches(ids: string[]): Promise<number> {
  if (!supabase || ids.length === 0) return 0;
  let deleted = 0;
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const { error } = await supabase.from('moderator_activities').delete().in('id', chunk);
    if (error) throw error;
    deleted += chunk.length;
  }
  return deleted;
}

async function deleteTableIdsInBatches(table: string, ids: string[]): Promise<number> {
  if (!supabase || ids.length === 0) return 0;
  let deleted = 0;
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const { error } = await supabase.from(table).delete().in('id', chunk);
    if (error) {
      if (isMissingSchemaError(error)) return deleted;
      throw error;
    }
    deleted += chunk.length;
  }
  return deleted;
}

app.get('/api/admin/storage-stats', requireSupabase, requireSuperAdmin, async (req, res) => {
  const rawDays = Number(req.query.days);
  const retentionDays = Number.isFinite(rawDays)
    ? Math.min(365, Math.max(7, Math.floor(rawDays)))
    : 30;
  const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';

  const cached = storageStatsCacheByDays.get(retentionDays);
  if (!forceRefresh && cached && Date.now() - cached.ts < STORAGE_STATS_CACHE_TTL_MS) {
    res.setHeader('Cache-Control', 'no-store');
    res.json(cached.data);
    return;
  }

  let pending = storageStatsInFlight.get(retentionDays);
  if (!pending) {
    pending = (async (): Promise<{ status: number; body: Record<string, any> }> => {
      try {
        const nowMs = Date.now();
        const cutoffMs = nowMs - retentionDays * 86_400_000;
        const failedTables: string[] = [];
        const makeOpts = (tableLabel: string, pageSize: number, timeoutMs = 12_000): FetchAllTableOptions => ({
          pageSize,
          timeoutMs,
          softFail: true,
          onError: (err: any) => {
            failedTables.push(tableLabel);
            console.warn(`Storage stats table skipped (${tableLabel}): ${summarizeUpstreamError(err)}`);
          },
        });

        // Wave 1: lightweight metadata & config tables
        const [
          committees,
          committeeMembers,
          notifications,
          payments,
          contactMessages,
          admins,
        ] = await Promise.all([
          fetchAllTableRowsSafe('committees', '*', 5, makeOpts('committees', 50)),
          fetchAllTableRowsSafe('committee_members', '*', 10, makeOpts('committee_members', 500)),
          fetchAllTableRowsSafe('notifications', '*', 10, makeOpts('notifications', 500)),
          fetchAllTableRowsSafe('payments', '*', 5, makeOpts('payments', 500)),
          fetchAllTableRowsSafe('contact_messages', '*', 5, makeOpts('contact_messages', 500)),
          fetchAllTableRowsSafe('admins', 'id,username,role,created_at', 3, makeOpts('admins', 200)),
        ]);

        // Wave 2: settings, polls, edit requests, push, live chat
        const [
          siteSettings,
          polls,
          pollVotes,
          editRequestsTable,
          pushSubsTable,
          liveThreadsTable,
          liveMsgsTable,
        ] = await Promise.all([
          fetchAllTableRowsSafe('site_settings', '*', 5, makeOpts('site_settings', 20, 14_000)),
          fetchAllTableRowsSafe('polls', '*', 5, makeOpts('polls', 200)),
          fetchAllTableRowsSafe('poll_votes', '*', 10, makeOpts('poll_votes', 500)),
          fetchAllTableRowsSafe('member_edit_requests', '*', 10, makeOpts('member_edit_requests', 500)),
          fetchAllTableRowsSafe('push_subscriptions', '*', 10, makeOpts('push_subscriptions', 500)),
          fetchAllTableRowsSafe('live_chat_threads', '*', 10, makeOpts('live_chat_threads', 500)),
          fetchAllTableRowsSafe('live_chat_messages', '*', 10, makeOpts('live_chat_messages', 500)),
        ]);

        // Wave 3: media-bearing content tables in smaller chunks
        const [events, notices, news] = await Promise.all([
          fetchAllTableRowsSafe('events', '*', 15, makeOpts('events', 40, 14_000)),
          fetchAllTableRowsSafe('notices', '*', 15, makeOpts('notices', 40, 14_000)),
          fetchAllTableRowsSafe('news', '*', 15, makeOpts('news', 40, 14_000)),
        ]);

        // Wave 4: heaviest tables sequentially to protect Supabase Free Plan Disk IO budget
        const members = await fetchAllTableRowsSafe(
          'members',
          '*',
          30,
          makeOpts('members', 120, 15_000),
        );
        const modActivities = await fetchAllTableRowsSafe(
          'moderator_activities',
          '*',
          30,
          makeOpts('moderator_activities', 200, 15_000),
        );

        const coreFailed =
          failedTables.includes('members') &&
          failedTables.includes('moderator_activities') &&
          failedTables.includes('site_settings');
        if (coreFailed) {
          if (cached?.data) {
            return {
              status: 200,
              body: {
                ...cached.data,
                stale: true,
                partialWarning:
                  'ডাটাবেজ এখন ব্যস্ত থাকায় সর্বশেষ সংরক্ষিত হিসাব দেখানো হচ্ছে। কিছুক্ষণ পর আবার রিফ্রেশ করুন।',
              },
            };
          }
          return {
            status: 503,
            body: {
              error: 'ডাটাবেজ এখন ব্যস্ত বা টাইমআউট হয়েছে। একটু পর আবার চেষ্টা করুন।',
              transient: true,
            },
          };
        }

    type BucketKey =
      | 'members'
      | 'content'
      | 'inbox_dm'
      | 'groups'
      | 'letters'
      | 'calls'
      | 'live_chat'
      | 'committees'
      | 'polls_and_edits'
      | 'undo_logs'
      | 'settings_and_system';

    const buckets: Record<
      BucketKey,
      { key: BucketKey; label: string; description: string; rows: number; bytes: number; protected: boolean }
    > = {
      members: {
        key: 'members',
        label: 'সদস্য প্রোফাইল ও ছবি',
        description: 'নিবন্ধিত সদস্যদের তথ্য ও প্রোফাইল ছবি',
        rows: 0,
        bytes: 0,
        protected: true,
      },
      inbox_dm: {
        key: 'inbox_dm',
        label: 'ইনবক্স মেসেজ, ছবি ও ভয়েস',
        description: 'সদস্যদের ব্যক্তিগত চ্যাট, পাঠানো ছবি ও ভয়েস ক্লিপ',
        rows: 0,
        bytes: 0,
        protected: false,
      },
      groups: {
        key: 'groups',
        label: 'গ্রুপ চ্যাট ও মেসেজ',
        description: 'সদস্যদের তৈরি গ্রুপ ও গ্রুপ মেসেজ',
        rows: 0,
        bytes: 0,
        protected: false,
      },
      content: {
        key: 'content',
        label: 'ইভেন্ট, নোটিশ ও নিউজ',
        description: 'পোস্টের লেখা, ছবি ও সংযুক্ত PDF ফাইল',
        rows: 0,
        bytes: 0,
        protected: true,
      },
      letters: {
        key: 'letters',
        label: 'সদস্য চিঠি ও শেয়ার কার্ড',
        description: 'সদস্যদের চিঠি ও উত্তর',
        rows: 0,
        bytes: 0,
        protected: true,
      },
      live_chat: {
        key: 'live_chat',
        label: 'লাইভ চ্যাট ও সাপোর্ট',
        description: 'ভিজিটর ও এডমিন সাপোর্ট মেসেজ',
        rows: 0,
        bytes: 0,
        protected: false,
      },
      calls: {
        key: 'calls',
        label: 'অডিও কল লগ',
        description: 'সদস্যদের অডিও কল সিগন্যাল ও ইতিহাস',
        rows: 0,
        bytes: 0,
        protected: false,
      },
      committees: {
        key: 'committees',
        label: 'কমিটি ও পদবী',
        description: 'কমিটির তালিকা ও সদস্য পদবী',
        rows: 0,
        bytes: 0,
        protected: true,
      },
      polls_and_edits: {
        key: 'polls_and_edits',
        label: 'ভোট, পোল ও প্রোফাইল সংশোধন',
        description: 'জরিপের ভোট ও প্রোফাইল পরিবর্তনের আবেদন',
        rows: 0,
        bytes: 0,
        protected: false,
      },
      undo_logs: {
        key: 'undo_logs',
        label: 'মডারেটর অ্যাক্টিভিটি লগ',
        description: '৭ দিনের Undo ইতিহাস ও অডিট লগ',
        rows: 0,
        bytes: 0,
        protected: false,
      },
      settings_and_system: {
        key: 'settings_and_system',
        label: 'সাইট সেটিংস, বিজ্ঞপ্তি ও সিস্টেম',
        description: 'হোম স্লাইডার, গঠনতন্ত্র, ডোনেশন, পুশ ও ভিজিট কাউন্ট',
        rows: 0,
        bytes: 0,
        protected: true,
      },
    };

    const addToBucket = (key: BucketKey, rows: Record<string, any>[]) => {
      buckets[key].rows += rows.length;
      for (const r of rows) {
        buckets[key].bytes += estimateRowBytes(r);
      }
    };

    addToBucket('members', members);
    addToBucket('content', [...events, ...notices, ...news]);
    addToBucket('committees', [...committees, ...committeeMembers]);
    addToBucket('polls_and_edits', [...polls, ...pollVotes, ...editRequestsTable]);
    addToBucket('live_chat', [...liveThreadsTable, ...liveMsgsTable]);
    addToBucket('settings_and_system', [
      ...notifications,
      ...payments,
      ...contactMessages,
      ...siteSettings,
      ...admins,
      ...pushSubsTable,
    ]);

    const cleanable: Record<
      StorageCleanupTarget,
      { target: StorageCleanupTarget; label: string; description: string; count: number; bytes: number; safeNote: string }
    > = {
      expired_activities: {
        target: 'expired_activities',
        label: 'মেয়াদোত্তীর্ণ মডারেটর Undo লগ',
        description: '৭ দিনের মেয়াদ শেষ হওয়া বা ইতিমধ্যে রিস্টোর করা অ্যাক্টিভিটি লগ মুছুন',
        count: 0,
        bytes: 0,
        safeNote: 'সাইটের কোনো মূল তথ্য বা সদস্য প্রোফাইল স্পর্শ করবে না',
      },
      old_calls: {
        target: 'old_calls',
        label: 'পুরোনো অডিও কল রেকর্ড',
        description: `${retentionDays} দিনের বেশি পুরোনো কল লগ ও সিগন্যালিং ডেটা মুছুন`,
        count: 0,
        bytes: 0,
        safeNote: 'সদস্যদের টেক্সট বা প্রোফাইল ঠিক থাকবে',
      },
      old_dm_media: {
        target: 'old_dm_media',
        label: 'পুরোনো ইনবক্স ছবি ও ভয়েস ক্লিপ (সুপারিশকৃত)',
        description: `${retentionDays} দিনের বেশি পুরোনো চ্যাটের ভারী ছবি/ভয়েস সরিয়ে শুধু লেখা রাখুন`,
        count: 0,
        bytes: 0,
        safeNote: 'সব চ্যাট টেক্সট অক্ষত থাকবে, কেবল ভারী মিডিয়া পরিষ্কার হবে',
      },
      old_group_messages: {
        target: 'old_group_messages',
        label: 'পুরোনো গ্রুপ মেসেজ',
        description: `${retentionDays} দিনের বেশি পুরোনো গ্রুপ চ্যাট মেসেজ মুছুন`,
        count: 0,
        bytes: 0,
        safeNote: 'গ্রুপের নাম ও সদস্য তালিকা অক্ষত থাকবে',
      },
      old_live_chat: {
        target: 'old_live_chat',
        label: 'পুরোনো লাইভ চ্যাট মেসেজ',
        description: `${retentionDays} দিনের বেশি পুরোনো লাইভ সাপোর্ট চ্যাট মুছুন`,
        count: 0,
        bytes: 0,
        safeNote: 'সাম্প্রতিক চ্যাটগুলো অক্ষত থাকবে',
      },
      resolved_edit_requests: {
        target: 'resolved_edit_requests',
        label: 'সম্পন্ন প্রোফাইল সংশোধন আবেদন',
        description: `${retentionDays} দিনের বেশি পুরোনো অনুমোদিত/বাতিল আবেদন লগ মুছুন`,
        count: 0,
        bytes: 0,
        safeNote: 'অপেক্ষমাণ (Pending) আবেদন মুছবে না',
      },
      old_dm_messages: {
        target: 'old_dm_messages',
        label: 'পুরোনো ইনবক্সের সম্পূর্ণ মেসেজ',
        description: `${retentionDays} দিনের বেশি পুরোনো ব্যক্তিগত ইনবক্স মেসেজ স্থায়ীভাবে মুছুন`,
        count: 0,
        bytes: 0,
        safeNote: 'সতর্কতা: লেখা ও মিডিয়া উভয়ই মুছে যাবে',
      },
    };

    for (const row of editRequestsTable) {
      const status = String(row.status || 'pending');
      const ts = parseTimestampMs(row);
      if (status !== 'pending' && ts > 0 && ts < cutoffMs) {
        cleanable.resolved_edit_requests.count += 1;
        cleanable.resolved_edit_requests.bytes += estimateRowBytes(row);
      }
    }

    for (const row of liveMsgsTable) {
      const ts = parseTimestampMs(row);
      if (ts > 0 && ts < cutoffMs) {
        cleanable.old_live_chat.count += 1;
        cleanable.old_live_chat.bytes += estimateRowBytes(row);
      }
    }
    for (const row of liveThreadsTable) {
      const ts = parseTimestampMs(row);
      if (ts > 0 && ts < cutoffMs) {
        cleanable.old_live_chat.count += 1;
        cleanable.old_live_chat.bytes += estimateRowBytes(row);
      }
    }

    for (const row of modActivities) {
      const et = String(row.entity_type || '');
      const rowBytes = estimateRowBytes(row);
      const ts = parseTimestampMs(row);

      if (
        et === 'site_config_extra' ||
        et === 'site_views_store' ||
        et === 'push_config' ||
        et === 'live_chat_fb_config' ||
        et === 'push_subscription'
      ) {
        buckets.settings_and_system.rows += 1;
        buckets.settings_and_system.bytes += rowBytes;
        continue;
      }

      if (et === 'member_dm_message') {
        buckets.inbox_dm.rows += 1;
        buckets.inbox_dm.bytes += rowBytes;
        if (ts > 0 && ts < cutoffMs) {
          cleanable.old_dm_messages.count += 1;
          cleanable.old_dm_messages.bytes += rowBytes;
          const after = (row.after_data || {}) as Record<string, any>;
          const mediaBytes =
            (typeof after.imageUrl === 'string' ? Buffer.byteLength(after.imageUrl, 'utf8') : 0) +
            (typeof after.audioUrl === 'string' ? Buffer.byteLength(after.audioUrl, 'utf8') : 0);
          if (mediaBytes > 0) {
            cleanable.old_dm_media.count += 1;
            cleanable.old_dm_media.bytes += mediaBytes;
          }
        }
        continue;
      }

      if (et === 'member_group' || et === 'member_group_message') {
        buckets.groups.rows += 1;
        buckets.groups.bytes += rowBytes;
        if (et === 'member_group_message' && ts > 0 && ts < cutoffMs) {
          const kind = String(row.after_data?.kind || '');
          if (kind !== 'system') {
            cleanable.old_group_messages.count += 1;
            cleanable.old_group_messages.bytes += rowBytes;
          }
        }
        continue;
      }

      if (et === 'member_audio_call') {
        buckets.calls.rows += 1;
        buckets.calls.bytes += rowBytes;
        if (ts > 0 && ts < cutoffMs) {
          cleanable.old_calls.count += 1;
          cleanable.old_calls.bytes += rowBytes;
        }
        continue;
      }

      if (et === 'member_letter') {
        buckets.letters.rows += 1;
        buckets.letters.bytes += rowBytes;
        continue;
      }

      if (et === 'live_chat_thread' || et === 'live_chat_message') {
        buckets.live_chat.rows += 1;
        buckets.live_chat.bytes += rowBytes;
        if (ts > 0 && ts < cutoffMs) {
          cleanable.old_live_chat.count += 1;
          cleanable.old_live_chat.bytes += rowBytes;
        }
        continue;
      }

      if (et === 'member_edit_request') {
        buckets.polls_and_edits.rows += 1;
        buckets.polls_and_edits.bytes += rowBytes;
        const status = String(row.after_data?.status || 'pending');
        if (status !== 'pending' && ts > 0 && ts < cutoffMs) {
          cleanable.resolved_edit_requests.count += 1;
          cleanable.resolved_edit_requests.bytes += rowBytes;
        }
        continue;
      }

      if (et === 'poll_record' || et === 'poll_vote_record') {
        buckets.polls_and_edits.rows += 1;
        buckets.polls_and_edits.bytes += rowBytes;
        continue;
      }

      // Remaining rows are moderator undo activity logs
      buckets.undo_logs.rows += 1;
      buckets.undo_logs.bytes += rowBytes;
      const expMs = row.expires_at ? Date.parse(String(row.expires_at)) : 0;
      const isExpired = Number.isFinite(expMs) && expMs > 0 && expMs < nowMs;
      if (!SYSTEM_NON_UNDO_ENTITY_TYPES.has(et) && (Boolean(row.restored_at) || isExpired || (ts > 0 && ts < cutoffMs))) {
        cleanable.expired_activities.count += 1;
        cleanable.expired_activities.bytes += rowBytes;
      }
    }

    const categories = Object.values(buckets).sort((a, b) => b.bytes - a.bytes);
    const totalRawBytes = categories.reduce((sum, item) => sum + item.bytes, 0);
    // Include ~15% PostgreSQL index/TOAST overhead estimate
    const estimatedUsedBytes = Math.round(totalRawBytes * 1.15);
    const totalRows = categories.reduce((sum, item) => sum + item.rows, 0);
    const usagePercent = Math.min(100, Number(((estimatedUsedBytes / SUPABASE_FREE_LIMIT_BYTES) * 100).toFixed(2)));

    const partialWarning =
      failedTables.length > 0
        ? `কিছু অংশ (${failedTables.slice(0, 4).join(', ')}) সময়মতো লোড হয়নি — দেখানো হিসাব কিছুটা কম হতে পারে। কিছুক্ষণ পর রিফ্রেশ করুন।`
        : undefined;

    const body: Record<string, any> = {
      dbProvider: DB_PROVIDER,
      limitBytes: SUPABASE_FREE_LIMIT_BYTES,
      rawBytes: totalRawBytes,
      estimatedUsedBytes,
      remainingBytes: Math.max(0, SUPABASE_FREE_LIMIT_BYTES - estimatedUsedBytes),
      usagePercent,
      totalRows,
      retentionDays,
      categories,
      cleanupOptions: Object.values(cleanable),
      generatedAt: new Date().toISOString(),
      ...(partialWarning ? { partialWarning } : {}),
    };

    if (failedTables.length === 0) {
      storageStatsCacheByDays.set(retentionDays, { data: body, ts: Date.now() });
    } else if (!cached) {
      // Short 15s cache for partial results so repeated retries don't pile up
      storageStatsCacheByDays.set(retentionDays, { data: body, ts: Date.now() - (STORAGE_STATS_CACHE_TTL_MS - 15_000) });
    }

    return { status: 200, body };
  } catch (err: any) {
    console.error('Storage stats error:', summarizeUpstreamError(err));
    if (cached?.data) {
      return {
        status: 200,
        body: {
          ...cached.data,
          stale: true,
          partialWarning: 'ডাটাবেজ এখন ব্যস্ত থাকায় সর্বশেষ সংরক্ষিত হিসাব দেখানো হচ্ছে।',
        },
      };
    }
    const transient = isTransientUpstreamError(err);
    return {
      status: transient ? 503 : 500,
      body: {
        error: transient
          ? 'ডাটাবেজ এখন ব্যস্ত বা টাইমআউট হয়েছে। একটু পর আবার চেষ্টা করুন।'
          : 'ডাটাবেজ স্টোরেজের হিসাব লোড করা যায়নি',
        ...(transient ? { transient: true } : {}),
      },
    };
  }
    })();
    storageStatsInFlight.set(retentionDays, pending);
    pending.finally(() => {
      if (storageStatsInFlight.get(retentionDays) === pending) {
        storageStatsInFlight.delete(retentionDays);
      }
    });
  }

  const result = await pending;
  res.setHeader('Cache-Control', 'no-store');
  res.status(result.status).json(result.body);
});

app.post('/api/admin/storage-cleanup', requireSupabase, requireSuperAdmin, async (req, res) => {
  try {
    const target = cleanText(req.body?.target, 60) as StorageCleanupTarget;
    if (!VALID_CLEANUP_TARGETS.has(target)) {
      res.status(400).json({ error: 'সঠিক ক্লিনআপ ক্যাটাগরি নির্বাচন করুন' });
      return;
    }

    const rawDays = Number(req.body?.olderThanDays);
    const olderThanDays = Number.isFinite(rawDays)
      ? Math.min(365, Math.max(7, Math.floor(rawDays)))
      : 30;
    const nowMs = Date.now();
    const cutoffMs = nowMs - olderThanDays * 86_400_000;

    let deletedCount = 0;
    let updatedCount = 0;
    let freedBytes = 0;

    if (target === 'expired_activities') {
      const rows = await fetchAllTableRowsSafe('moderator_activities');
      const ids: string[] = [];
      for (const row of rows) {
        const et = String(row.entity_type || '');
        if (SYSTEM_NON_UNDO_ENTITY_TYPES.has(et)) continue;
        const expMs = row.expires_at ? Date.parse(String(row.expires_at)) : 0;
        const isExpired = Number.isFinite(expMs) && expMs > 0 && expMs < nowMs;
        const ts = parseTimestampMs(row);
        if (Boolean(row.restored_at) || isExpired || (ts > 0 && ts < cutoffMs)) {
          ids.push(String(row.id));
          freedBytes += estimateRowBytes(row);
        }
      }
      deletedCount = await deleteModActivityIdsInBatches(ids);
    } else if (target === 'old_calls') {
      // Indexed query strictly on obsolete member_audio_call rows (avoids scanning full moderator_activities table)
      const { data: callRows } = await supabase!
        .from('moderator_activities')
        .select('id, created_at')
        .eq('entity_type', 'member_audio_call')
        .limit(5000);
      const ids: string[] = [];
      for (const row of callRows || []) {
        const ts = parseTimestampMs(row);
        if (ts > 0 && ts < cutoffMs) {
          ids.push(String(row.id));
          freedBytes += estimateRowBytes(row);
        }
      }
      deletedCount = await deleteModActivityIdsInBatches(ids);
    } else if (target === 'old_dm_media') {
      const rows = await fetchAllTableRowsSafe('moderator_activities');
      for (const row of rows) {
        if (String(row.entity_type || '') !== 'member_dm_message') continue;
        const ts = parseTimestampMs(row);
        if (!(ts > 0 && ts < cutoffMs)) continue;
        const after = (row.after_data || {}) as Record<string, any>;
        const imgBytes = typeof after.imageUrl === 'string' ? Buffer.byteLength(after.imageUrl, 'utf8') : 0;
        const audBytes = typeof after.audioUrl === 'string' ? Buffer.byteLength(after.audioUrl, 'utf8') : 0;
        if (imgBytes === 0 && audBytes === 0) continue;

        const nextAfter: Record<string, any> = { ...after };
        delete nextAfter.imageUrl;
        delete nextAfter.audioUrl;
        nextAfter.kind = 'text';
        nextAfter.mediaExpired = true;
        if (!String(nextAfter.text || '').trim() || nextAfter.text === '📷 ছবি পাঠিয়েছেন' || nextAfter.text === '🎤 ভয়েস মেসেজ') {
          nextAfter.text = '📎 পুরোনো মিডিয়া সংরক্ষণাগারে স্থানান্তরিত (জায়গা খালি করা হয়েছে)';
        }
        const { error } = await supabase!
          .from('moderator_activities')
          .update({ after_data: nextAfter })
          .eq('id', String(row.id));
        if (!error) {
          updatedCount += 1;
          freedBytes += imgBytes + audBytes;
        }
      }
    } else if (target === 'old_dm_messages') {
      const rows = await fetchAllTableRowsSafe('moderator_activities');
      const ids: string[] = [];
      for (const row of rows) {
        if (String(row.entity_type || '') !== 'member_dm_message') continue;
        const ts = parseTimestampMs(row);
        if (ts > 0 && ts < cutoffMs) {
          ids.push(String(row.id));
          freedBytes += estimateRowBytes(row);
        }
      }
      deletedCount = await deleteModActivityIdsInBatches(ids);
    } else if (target === 'old_group_messages') {
      const rows = await fetchAllTableRowsSafe('moderator_activities');
      const ids: string[] = [];
      for (const row of rows) {
        if (String(row.entity_type || '') !== 'member_group_message') continue;
        if (String(row.after_data?.kind || '') === 'system') continue;
        const ts = parseTimestampMs(row);
        if (ts > 0 && ts < cutoffMs) {
          ids.push(String(row.id));
          freedBytes += estimateRowBytes(row);
        }
      }
      deletedCount = await deleteModActivityIdsInBatches(ids);
    } else if (target === 'old_live_chat') {
      const [modRows, liveMsgs, liveThreads] = await Promise.all([
        fetchAllTableRowsSafe('moderator_activities'),
        fetchAllTableRowsSafe('live_chat_messages'),
        fetchAllTableRowsSafe('live_chat_threads'),
      ]);
      const modIds: string[] = [];
      for (const row of modRows) {
        const et = String(row.entity_type || '');
        if (et !== 'live_chat_message' && et !== 'live_chat_thread') continue;
        const ts = parseTimestampMs(row);
        if (ts > 0 && ts < cutoffMs) {
          modIds.push(String(row.id));
          freedBytes += estimateRowBytes(row);
        }
      }
      const msgIds: string[] = [];
      for (const row of liveMsgs) {
        const ts = parseTimestampMs(row);
        if (ts > 0 && ts < cutoffMs) {
          msgIds.push(String(row.id));
          freedBytes += estimateRowBytes(row);
        }
      }
      const threadIds: string[] = [];
      for (const row of liveThreads) {
        const ts = parseTimestampMs(row);
        if (ts > 0 && ts < cutoffMs) {
          threadIds.push(String(row.id));
          freedBytes += estimateRowBytes(row);
        }
      }
      deletedCount += await deleteModActivityIdsInBatches(modIds);
      deletedCount += await deleteTableIdsInBatches('live_chat_messages', msgIds);
      deletedCount += await deleteTableIdsInBatches('live_chat_threads', threadIds);
    } else if (target === 'resolved_edit_requests') {
      const [modRows, editRows] = await Promise.all([
        fetchAllTableRowsSafe('moderator_activities'),
        fetchAllTableRowsSafe('member_edit_requests'),
      ]);
      const modIds: string[] = [];
      for (const row of modRows) {
        if (String(row.entity_type || '') !== 'member_edit_request') continue;
        const status = String(row.after_data?.status || 'pending');
        if (status === 'pending') continue;
        const ts = parseTimestampMs(row);
        if (ts > 0 && ts < cutoffMs) {
          modIds.push(String(row.id));
          freedBytes += estimateRowBytes(row);
        }
      }
      const tableIds: string[] = [];
      for (const row of editRows) {
        const status = String(row.status || 'pending');
        if (status === 'pending') continue;
        const ts = parseTimestampMs(row);
        if (ts > 0 && ts < cutoffMs) {
          tableIds.push(String(row.id));
          freedBytes += estimateRowBytes(row);
        }
      }
      deletedCount += await deleteModActivityIdsInBatches(modIds);
      deletedCount += await deleteTableIdsInBatches('member_edit_requests', tableIds);
    }

    invalidateBootstrapCache();
    invalidateStorageStatsCache();
    res.json({
      ok: true,
      target,
      deletedCount,
      updatedCount,
      freedBytes,
    });
  } catch (err: any) {
    console.error('Storage cleanup error:', summarizeUpstreamError(err));
    const transient = isTransientUpstreamError(err);
    res.status(transient ? 503 : 500).json({
      error: transient
        ? 'ডাটাবেজ এখন ব্যস্ত বা টাইমআউট হয়েছে। একটু পর আবার চেষ্টা করুন।'
        : 'ডেটা পরিষ্কার করা যায়নি',
    });
  }
});

// Resumable batch image optimizer: shrinks all already-uploaded base64 images down to <= ~100 KB WebP
const OPTIMIZE_TABLES = ['settings', 'committees', 'notices', 'events', 'news', 'members'] as const;
type OptimizeTableKey = (typeof OPTIMIZE_TABLES)[number];

app.post('/api/admin/optimize-images', requireSupabase, requireSuperAdmin, async (req, res) => {
  try {
    const rawTable = cleanText(req.body?.table, 30) as OptimizeTableKey;
    const table: OptimizeTableKey = OPTIMIZE_TABLES.includes(rawTable) ? rawTable : 'settings';
    const rawOffset = Number(req.body?.offset);
    const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
    const rawBatch = Number(req.body?.batchSize);
    const batchSize = Number.isFinite(rawBatch) ? Math.min(15, Math.max(1, Math.floor(rawBatch))) : 8;

    let scanned = 0;
    let optimized = 0;
    let savedBytes = 0;
    let nextTable: OptimizeTableKey | null = table;
    let nextOffset = offset;
    let done = false;

    const advanceTable = () => {
      const idx = OPTIMIZE_TABLES.indexOf(table);
      if (idx >= 0 && idx + 1 < OPTIMIZE_TABLES.length) {
        nextTable = OPTIMIZE_TABLES[idx + 1];
        nextOffset = 0;
      } else {
        nextTable = null;
        nextOffset = 0;
        done = true;
      }
    };

    const optOpts = {
      maxDim: table === 'settings' ? 1280 : table === 'members' || table === 'committees' ? 960 : 1080,
      quality: 76,
      maxBytes: STORAGE_IMAGE_TARGET_BYTES,
      skipBelowChars: STORAGE_IMAGE_SKIP_CHARS,
    };

    if (table === 'settings') {
      const { data: row } = await supabase!
        .from('site_settings')
        .select('id, logo_url, hero_images')
        .eq('id', 1)
        .maybeSingle();
      if (row) {
        scanned = 1;
        const patch: Record<string, any> = {};
        if (typeof row.logo_url === 'string' && row.logo_url.startsWith('data:image/')) {
          const nextLogo = await normalizeUploadedImageForStorage(row.logo_url, {
            maxDim: 512,
            quality: 80,
            maxBytes: 85_000,
            skipBelowChars: 115_000,
          });
          if (nextLogo && nextLogo.length < row.logo_url.length) {
            patch.logo_url = nextLogo;
            savedBytes += row.logo_url.length - nextLogo.length;
            optimized += 1;
          }
        }
        if (Array.isArray(row.hero_images) && row.hero_images.length > 0) {
          let heroChanged = false;
          const nextHeroes: string[] = [];
          for (const img of row.hero_images) {
            if (typeof img === 'string' && img.startsWith('data:image/')) {
              const out = await normalizeUploadedImageForStorage(img, optOpts);
              if (out && out.length < img.length) {
                nextHeroes.push(out);
                savedBytes += img.length - out.length;
                heroChanged = true;
                optimized += 1;
              } else {
                nextHeroes.push(img);
              }
            } else if (typeof img === 'string') {
              nextHeroes.push(img);
            }
          }
          if (heroChanged) patch.hero_images = nextHeroes;
        }
        if (Object.keys(patch).length > 0) {
          await supabase!.from('site_settings').update(patch).eq('id', 1);
        }
      }
      advanceTable();
    } else if (table === 'committees') {
      const { data: rows } = await supabase!
        .from('committees')
        .select('id, assignments')
        .order('id', { ascending: true })
        .range(offset, offset + batchSize - 1);
      const list = Array.isArray(rows) ? rows : [];
      scanned = list.length;
      for (const row of list) {
        const assignments = Array.isArray(row.assignments) ? row.assignments : [];
        let changed = false;
        const nextAssignments: any[] = [];
        for (const a of assignments) {
          if (a && typeof a.photoUrl === 'string' && a.photoUrl.startsWith('data:image/')) {
            const out = await normalizeUploadedImageForStorage(a.photoUrl, optOpts);
            if (out && out.length < a.photoUrl.length) {
              savedBytes += a.photoUrl.length - out.length;
              optimized += 1;
              changed = true;
              nextAssignments.push({ ...a, photoUrl: out });
              continue;
            }
          }
          nextAssignments.push(a);
        }
        if (changed) {
          await supabase!.from('committees').update({ assignments: nextAssignments }).eq('id', row.id);
        }
      }
      if (list.length < batchSize) advanceTable();
      else nextOffset = offset + list.length;
    } else if (table === 'notices' || table === 'events' || table === 'news') {
      const { data: rows } = await supabase!
        .from(table)
        .select('id, image_url, images')
        .order('id', { ascending: true })
        .range(offset, offset + batchSize - 1);
      const list = Array.isArray(rows) ? rows : [];
      scanned = list.length;
      for (const row of list) {
        const origImgs = Array.isArray(row.images) ? row.images.filter((x: unknown) => typeof x === 'string') : [];
        const origSingle = typeof row.image_url === 'string' ? row.image_url : '';
        let changed = false;
        const nextImgs: string[] = [];
        for (const img of origImgs) {
          if (img.startsWith('data:image/')) {
            const out = await normalizeUploadedImageForStorage(img, optOpts);
            if (out && out.length < img.length) {
              savedBytes += img.length - out.length;
              optimized += 1;
              changed = true;
              nextImgs.push(out);
              continue;
            }
          }
          nextImgs.push(img);
        }
        let nextSingle = origSingle;
        if (origSingle && origSingle.startsWith('data:image/')) {
          if (nextImgs.length > 0 && origSingle === origImgs[0]) {
            nextSingle = nextImgs[0];
          } else {
            const out = await normalizeUploadedImageForStorage(origSingle, optOpts);
            if (out && out.length < origSingle.length) {
              savedBytes += origSingle.length - out.length;
              optimized += 1;
              changed = true;
              nextSingle = out;
            }
          }
        }
        if (changed) {
          const patch: Record<string, any> = {};
          if (origImgs.length > 0) patch.images = nextImgs;
          if (origSingle) patch.image_url = nextSingle;
          await supabase!.from(table).update(patch).eq('id', row.id);
        }
      }
      if (list.length < batchSize) advanceTable();
      else nextOffset = offset + list.length;
    } else if (table === 'members') {
      const { data: rows } = await supabase!
        .from('members')
        .select('id, photo_url')
        .not('photo_url', 'is', null)
        .neq('photo_url', '')
        .order('id', { ascending: true })
        .range(offset, offset + batchSize - 1);
      const list = Array.isArray(rows) ? rows : [];
      scanned = list.length;
      for (const row of list) {
        if (typeof row.photo_url === 'string' && row.photo_url.startsWith('data:image/')) {
          const out = await normalizeUploadedImageForStorage(row.photo_url, optOpts);
          if (out && out.length < row.photo_url.length) {
            const { error } = await supabase!.from('members').update({ photo_url: out }).eq('id', row.id);
            if (!error) {
              savedBytes += row.photo_url.length - out.length;
              optimized += 1;
            }
          }
        }
      }
      if (list.length < batchSize) advanceTable();
      else nextOffset = offset + list.length;
    }

    if (done) {
      invalidateBootstrapCache({ mediaChanged: true });
    }

    res.json({
      ok: true,
      table,
      scanned,
      optimized,
      savedBytes,
      nextTable,
      nextOffset,
      done,
    });
  } catch (err) {
    console.error('Optimize images error:', err);
    res.status(500).json({ error: 'ছবি অপ্টিমাইজ করতে সমস্যা হয়েছে' });
  }
});

// Member Self-Edit Requests & Admin Approval ("সংশোধন")
// Uses dedicated `member_edit_requests` table when migrated, with automatic fallback
// to `moderator_activities` (entity_type = 'member_edit_request') so zero SQL re-run is required.
function mapFallbackEditRow(r: Record<string, any>) {
  const after = r.after_data || {};
  return {
    id: r.id,
    memberId: r.entity_id,
    memberNo: String(after.memberNo || r.actor_username || ''),
    memberName: String(after.memberName || ''),
    reason: r.summary || undefined,
    status: (after.status === 'approved' || after.status === 'rejected'
      ? after.status
      : 'pending') as 'pending' | 'approved' | 'rejected',
    beforeData: r.before_data || {},
    proposedData: after.proposedData || {},
    createdAt: r.created_at,
    reviewedAt: after.reviewedAt || null,
    reviewedBy: after.reviewedBy || null,
    reviewNote: after.reviewNote || null,
  };
}

function mapPrimaryEditRow(r: Record<string, any>) {
  return {
    id: r.id,
    memberId: r.member_id,
    memberNo: r.member_no,
    memberName: r.member_name,
    reason: r.reason || undefined,
    status: (r.status === 'approved' || r.status === 'rejected'
      ? r.status
      : 'pending') as 'pending' | 'approved' | 'rejected',
    beforeData: r.before_data || {},
    proposedData: r.proposed_data || {},
    createdAt: r.created_at,
    reviewedAt: r.reviewed_at || null,
    reviewedBy: r.reviewed_by || null,
    reviewNote: r.review_note || null,
  };
}

app.post(
  '/api/member-edit-requests',
  requireSupabase,
  rateLimit('member_edit', 12, 60_000),
  async (req, res) => {
    const b = req.body || {};
    const memberId = cleanText(b.memberId, 80);
    if (!memberId) {
      res.status(400).json({ error: 'সদস্য শনাক্ত করা যায়নি' });
      return;
    }

    const { data: liveMember, error: memErr } = await supabase!
      .from('members')
      .select('*')
      .eq('id', memberId)
      .maybeSingle();

    if (memErr || !liveMember) {
      res.status(404).json({ error: 'সদস্য পাওয়া যায়নি' });
      return;
    }

    const proposedData: Record<string, any> = {};
    if (b.name !== undefined) {
      const name = cleanText(b.name, 120);
      if (!name) {
        res.status(400).json({ error: 'নাম খালি রাখা যাবে না' });
        return;
      }
      if (name !== liveMember.name) proposedData.name = name;
    }
    if (b.age !== undefined) {
      const age = Number(b.age);
      if (!Number.isInteger(age) || age < 16 || age > 100) {
        res.status(400).json({ error: 'সঠিক বয়স দিন (১৬–১০০)' });
        return;
      }
      if (age !== Number(liveMember.age)) proposedData.age = age;
    }
    if (b.profession !== undefined) {
      const profession = cleanText(b.profession, 120);
      if (!profession) {
        res.status(400).json({ error: 'পেশা খালি রাখা যাবে না' });
        return;
      }
      if (profession !== liveMember.profession) proposedData.profession = profession;
    }
    if (b.area !== undefined) {
      const area = cleanText(b.area, 80);
      if (!area) {
        res.status(400).json({ error: 'এলাকা খালি রাখা যাবে না' });
        return;
      }
      if (area !== liveMember.area) proposedData.area = area;
    }
    if (b.bloodGroup !== undefined) {
      const rawBg = String(b.bloodGroup || '').trim();
      const val = rawBg ? cleanBloodGroup(rawBg) : null;
      if (rawBg && !val) {
        res.status(400).json({ error: 'সঠিক রক্তের গ্রুপ নির্বাচন করুন' });
        return;
      }
      const extras = await loadSiteExtras();
      const currentBg =
        cleanBloodGroup(liveMember.blood_group) ||
        cleanBloodGroup(extras.memberBloodGroups?.[liveMember.id]) ||
        null;
      if (val !== currentBg) proposedData.bloodGroup = val;
    }
    if (b.education !== undefined) {
      const val = cleanText(b.education, 160) || null;
      if (val !== (liveMember.education || null)) proposedData.education = val;
    }
    if (b.phone !== undefined) {
      const val = cleanText(b.phone, 40) || null;
      if (val !== (liveMember.phone || null)) proposedData.phone = val;
    }
    if (b.email !== undefined) {
      const val = cleanText(b.email, 160) || null;
      if (val && !isValidEmail(val)) {
        res.status(400).json({ error: 'সঠিক ইমেইল ঠিকানা দিন' });
        return;
      }
      if (val !== (liveMember.email || null)) proposedData.email = val;
    }
    if (b.hobbies !== undefined) {
      const val = cleanText(b.hobbies, 240) || null;
      if (val !== (liveMember.hobbies || null)) proposedData.hobbies = val;
    }
    if (b.about !== undefined) {
      const val = cleanText(b.about, 1200) || null;
      if (val !== (liveMember.about || null)) proposedData.about = val;
    }
    if (b.photoUrl !== undefined) {
      if (b.photoUrl === null || b.photoUrl === '') {
        if (liveMember.photo_url) proposedData.photoUrl = null;
      } else if (typeof b.photoUrl === 'string' && !b.photoUrl.trim().startsWith('/api/media/')) {
        const safePhoto = isSafeImageDataOrUrl(b.photoUrl);
        if (!safePhoto) {
          res.status(400).json({ error: 'ছবির ফরম্যাট সঠিক নয় বা সাইজ অনেক বড়' });
          return;
        }
        if (safePhoto !== liveMember.photo_url) proposedData.photoUrl = safePhoto;
      }
    }

    if (Object.keys(proposedData).length === 0) {
      res.status(400).json({ error: 'কোনো তথ্য বা ছবি পরিবর্তন করা হয়নি' });
      return;
    }

    const reason = cleanText(b.reason, 400) || null;
    const extrasForBefore = await loadSiteExtras();
    const beforeData = mapMemberRow(liveMember, true, true, extrasForBefore.memberBloodGroups);
    // Preserve exact raw photo_url only when photo is changing so admin revert restores it losslessly
    if (proposedData.photoUrl !== undefined) {
      beforeData.photoUrl = liveMember.photo_url || undefined;
    }
    const id = makeId('mer');
    const nowIso = new Date().toISOString();

    const memberUpdates: Record<string, any> = {};
    if (proposedData.name !== undefined) memberUpdates.name = proposedData.name;
    if (proposedData.age !== undefined) memberUpdates.age = Number(proposedData.age);
    if (proposedData.profession !== undefined) memberUpdates.profession = proposedData.profession;
    if (proposedData.area !== undefined) memberUpdates.area = proposedData.area;
    if (proposedData.bloodGroup !== undefined)
      memberUpdates.blood_group = proposedData.bloodGroup || null;
    if (proposedData.education !== undefined) memberUpdates.education = proposedData.education || null;
    if (proposedData.phone !== undefined) memberUpdates.phone = proposedData.phone || null;
    if (proposedData.email !== undefined) memberUpdates.email = proposedData.email || null;
    if (proposedData.hobbies !== undefined) memberUpdates.hobbies = proposedData.hobbies || null;
    if (proposedData.about !== undefined) memberUpdates.about = proposedData.about || null;
    if (proposedData.photoVisible !== undefined) memberUpdates.photo_visible = true;
    if (proposedData.photoUrl !== undefined) memberUpdates.photo_url = proposedData.photoUrl || null;

    if (proposedData.bloodGroup !== undefined) {
      await saveMemberBloodGroupExtra(liveMember.id, proposedData.bloodGroup || null);
    }

    let updatedMemberRow: Record<string, any> = liveMember;
    if (Object.keys(memberUpdates).length > 0) {
      let { data: afterMember, error: updMemErr } = await supabase!
        .from('members')
        .update(memberUpdates)
        .eq('id', liveMember.id)
        .select('*')
        .maybeSingle();
      if (updMemErr && isMissingSchemaError(updMemErr) && 'blood_group' in memberUpdates) {
        const { blood_group: _ignore, ...fallbackUpdates } = memberUpdates;
        if (Object.keys(fallbackUpdates).length > 0) {
          const retry = await supabase!
            .from('members')
            .update(fallbackUpdates)
            .eq('id', liveMember.id)
            .select('*')
            .maybeSingle();
          afterMember = retry.data;
          updMemErr = retry.error;
        } else {
          afterMember = liveMember;
          updMemErr = null;
        }
      }
      if (updMemErr) {
        res.status(500).json({ error: 'তথ্য আপডেট করা যায়নি' });
        return;
      }
      if (afterMember) updatedMemberRow = afterMember;
    }

    const latestExtras = await loadSiteExtras();
    const updatedMemberMapped = mapMemberRow(
      updatedMemberRow,
      false,
      false,
      latestExtras.memberBloodGroups,
      latestExtras.memberUsernames,
      latestExtras.memberReferrals,
    );
    const autoReviewNote = 'স্বয়ংক্রিয়ভাবে অনুমোদিত';

    const primaryRes = await supabase!
      .from('member_edit_requests')
      .insert({
        id,
        member_id: liveMember.id,
        member_no: liveMember.member_no,
        member_name: liveMember.name,
        reason,
        status: 'approved',
        before_data: beforeData,
        proposed_data: proposedData,
        created_at: nowIso,
        reviewed_at: nowIso,
        reviewed_by: 'auto',
        review_note: autoReviewNote,
      })
      .select()
      .single();

    if (!primaryRes.error && primaryRes.data) {
      invalidateBootstrapCache();
      res.status(201).json({
        request: mapPrimaryEditRow(primaryRes.data),
        member: updatedMemberMapped,
        autoApproved: true,
      });
      return;
    }

    if (primaryRes.error && isMissingSchemaError(primaryRes.error)) {
      const fbRes = await supabase!
        .from('moderator_activities')
        .insert({
          id,
          actor_username: String(liveMember.member_no || 'member'),
          action: 'update',
          entity_type: 'member_edit_request',
          entity_id: liveMember.id,
          summary: reason || `${liveMember.name}-এর তথ্য সংশোধন (স্বয়ংক্রিয়)`,
          before_data: beforeData,
          after_data: {
            memberNo: liveMember.member_no,
            memberName: liveMember.name,
            status: 'approved',
            proposedData,
            reviewedAt: nowIso,
            reviewedBy: 'auto',
            reviewNote: autoReviewNote,
          },
          created_at: nowIso,
          expires_at: '2099-12-31T00:00:00.000Z',
        })
        .select()
        .single();

      if (!fbRes.error && fbRes.data) {
        invalidateBootstrapCache();
        res.status(201).json({
          request: mapFallbackEditRow(fbRes.data),
          member: updatedMemberMapped,
          autoApproved: true,
        });
        return;
      }
    }

    invalidateBootstrapCache();
    res.status(201).json({
      request: {
        id,
        memberId: liveMember.id,
        memberNo: liveMember.member_no,
        memberName: liveMember.name,
        reason: reason || undefined,
        status: 'approved',
        beforeData,
        proposedData,
        createdAt: nowIso,
        reviewedAt: nowIso,
        reviewedBy: 'auto',
        reviewNote: autoReviewNote,
      },
      member: updatedMemberMapped,
      autoApproved: true,
    });
  },
);

app.get('/api/admin/member-edit-requests', requireSupabase, requireStaff, async (_req, res) => {
  const [primaryRes, fallbackRes] = await Promise.all([
    supabase!
      .from('member_edit_requests')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200),
    supabase!
      .from('moderator_activities')
      .select('*')
      .eq('entity_type', 'member_edit_request')
      .order('created_at', { ascending: false })
      .limit(200),
  ]);

  const list: any[] = [];
  if (!primaryRes.error && Array.isArray(primaryRes.data)) {
    list.push(...primaryRes.data.map(mapPrimaryEditRow));
  }
  if (!fallbackRes.error && Array.isArray(fallbackRes.data)) {
    const existingIds = new Set(list.map((x) => x.id));
    for (const row of fallbackRes.data) {
      if (!existingIds.has(row.id)) list.push(mapFallbackEditRow(row));
    }
  }
  list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  res.json({ requests: list });
});

app.post(
  '/api/admin/member-edit-requests/bulk-approve',
  requireSupabase,
  requireStaff,
  async (req, res) => {
    const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const ids = Array.from(
      new Set(
        rawIds
          .map((v: unknown) => cleanText(v, 80))
          .filter((v: string): v is string => v.length > 0),
      ),
    ).slice(0, 100);
    if (ids.length === 0) {
      res.status(400).json({ error: 'অনুমোদনের জন্য অন্তত একটি আবেদন নির্বাচন করুন' });
      return;
    }
    const adminUsername = res.locals.adminUser as string;
    const reviewNote = cleanText(req.body?.reviewNote, 300) || null;
    const nowIso = new Date().toISOString();
    let approved = 0;
    let skipped = 0;

    for (const id of ids) {
      const { data: primaryRow, error: pErr } = await supabase!
        .from('member_edit_requests')
        .select('*')
        .eq('id', id)
        .maybeSingle();

      let source: 'primary' | 'fallback' | null = null;
      let memberId = '';
      let status = '';
      let proposedData: Record<string, any> = {};
      let fallbackRow: Record<string, any> | null = null;

      if (!pErr && primaryRow) {
        source = 'primary';
        memberId = primaryRow.member_id;
        status = primaryRow.status;
        proposedData = primaryRow.proposed_data || {};
      } else {
        const { data: fbRow } = await supabase!
          .from('moderator_activities')
          .select('*')
          .eq('id', id)
          .eq('entity_type', 'member_edit_request')
          .maybeSingle();
        if (fbRow) {
          source = 'fallback';
          fallbackRow = fbRow;
          memberId = fbRow.entity_id;
          status = fbRow.after_data?.status || 'pending';
          proposedData = fbRow.after_data?.proposedData || {};
        }
      }

      if (!source || status !== 'pending') {
        skipped += 1;
        continue;
      }

      const memberUpdates: Record<string, any> = {};
      if (proposedData.name !== undefined) memberUpdates.name = proposedData.name;
      if (proposedData.age !== undefined) memberUpdates.age = Number(proposedData.age);
      if (proposedData.profession !== undefined) memberUpdates.profession = proposedData.profession;
      if (proposedData.area !== undefined) memberUpdates.area = proposedData.area;
      if (proposedData.bloodGroup !== undefined)
        memberUpdates.blood_group = proposedData.bloodGroup || null;
      if (proposedData.education !== undefined) memberUpdates.education = proposedData.education || null;
      if (proposedData.phone !== undefined) memberUpdates.phone = proposedData.phone || null;
      if (proposedData.email !== undefined) memberUpdates.email = proposedData.email || null;
      if (proposedData.hobbies !== undefined) memberUpdates.hobbies = proposedData.hobbies || null;
      if (proposedData.about !== undefined) memberUpdates.about = proposedData.about || null;
      if (proposedData.photoVisible !== undefined) memberUpdates.photo_visible = true;
      if (proposedData.photoUrl !== undefined) memberUpdates.photo_url = proposedData.photoUrl || null;

      if (proposedData.bloodGroup !== undefined) {
        await saveMemberBloodGroupExtra(memberId, proposedData.bloodGroup || null);
      }

      if (Object.keys(memberUpdates).length > 0) {
        let { error: updMemErr } = await supabase!
          .from('members')
          .update(memberUpdates)
          .eq('id', memberId);
        if (updMemErr && isMissingSchemaError(updMemErr) && 'blood_group' in memberUpdates) {
          const { blood_group: _ignore, ...fallbackUpdates } = memberUpdates;
          if (Object.keys(fallbackUpdates).length > 0) {
            const retry = await supabase!.from('members').update(fallbackUpdates).eq('id', memberId);
            updMemErr = retry.error;
          } else {
            updMemErr = null;
          }
        }
        if (updMemErr) {
          skipped += 1;
          continue;
        }
      }

      if (source === 'primary') {
        await supabase!
          .from('member_edit_requests')
          .update({
            status: 'approved',
            reviewed_at: nowIso,
            reviewed_by: adminUsername,
            review_note: reviewNote,
          })
          .eq('id', id);
      } else if (fallbackRow) {
        await supabase!
          .from('moderator_activities')
          .update({
            after_data: {
              ...(fallbackRow.after_data || {}),
              status: 'approved',
              reviewedAt: nowIso,
              reviewedBy: adminUsername,
              reviewNote,
            },
          })
          .eq('id', id);
      }
      approved += 1;
    }

    if (approved > 0) {
      invalidateBootstrapCache({ mediaChanged: true });
    }
    res.json({ ok: true, approved, skipped });
  },
);

app.post(
  '/api/admin/member-edit-requests/bulk-delete',
  requireSupabase,
  requireStaff,
  async (req, res) => {
    const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const ids = Array.from(
      new Set(
        rawIds
          .map((v: unknown) => cleanText(v, 80))
          .filter((v: string): v is string => v.length > 0),
      ),
    ).slice(0, 200);
    if (ids.length === 0) {
      res.status(400).json({ error: 'মুছে ফেলার জন্য অন্তত একটি আবেদন নির্বাচন করুন' });
      return;
    }

    let deleted = 0;
    for (let i = 0; i < ids.length; i += 50) {
      const chunk = ids.slice(i, i + 50);
      const { error: pErr } = await supabase!
        .from('member_edit_requests')
        .delete()
        .in('id', chunk);
      if (!pErr) {
        deleted += chunk.length;
      }
      await supabase!
        .from('moderator_activities')
        .delete()
        .eq('entity_type', 'member_edit_request')
        .in('id', chunk);
    }

    res.json({ ok: true, deleted });
  },
);

app.delete(
  '/api/admin/member-edit-requests/:id',
  requireSupabase,
  requireStaff,
  async (req, res) => {
    const id = cleanText(req.params.id, 80);
    if (!id) {
      res.status(400).json({ error: 'সঠিক আবেদন আইডি দিন' });
      return;
    }
    await Promise.all([
      supabase!.from('member_edit_requests').delete().eq('id', id),
      supabase!
        .from('moderator_activities')
        .delete()
        .eq('entity_type', 'member_edit_request')
        .eq('id', id),
    ]);
    res.json({ ok: true });
  },
);

app.post(
  '/api/admin/member-edit-requests/:id/approve',
  requireSupabase,
  requireStaff,
  async (req, res) => {
    const id = cleanText(req.params.id, 80);
    const adminUsername = res.locals.adminUser as string;
    const reviewNote = cleanText(req.body?.reviewNote, 300) || null;
    const nowIso = new Date().toISOString();

    const { data: primaryRow, error: pErr } = await supabase!
      .from('member_edit_requests')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    let source: 'primary' | 'fallback' | null = null;
    let memberId = '';
    let status = '';
    let proposedData: Record<string, any> = {};
    let fallbackRow: Record<string, any> | null = null;

    if (!pErr && primaryRow) {
      source = 'primary';
      memberId = primaryRow.member_id;
      status = primaryRow.status;
      proposedData = primaryRow.proposed_data || {};
    } else {
      const { data: fbRow } = await supabase!
        .from('moderator_activities')
        .select('*')
        .eq('id', id)
        .eq('entity_type', 'member_edit_request')
        .maybeSingle();
      if (fbRow) {
        source = 'fallback';
        fallbackRow = fbRow;
        memberId = fbRow.entity_id;
        status = fbRow.after_data?.status || 'pending';
        proposedData = fbRow.after_data?.proposedData || {};
      }
    }

    if (!source) {
      res.status(404).json({ error: 'সংশোধন আবেদনটি পাওয়া যায়নি' });
      return;
    }
    if (status !== 'pending') {
      res.status(409).json({ error: 'এই আবেদনটি ইতিমধ্যে পর্যালোচনা করা হয়েছে' });
      return;
    }

    const memberUpdates: Record<string, any> = {};
    if (proposedData.name !== undefined) memberUpdates.name = proposedData.name;
    if (proposedData.age !== undefined) memberUpdates.age = Number(proposedData.age);
    if (proposedData.profession !== undefined) memberUpdates.profession = proposedData.profession;
    if (proposedData.area !== undefined) memberUpdates.area = proposedData.area;
    if (proposedData.bloodGroup !== undefined)
      memberUpdates.blood_group = proposedData.bloodGroup || null;
    if (proposedData.education !== undefined) memberUpdates.education = proposedData.education || null;
    if (proposedData.phone !== undefined) memberUpdates.phone = proposedData.phone || null;
    if (proposedData.email !== undefined) memberUpdates.email = proposedData.email || null;
    if (proposedData.hobbies !== undefined) memberUpdates.hobbies = proposedData.hobbies || null;
    if (proposedData.about !== undefined) memberUpdates.about = proposedData.about || null;
    if (proposedData.photoVisible !== undefined) memberUpdates.photo_visible = true;
    if (proposedData.photoUrl !== undefined) memberUpdates.photo_url = proposedData.photoUrl || null;

    if (proposedData.bloodGroup !== undefined) {
      await saveMemberBloodGroupExtra(memberId, proposedData.bloodGroup || null);
    }

    if (Object.keys(memberUpdates).length > 0) {
      const { data: beforeMember } = await supabase!
        .from('members')
        .select('*')
        .eq('id', memberId)
        .maybeSingle();
      let { data: afterMember, error: updMemErr } = await supabase!
        .from('members')
        .update(memberUpdates)
        .eq('id', memberId)
        .select('*')
        .maybeSingle();
      if (updMemErr && isMissingSchemaError(updMemErr) && 'blood_group' in memberUpdates) {
        const { blood_group: _ignore, ...fallbackUpdates } = memberUpdates;
        if (Object.keys(fallbackUpdates).length > 0) {
          const retry = await supabase!
            .from('members')
            .update(fallbackUpdates)
            .eq('id', memberId)
            .select('*')
            .maybeSingle();
          afterMember = retry.data;
          updMemErr = retry.error;
        } else {
          afterMember = beforeMember;
          updMemErr = null;
        }
      }
      if (updMemErr) {
        res.status(500).json({ error: 'সদস্যের তথ্য আপডেট করা যায়নি' });
        return;
      }
      if (beforeMember && afterMember) {
        await recordModeratorActivity(res, {
          action: 'update',
          entityType: 'member',
          entityId: memberId,
          summary: `সদস্য '${beforeMember.name}'-এর সংশোধন আবেদন অনুমোদন করেছেন`,
          beforeData: beforeMember,
          afterData: afterMember,
        });
      }
    }

    if (source === 'primary') {
      await supabase!
        .from('member_edit_requests')
        .update({
          status: 'approved',
          reviewed_at: nowIso,
          reviewed_by: adminUsername,
          review_note: reviewNote,
        })
        .eq('id', id);
    } else if (fallbackRow) {
      await supabase!
        .from('moderator_activities')
        .update({
          after_data: {
            ...(fallbackRow.after_data || {}),
            status: 'approved',
            reviewedAt: nowIso,
            reviewedBy: adminUsername,
            reviewNote,
          },
        })
        .eq('id', id);
    }

    invalidateBootstrapCache();
    res.json({ ok: true });
  },
);

app.post(
  '/api/admin/member-edit-requests/:id/reject',
  requireSupabase,
  requireStaff,
  async (req, res) => {
    const id = cleanText(req.params.id, 80);
    const adminUsername = res.locals.adminUser as string;
    const reviewNote = cleanText(req.body?.reviewNote, 300) || null;
    const nowIso = new Date().toISOString();

    const { data: primaryRow, error: pErr } = await supabase!
      .from('member_edit_requests')
      .select('id, status')
      .eq('id', id)
      .maybeSingle();

    if (!pErr && primaryRow) {
      if (primaryRow.status !== 'pending') {
        res.status(409).json({ error: 'এই আবেদনটি ইতিমধ্যে পর্যালোচনা করা হয়েছে' });
        return;
      }
      await supabase!
        .from('member_edit_requests')
        .update({
          status: 'rejected',
          reviewed_at: nowIso,
          reviewed_by: adminUsername,
          review_note: reviewNote,
        })
        .eq('id', id);
      res.json({ ok: true });
      return;
    }

    const { data: fbRow } = await supabase!
      .from('moderator_activities')
      .select('id, after_data')
      .eq('id', id)
      .eq('entity_type', 'member_edit_request')
      .maybeSingle();
    if (!fbRow) {
      res.status(404).json({ error: 'সংশোধন আবেদনটি পাওয়া যায়নি' });
      return;
    }
    if ((fbRow.after_data?.status || 'pending') !== 'pending') {
      res.status(409).json({ error: 'এই আবেদনটি ইতিমধ্যে পর্যালোচনা করা হয়েছে' });
      return;
    }
    await supabase!
      .from('moderator_activities')
      .update({
        after_data: {
          ...(fbRow.after_data || {}),
          status: 'rejected',
          reviewedAt: nowIso,
          reviewedBy: adminUsername,
          reviewNote,
        },
      })
      .eq('id', id);
    res.json({ ok: true });
  },
);

app.post(
  '/api/admin/member-edit-requests/:id/revert',
  requireSupabase,
  requireStaff,
  async (req, res) => {
    const id = cleanText(req.params.id, 80);
    const adminUsername = res.locals.adminUser as string;
    const reviewNote =
      cleanText(req.body?.reviewNote, 300) || 'এডমিন কর্তৃক পূর্বাবস্থায় ফিরিয়ে নেওয়া হয়েছে';
    const nowIso = new Date().toISOString();

    const { data: primaryRow, error: pErr } = await supabase!
      .from('member_edit_requests')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    let source: 'primary' | 'fallback' | null = null;
    let memberId = '';
    let status = '';
    let beforeData: Record<string, any> = {};
    let proposedData: Record<string, any> = {};
    let fallbackRow: Record<string, any> | null = null;

    if (!pErr && primaryRow) {
      source = 'primary';
      memberId = primaryRow.member_id;
      status = primaryRow.status;
      beforeData = primaryRow.before_data || {};
      proposedData = primaryRow.proposed_data || {};
    } else {
      const { data: fbRow } = await supabase!
        .from('moderator_activities')
        .select('*')
        .eq('id', id)
        .eq('entity_type', 'member_edit_request')
        .maybeSingle();
      if (fbRow) {
        source = 'fallback';
        fallbackRow = fbRow;
        memberId = fbRow.entity_id;
        status = fbRow.after_data?.status || 'pending';
        beforeData = fbRow.before_data || {};
        proposedData = fbRow.after_data?.proposedData || {};
      }
    }

    if (!source) {
      res.status(404).json({ error: 'সংশোধন রেকর্ডটি পাওয়া যায়নি' });
      return;
    }
    if (status !== 'approved') {
      res.status(409).json({ error: 'এই সংশোধনটি ইতিমধ্যে পূর্বাবস্থায় ফেরানো হয়েছে বা কার্যকর নয়' });
      return;
    }

    const revertUpdates: Record<string, any> = {};
    if (proposedData.name !== undefined && beforeData.name !== undefined) {
      revertUpdates.name = beforeData.name;
    }
    if (proposedData.age !== undefined && beforeData.age !== undefined) {
      revertUpdates.age = Number(beforeData.age);
    }
    if (proposedData.profession !== undefined && beforeData.profession !== undefined) {
      revertUpdates.profession = beforeData.profession;
    }
    if (proposedData.area !== undefined && beforeData.area !== undefined) {
      revertUpdates.area = beforeData.area;
    }
    if (proposedData.bloodGroup !== undefined) {
      const prevBg = beforeData.bloodGroup || null;
      revertUpdates.blood_group = prevBg;
      await saveMemberBloodGroupExtra(memberId, prevBg);
    }
    if (proposedData.education !== undefined) {
      revertUpdates.education = beforeData.education || null;
    }
    if (proposedData.phone !== undefined) {
      revertUpdates.phone = beforeData.phone || null;
    }
    if (proposedData.email !== undefined) {
      revertUpdates.email = beforeData.email || null;
    }
    if (proposedData.hobbies !== undefined) {
      revertUpdates.hobbies = beforeData.hobbies || null;
    }
    if (proposedData.about !== undefined) {
      revertUpdates.about = beforeData.about || null;
    }
    if (proposedData.photoVisible !== undefined) {
      revertUpdates.photo_visible = true;
    }
    if (proposedData.photoUrl !== undefined) {
      const prevPhoto = beforeData.photoUrl;
      if (!prevPhoto) {
        revertUpdates.photo_url = null;
      } else if (typeof prevPhoto === 'string' && !prevPhoto.trim().startsWith('/api/media/')) {
        revertUpdates.photo_url = prevPhoto;
      }
    }

    if (Object.keys(revertUpdates).length > 0) {
      const { data: beforeMember } = await supabase!
        .from('members')
        .select('*')
        .eq('id', memberId)
        .maybeSingle();
      let { data: afterMember, error: updMemErr } = await supabase!
        .from('members')
        .update(revertUpdates)
        .eq('id', memberId)
        .select('*')
        .maybeSingle();
      if (updMemErr && isMissingSchemaError(updMemErr) && 'blood_group' in revertUpdates) {
        const { blood_group: _ignore, ...fallbackUpdates } = revertUpdates;
        if (Object.keys(fallbackUpdates).length > 0) {
          const retry = await supabase!
            .from('members')
            .update(fallbackUpdates)
            .eq('id', memberId)
            .select('*')
            .maybeSingle();
          afterMember = retry.data;
          updMemErr = retry.error;
        } else {
          afterMember = beforeMember;
          updMemErr = null;
        }
      }
      if (updMemErr) {
        res.status(500).json({ error: 'সদস্যের তথ্য পূর্বাবস্থায় ফেরানো যায়নি' });
        return;
      }
      if (beforeMember && afterMember) {
        await recordModeratorActivity(res, {
          action: 'update',
          entityType: 'member',
          entityId: memberId,
          summary: `সদস্য '${beforeMember.name}'-এর স্বয়ংক্রিয় তথ্য সংশোধন পূর্বাবস্থায় ফিরিয়ে নিয়েছেন`,
          beforeData: beforeMember,
          afterData: afterMember,
        });
      }
    }

    if (source === 'primary') {
      await supabase!
        .from('member_edit_requests')
        .update({
          status: 'rejected',
          reviewed_at: nowIso,
          reviewed_by: adminUsername,
          review_note: reviewNote,
        })
        .eq('id', id);
    } else if (fallbackRow) {
      await supabase!
        .from('moderator_activities')
        .update({
          after_data: {
            ...(fallbackRow.after_data || {}),
            status: 'rejected',
            reviewedAt: nowIso,
            reviewedBy: adminUsername,
            reviewNote,
          },
        })
        .eq('id', id);
    }

    invalidateBootstrapCache();
    res.json({ ok: true });
  },
);

// ============================================================================
// Web Push Notifications (Website Browser + Installed PWA)
// ============================================================================

const VAPID_SUBJECT = (process.env.VAPID_SUBJECT || '').trim() || 'mailto:contact@cirokumar.org';
let cachedVapidKeys: { publicKey: string; privateKey: string } | null = null;

async function getOrCreateVapidKeys(): Promise<{ publicKey: string; privateKey: string } | null> {
  const envPub = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPriv = (process.env.VAPID_PRIVATE_KEY || '').trim();
  if (envPub && envPriv) {
    return { publicKey: envPub, privateKey: envPriv };
  }
  if (cachedVapidKeys) return cachedVapidKeys;
  if (!supabase) return null;

  try {
    const { data, error } = await supabase
      .from('push_config')
      .select('public_key, private_key')
      .eq('id', 1)
      .maybeSingle();

    if (!error && data?.public_key && data?.private_key) {
      cachedVapidKeys = { publicKey: data.public_key, privateKey: data.private_key };
      return cachedVapidKeys;
    }

    if (error && isMissingSchemaError(error)) {
      const { data: fbRow } = await supabase
        .from('moderator_activities')
        .select('after_data')
        .eq('id', 'sys_push_vapid_v1')
        .maybeSingle();
      const fbData = fbRow?.after_data as { publicKey?: string; privateKey?: string } | undefined;
      if (fbData?.publicKey && fbData?.privateKey) {
        cachedVapidKeys = { publicKey: fbData.publicKey, privateKey: fbData.privateKey };
        return cachedVapidKeys;
      }

      const generated = webPush.generateVAPIDKeys();
      await supabase.from('moderator_activities').upsert({
        id: 'sys_push_vapid_v1',
        actor_username: 'system',
        action: 'create',
        entity_type: 'push_config',
        entity_id: 'vapid',
        summary: 'Push VAPID Config',
        after_data: generated,
        expires_at: new Date(Date.now() + 1000 * 60 * 60 * 24 * 3650).toISOString(),
      });
      cachedVapidKeys = generated;
      return cachedVapidKeys;
    }

    const generated = webPush.generateVAPIDKeys();
    await supabase.from('push_config').upsert({
      id: 1,
      public_key: generated.publicKey,
      private_key: generated.privateKey,
    });
    cachedVapidKeys = generated;
    return cachedVapidKeys;
  } catch (err) {
    console.error('VAPID key init error:', err);
    return null;
  }
}

interface StoredPushSub {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  clientMode: 'browser' | 'pwa';
  source: 'primary' | 'fallback';
}

function isValidPushEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && Boolean(u.hostname);
  } catch {
    return false;
  }
}

async function listPushSubscriptions(): Promise<{
  subs: StoredPushSub[];
  tableReady: boolean;
}> {
  if (!supabase) return { subs: [], tableReady: false };
  const { data, error } = await supabase
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth, client_mode')
    .order('created_at', { ascending: false })
    .limit(2000);

  if (!error) {
    return {
      tableReady: true,
      subs: (data || []).map((r: any) => ({
        id: r.id,
        endpoint: r.endpoint,
        p256dh: r.p256dh,
        auth: r.auth,
        clientMode: r.client_mode === 'pwa' ? 'pwa' : 'browser',
        source: 'primary' as const,
      })),
    };
  }

  if (isMissingSchemaError(error)) {
    const { data: fbRows } = await supabase
      .from('moderator_activities')
      .select('id, after_data')
      .eq('entity_type', 'push_subscription')
      .order('created_at', { ascending: false })
      .limit(2000);

    return {
      tableReady: false,
      subs: (fbRows || [])
        .map((r: any): StoredPushSub | null => {
          const d = r.after_data || {};
          if (!d.endpoint || !d.p256dh || !d.auth) return null;
          return {
            id: String(r.id),
            endpoint: String(d.endpoint),
            p256dh: String(d.p256dh),
            auth: String(d.auth),
            clientMode: d.clientMode === 'pwa' ? 'pwa' : 'browser',
            source: 'fallback',
          };
        })
        .filter((x): x is StoredPushSub => x !== null),
    };
  }

  return { subs: [], tableReady: false };
}

async function sendPushToAllSubscribers(payload: {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}): Promise<{ sent: number; failed: number; removed: number }> {
  if (!supabase) return { sent: 0, failed: 0, removed: 0 };
  try {
    const [keys, { subs }] = await Promise.all([
      getOrCreateVapidKeys(),
      listPushSubscriptions(),
    ]);
    if (!keys || subs.length === 0) return { sent: 0, failed: 0, removed: 0 };

    webPush.setVapidDetails(VAPID_SUBJECT, keys.publicKey, keys.privateKey);
    const jsonPayload = JSON.stringify({
      title: payload.title,
      body: payload.body,
      url: payload.url || '/notifications',
      tag: payload.tag || 'cksb-notif',
    });

    let sent = 0;
    let failed = 0;
    const stalePrimaryIds: string[] = [];
    const staleFallbackIds: string[] = [];

    const dispatchPromise = (async () => {
      const BATCH_SIZE = 20;
      for (let i = 0; i < subs.length; i += BATCH_SIZE) {
        const batch = subs.slice(i, i + BATCH_SIZE);
        await Promise.all(
          batch.map(async (sub) => {
            try {
              await webPush.sendNotification(
                {
                  endpoint: sub.endpoint,
                  keys: { p256dh: sub.p256dh, auth: sub.auth },
                },
                jsonPayload,
                { TTL: 60 * 60 * 24 },
              );
              sent += 1;
            } catch (err: any) {
              failed += 1;
              const code = Number(err?.statusCode);
              if (code === 404 || code === 410) {
                if (sub.source === 'primary') stalePrimaryIds.push(sub.id);
                else staleFallbackIds.push(sub.id);
              }
            }
          }),
        );
      }

      if (stalePrimaryIds.length > 0) {
        await supabase!.from('push_subscriptions').delete().in('id', stalePrimaryIds);
      }
      if (staleFallbackIds.length > 0) {
        await supabase!.from('moderator_activities').delete().in('id', staleFallbackIds);
      }
    })();

    await Promise.race([
      dispatchPromise,
      new Promise<void>((resolve) => setTimeout(resolve, 4500)),
    ]);

    return {
      sent,
      failed,
      removed: stalePrimaryIds.length + staleFallbackIds.length,
    };
  } catch (err) {
    console.error('Push dispatch error:', err);
    return { sent: 0, failed: 0, removed: 0 };
  }
}

app.get('/api/push/public-key', requireSupabase, async (_req, res) => {
  const keys = await getOrCreateVapidKeys();
  if (!keys) {
    res.status(503).json({ error: 'পুশ সেবা প্রস্তুত নয়' });
    return;
  }
  res.json({ publicKey: keys.publicKey });
});

app.post(
  '/api/push/subscribe',
  requireSupabase,
  rateLimit('push_sub', 20, 60_000),
  async (req, res) => {
    const b = req.body || {};
    const endpoint = typeof b.endpoint === 'string' ? b.endpoint.trim() : '';
    const p256dh = typeof b.keys?.p256dh === 'string' ? b.keys.p256dh.trim() : '';
    const auth = typeof b.keys?.auth === 'string' ? b.keys.auth.trim() : '';
    const clientMode: 'browser' | 'pwa' = b.clientMode === 'pwa' ? 'pwa' : 'browser';

    if (!endpoint || !p256dh || !auth || !isValidPushEndpoint(endpoint) || endpoint.length > 1200) {
      res.status(400).json({ error: 'অবৈধ পুশ সাবস্ক্রিপশন তথ্য' });
      return;
    }

    const id = `psub_${crypto.createHash('sha256').update(endpoint).digest('hex').slice(0, 24)}`;
    const userAgent = cleanText(req.headers['user-agent'], 220) || null;
    const nowIso = new Date().toISOString();

    const { error } = await supabase!.from('push_subscriptions').upsert({
      id,
      endpoint,
      p256dh,
      auth,
      user_agent: userAgent,
      client_mode: clientMode,
      last_used_at: nowIso,
    });

    if (error && isMissingSchemaError(error)) {
      const { error: fbErr } = await supabase!.from('moderator_activities').upsert({
        id,
        actor_username: clientMode,
        action: 'create',
        entity_type: 'push_subscription',
        entity_id: id,
        summary: 'Push Subscription',
        after_data: { endpoint, p256dh, auth, clientMode, userAgent, updatedAt: nowIso },
        expires_at: new Date(Date.now() + 1000 * 60 * 60 * 24 * 3650).toISOString(),
      });
      if (fbErr) {
        res.status(500).json({ error: 'নোটিফিকেশন সাবস্ক্রিপশন সংরক্ষণ করা যায়নি' });
        return;
      }
      res.json({ ok: true, id });
      return;
    }

    if (error) {
      res.status(500).json({ error: 'নোটিফিকেশন সাবস্ক্রিপশন সংরক্ষণ করা যায়নি' });
      return;
    }

    res.json({ ok: true, id });
  },
);

app.post(
  '/api/push/unsubscribe',
  requireSupabase,
  rateLimit('push_sub', 20, 60_000),
  async (req, res) => {
    const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';
    if (!endpoint) {
      res.status(400).json({ error: 'অবৈধ অনুরোধ' });
      return;
    }
    const id = `psub_${crypto.createHash('sha256').update(endpoint).digest('hex').slice(0, 24)}`;
    try {
      await supabase!.from('push_subscriptions').delete().eq('id', id);
    } catch {
      // table may not exist yet
    }
    try {
      await supabase!.from('moderator_activities').delete().eq('id', id);
    } catch {
      // ignore
    }
    res.json({ ok: true });
  },
);

app.get('/api/push/stats', requireSupabase, requireStaff, async (_req, res) => {
  const { subs, tableReady } = await listPushSubscriptions();
  let pwaCount = 0;
  let browserCount = 0;
  for (const s of subs) {
    if (s.clientMode === 'pwa') pwaCount += 1;
    else browserCount += 1;
  }
  res.json({
    total: subs.length,
    pwaCount,
    browserCount,
    tableReady,
  });
});

app.post('/api/push/test', requireSupabase, requireStaff, async (req, res) => {
  const title = cleanText(req.body?.title, 140) || 'চিরকুমার সংঘ বাংলাদেশ';
  const body =
    cleanText(req.body?.body, 300) ||
    'ওয়েবসাইট এবং অ্যাপ পুশ নোটিফিকেশন সঠিকভাবে কাজ করছে!';
  const result = await sendPushToAllSubscribers({
    title,
    body,
    url: '/notifications',
    tag: `cksb-test-${Date.now()}`,
  });
  res.json({ ok: true, ...result });
});

// ============================================================================
// Polls & Member Voting ("ভোট ও মতামত")
// ============================================================================

async function fetchFreshPollsWithVotes(): Promise<{ polls: any[]; schemaPending: boolean }> {
  if (!supabase) return { polls: [], schemaPending: false };
  if (pollsInFlight) return pollsInFlight;
  const startEpoch = cacheEpoch;
  pollsInFlight = (async () => {
    try {
      const pollsRes = await supabase
        .from('polls')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(50);
      const pollIds = Array.isArray(pollsRes.data)
        ? pollsRes.data.map((r: any) => String(r?.id || '')).filter(Boolean)
        : [];
      const votesRes =
        !pollsRes.error && pollIds.length > 0
          ? await supabase
              .from('poll_votes')
              .select('id, poll_id, member_id, member_no, member_name, member_area, option_id, comment, created_at')
              .in('poll_id', pollIds)
              .order('created_at', { ascending: false })
              .limit(1500)
          : { data: [], error: pollsRes.error || null };

  let pollRows: Record<string, any>[] = [];
  let voteRows: Record<string, any>[] = [];
  let schemaPending = false;

  if (!pollsRes.error && !votesRes.error) {
    pollRows = (pollsRes.data || []).map((r: any) => ({
      id: r.id,
      question: r.question,
      description: r.description || undefined,
      options: Array.isArray(r.options) ? r.options : [],
      status: r.status === 'closed' ? 'closed' : 'active',
      closesAt: r.closes_at || undefined,
      createdBy: r.created_by || undefined,
      createdAt: r.created_at,
    }));
    voteRows = (votesRes.data || []).map((v: any) => ({
      id: v.id,
      pollId: v.poll_id,
      memberId: v.member_id,
      memberNo: v.member_no,
      memberName: v.member_name,
      memberArea: v.member_area || undefined,
      optionId: v.option_id,
      comment: v.comment || undefined,
      createdAt: v.created_at,
    }));
  } else if (
    isMissingSchemaError(pollsRes.error) ||
    isMissingSchemaError(votesRes.error)
  ) {
    schemaPending = true;
    const [fbPolls, fbVotes] = await Promise.all([
      supabase
        .from('moderator_activities')
        .select('*')
        .eq('entity_type', 'poll_record')
        .order('created_at', { ascending: false })
        .limit(100),
      supabase
        .from('moderator_activities')
        .select('*')
        .eq('entity_type', 'poll_vote_record')
        .order('created_at', { ascending: false })
        .limit(5000),
    ]);
    pollRows = (fbPolls.data || [])
      .map((r: any) => {
        const d = r.after_data || {};
        if (!d.question) return null;
        return {
          id: r.id,
          question: String(d.question),
          description: d.description ? String(d.description) : undefined,
          options: Array.isArray(d.options) ? d.options : [],
          status: d.status === 'closed' ? 'closed' : 'active',
          closesAt: d.closesAt ? String(d.closesAt) : undefined,
          createdBy: r.actor_username || undefined,
          createdAt: r.created_at,
        };
      })
      .filter(Boolean) as Record<string, any>[];

    voteRows = (fbVotes.data || [])
      .map((r: any) => {
        const d = r.after_data || {};
        if (!d.pollId || !d.optionId) return null;
        return {
          id: r.id,
          pollId: String(d.pollId),
          memberId: String(d.memberId || ''),
          memberNo: String(d.memberNo || ''),
          memberName: String(d.memberName || ''),
          memberArea: d.memberArea ? String(d.memberArea) : undefined,
          optionId: String(d.optionId),
          comment: d.comment ? String(d.comment) : undefined,
          createdAt: r.created_at,
        };
      })
      .filter(Boolean) as Record<string, any>[];
  }

  const votesByPoll = new Map<string, Record<string, any>[]>();
  for (const v of voteRows) {
    const arr = votesByPoll.get(v.pollId) || [];
    arr.push(v);
    votesByPoll.set(v.pollId, arr);
  }

  const today = todayIso();
  const polls = pollRows.map((p) => {
    const pVotes = votesByPoll.get(p.id) || [];
    const counts = new Map<string, number>();
    const optionTextById = new Map<string, string>();
    for (const opt of p.options) {
      if (opt?.id) {
        counts.set(String(opt.id), 0);
        optionTextById.set(String(opt.id), String(opt.text || ''));
      }
    }
    for (const v of pVotes) {
      if (counts.has(v.optionId)) {
        counts.set(v.optionId, (counts.get(v.optionId) || 0) + 1);
      }
    }
    const isExpired = Boolean(p.closesAt && p.closesAt < today);
    const effectiveStatus = p.status === 'closed' || isExpired ? 'closed' : 'active';
    const comments = pVotes
      .filter((v) => typeof v.comment === 'string' && v.comment.trim().length > 0)
      .slice(0, 40)
      .map((v) => ({
        id: v.id,
        memberName: v.memberName,
        memberNo: v.memberNo,
        memberArea: v.memberArea,
        optionText: optionTextById.get(v.optionId) || '',
        comment: v.comment.trim(),
        createdAt: v.createdAt,
      }));

    return {
      id: p.id,
      question: p.question,
      description: p.description,
      status: effectiveStatus,
      closesAt: p.closesAt,
      createdBy: p.createdBy,
      createdAt: p.createdAt,
      totalVotes: pVotes.length,
      options: p.options.map((opt: any) => ({
        id: String(opt.id),
        text: String(opt.text || ''),
        votes: counts.get(String(opt.id)) || 0,
      })),
      comments,
    };
  });

  const result = { polls, schemaPending };
      if (cacheEpoch === startEpoch) {
        const now = Date.now();
        pollsCache = {
          data: result,
          freshUntil: now + POLLS_CACHE_TTL_MS,
          staleUntil: now + POLLS_STALE_TTL_MS,
        };
      }
      return result;
    } finally {
      pollsInFlight = null;
      pollsBgRefreshing = false;
    }
  })();
  return pollsInFlight;
}

async function loadAllPollsWithVotes(bypassCache = false): Promise<{ polls: any[]; schemaPending: boolean }> {
  if (!supabase) return { polls: [], schemaPending: false };
  const now = Date.now();
  if (!bypassCache && pollsCache && pollsCache.staleUntil > now) {
    if (pollsCache.freshUntil <= now && !pollsBgRefreshing && !pollsInFlight) {
      pollsBgRefreshing = true;
      void fetchFreshPollsWithVotes().catch(() => undefined);
    }
    return pollsCache.data;
  }
  return fetchFreshPollsWithVotes();
}

app.get('/api/polls', requireSupabase, async (_req, res) => {
  const result = await withQueryTimeout(
    loadAllPollsWithVotes(),
    IS_SERVERLESS ? 5_500 : 8_000,
    pollsCache?.data || { polls: [], schemaPending: false },
  );
  res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=1800');
  res.setHeader('CDN-Cache-Control', 'public, s-maxage=300, stale-while-revalidate=1800');
  res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=300, stale-while-revalidate=1800');
  res.json(result);
});

app.post('/api/polls', requireSupabase, requireStaff, async (req, res) => {
  const b = req.body || {};
  const question = cleanText(b.question, 260);
  const description = cleanText(b.description, 1000) || undefined;
  const closesAt = cleanText(b.closesAt, 20) || undefined;
  const rawOptions = Array.isArray(b.options) ? b.options : [];
  const options = rawOptions
    .map((o: any, idx: number) => ({
      id: `opt_${idx + 1}_${crypto.randomBytes(2).toString('hex')}`,
      text: cleanText(typeof o === 'string' ? o : o?.text, 140),
    }))
    .filter((o: { id: string; text: string }) => o.text.length > 0)
    .slice(0, 8);

  if (!question || options.length < 2) {
    res.status(400).json({ error: 'প্রশ্ন এবং কমপক্ষে ২টি অপশন দিন' });
    return;
  }

  const id = makeId('pol');
  const actor = (res.locals.adminUser as string) || 'admin';
  const nowIso = new Date().toISOString();

  const { error } = await supabase!.from('polls').insert({
    id,
    question,
    description: description || null,
    options,
    status: 'active',
    closes_at: closesAt || null,
    created_by: actor,
    created_at: nowIso,
  });

  if (error && isMissingSchemaError(error)) {
    const { error: fbErr } = await supabase!.from('moderator_activities').insert({
      id,
      actor_username: actor,
      action: 'create',
      entity_type: 'poll_record',
      entity_id: id,
      summary: question,
      after_data: {
        question,
        description,
        options,
        status: 'active',
        closesAt,
      },
      created_at: nowIso,
      expires_at: new Date(Date.now() + 1000 * 60 * 60 * 24 * 3650).toISOString(),
    });
    if (fbErr) {
      res.status(500).json({ error: 'পোল তৈরি করা যায়নি' });
      return;
    }
  } else if (error) {
    res.status(500).json({ error: 'পোল তৈরি করা যায়নি' });
    return;
  }

  const notifId = makeId('ntf');
  await supabase!.from('notifications').insert({
    id: notifId,
    title: 'নতুন ভোট ও মতামত শুরু হয়েছে',
    message: question,
    created_at: todayIso(),
    link: '/polls',
  });

  invalidateBootstrapCache({ mediaChanged: false });
  await sendPushToAllSubscribers({
    title: 'নতুন ভোট ও মতামত',
    body: question,
    url: '/polls',
    tag: `cksb-${notifId}`,
  });

  res.status(201).json({
    poll: {
      id,
      question,
      description,
      status: 'active',
      closesAt,
      createdBy: actor,
      createdAt: nowIso,
      totalVotes: 0,
      options: options.map((o: { id: string; text: string }) => ({ ...o, votes: 0 })),
      comments: [],
    },
  });
});

app.put('/api/polls/:id', requireSupabase, requireStaff, async (req, res) => {
  const id = cleanText(req.params.id, 80);
  const status = req.body?.status === 'closed' ? 'closed' : 'active';

  const { error } = await supabase!.from('polls').update({ status }).eq('id', id);
  if (error && isMissingSchemaError(error)) {
    const { data: fbRow } = await supabase!
      .from('moderator_activities')
      .select('after_data')
      .eq('id', id)
      .eq('entity_type', 'poll_record')
      .maybeSingle();
    if (!fbRow) {
      res.status(404).json({ error: 'পোল খুঁজে পাওয়া যায়নি' });
      return;
    }
    const { error: fbErr } = await supabase!
      .from('moderator_activities')
      .update({ after_data: { ...(fbRow.after_data || {}), status } })
      .eq('id', id);
    if (fbErr) {
      res.status(500).json({ error: 'পোল আপডেট করা যায়নি' });
      return;
    }
  } else if (error) {
    res.status(500).json({ error: 'পোল আপডেট করা যায়নি' });
    return;
  }

  invalidateBootstrapCache({ mediaChanged: false });
  res.json({ ok: true, status });
});

app.delete('/api/polls/:id', requireSupabase, requireStaff, async (req, res) => {
  const id = cleanText(req.params.id, 80);
  try {
    await supabase!.from('poll_votes').delete().eq('poll_id', id);
  } catch {
    // table may not exist yet
  }
  const { error } = await supabase!.from('polls').delete().eq('id', id);
  if (error && isMissingSchemaError(error)) {
    await supabase!.from('moderator_activities').delete().eq('entity_id', id).eq('entity_type', 'poll_vote_record');
    await supabase!.from('moderator_activities').delete().eq('id', id).eq('entity_type', 'poll_record');
  } else if (error) {
    res.status(500).json({ error: 'পোল মুছে ফেলা যায়নি' });
    return;
  }
  invalidateBootstrapCache({ mediaChanged: false });
  res.json({ ok: true });
});

app.post(
  '/api/polls/:id/vote',
  requireSupabase,
  rateLimit('poll_vote', 25, 60_000),
  async (req, res) => {
    const pollId = cleanText(req.params.id, 80);
    const optionId = cleanText(req.body?.optionId, 80);
    const rawMemberNo = cleanText(req.body?.memberNo, 40).toUpperCase();
    const comment = cleanText(req.body?.comment, 240);

    if (!optionId || !rawMemberNo) {
      res.status(400).json({ error: 'অনুগ্রহ করে একটি অপশন ও আপনার সদস্য নম্বর দিন' });
      return;
    }

    const normalizedMemberNo = /^\d+$/.test(rawMemberNo)
      ? `CKS-${rawMemberNo}`
      : rawMemberNo.startsWith('CKS-')
        ? rawMemberNo
        : rawMemberNo;

    const { data: member, error: memErr } = await supabase!
      .from('members')
      .select('id, member_no, name, area')
      .ilike('member_no', normalizedMemberNo)
      .maybeSingle();

    if (memErr || !member) {
      res.status(404).json({
        error: `“${normalizedMemberNo}” সদস্য নম্বরটি নিবন্ধিত তালিকায় পাওয়া যায়নি`,
      });
      return;
    }

    const { polls } = await loadAllPollsWithVotes();
    const targetPoll = polls.find((p) => p.id === pollId);
    if (!targetPoll) {
      res.status(404).json({ error: 'পোলটি খুঁজে পাওয়া যায়নি' });
      return;
    }
    if (targetPoll.status !== 'active') {
      res.status(400).json({ error: 'এই পোলটির ভোটগ্রহণ শেষ হয়েছে' });
      return;
    }
    if (!targetPoll.options.some((o: any) => o.id === optionId)) {
      res.status(400).json({ error: 'সঠিক অপশন নির্বাচন করুন' });
      return;
    }

    const voteId = makeId('pvt');
    const nowIso = new Date().toISOString();

    const { error: voteErr } = await supabase!.from('poll_votes').insert({
      id: voteId,
      poll_id: pollId,
      member_id: member.id,
      member_no: member.member_no,
      member_name: member.name,
      member_area: member.area,
      option_id: optionId,
      comment: comment || null,
      created_at: nowIso,
    });

    if (voteErr) {
      if (isMissingSchemaError(voteErr)) {
        const deterministicId = `pvt_${pollId}_${member.id}`;
        const { data: existingFb } = await supabase!
          .from('moderator_activities')
          .select('id')
          .eq('id', deterministicId)
          .maybeSingle();
        if (existingFb) {
          res.status(409).json({
            error: `${member.name} (${member.member_no}) — আপনি ইতিমধ্যে এই পোলে ভোট দিয়েছেন`,
          });
          return;
        }
        const { error: fbErr } = await supabase!.from('moderator_activities').insert({
          id: deterministicId,
          actor_username: member.member_no,
          action: 'create',
          entity_type: 'poll_vote_record',
          entity_id: pollId,
          summary: `${member.name} ভোট দিয়েছেন`,
          after_data: {
            pollId,
            memberId: member.id,
            memberNo: member.member_no,
            memberName: member.name,
            memberArea: member.area,
            optionId,
            comment: comment || undefined,
          },
          created_at: nowIso,
          expires_at: new Date(Date.now() + 1000 * 60 * 60 * 24 * 3650).toISOString(),
        });
        if (fbErr) {
          res.status(500).json({ error: 'ভোট সংরক্ষণ করা যায়নি' });
          return;
        }
      } else if (voteErr.code === '23505') {
        res.status(409).json({
          error: `${member.name} (${member.member_no}) — আপনি ইতিমধ্যে এই পোলে ভোট দিয়েছেন`,
        });
        return;
      } else {
        res.status(500).json({ error: 'ভোট সংরক্ষণ করা যায়নি' });
        return;
      }
    }

    invalidateBootstrapCache({ mediaChanged: false });
    const updated = await loadAllPollsWithVotes();
    const updatedPoll = updated.polls.find((p) => p.id === pollId);
    res.status(201).json({
      ok: true,
      memberName: member.name,
      memberNo: member.member_no,
      poll: updatedPoll,
    });
  },
);

// Admin: Chunked full database backup export (Super Admin ONLY — includes real raw photos & all profiles)
app.post('/api/admin/backup-export-chunk', requireSupabase, requireSuperAdmin, async (req, res) => {
  try {
    const section = cleanText(req.body?.section, 20);
    if (section === 'meta') {
      const [
        committeesRes,
        eventsRes,
        noticesRes,
        newsRes,
        paymentsRes,
        notifsRes,
        settingsRes,
        siteExtras,
      ] = await Promise.all([
        supabase!.from('committees').select('*').order('created_at', { ascending: true }).limit(200),
        supabase!.from('events').select('*').order('created_at', { ascending: false }).limit(200),
        supabase!.from('notices').select('*').order('created_at', { ascending: false }).limit(300),
        supabase!.from('news').select('*').order('published_at', { ascending: false }).limit(200),
        supabase!.from('payments').select('*').limit(100),
        supabase!.from('notifications').select('*').order('inserted_at', { ascending: false }).limit(30),
        supabase!.from('site_settings').select('*').eq('id', 1).maybeSingle(),
        loadSiteExtras(true),
      ]);

      res.json({
        ok: true,
        section: 'meta',
        committees: (committeesRes.data || []).map((c: Record<string, any>) => ({
          id: c.id,
          name: c.name,
          description: c.description || '',
          term: c.term || undefined,
          assignments: Array.isArray(c.assignments) ? c.assignments : [],
        })),
        events: (eventsRes.data || []).map((e: Record<string, any>) => {
          const media = decodeRowImages(e);
          return {
            id: e.id,
            title: e.title,
            description: e.description || '',
            date: e.date,
            time: e.time || '',
            location: e.location || '',
            imageUrl: media.imageUrl || undefined,
            images: media.images || undefined,
            pdfName: e.pdf_name || undefined,
            pdfDataUrl: e.pdf_data_url || undefined,
            rsvpCount: Number(e.rsvp_count) || 0,
          };
        }),
        notices: (noticesRes.data || []).map((n: Record<string, any>) => {
          const media = decodeRowImages(n);
          return {
            id: n.id,
            title: n.title,
            description: n.description || '',
            date: n.date,
            time: n.time || undefined,
            location: n.location || undefined,
            imageUrl: media.imageUrl || undefined,
            images: media.images || undefined,
            pdfName: n.pdf_name || undefined,
            pdfDataUrl: n.pdf_data_url || undefined,
          };
        }),
        news: (newsRes.data || []).map((n: Record<string, any>) => {
          const media = decodeRowImages(n);
          return {
            id: n.id,
            title: n.title,
            summary: n.summary || '',
            content: n.content || '',
            category: n.category || 'সংবাদ',
            author: n.author || '',
            imageUrl: media.imageUrl || undefined,
            images: media.images || undefined,
            publishedAt: n.published_at || todayIso(),
          };
        }),
        payments: (paymentsRes.data || []).map((p: Record<string, any>) => ({
          id: p.id,
          label: p.label,
          number: p.number,
          type: p.type,
          accentHex: p.accent_hex || '#1D4ED8',
        })),
        notifications: (notifsRes.data || []).map((n: Record<string, any>) => ({
          id: n.id,
          title: n.title,
          message: n.message,
          createdAt: n.created_at,
          link: n.link || undefined,
        })),
        settings: settingsRes.data
          ? {
              logoUrl: settingsRes.data.logo_url || undefined,
              heroImages: Array.isArray(settingsRes.data.hero_images)
                ? settingsRes.data.hero_images
                : [],
              appDownloadUrl: settingsRes.data.app_download_url || '',
              facebookUrl: settingsRes.data.facebook_url || '',
              designerCredit: settingsRes.data.designer_credit || '',
            }
          : null,
        siteExtras: siteExtras || null,
      });
      return;
    }

    if (section === 'members') {
      const rawOffset = Number(req.body?.offset);
      const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
      const rawBatch = Number(req.body?.batchSize);
      const batchSize = Number.isFinite(rawBatch) ? Math.min(30, Math.max(1, Math.floor(rawBatch))) : 15;

      const countPromise =
        offset === 0
          ? supabase!.from('members').select('id', { count: 'exact', head: true })
          : Promise.resolve({ count: null });

      const [rowsRes, countRes] = await Promise.all([
        supabase!
          .from('members')
          .select('*')
          .order('id', { ascending: true })
          .range(offset, offset + batchSize - 1),
        countPromise,
      ]);

      if (rowsRes.error) {
        res.status(500).json({ error: 'সদস্যদের তথ্য সংগ্রহ করা যায়নি' });
        return;
      }

      const list = Array.isArray(rowsRes.data) ? rowsRes.data : [];
      const rows = list.map((m: Record<string, any>) => ({
        id: m.id,
        memberNo: m.member_no,
        name: m.name,
        age: Number(m.age) || 24,
        profession: m.profession || 'অনির্ধারিত',
        area: m.area || 'ঢাকা',
        education: m.education || undefined,
        phone: m.phone || undefined,
        email: m.email || undefined,
        hobbies: m.hobbies || undefined,
        about: m.about || undefined,
        bloodGroup: m.blood_group || undefined,
        photoUrl: typeof m.photo_url === 'string' && m.photo_url.trim() ? m.photo_url : undefined,
        photoVisible: true,
        joinedAt: m.joined_at || todayIso(),
      }));

      res.json({
        ok: true,
        section: 'members',
        rows,
        totalHint: typeof countRes.count === 'number' ? countRes.count : 0,
        nextOffset: offset + list.length,
        done: list.length < batchSize,
      });
      return;
    }

    res.status(400).json({ error: 'সঠিক ব্যাকআপ সেকশন নির্বাচন করুন' });
  } catch (err) {
    console.error('Backup export chunk error:', err);
    res.status(500).json({ error: 'ব্যাকআপ তৈরি করতে সমস্যা হয়েছে' });
  }
});

// Admin: Bulk/Chunked import JSON backup into Supabase (Super Admin ONLY — supports full photos & safe merge)
app.post('/api/admin/import', requireSupabase, requireSuperAdmin, async (req, res) => {
  const b = req.body || {};
  const isChunkMode = b.mode === 'chunk';
  const mergeMode: 'append_keep_existing' | 'upsert' =
    b.mergeMode === 'upsert' ? 'upsert' : 'append_keep_existing';
  if (!isChunkMode && !Array.isArray(b.members)) {
    res.status(400).json({ error: 'সঠিক ব্যাকআপ ফাইল নয়' });
    return;
  }

  let insertedCount = 0;
  let skippedCount = 0;

  try {
    if (Array.isArray(b.members) && b.members.length > 0) {
      let existingIds = new Set<string>();
      let existingNamePhones = new Set<string>();
      if (mergeMode === 'append_keep_existing') {
        const incomingIds = b.members
          .slice(0, 2000)
          .map((m: any) => cleanText(m?.id, 80))
          .filter(Boolean);
        // Use PK-indexed .in('id', ...) instead of full-table scan per chunk to save 100x+ D1 reads
        if (incomingIds.length > 0) {
          for (let k = 0; k < incomingIds.length; k += 80) {
            const slice = incomingIds.slice(k, k + 80);
            const { data: exRows, error: exErr } = await supabase!
              .from('members')
              .select('id, name, phone')
              .in('id', slice);
            if (exErr && isD1QuotaError(exErr)) {
              res.status(503).json({
                quotaExceeded: true,
                error:
                  'Cloudflare D1 ফ্রি প্ল্যানের দৈনিক Row Read সীমা শেষ হয়ে গেছে। রাত ১২:০০ UTC-তে রিসেট হলে আবার চেষ্টা করুন।',
              });
              return;
            }
            if (Array.isArray(exRows)) {
              for (const r of exRows) {
                if (r?.id) existingIds.add(String(r.id));
                const nm = String(r?.name || '').trim().toLowerCase();
                const ph = String(r?.phone || '').replace(/\D+/g, '');
                if (nm && ph.length >= 6) {
                  existingNamePhones.add(`${nm}|${ph}`);
                }
              }
            }
          }
        }
      }

      const normalizedMembers: Array<Record<string, any>> = [];
      for (let i = 0; i < Math.min(b.members.length, 2000); i += 1) {
        const m = b.members[i] || {};
        const incomingId = cleanText(m.id, 80) || makeId(`imp${i}`);
        const incomingName = cleanText(m.name, 120) || 'নাম নেই';
        const incomingPhone = cleanText(m.phone, 40) || null;
        const phoneDigits = incomingPhone ? incomingPhone.replace(/\D+/g, '') : '';
        const namePhoneKey =
          phoneDigits.length >= 6 ? `${incomingName.trim().toLowerCase()}|${phoneDigits}` : '';

        if (mergeMode === 'append_keep_existing') {
          if (existingIds.has(incomingId) || (namePhoneKey && existingNamePhones.has(namePhoneKey))) {
            skippedCount += 1;
            continue;
          }
        }

        const rawPhoto =
          typeof m.photoUrl === 'string' && !m.photoUrl.trim().startsWith('/api/media/')
            ? isSafeImageDataOrUrl(m.photoUrl)
            : null;
        const photoUrl = rawPhoto
          ? await normalizeUploadedImageForStorage(rawPhoto, {
              maxDim: 960,
              quality: 76,
              maxBytes: STORAGE_IMAGE_TARGET_BYTES,
            })
          : null;
        const bloodGroup = cleanBloodGroup(m.bloodGroup);
        normalizedMembers.push({
          id: incomingId,
          member_no: cleanText(m.memberNo, 40) || `CKS-${200 + i}`,
          name: incomingName,
          age: Math.min(100, Math.max(16, Number(m.age) || 24)),
          profession: cleanText(m.profession, 120) || 'অনির্ধারিত',
          area: cleanText(m.area, 80) || 'ঢাকা',
          education: cleanText(m.education, 160) || null,
          phone: incomingPhone,
          email: cleanText(m.email, 160) || null,
          hobbies: cleanText(m.hobbies, 240) || null,
          about: cleanText(m.about, 1200) || null,
          ...(bloodGroup ? { blood_group: bloodGroup } : {}),
          photo_url: photoUrl,
          photo_visible: true,
          joined_at: cleanText(m.joinedAt, 20) || todayIso(),
        });
        existingIds.add(incomingId);
        if (namePhoneKey) existingNamePhones.add(namePhoneKey);
      }

      if (normalizedMembers.length > 0) {
        let { error } = await supabase!.from('members').upsert(normalizedMembers);
        if (error && isMissingSchemaError(error)) {
          const fallbackRows = normalizedMembers.map(({ blood_group: _bg, ...rest }) => rest);
          ({ error } = await supabase!.from('members').upsert(fallbackRows));
        }
        if (error) {
          if (isD1QuotaError(error)) {
            res.status(503).json({
              quotaExceeded: true,
              error:
                'Cloudflare D1 ফ্রি প্ল্যানের দৈনিক সীমা শেষ হয়ে গেছে। রাত ১২:০০ UTC-তে রিসেট হলে আবার চেষ্টা করুন।',
            });
            return;
          }
          console.error('Import members error:', error.code, error.message);
          res.status(500).json({ error: `সদস্যদের তথ্য ইমপোর্ট ব্যর্থ হয়েছে: ${error.message || error.code || ''}`.trim() });
          return;
        }
        insertedCount += normalizedMembers.length;
      }
    }

    const filterNewOnly = async (
      table: 'committees' | 'events' | 'notices' | 'news' | 'payments' | 'notifications',
      rows: Array<Record<string, any>>,
    ): Promise<Array<Record<string, any>>> => {
      if (mergeMode !== 'append_keep_existing' || rows.length === 0) return rows;
      const ids = rows.map((r) => String(r.id)).filter(Boolean);
      if (ids.length === 0) return rows;
      const exSet = new Set<string>();
      for (let k = 0; k < ids.length; k += 80) {
        const { data: ex } = await supabase!.from(table).select('id').in('id', ids.slice(k, k + 80));
        if (Array.isArray(ex)) {
          for (const r of ex) exSet.add(String(r.id));
        }
      }
      return rows.filter((r) => !exSet.has(String(r.id)));
    };

    if (Array.isArray(b.committees) && b.committees.length > 0) {
      const committeeRows: Array<Record<string, any>> = [];
      for (const c of b.committees.slice(0, 100)) {
        const assignments = Array.isArray(c.assignments) ? c.assignments : [];
        const nextAssignments: any[] = [];
        for (const a of assignments) {
          if (a && typeof a.photoUrl === 'string' && !a.photoUrl.trim().startsWith('/api/media/')) {
            const safe = isSafeImageDataOrUrl(a.photoUrl);
            const resized = safe
              ? await normalizeUploadedImageForStorage(safe, {
                  maxDim: 960,
                  quality: 76,
                  maxBytes: STORAGE_IMAGE_TARGET_BYTES,
                })
              : null;
            nextAssignments.push({ ...a, ...(resized ? { photoUrl: resized } : {}) });
          } else {
            nextAssignments.push(a);
          }
        }
        committeeRows.push({
          id: cleanText(c.id, 80) || makeId('com'),
          name: cleanText(c.name, 160) || 'কমিটি',
          description: cleanText(c.description, 1200),
          term: cleanText(c.term, 60) || null,
          assignments: nextAssignments,
        });
      }
      const rowsToWrite = await filterNewOnly('committees', committeeRows);
      if (rowsToWrite.length > 0) {
        await supabase!.from('committees').upsert(rowsToWrite);
      }
    }

    if (Array.isArray(b.events) && b.events.length > 0) {
      const eventRows: Array<Record<string, any>> = [];
      for (const e of b.events.slice(0, 200)) {
        const rawList = sanitizeImageList(
          Array.isArray(e.images) ? e.images.filter((x: unknown) => typeof x === 'string' && !x.trim().startsWith('/api/media/')) : undefined,
          typeof e.imageUrl === 'string' && !e.imageUrl.trim().startsWith('/api/media/') ? e.imageUrl : undefined,
        );
        const imgs = await normalizeImageListForStorage(rawList, {
          maxDim: 1080,
          quality: 76,
          maxBytes: STORAGE_IMAGE_TARGET_BYTES,
        });
        eventRows.push({
          id: cleanText(e.id, 80) || makeId('evt'),
          title: cleanText(e.title, 200) || 'ইভেন্ট',
          description: cleanText(e.description, 3000),
          date: cleanText(e.date, 20) || todayIso(),
          time: cleanText(e.time, 80),
          location: cleanText(e.location, 200),
          image_url: imgs[0] || null,
          images: imgs,
          pdf_name: cleanText(e.pdfName, 160) || null,
          pdf_data_url: isSafePdfDataUrl(e.pdfDataUrl),
          rsvp_count: Math.max(0, Number(e.rsvpCount) || 0),
        });
      }
      const rowsToWrite = await filterNewOnly('events', eventRows);
      if (rowsToWrite.length > 0) {
        let { error } = await supabase!.from('events').upsert(rowsToWrite);
        if (error && isMissingSchemaError(error)) {
          await supabase!.from('events').upsert(
            rowsToWrite.map(({ images: _i, pdf_name: _pn, pdf_data_url: _pd, ...rest }) => rest),
          );
        }
      }
    }

    if (Array.isArray(b.notices) && b.notices.length > 0) {
      const noticeRows: Array<Record<string, any>> = [];
      for (const n of b.notices.slice(0, 300)) {
        const rawList = sanitizeImageList(
          Array.isArray(n.images) ? n.images.filter((x: unknown) => typeof x === 'string' && !x.trim().startsWith('/api/media/')) : undefined,
          typeof n.imageUrl === 'string' && !n.imageUrl.trim().startsWith('/api/media/') ? n.imageUrl : undefined,
        );
        const imgs = await normalizeImageListForStorage(rawList, {
          maxDim: 1080,
          quality: 76,
          maxBytes: STORAGE_IMAGE_TARGET_BYTES,
        });
        noticeRows.push({
          id: cleanText(n.id, 80) || makeId('not'),
          title: cleanText(n.title, 200) || 'নোটিশ',
          description: cleanText(n.description, 4000),
          date: cleanText(n.date, 20) || todayIso(),
          time: cleanText(n.time, 60) || null,
          location: cleanText(n.location, 160) || null,
          image_url: imgs[0] || null,
          images: imgs,
          pdf_name: cleanText(n.pdfName, 160) || null,
          pdf_data_url: isSafePdfDataUrl(n.pdfDataUrl),
        });
      }
      const rowsToWrite = await filterNewOnly('notices', noticeRows);
      if (rowsToWrite.length > 0) {
        let { error } = await supabase!.from('notices').upsert(rowsToWrite);
        if (error && isMissingSchemaError(error)) {
          await supabase!.from('notices').upsert(
            rowsToWrite.map(({ images: _i, ...rest }) => rest),
          );
        }
      }
    }

    if (Array.isArray(b.news) && b.news.length > 0) {
      const newsRows: Array<Record<string, any>> = [];
      for (const n of b.news.slice(0, 200)) {
        const rawList = sanitizeImageList(
          Array.isArray(n.images) ? n.images.filter((x: unknown) => typeof x === 'string' && !x.trim().startsWith('/api/media/')) : undefined,
          typeof n.imageUrl === 'string' && !n.imageUrl.trim().startsWith('/api/media/') ? n.imageUrl : undefined,
        );
        const imgs = await normalizeImageListForStorage(rawList, {
          maxDim: 1080,
          quality: 76,
          maxBytes: STORAGE_IMAGE_TARGET_BYTES,
        });
        newsRows.push({
          id: cleanText(n.id, 80) || makeId('news'),
          title: cleanText(n.title, 260) || 'নিউজ',
          summary: cleanText(n.summary, 400),
          content: cleanText(n.content, 12000),
          category: cleanText(n.category, 80) || 'সংবাদ',
          author: cleanText(n.author, 120) || '',
          image_url: imgs[0] || null,
          images: imgs,
          published_at: cleanText(n.publishedAt, 20) || todayIso(),
        });
      }
      const rowsToWrite = await filterNewOnly('news', newsRows);
      if (rowsToWrite.length > 0) {
        let { error } = await supabase!.from('news').upsert(rowsToWrite);
        if (error && isMissingSchemaError(error)) {
          await supabase!.from('news').upsert(
            rowsToWrite.map(({ images: _i, ...rest }) => rest),
          );
        }
      }
    }

    if (Array.isArray(b.payments) && b.payments.length > 0) {
      const payRows = b.payments.slice(0, 50).map((p: any) => ({
        id: cleanText(p.id, 80) || makeId('pay'),
        label: cleanText(p.label, 120) || 'পেমেন্ট',
        number: cleanText(p.number, 80) || '',
        type: cleanText(p.type, 40) || 'বিকাশ',
        accent_hex: cleanText(p.accentHex, 20) || '#1D4ED8',
      }));
      const rowsToWrite = await filterNewOnly('payments', payRows);
      if (rowsToWrite.length > 0) {
        await supabase!.from('payments').upsert(rowsToWrite);
      }
    }

    if (Array.isArray(b.notifications) && b.notifications.length > 0) {
      const notifRows = b.notifications.slice(0, 300).map((n: any) => ({
        id: cleanText(n.id, 80) || makeId('ntf'),
        title: cleanText(n.title, 200) || 'নোটিফিকেশন',
        message: cleanText(n.message, 600) || '',
        created_at: cleanText(n.createdAt, 30) || todayIso(),
        link: cleanText(n.link, 200) || null,
      }));
      const rowsToWrite = await filterNewOnly('notifications', notifRows);
      if (rowsToWrite.length > 0) {
        await supabase!.from('notifications').upsert(rowsToWrite);
      }
    }

    if (b.settings && typeof b.settings === 'object' && mergeMode === 'upsert') {
      const s = b.settings as Record<string, any>;
      const patch: Record<string, any> = { id: 1 };
      if (typeof s.appDownloadUrl === 'string') patch.app_download_url = cleanText(s.appDownloadUrl, 400);
      if (typeof s.facebookUrl === 'string') patch.facebook_url = cleanText(s.facebookUrl, 400);
      if (typeof s.designerCredit === 'string') patch.designer_credit = cleanText(s.designerCredit, 200);
      if (typeof s.logoUrl === 'string' && !s.logoUrl.trim().startsWith('/api/media/')) {
        const safeLogo = isSafeImageDataOrUrl(s.logoUrl);
        if (safeLogo) {
          patch.logo_url = await normalizeUploadedImageForStorage(safeLogo, {
            maxDim: 512,
            quality: 80,
            maxBytes: 85_000,
            skipBelowChars: 115_000,
          });
        }
      }
      if (Array.isArray(s.heroImages)) {
        const validHeroes = sanitizeImageList(
          s.heroImages.filter((x: unknown) => typeof x === 'string' && !x.trim().startsWith('/api/media/')),
          undefined,
          10,
        );
        if (validHeroes.length > 0) {
          patch.hero_images = await normalizeImageListForStorage(validHeroes, {
            maxDim: 1280,
            quality: 76,
            maxBytes: STORAGE_IMAGE_TARGET_BYTES,
          });
        }
      }
      await supabase!.from('site_settings').upsert(patch);
    } else if (b.settings && typeof b.settings === 'object' && mergeMode === 'append_keep_existing') {
      // Only fill missing logo/hero_images in the target DB without overwriting existing settings
      const { data: curSet } = await supabase!
        .from('site_settings')
        .select('id, logo_url, hero_images')
        .eq('id', 1)
        .maybeSingle();
      const s = b.settings as Record<string, any>;
      const patch: Record<string, any> = { id: 1 };
      let shouldWrite = !curSet;
      if ((!curSet?.logo_url) && typeof s.logoUrl === 'string' && !s.logoUrl.trim().startsWith('/api/media/')) {
        const safeLogo = isSafeImageDataOrUrl(s.logoUrl);
        if (safeLogo) {
          patch.logo_url = await normalizeUploadedImageForStorage(safeLogo, {
            maxDim: 512,
            quality: 80,
            maxBytes: 85_000,
            skipBelowChars: 115_000,
          });
          shouldWrite = true;
        }
      }
      const existingHeroLen = Array.isArray(curSet?.hero_images) ? curSet.hero_images.length : 0;
      if (existingHeroLen === 0 && Array.isArray(s.heroImages)) {
        const validHeroes = sanitizeImageList(
          s.heroImages.filter((x: unknown) => typeof x === 'string' && !x.trim().startsWith('/api/media/')),
          undefined,
          10,
        );
        if (validHeroes.length > 0) {
          patch.hero_images = await normalizeImageListForStorage(validHeroes, {
            maxDim: 1280,
            quality: 76,
            maxBytes: STORAGE_IMAGE_TARGET_BYTES,
          });
          shouldWrite = true;
        }
      }
      if (shouldWrite) {
        await supabase!.from('site_settings').upsert(patch);
      }
    }

    if (b.siteExtras && typeof b.siteExtras === 'object') {
      if (mergeMode === 'append_keep_existing') {
        const existingExtras = await loadSiteExtras(true);
        const incomingExtras = b.siteExtras as Partial<StoredSiteExtras>;
        await saveSiteExtras({
          ...incomingExtras,
          ...existingExtras,
          memberBloodGroups: {
            ...(incomingExtras.memberBloodGroups || {}),
            ...(existingExtras.memberBloodGroups || {}),
          },
          memberUsernames: {
            ...(incomingExtras.memberUsernames || {}),
            ...(existingExtras.memberUsernames || {}),
          },
          memberReferrals: {
            ...(incomingExtras.memberReferrals || {}),
            ...(existingExtras.memberReferrals || {}),
          },
        });
      } else {
        await saveSiteExtras(b.siteExtras as Partial<StoredSiteExtras>);
      }
    }

    if (!isChunkMode || b.finalize) {
      invalidateBootstrapCache({ mediaChanged: true });
      void buildMissingThumbsStep(20, true).catch(() => undefined);
    }
    res.json({ ok: true, inserted: insertedCount, skipped: skippedCount });
  } catch (err) {
    console.error('Import error:', err);
    res.status(500).json({ error: 'ব্যাকআপ ইমপোর্ট ব্যর্থ হয়েছে' });
  }
});

// Digital ID Card: CORS-safe image proxy for manual cropping on canvas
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

function quickExternalUrlHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

async function fetchExternalImageEntry(
  urlStr: string,
  isHiddenMember = false,
): Promise<{ entry?: BinaryMediaEntry; status?: number; error?: string }> {
  const trimmedInput = urlStr.trim();
  const upgradedStr = upgradeExternalImageToHdUrl(trimmedInput);
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(trimmedInput);
  } catch {
    return { status: 400, error: 'ছবির লিংকটি সঠিক নয়' };
  }
  if (
    (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') ||
    isBlockedHost(parsedUrl.hostname)
  ) {
    return { status: 400, error: 'অননুমোদিত ছবির লিংক' };
  }

  const candidates =
    upgradedStr !== trimmedInput ? [upgradedStr, parsedUrl.toString()] : [parsedUrl.toString()];

  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    try {
      const candidateParsed = new URL(candidate);
      if (isBlockedHost(candidateParsed.hostname)) {
        if (i < candidates.length - 1) continue;
        return { status: 400, error: 'অননুমোদিত ছবির লিংক' };
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15_000);
      const imgRes = await fetch(candidate, {
        signal: controller.signal,
        headers: {
          Accept: 'image/webp,image/jpeg,image/png,image/*,*/*;q=0.8',
          'User-Agent': 'Mozilla/5.0 (compatible; CKSB-Bot/1.0)',
        },
      });
      clearTimeout(timer);
      if (!imgRes.ok) {
        if (i < candidates.length - 1) continue;
        return { status: 422, error: 'সদস্যের ছবিটি লোড করা যায়নি' };
      }
      const ctRaw = (imgRes.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      const ct = ctRaw === 'image/jpg' ? 'image/jpeg' : ctRaw;
      if (!ct.startsWith('image/')) {
        if (i < candidates.length - 1) continue;
        return { status: 422, error: 'লিংকটি কোনো বৈধ ছবি নয়' };
      }
      const arrayBuf = await imgRes.arrayBuffer();
      if (arrayBuf.byteLength > 12 * 1024 * 1024) {
        if (i < candidates.length - 1) continue;
        return { status: 413, error: 'ছবির আকার ১২ এমবি-র বেশি' };
      }
      const buf = Buffer.from(arrayBuf);
      return {
        entry: {
          buf,
          contentType: ct,
          bytes: buf.length,
          hash: quickExternalUrlHash(upgradedStr),
          isHiddenMember,
        },
      };
    } catch {
      if (i < candidates.length - 1) continue;
      return { status: 422, error: 'সদস্যের ছবিটি ডাউনলোড করতে সময় শেষ হয়েছে বা ত্রুটি হয়েছে' };
    }
  }
  return { status: 422, error: 'সদস্যের ছবিটি লোড করা যায়নি' };
}

// Fast, cacheable CORS-safe raw binary endpoint for Digital Photocard rendering
app.get('/api/id-card/photo/:memberId', requireSupabase, async (req, res) => {
  const memberId = cleanText(req.params.memberId, 80);
  if (!memberId) {
    res.status(400).end();
    return;
  }
  const vParam = typeof req.query.v === 'string' ? req.query.v.trim() : '';
  const hasV = Boolean(vParam);
  const idCardKey = `idcard:member:${memberId}`;
  const memberKey = `member:${memberId}`;

  const cachedCard = hasV ? getBinaryCache(idCardKey) : null;
  if (
    cachedCard &&
    cachedCard.buf &&
    cachedCard.contentType &&
    cachedCard.hash &&
    cachedCard.hash === vParam
  ) {
    if (await serveBinaryEntry(res, cachedCard, true, true)) return;
  }

  let entry = hasV ? getBinaryCache(memberKey) : null;
  const entryMatchesVersion = Boolean(entry && entry.hash && entry.hash === vParam);
  let rawPhotoUrl = entryMatchesVersion ? entry?.externalUrl || '' : '';

  if (entry && entryMatchesVersion) {
    if (entry.buf && entry.contentType) {
      const verifiedMatch = Boolean(vParam && entry.hash && entry.hash === vParam);
      if (await serveBinaryEntry(res, entry, hasV, verifiedMatch)) return;
    }
  } else {
    const { data: mem } = await supabase!
      .from('members')
      .select('photo_url, photo_visible')
      .eq('id', memberId)
      .maybeSingle();
    if (!mem || !mem.photo_url) {
      res.status(404).end();
      return;
    }
    rawPhotoUrl = String(mem.photo_url).trim();
    entry = parseAndCacheRawMedia(memberKey, rawPhotoUrl, { isHiddenMember: false }) || undefined;
    if (entry && entry.buf && entry.contentType) {
      const verifiedMatch = Boolean(vParam && entry.hash && entry.hash === vParam);
      if (await serveBinaryEntry(res, entry, hasV, verifiedMatch)) return;
    }
  }

  if (!rawPhotoUrl) {
    res.status(404).end();
    return;
  }

  const fetched = await fetchExternalImageEntry(rawPhotoUrl, false);
  if (!fetched.entry) {
    res.status(fetched.status || 422).json({ error: fetched.error || 'ছবি লোড করা যায়নি' });
    return;
  }
  putBinaryCache(idCardKey, fetched.entry);
  const verifiedMatch = Boolean(vParam && fetched.entry.hash && fetched.entry.hash === vParam);
  await serveBinaryEntry(res, fetched.entry, hasV, verifiedMatch);
});

app.post('/api/id-card/photo', rateLimit('idcrop', 30, 60_000), async (req, res) => {
  const rawPhotoUrl = typeof req.body?.photoUrl === 'string' ? req.body.photoUrl.trim() : '';

  let effectivePhotoUrl = rawPhotoUrl;
  let memberIdFromRef: string | null = null;
  let isHidden = false;
  const mediaMemberMatch = rawPhotoUrl.match(
    /(?:^|https?:\/\/[^/]+)\/api\/(?:media\/member|id-card\/photo)\/([^/?#]+)/i,
  );
  const reqVMatch = rawPhotoUrl.match(/[?&]v=([^&#]+)/i);
  const reqVParam = reqVMatch ? decodeURIComponent(reqVMatch[1]).trim() : '';
  if (mediaMemberMatch) {
    memberIdFromRef = decodeURIComponent(mediaMemberMatch[1]);
    const cachedCard = getBinaryCache(`idcard:member:${memberIdFromRef}`);
    if (
      cachedCard?.buf &&
      cachedCard.contentType &&
      (!reqVParam || (cachedCard.hash && cachedCard.hash === reqVParam))
    ) {
      res.json({
        imageDataUrl: `data:${cachedCard.contentType};base64,${cachedCard.buf.toString('base64')}`,
      });
      return;
    }

    const cachedMember = getBinaryCache(`member:${memberIdFromRef}`);
    if (
      cachedMember &&
      (!reqVParam || (cachedMember.hash && cachedMember.hash === reqVParam))
    ) {
      isHidden = false;
      if (cachedMember.buf && cachedMember.contentType) {
        res.json({
          imageDataUrl: `data:${cachedMember.contentType};base64,${cachedMember.buf.toString('base64')}`,
        });
        return;
      }
      if (cachedMember.externalUrl) {
        effectivePhotoUrl = cachedMember.externalUrl;
      }
    } else if (supabase) {
      const { data: mem } = await supabase
        .from('members')
        .select('photo_url, photo_visible')
        .eq('id', memberIdFromRef)
        .maybeSingle();
      if (!mem || !mem.photo_url) {
        res.status(404).json({ error: 'সদস্যের ছবি পাওয়া যায়নি' });
        return;
      }
      isHidden = false;
      effectivePhotoUrl = String(mem.photo_url).trim();
    }
  }

  if (effectivePhotoUrl.startsWith('data:image/')) {
    const match = effectivePhotoUrl.match(
      /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/i,
    );
    if (!match || effectivePhotoUrl.length > 8_000_000) {
      res.status(400).json({ error: 'ছবির ফরম্যাট সঠিক নয় বা ফাইলটি অনেক বড়' });
      return;
    }
    res.json({ imageDataUrl: effectivePhotoUrl });
    return;
  }

  if (!effectivePhotoUrl) {
    res.status(400).json({ error: 'কোনো ছবি পাওয়া যায়নি' });
    return;
  }

  const fetched = await fetchExternalImageEntry(effectivePhotoUrl, isHidden);
  if (!fetched.entry?.buf || !fetched.entry.contentType) {
    res.status(fetched.status || 422).json({
      error: fetched.error || 'সদস্যের ছবিটি ডাউনলোড করতে সময় শেষ হয়েছে বা ত্রুটি হয়েছে',
    });
    return;
  }
  if (memberIdFromRef) {
    putBinaryCache(`idcard:member:${memberIdFromRef}`, fetched.entry);
  }
  res.json({
    imageDataUrl: `data:${fetched.entry.contentType};base64,${fetched.entry.buf.toString('base64')}`,
  });
});

// --- Persistent Live Chat & Two-Way Facebook Page Messenger Bridge ---

const FB_PAGE_ACCESS_TOKEN = (process.env.FB_PAGE_ACCESS_TOKEN || '').trim();
const FB_VERIFY_TOKEN = (process.env.FB_VERIFY_TOKEN || '').trim();
const FB_APP_SECRET = (process.env.FB_APP_SECRET || '').trim();
const FB_ENV_ADMIN_PSID = (process.env.FB_ADMIN_PSID || '').trim();
const FB_GRAPH_BASE = 'https://graph.facebook.com/v21.0';

const recentSentFbMids = new Set<string>();
function rememberSentFbMid(mid: string | undefined) {
  if (!mid) return;
  recentSentFbMids.add(mid);
  if (recentSentFbMids.size > 500) {
    const first = recentSentFbMids.values().next().value;
    if (first) recentSentFbMids.delete(first);
  }
}

interface StoredChatThread {
  id: string;
  shortCode: string;
  visitorTokenHash: string;
  visitorName: string;
  visitorPhone?: string;
  source: 'website' | 'messenger';
  fbPsid?: string;
  status: 'open' | 'closed';
  lastMessage: string;
  lastSender: 'visitor' | 'admin' | 'facebook';
  unreadByAdmin: number;
  unreadByVisitor: number;
  createdAt: string;
  updatedAt: string;
  storage: 'primary' | 'fallback';
}

interface StoredChatMessage {
  id: string;
  threadId: string;
  sender: 'visitor' | 'admin' | 'facebook';
  senderName: string;
  text: string;
  kind?: 'text' | 'image' | 'voice';
  imageUrl?: string;
  audioUrl?: string;
  audioDurationSec?: number;
  fbMid?: string;
  createdAt: string;
}

interface StoredFbConfig {
  adminPsid?: string;
  pageName?: string;
  linkCode?: string;
  linkCodeExpiresAt?: string;
  lastWebhookAt?: string;
  lastForwardedAt?: string;
  lastError?: string;
}

function hashVisitorToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function isValidVisitorToken(token: unknown): token is string {
  return typeof token === 'string' && /^[a-f0-9]{48}$/.test(token);
}

interface ChatThreadPublicExtra {
  visitorMemberNo?: string;
  memberId?: string;
  memberNo?: string;
  memberName?: string;
  memberPhotoUrl?: string;
  memberArea?: string;
  memberDivision?: string;
  expiresAt?: string;
}

const CHAT_ADMIN_DELETE_TTL_MS = 12 * 60 * 60 * 1000;
let lastChatExpirySweepAt = 0;

function isChatMetaExpired(meta: LiveChatThreadMeta | undefined, nowMs = Date.now()): boolean {
  if (!meta?.visitorExpiresAt) return false;
  const ts = new Date(meta.visitorExpiresAt).getTime();
  return Number.isFinite(ts) && ts <= nowMs;
}

function toPublicChatThread(t: StoredChatThread, extra?: ChatThreadPublicExtra) {
  return {
    id: t.id,
    shortCode: t.shortCode,
    visitorName: extra?.memberName || t.visitorName,
    visitorPhone: t.visitorPhone,
    visitorMemberNo: extra?.visitorMemberNo,
    memberId: extra?.memberId,
    memberNo: extra?.memberNo,
    memberName: extra?.memberName,
    memberPhotoUrl: extra?.memberPhotoUrl,
    memberArea: extra?.memberArea,
    memberDivision: extra?.memberDivision,
    source: t.source,
    status: t.status,
    lastMessage: t.lastMessage,
    lastSender: t.lastSender,
    unreadByAdmin: t.unreadByAdmin,
    unreadByVisitor: t.unreadByVisitor,
    expiresAt: extra?.expiresAt,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}

const CHAT_MEMBER_SUMMARY_TTL_MS = 10 * 60_000;
const chatMemberSummaryCache = new Map<string, { row: Record<string, any> | null; ts: number }>();

async function resolveAdminChatThreadMetaMap(
  threads: StoredChatThread[],
): Promise<Record<string, ChatThreadPublicExtra>> {
  const extras = await loadSiteExtras();
  const metaMap = extras.liveChatThreadMeta || {};
  const memberIds = Array.from(
    new Set(
      threads
        .map((t) => metaMap[t.id]?.memberId)
        .filter((id): id is string => Boolean(id)),
    ),
  );

  const nowMs = Date.now();
  const memberById = new Map<string, Record<string, any>>();
  const missingIds: string[] = [];
  for (const id of memberIds) {
    const cached = chatMemberSummaryCache.get(id);
    if (cached && nowMs - cached.ts < CHAT_MEMBER_SUMMARY_TTL_MS) {
      if (cached.row) memberById.set(id, cached.row);
    } else {
      missingIds.push(id);
    }
  }
  if (supabase && missingIds.length > 0) {
    const { data } = await supabase
      .from('members')
      .select('id, name, member_no, photo_url, area')
      .in('id', missingIds);
    const foundIds = new Set<string>();
    for (const row of data || []) {
      const id = String((row as any).id);
      foundIds.add(id);
      const rec = row as Record<string, any>;
      memberById.set(id, rec);
      chatMemberSummaryCache.set(id, { row: rec, ts: nowMs });
    }
    for (const id of missingIds) {
      if (!foundIds.has(id)) {
        chatMemberSummaryCache.set(id, { row: null, ts: nowMs });
      }
    }
  }

  const out: Record<string, ChatThreadPublicExtra> = {};
  for (const t of threads) {
    const meta = metaMap[t.id];
    if (!meta) continue;
    const row = meta.memberId ? memberById.get(meta.memberId) : undefined;
    const memberId = row ? String(row.id) : meta.memberId;
    const memberNo = row ? String(row.member_no || meta.memberNo || '') : meta.memberNo;
    const memberName = row ? String(row.name || meta.memberName || '') : meta.memberName;
    const memberArea = row?.area ? String(row.area) : undefined;
    const memberDivision = memberArea ? detectDivisionFromMemberArea(memberArea) || undefined : undefined;
    const rawPhoto = row?.photo_url ? String(row.photo_url) : undefined;
    const memberPhotoUrl =
      memberId && rawPhoto
        ? toMediaRef(rawPhoto, `/api/media/member/${encodeURIComponent(memberId)}`)
        : undefined;
    out[t.id] = {
      visitorMemberNo: meta.visitorMemberNo,
      memberId,
      memberNo,
      memberName,
      memberPhotoUrl,
      memberArea,
      memberDivision,
    };
  }
  return out;
}

function mapChatThreadRow(r: any): StoredChatThread {
  return {
    id: String(r.id),
    shortCode: String(r.short_code || '101'),
    visitorTokenHash: String(r.visitor_token_hash || ''),
    visitorName: String(r.visitor_name || 'অতিথি'),
    visitorPhone: r.visitor_phone ? String(r.visitor_phone) : undefined,
    source: r.source === 'messenger' ? 'messenger' : 'website',
    fbPsid: r.fb_psid ? String(r.fb_psid) : undefined,
    status: r.status === 'closed' ? 'closed' : 'open',
    lastMessage: String(r.last_message || ''),
    lastSender:
      r.last_sender === 'admin' || r.last_sender === 'facebook' ? r.last_sender : 'visitor',
    unreadByAdmin: Number(r.unread_by_admin) || 0,
    unreadByVisitor: Number(r.unread_by_visitor) || 0,
    createdAt: String(r.created_at || new Date().toISOString()),
    updatedAt: String(r.updated_at || r.created_at || new Date().toISOString()),
    storage: 'primary',
  };
}

function mapChatThreadFallback(r: any): StoredChatThread | null {
  const d = r?.after_data;
  if (!d || typeof d !== 'object') return null;
  return {
    id: String(r.entity_id || r.id),
    shortCode: String(d.shortCode || '101'),
    visitorTokenHash: String(d.visitorTokenHash || ''),
    visitorName: String(d.visitorName || 'অতিথি'),
    visitorPhone: d.visitorPhone ? String(d.visitorPhone) : undefined,
    source: d.source === 'messenger' ? 'messenger' : 'website',
    fbPsid: d.fbPsid ? String(d.fbPsid) : undefined,
    status: d.status === 'closed' ? 'closed' : 'open',
    lastMessage: String(d.lastMessage || ''),
    lastSender:
      d.lastSender === 'admin' || d.lastSender === 'facebook' ? d.lastSender : 'visitor',
    unreadByAdmin: Number(d.unreadByAdmin) || 0,
    unreadByVisitor: Number(d.unreadByVisitor) || 0,
    createdAt: String(d.createdAt || r.created_at || new Date().toISOString()),
    updatedAt: String(d.updatedAt || r.created_at || new Date().toISOString()),
    storage: 'fallback',
  };
}

const CHAT_THREADS_CACHE_TTL_MS = 20_000;
let chatThreadsCache: { threads: StoredChatThread[]; limit: number; ts: number } | null = null;
let cachedMaxChatShortCode = 0;

function invalidateChatThreadsCache(): void {
  chatThreadsCache = null;
}

async function chatListThreads(limit = 150): Promise<StoredChatThread[]> {
  if (!supabase) return [];
  const now = Date.now();
  if (
    chatThreadsCache &&
    chatThreadsCache.limit >= limit &&
    now - chatThreadsCache.ts < CHAT_THREADS_CACHE_TTL_MS
  ) {
    return chatThreadsCache.threads.slice(0, limit);
  }
  const { data, error } = await supabase
    .from('live_chat_threads')
    .select('*')
    .order('updated_at', { ascending: false })
    .limit(limit);
  if (!error) {
    const mapped = (data || []).map(mapChatThreadRow);
    chatThreadsCache = { threads: mapped, limit, ts: now };
    return mapped;
  }
  if (isMissingSchemaError(error)) {
    const { data: fbRows } = await supabase
      .from('moderator_activities')
      .select('id, entity_id, after_data, created_at')
      .eq('entity_type', 'live_chat_thread')
      .limit(limit);
    const mapped = (fbRows || [])
      .map(mapChatThreadFallback)
      .filter((x): x is StoredChatThread => x !== null)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    chatThreadsCache = { threads: mapped, limit, ts: now };
    return mapped;
  }
  return [];
}

async function chatFindThreadById(id: string): Promise<StoredChatThread | null> {
  if (!supabase || !id) return null;
  const { data, error } = await supabase
    .from('live_chat_threads')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (!error) return data ? mapChatThreadRow(data) : null;
  if (isMissingSchemaError(error)) {
    const { data: fbRow } = await supabase
      .from('moderator_activities')
      .select('id, entity_id, after_data, created_at')
      .eq('entity_type', 'live_chat_thread')
      .eq('entity_id', id)
      .maybeSingle();
    return fbRow ? mapChatThreadFallback(fbRow) : null;
  }
  return null;
}

async function chatFindThreadByTokenHash(tokenHash: string): Promise<StoredChatThread | null> {
  if (!supabase || !tokenHash) return null;
  const { data, error } = await supabase
    .from('live_chat_threads')
    .select('*')
    .eq('visitor_token_hash', tokenHash)
    .maybeSingle();
  if (!error) return data ? mapChatThreadRow(data) : null;
  if (isMissingSchemaError(error)) {
    const all = await chatListThreads(500);
    return all.find((t) => t.visitorTokenHash === tokenHash) || null;
  }
  return null;
}

async function chatFindThreadByShortCode(shortCode: string): Promise<StoredChatThread | null> {
  const normalized = shortCode.replace(/^#/, '').trim();
  if (!supabase || !normalized) return null;
  const { data, error } = await supabase
    .from('live_chat_threads')
    .select('*')
    .eq('short_code', normalized)
    .order('updated_at', { ascending: false })
    .limit(1);
  if (!error) return data?.[0] ? mapChatThreadRow(data[0]) : null;
  if (isMissingSchemaError(error)) {
    const all = await chatListThreads(500);
    return all.find((t) => t.shortCode === normalized) || null;
  }
  return null;
}

async function chatFindMessengerThreadByPsid(psid: string): Promise<StoredChatThread | null> {
  if (!supabase || !psid) return null;
  const { data, error } = await supabase
    .from('live_chat_threads')
    .select('*')
    .eq('source', 'messenger')
    .eq('fb_psid', psid)
    .maybeSingle();
  if (!error) return data ? mapChatThreadRow(data) : null;
  if (isMissingSchemaError(error)) {
    const all = await chatListThreads(500);
    return all.find((t) => t.source === 'messenger' && t.fbPsid === psid) || null;
  }
  return null;
}

async function chatComputeNextShortCode(): Promise<string> {
  // Fast path: check single indexed row for the next sequential chat code instead of scanning 500 threads
  if (supabase && cachedMaxChatShortCode >= 100) {
    const candidate = String(cachedMaxChatShortCode + 1);
    const { data: existing, error } = await supabase
      .from('live_chat_threads')
      .select('id')
      .eq('short_code', candidate)
      .limit(1);
    if (!error && (!existing || existing.length === 0)) {
      cachedMaxChatShortCode += 1;
      return candidate;
    }
  }
  const threads = await chatListThreads(500);
  let max = 100;
  for (const t of threads) {
    const n = Number(t.shortCode);
    if (Number.isFinite(n) && n > max) max = n;
  }
  cachedMaxChatShortCode = max + 1;
  return String(cachedMaxChatShortCode);
}

async function chatSaveThread(thread: StoredChatThread): Promise<boolean> {
  if (!supabase) return false;
  invalidateChatThreadsCache();
  const primaryRow = {
    id: thread.id,
    short_code: thread.shortCode,
    visitor_token_hash: thread.visitorTokenHash,
    visitor_name: thread.visitorName,
    visitor_phone: thread.visitorPhone || null,
    source: thread.source,
    fb_psid: thread.fbPsid || null,
    status: thread.status,
    last_message: thread.lastMessage,
    last_sender: thread.lastSender,
    unread_by_admin: thread.unreadByAdmin,
    unread_by_visitor: thread.unreadByVisitor,
    created_at: thread.createdAt,
    updated_at: thread.updatedAt,
  };
  const { error } = await supabase.from('live_chat_threads').upsert(primaryRow);
  if (!error) return true;
  if (isMissingSchemaError(error)) {
    const { error: fbErr } = await supabase.from('moderator_activities').upsert({
      id: `lct_${thread.id}`,
      actor_username: 'live_chat',
      action: 'update',
      entity_type: 'live_chat_thread',
      entity_id: thread.id,
      summary: `Chat #${thread.shortCode} ${thread.visitorName}`.slice(0, 200),
      after_data: {
        shortCode: thread.shortCode,
        visitorTokenHash: thread.visitorTokenHash,
        visitorName: thread.visitorName,
        visitorPhone: thread.visitorPhone,
        source: thread.source,
        fbPsid: thread.fbPsid,
        status: thread.status,
        lastMessage: thread.lastMessage,
        lastSender: thread.lastSender,
        unreadByAdmin: thread.unreadByAdmin,
        unreadByVisitor: thread.unreadByVisitor,
        createdAt: thread.createdAt,
        updatedAt: thread.updatedAt,
      },
      expires_at: new Date(Date.now() + 1000 * 60 * 60 * 24 * 3650).toISOString(),
    });
    return !fbErr;
  }
  return false;
}

async function chatListMessages(threadId: string, limit = 250): Promise<StoredChatMessage[]> {
  if (!supabase || !threadId) return [];
  const [{ data, error }, { data: fbRows }] = await Promise.all([
    supabase
      .from('live_chat_messages')
      .select('*')
      .eq('thread_id', threadId)
      .order('created_at', { ascending: true })
      .limit(limit),
    supabase
      .from('moderator_activities')
      .select('id, entity_id, after_data, created_at')
      .eq('entity_type', 'live_chat_message')
      .eq('entity_id', threadId)
      .order('created_at', { ascending: true })
      .limit(limit),
  ]);

  const byId = new Map<string, StoredChatMessage>();

  if (!error) {
    for (const r of data || []) {
      const msg: StoredChatMessage = {
        id: String(r.id),
        threadId: String(r.thread_id),
        sender: r.sender === 'admin' || r.sender === 'facebook' ? r.sender : 'visitor',
        senderName: String(r.sender_name || ''),
        text: String(r.text || ''),
        kind: 'text',
        fbMid: r.fb_mid ? String(r.fb_mid) : undefined,
        createdAt: String(r.created_at || new Date().toISOString()),
      };
      byId.set(msg.id, msg);
    }
  } else if (!isMissingSchemaError(error)) {
    return [];
  }

  for (const r of fbRows || []) {
    const d = (r as any)?.after_data;
    if (!d || typeof d !== 'object') continue;
    const id = String(d.id || r.id);
    const kind = d.kind === 'image' || d.kind === 'voice' ? d.kind : 'text';
    const msg: StoredChatMessage = {
      id,
      threadId: String(d.threadId || threadId),
      sender: d.sender === 'admin' || d.sender === 'facebook' ? d.sender : 'visitor',
      senderName: String(d.senderName || ''),
      text: String(d.text || ''),
      kind,
      imageUrl: typeof d.imageUrl === 'string' && d.imageUrl ? d.imageUrl : undefined,
      audioUrl: typeof d.audioUrl === 'string' && d.audioUrl ? d.audioUrl : undefined,
      audioDurationSec: typeof d.audioDurationSec === 'number' ? d.audioDurationSec : undefined,
      fbMid: d.fbMid ? String(d.fbMid) : undefined,
      createdAt: String(d.createdAt || r.created_at || new Date().toISOString()),
    };
    const existing = byId.get(id);
    if (!existing || msg.imageUrl || msg.audioUrl) {
      byId.set(id, msg);
    }
  }

  return Array.from(byId.values())
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
    .slice(-limit);
}

async function chatInsertMessage(msg: StoredChatMessage): Promise<boolean> {
  if (!supabase) return false;
  const hasMedia =
    (msg.kind === 'image' && Boolean(msg.imageUrl)) ||
    (msg.kind === 'voice' && Boolean(msg.audioUrl));

  // Store image/voice messages in moderator_activities JSON payload so zero SQL migration is needed
  if (hasMedia) {
    const fallbackSummary =
      msg.text || (msg.kind === 'image' ? '📷 ছবি পাঠিয়েছেন' : '🎤 ভয়েস মেসেজ');
    const { error: fbErr } = await supabase.from('moderator_activities').upsert({
      id: msg.id,
      actor_username: msg.sender,
      action: 'create',
      entity_type: 'live_chat_message',
      entity_id: msg.threadId,
      summary: fallbackSummary.slice(0, 200),
      after_data: msg,
      created_at: msg.createdAt,
      expires_at: new Date(Date.now() + 1000 * 60 * 60 * 24 * 3650).toISOString(),
    });
    return !fbErr;
  }

  const { error } = await supabase.from('live_chat_messages').insert({
    id: msg.id,
    thread_id: msg.threadId,
    sender: msg.sender,
    sender_name: msg.senderName,
    text: msg.text,
    fb_mid: msg.fbMid || null,
    created_at: msg.createdAt,
  });
  if (!error) return true;
  if (isMissingSchemaError(error)) {
    const { error: fbErr } = await supabase.from('moderator_activities').upsert({
      id: msg.id,
      actor_username: msg.sender,
      action: 'create',
      entity_type: 'live_chat_message',
      entity_id: msg.threadId,
      summary: msg.text.slice(0, 200),
      after_data: msg,
      created_at: msg.createdAt,
      expires_at: new Date(Date.now() + 1000 * 60 * 60 * 24 * 3650).toISOString(),
    });
    return !fbErr;
  }
  return false;
}

async function chatUpdateMessageFbMid(msgId: string, fbMid: string): Promise<void> {
  if (!supabase || !msgId || !fbMid) return;
  const { error } = await supabase
    .from('live_chat_messages')
    .update({ fb_mid: fbMid })
    .eq('id', msgId);
  if (error && isMissingSchemaError(error)) {
    const { data: row } = await supabase
      .from('moderator_activities')
      .select('after_data')
      .eq('id', msgId)
      .maybeSingle();
    if (row?.after_data && typeof row.after_data === 'object') {
      await supabase
        .from('moderator_activities')
        .update({ after_data: { ...(row.after_data as Record<string, any>), fbMid } })
        .eq('id', msgId);
    }
  }
}

async function chatFindMessageByFbMid(fbMid: string): Promise<StoredChatMessage | null> {
  if (!supabase || !fbMid) return null;
  const { data, error } = await supabase
    .from('live_chat_messages')
    .select('*')
    .eq('fb_mid', fbMid)
    .maybeSingle();
  if (!error) {
    if (!data) return null;
    return {
      id: String(data.id),
      threadId: String(data.thread_id),
      sender: data.sender === 'admin' || data.sender === 'facebook' ? data.sender : 'visitor',
      senderName: String(data.sender_name || ''),
      text: String(data.text || ''),
      fbMid: data.fb_mid ? String(data.fb_mid) : undefined,
      createdAt: String(data.created_at),
    };
  }
  if (isMissingSchemaError(error)) {
    const { data: fbRows } = await supabase
      .from('moderator_activities')
      .select('after_data')
      .eq('entity_type', 'live_chat_message')
      .order('created_at', { ascending: false })
      .limit(300);
    for (const r of fbRows || []) {
      const d = r?.after_data as StoredChatMessage | undefined;
      if (d?.fbMid === fbMid) return d;
    }
  }
  return null;
}

async function chatDeleteThread(threadId: string): Promise<boolean> {
  if (!supabase || !threadId) return false;
  invalidateChatThreadsCache();
  const { error } = await supabase.from('live_chat_threads').delete().eq('id', threadId);
  if (!error) {
    await Promise.all([
      supabase.from('live_chat_messages').delete().eq('thread_id', threadId),
      supabase
        .from('moderator_activities')
        .delete()
        .eq('entity_type', 'live_chat_message')
        .eq('entity_id', threadId),
    ]);
    return true;
  }
  if (isMissingSchemaError(error)) {
    await supabase
      .from('moderator_activities')
      .delete()
      .eq('entity_type', 'live_chat_thread')
      .eq('entity_id', threadId);
    await supabase
      .from('moderator_activities')
      .delete()
      .eq('entity_type', 'live_chat_message')
      .eq('entity_id', threadId);
    return true;
  }
  return false;
}

async function chatPurgeThreadWithMeta(threadId: string, existingExtras?: StoredSiteExtras): Promise<void> {
  await chatDeleteThread(threadId);
  const extras = existingExtras || (await loadSiteExtras());
  if (extras.liveChatThreadMeta?.[threadId]) {
    const nextMeta = { ...extras.liveChatThreadMeta };
    delete nextMeta[threadId];
    await saveSiteExtras({ liveChatThreadMeta: nextMeta });
  }
}

async function chatSweepExpiredThreads(force = false): Promise<StoredSiteExtras> {
  const extras = await loadSiteExtras();
  const nowMs = Date.now();
  if (!force && nowMs - lastChatExpirySweepAt < 5 * 60_000) {
    return extras;
  }
  lastChatExpirySweepAt = nowMs;
  const metaMap = extras.liveChatThreadMeta || {};
  const expiredIds = Object.keys(metaMap).filter((id) => isChatMetaExpired(metaMap[id], nowMs));
  if (expiredIds.length === 0) return extras;

  const nextMeta = { ...metaMap };
  for (const id of expiredIds) {
    await chatDeleteThread(id);
    delete nextMeta[id];
  }
  await saveSiteExtras({ liveChatThreadMeta: nextMeta });
  return { ...extras, liveChatThreadMeta: nextMeta };
}

async function chatSoftDeleteThreadsForAdmin(rawIds: string[]): Promise<{
  deletedIds: string[];
  expiresAt: string;
}> {
  const uniqueIds = Array.from(
    new Set(rawIds.map((x) => cleanText(x, 80)).filter(Boolean)),
  ).slice(0, 200);
  const nowMs = Date.now();
  const deletedAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + CHAT_ADMIN_DELETE_TTL_MS).toISOString();
  if (uniqueIds.length === 0) return { deletedIds: [], expiresAt };

  const extras = await loadSiteExtras();
  const nextMeta: Record<string, LiveChatThreadMeta> = { ...(extras.liveChatThreadMeta || {}) };
  const deletedIds: string[] = [];

  for (const id of uniqueIds) {
    const thread = await chatFindThreadById(id);
    if (!thread) continue;
    nextMeta[id] = {
      ...(nextMeta[id] || {}),
      adminDeletedAt: deletedAt,
      visitorExpiresAt: expiresAt,
    };
    if (thread.unreadByAdmin > 0) {
      thread.unreadByAdmin = 0;
      await chatSaveThread(thread);
    }
    deletedIds.push(id);
  }

  if (deletedIds.length > 0) {
    await saveSiteExtras({ liveChatThreadMeta: nextMeta });
  }
  return { deletedIds, expiresAt };
}

const FB_BRIDGE_CACHE_TTL_MS = IS_SERVERLESS ? 300_000 : 600_000;
let fbBridgeConfigCache: { data: StoredFbConfig; ts: number } | null = null;

async function getFbBridgeConfig(): Promise<StoredFbConfig> {
  if (!supabase) return {};
  const now = Date.now();
  if (fbBridgeConfigCache && now - fbBridgeConfigCache.ts < FB_BRIDGE_CACHE_TTL_MS) {
    return fbBridgeConfigCache.data;
  }
  const { data, error } = await supabase
    .from('live_chat_fb_config')
    .select('*')
    .eq('id', 1)
    .maybeSingle();
  if (!error) {
    const out: StoredFbConfig = data
      ? {
          adminPsid: data.admin_psid ? String(data.admin_psid) : undefined,
          pageName: data.page_name ? String(data.page_name) : undefined,
          linkCode: data.link_code ? String(data.link_code) : undefined,
          linkCodeExpiresAt: data.link_code_expires_at ? String(data.link_code_expires_at) : undefined,
          lastWebhookAt: data.last_webhook_at ? String(data.last_webhook_at) : undefined,
          lastForwardedAt: data.last_forwarded_at ? String(data.last_forwarded_at) : undefined,
          lastError: data.last_error ? String(data.last_error) : undefined,
        }
      : {};
    fbBridgeConfigCache = { data: out, ts: now };
    return out;
  }
  if (isMissingSchemaError(error)) {
    const { data: fbRow } = await supabase
      .from('moderator_activities')
      .select('after_data')
      .eq('id', 'sys_live_chat_fb_v1')
      .maybeSingle();
    const d = fbRow?.after_data as StoredFbConfig | undefined;
    const out = d && typeof d === 'object' ? d : {};
    fbBridgeConfigCache = { data: out, ts: now };
    return out;
  }
  return fbBridgeConfigCache?.data || {};
}

async function saveFbBridgeConfig(patch: Partial<StoredFbConfig>): Promise<StoredFbConfig> {
  const current = await getFbBridgeConfig();
  const next: StoredFbConfig = { ...current, ...patch };
  fbBridgeConfigCache = { data: next, ts: Date.now() };
  if (!supabase) return next;
  const { error } = await supabase.from('live_chat_fb_config').upsert({
    id: 1,
    admin_psid: next.adminPsid || null,
    page_name: next.pageName || null,
    link_code: next.linkCode || null,
    link_code_expires_at: next.linkCodeExpiresAt || null,
    last_webhook_at: next.lastWebhookAt || null,
    last_forwarded_at: next.lastForwardedAt || null,
    last_error: next.lastError || null,
  });
  if (error && isMissingSchemaError(error)) {
    await supabase.from('moderator_activities').upsert({
      id: 'sys_live_chat_fb_v1',
      actor_username: 'system',
      action: 'update',
      entity_type: 'live_chat_fb_config',
      entity_id: 'fb_bridge',
      summary: 'Facebook Page Bridge Config',
      after_data: next,
      expires_at: new Date(Date.now() + 1000 * 60 * 60 * 24 * 3650).toISOString(),
    });
  }
  return next;
}

function getEffectiveAdminPsid(cfg: StoredFbConfig): string | undefined {
  return cfg.adminPsid || FB_ENV_ADMIN_PSID || undefined;
}

function buildPublicFbStatus(req: Request, cfg: StoredFbConfig) {
  const effectivePsid = getEffectiveAdminPsid(cfg);
  const linkValid =
    Boolean(cfg.linkCode) &&
    Boolean(cfg.linkCodeExpiresAt) &&
    new Date(cfg.linkCodeExpiresAt!).getTime() > Date.now();
  return {
    hasPageToken: Boolean(FB_PAGE_ACCESS_TOKEN),
    hasVerifyToken: Boolean(FB_VERIFY_TOKEN),
    hasAppSecret: Boolean(FB_APP_SECRET),
    adminPsidLinked: Boolean(effectivePsid),
    pageName: cfg.pageName,
    linkCode: linkValid ? cfg.linkCode : undefined,
    linkCodeExpiresAt: linkValid ? cfg.linkCodeExpiresAt : undefined,
    webhookUrl: `${getRequestOrigin(req)}/api/facebook/webhook`,
    lastWebhookAt: cfg.lastWebhookAt,
    lastForwardedAt: cfg.lastForwardedAt,
    lastError: cfg.lastError,
  };
}

async function fetchFacebookPageProfileName(): Promise<string | undefined> {
  if (!FB_PAGE_ACCESS_TOKEN) return undefined;
  try {
    const resp = await fetch(`${FB_GRAPH_BASE}/me?fields=name`, {
      headers: { Authorization: `Bearer ${FB_PAGE_ACCESS_TOKEN}` },
      signal: AbortSignal.timeout(3000),
    });
    if (!resp.ok) return undefined;
    const data = (await resp.json().catch(() => null)) as { name?: string } | null;
    return data?.name ? cleanText(data.name, 100) : undefined;
  } catch {
    return undefined;
  }
}

async function fetchFacebookUserName(psid: string): Promise<string | undefined> {
  if (!FB_PAGE_ACCESS_TOKEN || !psid) return undefined;
  try {
    const resp = await fetch(`${FB_GRAPH_BASE}/${encodeURIComponent(psid)}?fields=name,first_name`, {
      headers: { Authorization: `Bearer ${FB_PAGE_ACCESS_TOKEN}` },
      signal: AbortSignal.timeout(2500),
    });
    if (!resp.ok) return undefined;
    const data = (await resp.json().catch(() => null)) as { name?: string; first_name?: string } | null;
    return data?.name ? cleanText(data.name, 80) : data?.first_name ? cleanText(data.first_name, 80) : undefined;
  } catch {
    return undefined;
  }
}

async function sendFacebookMessengerText(
  recipientPsid: string,
  text: string,
): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  if (!FB_PAGE_ACCESS_TOKEN) {
    return { ok: false, error: 'FB_PAGE_ACCESS_TOKEN কনফিগার করা হয়নি' };
  }
  if (!recipientPsid) {
    return { ok: false, error: 'প্রাপকের Facebook PSID নেই' };
  }

  const postMessage = async (payload: Record<string, any>) => {
    const resp = await fetch(`${FB_GRAPH_BASE}/me/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${FB_PAGE_ACCESS_TOKEN}`,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(6000),
    });
    const body = (await resp.json().catch(() => ({}))) as {
      message_id?: string;
      error?: { message?: string; code?: number; error_subcode?: number };
    };
    return { ok: resp.ok, status: resp.status, body };
  };

  try {
    const trimmedText = text.slice(0, 1900);
    let attempt = await postMessage({
      messaging_type: 'RESPONSE',
      recipient: { id: recipientPsid },
      message: { text: trimmedText },
    });

    // Retry with HUMAN_AGENT tag if the 24-hour standard messaging window expired
    if (
      !attempt.ok &&
      (attempt.body?.error?.code === 10 || attempt.body?.error?.error_subcode === 2018278)
    ) {
      const retry = await postMessage({
        messaging_type: 'MESSAGE_TAG',
        tag: 'HUMAN_AGENT',
        recipient: { id: recipientPsid },
        message: { text: trimmedText },
      });
      if (retry.ok) attempt = retry;
    }

    if (!attempt.ok) {
      const code = attempt.body?.error?.code;
      const msg = attempt.body?.error?.message || `Graph API HTTP ${attempt.status}`;
      return { ok: false, error: code ? `(${code}) ${msg}` : msg };
    }
    if (attempt.body.message_id) {
      rememberSentFbMid(attempt.body.message_id);
    }
    return { ok: true, messageId: attempt.body.message_id };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Facebook API সংযোগ ত্রুটি' };
  }
}

// Visitor Chat Session Restore (survives tab close & browser restart via localStorage token)
app.get('/api/chat/session', requireSupabase, async (req, res) => {
  const token = cleanText(req.query.token, 80);
  const knownUpdatedAt = cleanText(req.query.knownUpdatedAt, 60);
  const cfg = await getFbBridgeConfig();
  const fbConnected = Boolean(FB_PAGE_ACCESS_TOKEN && getEffectiveAdminPsid(cfg));
  if (!isValidVisitorToken(token)) {
    res.json({ hasThread: false, thread: null, messages: [], fbConnected });
    return;
  }
  const [memberSession, thread, extras] = await Promise.all([
    resolveMemberSessionWithMeta(req),
    chatFindThreadByTokenHash(hashVisitorToken(token)),
    loadSiteExtras(),
  ]);
  if (!thread) {
    res.json({ hasThread: false, thread: null, messages: [], fbConnected });
    return;
  }
  const threadMeta = extras.liveChatThreadMeta?.[thread.id];
  if (isChatMetaExpired(threadMeta)) {
    await chatPurgeThreadWithMeta(thread.id, extras);
    res.json({ hasThread: false, thread: null, messages: [], fbConnected, expired: true });
    return;
  }
  const authMemberId = memberSession ? String(memberSession.memberRow.id) : null;
  if (threadMeta?.memberId && authMemberId !== threadMeta.memberId) {
    res.json({ hasThread: false, thread: null, messages: [], fbConnected });
    return;
  }
  const publicExtra: ChatThreadPublicExtra | undefined =
    threadMeta?.memberId && authMemberId === threadMeta.memberId && memberSession
      ? {
          memberId: authMemberId,
          memberNo: String(memberSession.memberRow.member_no || ''),
          memberName: String(memberSession.memberRow.name || ''),
          memberPhotoUrl: memberSession.memberRow.photo_url
            ? toMediaRef(
                String(memberSession.memberRow.photo_url),
                `/api/media/member/${encodeURIComponent(authMemberId)}`,
              )
            : undefined,
          expiresAt: threadMeta?.visitorExpiresAt,
        }
      : threadMeta?.visitorMemberNo || threadMeta?.visitorExpiresAt
        ? {
            visitorMemberNo: threadMeta?.visitorMemberNo,
            expiresAt: threadMeta?.visitorExpiresAt,
          }
        : undefined;

  // Fast path: 0 message rows read if client already has the latest thread snapshot
  if (knownUpdatedAt && thread.updatedAt === knownUpdatedAt && thread.unreadByVisitor === 0) {
    res.json({
      hasThread: true,
      unchanged: true,
      thread: toPublicChatThread(thread, publicExtra),
      fbConnected,
    });
    return;
  }

  const messages = await chatListMessages(thread.id);
  res.json({
    hasThread: true,
    thread: toPublicChatThread(thread, publicExtra),
    messages: messages.map(({ fbMid: _m, ...rest }) => rest),
    fbConnected,
  });
});

// Visitor or Logged-in Member Sends Message (text, image, or voice)
app.post('/api/chat/messages', requireSupabase, rateLimit('live-chat-msg', 25, 60_000), async (req, res) => {
  const rawMessageText = cleanText(req.body?.text, 1500);
  const safeImage = isSafeDmImage(req.body?.imageUrl);
  const safeAudio = isSafeDmAudio(req.body?.audioUrl);
  if (req.body?.imageUrl && !safeImage) {
    res.status(400).json({ error: 'ছবির ফরম্যাট বা সাইজ গ্রহণযোগ্য নয় (সর্বোচ্চ ~500KB JPG/PNG/WebP)' });
    return;
  }
  if (req.body?.audioUrl && !safeAudio) {
    res.status(400).json({ error: 'ভয়েস মেসেজের ফরম্যাট বা সাইজ গ্রহণযোগ্য নয়' });
    return;
  }
  const msgKind: 'text' | 'image' | 'voice' = safeImage ? 'image' : safeAudio ? 'voice' : 'text';
  const rawDur = Number(req.body?.audioDurationSec);
  const audioDurationSec =
    msgKind === 'voice' && Number.isFinite(rawDur)
      ? Math.max(0, Math.min(300, Math.round(rawDur)))
      : undefined;
  if (!rawMessageText && msgKind === 'text') {
    res.status(400).json({ error: 'অনুগ্রহ করে আপনার বার্তা, ছবি অথবা ভয়েস দিন' });
    return;
  }
  const previewText =
    rawMessageText ||
    (msgKind === 'image' ? '📷 ছবি পাঠিয়েছেন' : '🎤 ভয়েস মেসেজ');
  const rawToken = cleanText(req.body?.token, 80);
  const incomingName = cleanText(req.body?.name, 80);
  const incomingPhone = cleanText(req.body?.phone, 30);
  const incomingMemberNo = cleanText(req.body?.memberNo, 40);

  const [memberSession, extras] = await Promise.all([
    resolveMemberSessionWithMeta(req),
    loadSiteExtras(),
  ]);
  const authMemberRow = memberSession?.memberRow || null;
  const authMemberId = authMemberRow ? String(authMemberRow.id) : null;
  const authMemberNo = authMemberRow ? String(authMemberRow.member_no || '') : undefined;
  const authMemberName = authMemberRow ? String(authMemberRow.name || 'সদস্য') : undefined;

  let visitorToken = isValidVisitorToken(rawToken) ? rawToken : '';
  let thread = visitorToken ? await chatFindThreadByTokenHash(hashVisitorToken(visitorToken)) : null;

  // Never mix threads across a different member or between a logged-in member thread and a guest;
  // also purge threads whose 12-hour post-delete window already expired.
  let wasRestoredFromAdminDelete = false;
  if (thread) {
    const existingMeta = extras.liveChatThreadMeta?.[thread.id];
    if (isChatMetaExpired(existingMeta)) {
      await chatPurgeThreadWithMeta(thread.id, extras);
      thread = null;
    } else if (existingMeta?.memberId && existingMeta.memberId !== authMemberId) {
      thread = null;
    } else if (existingMeta?.adminDeletedAt || existingMeta?.visitorExpiresAt) {
      // User replied within 12 hours: restore thread into Admin Inbox with full history!
      wasRestoredFromAdminDelete = true;
    }
  }

  const now = new Date().toISOString();
  const displayVisitorName = authMemberName
    ? authMemberName
    : incomingName
      ? incomingMemberNo
        ? `${incomingName} (${incomingMemberNo})`
        : incomingName
      : incomingMemberNo
        ? `সদস্য ${incomingMemberNo}`
        : '';

  const text = rawMessageText;

  if (!thread) {
    visitorToken = crypto.randomBytes(24).toString('hex');
    const shortCode = await chatComputeNextShortCode();
    thread = {
      id: makeId('chat'),
      shortCode,
      visitorTokenHash: hashVisitorToken(visitorToken),
      visitorName: displayVisitorName || 'অতিথি',
      visitorPhone: incomingPhone || (authMemberRow?.phone ? String(authMemberRow.phone) : undefined),
      source: 'website',
      status: 'open',
      lastMessage: previewText.slice(0, 240),
      lastSender: 'visitor',
      unreadByAdmin: 1,
      unreadByVisitor: 0,
      createdAt: now,
      updatedAt: now,
      storage: 'primary',
    };
  } else {
    if (
      authMemberName ||
      (displayVisitorName && (thread.visitorName === 'অতিথি' || !thread.visitorName || incomingName || incomingMemberNo))
    ) {
      thread.visitorName = displayVisitorName || thread.visitorName;
    }
    if (incomingPhone && !thread.visitorPhone) {
      thread.visitorPhone = incomingPhone;
    }
    thread.status = 'open';
    thread.lastMessage = previewText.slice(0, 240);
    thread.lastSender = 'visitor';
    thread.unreadByAdmin = (thread.unreadByAdmin || 0) + 1;
    thread.unreadByVisitor = 0;
    thread.updatedAt = now;
  }

  const savedThread = await chatSaveThread(thread);
  if (!savedThread) {
    res.status(500).json({ error: 'বার্তা সংরক্ষণ করা যায়নি' });
    return;
  }

  const prevThreadMeta = extras.liveChatThreadMeta?.[thread.id] || {};
  let updatedThreadMeta: LiveChatThreadMeta | undefined;
  if (authMemberId) {
    updatedThreadMeta = {
      memberId: authMemberId,
      memberNo: authMemberNo,
      memberName: authMemberName,
      visitorMemberNo: prevThreadMeta.visitorMemberNo,
    };
  } else if (incomingMemberNo || prevThreadMeta.visitorMemberNo || wasRestoredFromAdminDelete) {
    updatedThreadMeta = {
      ...prevThreadMeta,
      visitorMemberNo: incomingMemberNo || prevThreadMeta.visitorMemberNo,
    };
  }
  if (updatedThreadMeta) {
    // Ensure soft-delete markers are cleared whenever the thread is active again
    delete updatedThreadMeta.adminDeletedAt;
    delete updatedThreadMeta.visitorExpiresAt;
    const latestMetaMap = { ...(extras.liveChatThreadMeta || {}) };
    if (Object.keys(updatedThreadMeta).length > 0) {
      latestMetaMap[thread.id] = updatedThreadMeta;
    } else {
      delete latestMetaMap[thread.id];
    }
    await saveSiteExtras({ liveChatThreadMeta: latestMetaMap });
  }

  const msg: StoredChatMessage = {
    id: makeId('cmsg'),
    threadId: thread.id,
    sender: 'visitor',
    senderName: authMemberName || thread.visitorName,
    text,
    kind: msgKind,
    imageUrl: safeImage,
    audioUrl: safeAudio,
    audioDurationSec,
    createdAt: now,
  };
  await chatInsertMessage(msg);

  // Auto-log password reset requests sent from Live Chat into Admin's Password Reset tab
  if (
    rawMessageText &&
    /(পাসওয়ার্ড|পাসওয়ার্ড|password|পাস\s*রিসেট|reset|ভুলে\s*গেছ|ভুলে\s*গিয়েছ|লগইন\s*হচ্ছে\s*না|লগইন\s*করতে\s*পারছ)/i.test(
      rawMessageText,
    )
  ) {
    try {
      const existingReqs = Array.isArray(extras.passwordResetRequests)
        ? extras.passwordResetRequests
        : [];
      const extractedNo =
        authMemberNo ||
        incomingMemberNo ||
        (rawMessageText.match(/CKS[-\s]?\d{2,6}/i)?.[0] || '').toUpperCase().replace(/\s+/g, '-') ||
        undefined;
      const extractedEmail =
        rawMessageText.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0]?.toLowerCase() || undefined;
      const isRecentDuplicate = existingReqs.some(
        (r) =>
          r.status === 'pending' &&
          r.source === 'live_chat' &&
          ((authMemberId && r.memberId === authMemberId) ||
            (extractedNo && r.memberNo === extractedNo) ||
            r.note === rawMessageText.slice(0, 300)) &&
          Date.now() - new Date(r.createdAt).getTime() < 30 * 60_000,
      );
      if (!isRecentDuplicate) {
        const nextReq = {
          id: makeId('pwr'),
          memberId: authMemberId || undefined,
          memberNo: extractedNo,
          name: authMemberName || incomingName || thread.visitorName || 'সদস্য',
          email: extractedEmail,
          source: 'live_chat' as const,
          note: rawMessageText.slice(0, 300),
          createdAt: now,
          status: 'pending' as const,
        };
        await saveSiteExtras({
          passwordResetRequests: [nextReq, ...existingReqs].slice(0, 200),
        });
      }
    } catch {
      // Never block chat delivery if reset-log save fails
    }
  }

  // Forward to linked Facebook Page Inbox
  let fbForwarded = false;
  const cfg = await getFbBridgeConfig();
  const adminPsid = getEffectiveAdminPsid(cfg);
  if (!FB_PAGE_ACCESS_TOKEN) {
    await saveFbBridgeConfig({
      lastError: 'ওয়েবসাইটের মেসেজ ফেসবুকে পাঠাতে সার্ভারে FB_PAGE_ACCESS_TOKEN সেট করুন',
    });
  } else if (!adminPsid) {
    await saveFbBridgeConfig({
      lastError:
        'ফেসবুক পেজ ইনবক্স লিংক করা নেই — এডমিন ড্যাশবোর্ডের লাইভ চ্যাট → ফেসবুক পেজ সেটআপ থেকে লিংক কোড দিয়ে যুক্ত করুন',
    });
  } else {
    const memberBadge = authMemberNo
      ? ` · সদস্য: ${authMemberNo}`
      : updatedThreadMeta?.visitorMemberNo
        ? ` · প্রদত্ত সদস্য নং: ${updatedThreadMeta.visitorMemberNo}`
        : '';
    const header = `[ওয়েবসাইট চ্যাট #${thread.shortCode} · ${thread.visitorName}${memberBadge}${thread.visitorPhone ? ` · ${thread.visitorPhone}` : ''}]`;
    const fbRes = await sendFacebookMessengerText(adminPsid, `${header}\n${previewText}`);
    if (fbRes.ok) {
      fbForwarded = true;
      if (fbRes.messageId) {
        await chatUpdateMessageFbMid(msg.id, fbRes.messageId);
      }
      await saveFbBridgeConfig({ lastForwardedAt: new Date().toISOString(), lastError: undefined });
    } else if (fbRes.error) {
      await saveFbBridgeConfig({ lastError: fbRes.error });
    }
  }

  const publicExtra: ChatThreadPublicExtra | undefined =
    authMemberId && authMemberRow
      ? {
          memberId: authMemberId,
          memberNo: authMemberNo,
          memberName: authMemberName,
          memberPhotoUrl: authMemberRow.photo_url
            ? toMediaRef(
                String(authMemberRow.photo_url),
                `/api/media/member/${encodeURIComponent(authMemberId)}`,
              )
            : undefined,
        }
      : updatedThreadMeta?.visitorMemberNo
        ? { visitorMemberNo: updatedThreadMeta.visitorMemberNo }
        : undefined;

  res.status(201).json({
    ok: true,
    visitorToken,
    thread: toPublicChatThread(thread, publicExtra),
    message: {
      id: msg.id,
      threadId: msg.threadId,
      sender: msg.sender,
      senderName: msg.senderName,
      text: msg.text,
      kind: msg.kind,
      imageUrl: msg.imageUrl,
      audioUrl: msg.audioUrl,
      audioDurationSec: msg.audioDurationSec,
      createdAt: msg.createdAt,
    },
    fbForwarded,
  });
});

app.post('/api/chat/read', requireSupabase, async (req, res) => {
  const token = cleanText(req.body?.token, 80);
  if (!isValidVisitorToken(token)) {
    res.json({ ok: true });
    return;
  }
  const thread = await chatFindThreadByTokenHash(hashVisitorToken(token));
  if (thread && thread.unreadByVisitor > 0) {
    thread.unreadByVisitor = 0;
    await chatSaveThread(thread);
  }
  res.json({ ok: true });
});

// Facebook Page Webhook Verification (GET)
app.get('/api/facebook/webhook', (req, res) => {
  const mode = cleanText(req.query['hub.mode'], 40);
  const token =
    typeof req.query['hub.verify_token'] === 'string' ? req.query['hub.verify_token'].trim() : '';
  const challenge = typeof req.query['hub.challenge'] === 'string' ? req.query['hub.challenge'] : '';
  if (!FB_VERIFY_TOKEN) {
    res.status(503).send('Verify token not configured');
    return;
  }
  if (mode === 'subscribe' && token && verifyConstantTime(token, FB_VERIFY_TOKEN)) {
    res.status(200).type('text/plain').send(challenge);
    return;
  }
  res.status(403).send('Forbidden');
});

// Facebook Page Webhook Receiver (POST: handles Admin echoes & direct Messenger messages)
app.post('/api/facebook/webhook', async (req: any, res) => {
  if (FB_APP_SECRET) {
    const sigHeader = String(req.headers['x-hub-signature-256'] || '');
    const rawBuf: Buffer = Buffer.isBuffer(req.rawBody)
      ? req.rawBody
      : Buffer.from(JSON.stringify(req.body || {}));
    const expected = `sha256=${crypto.createHmac('sha256', FB_APP_SECRET).update(rawBuf).digest('hex')}`;
    if (!sigHeader || !verifyConstantTime(sigHeader, expected)) {
      res.status(403).send('Invalid signature');
      return;
    }
  }

  const body = req.body as { object?: string; entry?: any[] } | undefined;
  if (!body || body.object !== 'page' || !Array.isArray(body.entry)) {
    res.status(404).send('Not Found');
    return;
  }

  if (!supabase) {
    res.status(200).send('EVENT_RECEIVED');
    return;
  }

  let cfg = await getFbBridgeConfig();
  const nowIso = new Date().toISOString();
  await saveFbBridgeConfig({ lastWebhookAt: nowIso });

  for (const entry of body.entry) {
    const messagingList = Array.isArray(entry?.messaging) ? entry.messaging : [];
    for (const ev of messagingList) {
      const msgObj = ev?.message;
      const postbackObj = ev?.postback;
      if (!msgObj && !postbackObj) continue;

      const isEcho = Boolean(msgObj?.is_echo);
      const senderId = cleanText(ev?.sender?.id, 120);
      const recipientId = cleanText(ev?.recipient?.id, 120);
      const fbMid = cleanText(msgObj?.mid, 200);
      const replyToMid = cleanText(msgObj?.reply_to?.mid, 200);

      let rawText = cleanText(msgObj?.text || postbackObj?.title || postbackObj?.payload, 2000);
      if (!rawText && Array.isArray(msgObj?.attachments) && msgObj.attachments.length > 0) {
        rawText = '[ফেসবুক থেকে ছবি বা ফাইল পাঠানো হয়েছে]';
      }
      if (!rawText) continue;

      // 1. Handle Page Admin echo (reply typed inside Facebook Page Inbox / Meta Business Suite)
      if (isEcho) {
        if (fbMid && (recentSentFbMids.has(fbMid) || (await chatFindMessageByFbMid(fbMid)))) {
          continue; // Avoid echoing our own outbound API messages
        }

        let targetThread: StoredChatThread | null = null;
        let cleanReplyText = rawText;

        // Priority A: Exact Facebook Swipe/Reply-To match
        if (replyToMid) {
          const origMsg = await chatFindMessageByFbMid(replyToMid);
          if (origMsg) {
            targetThread = await chatFindThreadById(origMsg.threadId);
          }
        }

        // Priority B: Explicit "#101 reply text" prefix
        if (!targetThread) {
          const codeMatch = rawText.match(/^#(\d{2,6})\b[\s:,-]*(.+)$/s);
          if (codeMatch) {
            targetThread = await chatFindThreadByShortCode(codeMatch[1]);
            if (targetThread && codeMatch[2]?.trim()) {
              cleanReplyText = codeMatch[2].trim();
            }
          }
        }

        // Priority C: Reply sent directly to an external Messenger user thread
        if (!targetThread && recipientId && recipientId !== getEffectiveAdminPsid(cfg)) {
          targetThread = await chatFindMessengerThreadByPsid(recipientId);
        }

        // Priority D: Fallback to most recently active open website thread
        if (!targetThread) {
          const allThreads = await chatListThreads(50);
          targetThread =
            allThreads.find((t) => t.source === 'website' && t.status === 'open') ||
            allThreads[0] ||
            null;
        }

        if (targetThread) {
          const ts = new Date().toISOString();
          await chatInsertMessage({
            id: makeId('cmsg'),
            threadId: targetThread.id,
            sender: 'facebook',
            senderName: cfg.pageName || 'ফেসবুক পেজ',
            text: cleanReplyText,
            fbMid: fbMid || undefined,
            createdAt: ts,
          });
          targetThread.lastMessage = cleanReplyText.slice(0, 240);
          targetThread.lastSender = 'facebook';
          targetThread.unreadByVisitor = (targetThread.unreadByVisitor || 0) + 1;
          targetThread.updatedAt = ts;
          await chatSaveThread(targetThread);
        }
        continue;
      }

      // 2. Incoming message sent TO the Page
      // 2A: One-time Admin Messenger Pairing Link Code
      const hasValidLinkCode =
        Boolean(cfg.linkCode) &&
        Boolean(cfg.linkCodeExpiresAt) &&
        new Date(cfg.linkCodeExpiresAt!).getTime() > Date.now();
      const matchedCode =
        hasValidLinkCode &&
        rawText.trim().toUpperCase().includes(cfg.linkCode!.trim().toUpperCase());
      if (matchedCode && senderId) {
        const fetchedPageName = await fetchFacebookPageProfileName();
        cfg = await saveFbBridgeConfig({
          adminPsid: senderId,
          pageName: fetchedPageName || cfg.pageName || 'ফেসবুক পেজ',
          linkCode: undefined,
          linkCodeExpiresAt: undefined,
          lastError: undefined,
        });
        const ack = await sendFacebookMessengerText(
          senderId,
          '✅ চিরকুমার সংঘ বাংলাদেশ ওয়েবসাইট লাইভ চ্যাট সফলভাবে যুক্ত হয়েছে! এখন থেকে ওয়েবসাইটের ভিজিটরদের মেসেজ এখানে আসবে এবং আপনি রিপ্লাই দিলে তা ওয়েবসাইটে পৌঁছে যাবে।',
        );
        if (!ack.ok && ack.error) {
          cfg = await saveFbBridgeConfig({ lastError: ack.error });
        }
        continue;
      }

      // 2B: If the paired Page Admin sends a message to the Page directly
      const adminPsid = getEffectiveAdminPsid(cfg);
      if (adminPsid && senderId === adminPsid) {
        let targetThread: StoredChatThread | null = null;
        let cleanReplyText = rawText;
        if (replyToMid) {
          const orig = await chatFindMessageByFbMid(replyToMid);
          if (orig) targetThread = await chatFindThreadById(orig.threadId);
        }
        if (!targetThread) {
          const codeMatch = rawText.match(/^#(\d{2,6})\b[\s:,-]*(.+)$/s);
          if (codeMatch) {
            targetThread = await chatFindThreadByShortCode(codeMatch[1]);
            if (targetThread && codeMatch[2]?.trim()) {
              cleanReplyText = codeMatch[2].trim();
            }
          }
        }
        if (targetThread) {
          const ts = new Date().toISOString();
          await chatInsertMessage({
            id: makeId('cmsg'),
            threadId: targetThread.id,
            sender: 'facebook',
            senderName: cfg.pageName || 'ফেসবুক পেজ',
            text: cleanReplyText,
            fbMid: fbMid || undefined,
            createdAt: ts,
          });
          targetThread.lastMessage = cleanReplyText.slice(0, 240);
          targetThread.lastSender = 'facebook';
          targetThread.unreadByVisitor = (targetThread.unreadByVisitor || 0) + 1;
          targetThread.updatedAt = ts;
          await chatSaveThread(targetThread);
        }
        continue;
      }

      // 2C: Direct Messenger user messaging the Facebook Page
      if (senderId) {
        let mThread = await chatFindMessengerThreadByPsid(senderId);
        const extras = await loadSiteExtras();
        if (mThread) {
          const mMeta = extras.liveChatThreadMeta?.[mThread.id];
          if (isChatMetaExpired(mMeta)) {
            await chatPurgeThreadWithMeta(mThread.id, extras);
            mThread = null;
          } else if (mMeta?.adminDeletedAt || mMeta?.visitorExpiresAt) {
            const nextMeta = { ...(extras.liveChatThreadMeta || {}) };
            const cleaned: LiveChatThreadMeta = { ...mMeta };
            delete cleaned.adminDeletedAt;
            delete cleaned.visitorExpiresAt;
            if (Object.keys(cleaned).length > 0) {
              nextMeta[mThread.id] = cleaned;
            } else {
              delete nextMeta[mThread.id];
            }
            await saveSiteExtras({ liveChatThreadMeta: nextMeta });
          }
        }
        const ts = new Date().toISOString();
        if (!mThread) {
          const fbName = (await fetchFacebookUserName(senderId)) || 'Messenger ব্যবহারকারী';
          const shortCode = await chatComputeNextShortCode();
          mThread = {
            id: makeId('chat'),
            shortCode,
            visitorTokenHash: hashVisitorToken(`fb:${senderId}:${crypto.randomBytes(12).toString('hex')}`),
            visitorName: fbName,
            source: 'messenger',
            fbPsid: senderId,
            status: 'open',
            lastMessage: rawText.slice(0, 240),
            lastSender: 'visitor',
            unreadByAdmin: 1,
            unreadByVisitor: 0,
            createdAt: ts,
            updatedAt: ts,
            storage: 'primary',
          };
        } else {
          mThread.status = 'open';
          mThread.lastMessage = rawText.slice(0, 240);
          mThread.lastSender = 'visitor';
          mThread.unreadByAdmin = (mThread.unreadByAdmin || 0) + 1;
          mThread.updatedAt = ts;
        }
        await chatSaveThread(mThread);
        await chatInsertMessage({
          id: makeId('cmsg'),
          threadId: mThread.id,
          sender: 'visitor',
          senderName: mThread.visitorName,
          text: rawText,
          fbMid: fbMid || undefined,
          createdAt: ts,
        });
      }
    }
  }

  res.status(200).send('EVENT_RECEIVED');
});

// Admin & Moderator Live Chat Inbox APIs (Divisional moderators strictly see & reply to logged-in members of their own division)
function isThreadAllowedForDivisionalMod(
  divScope: string | null,
  extra: ChatThreadPublicExtra | undefined,
): boolean {
  if (!divScope) return true;
  if (!extra?.memberId) return false; // guest / not logged-in member
  return extra.memberDivision === divScope;
}

app.get('/api/admin/chat/threads', requireSupabase, requireStaff, async (req, res) => {
  const divScope = getDivisionalModScope(res);
  const extras = await chatSweepExpiredThreads(false);
  let [allThreads, cfg] = await Promise.all([chatListThreads(150), getFbBridgeConfig()]);
  const metaMap = extras.liveChatThreadMeta || {};
  // Hide threads deleted from admin's inbox (they stay alive on member's device for 12h
  // and reappear automatically if the member replies within that window).
  const activeThreads = allThreads.filter((t) => {
    const m = metaMap[t.id];
    return !m?.adminDeletedAt && !isChatMetaExpired(m);
  });
  if (!divScope && FB_PAGE_ACCESS_TOKEN && !cfg.pageName) {
    const fetchedPageName = await fetchFacebookPageProfileName();
    if (fetchedPageName) {
      cfg = await saveFbBridgeConfig({ pageName: fetchedPageName });
    }
  }
  const metaByThread = await resolveAdminChatThreadMetaMap(activeThreads);
  const threads = divScope
    ? activeThreads.filter((t) => isThreadAllowedForDivisionalMod(divScope, metaByThread[t.id]))
    : activeThreads;
  res.json({
    threads: threads.map((t) => toPublicChatThread(t, metaByThread[t.id])),
    ...(divScope ? {} : { fbStatus: buildPublicFbStatus(req, cfg) }),
  });
});

app.get('/api/admin/chat/threads/:id/messages', requireSupabase, requireStaff, async (req, res) => {
  const id = cleanText(req.params.id, 80);
  const divScope = getDivisionalModScope(res);
  const knownUpdatedAt = cleanText(req.query.knownUpdatedAt, 60);
  const [thread, extras] = await Promise.all([chatFindThreadById(id), loadSiteExtras()]);
  if (!thread) {
    res.status(404).json({ error: 'চ্যাট কথোপকথন পাওয়া যায়নি' });
    return;
  }
  if (isChatMetaExpired(extras.liveChatThreadMeta?.[id])) {
    await chatPurgeThreadWithMeta(id, extras);
    res.status(404).json({ error: 'চ্যাট কথোপকথনটির মেয়াদ শেষ হয়েছে' });
    return;
  }
  const metaByThread = await resolveAdminChatThreadMetaMap([thread]);
  if (!isThreadAllowedForDivisionalMod(divScope, metaByThread[thread.id])) {
    res.status(403).json({
      error: `আপনি শুধুমাত্র '${divScope}' বিভাগের লগিন করা সদস্যদের চ্যাট দেখতে পারবেন।`,
    });
    return;
  }
  if (knownUpdatedAt && thread.updatedAt === knownUpdatedAt && thread.unreadByAdmin === 0) {
    res.json({
      unchanged: true,
      thread: toPublicChatThread(thread, metaByThread[thread.id]),
    });
    return;
  }
  if (thread.unreadByAdmin > 0) {
    thread.unreadByAdmin = 0;
    await chatSaveThread(thread);
  }
  const messages = await chatListMessages(thread.id);
  res.json({
    thread: toPublicChatThread(thread, metaByThread[thread.id]),
    messages: messages.map(({ fbMid: _m, ...rest }) => rest),
  });
});

app.post('/api/admin/chat/threads/:id/reply', requireSupabase, requireStaff, async (req, res) => {
  const id = cleanText(req.params.id, 80);
  const divScope = getDivisionalModScope(res);
  const text = cleanText(req.body?.text, 1500);
  const safeImage = isSafeDmImage(req.body?.imageUrl);
  const safeAudio = isSafeDmAudio(req.body?.audioUrl);
  if (req.body?.imageUrl && !safeImage) {
    res.status(400).json({ error: 'ছবির ফরম্যাট বা সাইজ গ্রহণযোগ্য নয় (সর্বোচ্চ ~500KB JPG/PNG/WebP)' });
    return;
  }
  if (req.body?.audioUrl && !safeAudio) {
    res.status(400).json({ error: 'ভয়েস মেসেজের ফরম্যাট বা সাইজ গ্রহণযোগ্য নয়' });
    return;
  }
  const msgKind: 'text' | 'image' | 'voice' = safeImage ? 'image' : safeAudio ? 'voice' : 'text';
  const rawDur = Number(req.body?.audioDurationSec);
  const audioDurationSec =
    msgKind === 'voice' && Number.isFinite(rawDur)
      ? Math.max(0, Math.min(300, Math.round(rawDur)))
      : undefined;
  if (!text && msgKind === 'text') {
    res.status(400).json({ error: 'উত্তর, ছবি অথবা ভয়েস দিন' });
    return;
  }
  const previewText =
    text || (msgKind === 'image' ? '📷 ছবি পাঠিয়েছেন' : '🎤 ভয়েস মেসেজ');
  const thread = await chatFindThreadById(id);
  if (!thread) {
    res.status(404).json({ error: 'চ্যাট কথোপকথন পাওয়া যায়নি' });
    return;
  }
  const metaByThread = await resolveAdminChatThreadMetaMap([thread]);
  if (!isThreadAllowedForDivisionalMod(divScope, metaByThread[thread.id])) {
    res.status(403).json({
      error: `আপনি শুধুমাত্র '${divScope}' বিভাগের লগিন করা সদস্যদের চ্যাটে রিপ্লাই দিতে পারবেন।`,
    });
    return;
  }
  const baseAdminName = String(res.locals.adminUser || 'এডমিন');
  const adminName = divScope ? `${baseAdminName} (${divScope} মডারেটর)` : baseAdminName;
  const now = new Date().toISOString();

  let sentFbMid: string | undefined;
  let fbDeliveryError: string | undefined;
  if (thread.source === 'messenger') {
    if (!FB_PAGE_ACCESS_TOKEN) {
      fbDeliveryError = 'সার্ভারে FB_PAGE_ACCESS_TOKEN সেট করা নেই';
    } else if (!thread.fbPsid) {
      fbDeliveryError = 'প্রাপকের Messenger আইডি পাওয়া যায়নি';
    } else {
      const fbRes = await sendFacebookMessengerText(thread.fbPsid, previewText);
      if (fbRes.ok) {
        sentFbMid = fbRes.messageId;
        await saveFbBridgeConfig({ lastForwardedAt: new Date().toISOString(), lastError: undefined });
      } else {
        fbDeliveryError = fbRes.error;
        if (fbRes.error) {
          await saveFbBridgeConfig({ lastError: fbRes.error });
        }
      }
    }
  }

  const msg: StoredChatMessage = {
    id: makeId('cmsg'),
    threadId: thread.id,
    sender: 'admin',
    senderName: adminName,
    text,
    kind: msgKind,
    imageUrl: safeImage,
    audioUrl: safeAudio,
    audioDurationSec,
    fbMid: sentFbMid,
    createdAt: now,
  };
  await chatInsertMessage(msg);

  thread.lastMessage = previewText.slice(0, 240);
  thread.lastSender = 'admin';
  thread.unreadByAdmin = 0;
  thread.unreadByVisitor = (thread.unreadByVisitor || 0) + 1;
  thread.updatedAt = now;
  await chatSaveThread(thread);

  const targetMeta = metaByThread[thread.id];
  const targetDisplayName = targetMeta?.memberName || thread.visitorName || 'সদস্য';
  const mediaLabel = safeImage && safeAudio ? 'ছবি ও ভয়েস' : safeImage ? 'ছবি' : safeAudio ? 'ভয়েস' : '';
  const textSnippet = text ? text.replace(/\s+/g, ' ').slice(0, 80) : '';
  await recordModeratorActivity(res, {
    action: 'create',
    entityType: 'live_chat_reply',
    entityId: thread.id,
    summary: `লাইভ চ্যাটে রিপ্লাই: ${targetDisplayName} (#${thread.shortCode})${
      textSnippet ? ` — "${textSnippet}"` : mediaLabel ? ` (${mediaLabel})` : ''
    }`,
    afterData: {
      threadId: thread.id,
      shortCode: thread.shortCode,
      memberName: targetDisplayName,
      memberNo: targetMeta?.memberNo || null,
      memberDivision: targetMeta?.memberDivision || null,
      hasImage: Boolean(safeImage),
      hasAudio: Boolean(safeAudio),
    },
  });

  res.status(201).json({
    ok: true,
    thread: toPublicChatThread(thread, metaByThread[thread.id]),
    message: {
      id: msg.id,
      threadId: msg.threadId,
      sender: msg.sender,
      senderName: msg.senderName,
      text: msg.text,
      kind: msg.kind,
      imageUrl: msg.imageUrl,
      audioUrl: msg.audioUrl,
      audioDurationSec: msg.audioDurationSec,
      createdAt: msg.createdAt,
    },
    fbDeliveryError,
  });
});

app.put('/api/admin/chat/threads/:id/status', requireSupabase, requireStaff, async (req, res) => {
  const id = cleanText(req.params.id, 80);
  const divScope = getDivisionalModScope(res);
  const status = req.body?.status === 'closed' ? 'closed' : 'open';
  const thread = await chatFindThreadById(id);
  if (!thread) {
    res.status(404).json({ error: 'চ্যাট কথোপকথন পাওয়া যায়নি' });
    return;
  }
  const metaByThread = await resolveAdminChatThreadMetaMap([thread]);
  if (!isThreadAllowedForDivisionalMod(divScope, metaByThread[thread.id])) {
    res.status(403).json({
      error: `আপনি শুধুমাত্র '${divScope}' বিভাগের লগিন করা সদস্যদের চ্যাট আপডেট করতে পারবেন।`,
    });
    return;
  }
  thread.status = status;
  thread.updatedAt = new Date().toISOString();
  await chatSaveThread(thread);
  const statusTargetName = metaByThread[thread.id]?.memberName || thread.visitorName || 'সদস্য';
  await recordModeratorActivity(res, {
    action: 'update',
    entityType: 'live_chat_status',
    entityId: thread.id,
    summary: `লাইভ চ্যাট ${status === 'closed' ? 'সমাপ্ত' : 'পুনরায় খোলা'}: ${statusTargetName} (#${thread.shortCode})`,
    afterData: {
      threadId: thread.id,
      shortCode: thread.shortCode,
      status,
      memberDivision: metaByThread[thread.id]?.memberDivision || null,
    },
  });
  res.json({ ok: true, thread: toPublicChatThread(thread, metaByThread[thread.id]) });
});

app.post('/api/admin/chat/threads/delete-bulk', requireSupabase, requireStaff, async (req, res) => {
  if (getDivisionalModScope(res)) {
    res.status(403).json({ error: 'চ্যাট মুছে ফেলার অনুমতি শুধুমাত্র এডমিনের আছে।' });
    return;
  }
  const rawIds = Array.isArray(req.body?.ids) ? (req.body.ids as string[]) : [];
  if (rawIds.length === 0) {
    res.status(400).json({ error: 'কোনো চ্যাট নির্বাচন করা হয়নি' });
    return;
  }
  const result = await chatSoftDeleteThreadsForAdmin(rawIds);
  if (result.deletedIds.length > 0) {
    await recordModeratorActivity(res, {
      action: 'bulk_remove',
      entityType: 'live_chat_delete',
      entityId: result.deletedIds[0],
      summary: `${result.deletedIds.length} টি লাইভ চ্যাট ইনবক্স থেকে মুছে ফেলেছেন`,
      afterData: { deletedCount: result.deletedIds.length },
    });
  }
  res.json({
    ok: true,
    deletedIds: result.deletedIds,
    deletedCount: result.deletedIds.length,
    expiresAt: result.expiresAt,
  });
});

app.delete('/api/admin/chat/threads/:id', requireSupabase, requireStaff, async (req, res) => {
  if (getDivisionalModScope(res)) {
    res.status(403).json({ error: 'চ্যাট মুছে ফেলার অনুমতি শুধুমাত্র এডমিনের আছে।' });
    return;
  }
  const id = cleanText(req.params.id, 80);
  const result = await chatSoftDeleteThreadsForAdmin([id]);
  if (result.deletedIds.length === 0) {
    res.status(404).json({ error: 'চ্যাট কথোপকথন পাওয়া যায়নি' });
    return;
  }
  await recordModeratorActivity(res, {
    action: 'delete',
    entityType: 'live_chat_delete',
    entityId: id,
    summary: `১ টি লাইভ চ্যাট ইনবক্স থেকে মুছে ফেলেছেন`,
    afterData: { threadId: id },
  });
  res.json({ ok: true, deletedId: id, expiresAt: result.expiresAt });
});

app.post('/api/admin/chat/fb-link-code', requireSupabase, requireSuperAdmin, async (req, res) => {
  const digits = crypto.randomInt(1000, 9999);
  const linkCode = `CKSB-${digits}`;
  const linkCodeExpiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  const cfg = await saveFbBridgeConfig({ linkCode, linkCodeExpiresAt });
  res.json({ ok: true, fbStatus: buildPublicFbStatus(req, cfg) });
});

app.post('/api/admin/chat/fb-unlink', requireSupabase, requireSuperAdmin, async (req, res) => {
  const cfg = await saveFbBridgeConfig({
    adminPsid: undefined,
    linkCode: undefined,
    linkCodeExpiresAt: undefined,
    lastError: undefined,
  });
  res.json({ ok: true, fbStatus: buildPublicFbStatus(req, cfg) });
});

app.post('/api/admin/chat/fb-test', requireSupabase, requireSuperAdmin, async (req, res) => {
  const cfg = await getFbBridgeConfig();
  const adminPsid = getEffectiveAdminPsid(cfg);
  if (!FB_PAGE_ACCESS_TOKEN) {
    res.status(400).json({ error: 'সার্ভারে FB_PAGE_ACCESS_TOKEN সেট করা নেই' });
    return;
  }
  if (!adminPsid) {
    res.status(400).json({ error: 'প্রথমে লিংক কোড দিয়ে ফেসবুক ইনবক্স যুক্ত করুন' });
    return;
  }
  const fbRes = await sendFacebookMessengerText(
    adminPsid,
    '✅ চিরকুমার সংঘ বাংলাদেশ: এটি একটি টেস্ট বার্তা। আপনার ফেসবুক পেজ ইনবক্স ওয়েবসাইটের লাইভ চ্যাটের সাথে যুক্ত আছে!',
  );
  if (!fbRes.ok) {
    await saveFbBridgeConfig({ lastError: fbRes.error });
    res.status(502).json({ error: fbRes.error || 'ফেসবুকে টেস্ট বার্তা পাঠানো যায়নি' });
    return;
  }
  const updated = await saveFbBridgeConfig({
    lastForwardedAt: new Date().toISOString(),
    lastError: undefined,
  });
  res.json({ ok: true, fbStatus: buildPublicFbStatus(req, updated) });
});

// 1-Click link an existing Messenger thread sender as the Page Admin Inbox receiver
app.post('/api/admin/chat/threads/:id/link-as-admin', requireSupabase, requireSuperAdmin, async (req, res) => {
  const id = cleanText(req.params.id, 80);
  const thread = await chatFindThreadById(id);
  if (!thread || thread.source !== 'messenger' || !thread.fbPsid) {
    res.status(400).json({ error: 'এটি বৈধ Messenger কথোপকথন নয়' });
    return;
  }
  const fetchedPageName = await fetchFacebookPageProfileName();
  let cfg = await saveFbBridgeConfig({
    adminPsid: thread.fbPsid,
    pageName: fetchedPageName || 'ফেসবুক পেজ',
    linkCode: undefined,
    linkCodeExpiresAt: undefined,
    lastError: undefined,
  });

  let sendError: string | undefined;
  if (FB_PAGE_ACCESS_TOKEN) {
    const fbRes = await sendFacebookMessengerText(
      thread.fbPsid,
      '✅ চিরকুমার সংঘ বাংলাদেশ: এই মেসেঞ্জার অ্যাকাউন্টটি ওয়েবসাইটের লাইভ চ্যাট এডমিন ইনবক্স হিসেবে যুক্ত করা হয়েছে। এখন থেকে ওয়েবসাইটের নতুন মেসেজ এখানেই পাবেন।',
    );
    if (fbRes.ok) {
      cfg = await saveFbBridgeConfig({ lastForwardedAt: new Date().toISOString(), lastError: undefined });
    } else if (fbRes.error) {
      sendError = fbRes.error;
      cfg = await saveFbBridgeConfig({ lastError: fbRes.error });
    }
  } else {
    sendError = 'সার্ভারে FB_PAGE_ACCESS_TOKEN সেট করা নেই';
    cfg = await saveFbBridgeConfig({ lastError: sendError });
  }

  res.json({ ok: !sendError, fbStatus: buildPublicFbStatus(req, cfg), sendError });
});

// --- Bulk Notice (Email & WhatsApp) ---

function getBulkChannelEnv() {
  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  const smtpUser = (process.env.SMTP_USER || '').trim();
  const explicitSmtpHost = (process.env.SMTP_HOST || '').trim();
  const smtpHost =
    explicitSmtpHost ||
    (/@(?:gmail|googlemail)\.com$/i.test(smtpUser) ? 'smtp.gmail.com' : '');
  const smtpPort = Number(process.env.SMTP_PORT || 465) || 465;
  const rawSmtpPass = (process.env.SMTP_PASS || '').trim();
  const smtpPass = /gmail|googlemail/i.test(smtpHost)
    ? rawSmtpPass.replace(/\s+/g, '')
    : rawSmtpPass;
  const emailFrom = (
    process.env.EMAIL_FROM ||
    (smtpUser ? `চিরকুমার সংঘ বাংলাদেশ <${smtpUser}>` : '') ||
    (resendKey ? 'চিরকুমার সংঘ বাংলাদেশ <onboarding@resend.dev>' : '')
  ).trim();
  const waToken = (process.env.WHATSAPP_ACCESS_TOKEN || '').trim();
  const waPhoneNumberId = (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  const waTemplateName = (process.env.WHATSAPP_TEMPLATE_NAME || '').trim();

  const emailProvider: 'resend' | 'smtp' | 'none' =
    resendKey && emailFrom
      ? 'resend'
      : smtpHost && smtpUser && smtpPass
        ? 'smtp'
        : 'none';

  return {
    resendKey,
    smtpHost,
    smtpPort,
    smtpUser,
    smtpPass,
    emailFrom,
    emailProvider,
    emailConfigured: emailProvider !== 'none',
    waToken,
    waPhoneNumberId,
    waTemplateName,
    whatsappConfigured: Boolean(waToken && waPhoneNumberId),
  };
}

function normalizeServerBdPhone(raw: unknown): string | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const bnMap: Record<string, string> = {
    '০': '0',
    '১': '1',
    '২': '2',
    '৩': '3',
    '৪': '4',
    '৫': '5',
    '৬': '6',
    '৭': '7',
    '৮': '8',
    '৯': '9',
  };
  const ascii = String(raw).replace(/[০-৯]/g, (d) => bnMap[d] || d);
  const digits = ascii.replace(/\D/g, '');
  if (!digits) return null;
  if (/^01\d{9}$/.test(digits)) return `88${digits}`;
  if (/^1\d{9}$/.test(digits)) return `880${digits}`;
  if (/^8801\d{9}$/.test(digits)) return digits;
  if (/^[1-9]\d{9,14}$/.test(digits)) return digits;
  return null;
}

const OFFICIAL_WEBSITE_URL = 'https://cirokumar.vercel.app';
const OFFICIAL_FACEBOOK_URL = 'https://www.facebook.com/cirokumarsanghabd';
const OFFICIAL_MESSAGE_FOOTER = `চিরকুমার সংঘ বাংলাদেশ\nওয়েবসাইট: ${OFFICIAL_WEBSITE_URL}\nফেসবুক পেজ: ${OFFICIAL_FACEBOOK_URL}`;

function hasOfficialFooterUrls(text: string): boolean {
  return text.includes(OFFICIAL_WEBSITE_URL) && text.includes(OFFICIAL_FACEBOOK_URL);
}

function appendOfficialFooter(raw: string, viewUrl?: string): string {
  const safeView =
    viewUrl && isSafeHttpUrl(viewUrl) && !raw.includes(viewUrl) ? viewUrl.trim() : '';
  let body = raw.trim();
  if (safeView) {
    body = body ? `${body}\n\nView: ${safeView}` : `View: ${safeView}`;
  }
  if (hasOfficialFooterUrls(body)) return body;
  return body ? `${body}\n\n${OFFICIAL_MESSAGE_FOOTER}` : OFFICIAL_MESSAGE_FOOTER;
}

function formatBulkEmailHtml(subject: string, message: string, viewUrl?: string): string {
  const safeSubject = escapeHtmlAttr(subject);
  const safeView = viewUrl && isSafeHttpUrl(viewUrl) ? viewUrl.trim() : '';
  const safeParagraphs = message
    .split(/\r?\n/)
    .map((line) => (line.trim() ? `<p style="margin:0 0 10px 0;">${escapeHtmlAttr(line)}</p>` : '<br/>'))
    .join('');
  const viewButtonHtml = safeView
    ? `
      <div style="margin:18px 0 6px 0;">
        <a href="${escapeHtmlAttr(safeView)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background:#1d4ed8;color:#ffffff;font-size:14px;font-weight:700;padding:10px 24px;border-radius:8px;text-decoration:none;">View</a>
      </div>`
    : '';
  const footerHtml = hasOfficialFooterUrls(message)
    ? ''
    : `
      <hr style="border:none;border-top:1px solid #e2e8f0;margin:20px 0 12px 0;" />
      <p style="font-size:13px;font-weight:700;color:#0f172a;margin:0 0 6px 0;">চিরকুমার সংঘ বাংলাদেশ</p>
      <p style="font-size:13px;color:#334155;margin:0 0 4px 0;">ওয়েবসাইট: <a href="${OFFICIAL_WEBSITE_URL}" style="color:#1d4ed8;text-decoration:none;">${OFFICIAL_WEBSITE_URL}</a></p>
      <p style="font-size:13px;color:#334155;margin:0;">ফেসবুক পেজ: <a href="${OFFICIAL_FACEBOOK_URL}" style="color:#1d4ed8;text-decoration:none;">${OFFICIAL_FACEBOOK_URL}</a></p>`;
  return `<!doctype html>
<html lang="bn">
  <body style="font-family:sans-serif;background:#f8fafc;color:#0f172a;padding:20px;margin:0;">
    <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:24px;">
      <p style="font-size:12px;font-weight:700;color:#1d4ed8;margin:0 0 8px 0;">চিরকুমার সংঘ বাংলাদেশ · অফিশিয়াল নোটিশ</p>
      <h2 style="font-size:18px;margin:0 0 16px 0;color:#0f172a;">${safeSubject}</h2>
      <div style="font-size:15px;line-height:1.65;color:#1e293b;">${safeParagraphs}</div>${viewButtonHtml}${footerHtml}
    </div>
  </body>
</html>`;
}

app.get('/api/admin/bulk-channels', requireSupabase, requireStaff, (_req, res) => {
  const divScope = getDivisionalModScope(res);
  const env = getBulkChannelEnv();
  res.json({
    emailConfigured: env.emailConfigured,
    emailProvider: env.emailProvider,
    whatsappConfigured: divScope ? false : env.whatsappConfigured,
    defaultTemplateName: env.waTemplateName || 'hello_world',
    scopedDivision: divScope || null,
  });
});

app.post('/api/admin/bulk-email', requireSupabase, requireStaff, async (req, res) => {
  const divScope = getDivisionalModScope(res);
  const env = getBulkChannelEnv();
  if (!env.emailConfigured) {
    res.status(400).json({
      configured: false,
      error:
        'সার্ভারে SMTP বা Resend ইমেইল সেটআপ করা নেই। পরিবেশ ভ্যারিয়েবল সেট করুন অথবা নিচের Gmail/BCC বাটন ব্যবহার করুন।',
    });
    return;
  }

  const subject = cleanText(req.body?.subject, 200);
  const message = cleanText(req.body?.message, 10000);
  const rawViewUrl = cleanText(req.body?.viewUrl, 500);
  const safeViewUrl = rawViewUrl && isSafeHttpUrl(rawViewUrl) ? rawViewUrl : undefined;
  const sendToAll = Boolean(req.body?.sendToAll);
  const rawMemberIds = Array.isArray(req.body?.memberIds) ? req.body.memberIds : [];
  const memberIds: string[] = Array.from(
    new Set<string>(
      rawMemberIds
        .filter((v: unknown): v is string => typeof v === 'string')
        .map((s: string) => cleanText(s, 80))
        .filter(Boolean),
    ),
  ).slice(0, 2500);

  if (!subject || !message) {
    res.status(400).json({ error: 'ইমেইলের বিষয় ও বার্তা উভয়ই প্রয়োজন' });
    return;
  }
  if (!sendToAll && memberIds.length === 0) {
    res.status(400).json({ error: 'অন্তত একজন সদস্য নির্বাচন করুন' });
    return;
  }

  let query = supabase!.from('members').select('id, email, area').not('email', 'is', null);
  if (!sendToAll && memberIds.length <= 500) {
    query = query.in('id', memberIds);
  }
  const { data: rows, error: dbErr } = await query.limit(2500);
  if (dbErr) {
    res.status(500).json({ error: 'সদস্যদের ইমেইল তালিকা আনা যায়নি' });
    return;
  }

  const allowedSet = sendToAll ? null : new Set(memberIds);
  const emailSet = new Set<string>();
  for (const row of rows || []) {
    if (allowedSet && !allowedSet.has(String(row.id))) continue;
    if (divScope) {
      const rowDiv = detectDivisionFromMemberArea(row.area);
      if (rowDiv !== divScope) {
        if (!sendToAll) {
          res.status(403).json({
            error: `বিভাগীয় মডারেটর শুধুমাত্র ${divScope} বিভাগের সদস্যদের কাছে ইমেইল পাঠাতে পারবেন।`,
          });
          return;
        }
        continue;
      }
    }
    const em = cleanText(row.email, 160).toLowerCase();
    if (em && isValidEmail(em)) {
      emailSet.add(em);
    }
  }

  const recipients = Array.from(emailSet);
  if (recipients.length === 0) {
    res.status(400).json({
      error: divScope
        ? `${divScope} বিভাগের নির্বাচিত সদস্যদের মধ্যে কোনো বৈধ ইমেইল পাওয়া যায়নি`
        : 'নির্বাচিত সদস্যদের মধ্যে কোনো বৈধ ইমেইল পাওয়া যায়নি',
    });
    return;
  }

  const textWithFooter = appendOfficialFooter(message, safeViewUrl);
  const html = formatBulkEmailHtml(subject, message, safeViewUrl);
  const batchSize = 40;
  let sentCount = 0;
  let failedCount = 0;
  let lastError = '';

  if (env.emailProvider === 'resend') {
    for (let i = 0; i < recipients.length; i += batchSize) {
      const batch = recipients.slice(i, i + batchSize);
      try {
        const resp = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${env.resendKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: env.emailFrom,
            to: [env.emailFrom],
            bcc: batch,
            subject,
            text: textWithFooter,
            html,
          }),
        });
        if (resp.ok) {
          sentCount += batch.length;
        } else {
          failedCount += batch.length;
          const errJson = (await resp.json().catch(() => ({}))) as { message?: string };
          lastError = errJson?.message || `HTTP ${resp.status}`;
        }
      } catch (e: any) {
        failedCount += batch.length;
        lastError = String(e?.message || 'নেটওয়ার্ক ত্রুটি');
      }
    }
  } else {
    const transporter = nodemailer.createTransport({
      host: env.smtpHost,
      port: env.smtpPort,
      secure: env.smtpPort === 465,
      auth: {
        user: env.smtpUser,
        pass: env.smtpPass,
      },
    });
    for (let i = 0; i < recipients.length; i += batchSize) {
      const batch = recipients.slice(i, i + batchSize);
      try {
        await transporter.sendMail({
          from: env.emailFrom || env.smtpUser,
          to: env.emailFrom || env.smtpUser,
          bcc: batch,
          subject,
          text: textWithFooter,
          html,
        });
        sentCount += batch.length;
      } catch (e: any) {
        failedCount += batch.length;
        lastError = String(e?.message || 'SMTP ত্রুটি');
      }
    }
  }

  if (sentCount > 0 || failedCount > 0) {
    await recordModeratorActivity(res, {
      action: 'bulk_add',
      entityType: 'bulk_email',
      entityId: makeId('bmail'),
      summary: `${divScope ? `[${divScope} বিভাগ] ` : ''}বাল্ক ইমেইল (${sentCount} সফল${
        failedCount > 0 ? `, ${failedCount} ব্যর্থ` : ''
      }): "${subject.slice(0, 90)}"`,
      afterData: {
        subject: subject.slice(0, 120),
        totalRecipients: recipients.length,
        sentCount,
        failedCount,
        division: divScope || null,
      },
    });
  }

  if (sentCount === 0 && failedCount > 0) {
    res.status(502).json({
      error: `ইমেইল পাঠানো যায়নি: ${lastError || 'SMTP/API কনফিগারেশন যাচাই করুন'}`,
      sentCount,
      failedCount,
    });
    return;
  }

  res.json({
    ok: true,
    totalRecipients: recipients.length,
    sentCount,
    failedCount,
    lastError: lastError || undefined,
  });
});

// --- Transactional Email Helper & Member Authentication ---

async function sendTransactionalEmail(opts: {
  to: string;
  subject: string;
  text: string;
  viewUrl?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const env = getBulkChannelEnv();
  if (!env.emailConfigured) {
    return {
      ok: false,
      error: 'সার্ভারে ইমেইল সার্ভিস (SMTP/Resend) কনফিগার করা নেই।',
    };
  }
  const textWithFooter = appendOfficialFooter(opts.text, opts.viewUrl);
  const html = formatBulkEmailHtml(opts.subject, opts.text, opts.viewUrl);

  if (env.emailProvider === 'resend') {
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: env.emailFrom,
          to: [opts.to],
          subject: opts.subject,
          text: textWithFooter,
          html,
        }),
      });
      if (resp.ok) return { ok: true };
      const errJson = (await resp.json().catch(() => ({}))) as { message?: string };
      return { ok: false, error: errJson?.message || `HTTP ${resp.status}` };
    } catch (e: any) {
      return { ok: false, error: String(e?.message || 'নেটওয়ার্ক ত্রুটি') };
    }
  }

  try {
    const transporter = nodemailer.createTransport({
      host: env.smtpHost,
      port: env.smtpPort,
      secure: env.smtpPort === 465,
      auth: {
        user: env.smtpUser,
        pass: env.smtpPass,
      },
    });
    await transporter.sendMail({
      from: env.emailFrom || env.smtpUser,
      to: opts.to,
      subject: opts.subject,
      text: textWithFooter,
      html,
    });
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: String(e?.message || 'SMTP ত্রুটি') };
  }
}

function sendMemberEventEmailNotification(opts: {
  recipientEmail: unknown;
  subject: string;
  text: string;
  viewUrl?: string;
}) {
  const email = typeof opts.recipientEmail === 'string' ? opts.recipientEmail.trim() : '';
  if (!email || !isValidEmail(email)) return;
  const env = getBulkChannelEnv();
  if (!env.emailConfigured) return;
  void sendTransactionalEmail({
    to: email,
    subject: opts.subject,
    text: opts.text,
    viewUrl: opts.viewUrl || `${OFFICIAL_WEBSITE_URL}/member/dashboard`,
  }).catch(() => undefined);
}

function generateReadablePassword(length = 8): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += chars[crypto.randomInt(0, chars.length)];
  }
  return out;
}

async function findMemberByMemberNoInput(rawInput: unknown): Promise<Record<string, any> | null> {
  if (!supabase) return null;
  const normalized = normalizeAsciiDigits(rawInput)
    .trim()
    .replace(/\s*-\s*/g, '-')
    .replace(/\s+/g, '');
  if (!normalized || normalized.length > 40) return null;

  const { data: exactRows } = await supabase
    .from('members')
    .select('*')
    .ilike('member_no', normalized)
    .limit(3);
  if (exactRows && exactRows.length > 0) {
    return exactRows[0] as Record<string, any>;
  }

  if (/^\d{1,6}$/.test(normalized)) {
    const { data: prefRows } = await supabase
      .from('members')
      .select('*')
      .ilike('member_no', `CKS-${normalized}`)
      .limit(3);
    if (prefRows && prefRows.length > 0) {
      return prefRows[0] as Record<string, any>;
    }
  }
  return null;
}

function getMemberDefaultPassword(memberNo?: string): string {
  const digits = normalizeAsciiDigits(String(memberNo || '')).replace(/\D+/g, '');
  return digits || MEMBER_DEFAULT_PASSWORD;
}

function verifyMemberPassword(
  memberId: string,
  candidatePassword: string,
  extras: StoredSiteExtras,
  memberNo?: string,
): { valid: boolean; usingDefaultPassword: boolean } {
  const storedHash = extras.memberAuthHashes?.[memberId];
  const normalizedCandidate = normalizeAsciiDigits(candidatePassword).trim();
  if (!normalizedCandidate) {
    return { valid: false, usingDefaultPassword: !storedHash };
  }
  if (storedHash) {
    return {
      valid: verifyPasswordScrypt(normalizedCandidate, storedHash),
      usingDefaultPassword: false,
    };
  }
  const expectedDefault = getMemberDefaultPassword(memberNo);
  return {
    valid: verifyConstantTime(normalizedCandidate, expectedDefault),
    usingDefaultPassword: true,
  };
}

app.get('/api/member-auth/session', async (req, res) => {
  if (!supabase) {
    res.json({ configured: false, authenticated: false, member: null, usingDefaultPassword: false });
    return;
  }
  const session = await resolveMemberSessionWithMeta(req);
  if (!session) {
    res.json({ configured: true, authenticated: false, member: null, usingDefaultPassword: false });
    return;
  }
  if (session.viaCookie && session.exp - Date.now() < SESSION_TTL_MS * 0.75) {
    setMemberSessionCookie(
      req,
      res,
      signMemberSessionToken(
        String(session.memberRow.id),
        String(session.memberRow.member_no),
        session.ver,
      ),
    );
  }
  const token = signMemberSessionToken(
    String(session.memberRow.id),
    String(session.memberRow.member_no),
    session.ver,
  );
  res.json({
    configured: true,
    authenticated: true,
    token,
    member: mapMemberRow(
      session.memberRow,
      true,
      true,
      session.extras.memberBloodGroups,
      session.extras.memberUsernames,
      session.extras.memberReferrals,
    ),
    usingDefaultPassword: session.usingDefaultPassword,
  });
});

app.post(
  '/api/member-auth/login',
  requireSupabase,
  rateLimit('member_login', 15, 60_000),
  async (req, res) => {
    const memberNoInput = cleanText(req.body?.memberNo, 40);
    const passwordInput = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!memberNoInput || !passwordInput.trim()) {
      res.status(400).json({ error: 'অনুগ্রহ করে সদস্য নম্বর ও পাসওয়ার্ড লিখুন' });
      return;
    }

    const memberRow = await findMemberByMemberNoInput(memberNoInput);
    if (!memberRow) {
      res.status(401).json({ error: 'সদস্য নম্বর বা পাসওয়ার্ড সঠিক নয়' });
      return;
    }

    const extras = await loadSiteExtras(true);
    const memberId = String(memberRow.id);
    const check = verifyMemberPassword(
      memberId,
      passwordInput,
      extras,
      String(memberRow.member_no || ''),
    );
    if (!check.valid) {
      res.status(401).json({ error: 'সদস্য নম্বর বা পাসওয়ার্ড সঠিক নয়' });
      return;
    }

    const ver = Number(extras.memberAuthVersions?.[memberId] || 1);
    const token = signMemberSessionToken(memberId, String(memberRow.member_no), ver);
    setMemberSessionCookie(req, res, token);
    touchMemberPresence(memberId);

    res.json({
      ok: true,
      token,
      member: mapMemberRow(
        memberRow,
        true,
        true,
        extras.memberBloodGroups,
        extras.memberUsernames,
        extras.memberReferrals,
      ),
      usingDefaultPassword: check.usingDefaultPassword,
    });
  },
);

app.post('/api/member-auth/logout', (req, res) => {
  clearMemberSessionCookie(req, res);
  res.json({ ok: true });
});

app.post(
  '/api/member-auth/change-password',
  requireSupabase,
  requireMember,
  rateLimit('member_pw_change', 12, 60_000),
  async (req, res) => {
    const session = res.locals.memberSession as NonNullable<
      Awaited<ReturnType<typeof resolveMemberSessionWithMeta>>
    >;
    const currentPassword =
      typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = normalizeAsciiDigits(req.body?.newPassword).trim();

    if (!currentPassword.trim() || !newPassword) {
      res.status(400).json({ error: 'বর্তমান এবং নতুন পাসওয়ার্ড উভয়ই লিখুন' });
      return;
    }
    if (newPassword.length < 4 || newPassword.length > 100) {
      res.status(400).json({ error: 'নতুন পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে' });
      return;
    }

    const memberId = String(session.memberRow.id);
    const check = verifyMemberPassword(
      memberId,
      currentPassword,
      session.extras,
      String(session.memberRow.member_no || ''),
    );
    if (!check.valid) {
      res.status(401).json({ error: 'বর্তমান পাসওয়ার্ড সঠিক নয়' });
      return;
    }

    const latestExtras = await loadSiteExtras();
    const nextVer = Number(latestExtras.memberAuthVersions?.[memberId] || 1) + 1;
    const nextHashes = {
      ...(latestExtras.memberAuthHashes || {}),
      [memberId]: hashPasswordScrypt(newPassword),
    };
    const nextVersions = { ...(latestExtras.memberAuthVersions || {}), [memberId]: nextVer };
    const nextResets = { ...(latestExtras.memberPinResets || {}) };
    delete nextResets[memberId];

    const saved = await saveSiteExtras({
      memberAuthHashes: nextHashes,
      memberAuthVersions: nextVersions,
      memberPinResets: nextResets,
    });
    if (!saved) {
      res.status(500).json({ error: 'পাসওয়ার্ড পরিবর্তন সংরক্ষণ করা যায়নি' });
      return;
    }

    const newToken = signMemberSessionToken(memberId, String(session.memberRow.member_no), nextVer);
    setMemberSessionCookie(req, res, newToken);
    res.json({ ok: true, token: newToken, usingDefaultPassword: false });
  },
);

app.post(
  '/api/member-auth/forgot-request',
  requireSupabase,
  rateLimit('member_forgot_req', 6, 10 * 60_000),
  async (req, res) => {
    const memberNoInput = cleanText(req.body?.memberNo, 40);
    if (!memberNoInput) {
      res.status(400).json({ error: 'অনুগ্রহ করে আপনার সদস্য নম্বর লিখুন' });
      return;
    }

    const memberRow = await findMemberByMemberNoInput(memberNoInput);
    if (!memberRow) {
      res.status(404).json({ error: 'এই সদস্য নম্বরের কোনো সদস্য পাওয়া যায়নি' });
      return;
    }

    const email = cleanText(memberRow.email, 160);
    if (!email || !isValidEmail(email)) {
      res.status(400).json({
        noEmail: true,
        error:
          'আপনার প্রোফাইলে কোনো সঠিক ইমেইল সংরক্ষিত নেই। অনুগ্রহ করে লাইভ চ্যাটে এডমিনকে মেসেজ দিন — এডমিন ইমেইল যুক্ত করে নতুন পাসওয়ার্ড সেট করে দেবেন।',
      });
      return;
    }

    const env = getBulkChannelEnv();
    if (!env.emailConfigured) {
      res.status(503).json({
        emailUnconfigured: true,
        error:
          'সার্ভারে স্বয়ংক্রিয় ইমেইল সার্ভিস এই মুহূর্তে চালু নেই। অনুগ্রহ করে লাইভ চ্যাটে এডমিনকে মেসেজ দিন — এডমিন নতুন পাসওয়ার্ড সেট করে দেবেন।',
      });
      return;
    }

    const memberId = String(memberRow.id);
    const extras = await loadSiteExtras();
    const existingReset = extras.memberPinResets?.[memberId];
    const now = Date.now();
    if (existingReset && now - existingReset.requestedAt < 60_000) {
      const waitSec = Math.ceil((60_000 - (now - existingReset.requestedAt)) / 1000);
      res.status(429).json({
        error: `অনুগ্রহ করে ${waitSec} সেকেন্ড পর আবার নতুন পাসওয়ার্ড পাঠানোর চেষ্টা করুন।`,
      });
      return;
    }

    const newPassword = generateReadablePassword(8);
    const emailResult = await sendTransactionalEmail({
      to: email,
      subject: `নতুন লগইন পাসওয়ার্ড (${memberRow.member_no}) — চিরকুমার সংঘ বাংলাদেশ`,
      text: [
        `আসসালামু আলাইকুম ${memberRow.name},`,
        '',
        `আপনার সদস্য অ্যাকাউন্টের (${memberRow.member_no}) পাসওয়ার্ড রিসেট করা হয়েছে। আপনার নতুন লগইন তথ্য নিচে দেওয়া হলো:`,
        '',
        `সদস্য নম্বর: ${memberRow.member_no}`,
        `নতুন পাসওয়ার্ড: ${newPassword}`,
        '',
        'লগইন করার পর সদস্য ড্যাশবোর্ড থেকে আপনি চাইলে পাসওয়ার্ডটি আবার পরিবর্তন করতে পারবেন।',
        '',
        'আপনি যদি এই অনুরোধ না করে থাকেন তবে দ্রুত লাইভ চ্যাটে এডমিনের সাথে যোগাযোগ করুন।',
      ].join('\n'),
      viewUrl: `${OFFICIAL_WEBSITE_URL}/member/login`,
    });

    if (!emailResult.ok) {
      res.status(502).json({
        error: `নতুন পাসওয়ার্ড ইমেইলে পাঠানো যায়নি: ${emailResult.error || 'দয়া করে লাইভ চ্যাটে এডমিনের সাথে যোগাযোগ করুন।'}`,
      });
      return;
    }

    const nextVer = Number(extras.memberAuthVersions?.[memberId] || 1) + 1;
    const nextHashes = {
      ...(extras.memberAuthHashes || {}),
      [memberId]: hashPasswordScrypt(newPassword),
    };
    const nextVersions = { ...(extras.memberAuthVersions || {}), [memberId]: nextVer };
    const nextResets = {
      ...(extras.memberPinResets || {}),
      [memberId]: {
        pinHash: '',
        expiresAt: 0,
        attempts: 0,
        requestedAt: now,
        targetEmail: email,
      },
    };

    const saved = await saveSiteExtras({
      memberAuthHashes: nextHashes,
      memberAuthVersions: nextVersions,
      memberPinResets: nextResets,
    });
    if (!saved) {
      res.status(500).json({ error: 'নতুন পাসওয়ার্ড সংরক্ষণ করা যায়নি' });
      return;
    }

    res.json({
      ok: true,
      maskedEmail: maskEmailAddress(email),
      memberNo: memberRow.member_no,
    });
  },
);

app.post(
  '/api/member-auth/forgot-verify',
  requireSupabase,
  (_req, res) => {
    res.status(410).json({
      error: 'পিন যাচাইয়ের প্রয়োজন নেই — পাসওয়ার্ড রিসেট থেকে সরাসরি ইমেইলে নতুন পাসওয়ার্ড নিন।',
    });
  },
);

// Public: Look up member number by exact email address (rate-limited, minimal safe response)
app.post(
  '/api/member-auth/find-member-by-email',
  requireSupabase,
  rateLimit('member_find_email', 10, 10 * 60_000),
  async (req, res) => {
    const emailInput = cleanText(req.body?.email, 160).toLowerCase();
    if (!emailInput || !isValidEmail(emailInput)) {
      res.status(400).json({ error: 'অনুগ্রহ করে একটি সঠিক ইমেইল ঠিকানা লিখুন' });
      return;
    }

    const { data: rows, error } = await supabase!
      .from('members')
      .select('id, member_no, name, email')
      .ilike('email', emailInput)
      .limit(5);

    if (error) {
      if (isD1QuotaError(error)) {
        res.status(503).json({
          quotaExceeded: true,
          error:
            'Cloudflare D1 ফ্রি প্ল্যানের দৈনিক সীমা শেষ হয়ে গেছে। রাত ১২:০০ UTC-তে রিসেট হলে আবার চেষ্টা করুন।',
        });
        return;
      }
      res.status(500).json({ error: 'ইমেইল যাচাই করা যায়নি, একটু পর চেষ্টা করুন' });
      return;
    }

    const matches = (rows || [])
      .filter((r: any) => String(r?.email || '').trim().toLowerCase() === emailInput)
      .map((r: any) => ({
        memberNo: String(r.member_no || ''),
        name: String(r.name || ''),
      }))
      .filter((m) => m.memberNo);

    if (matches.length === 0) {
      res.status(404).json({
        error:
          'এই ইমেইল ঠিকানায় কোনো সদস্য পাওয়া যায়নি। আপনি যদি অন্য ইমেইল ব্যবহার করে থাকেন তা দিয়ে চেষ্টা করুন অথবা লাইভ চ্যাটে এডমিনকে জানান।',
      });
      return;
    }

    res.json({ ok: true, matches });
  },
);

// Public helper: normalize Bangladesh phone numbers for exact comparison
function normalizePhoneDigitsForMatch(raw: unknown): string {
  const bnToEn = String(raw || '').replace(/[০-৯]/g, (d) =>
    String('০১২৩৪৫৬৭৮৯'.indexOf(d)),
  );
  const digits = bnToEn.replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('880') && digits.length === 13) return `0${digits.slice(3)}`;
  if (digits.length === 10 && digits.startsWith('1')) return `0${digits}`;
  return digits;
}

async function findMemberByPhoneOrEmail(identifier: string): Promise<Record<string, any> | null> {
  const trimmed = identifier.trim();
  if (!trimmed) return null;

  // Helper to fetch photo_url only for the single matched member (avoids heavy scans)
  const attachPhotoIfMissing = async (row: Record<string, any>) => {
    if (typeof row.photo_url === 'string' && row.photo_url) return row;
    const { data: photoRow } = await supabase!
      .from('members')
      .select('photo_url, photo_visible')
      .eq('id', String(row.id))
      .maybeSingle();
    return photoRow ? { ...row, ...photoRow } : row;
  };

  // 1. Try email match first (narrow projection, capped limit)
  if (trimmed.includes('@') && isValidEmail(trimmed.toLowerCase())) {
    const lowerEmail = trimmed.toLowerCase();
    const { data: rows } = await supabase!
      .from('members')
      .select('id, member_no, name, email, phone')
      .ilike('email', lowerEmail)
      .limit(10);
    if (Array.isArray(rows)) {
      const exact = rows.find(
        (r: any) => String(r?.email || '').trim().toLowerCase() === lowerEmail,
      );
      if (exact) return attachPhotoIfMissing(exact as Record<string, any>);
    }
    return null;
  }

  // 2. Targeted phone lookup (ASCII & Bengali tail digits — zero full-table scan!)
  const targetPhone = normalizePhoneDigitsForMatch(trimmed);
  if (targetPhone.length >= 9) {
    const asciiTail = targetPhone.slice(-8);
    const bnDigits = '০১২৩৪৫৬৭৮৯';
    const bnTail = asciiTail.replace(/\d/g, (d) => bnDigits[Number(d)] || d);
    const candidateTails = asciiTail === bnTail ? [asciiTail] : [asciiTail, bnTail];

    for (const tail of candidateTails) {
      const { data: rows } = await supabase!
        .from('members')
        .select('id, member_no, name, email, phone')
        .ilike('phone', `%${tail}%`)
        .limit(20);
      if (Array.isArray(rows)) {
        const exact = rows.find((r: any) => normalizePhoneDigitsForMatch(r?.phone) === targetPhone);
        if (exact) return attachPhotoIfMissing(exact as Record<string, any>);
      }
    }
  }

  return null;
}

// Public: Step 1 of Self-Service Password Reset — find member by phone OR email & show safe preview (memberNo, name, photo)
app.post(
  '/api/member-auth/lookup-for-reset',
  requireSupabase,
  rateLimit('member_reset_lookup', 15, 10 * 60_000),
  async (req, res) => {
    const identifier = cleanText(req.body?.identifier, 160);
    if (!identifier) {
      res.status(400).json({ error: 'অনুগ্রহ করে আপনার ফোন নম্বর অথবা ইমেইল লিখুন' });
      return;
    }

    const row = await findMemberByPhoneOrEmail(identifier);
    if (!row) {
      res.status(404).json({
        error:
          'এই ফোন নম্বর বা ইমেইলে কোনো সদস্য পাওয়া যায়নি। সঠিক তথ্য দিয়ে আবার চেষ্টা করুন অথবা এডমিনকে মেসেজ দিয়ে সদস্য নম্বর খুঁজুন।',
      });
      return;
    }

    const id = String(row.id);
    const hasEmail = Boolean(row.email && isValidEmail(String(row.email).trim()));
    res.json({
      ok: true,
      member: {
        id,
        memberNo: String(row.member_no || ''),
        name: String(row.name || 'সদস্য'),
        photoUrl: row.photo_url ? `/api/media/member/${encodeURIComponent(id)}` : undefined,
        hasEmail,
      },
    });
  },
);

// Public: Step 2 of Self-Service Password Reset — set custom password (or reset to default '1234' if omitted) & send email notice
app.post(
  '/api/member-auth/confirm-reset-default',
  requireSupabase,
  rateLimit('member_reset_confirm', 10, 10 * 60_000),
  async (req, res) => {
    const memberId = cleanText(req.body?.memberId, 80);
    const identifier = cleanText(req.body?.identifier, 160);
    const rawNewPassword =
      typeof req.body?.newPassword === 'string'
        ? normalizeAsciiDigits(req.body.newPassword).trim()
        : '';
    if (!memberId || !identifier) {
      res.status(400).json({ error: 'তথ্য অসম্পূর্ণ — অনুগ্রহ করে আবার চেষ্টা করুন' });
      return;
    }
    const isCustomPassword = rawNewPassword.length > 0;
    if (isCustomPassword && (rawNewPassword.length < 4 || rawNewPassword.length > 100)) {
      res.status(400).json({ error: 'নতুন পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে' });
      return;
    }

    const row = await findMemberByPhoneOrEmail(identifier);
    if (!row || String(row.id) !== memberId) {
      res.status(403).json({ error: 'পরিচয় যাচাই করা যায়নি — আবার চেষ্টা করুন' });
      return;
    }

    const extras = await loadSiteExtras(true);
    const nextHashes = { ...(extras.memberAuthHashes || {}) };
    const nextVersions = { ...(extras.memberAuthVersions || {}) };
    const nextResets = { ...(extras.memberPinResets || {}) };
    if (isCustomPassword) {
      nextHashes[memberId] = hashPasswordScrypt(rawNewPassword);
    } else {
      delete nextHashes[memberId];
    }
    delete nextResets[memberId];
    nextVersions[memberId] = Number(nextVersions[memberId] || 1) + 1;

    const nowIso = new Date().toISOString();
    const existingReqs = Array.isArray(extras.passwordResetRequests)
      ? extras.passwordResetRequests
      : [];
    const nextRequests = existingReqs.map((r) =>
      r.memberId === memberId && r.status === 'pending'
        ? { ...r, status: 'resolved' as const, resolvedAt: nowIso, resolvedBy: 'self_reset' }
        : r,
    );

    const saved = await saveSiteExtras({
      memberAuthHashes: nextHashes,
      memberAuthVersions: nextVersions,
      memberPinResets: nextResets,
      passwordResetRequests: nextRequests,
    });
    if (!saved) {
      res.status(500).json({ error: 'পাসওয়ার্ড রিসেট করা যায়নি, একটু পর চেষ্টা করুন' });
      return;
    }

    const memberNo = String(row.member_no || '');
    const memberName = String(row.name || 'সদস্য');
    const rawEmail = String(row.email || '').trim();
    let emailSent = false;
    let maskedEmail: string | undefined;

    if (rawEmail && isValidEmail(rawEmail)) {
      maskedEmail = maskEmailAddress(rawEmail);
      const env = getBulkChannelEnv();
      if (env.emailConfigured) {
        const emailResult = await sendTransactionalEmail({
          to: rawEmail,
          subject: 'আপনার পাসওয়ার্ড রিসেট করা হয়েছে — চিরকুমার সংঘ বাংলাদেশ',
          text: isCustomPassword
            ? [
                `প্রিয় ${memberName},`,
                '',
                `আপনার সদস্য অ্যাকাউন্ট (${memberNo})-এর পাসওয়ার্ড সফলভাবে আপনার নতুন পাসওয়ার্ডে পরিবর্তন করা হয়েছে।`,
                '',
                'নিরাপত্তার স্বার্থে আপনার নতুন পাসওয়ার্ড এই ইমেইলে দেখানো হয়নি। এখনই আপনার সদস্য নম্বর ও নতুন পাসওয়ার্ড দিয়ে লগইন করতে পারবেন।',
                '',
                'আপনি যদি এই পরিবর্তন না করে থাকেন, তবে অবিলম্বে লাইভ চ্যাটে এডমিনকে জানান।',
              ].join('\n')
            : [
                `প্রিয় ${memberName},`,
                '',
                `আপনার সদস্য অ্যাকাউন্ট (${memberNo})-এর পাসওয়ার্ড সফলভাবে রিসেট করা হয়েছে।`,
                '',
                `আপনার নতুন ডিফল্ট পাসওয়ার্ড: ${MEMBER_DEFAULT_PASSWORD}`,
                '',
                'এখনই আপনার সদস্য নম্বর ও উপরের পাসওয়ার্ড দিয়ে লগইন করুন এবং নিরাপত্তার জন্য ড্যাশবোর্ড থেকে নতুন পাসওয়ার্ড সেট করে নিন।',
                '',
                'আপনি যদি এই রিসেট অনুরোধ না করে থাকেন, তবে অবিলম্বে লাইভ চ্যাটে এডমিনকে জানান।',
              ].join('\n'),
          viewUrl: 'https://cirokumar.vercel.app/member/login',
        });
        emailSent = Boolean(emailResult.ok);
      }
    }

    res.json({
      ok: true,
      memberNo,
      name: memberName,
      emailSent,
      maskedEmail,
      isCustomPassword,
      ...(isCustomPassword ? {} : { defaultPassword: MEMBER_DEFAULT_PASSWORD }),
    });
  },
);

// Public: Submit a password reset request for Admin's Password Reset Center tab
app.post(
  '/api/member-auth/request-admin-reset',
  requireSupabase,
  rateLimit('member_admin_reset_req', 8, 10 * 60_000),
  async (req, res) => {
    const memberNoInput = cleanText(req.body?.memberNo, 40);
    const emailInput = cleanText(req.body?.email, 160).toLowerCase();
    const note = cleanText(req.body?.note, 300);

    if (!memberNoInput && !emailInput) {
      res.status(400).json({ error: 'অনুগ্রহ করে আপনার সদস্য নম্বর অথবা ইমেইল লিখুন' });
      return;
    }

    let memberRow: Record<string, any> | null = null;
    if (memberNoInput) {
      memberRow = await findMemberByMemberNoInput(memberNoInput);
    }
    if (!memberRow && emailInput && isValidEmail(emailInput)) {
      const { data: emailRows } = await supabase!
        .from('members')
        .select('id, member_no, name, email')
        .ilike('email', emailInput)
        .limit(1);
      if (Array.isArray(emailRows) && emailRows[0]) {
        memberRow = emailRows[0] as Record<string, any>;
      }
    }

    const extras = await loadSiteExtras(true);
    const existing = Array.isArray(extras.passwordResetRequests) ? extras.passwordResetRequests : [];
    const reqEntry = {
      id: makeId('pwr'),
      memberId: memberRow?.id ? String(memberRow.id) : undefined,
      memberNo: memberRow?.member_no ? String(memberRow.member_no) : memberNoInput || undefined,
      name: memberRow?.name ? String(memberRow.name) : cleanText(req.body?.name, 80) || 'সদস্য',
      email: emailInput || (memberRow?.email ? String(memberRow.email) : undefined),
      source: 'login' as const,
      note: note || 'লগইন পেজ থেকে পাসওয়ার্ড রিসেটের আবেদন',
      createdAt: new Date().toISOString(),
      status: 'pending' as const,
    };

    const saved = await saveSiteExtras({
      passwordResetRequests: [reqEntry, ...existing].slice(0, 200),
    });
    if (!saved) {
      res.status(500).json({ error: 'আবেদন সংরক্ষণ করা যায়নি, একটু পর চেষ্টা করুন' });
      return;
    }

    res.json({ ok: true, id: reqEntry.id, foundMemberNo: memberRow?.member_no || null });
  },
);

// Super Admin: Get password reset requests list (from Login & Live Chat)
app.get(
  '/api/admin/password-reset-requests',
  requireSupabase,
  requireSuperAdmin,
  async (_req, res) => {
    const extras = await loadSiteExtras(true);
    const requests = Array.isArray(extras.passwordResetRequests)
      ? extras.passwordResetRequests
      : [];
    const customPasswordMemberIds = Object.keys(extras.memberAuthHashes || {});
    res.json({ ok: true, requests, customPasswordMemberIds });
  },
);

// Super Admin: Delete selected password reset request records
app.post(
  '/api/admin/password-reset-requests/delete',
  requireSupabase,
  requireSuperAdmin,
  async (req, res) => {
    const ids = Array.isArray(req.body?.ids)
      ? req.body.ids.map((x: unknown) => cleanText(x, 80)).filter(Boolean)
      : [];
    if (ids.length === 0) {
      res.status(400).json({ error: 'কোনো আবেদন নির্বাচন করা হয়নি' });
      return;
    }
    const idSet = new Set(ids);
    const extras = await loadSiteExtras(true);
    const existing = Array.isArray(extras.passwordResetRequests) ? extras.passwordResetRequests : [];
    const nextList = existing.filter((r) => !idSet.has(r.id));
    const saved = await saveSiteExtras({ passwordResetRequests: nextList });
    if (!saved) {
      res.status(500).json({ error: 'আবেদন মুছে ফেলা যায়নি' });
      return;
    }
    res.json({ ok: true, deleted: existing.length - nextList.length });
  },
);

// Super Admin: Bulk reset selected members' passwords to default (1234) & optionally resolve linked requests
app.post(
  '/api/admin/members/bulk-reset-passwords',
  requireSupabase,
  requireSuperAdmin,
  async (req, res) => {
    const rawMemberIds = Array.isArray(req.body?.memberIds) ? req.body.memberIds : [];
    const memberIds = Array.from(
      new Set<string>(rawMemberIds.map((x: unknown) => cleanText(x, 80)).filter(Boolean)),
    ).slice(0, 1000);
    const rawReqIds = Array.isArray(req.body?.resolveRequestIds) ? req.body.resolveRequestIds : [];
    const resolveReqSet = new Set<string>(
      rawReqIds.map((x: unknown) => cleanText(x, 80)).filter(Boolean),
    );

    if (memberIds.length === 0 && resolveReqSet.size === 0) {
      res.status(400).json({ error: 'কোনো সদস্য বা আবেদন নির্বাচন করা হয়নি' });
      return;
    }

    const extras = await loadSiteExtras(true);
    const nextHashes = { ...(extras.memberAuthHashes || {}) };
    const nextVersions = { ...(extras.memberAuthVersions || {}) };
    const nextResets = { ...(extras.memberPinResets || {}) };

    let resetCount = 0;
    for (const mid of memberIds) {
      if (nextHashes[mid]) {
        delete nextHashes[mid];
        resetCount += 1;
      }
      delete nextResets[mid];
      nextVersions[mid] = Number(nextVersions[mid] || 1) + 1;
    }

    const nowIso = new Date().toISOString();
    const resolvedBy = String((res.locals as any)?.adminUsername || 'admin');
    const existingReqs = Array.isArray(extras.passwordResetRequests) ? extras.passwordResetRequests : [];
    const midSet = new Set(memberIds);
    const nextRequests = existingReqs.map((r) => {
      if (resolveReqSet.has(r.id) || (r.memberId && midSet.has(r.memberId) && r.status === 'pending')) {
        return { ...r, status: 'resolved' as const, resolvedAt: nowIso, resolvedBy };
      }
      return r;
    });

    const saved = await saveSiteExtras({
      memberAuthHashes: nextHashes,
      memberAuthVersions: nextVersions,
      memberPinResets: nextResets,
      passwordResetRequests: nextRequests,
    });
    if (!saved) {
      res.status(500).json({ error: 'নির্বাচিত সদস্যদের পাসওয়ার্ড রিসেট করা যায়নি' });
      return;
    }

    await recordModeratorActivity(res, {
      action: 'update',
      entityType: 'member',
      entityId: 'bulk_reset',
      summary: `${memberIds.length} জন সদস্যের পাসওয়ার্ড ডিফল্ট (১২৩৪)-এ রিসেট করেছেন`,
    });

    res.json({ ok: true, resetCount, affectedCount: memberIds.length });
  },
);

// Super Admin: Reset ALL members' passwords to default (1234) in one click
app.post(
  '/api/admin/members/reset-all-passwords',
  requireSupabase,
  requireSuperAdmin,
  async (_req, res) => {
    const extras = await loadSiteExtras(true);
    const oldHashes = extras.memberAuthHashes || {};
    const oldVersions = extras.memberAuthVersions || {};
    const oldResets = extras.memberPinResets || {};
    const affectedIds = Array.from(
      new Set([...Object.keys(oldHashes), ...Object.keys(oldVersions), ...Object.keys(oldResets)]),
    );
    const resetCount = Object.keys(oldHashes).length;
    const nextVersions: Record<string, number> = { ...oldVersions };
    for (const mid of affectedIds) {
      nextVersions[mid] = Number(nextVersions[mid] || 1) + 1;
    }
    const nowIso = new Date().toISOString();
    const resolvedBy = String((res.locals as any)?.adminUsername || 'admin');
    const nextRequests = (Array.isArray(extras.passwordResetRequests) ? extras.passwordResetRequests : []).map(
      (r) =>
        r.status === 'pending'
          ? { ...r, status: 'resolved' as const, resolvedAt: nowIso, resolvedBy }
          : r,
    );

    const saved = await saveSiteExtras({
      memberAuthHashes: {},
      memberAuthVersions: nextVersions,
      memberPinResets: {},
      passwordResetRequests: nextRequests,
    });
    if (!saved) {
      res.status(500).json({ error: 'সবার পাসওয়ার্ড রিসেট সংরক্ষণ করা যায়নি' });
      return;
    }

    await recordModeratorActivity(res, {
      action: 'update',
      entityType: 'member',
      entityId: 'all_members',
      summary: `সব সদস্যের পাসওয়ার্ড ডিফল্ট (১২৩৪)-এ রিসেট করেছেন (${resetCount} জনের কাস্টম পাসওয়ার্ড ছিল)`,
    });

    res.json({ ok: true, resetCount, affectedCount: affectedIds.length });
  },
);

// Super Admin: Update member email and/or set new password (or reset to default 1234)
app.post(
  '/api/admin/members/:id/credentials',
  requireSupabase,
  requireSuperAdmin,
  async (req, res) => {
    const id = cleanText(req.params.id, 80);
    const { data: memberRow, error: findErr } = await supabase!
      .from('members')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (findErr || !memberRow) {
      res.status(404).json({ error: 'সদস্য পাওয়া যায়নি' });
      return;
    }

    const b = req.body || {};
    const hasEmailUpdate = b.email !== undefined;
    const nextEmail = hasEmailUpdate ? cleanText(b.email, 160) : String(memberRow.email || '');
    if (hasEmailUpdate && nextEmail && !isValidEmail(nextEmail)) {
      res.status(400).json({ error: 'অনুগ্রহ করে সঠিক ইমেইল ঠিকানা লিখুন' });
      return;
    }

    const resetToDefault = Boolean(b.resetToDefault);
    const rawNewPassword =
      typeof b.newPassword === 'string' ? normalizeAsciiDigits(b.newPassword).trim() : '';
    if (!resetToDefault && rawNewPassword && (rawNewPassword.length < 4 || rawNewPassword.length > 100)) {
      res.status(400).json({ error: 'নতুন পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে' });
      return;
    }
    if (!hasEmailUpdate && !resetToDefault && !rawNewPassword) {
      res.status(400).json({ error: 'ইমেইল বা পাসওয়ার্ড যেকোনো একটি পরিবর্তন লিখুন' });
      return;
    }

    let updatedMemberRow: Record<string, any> = memberRow;
    if (hasEmailUpdate) {
      const { data: updRow, error: updErr } = await supabase!
        .from('members')
        .update({ email: nextEmail || null })
        .eq('id', id)
        .select()
        .single();
      if (updErr || !updRow) {
        res.status(500).json({ error: 'সদস্যের ইমেইল আপডেট করা যায়নি' });
        return;
      }
      updatedMemberRow = updRow as Record<string, any>;
    }

    const extras = await loadSiteExtras();
    const nextHashes = { ...(extras.memberAuthHashes || {}) };
    const nextVersions = { ...(extras.memberAuthVersions || {}) };
    const nextResets = { ...(extras.memberPinResets || {}) };

    if (resetToDefault) {
      delete nextHashes[id];
    } else if (rawNewPassword) {
      nextHashes[id] = hashPasswordScrypt(rawNewPassword);
    }

    if (resetToDefault || rawNewPassword) {
      nextVersions[id] = Number(nextVersions[id] || 1) + 1;
      delete nextResets[id];
      const saved = await saveSiteExtras({
        memberAuthHashes: nextHashes,
        memberAuthVersions: nextVersions,
        memberPinResets: nextResets,
      });
      if (!saved) {
        res.status(500).json({ error: 'পাসওয়ার্ড পরিবর্তন সংরক্ষণ করা যায়নি' });
        return;
      }
    }

    let emailed = false;
    let emailError: string | undefined;
    const sendEmail = Boolean(b.sendEmail);
    const targetEmail = cleanText(updatedMemberRow.email, 160);
    if (sendEmail && targetEmail && isValidEmail(targetEmail)) {
      const passwordNote = resetToDefault
        ? MEMBER_DEFAULT_PASSWORD
        : rawNewPassword || '(পূর্বের পাসওয়ার্ড অপরিবর্তিত)';
      const emailRes = await sendTransactionalEmail({
        to: targetEmail,
        subject: `আপনার সদস্য অ্যাকাউন্ট তথ্য আপডেট (${updatedMemberRow.member_no}) — চিরকুমার সংঘ বাংলাদেশ`,
        text: [
          `আসসালামু আলাইকুম ${updatedMemberRow.name},`,
          '',
          'এডমিন প্যানেল থেকে আপনার সদস্য লগইন তথ্য আপডেট করা হয়েছে:',
          '',
          `সদস্য নম্বর: ${updatedMemberRow.member_no}`,
          `ইমেইল: ${targetEmail}`,
          `পাসওয়ার্ড: ${passwordNote}`,
          '',
          'লগইন করার পর সদস্য ড্যাশবোর্ড থেকে আপনি নিজের পাসওয়ার্ড পরিবর্তন করতে পারবেন।',
        ].join('\n'),
        viewUrl: `${OFFICIAL_WEBSITE_URL}/member/login`,
      });
      emailed = emailRes.ok;
      if (!emailRes.ok) emailError = emailRes.error;
    }

    invalidateBootstrapCache();
    res.json({
      ok: true,
      member: mapMemberRow(
        updatedMemberRow,
        true,
        true,
        extras.memberBloodGroups,
        extras.memberUsernames,
      ),
      emailed,
      emailError,
      usingDefaultPassword: !nextHashes[id],
    });
  },
);

const RESERVED_SHARE_USERNAMES = new Set([
  'login',
  'dashboard',
  'inbox',
  'letter',
  'letters',
  'admin',
  'share',
  'members',
  'api',
  'null',
  'undefined',
]);

function normalizeShareUsername(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^@+/, '').toLowerCase();
  if (!cleaned) return '';
  if (cleaned.startsWith('mltr_')) return null;
  if (!/^[a-z0-9][a-z0-9._-]{1,30}[a-z0-9]$/.test(cleaned)) {
    return null;
  }
  if (RESERVED_SHARE_USERNAMES.has(cleaned)) return null;
  return cleaned;
}

// Member Share-Only Username Setup (stored in site extras; members table untouched)
app.post(
  '/api/member-auth/username',
  requireSupabase,
  requireMember,
  rateLimit('member_username', 15, 60_000),
  async (req, res) => {
    const session = res.locals.memberSession as NonNullable<
      Awaited<ReturnType<typeof resolveMemberSessionWithMeta>>
    >;
    const memberId = String(session.memberRow.id);
    const rawUsername = req.body?.username;
    const normalized =
      rawUsername === null || rawUsername === '' ? '' : normalizeShareUsername(rawUsername);
    if (normalized === null) {
      res.status(400).json({
        error:
          'ইউজারনেম ৩ থেকে ৩২ অক্ষরের ইংরেজি অক্ষর (a-z), সংখ্যা (0-9), ডট (.), হাইফেন (-) বা আন্ডারস্কোর (_) হতে হবে',
      });
      return;
    }

    const latestExtras = await loadSiteExtras();
    const nextUsernames = { ...(latestExtras.memberUsernames || {}) };

    if (!normalized) {
      delete nextUsernames[memberId];
    } else {
      for (const [otherId, otherName] of Object.entries(nextUsernames)) {
        if (otherId !== memberId && String(otherName || '').toLowerCase() === normalized) {
          res.status(409).json({
            error: 'এই ইউজারনেমটি ইতিমধ্যেই অন্য একজন সদস্য ব্যবহার করছেন',
          });
          return;
        }
      }
      const { data: collidingMember } = await supabase!
        .from('members')
        .select('id')
        .ilike('member_no', normalized)
        .maybeSingle();
      if (collidingMember && String(collidingMember.id) !== memberId) {
        res.status(409).json({
          error: 'এই নামটি অন্য সদস্যের সদস্য নম্বরের সাথে মিলে যায় — ভিন্ন ইউজারনেম লিখুন',
        });
        return;
      }
      nextUsernames[memberId] = normalized;
    }

    const saved = await saveSiteExtras({ memberUsernames: nextUsernames });
    if (!saved) {
      res.status(500).json({ error: 'ইউজারনেম সংরক্ষণ করা যায়নি' });
      return;
    }

    invalidateBootstrapCache();
    res.json({
      ok: true,
      username: normalized || undefined,
      member: mapMemberRow(
        session.memberRow,
        true,
        true,
        latestExtras.memberBloodGroups,
        nextUsernames,
        latestExtras.memberReferrals,
      ),
    });
  },
);

// --- Member-to-Member Direct Inbox & Public-to-Member Letters ---

function dmPairKey(memberIdA: string, memberIdB: string): string {
  return [String(memberIdA), String(memberIdB)].sort().join('__');
}

interface StoredMemberDm {
  id: string;
  threadKey: string;
  fromMemberId: string;
  toMemberId: string;
  text: string;
  kind?: 'text' | 'call' | 'image' | 'voice';
  imageUrl?: string;
  audioUrl?: string;
  audioDurationSec?: number;
  callId?: string;
  callOutcome?: 'completed' | 'missed';
  callDurationSec?: number;
  readAt?: string | null;
  createdAt: string;
}

interface StoredMemberGroup {
  id: string;
  name: string;
  createdByMemberId: string;
  adminIds: string[];
  memberIds: string[];
  lastReadAtByMember?: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}

interface StoredMemberGroupMessage {
  id: string;
  groupId: string;
  fromMemberId: string;
  text: string;
  kind: 'text' | 'image' | 'voice' | 'system';
  imageUrl?: string;
  audioUrl?: string;
  audioDurationSec?: number;
  createdAt: string;
}

function isSafeDmImage(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 750_000) return undefined;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed)) {
    return trimmed;
  }
  return undefined;
}

function isSafeDmAudio(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1_300_000) return undefined;
  if (
    /^data:audio\/(webm|ogg|mp4|mpeg|aac|wav|x-m4a|mp3)(?:;\s*[a-z0-9._-]+=[a-z0-9._-]+)*;base64,[A-Za-z0-9+/=\s]+$/i.test(
      trimmed,
    )
  ) {
    return trimmed;
  }
  return undefined;
}

const VALID_LETTER_DESIGNS = new Set([
  'notebook',
  'taped_parchment',
  'airmail',
  'handmade_stone',
  'midnight_diary',
]);

function cleanLetterDesignId(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  return VALID_LETTER_DESIGNS.has(s) ? s : 'notebook';
}

interface StoredMemberLetter {
  id: string;
  recipientMemberId: string;
  senderName: string;
  message: string;
  designId?: string;
  cardImageDataUrl?: string | null;
  replyText?: string | null;
  repliedAt?: string | null;
  readByRecipient: boolean;
  createdAt: string;
}

// --- Real-Time WebSocket & Presence Hub for Logged-In Members ---
const memberWsClients = new Map<string, Set<WebSocket>>();
const memberLastSeenMs = new Map<string, number>();

function touchMemberPresence(memberId: string): void {
  if (!memberId) return;
  memberLastSeenMs.set(String(memberId), Date.now());
}

function getMemberPresence(memberId: string): { isOnline: boolean; lastSeenAt?: string } {
  const id = String(memberId);
  const wsOpen = (memberWsClients.get(id)?.size ?? 0) > 0;
  const lastMs = memberLastSeenMs.get(id);
  const recentHttp = typeof lastMs === 'number' && Date.now() - lastMs < 90_000;
  const isOnline = wsOpen || recentHttp;
  const effectiveLastMs = isOnline ? Date.now() : lastMs;
  return {
    isOnline,
    ...(typeof effectiveLastMs === 'number' ? { lastSeenAt: new Date(effectiveLastMs).toISOString() } : {}),
  };
}

const MEMBERS_LOOKUP_TTL_MS = IS_SERVERLESS ? 300_000 : 600_000;
let membersLookupCache: {
  byId: Map<string, Record<string, any>>;
  usernames: Record<string, string>;
  ts: number;
} | null = null;
let membersLookupInFlight: Promise<{
  byId: Map<string, Record<string, any>>;
  usernames: Record<string, string>;
}> | null = null;

async function loadMembersLookupMap(): Promise<{
  byId: Map<string, Record<string, any>>;
  usernames: Record<string, string>;
}> {
  const now = Date.now();
  if (membersLookupCache && now - membersLookupCache.ts < MEMBERS_LOOKUP_TTL_MS) {
    return { byId: membersLookupCache.byId, usernames: membersLookupCache.usernames };
  }
  if (membersLookupInFlight) {
    return membersLookupInFlight;
  }
  membersLookupInFlight = (async () => {
    try {
      const [membersRes, extras] = await Promise.all([
        supabase!
          .from('members')
          .select('id, member_no, name, profession, area, photo_visible')
          .limit(2500),
        loadSiteExtras(),
      ]);
      const byId = new Map<string, Record<string, any>>();
      for (const r of membersRes.data || []) {
        byId.set(String(r.id), r);
      }
      const usernames = extras.memberUsernames || {};
      membersLookupCache = { byId, usernames, ts: Date.now() };
      return { byId, usernames };
    } finally {
      membersLookupInFlight = null;
    }
  })();
  return membersLookupInFlight;
}

const DM_THREAD_CACHE_TTL_MS = IS_SERVERLESS ? 120_000 : 300_000;
let dmThreadRowsCache: { rows: any[]; ts: number } | null = null;
let dmThreadRowsInFlight: Promise<{ rows: any[]; error: any }> | null = null;

function invalidateDmThreadRowsCache(): void {
  dmThreadRowsCache = null;
  dmThreadRowsInFlight = null;
}

async function loadRecentDmRowsCached(): Promise<{ rows: any[]; error: any }> {
  const now = Date.now();
  if (dmThreadRowsCache && now - dmThreadRowsCache.ts < DM_THREAD_CACHE_TTL_MS) {
    return { rows: dmThreadRowsCache.rows, error: null };
  }
  if (dmThreadRowsInFlight) {
    return dmThreadRowsInFlight;
  }
  dmThreadRowsInFlight = (async () => {
    try {
      const { data, error } = await supabase!
        .from('moderator_activities')
        .select('id, entity_id, after_data, created_at')
        .eq('entity_type', 'member_dm_message')
        .order('created_at', { ascending: false })
        .limit(2000);
      if (!error && Array.isArray(data)) {
        dmThreadRowsCache = { rows: data, ts: Date.now() };
        return { rows: data, error: null };
      }
      return { rows: dmThreadRowsCache?.rows || [], error };
    } finally {
      dmThreadRowsInFlight = null;
    }
  })();
  return dmThreadRowsInFlight;
}

const GROUP_CACHE_TTL_MS = IS_SERVERLESS ? 120_000 : 300_000;
let storedGroupsCache: { groups: StoredMemberGroup[]; ts: number } | null = null;
let storedGroupsInFlight: Promise<StoredMemberGroup[]> | null = null;
let groupMsgRowsCache: { rows: any[]; ts: number } | null = null;
let groupMsgRowsInFlight: Promise<any[]> | null = null;

function invalidateGroupCaches(): void {
  storedGroupsCache = null;
  storedGroupsInFlight = null;
  groupMsgRowsCache = null;
  groupMsgRowsInFlight = null;
}

async function loadRecentGroupMsgRowsCached(): Promise<any[]> {
  const now = Date.now();
  if (groupMsgRowsCache && now - groupMsgRowsCache.ts < GROUP_CACHE_TTL_MS) {
    return groupMsgRowsCache.rows;
  }
  if (groupMsgRowsInFlight) {
    return groupMsgRowsInFlight;
  }
  groupMsgRowsInFlight = (async () => {
    try {
      const { data, error } = await supabase!
        .from('moderator_activities')
        .select('entity_id, after_data')
        .eq('entity_type', 'member_group_message')
        .order('created_at', { ascending: false })
        .limit(1500);
      if (!error && Array.isArray(data)) {
        groupMsgRowsCache = { rows: data, ts: Date.now() };
        return data;
      }
      return groupMsgRowsCache?.rows || [];
    } finally {
      groupMsgRowsInFlight = null;
    }
  })();
  return groupMsgRowsInFlight;
}

function toInboxPartner(
  row: Record<string, any> | undefined,
  fallbackId: string,
  usernames: Record<string, string>,
) {
  const presence = getMemberPresence(fallbackId);
  if (!row) {
    return {
      id: fallbackId,
      memberNo: fallbackId,
      name: 'সদস্য',
      profession: '',
      area: '',
      photoUrl: undefined,
      photoVisible: false,
      username: usernames[fallbackId] || undefined,
      ...presence,
    };
  }
  return {
    id: String(row.id),
    memberNo: String(row.member_no || ''),
    name: String(row.name || 'সদস্য'),
    profession: String(row.profession || ''),
    area: String(row.area || ''),
    photoUrl: `/api/media/member/${encodeURIComponent(String(row.id))}`,
    photoVisible: true,
    username: usernames[String(row.id)] || undefined,
    ...getMemberPresence(String(row.id)),
  };
}

function resolveEffectiveDmState(
  saved: StoredDmThreadState | undefined,
  messages: StoredMemberDm[],
): StoredDmThreadState | null {
  if (saved) return saved;
  if (!messages.length) return null;
  const sorted = [...messages].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );
  const first = sorted[0];
  const senders = new Set(sorted.map((m) => String(m.fromMemberId)));
  if (senders.size >= 2) {
    return {
      status: 'accepted',
      initiatorId: String(first.fromMemberId),
      recipientId: String(first.toMemberId),
      updatedAt: String(sorted[sorted.length - 1].createdAt),
    };
  }
  return {
    status: 'pending',
    initiatorId: String(first.fromMemberId),
    recipientId: String(first.toMemberId),
    updatedAt: String(sorted[sorted.length - 1].createdAt),
  };
}

function pushToMemberWs(memberId: string, event: string, payload: unknown): void {
  const sockets = memberWsClients.get(String(memberId));
  if (!sockets || sockets.size === 0) return;
  const serialized = JSON.stringify({ event, payload });
  for (const ws of sockets) {
    if (ws.readyState === 1 /* OPEN */) {
      try {
        ws.send(serialized);
      } catch {
        // ignore closed socket error
      }
    }
  }
}

app.get('/api/member-messages/threads', requireSupabase, requireMember, async (req, res) => {
  const session = res.locals.memberSession as NonNullable<
    Awaited<ReturnType<typeof resolveMemberSessionWithMeta>>
  >;
  const me = String(session.memberRow.id);

  const [{ rows, error }, { byId, usernames }, extras] = await Promise.all([
    loadRecentDmRowsCached(),
    loadMembersLookupMap(),
    loadSiteExtras(),
  ]);

  if (error) {
    res.status(500).json({ error: 'ইনবক্স লোড করা যায়নি' });
    return;
  }

  const threadMap = new Map<
    string,
    {
      partnerId: string;
      pair: string;
      lastMessage: string;
      lastSenderId: string;
      lastCreatedAt: string;
      unreadCount: number;
      msgs: StoredMemberDm[];
    }
  >();

  for (const r of rows || []) {
    const d = r?.after_data as StoredMemberDm | undefined;
    if (!d || (d.fromMemberId !== me && d.toMemberId !== me)) continue;
    const partnerId = d.fromMemberId === me ? d.toMemberId : d.fromMemberId;
    if (!partnerId || partnerId === me) continue;
    const pair = dmPairKey(me, partnerId);
    const isUnreadForMe = d.toMemberId === me && !d.readAt;

    const existing = threadMap.get(partnerId);
    const threadPreviewText =
      d.kind === 'image'
        ? d.text
          ? `📷 ছবি: ${d.text}`
          : '📷 একটি ছবি পাঠিয়েছেন'
        : d.kind === 'voice'
          ? '🎤 ভয়েস মেসেজ'
          : String(d.text || '');
    if (!existing) {
      threadMap.set(partnerId, {
        partnerId,
        pair,
        lastMessage: threadPreviewText,
        lastSenderId: String(d.fromMemberId),
        lastCreatedAt: String(d.createdAt || r.created_at),
        unreadCount: isUnreadForMe ? 1 : 0,
        msgs: [d],
      });
    } else {
      existing.msgs.push(d);
      if (isUnreadForMe) {
        existing.unreadCount += 1;
      }
    }
  }

  let totalUnread = 0;
  let pendingRequestCount = 0;
  const savedStates = extras.memberDmThreadStates || {};

  const threads = Array.from(threadMap.values())
    .map((t) => {
      const effectiveState = resolveEffectiveDmState(savedStates[t.pair], t.msgs);
      const requestStatus = effectiveState ? effectiveState.status : ('none' as const);
      const initiatorId = effectiveState?.initiatorId;
      const recipientId = effectiveState?.recipientId;
      const isIncomingPending = requestStatus === 'pending' && recipientId === me;

      // Rejected threads should not stay in recipient's inbox/requests list
      if (requestStatus === 'rejected' && recipientId === me) {
        return null;
      }

      if (requestStatus === 'accepted') {
        totalUnread += t.unreadCount;
      }
      if (isIncomingPending) {
        pendingRequestCount += 1;
      }

      const canChat =
        requestStatus === 'accepted' || (requestStatus === 'pending' && initiatorId === me);
      const canCall = requestStatus === 'accepted';

      return {
        partner: toInboxPartner(byId.get(t.partnerId), t.partnerId, usernames),
        lastMessage: t.lastMessage,
        lastSenderId: t.lastSenderId,
        lastCreatedAt: t.lastCreatedAt,
        unreadCount: t.unreadCount,
        requestStatus,
        initiatorId,
        recipientId,
        canChat,
        canCall,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => new Date(b.lastCreatedAt).getTime() - new Date(a.lastCreatedAt).getTime());

  res.json({ ok: true, threads, totalUnread, pendingRequestCount });
});

app.get('/api/member-messages/with/:partnerId', requireSupabase, requireMember, async (req, res) => {
  const session = res.locals.memberSession as NonNullable<
    Awaited<ReturnType<typeof resolveMemberSessionWithMeta>>
  >;
  const me = String(session.memberRow.id);
  const rawPartner = cleanText(decodeURIComponent(req.params.partnerId || ''), 80);
  const { data: partnerRow } = await findMemberRowByIdOrNo(
    rawPartner,
    'id, member_no, name, profession, area, photo_visible',
  );
  if (!partnerRow) {
    res.status(404).json({ error: 'সদস্য পাওয়া যায়নি' });
    return;
  }
  const partnerId = String(partnerRow.id);
  if (partnerId === me) {
    res.status(400).json({ error: 'নিজেকে মেসেজ পাঠানো যাবে না' });
    return;
  }

  const pair = dmPairKey(me, partnerId);
  const [{ data: rows, error }, extras] = await Promise.all([
    supabase!
      .from('moderator_activities')
      .select('id, after_data, created_at')
      .eq('entity_type', 'member_dm_message')
      .eq('entity_id', pair)
      .order('created_at', { ascending: true })
      .limit(500),
    loadSiteExtras(),
  ]);

  if (error) {
    res.status(500).json({ error: 'কথোপকথন লোড করা যায়নি' });
    return;
  }

  const nowIso = new Date().toISOString();
  const messages: any[] = [];
  const rawStoredDms: StoredMemberDm[] = [];
  const toMarkRead: Array<{ id: string; nextData: StoredMemberDm }> = [];

  for (const r of rows || []) {
    const d = r?.after_data as StoredMemberDm | undefined;
    if (!d) continue;
    rawStoredDms.push(d);
    let readAt = d.readAt || null;
    if (d.toMemberId === me && !readAt) {
      readAt = nowIso;
      toMarkRead.push({ id: String(r.id), nextData: { ...d, readAt } });
    }
    const isFromMe = d.fromMemberId === me;
    messages.push({
      id: String(d.id || r.id),
      threadKey: pair,
      fromMemberId: String(d.fromMemberId),
      fromMemberNo: isFromMe ? String(session.memberRow.member_no) : String(partnerRow.member_no),
      fromName: isFromMe ? String(session.memberRow.name) : String(partnerRow.name),
      toMemberId: String(d.toMemberId),
      toMemberNo: isFromMe ? String(partnerRow.member_no) : String(session.memberRow.member_no),
      toName: isFromMe ? String(partnerRow.name) : String(session.memberRow.name),
      text: String(d.text || ''),
      kind:
        d.kind === 'call' || d.kind === 'image' || d.kind === 'voice'
          ? d.kind
          : 'text',
      ...(d.imageUrl ? { imageUrl: d.imageUrl } : {}),
      ...(d.audioUrl ? { audioUrl: d.audioUrl } : {}),
      ...(typeof d.audioDurationSec === 'number' ? { audioDurationSec: d.audioDurationSec } : {}),
      callId: d.callId,
      callOutcome: d.callOutcome,
      callDurationSec: typeof d.callDurationSec === 'number' ? d.callDurationSec : undefined,
      readAt,
      createdAt: String(d.createdAt || r.created_at),
    });
  }

  if (toMarkRead.length > 0) {
    await Promise.all(
      toMarkRead.map((u) =>
        supabase!.from('moderator_activities').update({ after_data: u.nextData }).eq('id', u.id),
      ),
    );
    invalidateDmThreadRowsCache();
    pushToMemberWs(partnerId, 'dm:read', {
      partnerId: me,
      messageIds: toMarkRead.map((u) => String(u.nextData.id)),
      readAt: nowIso,
    });
  }

  messages.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  const effectiveState = resolveEffectiveDmState(extras.memberDmThreadStates?.[pair], rawStoredDms);
  const requestStatus = effectiveState ? effectiveState.status : ('none' as const);
  const initiatorId = effectiveState?.initiatorId;
  const recipientId = effectiveState?.recipientId;
  const canChat =
    requestStatus === 'none' ||
    requestStatus === 'accepted' ||
    (requestStatus === 'pending' && initiatorId === me);
  const canCall = requestStatus === 'accepted';

  res.json({
    ok: true,
    partner: toInboxPartner(partnerRow, partnerId, extras.memberUsernames || {}),
    messages,
    requestStatus,
    initiatorId,
    recipientId,
    canChat,
    canCall,
  });
});

app.post(
  '/api/member-messages',
  requireSupabase,
  requireMember,
  rateLimit('member_dm_send', 40, 60_000),
  async (req, res) => {
    const session = res.locals.memberSession as NonNullable<
      Awaited<ReturnType<typeof resolveMemberSessionWithMeta>>
    >;
    const me = String(session.memberRow.id);
    const toInput = cleanText(req.body?.toMemberId, 80);
    const rawKind = req.body?.kind;
    const kind: 'text' | 'image' | 'voice' =
      rawKind === 'image' ? 'image' : rawKind === 'voice' ? 'voice' : 'text';
    const text = cleanText(req.body?.text, 1500);
    const imageUrl = kind === 'image' ? isSafeDmImage(req.body?.imageUrl) : undefined;
    const audioUrl = kind === 'voice' ? isSafeDmAudio(req.body?.audioUrl) : undefined;
    const rawAudioSec = Number(req.body?.audioDurationSec);
    const audioDurationSec =
      kind === 'voice' && Number.isFinite(rawAudioSec) && rawAudioSec >= 0 && rawAudioSec <= 600
        ? Math.round(rawAudioSec)
        : undefined;

    if (!toInput) {
      res.status(400).json({ error: 'অনুগ্রহ করে প্রাপক নির্বাচন করুন' });
      return;
    }
    if (kind === 'text' && !text) {
      res.status(400).json({ error: 'অনুগ্রহ করে বার্তা লিখুন' });
      return;
    }
    if (kind === 'image' && !imageUrl) {
      res.status(400).json({ error: 'ছবি সঠিক ফরম্যাটে নেই অথবা সাইজ অতিরিক্ত বড়' });
      return;
    }
    if (kind === 'voice' && !audioUrl) {
      res.status(400).json({ error: 'ভয়েস মেসেজ সঠিক ফরম্যাটে নেই অথবা সাইজ অতিরিক্ত বড়' });
      return;
    }

    const { data: partnerRow } = await findMemberRowByIdOrNo(
      toInput,
      'id, member_no, name, email',
    );
    if (!partnerRow) {
      res.status(404).json({ error: 'প্রাপক সদস্য পাওয়া যায়নি' });
      return;
    }
    const partnerId = String(partnerRow.id);
    if (partnerId === me) {
      res.status(400).json({ error: 'নিজেকে মেসেজ পাঠানো যাবে না' });
      return;
    }

    const pair = dmPairKey(me, partnerId);
    const [extras, existingRowsRes] = await Promise.all([
      loadSiteExtras(),
      supabase!
        .from('moderator_activities')
        .select('after_data')
        .eq('entity_type', 'member_dm_message')
        .eq('entity_id', pair)
        .limit(20),
    ]);
    const existingDms = (existingRowsRes.data || [])
      .map((r: any) => r?.after_data as StoredMemberDm | undefined)
      .filter((d): d is StoredMemberDm => Boolean(d));
    let threadState = resolveEffectiveDmState(extras.memberDmThreadStates?.[pair], existingDms);

    if (threadState?.status === 'rejected') {
      res.status(403).json({
        error: 'এই মেসেজ রিকোয়েস্টটি প্রত্যাখ্যান করা হয়েছে, তাই আর কথোপকথন করা যাবে না।',
      });
      return;
    }

    if (threadState?.status === 'pending' && threadState.recipientId === me) {
      res.status(403).json({
        error: 'কথোপকথন করতে প্রথমে মেসেজ রিকোয়েস্টটি এক্সেপ্ট করুন।',
      });
      return;
    }

    const id = makeId('mdm');
    const createdAt = new Date().toISOString();

    if (!threadState) {
      threadState = {
        status: 'pending',
        initiatorId: me,
        recipientId: partnerId,
        updatedAt: createdAt,
      };
      await saveSiteExtras({
        memberDmThreadStates: {
          ...(extras.memberDmThreadStates || {}),
          [pair]: threadState,
        },
      });
    } else if (!extras.memberDmThreadStates?.[pair]) {
      await saveSiteExtras({
        memberDmThreadStates: {
          ...(extras.memberDmThreadStates || {}),
          [pair]: threadState,
        },
      });
    }

    const stored: StoredMemberDm = {
      id,
      threadKey: pair,
      fromMemberId: me,
      toMemberId: partnerId,
      text:
        text ||
        (kind === 'image' ? '📷 ছবি পাঠিয়েছেন' : kind === 'voice' ? '🎤 ভয়েস মেসেজ' : ''),
      kind,
      ...(imageUrl ? { imageUrl } : {}),
      ...(audioUrl ? { audioUrl } : {}),
      ...(audioDurationSec !== undefined ? { audioDurationSec } : {}),
      readAt: null,
      createdAt,
    };

    const { error } = await supabase!.from('moderator_activities').insert({
      id,
      actor_username: me,
      action: 'create',
      entity_type: 'member_dm_message',
      entity_id: pair,
      summary: `${session.memberRow.name} -> ${partnerRow.name}`.slice(0, 200),
      after_data: stored,
      created_at: createdAt,
      expires_at: new Date(Date.now() + 1000 * 60 * 60 * 24 * 3650).toISOString(),
    });

    if (error) {
      res.status(500).json({ error: 'মেসেজ পাঠানো যায়নি' });
      return;
    }

    invalidateDmThreadRowsCache();

    const responseMsg = {
      ...stored,
      fromMemberNo: String(session.memberRow.member_no),
      fromName: String(session.memberRow.name),
      toMemberNo: String(partnerRow.member_no),
      toName: String(partnerRow.name),
    };

    pushToMemberWs(partnerId, 'dm:message', {
      partnerId: me,
      message: responseMsg,
      requestStatus: threadState.status,
    });
    pushToMemberWs(me, 'dm:message', {
      partnerId,
      message: responseMsg,
      requestStatus: threadState.status,
    });

    const isRequestPending = threadState.status === 'pending';
    const mailSnippetSource =
      kind === 'image'
        ? text
          ? `📷 একটি ছবি পাঠিয়েছেন: ${text}`
          : '📷 একটি ছবি পাঠিয়েছেন'
        : kind === 'voice'
          ? '🎤 একটি ভয়েস মেসেজ পাঠিয়েছেন'
          : text;
    const previewSnippet =
      mailSnippetSource.length > 180
        ? `${mailSnippetSource.slice(0, 180)}...`
        : mailSnippetSource;
    sendMemberEventEmailNotification({
      recipientEmail: partnerRow.email,
      subject: isRequestPending
        ? `নতুন মেসেজ রিকোয়েস্ট: ${session.memberRow.name} (${session.memberRow.member_no})`
        : `নতুন মেসেজ: ${session.memberRow.name} (${session.memberRow.member_no})`,
      text: `প্রিয় ${partnerRow.name},\n\nসদস্য ${session.memberRow.name} (${session.memberRow.member_no}) আপনাকে ${isRequestPending ? 'একটি নতুন মেসেজ রিকোয়েস্ট' : 'একটি নতুন মেসেজ'} পাঠিয়েছেন:\n\n"${previewSnippet}"\n\nউত্তর দিতে ও ইনবক্স দেখতে আপনার সদস্য ড্যাশবোর্ডে প্রবেশ করুন।`,
      viewUrl: `${OFFICIAL_WEBSITE_URL}/member/dashboard`,
    });

    res.json({
      ok: true,
      message: responseMsg,
      requestStatus: threadState.status,
      initiatorId: threadState.initiatorId,
      recipientId: threadState.recipientId,
      canChat: true,
      canCall: threadState.status === 'accepted',
    });
  },
);

app.post(
  '/api/member-messages/request-action',
  requireSupabase,
  requireMember,
  async (req, res) => {
    const session = res.locals.memberSession as NonNullable<
      Awaited<ReturnType<typeof resolveMemberSessionWithMeta>>
    >;
    const me = String(session.memberRow.id);
    const rawPartner = cleanText(req.body?.partnerId, 80);
    const action = req.body?.action === 'accept' ? 'accept' : req.body?.action === 'reject' ? 'reject' : '';
    if (!rawPartner || !action) {
      res.status(400).json({ error: 'সঠিক তথ্য প্রদান করুন' });
      return;
    }

    const { data: partnerRow } = await findMemberRowByIdOrNo(rawPartner, 'id, member_no, name');
    if (!partnerRow) {
      res.status(404).json({ error: 'সদস্য পাওয়া যায়নি' });
      return;
    }
    const partnerId = String(partnerRow.id);
    if (partnerId === me) {
      res.status(400).json({ error: 'অবৈধ অনুরোধ' });
      return;
    }

    const pair = dmPairKey(me, partnerId);
    const [extras, existingRowsRes] = await Promise.all([
      loadSiteExtras(),
      supabase!
        .from('moderator_activities')
        .select('after_data')
        .eq('entity_type', 'member_dm_message')
        .eq('entity_id', pair)
        .limit(20),
    ]);

    const existingDms = (existingRowsRes.data || [])
      .map((r: any) => r?.after_data as StoredMemberDm | undefined)
      .filter((d): d is StoredMemberDm => Boolean(d));
    const current = resolveEffectiveDmState(extras.memberDmThreadStates?.[pair], existingDms);

    if (!current) {
      res.status(404).json({ error: 'কোনো মেসেজ রিকোয়েস্ট পাওয়া যায়নি' });
      return;
    }
    if (current.recipientId !== me) {
      res.status(403).json({ error: 'শুধুমাত্র প্রাপক সদস্য রিকোয়েস্ট এক্সেপ্ট বা রিজেক্ট করতে পারবেন' });
      return;
    }
    if (current.status === 'rejected') {
      res.status(400).json({ error: 'এই রিকোয়েস্টটি ইতিমধ্যেই রিজেক্ট করা হয়েছে' });
      return;
    }

    const nextStatus = action === 'accept' ? 'accepted' : 'rejected';
    const nextState: StoredDmThreadState = {
      ...current,
      status: nextStatus,
      actedBy: me,
      updatedAt: new Date().toISOString(),
    };

    const saved = await saveSiteExtras({
      memberDmThreadStates: {
        ...(extras.memberDmThreadStates || {}),
        [pair]: nextState,
      },
    });
    if (!saved) {
      res.status(500).json({ error: 'রিকোয়েস্ট সংরক্ষণ করা যায়নি' });
      return;
    }

    pushToMemberWs(partnerId, 'dm:request-updated', {
      partnerId: me,
      requestStatus: nextStatus,
    });
    pushToMemberWs(me, 'dm:request-updated', {
      partnerId,
      requestStatus: nextStatus,
    });

    res.json({
      ok: true,
      requestStatus: nextStatus,
      canChat: nextStatus === 'accepted',
      canCall: nextStatus === 'accepted',
    });
  },
);

// --- Member Presence & Messenger-Style Group Chats ---
app.post('/api/member-presence/ping', requireSupabase, requireMember, async (req, res) => {
  const session = res.locals.memberSession as NonNullable<
    Awaited<ReturnType<typeof resolveMemberSessionWithMeta>>
  >;
  const me = String(session.memberRow.id);
  touchMemberPresence(me);
  const requestedIds = Array.isArray(req.body?.memberIds)
    ? req.body.memberIds.slice(0, 200).map((x: unknown) => cleanText(x, 80)).filter(Boolean)
    : [];
  const presence: Record<string, { isOnline: boolean; lastSeenAt?: string }> = {};
  for (const id of requestedIds) {
    presence[id] = getMemberPresence(id);
  }
  res.json({ ok: true, presence });
});

async function loadAllStoredGroups(): Promise<StoredMemberGroup[]> {
  const now = Date.now();
  if (storedGroupsCache && now - storedGroupsCache.ts < GROUP_CACHE_TTL_MS) {
    return storedGroupsCache.groups;
  }
  if (storedGroupsInFlight) {
    return storedGroupsInFlight;
  }
  storedGroupsInFlight = (async () => {
    try {
      const { data, error } = await supabase!
        .from('moderator_activities')
        .select('id, after_data, created_at')
        .eq('entity_type', 'member_group')
        .order('created_at', { ascending: false })
        .limit(500);
      if (error && storedGroupsCache) {
        return storedGroupsCache.groups;
      }
      const groups: StoredMemberGroup[] = [];
      for (const r of data || []) {
        const g = r?.after_data as StoredMemberGroup | undefined;
        if (g && g.id && Array.isArray(g.memberIds)) {
          groups.push(g);
        }
      }
      storedGroupsCache = { groups, ts: Date.now() };
      return groups;
    } finally {
      storedGroupsInFlight = null;
    }
  })();
  return storedGroupsInFlight;
}

async function saveStoredGroup(group: StoredMemberGroup): Promise<boolean> {
  const { error } = await supabase!.from('moderator_activities').upsert({
    id: group.id,
    actor_username: group.createdByMemberId,
    action: 'update',
    entity_type: 'member_group',
    entity_id: group.id,
    summary: group.name.slice(0, 120),
    after_data: group,
    created_at: group.createdAt,
    expires_at: new Date(Date.now() + 1000 * 60 * 60 * 24 * 3650).toISOString(),
  });
  if (!error) {
    invalidateGroupCaches();
  }
  return !error;
}

function hydrateGroupPayload(
  group: StoredMemberGroup,
  meId: string,
  byId: Map<string, Record<string, any>>,
  usernames: Record<string, string>,
  groupMsgs: StoredMemberGroupMessage[],
) {
  const sortedMsgs = [...groupMsgs].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );
  const lastMsg = sortedMsgs[sortedMsgs.length - 1];
  const lastReadAt = group.lastReadAtByMember?.[meId] || '';
  const lastReadMs = lastReadAt ? new Date(lastReadAt).getTime() : 0;
  let unreadCount = 0;
  for (const m of sortedMsgs) {
    if (m.fromMemberId !== meId && new Date(m.createdAt).getTime() > lastReadMs) {
      unreadCount += 1;
    }
  }
  const lastMessage = !lastMsg
    ? 'নতুন গ্রুপ তৈরি হয়েছে'
    : lastMsg.kind === 'image'
      ? lastMsg.text
        ? `📷 ছবি: ${lastMsg.text}`
        : '📷 একটি ছবি পাঠিয়েছেন'
      : lastMsg.kind === 'voice'
        ? '🎤 ভয়েস মেসেজ'
        : lastMsg.text;
  const senderRow = lastMsg ? byId.get(lastMsg.fromMemberId) : undefined;
  return {
    id: group.id,
    name: group.name,
    createdByMemberId: group.createdByMemberId,
    adminIds: group.adminIds || [group.createdByMemberId],
    memberIds: group.memberIds,
    members: group.memberIds.map((mid) => toInboxPartner(byId.get(mid), mid, usernames)),
    lastMessage,
    lastSenderId: lastMsg?.fromMemberId,
    lastSenderName: senderRow ? String(senderRow.name || '') : undefined,
    lastCreatedAt: lastMsg?.createdAt || group.updatedAt || group.createdAt,
    unreadCount,
    createdAt: group.createdAt,
  };
}

function formatGroupMessageForClient(
  m: StoredMemberGroupMessage,
  byId: Map<string, Record<string, any>>,
) {
  const row = byId.get(m.fromMemberId);
  return {
    id: m.id,
    groupId: m.groupId,
    fromMemberId: m.fromMemberId,
    fromMemberNo: row ? String(row.member_no || '') : '',
    fromName: row ? String(row.name || 'সদস্য') : 'সদস্য',
    fromPhotoUrl: row ? `/api/media/member/${encodeURIComponent(m.fromMemberId)}` : undefined,
    text: m.text,
    kind: m.kind,
    ...(m.imageUrl ? { imageUrl: m.imageUrl } : {}),
    ...(m.audioUrl ? { audioUrl: m.audioUrl } : {}),
    ...(typeof m.audioDurationSec === 'number' ? { audioDurationSec: m.audioDurationSec } : {}),
    createdAt: m.createdAt,
  };
}

app.get('/api/member-groups', requireSupabase, requireMember, async (req, res) => {
  const session = res.locals.memberSession as NonNullable<
    Awaited<ReturnType<typeof resolveMemberSessionWithMeta>>
  >;
  const me = String(session.memberRow.id);

  const [allGroups, { byId, usernames }, msgRows] = await Promise.all([
    loadAllStoredGroups(),
    loadMembersLookupMap(),
    loadRecentGroupMsgRowsCached(),
  ]);

  const myGroups = allGroups.filter((g) => g.memberIds.includes(me));
  const myGroupIds = new Set(myGroups.map((g) => g.id));
  const msgsByGroup = new Map<string, StoredMemberGroupMessage[]>();
  for (const r of msgRows) {
    const m = r?.after_data as StoredMemberGroupMessage | undefined;
    if (!m || !myGroupIds.has(m.groupId)) continue;
    const arr = msgsByGroup.get(m.groupId) || [];
    arr.push(m);
    msgsByGroup.set(m.groupId, arr);
  }

  const groups = myGroups
    .map((g) => hydrateGroupPayload(g, me, byId, usernames, msgsByGroup.get(g.id) || []))
    .sort((a, b) => new Date(b.lastCreatedAt).getTime() - new Date(a.lastCreatedAt).getTime());

  res.json({ ok: true, groups });
});

app.post(
  '/api/member-groups',
  requireSupabase,
  requireMember,
  rateLimit('member_group_create', 15, 60_000),
  async (req, res) => {
    const session = res.locals.memberSession as NonNullable<
      Awaited<ReturnType<typeof resolveMemberSessionWithMeta>>
    >;
    const me = String(session.memberRow.id);
    const name = cleanText(req.body?.name, 80);
    const rawMemberIds = Array.isArray(req.body?.memberIds) ? req.body.memberIds : [];

    if (!name || name.length < 2) {
      res.status(400).json({ error: 'অনুগ্রহ করে গ্রুপের একটি সুন্দর নাম লিখুন' });
      return;
    }

    const { byId, usernames } = await loadMembersLookupMap();
    const memberIdSet = new Set<string>([me]);
    for (const rawId of rawMemberIds) {
      const cleaned = cleanText(rawId, 80);
      if (cleaned && byId.has(cleaned)) {
        memberIdSet.add(cleaned);
      }
      if (memberIdSet.size >= 100) break;
    }

    if (memberIdSet.size < 2) {
      res.status(400).json({ error: 'গ্রুপ খোলার জন্য কমপক্ষে আরও ১ জন সদস্য নির্বাচন করুন' });
      return;
    }

    const nowIso = new Date().toISOString();
    const groupId = makeId('mgrp');
    const group: StoredMemberGroup = {
      id: groupId,
      name,
      createdByMemberId: me,
      adminIds: [me],
      memberIds: Array.from(memberIdSet),
      lastReadAtByMember: { [me]: nowIso },
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const ok = await saveStoredGroup(group);
    if (!ok) {
      res.status(500).json({ error: 'গ্রুপ তৈরি করা যায়নি' });
      return;
    }

    const sysMsg: StoredMemberGroupMessage = {
      id: makeId('mgm'),
      groupId,
      fromMemberId: me,
      text: `${session.memberRow.name} “${name}” গ্রুপটি তৈরি করেছেন`,
      kind: 'system',
      createdAt: nowIso,
    };
    await supabase!.from('moderator_activities').insert({
      id: sysMsg.id,
      actor_username: me,
      action: 'create',
      entity_type: 'member_group_message',
      entity_id: groupId,
      summary: sysMsg.text.slice(0, 180),
      after_data: sysMsg,
      created_at: nowIso,
      expires_at: new Date(Date.now() + 1000 * 60 * 60 * 24 * 3650).toISOString(),
    });

    for (const memberId of group.memberIds) {
      const hydrated = hydrateGroupPayload(group, memberId, byId, usernames, [sysMsg]);
      pushToMemberWs(memberId, 'group:updated', { group: hydrated });
    }

    res.status(201).json({
      ok: true,
      group: hydrateGroupPayload(group, me, byId, usernames, [sysMsg]),
    });
  },
);

app.get('/api/member-groups/:groupId/messages', requireSupabase, requireMember, async (req, res) => {
  const session = res.locals.memberSession as NonNullable<
    Awaited<ReturnType<typeof resolveMemberSessionWithMeta>>
  >;
  const me = String(session.memberRow.id);
  const groupId = cleanText(req.params.groupId, 80);

  const [groupRowRes, msgRowsRes, { byId, usernames }] = await Promise.all([
    supabase!
      .from('moderator_activities')
      .select('after_data')
      .eq('id', groupId)
      .eq('entity_type', 'member_group')
      .maybeSingle(),
    supabase!
      .from('moderator_activities')
      .select('after_data, created_at')
      .eq('entity_type', 'member_group_message')
      .eq('entity_id', groupId)
      .order('created_at', { ascending: true })
      .limit(400),
    loadMembersLookupMap(),
  ]);

  const group = groupRowRes.data?.after_data as StoredMemberGroup | undefined;
  if (!group || !Array.isArray(group.memberIds)) {
    res.status(404).json({ error: 'গ্রুপ পাওয়া যায়নি' });
    return;
  }
  if (!group.memberIds.includes(me)) {
    res.status(403).json({ error: 'আপনি এই গ্রুপের সদস্য নন' });
    return;
  }

  const storedMsgs = (msgRowsRes.data || [])
    .map((r: any) => r?.after_data as StoredMemberGroupMessage | undefined)
    .filter((m): m is StoredMemberGroupMessage => Boolean(m));

  const nowIso = new Date().toISOString();
  const updatedGroup: StoredMemberGroup = {
    ...group,
    lastReadAtByMember: {
      ...(group.lastReadAtByMember || {}),
      [me]: nowIso,
    },
  };
  void saveStoredGroup(updatedGroup);

  res.json({
    ok: true,
    group: hydrateGroupPayload(updatedGroup, me, byId, usernames, storedMsgs),
    messages: storedMsgs.map((m) => formatGroupMessageForClient(m, byId)),
  });
});

app.post(
  '/api/member-groups/:groupId/messages',
  requireSupabase,
  requireMember,
  rateLimit('member_group_send', 45, 60_000),
  async (req, res) => {
    const session = res.locals.memberSession as NonNullable<
      Awaited<ReturnType<typeof resolveMemberSessionWithMeta>>
    >;
    const me = String(session.memberRow.id);
    const groupId = cleanText(req.params.groupId, 80);

    const rawKind = req.body?.kind;
    const kind: 'text' | 'image' | 'voice' =
      rawKind === 'image' ? 'image' : rawKind === 'voice' ? 'voice' : 'text';
    const text = cleanText(req.body?.text, 1500);
    const imageUrl = kind === 'image' ? isSafeDmImage(req.body?.imageUrl) : undefined;
    const audioUrl = kind === 'voice' ? isSafeDmAudio(req.body?.audioUrl) : undefined;
    const rawAudioSec = Number(req.body?.audioDurationSec);
    const audioDurationSec =
      kind === 'voice' && Number.isFinite(rawAudioSec) && rawAudioSec >= 0 && rawAudioSec <= 600
        ? Math.round(rawAudioSec)
        : undefined;

    if (kind === 'text' && !text) {
      res.status(400).json({ error: 'অনুগ্রহ করে বার্তা লিখুন' });
      return;
    }
    if (kind === 'image' && !imageUrl) {
      res.status(400).json({ error: 'ছবি সঠিক ফরম্যাটে নেই অথবা সাইজ অতিরিক্ত বড়' });
      return;
    }
    if (kind === 'voice' && !audioUrl) {
      res.status(400).json({ error: 'ভয়েস মেসেজ সঠিক ফরম্যাটে নেই অথবা সাইজ অতিরিক্ত বড়' });
      return;
    }

    const [{ data: groupRow }, { byId }] = await Promise.all([
      supabase!
        .from('moderator_activities')
        .select('after_data')
        .eq('id', groupId)
        .eq('entity_type', 'member_group')
        .maybeSingle(),
      loadMembersLookupMap(),
    ]);
    const group = groupRow?.after_data as StoredMemberGroup | undefined;
    if (!group || !group.memberIds.includes(me)) {
      res.status(403).json({ error: 'এই গ্রুপে মেসেজ পাঠানোর অনুমতি নেই' });
      return;
    }

    const id = makeId('mgm');
    const createdAt = new Date().toISOString();
    const stored: StoredMemberGroupMessage = {
      id,
      groupId,
      fromMemberId: me,
      text:
        text ||
        (kind === 'image' ? '📷 ছবি পাঠিয়েছেন' : kind === 'voice' ? '🎤 ভয়েস মেসেজ' : ''),
      kind,
      ...(imageUrl ? { imageUrl } : {}),
      ...(audioUrl ? { audioUrl } : {}),
      ...(audioDurationSec !== undefined ? { audioDurationSec } : {}),
      createdAt,
    };

    const { error } = await supabase!.from('moderator_activities').insert({
      id,
      actor_username: me,
      action: 'create',
      entity_type: 'member_group_message',
      entity_id: groupId,
      summary: `${session.memberRow.name} (${group.name})`.slice(0, 200),
      after_data: stored,
      created_at: createdAt,
      expires_at: new Date(Date.now() + 1000 * 60 * 60 * 24 * 3650).toISOString(),
    });
    if (error) {
      res.status(500).json({ error: 'গ্রুপ মেসেজ পাঠানো যায়নি' });
      return;
    }

    invalidateGroupCaches();

    void saveStoredGroup({
      ...group,
      updatedAt: createdAt,
      lastReadAtByMember: {
        ...(group.lastReadAtByMember || {}),
        [me]: createdAt,
      },
    });

    const formatted = formatGroupMessageForClient(stored, byId);
    for (const memberId of group.memberIds) {
      pushToMemberWs(memberId, 'group:message', { groupId, message: formatted });
    }

    res.json({ ok: true, message: formatted });
  },
);

app.post('/api/member-groups/:groupId/members', requireSupabase, requireMember, async (req, res) => {
  const session = res.locals.memberSession as NonNullable<
    Awaited<ReturnType<typeof resolveMemberSessionWithMeta>>
  >;
  const me = String(session.memberRow.id);
  const groupId = cleanText(req.params.groupId, 80);
  const action =
    req.body?.action === 'add'
      ? 'add'
      : req.body?.action === 'remove'
        ? 'remove'
        : req.body?.action === 'rename'
          ? 'rename'
          : '';
  if (!action) {
    res.status(400).json({ error: 'সঠিক অ্যাকশন নির্বাচন করুন' });
    return;
  }

  const [{ data: groupRow }, { byId, usernames }] = await Promise.all([
    supabase!
      .from('moderator_activities')
      .select('after_data')
      .eq('id', groupId)
      .eq('entity_type', 'member_group')
      .maybeSingle(),
    loadMembersLookupMap(),
  ]);
  const group = groupRow?.after_data as StoredMemberGroup | undefined;
  if (!group || !group.memberIds.includes(me)) {
    res.status(403).json({ error: 'গ্রুপে পরিবর্তন করার অনুমতি নেই' });
    return;
  }

  const isAdmin =
    (group.adminIds && group.adminIds.includes(me)) || group.createdByMemberId === me;
  const nowIso = new Date().toISOString();
  let sysText = '';
  let nextGroup: StoredMemberGroup = { ...group, updatedAt: nowIso };
  const notifyIds = new Set<string>(group.memberIds);

  if (action === 'add') {
    const targetId = cleanText(req.body?.memberId, 80);
    const targetRow = byId.get(targetId);
    if (!targetRow) {
      res.status(404).json({ error: 'সদস্য পাওয়া যায়নি' });
      return;
    }
    if (group.memberIds.includes(targetId)) {
      res.status(400).json({ error: 'এই সদস্য ইতিমধ্যেই গ্রুপে আছেন' });
      return;
    }
    nextGroup.memberIds = [...group.memberIds, targetId].slice(0, 100);
    notifyIds.add(targetId);
    sysText = `${session.memberRow.name} নতুন সদস্য ${targetRow.name}-কে গ্রুপে যুক্ত করেছেন`;
  } else if (action === 'remove') {
    if (!isAdmin) {
      res.status(403).json({ error: 'শুধুমাত্র গ্রুপ এডমিন সদস্য বাদ দিতে পারবেন' });
      return;
    }
    const targetId = cleanText(req.body?.memberId, 80);
    if (targetId === me) {
      res.status(400).json({ error: 'নিজেকে বাদ দিতে “গ্রুপ ছাড়ুন” ব্যবহার করুন' });
      return;
    }
    const targetRow = byId.get(targetId);
    nextGroup.memberIds = group.memberIds.filter((id) => id !== targetId);
    nextGroup.adminIds = (group.adminIds || []).filter((id) => id !== targetId);
    sysText = `${session.memberRow.name} ${targetRow?.name || 'একজন সদস্য'}-কে গ্রুপ থেকে সরিয়েছেন`;
  } else if (action === 'rename') {
    const nextName = cleanText(req.body?.name, 80);
    if (!nextName || nextName.length < 2) {
      res.status(400).json({ error: 'সঠিক গ্রুপের নাম লিখুন' });
      return;
    }
    nextGroup.name = nextName;
    sysText = `${session.memberRow.name} গ্রুপের নাম পরিবর্তন করে “${nextName}” রেখেছেন`;
  }

  await saveStoredGroup(nextGroup);
  if (sysText) {
    const sysMsg: StoredMemberGroupMessage = {
      id: makeId('mgm'),
      groupId,
      fromMemberId: me,
      text: sysText,
      kind: 'system',
      createdAt: nowIso,
    };
    await supabase!.from('moderator_activities').insert({
      id: sysMsg.id,
      actor_username: me,
      action: 'create',
      entity_type: 'member_group_message',
      entity_id: groupId,
      summary: sysText.slice(0, 180),
      after_data: sysMsg,
      created_at: nowIso,
      expires_at: new Date(Date.now() + 1000 * 60 * 60 * 24 * 3650).toISOString(),
    });
    const formattedSys = formatGroupMessageForClient(sysMsg, byId);
    for (const memberId of notifyIds) {
      pushToMemberWs(memberId, 'group:message', { groupId, message: formattedSys });
    }
  }

  for (const memberId of notifyIds) {
    const hydrated = hydrateGroupPayload(nextGroup, memberId, byId, usernames, []);
    pushToMemberWs(memberId, 'group:updated', { group: hydrated, removed: !nextGroup.memberIds.includes(memberId) });
  }

  res.json({
    ok: true,
    group: hydrateGroupPayload(nextGroup, me, byId, usernames, []),
  });
});

app.post('/api/member-groups/:groupId/leave', requireSupabase, requireMember, async (req, res) => {
  const session = res.locals.memberSession as NonNullable<
    Awaited<ReturnType<typeof resolveMemberSessionWithMeta>>
  >;
  const me = String(session.memberRow.id);
  const groupId = cleanText(req.params.groupId, 80);

  const [{ data: groupRow }, { byId, usernames }] = await Promise.all([
    supabase!
      .from('moderator_activities')
      .select('after_data')
      .eq('id', groupId)
      .eq('entity_type', 'member_group')
      .maybeSingle(),
    loadMembersLookupMap(),
  ]);
  const group = groupRow?.after_data as StoredMemberGroup | undefined;
  if (!group || !group.memberIds.includes(me)) {
    res.status(404).json({ error: 'গ্রুপ পাওয়া যায়নি' });
    return;
  }

  const nowIso = new Date().toISOString();
  const nextMembers = group.memberIds.filter((id) => id !== me);
  let nextAdmins = (group.adminIds || []).filter((id) => id !== me);
  if (nextAdmins.length === 0 && nextMembers.length > 0) {
    nextAdmins = [nextMembers[0]];
  }
  const nextGroup: StoredMemberGroup = {
    ...group,
    memberIds: nextMembers,
    adminIds: nextAdmins,
    updatedAt: nowIso,
  };
  await saveStoredGroup(nextGroup);

  const sysMsg: StoredMemberGroupMessage = {
    id: makeId('mgm'),
    groupId,
    fromMemberId: me,
    text: `${session.memberRow.name} গ্রুপ থেকে বের হয়ে গেছেন`,
    kind: 'system',
    createdAt: nowIso,
  };
  await supabase!.from('moderator_activities').insert({
    id: sysMsg.id,
    actor_username: me,
    action: 'create',
    entity_type: 'member_group_message',
    entity_id: groupId,
    summary: sysMsg.text.slice(0, 180),
    after_data: sysMsg,
    created_at: nowIso,
    expires_at: new Date(Date.now() + 1000 * 60 * 60 * 24 * 3650).toISOString(),
  });
  const formattedSys = formatGroupMessageForClient(sysMsg, byId);
  for (const memberId of nextMembers) {
    pushToMemberWs(memberId, 'group:message', { groupId, message: formattedSys });
    pushToMemberWs(memberId, 'group:updated', {
      group: hydrateGroupPayload(nextGroup, memberId, byId, usernames, [sysMsg]),
    });
  }

  res.json({ ok: true });
});

// --- Member-to-Member WebRTC Audio Call Signaling (HTTP/Supabase + WebSocket push) ---
interface StoredAudioCall {
  id: string;
  threadKey: string;
  callerId: string;
  callerMemberNo: string;
  callerName: string;
  callerPhotoUrl?: string;
  calleeId: string;
  calleeMemberNo: string;
  calleeName: string;
  calleePhotoUrl?: string;
  status: 'ringing' | 'active' | 'rejected' | 'ended';
  offerSdp?: string;
  answerSdp?: string;
  callerCandidates: string[];
  calleeCandidates: string[];
  callerOnHold?: boolean;
  calleeOnHold?: boolean;
  createdAt: string;
  updatedAt: string;
  answeredAt?: string;
  endedAt?: string;
  durationSec?: number;
  callLogRecorded?: boolean;
  endedReason?: string;
}

const audioCallMemCache = new Map<string, StoredAudioCall>();
const recordingCallLogIds = new Set<string>();
const CALL_RING_TIMEOUT_MS = 50_000;
const CALL_ACTIVE_TTL_MS = 1000 * 60 * 60 * 2;

function toBnDigitsStr(n: number | string): string {
  const bn = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return String(n).replace(/\d/g, (d) => bn[Number(d)] ?? d);
}

function formatCallDurationWordsBn(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins > 0) {
    return `${toBnDigitsStr(mins)} মিনিট ${toBnDigitsStr(secs)} সেকেন্ড`;
  }
  return `${toBnDigitsStr(secs)} সেকেন্ড`;
}

async function saveAudioCallRecord(call: StoredAudioCall): Promise<boolean> {
  audioCallMemCache.set(call.id, call);
  if (!supabase) return true;
  const { error } = await supabase.from('moderator_activities').upsert({
    id: call.id,
    actor_username: call.callerId,
    action: 'update',
    entity_type: 'member_audio_call',
    entity_id: call.id,
    summary: `Call ${call.callerMemberNo} -> ${call.calleeMemberNo} (${call.status})`.slice(0, 200),
    after_data: call,
    created_at: call.createdAt,
    expires_at: new Date(Date.now() + 1000 * 60 * 15).toISOString(),
  });
  return !error;
}

async function recordAudioCallDmLog(call: StoredAudioCall): Promise<void> {
  if (!supabase || call.callLogRecorded || recordingCallLogIds.has(call.id)) return;
  recordingCallLogIds.add(call.id);
  try {
    const dmId = `mdm_call_${call.id}`;
    const wasAnswered = Boolean(call.answeredAt);
    const outcome: 'completed' | 'missed' = wasAnswered ? 'completed' : 'missed';
    const computedSec = wasAnswered
      ? typeof call.durationSec === 'number' && Number.isFinite(call.durationSec) && call.durationSec >= 0
        ? Math.floor(call.durationSec)
        : Math.max(
            1,
            Math.round(
              (new Date(call.endedAt || call.updatedAt).getTime() -
                new Date(call.answeredAt!).getTime()) /
                1000,
            ),
          )
      : 0;
    const text =
      outcome === 'completed'
        ? `অডিও কল · ${formatCallDurationWordsBn(computedSec)}`
        : 'মিস কল';
    const createdAt = call.endedAt || call.updatedAt || new Date().toISOString();

    const stored: StoredMemberDm = {
      id: dmId,
      threadKey: call.threadKey,
      fromMemberId: call.callerId,
      toMemberId: call.calleeId,
      text,
      kind: 'call',
      callId: call.id,
      callOutcome: outcome,
      callDurationSec: computedSec,
      readAt: wasAnswered ? createdAt : null,
      createdAt,
    };

    const { error } = await supabase.from('moderator_activities').upsert({
      id: dmId,
      actor_username: call.callerId,
      action: 'create',
      entity_type: 'member_dm_message',
      entity_id: call.threadKey,
      summary: `${call.callerName} -> ${call.calleeName} (${outcome})`.slice(0, 200),
      after_data: stored,
      created_at: createdAt,
      expires_at: new Date(Date.now() + 1000 * 60 * 60 * 24 * 3650).toISOString(),
    });

    if (!error) {
      call.callLogRecorded = true;
      call.durationSec = computedSec;
      await saveAudioCallRecord(call);

      const responseMsg = {
        ...stored,
        fromMemberNo: call.callerMemberNo,
        fromName: call.callerName,
        toMemberNo: call.calleeMemberNo,
        toName: call.calleeName,
      };
      pushToMemberWs(call.calleeId, 'dm:message', {
        partnerId: call.callerId,
        message: responseMsg,
        requestStatus: 'accepted',
      });
      pushToMemberWs(call.callerId, 'dm:message', {
        partnerId: call.calleeId,
        message: responseMsg,
        requestStatus: 'accepted',
      });
    }
  } finally {
    recordingCallLogIds.delete(call.id);
  }
}

async function getAudioCallRecord(callId: string): Promise<StoredAudioCall | null> {
  if (!callId) return null;
  if (supabase) {
    const { data } = await supabase
      .from('moderator_activities')
      .select('after_data')
      .eq('entity_type', 'member_audio_call')
      .eq('entity_id', callId)
      .maybeSingle();
    if (data?.after_data && typeof data.after_data === 'object') {
      const parsed = data.after_data as StoredAudioCall;
      audioCallMemCache.set(parsed.id, parsed);
      return parsed;
    }
  }
  return audioCallMemCache.get(callId) || null;
}

async function listRecentAudioCallsForMember(memberId: string): Promise<StoredAudioCall[]> {
  const byId = new Map<string, StoredAudioCall>();
  if (supabase) {
    const sinceIso = new Date(Date.now() - 1000 * 60 * 5).toISOString();
    const { data } = await supabase
      .from('moderator_activities')
      .select('after_data')
      .eq('entity_type', 'member_audio_call')
      .gte('created_at', sinceIso)
      .order('created_at', { ascending: false })
      .limit(40);
    for (const r of data || []) {
      const c = r?.after_data as StoredAudioCall | undefined;
      if (c && (c.callerId === memberId || c.calleeId === memberId)) {
        byId.set(c.id, c);
        audioCallMemCache.set(c.id, c);
      }
    }
  }
  for (const c of audioCallMemCache.values()) {
    if (c.callerId === memberId || c.calleeId === memberId) {
      if (!byId.has(c.id)) byId.set(c.id, c);
    }
  }
  return Array.from(byId.values()).sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );
}

// Audio calling feature permanently disabled to eliminate background D1 row reads.
// Returning immediate static responses ensures even old cached browser tabs/PWAs trigger 0 DB reads.
const CALLS_DISABLED_MSG = 'অডিও কল অপশনটি বর্তমানে বন্ধ আছে।';

app.get('/api/member-calls/poll', (_req, res) => {
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.json({ ok: true, disabled: true, incomingCall: null, trackedCall: null });
});

app.get('/api/member-calls/ice-servers', (_req, res) => {
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.status(410).json({ ok: false, disabled: true, error: CALLS_DISABLED_MSG, iceServers: [] });
});

app.post('/api/member-calls/start', (_req, res) => {
  res.status(410).json({ ok: false, disabled: true, error: CALLS_DISABLED_MSG });
});

app.post('/api/member-calls/:id/answer', (_req, res) => {
  res.status(410).json({ ok: false, disabled: true, error: CALLS_DISABLED_MSG });
});

app.post('/api/member-calls/:id/candidate', (_req, res) => {
  res.status(410).json({ ok: false, disabled: true, error: CALLS_DISABLED_MSG });
});

app.post('/api/member-calls/:id/end', (_req, res) => {
  res.json({ ok: true, disabled: true });
});

app.post('/api/member-calls/:id/hold', (_req, res) => {
  res.status(410).json({ ok: false, disabled: true, error: CALLS_DISABLED_MSG });
});

// Super Admin: Safely purge ONLY obsolete member_audio_call signaling rows using indexed entity_type filter
app.post(
  '/api/admin/cleanup-disabled-calls',
  requireSupabase,
  requireSuperAdmin,
  async (_req, res) => {
    try {
      const { data: rows, error } = await supabase!
        .from('moderator_activities')
        .select('id')
        .eq('entity_type', 'member_audio_call')
        .limit(5000);
      if (error) {
        res.status(500).json({ ok: false, error: 'পুরোনো কল রেকর্ড খোঁজা যায়নি।' });
        return;
      }
      const ids = (rows || []).map((r: any) => String(r.id)).filter(Boolean);
      const deletedCount = ids.length > 0 ? await deleteModActivityIdsInBatches(ids) : 0;
      if (deletedCount > 0) {
        invalidateStorageStatsCache();
      }
      res.json({ ok: true, deletedCount });
    } catch {
      res.status(500).json({ ok: false, error: 'পুরোনো কল রেকর্ড পরিষ্কার করা যায়নি।' });
    }
  },
);

// Public: Resolve recipient profile for /letter/:memberRef composer page
app.get('/api/public/letter-recipient/:ref', requireSupabase, async (req, res) => {
  const rawRef = cleanText(decodeURIComponent(req.params.ref || ''), 80);
  if (!rawRef) {
    res.status(404).json({ ok: false, error: 'সদস্য পাওয়া যায়নি' });
    return;
  }
  const { data: row } = await findMemberRowByIdOrNo(
    rawRef,
    'id, member_no, name, profession, area, photo_visible',
  );
  if (!row) {
    res.status(404).json({ ok: false, error: 'সদস্য পাওয়া যায়নি' });
    return;
  }
  const extras = await loadSiteExtras();
  const id = String(row.id);
  res.json({
    ok: true,
    recipient: {
      id,
      memberNo: String(row.member_no || ''),
      name: String(row.name || 'সদস্য'),
      profession: String(row.profession || ''),
      area: String(row.area || ''),
      photoVisible: true,
      photoUrl: `/api/media/member/${encodeURIComponent(id)}`,
      username: extras.memberUsernames?.[id] || undefined,
    },
  });
});

// Public / Visitor: Send a letter ("চিঠি লিখুন") to a specific member
app.post(
  '/api/members/:id/letters',
  requireSupabase,
  rateLimit('member_letter_send', 15, 60_000),
  async (req, res) => {
    const rawTarget = cleanText(decodeURIComponent(req.params.id || ''), 80);
    const senderName = cleanText(req.body?.senderName, 80);
    const message = cleanText(req.body?.message, 2000);
    const designId = cleanLetterDesignId(req.body?.designId);
    const rawCardImage = isSafeImageDataOrUrl(req.body?.cardImageDataUrl);
    const cardImageDataUrl =
      rawCardImage && rawCardImage.startsWith('data:image/') ? rawCardImage : null;
    if (!senderName || !message) {
      res.status(400).json({ error: 'অনুগ্রহ করে আপনার নাম ও চিঠি লিখুন' });
      return;
    }

    const { data: recipientRow } = await findMemberRowByIdOrNo(
      rawTarget,
      'id, member_no, name, email',
    );
    if (!recipientRow) {
      res.status(404).json({ error: 'সদস্য পাওয়া যায়নি' });
      return;
    }

    const recipientId = String(recipientRow.id);
    const id = makeId('mltr');
    const createdAt = new Date().toISOString();
    const stored: StoredMemberLetter = {
      id,
      recipientMemberId: recipientId,
      senderName,
      message,
      designId,
      cardImageDataUrl,
      replyText: null,
      repliedAt: null,
      readByRecipient: false,
      createdAt,
    };

    const { error } = await supabase!.from('moderator_activities').insert({
      id,
      actor_username: senderName.slice(0, 60),
      action: 'create',
      entity_type: 'member_letter',
      entity_id: recipientId,
      summary: `${senderName} -> ${recipientRow.name}`.slice(0, 200),
      after_data: stored,
      created_at: createdAt,
      expires_at: new Date(Date.now() + 1000 * 60 * 60 * 24 * 3650).toISOString(),
    });

    if (error) {
      res.status(500).json({ error: 'চিঠি পাঠানো যায়নি' });
      return;
    }

    const previewMsg = message.length > 220 ? `${message.slice(0, 220)}...` : message;
    sendMemberEventEmailNotification({
      recipientEmail: recipientRow.email,
      subject: `নতুন চিঠি এসেছে (${senderName}) — চিরকুমার সংঘ বাংলাদেশ`,
      text: `প্রিয় ${recipientRow.name},\n\n"${senderName}" আপনাকে একটি নতুন চিঠি পাঠিয়েছেন:\n\n"${previewMsg}"\n\nচিঠিটি পড়তে, উত্তর লিখতে এবং কার্ড আকারে শেয়ার করতে আপনার সদস্য ড্যাশবোর্ডে প্রবেশ করুন।`,
      viewUrl: `${OFFICIAL_WEBSITE_URL}/member/dashboard`,
    });

    bumpSyncRevisionOnly();
    res.json({ ok: true, letterId: id });
  },
);

// Logged-in Member: Generate & download personalized print-ready certificate PNG
app.get('/api/member-certificate', requireSupabase, requireMember, async (_req, res) => {
  try {
    const session = res.locals.memberSession as NonNullable<
      Awaited<ReturnType<typeof resolveMemberSessionWithMeta>>
    >;
    const row = session.memberRow;
    const memberId = String(row.id);
    const memberNo = String(row.member_no || 'CKS');
    const username = session.extras.memberUsernames?.[memberId] || row.username || null;

    const pngBuffer = await renderMemberCertificatePng({
      id: memberId,
      memberNo,
      name: String(row.name || 'সদস্য'),
      area: row.area ? String(row.area) : null,
      bloodGroup: row.blood_group ? String(row.blood_group) : null,
      joinedAt: row.joined_at ? String(row.joined_at) : null,
      username: username ? String(username) : null,
    });

    const safeFileNo = memberNo.replace(/[^a-zA-Z0-9_-]/g, '');
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="CKS-Certificate-${safeFileNo || 'member'}.png"`,
    );
    res.send(pngBuffer);
  } catch (err) {
    console.error('Certificate generation error:', err);
    res.status(500).json({ error: 'সার্টিফিকেট তৈরি করা যায়নি, একটু পর আবার চেষ্টা করুন।' });
  }
});

// Logged-in Member: List received letters
app.get('/api/member-letters', requireSupabase, requireMember, async (_req, res) => {
  const session = res.locals.memberSession as NonNullable<
    Awaited<ReturnType<typeof resolveMemberSessionWithMeta>>
  >;
  const me = String(session.memberRow.id);
  const { data: rows, error } = await supabase!
    .from('moderator_activities')
    .select('id, after_data, created_at')
    .eq('entity_type', 'member_letter')
    .eq('entity_id', me)
    .order('created_at', { ascending: false })
    .limit(500);

  if (error) {
    res.status(500).json({ error: 'চিঠি তালিকা লোড করা যায়নি' });
    return;
  }

  const recipientPhotoVisible = Boolean(session.memberRow.photo_visible);
  const recipientUsername = session.extras.memberUsernames?.[me];
  const letters = (rows || [])
    .map((r: any) => {
      const d = r?.after_data as StoredMemberLetter | undefined;
      if (!d) return null;
      const letterId = String(d.id || r.id);
      return {
        id: letterId,
        recipientMemberId: me,
        recipientMemberNo: String(session.memberRow.member_no || ''),
        recipientName: String(session.memberRow.name || ''),
        recipientPhotoUrl: recipientPhotoVisible
          ? `/api/media/member/${encodeURIComponent(me)}`
          : undefined,
        recipientUsername,
        senderName: String(d.senderName || 'অজ্ঞাত'),
        message: String(d.message || ''),
        designId: cleanLetterDesignId(d.designId),
        cardImageUrl: d.cardImageDataUrl
          ? `/api/letters/${encodeURIComponent(letterId)}/og-image?v=${shortMediaHash(d.cardImageDataUrl)}`
          : null,
        replyText: d.replyText || null,
        repliedAt: d.repliedAt || null,
        readByRecipient: Boolean(d.readByRecipient),
        createdAt: String(d.createdAt || r.created_at),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const unreadCount = letters.filter((l) => !l.readByRecipient).length;
  res.json({ ok: true, letters, unreadCount });
});

// Logged-in Member: Save reply text on a received letter (for social media sharing)
app.post(
  '/api/member-letters/:id/reply',
  requireSupabase,
  requireMember,
  rateLimit('member_letter_reply', 30, 60_000),
  async (req, res) => {
    const session = res.locals.memberSession as NonNullable<
      Awaited<ReturnType<typeof resolveMemberSessionWithMeta>>
    >;
    const me = String(session.memberRow.id);
    const letterId = cleanText(req.params.id, 80);
    const replyText = cleanText(req.body?.replyText, 2000);
    if (!replyText) {
      res.status(400).json({ error: 'অনুগ্রহ করে চিঠির উত্তর লিখুন' });
      return;
    }

    const { data: row, error: fetchErr } = await supabase!
      .from('moderator_activities')
      .select('id, entity_id, after_data, created_at')
      .eq('id', letterId)
      .eq('entity_type', 'member_letter')
      .maybeSingle();

    if (fetchErr || !row || !row.after_data) {
      res.status(404).json({ error: 'চিঠিটি পাওয়া যায়নি' });
      return;
    }

    const current = row.after_data as StoredMemberLetter;
    if (String(current.recipientMemberId || row.entity_id) !== me) {
      res.status(403).json({ error: 'এই চিঠিতে উত্তর লেখার অনুমতি নেই' });
      return;
    }

    const repliedAt = new Date().toISOString();
    const updated: StoredMemberLetter = {
      ...current,
      replyText,
      repliedAt,
      cardImageDataUrl: null,
      readByRecipient: true,
    };

    const { error: updErr } = await supabase!
      .from('moderator_activities')
      .update({ after_data: updated })
      .eq('id', letterId);

    if (updErr) {
      res.status(500).json({ error: 'উত্তর সংরক্ষণ করা যায়নি' });
      return;
    }

    bumpSyncRevisionOnly();
    res.json({
      ok: true,
      letter: {
        id: String(updated.id || letterId),
        recipientMemberId: me,
        recipientMemberNo: String(session.memberRow.member_no || ''),
        recipientName: String(session.memberRow.name || ''),
        recipientPhotoUrl: `/api/media/member/${encodeURIComponent(me)}`,
        recipientUsername: session.extras.memberUsernames?.[me],
        senderName: String(updated.senderName || 'অজ্ঞাত'),
        message: String(updated.message || ''),
        designId: cleanLetterDesignId(updated.designId),
        cardImageUrl: null,
        replyText: updated.replyText || null,
        repliedAt: updated.repliedAt || null,
        readByRecipient: true,
        createdAt: String(updated.createdAt || row.created_at),
      },
    });
  },
);

// Logged-in Member: Store rendered letter card PNG/JPEG so OG shares display the exact design image
app.post(
  '/api/member-letters/:id/card-image',
  requireSupabase,
  requireMember,
  rateLimit('member_letter_card_img', 40, 60_000),
  async (req, res) => {
    const session = res.locals.memberSession as NonNullable<
      Awaited<ReturnType<typeof resolveMemberSessionWithMeta>>
    >;
    const me = String(session.memberRow.id);
    const letterId = cleanText(req.params.id, 80);
    const rawImg = isSafeImageDataOrUrl(req.body?.imageDataUrl);
    if (!rawImg || !rawImg.startsWith('data:image/')) {
      res.status(400).json({ error: 'সঠিক কার্ড ছবি প্রদান করুন' });
      return;
    }

    const { data: row } = await supabase!
      .from('moderator_activities')
      .select('id, entity_id, after_data')
      .eq('id', letterId)
      .eq('entity_type', 'member_letter')
      .maybeSingle();

    if (!row || !row.after_data) {
      res.status(404).json({ error: 'চিঠিটি পাওয়া যায়নি' });
      return;
    }

    const current = row.after_data as StoredMemberLetter;
    if (String(current.recipientMemberId || row.entity_id) !== me) {
      res.status(403).json({ error: 'অনুমতি নেই' });
      return;
    }

    const { error: updErr } = await supabase!
      .from('moderator_activities')
      .update({ after_data: { ...current, cardImageDataUrl: rawImg } })
      .eq('id', letterId);

    if (updErr) {
      res.status(500).json({ error: 'কার্ড ছবি সংরক্ষণ করা যায়নি' });
      return;
    }

    res.json({
      ok: true,
      cardImageUrl: `/api/letters/${encodeURIComponent(letterId)}/og-image?v=${shortMediaHash(rawImg)}`,
    });
  },
);

app.post('/api/member-letters/:id/read', requireSupabase, requireMember, async (req, res) => {
  const session = res.locals.memberSession as NonNullable<
    Awaited<ReturnType<typeof resolveMemberSessionWithMeta>>
  >;
  const me = String(session.memberRow.id);
  const letterId = cleanText(req.params.id, 80);

  const { data: row } = await supabase!
    .from('moderator_activities')
    .select('id, entity_id, after_data')
    .eq('id', letterId)
    .eq('entity_type', 'member_letter')
    .maybeSingle();

  if (!row || !row.after_data) {
    res.status(404).json({ error: 'চিঠিটি পাওয়া যায়নি' });
    return;
  }
  const current = row.after_data as StoredMemberLetter;
  if (String(current.recipientMemberId || row.entity_id) !== me) {
    res.status(403).json({ error: 'অনুমতি নেই' });
    return;
  }

  if (!current.readByRecipient) {
    await supabase!
      .from('moderator_activities')
      .update({ after_data: { ...current, readByRecipient: true } })
      .eq('id', letterId);
    bumpSyncRevisionOnly();
  }
  res.json({ ok: true });
});

app.delete('/api/member-letters/:id', requireSupabase, requireMember, async (req, res) => {
  const session = res.locals.memberSession as NonNullable<
    Awaited<ReturnType<typeof resolveMemberSessionWithMeta>>
  >;
  const me = String(session.memberRow.id);
  const letterId = cleanText(req.params.id, 80);

  const { data: row } = await supabase!
    .from('moderator_activities')
    .select('id, entity_id, after_data')
    .eq('id', letterId)
    .eq('entity_type', 'member_letter')
    .maybeSingle();

  if (!row || !row.after_data) {
    res.status(404).json({ error: 'চিঠিটি পাওয়া যায়নি' });
    return;
  }
  const current = row.after_data as StoredMemberLetter;
  if (String(current.recipientMemberId || row.entity_id) !== me) {
    res.status(403).json({ error: 'মুছে ফেলার অনুমতি নেই' });
    return;
  }

  const { error } = await supabase!.from('moderator_activities').delete().eq('id', letterId);
  if (error) {
    res.status(500).json({ error: 'চিঠি মুছে ফেলা যায়নি' });
    return;
  }
  bumpSyncRevisionOnly();
  res.json({ ok: true });
});

async function fetchPublicLetterById(letterId: string) {
  if (!supabase || !letterId) return null;
  const { data: row, error } = await supabase
    .from('moderator_activities')
    .select('id, entity_id, after_data, created_at')
    .eq('id', letterId)
    .eq('entity_type', 'member_letter')
    .maybeSingle();

  if (error || !row || !row.after_data) return null;
  const stored = row.after_data as StoredMemberLetter;
  const recipientId = String(stored.recipientMemberId || row.entity_id || '');
  if (!recipientId) return null;

  const [{ data: memberRow }, extras] = await Promise.all([
    supabase
      .from('members')
      .select('id, member_no, name, photo_visible')
      .eq('id', recipientId)
      .maybeSingle(),
    loadSiteExtras(),
  ]);

  const resolvedId = String(stored.id || row.id);
  return {
    id: resolvedId,
    recipientMemberId: recipientId,
    recipientMemberNo: String(memberRow?.member_no || ''),
    recipientName: String(memberRow?.name || 'সদস্য'),
    recipientPhotoUrl: memberRow
      ? `/api/media/member/${encodeURIComponent(recipientId)}`
      : undefined,
    recipientUsername: extras.memberUsernames?.[recipientId] || undefined,
    senderName: String(stored.senderName || 'অজ্ঞাত'),
    message: String(stored.message || ''),
    designId: cleanLetterDesignId(stored.designId),
    cardImageDataUrl: stored.cardImageDataUrl || null,
    cardImageUrl: stored.cardImageDataUrl
      ? `/api/letters/${encodeURIComponent(resolvedId)}/og-image?v=${shortMediaHash(stored.cardImageDataUrl)}`
      : null,
    replyText: stored.replyText || null,
    repliedAt: stored.repliedAt || null,
    readByRecipient: Boolean(stored.readByRecipient),
    createdAt: String(stored.createdAt || row.created_at),
  };
}

app.get('/api/public/letter/:id', requireSupabase, async (req, res) => {
  const id = cleanText(req.params.id, 80);
  const full = await fetchPublicLetterById(id);
  if (!full) {
    res.status(404).json({ ok: false, error: 'চিঠিটি পাওয়া যায়নি বা মুছে ফেলা হয়েছে' });
    return;
  }
  const { cardImageDataUrl: _omitRaw, ...letter } = full;
  res.json({ ok: true, letter });
});

app.post('/api/admin/bulk-whatsapp', requireSupabase, requireStaff, async (req, res) => {
  if (getDivisionalModScope(res)) {
    res.status(403).json({
      error: 'বিভাগীয় মডারেটর শুধুমাত্র নিজ বিভাগের সদস্যদের কাছে ইমেইলে বাল্ক নোটিশ পাঠাতে পারবেন।',
    });
    return;
  }
  const env = getBulkChannelEnv();
  if (!env.whatsappConfigured) {
    res.status(400).json({
      configured: false,
      error:
        'সার্ভারে WhatsApp Cloud API সেটআপ করা নেই। নিচের ব্রাউজার হোয়াটসঅ্যাপ কিউ ব্যবহার করুন।',
    });
    return;
  }

  const mode = req.body?.mode === 'template' ? 'template' : 'text';
  const message = cleanText(req.body?.message, 4096);
  const rawViewUrl = cleanText(req.body?.viewUrl, 500);
  const safeViewUrl = rawViewUrl && isSafeHttpUrl(rawViewUrl) ? rawViewUrl : undefined;
  const templateName = cleanText(req.body?.templateName, 120) || env.waTemplateName || 'hello_world';
  const templateLang = cleanText(req.body?.templateLang, 20) || 'en_US';
  const rawMemberIds = Array.isArray(req.body?.memberIds) ? req.body.memberIds : [];
  const memberIds: string[] = Array.from(
    new Set<string>(
      rawMemberIds
        .filter((v: unknown): v is string => typeof v === 'string')
        .map((s: string) => cleanText(s, 80))
        .filter(Boolean),
    ),
  ).slice(0, 50);

  if (mode === 'text' && !message) {
    res.status(400).json({ error: 'হোয়াটসঅ্যাপ বার্তা লিখুন' });
    return;
  }
  if (memberIds.length === 0) {
    res.status(400).json({ error: 'অন্তত একজন সদস্য নির্বাচন করুন' });
    return;
  }

  const { data: rows, error: dbErr } = await supabase!
    .from('members')
    .select('id, name, phone')
    .in('id', memberIds);

  if (dbErr) {
    res.status(500).json({ error: 'সদস্যদের ফোন নম্বর আনা যায়নি' });
    return;
  }

  const rowMap = new Map((rows || []).map((r: Record<string, any>) => [String(r.id), r]));
  const endpoint = `https://graph.facebook.com/v22.0/${encodeURIComponent(env.waPhoneNumberId)}/messages`;

  type WaStatus = 'sent' | 'no_whatsapp' | 'template_required' | 'invalid_number' | 'failed';
  const results: { memberId: string; phone: string; status: WaStatus; detail?: string }[] = [];

  const processOne = async (memberId: string) => {
    const row = rowMap.get(memberId);
    const rawPhone = String(row?.phone || '');
    const waDigits = normalizeServerBdPhone(rawPhone);
    if (!waDigits) {
      return { memberId, phone: rawPhone, status: 'invalid_number' as WaStatus, detail: 'অবৈধ নম্বর' };
    }

    const personalizedText = appendOfficialFooter(
      message
        .replace(/\{name\}/gi, String(row?.name || 'ভাই'))
        .replace(/\{সদস্য\}/g, String(row?.name || 'ভাই')),
      safeViewUrl,
    ).slice(0, 4096);

    const payload =
      mode === 'template'
        ? {
            messaging_product: 'whatsapp',
            to: waDigits,
            type: 'template',
            template: {
              name: templateName,
              language: { code: templateLang },
            },
          }
        : {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: waDigits,
            type: 'text',
            text: {
              preview_url: Boolean(safeViewUrl),
              body: personalizedText,
            },
          };

    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.waToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        messages?: { id?: string }[];
        error?: { code?: number; message?: string };
      };
      if (resp.ok && data?.messages?.[0]?.id) {
        return { memberId, phone: waDigits, status: 'sent' as WaStatus };
      }
      const code = Number(data?.error?.code || 0);
      const errMsg = String(data?.error?.message || `HTTP ${resp.status}`).slice(0, 140);
      if (code === 131026 || /not.*whatsapp|incapable/i.test(errMsg)) {
        return { memberId, phone: waDigits, status: 'no_whatsapp' as WaStatus, detail: 'হোয়াটসঅ্যাপ নেই' };
      }
      if (code === 131047) {
        return {
          memberId,
          phone: waDigits,
          status: 'template_required' as WaStatus,
          detail: 'টেমপ্লেট মোড প্রয়োজন (২৪ ঘণ্টা মেয়াদ শেষ)',
        };
      }
      return { memberId, phone: waDigits, status: 'failed' as WaStatus, detail: errMsg };
    } catch (e: any) {
      return {
        memberId,
        phone: waDigits,
        status: 'failed' as WaStatus,
        detail: String(e?.message || 'নেটওয়ার্ক ত্রুটি').slice(0, 120),
      };
    }
  };

  // Process in small batches of 5 to respect rate limits and Vercel timeouts
  for (let i = 0; i < memberIds.length; i += 5) {
    const chunk = memberIds.slice(i, i + 5);
    const chunkRes = await Promise.all(chunk.map(processOne));
    results.push(...chunkRes);
  }

  const summary = {
    sent: results.filter((r) => r.status === 'sent').length,
    noWhatsapp: results.filter((r) => r.status === 'no_whatsapp').length,
    templateRequired: results.filter((r) => r.status === 'template_required').length,
    invalid: results.filter((r) => r.status === 'invalid_number').length,
    failed: results.filter((r) => r.status === 'failed').length,
  };

  await recordModeratorActivity(res, {
    action: 'bulk_add',
    entityType: 'bulk_whatsapp',
    entityId: makeId('bwa'),
    summary: `বাল্ক হোয়াটসঅ্যাপ (${summary.sent} সফল, ${summary.noWhatsapp} WA নেই, ${
      summary.failed + summary.invalid + summary.templateRequired
    } ব্যর্থ)`,
    afterData: {
      mode,
      totalRequested: memberIds.length,
      ...summary,
    },
  });

  res.json({ ok: true, results, summary });
});

async function findMemberRowByIdOrNo(
  idOrNo: string,
  selectCols: string,
): Promise<{ data: Record<string, any> | null; error: any }> {
  if (!supabase) return { data: null, error: null };
  const cleanLookup = cleanText(idOrNo, 80);
  if (!cleanLookup) return { data: null, error: null };

  let res: { data: Record<string, any> | null; error: any } = (await supabase
    .from('members')
    .select(selectCols)
    .eq('id', cleanLookup)
    .maybeSingle()) as unknown as { data: Record<string, any> | null; error: any };
  if (!res.data && !res.error) {
    res = (await supabase
      .from('members')
      .select(selectCols)
      .ilike('member_no', cleanLookup)
      .maybeSingle()) as unknown as { data: Record<string, any> | null; error: any };
  }
  if (!res.data && !res.error) {
    const cleanUsername = cleanLookup.replace(/^@+/, '').toLowerCase();
    if (cleanUsername) {
      const extras = await loadSiteExtras();
      const matchedId = Object.entries(extras.memberUsernames || {}).find(
        ([, uname]) => String(uname || '').toLowerCase() === cleanUsername,
      )?.[0];
      if (matchedId) {
        res = (await supabase
          .from('members')
          .select(selectCols)
          .eq('id', matchedId)
          .maybeSingle()) as unknown as { data: Record<string, any> | null; error: any };
      }
    }
  }
  return res;
}

app.get('/api/public/member/:id', async (req, res) => {
  if (!supabase) {
    res.status(404).json({ ok: false, error: 'Database unavailable' });
    return;
  }
  const id = cleanText(req.params.id, 80);
  if (!id) {
    res.status(400).json({ ok: false, error: 'Invalid member id' });
    return;
  }

  const normalizedLookup = id.toLowerCase();
  const normalizedNoAt = normalizedLookup.replace(/^@+/, '');
  let [{ data, error }, extras] = await Promise.all([
    findMemberRowByIdOrNo(
      id,
      'id, member_no, name, age, profession, area, blood_group, education, phone, email, hobbies, about, photo_url, photo_visible, joined_at',
    ),
    loadSiteExtras(true),
  ]);
  if (error && isMissingSchemaError(error)) {
    ({ data, error } = await findMemberRowByIdOrNo(
      id,
      'id, member_no, name, age, profession, area, education, phone, email, hobbies, about, photo_url, photo_visible, joined_at',
    ));
  }
  if (error || !data) {
    res.status(404).json({ ok: false, error: 'সদস্য পাওয়া যায়নি' });
    return;
  }

  const mappedMember = mapMemberRow(
    data,
    false,
    false,
    extras.memberBloodGroups,
    extras.memberUsernames,
    extras.memberReferrals,
  );
  sendCompressedJson(
    req,
    res,
    { ok: true, member: mappedMember },
    'no-store, no-cache, must-revalidate, proxy-revalidate',
  );
});

const PUBLIC_BLOOD_DONOR_ENTITY_TYPE = 'public_blood_donor';

function normalizePublicDonorPhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const ascii = normalizeAsciiDigits(raw).trim();
  const stripped = ascii.replace(/[\s\-()]/g, '');
  if (/^\+?8801[3-9]\d{8}$/.test(stripped)) {
    return stripped.replace(/^\+?88/, '');
  }
  if (/^01[3-9]\d{8}$/.test(stripped)) {
    return stripped;
  }
  if (/^\+\d{8,15}$/.test(stripped)) {
    return stripped;
  }
  return null;
}

function mapPublicBloodDonorRow(row: Record<string, any>, includePhone: boolean) {
  const d = row.after_data && typeof row.after_data === 'object' ? row.after_data : {};
  const rawPhoto = typeof d.photoUrl === 'string' && d.photoUrl.trim() ? d.photoUrl.trim() : undefined;
  const safePhoto =
    rawPhoto && /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(rawPhoto)
      ? rawPhoto
      : undefined;
  const rawPhone = typeof d.phone === 'string' ? d.phone.trim() : '';
  return {
    id: String(row.id),
    name: typeof d.name === 'string' ? d.name : '',
    bloodGroup: cleanBloodGroup(d.bloodGroup) || '',
    area: typeof d.area === 'string' ? d.area : '',
    division: typeof d.division === 'string' ? d.division : undefined,
    district: typeof d.district === 'string' ? d.district : undefined,
    upazila: typeof d.upazila === 'string' ? d.upazila : undefined,
    photoUrl: safePhoto,
    photoVisible: true,
    hasPhone: Boolean(rawPhone),
    phone: includePhone && rawPhone ? rawPhone : undefined,
    isPublicDonor: true as const,
    joinedAt:
      typeof row.created_at === 'string' && row.created_at.length >= 10
        ? row.created_at.slice(0, 10)
        : todayIso(),
  };
}

// Public: List standalone (non-member) blood donors (phone hidden for non-admin callers)
app.get('/api/public/blood-donors', requireSupabase, async (req, res) => {
  const staff = await resolveStaffSession(req).catch(() => null);
  const isSuperAdmin = staff?.role === 'admin';
  const { data, error } = await supabase!
    .from('moderator_activities')
    .select('id, after_data, created_at')
    .eq('entity_type', PUBLIC_BLOOD_DONOR_ENTITY_TYPE)
    .order('created_at', { ascending: false })
    .limit(500);
  if (error) {
    if (isMissingSchemaError(error)) {
      res.json({ ok: true, donors: [] });
      return;
    }
    res.status(500).json({ ok: false, error: 'রক্তদাতা তালিকা লোড করা যায়নি' });
    return;
  }
  const donors = (data || [])
    .map((r: any) => mapPublicBloodDonorRow(r, isSuperAdmin))
    .filter((d) => Boolean(d.name));
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.json({ ok: true, donors });
});

// Public: Register a standalone (non-member) blood donor directly onto the Emergency Blood Search list
app.post(
  '/api/public/blood-donors',
  requireSupabase,
  rateLimit('public_blood_donor_submit', 10, 60_000),
  async (req, res) => {
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    const name = cleanText(b.name, 100);
    if (!name || name.length < 2) {
      res.status(400).json({ ok: false, error: 'অনুগ্রহ করে আপনার সঠিক নাম লিখুন' });
      return;
    }

    const normalizedPhone = normalizePublicDonorPhone(b.phone);
    if (!normalizedPhone) {
      res.status(400).json({ ok: false, error: 'অনুগ্রহ করে সঠিক মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)' });
      return;
    }

    const bloodGroup = cleanBloodGroup(b.bloodGroup);
    if (!bloodGroup) {
      res.status(400).json({ ok: false, error: 'অনুগ্রহ করে আপনার রক্তের গ্রুপ নির্বাচন করুন' });
      return;
    }

    const division = cleanText(b.division, 60);
    const district = cleanText(b.district, 60);
    const upazila = cleanText(b.upazila, 60);
    if (!division || !district) {
      res.status(400).json({ ok: false, error: 'অনুগ্রহ করে বিভাগ ও জেলা নির্বাচন করুন' });
      return;
    }
    const validDivision = BD_DIVISIONS.find((d) => d.name === division);
    if (!validDivision) {
      res.status(400).json({ ok: false, error: 'সঠিক বিভাগ নির্বাচন করুন' });
      return;
    }
    const validDistrict = validDivision.districts.find((d) => d.name === district);
    if (!validDistrict) {
      res.status(400).json({ ok: false, error: 'নির্বাচিত বিভাগের সঠিক জেলা নির্বাচন করুন' });
      return;
    }
    if (upazila && validDistrict.upazilas.length > 0 && !validDistrict.upazilas.includes(upazila)) {
      res.status(400).json({ ok: false, error: 'সঠিক উপজেলা নির্বাচন করুন' });
      return;
    }
    const area = formatLocationArea(division, district, upazila);

    let storedPhoto: string | undefined;
    if (typeof b.photoUrl === 'string' && b.photoUrl.trim()) {
      const trimmedPhoto = b.photoUrl.trim();
      const rasterMatch = trimmedPhoto.match(
        /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/i,
      );
      if (!rasterMatch || trimmedPhoto.length > 3_000_000) {
        res.status(400).json({ ok: false, error: 'অনুগ্রহ করে বৈধ ছবি আপলোড করুন (JPG, PNG বা WebP)' });
        return;
      }
      try {
        const meta = await sharp(Buffer.from(rasterMatch[2], 'base64')).metadata();
        if (!meta.format || !['jpeg', 'png', 'webp'].includes(meta.format)) {
          res.status(400).json({ ok: false, error: 'অনুগ্রহ করে বৈধ ছবি আপলোড করুন (JPG, PNG বা WebP)' });
          return;
        }
      } catch {
        res.status(400).json({ ok: false, error: 'অনুগ্রহ করে বৈধ ছবি আপলোড করুন (JPG, PNG বা WebP)' });
        return;
      }
      const compressed = await normalizeUploadedImageForStorage(trimmedPhoto, {
        maxDim: 480,
        quality: 76,
        maxBytes: 45_000,
      });
      if (
        compressed &&
        /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(compressed)
      ) {
        storedPhoto = compressed;
      }
    }

    // Prevent duplicate standalone donor registration with the same phone number
    const { data: existingRows, error: existErr } = await supabase!
      .from('moderator_activities')
      .select('id, after_data')
      .eq('entity_type', PUBLIC_BLOOD_DONOR_ENTITY_TYPE)
      .limit(500);
    if (!existErr && Array.isArray(existingRows)) {
      const dup = existingRows.find((r: any) => {
        const existingPhone = normalizePublicDonorPhone(r?.after_data?.phone);
        return existingPhone && existingPhone === normalizedPhone;
      });
      if (dup) {
        res.status(409).json({
          ok: false,
          error: 'এই মোবাইল নম্বর দিয়ে আগেই রক্তদাতা হিসেবে নিবন্ধন করা হয়েছে',
        });
        return;
      }
    }

    const id = makeId('bdon');
    const nowIso = new Date().toISOString();
    const expiresIso = new Date(Date.now() + 1000 * 60 * 60 * 24 * 365 * 20).toISOString();
    const payload = {
      name,
      bloodGroup,
      phone: normalizedPhone,
      division,
      district,
      upazila: upazila || undefined,
      area,
      photoUrl: storedPhoto,
      createdAt: nowIso,
    };

    const { error: insertErr } = await supabase!.from('moderator_activities').insert({
      id,
      actor_username: 'public_donor',
      action: 'create',
      entity_type: PUBLIC_BLOOD_DONOR_ENTITY_TYPE,
      entity_id: id,
      summary: `পাবলিক রক্তদাতা যুক্ত: ${name} (${bloodGroup})`,
      before_data: null,
      after_data: payload,
      created_at: nowIso,
      expires_at: expiresIso,
    });

    if (insertErr) {
      res.status(500).json({ ok: false, error: 'রক্তদাতা হিসেবে যুক্ত করা যায়নি — আবার চেষ্টা করুন' });
      return;
    }

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.status(201).json({
      ok: true,
      donor: mapPublicBloodDonorRow({ id, after_data: payload, created_at: nowIso }, false),
    });
  },
);

// Super Admin: Remove a standalone public blood donor entry
app.delete(
  '/api/admin/blood-donors/:id',
  requireSupabase,
  requireSuperAdmin,
  async (req, res) => {
    const id = cleanText(req.params.id, 100);
    if (!id || !id.startsWith('bdon_')) {
      res.status(400).json({ ok: false, error: 'সঠিক রক্তদাতা আইডি নয়' });
      return;
    }
    const { error } = await supabase!
      .from('moderator_activities')
      .delete()
      .eq('id', id)
      .eq('entity_type', PUBLIC_BLOOD_DONOR_ENTITY_TYPE);
    if (error) {
      res.status(500).json({ ok: false, error: 'রক্তদাতা মুছে ফেলা যায়নি' });
      return;
    }
    res.json({ ok: true });
  },
);

// Public: Emergency blood donor direct-call lookup (members with a blood group OR standalone public blood donors)
app.get(
  '/api/public/blood-donor-phone/:id',
  requireSupabase,
  rateLimit('blood_donor_call', 20, 60_000),
  async (req, res) => {
    const id = cleanText(req.params.id, 100);
    if (!id) {
      res.status(404).json({ ok: false, error: 'রক্তদাতা পাওয়া যায়নি' });
      return;
    }
    if (id.startsWith('bdon_')) {
      const { data: pubRow, error: pubErr } = await supabase!
        .from('moderator_activities')
        .select('id, after_data')
        .eq('id', id)
        .eq('entity_type', PUBLIC_BLOOD_DONOR_ENTITY_TYPE)
        .maybeSingle();
      if (pubErr || !pubRow || !pubRow.after_data || typeof pubRow.after_data !== 'object') {
        res.status(404).json({ ok: false, error: 'রক্তদাতা পাওয়া যায়নি' });
        return;
      }
      const rawPhone = normalizeAsciiDigits(
        typeof pubRow.after_data.phone === 'string' ? pubRow.after_data.phone : '',
      ).replace(/[^+\d]/g, '');
      if (!rawPhone) {
        res.status(404).json({ ok: false, error: 'রক্তদাতার মোবাইল নম্বর যুক্ত নেই' });
        return;
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.json({ ok: true, phone: rawPhone });
      return;
    }
    let [{ data, error }, extras] = await Promise.all([
      findMemberRowByIdOrNo(id, 'id, phone, blood_group'),
      loadSiteExtras(),
    ]);
    if (error && isMissingSchemaError(error)) {
      ({ data, error } = await findMemberRowByIdOrNo(id, 'id, phone'));
    }
    if (error || !data) {
      res.status(404).json({ ok: false, error: 'রক্তদাতা পাওয়া যায়নি' });
      return;
    }
    const memberId = String(data.id);
    const bloodGroup =
      cleanBloodGroup(data.blood_group) || cleanBloodGroup(extras.memberBloodGroups?.[memberId]);
    if (!bloodGroup) {
      res.status(403).json({ ok: false, error: 'এই নম্বরটি শুধুমাত্র এডমিনের জন্য সংরক্ষিত' });
      return;
    }
    const rawPhone = normalizeAsciiDigits(typeof data.phone === 'string' ? data.phone : '').replace(
      /[^+\d]/g,
      '',
    );
    if (!rawPhone) {
      res.status(404).json({ ok: false, error: 'রক্তদাতার মোবাইল নম্বর যুক্ত নেই' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.json({ ok: true, phone: rawPhone });
  },
);

function guessImageContentType(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  return 'image/jpeg';
}

function sendLocalImageFile(res: Response, relPath: string): boolean {
  const cleanRel = relPath.replace(/^\/+/, '').split('?')[0];
  const candidates = [
    path.resolve(process.cwd(), cleanRel),
    path.resolve(process.cwd(), 'public', cleanRel),
    path.resolve(process.cwd(), 'dist', cleanRel),
    path.resolve(process.cwd(), 'public', 'pwa-512x512.png'),
    path.resolve(process.cwd(), 'dist', 'pwa-512x512.png'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p) && fs.statSync(p).isFile()) {
      res.setHeader('Content-Type', guessImageContentType(p));
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(fs.readFileSync(p));
      return true;
    }
  }
  return false;
}

// Public OpenGraph thumbnail endpoints (streams real 200 OK image bytes for Messenger/WhatsApp/Facebook)
async function sendOgImageValue(
  req: Request,
  res: Response,
  rawImageUrl: string | null | undefined,
  fallbackAssetRelPath = 'src/assets/images/hero_dhaka_brotherhood_1796634923228.jpg',
) {
  const val = typeof rawImageUrl === 'string' ? rawImageUrl.trim() : '';
  const dataMatch = val.match(/^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (dataMatch) {
    const buf = Buffer.from(dataMatch[2].replace(/\s+/g, ''), 'base64');
    res.setHeader('Content-Type', dataMatch[1]);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(buf);
    return;
  }

  if (/^https?:\/\//i.test(val)) {
    try {
      const upstream = await fetch(val, {
        signal: AbortSignal.timeout(4500),
        headers: {
          Accept: 'image/*,*/*;q=0.8',
          'User-Agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
        },
      });
      const ct = (upstream.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (upstream.ok && ct.startsWith('image/')) {
        const ab = await upstream.arrayBuffer();
        if (ab.byteLength > 0 && ab.byteLength <= 8 * 1024 * 1024) {
          res.setHeader('Content-Type', ct);
          res.setHeader('Cache-Control', 'public, max-age=3600');
          res.send(Buffer.from(ab));
          return;
        }
      }
    } catch {
      // Fall back to redirect below
    }
    res.redirect(302, val);
    return;
  }

  if (val.startsWith('/')) {
    if (!val.startsWith('/api/') && sendLocalImageFile(res, val)) {
      return;
    }
    res.redirect(302, `${getRequestOrigin(req)}${val}`);
    return;
  }

  if (sendLocalImageFile(res, fallbackAssetRelPath)) {
    return;
  }
  res.redirect(302, `${getRequestOrigin(req)}/pwa-512x512.png?v=2`);
}

function getRequestOrigin(req: Request): string {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
    .split(',')[0]
    .trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'cirokumar.vercel.app')
    .split(',')[0]
    .trim();
  return `${proto}://${host}`;
}

async function fetchSiteHeroOrLogoImage(): Promise<string | null> {
  if (!supabase) return null;
  try {
    const { data } = await supabase
      .from('site_settings')
      .select('hero_images, logo_url')
      .eq('id', 1)
      .maybeSingle();
    const heroes = Array.isArray(data?.hero_images) ? data.hero_images : [];
    const firstHero = heroes.find((x: unknown) => typeof x === 'string' && x.trim().length > 0);
    if (typeof firstHero === 'string' && firstHero.trim()) return firstHero.trim();
    if (typeof data?.logo_url === 'string' && data.logo_url.trim()) return data.logo_url.trim();
  } catch {
    // ignore
  }
  return null;
}

async function fetchLatestTableImage(table: 'news' | 'notices' | 'events', orderCol = 'date'): Promise<string | null> {
  if (!supabase) return null;
  try {
    let rows: Record<string, any>[] | null = null;
    const primary = await supabase
      .from(table)
      .select('image_url, images')
      .order(orderCol, { ascending: false })
      .limit(12);
    rows = primary.data as Record<string, any>[] | null;
    if (primary.error && isMissingSchemaError(primary.error)) {
      const fb = await supabase
        .from(table)
        .select('image_url')
        .order(orderCol, { ascending: false })
        .limit(12);
      rows = fb.data as Record<string, any>[] | null;
    }
    for (const row of rows || []) {
      const img = decodeRowImages(row).imageUrl;
      if (img) return img;
    }
  } catch {
    // ignore
  }
  return null;
}

app.get('/api/news/:id/og-image', async (req, res) => {
  if (!supabase) {
    await sendOgImageValue(req, res, null);
    return;
  }
  const id = cleanText(req.params.id, 80);
  let { data, error } = await supabase.from('news').select('image_url, images').eq('id', id).maybeSingle();
  if (error && isMissingSchemaError(error)) {
    ({ data } = await supabase.from('news').select('image_url').eq('id', id).maybeSingle());
  }
  const media = decodeRowImages(data);
  const chosen = media.imageUrl || (await fetchSiteHeroOrLogoImage());
  await sendOgImageValue(req, res, chosen);
});

app.get('/api/notices/:id/og-image', async (req, res) => {
  if (!supabase) {
    await sendOgImageValue(req, res, null);
    return;
  }
  const id = cleanText(req.params.id, 80);
  let { data, error } = await supabase.from('notices').select('image_url, images').eq('id', id).maybeSingle();
  if (error && isMissingSchemaError(error)) {
    ({ data } = await supabase.from('notices').select('image_url').eq('id', id).maybeSingle());
  }
  const media = decodeRowImages(data);
  const chosen = media.imageUrl || (await fetchSiteHeroOrLogoImage());
  await sendOgImageValue(req, res, chosen);
});

app.get('/api/events/:id/og-image', async (req, res) => {
  if (!supabase) {
    await sendOgImageValue(req, res, null, 'src/assets/images/event_monthly_meet_1796634924715.jpg');
    return;
  }
  const id = cleanText(req.params.id, 80);
  let { data, error } = await supabase.from('events').select('image_url, images').eq('id', id).maybeSingle();
  if (error && isMissingSchemaError(error)) {
    ({ data } = await supabase.from('events').select('image_url').eq('id', id).maybeSingle());
  }
  const media = decodeRowImages(data);
  const chosen = media.imageUrl || (await fetchSiteHeroOrLogoImage());
  await sendOgImageValue(req, res, chosen, 'src/assets/images/event_monthly_meet_1796634924715.jpg');
});

app.get('/api/members/:id/og-image', async (req, res) => {
  if (!supabase) {
    await sendOgImageValue(req, res, null, 'src/assets/images/crest_emblem_1796634922950.jpg');
    return;
  }
  const id = cleanText(req.params.id, 80);
  const { data } = await findMemberRowByIdOrNo(id, 'photo_url, photo_visible');
  const chosen = data?.photo_url ? data.photo_url : await fetchSiteHeroOrLogoImage();
  await sendOgImageValue(req, res, chosen, 'src/assets/images/crest_emblem_1796634922950.jpg');
});

app.get('/api/letters/:id/og-image', async (req, res) => {
  if (!supabase) {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    await sendOgImageValue(req, res, null, 'src/assets/images/crest_emblem_1796634922950.jpg');
    return;
  }
  const id = cleanText(req.params.id, 80);
  const letter = await fetchPublicLetterById(id);
  let chosen: string | null = letter?.cardImageDataUrl || null;
  if (!chosen) {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    if (letter?.recipientMemberId) {
      const { data } = await findMemberRowByIdOrNo(letter.recipientMemberId, 'photo_url, photo_visible');
      if (data?.photo_url) {
        chosen = data.photo_url;
      }
    }
    if (!chosen) chosen = await fetchSiteHeroOrLogoImage();
  }
  await sendOgImageValue(req, res, chosen, 'src/assets/images/crest_emblem_1796634922950.jpg');
});

app.get('/api/committees/:id/og-image', async (req, res) => {
  if (!supabase) {
    await sendOgImageValue(req, res, null, 'src/assets/images/crest_emblem_1796634922950.jpg');
    return;
  }
  const id = cleanText(req.params.id, 80);
  let chosen: string | null = null;
  try {
    const { data: assignments } = await supabase
      .from('committee_assignments')
      .select('member_id')
      .eq('committee_id', id)
      .limit(10);
    const memberIds = (assignments || []).map((a) => a.member_id).filter(Boolean);
    if (memberIds.length > 0) {
      const { data: members } = await supabase
        .from('members')
        .select('id, photo_url, photo_visible')
        .in('id', memberIds);
      for (const mId of memberIds) {
        const m = (members || []).find((x) => x.id === mId);
        if (m?.photo_url) {
          chosen = m.photo_url;
          break;
        }
      }
    }
  } catch {
    // ignore
  }
  if (!chosen) chosen = await fetchSiteHeroOrLogoImage();
  await sendOgImageValue(req, res, chosen, 'src/assets/images/crest_emblem_1796634922950.jpg');
});

app.get('/api/og-image/page', async (req, res) => {
  const rawPath = typeof req.query.path === 'string' ? req.query.path.trim().toLowerCase() : '/';
  let chosen: string | null = null;
  let fallbackAsset = 'src/assets/images/hero_dhaka_brotherhood_1796634923228.jpg';

  if (rawPath === '/news') {
    chosen = await fetchLatestTableImage('news');
  } else if (rawPath === '/notices') {
    chosen = await fetchLatestTableImage('notices');
  } else if (rawPath === '/events') {
    chosen = await fetchLatestTableImage('events');
    fallbackAsset = 'src/assets/images/event_monthly_meet_1796634924715.jpg';
  } else if (rawPath === '/members' && supabase) {
    try {
      const { data } = await supabase
        .from('members')
        .select('photo_url')
        .not('photo_url', 'is', null)
        .limit(5);
      chosen = (data || []).find((r) => typeof r.photo_url === 'string' && r.photo_url.trim())?.photo_url || null;
    } catch {
      // ignore
    }
  } else if (rawPath === '/committees') {
    fallbackAsset = 'src/assets/images/crest_emblem_1796634922950.jpg';
  }

  if (!chosen) {
    chosen = await fetchSiteHeroOrLogoImage();
  }
  await sendOgImageValue(req, res, chosen, fallbackAsset);
});

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function injectOpenGraphMeta(
  html: string,
  meta: {
    title: string;
    description: string;
    imageUrl: string;
    pageUrl: string;
    type?: string;
  },
): string {
  const safeTitle = escapeHtmlAttr(meta.title);
  const safeDesc = escapeHtmlAttr(meta.description);
  const safeImg = escapeHtmlAttr(meta.imageUrl);
  const safeUrl = escapeHtmlAttr(meta.pageUrl);
  const safeType = escapeHtmlAttr(meta.type || 'article');
  const secureImgTag = meta.imageUrl.startsWith('https://')
    ? `\n    <meta property="og:image:secure_url" content="${safeImg}" />`
    : '';

  let out = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`);
  const extraTags = `
    <meta name="description" content="${safeDesc}" />
    <meta property="og:locale" content="bn_BD" />
    <meta property="og:title" content="${safeTitle}" />
    <meta property="og:description" content="${safeDesc}" />
    <meta property="og:type" content="${safeType}" />
    <meta property="og:url" content="${safeUrl}" />
    <meta property="og:image" content="${safeImg}" />${secureImgTag}
    <meta property="og:image:alt" content="${safeTitle}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${safeTitle}" />
    <meta name="twitter:description" content="${safeDesc}" />
    <meta name="twitter:image" content="${safeImg}" />`;

  out = out
    .replace(/<meta[^>]+name=["']description["'][^>]*>\s*/gi, '')
    .replace(/<meta[^>]+property=["']og:(?:locale|title|description|type|url|image|image:secure_url|image:alt)["'][^>]*>\s*/gi, '')
    .replace(/<meta[^>]+name=["']twitter:(?:card|title|description|image)["'][^>]*>\s*/gi, '');

  return out.replace('</head>', `${extraTags}\n  </head>`);
}

function findSpaHtmlPath(): string | null {
  const candidates = IS_PROD || process.env.VERCEL
    ? [
        path.resolve(process.cwd(), 'dist', 'index.html'),
        path.resolve(process.cwd(), 'index.html'),
      ]
    : [path.resolve(process.cwd(), 'index.html')];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

let activeViteDevServer: { transformIndexHtml: (url: string, html: string) => Promise<string> } | null = null;

let cachedProdSpaHtml: { path: string; html: string } | null = null;

function readSpaHtmlCached(htmlFile: string): string {
  if ((IS_PROD || process.env.VERCEL) && cachedProdSpaHtml?.path === htmlFile) {
    return cachedProdSpaHtml.html;
  }
  const html = fs.readFileSync(htmlFile, 'utf8');
  if (IS_PROD || process.env.VERCEL) {
    cachedProdSpaHtml = { path: htmlFile, html };
  }
  return html;
}

function isSocialPreviewCrawler(req: Request): boolean {
  const ua = String(req.headers['user-agent'] || '');
  return /facebookexternalhit|facebot|whatsapp|twitterbot|telegrambot|linkedinbot|discordbot|slackbot|pinterest|applebot|googlebot|bingbot|crawler|spider|preview/i.test(
    ua,
  );
}

async function withFastOgTimeout<T>(promise: Promise<T>, fallback: T, ms = 2200): Promise<T> {
  return Promise.race([
    promise.catch(() => fallback),
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

async function serveDynamicOgSpa(
  req: Request,
  res: Response,
  meta: { title: string; description: string; imageUrl: string; pageUrl: string; type?: string },
) {
  const htmlFile = findSpaHtmlPath();
  if (!htmlFile) {
    res.status(404).send('Not found');
    return;
  }
  let html = readSpaHtmlCached(htmlFile);
  if (!IS_PROD && !process.env.VERCEL && activeViteDevServer) {
    html = await activeViteDevServer.transformIndexHtml(req.originalUrl, html);
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.send(injectOpenGraphMeta(html, meta));
}

async function resolveNewsOgMeta(origin: string, id: string, pageUrl: string) {
  let title = 'নিউজ — চিরকুমার সংঘ বাংলাদেশ';
  let description = 'চিরকুমার সংঘ বাংলাদেশ এর সর্বশেষ সংবাদ ও প্রতিবেদন।';
  const imageUrl = `${origin}/api/news/${encodeURIComponent(id)}/og-image`;
  if (supabase) {
    const { data } = await supabase
      .from('news')
      .select('title, summary, content')
      .eq('id', id)
      .maybeSingle();
    if (data?.title) {
      title = `${data.title} — চিরকুমার সংঘ বাংলাদেশ`;
      description =
        (data.summary || data.content || description).replace(/\s+/g, ' ').slice(0, 200);
    }
  }
  return { title, description, imageUrl, pageUrl, type: 'article' };
}

async function resolveNoticeOgMeta(origin: string, id: string, pageUrl: string) {
  let title = 'নোটিশ — চিরকুমার সংঘ বাংলাদেশ';
  let description = 'চিরকুমার সংঘ বাংলাদেশ এর অফিসিয়াল নোটিশ ও বিজ্ঞপ্তি।';
  const imageUrl = `${origin}/api/notices/${encodeURIComponent(id)}/og-image`;
  if (supabase) {
    const { data } = await supabase
      .from('notices')
      .select('title, description')
      .eq('id', id)
      .maybeSingle();
    if (data?.title) {
      title = `${data.title} — চিরকুমার সংঘ বাংলাদেশ`;
      description = (data.description || description).replace(/\s+/g, ' ').slice(0, 200);
    }
  }
  return { title, description, imageUrl, pageUrl, type: 'article' };
}

async function resolveEventOgMeta(origin: string, id: string, pageUrl: string) {
  let title = 'ইভেন্ট — চিরকুমার সংঘ বাংলাদেশ';
  let description = 'চিরকুমার সংঘ বাংলাদেশ এর আসন্ন ইভেন্ট ও সভা।';
  const imageUrl = `${origin}/api/events/${encodeURIComponent(id)}/og-image`;
  if (supabase) {
    const { data } = await supabase
      .from('events')
      .select('title, description')
      .eq('id', id)
      .maybeSingle();
    if (data?.title) {
      title = `${data.title} — চিরকুমার সংঘ বাংলাদেশ`;
      description = (data.description || description).replace(/\s+/g, ' ').slice(0, 200);
    }
  }
  return { title, description, imageUrl, pageUrl, type: 'article' };
}

async function resolveMemberOgMeta(origin: string, id: string, pageUrl: string) {
  let title = 'সদস্য প্রোফাইল — চিরকুমার সংঘ বাংলাদেশ';
  let description = 'চিরকুমার সংঘ বাংলাদেশ এর নিবন্ধিত সদস্য।';
  const imageUrl = `${origin}/api/members/${encodeURIComponent(id)}/og-image`;
  if (supabase) {
    const { data } = await findMemberRowByIdOrNo(id, 'name, member_no, profession, area');
    if (data?.name) {
      title = `${data.name} (${data.member_no}) — চিরকুমার সংঘ বাংলাদেশ`;
      description = `${data.profession} · ${data.area} — চিরকুমার সংঘ বাংলাদেশ`;
    }
  }
  return { title, description, imageUrl, pageUrl, type: 'profile' };
}

async function resolveCommitteeOgMeta(origin: string, id: string, pageUrl: string) {
  let title = 'কমিটি — চিরকুমার সংঘ বাংলাদেশ';
  let description = 'চিরকুমার সংঘ বাংলাদেশ এর কার্যনির্বাহী কমিটি ও সদস্য তালিকা।';
  const imageUrl = `${origin}/api/committees/${encodeURIComponent(id)}/og-image`;
  if (supabase) {
    const { data } = await supabase
      .from('committees')
      .select('name, term, description')
      .eq('id', id)
      .maybeSingle();
    if (data?.name) {
      title = `${data.name}${data.term ? ` (${data.term})` : ''} — চিরকুমার সংঘ বাংলাদেশ`;
      description = (data.description || description).replace(/\s+/g, ' ').slice(0, 200);
    }
  }
  return { title, description, imageUrl, pageUrl, type: 'website' };
}

async function resolveLetterOgMeta(origin: string, id: string, pageUrl: string) {
  if (!id.toLowerCase().startsWith('mltr_')) {
    const { data: memberRow } = await findMemberRowByIdOrNo(
      id,
      'id, name, member_no, profession, area',
    );
    if (memberRow) {
      const mId = String(memberRow.id);
      return {
        title: `${memberRow.name}-কে চিঠি লিখুন — চিরকুমার সংঘ বাংলাদেশ`,
        description: `${memberRow.name} (${memberRow.profession} · ${memberRow.area})-কে আপনার মনের কথা বা শুভেচ্ছা চিঠি পাঠান।`,
        imageUrl: `${origin}/api/members/${encodeURIComponent(mId)}/og-image`,
        pageUrl: `${OFFICIAL_WEBSITE_URL}/letter/${encodeURIComponent(id)}`,
        type: 'website',
      };
    }
    return {
      title: 'সদস্যকে চিঠি লিখুন — চিরকুমার সংঘ বাংলাদেশ',
      description: 'চিরকুমার সংঘ বাংলাদেশ এর সদস্যকে আপনার মনের কথা বা শুভেচ্ছা চিঠি পাঠান।',
      imageUrl: `${origin}/api/og-image/page?path=${encodeURIComponent(`/letter/${id}`)}`,
      pageUrl: `${OFFICIAL_WEBSITE_URL}/letter/${encodeURIComponent(id)}`,
      type: 'website',
    };
  }

  let title = 'সদস্যের চিঠি ও উত্তর — চিরকুমার সংঘ বাংলাদেশ';
  let description = 'চিরকুমার সংঘ বাংলাদেশ এর সদস্যকে পাঠানো চিঠি ও তাঁর উত্তর পড়ুন।';
  const letter = await fetchPublicLetterById(id);
  const versionSuffix = letter?.cardImageDataUrl
    ? `?v=${shortMediaHash(letter.cardImageDataUrl)}`
    : '';
  const imageUrl = `${origin}/api/letters/${encodeURIComponent(id)}/og-image${versionSuffix}`;
  if (letter) {
    title = `${letter.recipientName}-কে ${letter.senderName}-এর চিঠি — চিরকুমার সংঘ বাংলাদেশ`;
    const msgSnippet = letter.message.replace(/\s+/g, ' ').slice(0, 110);
    const replySnippet = letter.replyText
      ? ` | উত্তর: ${letter.replyText.replace(/\s+/g, ' ').slice(0, 90)}`
      : '';
    description = `${msgSnippet}${replySnippet}`.slice(0, 220);
  }
  return { title, description, imageUrl, pageUrl, type: 'article' };
}

function resolveStaticShareOgMeta(origin: string, subPath: string, pageUrl: string) {
  const brand = 'চিরকুমার সংঘ বাংলাদেশ';
  const normalizedSub = subPath || '/';
  const pageImg = `${origin}/api/og-image/page?path=${encodeURIComponent(normalizedSub)}`;
  const map: Record<string, { title: string; description: string }> = {
    '/': {
      title: `${brand} — অফিসিয়াল পোর্টাল`,
      description: 'অবিবাহিত ও চিরকুমার থাকার অঙ্গীকারে আবদ্ধ একটি অরাজনৈতিক ও সামাজিক সংগঠন।',
    },
    '/members': {
      title: `সদস্য প্রোফাইল — ${brand}`,
      description: 'চিরকুমার সংঘ বাংলাদেশ এর সকল নিবন্ধিত সদস্য তালিকা ও প্রোফাইল।',
    },
    '/blood-search': {
      title: `জরুরি রক্ত সন্ধান — ${brand}`,
      description: 'বিভাগ, জেলা ও উপজেলা অনুযায়ী জরুরি রক্তদাতা খুঁজুন বা রক্তের গ্রুপ যুক্ত করুন।',
    },
    '/constitution': {
      title: `গঠনতন্ত্র ও সাংগঠনিক নীতিমালা — ${brand}`,
      description: 'চিরকুমার সংঘ বাংলাদেশ এর কেন্দ্রীয় গঠনতন্ত্র ও সাংগঠনিক নীতিমালা।',
    },
    '/committees': {
      title: `কমিটি — ${brand}`,
      description: 'কেন্দ্রীয় ও আঞ্চলিক কার্যনির্বাহী কমিটিসমূহ।',
    },
    '/events': {
      title: `ইভেন্ট ও সভা — ${brand}`,
      description: 'সংগঠনের আসন্ন ও পূর্ববর্তী অনুষ্ঠান, ট্যুর ও সভার তালিকা।',
    },
    '/notices': {
      title: `নোটিশ বোর্ড — ${brand}`,
      description: 'চিরকুমার সংঘ বাংলাদেশ এর অফিসিয়াল নোটিশ ও জরুরি বিজ্ঞপ্তি।',
    },
    '/news': {
      title: `নিউজ ও সংবাদ — ${brand}`,
      description: 'সংগঠনের সর্বশেষ সংবাদ, কার্যক্রম ও প্রতিবেদন।',
    },
    '/polls': {
      title: `ভোট ও মতামত — ${brand}`,
      description: 'সংগঠনের কার্যক্রম, ট্যুর ও গুরুত্বপূর্ণ সিদ্ধান্তে সদস্যদের মতামত ও ভোট।',
    },
    '/biodata': {
      title: `বায়োডাটা জমা দিন — ${brand}`,
      description: 'চিরকুমার সংঘ বাংলাদেশ এ নতুন সদস্য হিসেবে নিবন্ধন ও বায়োডাটা জমা দিন।',
    },
    '/notifications': {
      title: `বিজ্ঞপ্তি — ${brand}`,
      description: 'সংগঠনের সাম্প্রতিক ঘোষণা ও জরুরি অ্যালার্ট।',
    },
    '/donate': {
      title: `ডোনেট ও সহযোগিতা — ${brand}`,
      description: 'মানবিক ও সামাজিক কার্যক্রমে ডোনেট ও সহযোগিতা করুন।',
    },
    '/contact': {
      title: `যোগাযোগ — ${brand}`,
      description: 'চিরকুমার সংঘ বাংলাদেশ এর কার্যালয় ও যোগাযোগের ঠিকানা।',
    },
    '/referral-ranking': {
      title: `রেফারেন্স মেম্বার র‍্যাংকিং — ${brand}`,
      description: 'চিরকুমার সংঘ বাংলাদেশ এর সদস্য ইনভাইট ও রেফারেল লিডারবোর্ড।',
    },
    '/member/login': {
      title: `সদস্য লগইন — ${brand}`,
      description: 'সদস্য নম্বর ও পাসওয়ার্ড দিয়ে আপনার সদস্য অ্যাকাউন্টে লগইন করুন।',
    },
    '/member/dashboard': {
      title: `সদস্য ড্যাশবোর্ড — ${brand}`,
      description: 'চিরকুমার সংঘ বাংলাদেশ এর সদস্য ড্যাশবোর্ড ও পাসওয়ার্ড ব্যবস্থাপনা।',
    },
  };
  const matched = map[normalizedSub] || map['/'];
  return {
    title: matched.title,
    description: matched.description,
    imageUrl: pageImg,
    pageUrl,
    type: 'website',
  };
}

app.get(['/Share', '/Share/*', '/share', '/share/*'], async (req, res, next) => {
  try {
    const origin = getRequestOrigin(req);
    let subPath = req.path.replace(/^\/share/i, '') || '/';
    if (!subPath.startsWith('/')) subPath = `/${subPath}`;
    if (subPath.length > 1 && subPath.endsWith('/')) subPath = subPath.slice(0, -1);

    const canonicalShareUrl = `${OFFICIAL_WEBSITE_URL}/Share${subPath === '/' ? '/' : subPath}`;
    const staticFallback = resolveStaticShareOgMeta(origin, subPath, canonicalShareUrl);
    if (!isSocialPreviewCrawler(req)) {
      await serveDynamicOgSpa(req, res, staticFallback);
      return;
    }

    const newsMatch = subPath.match(/^\/news\/([^/]+)$/i);
    const noticeMatch = subPath.match(/^\/notices\/([^/]+)$/i);
    const eventMatch = subPath.match(/^\/events\/([^/]+)$/i);
    const memberMatch = subPath.match(/^\/member\/([^/]+)$/i);
    const letterMatch = subPath.match(/^\/letter\/([^/]+)$/i);
    const committeeMatch = subPath.match(/^\/committee\/([^/]+)$/i);

    let meta = staticFallback;
    if (newsMatch) {
      meta = await withFastOgTimeout(
        resolveNewsOgMeta(origin, cleanText(decodeURIComponent(newsMatch[1]), 80), canonicalShareUrl),
        staticFallback,
      );
    } else if (noticeMatch) {
      meta = await withFastOgTimeout(
        resolveNoticeOgMeta(origin, cleanText(decodeURIComponent(noticeMatch[1]), 80), canonicalShareUrl),
        staticFallback,
      );
    } else if (eventMatch) {
      meta = await withFastOgTimeout(
        resolveEventOgMeta(origin, cleanText(decodeURIComponent(eventMatch[1]), 80), canonicalShareUrl),
        staticFallback,
      );
    } else if (letterMatch) {
      meta = await withFastOgTimeout(
        resolveLetterOgMeta(origin, cleanText(decodeURIComponent(letterMatch[1]), 80), canonicalShareUrl),
        staticFallback,
      );
    } else if (
      memberMatch &&
      memberMatch[1].toLowerCase() !== 'login' &&
      memberMatch[1].toLowerCase() !== 'dashboard'
    ) {
      meta = await withFastOgTimeout(
        resolveMemberOgMeta(origin, cleanText(decodeURIComponent(memberMatch[1]), 80), canonicalShareUrl),
        staticFallback,
      );
    } else if (committeeMatch) {
      meta = await withFastOgTimeout(
        resolveCommitteeOgMeta(origin, cleanText(decodeURIComponent(committeeMatch[1]), 80), canonicalShareUrl),
        staticFallback,
      );
    }
    await serveDynamicOgSpa(req, res, meta);
  } catch (err) {
    next(err);
  }
});

app.get('/', async (req, res, next) => {
  try {
    if (!IS_PROD && !process.env.VERCEL && !activeViteDevServer) {
      next();
      return;
    }
    const origin = getRequestOrigin(req);
    const meta = resolveStaticShareOgMeta(origin, '/', `${OFFICIAL_WEBSITE_URL}/Share/`);
    await serveDynamicOgSpa(req, res, meta);
  } catch (err) {
    next(err);
  }
});

app.get('/news/:id', async (req, res, next) => {
  try {
    const id = cleanText(req.params.id, 80);
    const origin = getRequestOrigin(req);
    const canonical = `${OFFICIAL_WEBSITE_URL}/Share/news/${encodeURIComponent(id)}`;
    const fallback = resolveStaticShareOgMeta(origin, '/news', canonical);
    const meta = isSocialPreviewCrawler(req)
      ? await withFastOgTimeout(resolveNewsOgMeta(origin, id, canonical), fallback)
      : fallback;
    await serveDynamicOgSpa(req, res, meta);
  } catch (err) {
    next(err);
  }
});

app.get('/notices/:id', async (req, res, next) => {
  try {
    const id = cleanText(req.params.id, 80);
    const origin = getRequestOrigin(req);
    const canonical = `${OFFICIAL_WEBSITE_URL}/Share/notices/${encodeURIComponent(id)}`;
    const fallback = resolveStaticShareOgMeta(origin, '/notices', canonical);
    const meta = isSocialPreviewCrawler(req)
      ? await withFastOgTimeout(resolveNoticeOgMeta(origin, id, canonical), fallback)
      : fallback;
    await serveDynamicOgSpa(req, res, meta);
  } catch (err) {
    next(err);
  }
});

app.get('/events/:id', async (req, res, next) => {
  try {
    const id = cleanText(req.params.id, 80);
    const origin = getRequestOrigin(req);
    const canonical = `${OFFICIAL_WEBSITE_URL}/Share/events/${encodeURIComponent(id)}`;
    const fallback = resolveStaticShareOgMeta(origin, '/events', canonical);
    const meta = isSocialPreviewCrawler(req)
      ? await withFastOgTimeout(resolveEventOgMeta(origin, id, canonical), fallback)
      : fallback;
    await serveDynamicOgSpa(req, res, meta);
  } catch (err) {
    next(err);
  }
});

app.get('/letter/:id', async (req, res, next) => {
  try {
    const id = cleanText(req.params.id, 80);
    const origin = getRequestOrigin(req);
    const canonical = `${OFFICIAL_WEBSITE_URL}/Share/letter/${encodeURIComponent(id)}`;
    const fallback = {
      title: 'সদস্যকে চিঠি লিখুন — চিরকুমার সংঘ বাংলাদেশ',
      description: 'চিরকুমার সংঘ বাংলাদেশ এর সদস্যকে আপনার মনের কথা বা শুভেচ্ছা চিঠি পাঠান।',
      imageUrl: `${origin}/api/og-image/page?path=${encodeURIComponent(`/letter/${id}`)}`,
      pageUrl: canonical,
      type: 'website',
    };
    const meta = isSocialPreviewCrawler(req)
      ? await withFastOgTimeout(resolveLetterOgMeta(origin, id, canonical), fallback)
      : fallback;
    await serveDynamicOgSpa(req, res, meta);
  } catch (err) {
    next(err);
  }
});

app.get('/member/:id', async (req, res, next) => {
  try {
    const id = cleanText(req.params.id, 80);
    const origin = getRequestOrigin(req);
    const lowerId = id.toLowerCase();
    const canonical = `${OFFICIAL_WEBSITE_URL}/Share/member/${encodeURIComponent(id)}`;
    const fallback =
      lowerId === 'login' || lowerId === 'dashboard'
        ? resolveStaticShareOgMeta(origin, `/member/${lowerId}`, `${OFFICIAL_WEBSITE_URL}/Share/member/${lowerId}`)
        : resolveStaticShareOgMeta(origin, '/members', canonical);
    const meta =
      lowerId !== 'login' && lowerId !== 'dashboard' && isSocialPreviewCrawler(req)
        ? await withFastOgTimeout(resolveMemberOgMeta(origin, id, canonical), fallback)
        : fallback;
    await serveDynamicOgSpa(req, res, meta);
  } catch (err) {
    next(err);
  }
});

app.get('/committee/:id', async (req, res, next) => {
  try {
    const id = cleanText(req.params.id, 80);
    const origin = getRequestOrigin(req);
    const canonical = `${OFFICIAL_WEBSITE_URL}/Share/committee/${encodeURIComponent(id)}`;
    const fallback = resolveStaticShareOgMeta(origin, '/committees', canonical);
    const meta = isSocialPreviewCrawler(req)
      ? await withFastOgTimeout(resolveCommitteeOgMeta(origin, id, canonical), fallback)
      : fallback;
    await serveDynamicOgSpa(req, res, meta);
  } catch (err) {
    next(err);
  }
});

app.get('/polls', async (req, res, next) => {
  try {
    const origin = getRequestOrigin(req);
    const meta = resolveStaticShareOgMeta(origin, '/polls', `${OFFICIAL_WEBSITE_URL}/Share/polls`);
    await serveDynamicOgSpa(req, res, meta);
  } catch (err) {
    next(err);
  }
});

let cachedServerAppBuildId: string | null = null;

function getServerAppBuildId(): string {
  if (!IS_PROD && !process.env.VERCEL) return 'dev';
  if (cachedServerAppBuildId) return cachedServerAppBuildId;

  const metaFile = path.resolve(process.cwd(), 'dist', 'build-meta.json');
  if (fs.existsSync(metaFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(metaFile, 'utf8')) as { buildId?: string };
      if (parsed?.buildId && typeof parsed.buildId === 'string') {
        cachedServerAppBuildId = parsed.buildId;
        return cachedServerAppBuildId;
      }
    } catch {
      // fall through to dist/index.html
    }
  }

  const distHtml = path.resolve(process.cwd(), 'dist', 'index.html');
  if (fs.existsSync(distHtml)) {
    try {
      const html = fs.readFileSync(distHtml, 'utf8');
      const m = html.match(/<meta\s+name=["']x-app-build["']\s+content=["']([^"']+)["']/i);
      if (m?.[1]) {
        cachedServerAppBuildId = m[1];
        return cachedServerAppBuildId;
      }
      cachedServerAppBuildId = crypto.createHash('sha256').update(html).digest('hex').slice(0, 16);
      return cachedServerAppBuildId;
    } catch {
      // fall through
    }
  }

  return 'unknown';
}

app.get('/api/app-version', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  const buildId = getServerAppBuildId();
  res.json({
    buildId,
    mode: !IS_PROD && !process.env.VERCEL ? 'development' : 'production',
  });
});

app.get(['/manifest.webmanifest', '/manifest.json'], (_req, res) => {
  const distManifest = path.resolve(process.cwd(), 'dist', 'manifest.webmanifest');
  res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  if (fs.existsSync(distManifest)) {
    res.sendFile(distManifest);
    return;
  }
  res.json({
    id: '/',
    name: 'চিরকুমার সংঘ বাংলাদেশ',
    short_name: 'চিরকুমার',
    description:
      'চিরকুমার সংঘ বাংলাদেশ এর অফিসিয়াল ওয়েবসাইট — সদস্য তালিকা, কমিটি, ইভেন্ট ও নোটিশ বোর্ড।',
    theme_color: '#1d4ed8',
    background_color: '#ffffff',
    display: 'standalone',
    orientation: 'portrait',
    start_url: '/',
    scope: '/',
    lang: 'bn',
    prefer_related_applications: false,
    categories: ['social', 'community'],
    icons: [
      {
        src: '/pwa-192x192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/pwa-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/pwa-maskable-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  });
});

app.get(['/sw.js', '/sw-push.js'], (req, res, next) => {
  const filename = req.path === '/sw-push.js' ? 'sw-push.js' : 'sw.js';
  const candidates = [
    path.resolve(process.cwd(), 'dist', filename),
    path.resolve(process.cwd(), 'public', filename),
  ];
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) {
    next();
    return;
  }
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Service-Worker-Allowed', '/');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.sendFile(found);
});

app.get(['/apple-touch-icon.png', '/apple-touch-icon-precomposed.png'], (_req, res, next) => {
  const candidates = [
    path.resolve(process.cwd(), 'dist', 'apple-touch-icon.png'),
    path.resolve(process.cwd(), 'public', 'apple-touch-icon.png'),
  ];
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) {
    next();
    return;
  }
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(found);
});

// Start Vite dev middleware or serve static production build
async function startServer() {
  if (!IS_PROD && !process.env.VERCEL) {
    const vitePkg = 'vite';
    const vitePromise = import(/* @vite-ignore */ vitePkg).then(
      ({ createServer: createViteServer }: typeof import('vite')) =>
      createViteServer({
        plugins: [
          {
            name: 'disable-hmr-websocket-in-middleware',
            enforce: 'post',
            transform(code: string, id: string) {
              const cleanId = id.split('?')[0].replace(/\\/g, '/');
              if (cleanId.endsWith('/vite/dist/client/client.mjs')) {
                return code.replace(
                  'const createWebSocketModuleRunnerTransport = (options) => {',
                  'const createWebSocketModuleRunnerTransport = () => ({ async connect() {}, async disconnect() {}, async send() {} }); const _unusedWebSocketTransport = (options) => {',
                );
              }
              return null;
            },
          },
        ],
        server: {
          middlewareMode: true,
          hmr: false,
          ws: false,
          watch: null,
          allowedHosts: true,
        },
        appType: 'spa',
      }),
    );

    vitePromise
      .then((vite) => {
        activeViteDevServer = vite;
      })
      .catch((err) => {
        console.error('Vite middleware initialization failed:', err);
      });

    app.use(async (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      try {
        const vite = await vitePromise;
        activeViteDevServer = vite;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use('/assets', express.static(path.join(distDir, 'assets'), { maxAge: '365d', immutable: true }));
    app.use('/fonts', express.static(path.join(distDir, 'fonts'), { maxAge: '365d', immutable: true }));
    app.use(
      express.static(distDir, {
        maxAge: '1h',
        setHeaders(res, filePath) {
          const base = path.basename(filePath);
          if (
            base === 'index.html' ||
            base === 'sw.js' ||
            base === 'sw-push.js' ||
            base === 'registerSW.js' ||
            base === 'manifest.webmanifest' ||
            base === 'manifest.json' ||
            base === 'build-meta.json' ||
            /^workbox-.*\.js$/i.test(base)
          ) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          }
        },
      }),
    );
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) {
        next();
        return;
      }
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Not found');
      }
    });
  }

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ server: httpServer, path: '/ws/member' });

  wss.on('connection', (ws, req) => {
    let authedMemberId: string | null = null;
    let pingTimer: NodeJS.Timeout | null = null;

    const attachMember = async (rawToken: string) => {
      const verified = verifyMemberSessionTokenWithExp(rawToken);
      if (!verified) {
        ws.close(4001, 'Unauthorized');
        return;
      }
      if (supabase) {
        const extras = await loadSiteExtras();
        const currentVer = Number(extras.memberAuthVersions?.[verified.memberId] || 1);
        if (verified.ver !== currentVer) {
          ws.close(4001, 'Session expired');
          return;
        }
      }
      authedMemberId = verified.memberId;
      touchMemberPresence(authedMemberId);
      let set = memberWsClients.get(authedMemberId);
      if (!set) {
        set = new Set();
        memberWsClients.set(authedMemberId, set);
      }
      set.add(ws);
      try {
        ws.send(JSON.stringify({ event: 'auth:ok', payload: { memberId: authedMemberId } }));
      } catch {
        // ignore
      }
    };

    // Try cookie auth on upgrade immediately if available
    const cookieToken = parseCookieValue(req.headers.cookie, MEMBER_SESSION_COOKIE_NAME);
    if (cookieToken) {
      void attachMember(cookieToken);
    }

    const authTimeout = setTimeout(() => {
      if (!authedMemberId && ws.readyState === 1) {
        ws.close(4001, 'Auth timeout');
      }
    }, 6000);

    pingTimer = setInterval(() => {
      if (authedMemberId) touchMemberPresence(authedMemberId);
      if (ws.readyState === 1) {
        try {
          ws.ping();
        } catch {
          // ignore
        }
      }
    }, 25000);

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as { type?: string; token?: string };
        if (msg?.type === 'auth' && typeof msg.token === 'string' && msg.token.trim()) {
          void attachMember(msg.token.trim());
        } else if (msg?.type === 'ping' && authedMemberId) {
          touchMemberPresence(authedMemberId);
        }
      } catch {
        // ignore malformed frame
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      if (pingTimer) clearInterval(pingTimer);
      if (authedMemberId) {
        touchMemberPresence(authedMemberId);
        const set = memberWsClients.get(authedMemberId);
        if (set) {
          set.delete(ws);
          if (set.size === 0) memberWsClients.delete(authedMemberId);
        }
      }
    });
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
    if (d1FailoverController) {
      void d1FailoverController
        .ensureBothSchemas()
        .then(async ({ primary: pRes, backup: bRes, backup2: b2Res }) => {
          if (pRes.ok && bRes.ok && (!b2Res || b2Res.ok)) {
            console.log(
              b2Res
                ? 'Primary, Backup 1 & Backup 2 Cloudflare D1 schemas & indexes verified automatically.'
                : 'Primary & Backup Cloudflare D1 schemas & indexes verified automatically.',
            );
          } else {
            if (!pRes.ok) console.warn('Primary D1 schema/index init warning:', pRes.error || 'unknown error');
            if (!bRes.ok) console.warn('Backup D1 schema/index init warning:', bRes.error || 'unknown error');
            if (b2Res && !b2Res.ok) console.warn('Backup 2 D1 schema/index init warning:', b2Res.error || 'unknown error');
          }
          if (process.env.VERCEL) return;
          const drained = await d1FailoverController.drainOutbox();
          if (drained.replayed > 0 || drained.remaining > 0) {
            console.log(`Dual D1 outbox drain — replayed: ${drained.replayed}, remaining: ${drained.remaining}`);
          }
          const counts = await d1FailoverController.getCounts();
          lastDualMemberCounts = counts;
          console.log(
            `Dual D1 member counts — primary: ${counts.primaryMembers ?? 'unavailable'}, backup: ${counts.backupMembers ?? 'unavailable'}${counts.backup2Members !== undefined ? `, backup2: ${counts.backup2Members ?? 'unavailable'}` : ''}`,
          );
          if (
            counts.primaryMembers !== null &&
            counts.backupMembers !== null &&
            counts.primaryMembers !== counts.backupMembers
          ) {
            console.warn(
              `Dual D1 counts differ (${counts.primaryMembers} vs ${counts.backupMembers}); automatic blind merge disabled to protect Member IDs and prevent split-brain resurrection. Use Super Admin sync after reviewing dryRun.`,
            );
          }
        })
        .catch(() => undefined);
      if (!process.env.VERCEL) {
        const autoSyncTimer = setInterval(() => {
          maybeRunHourlyD1AutoSync();
        }, AUTO_D1_SYNC_INTERVAL_MS);
        autoSyncTimer.unref();
      }
    }
    if (supabase && !process.env.VERCEL) {
      void (async () => {
        try {
          const extras = await loadSiteExtras(true);
          if (!extras.referralCapNazmul579Done) {
            const { data: members, error: memErr } = await supabase!
              .from('members')
              .select('id, member_no, name, joined_at');
            if (!memErr && Array.isArray(members) && members.length > 0) {
              const nazmul = members.find(
                (m) => String(m.member_no || '').toUpperCase() === 'CKS-101',
              );
              if (nazmul) {
                const parseMemberSeq = (no: unknown): number => {
                  const match = String(no || '').match(/(\d+)/);
                  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
                };
                const nazmulId = String(nazmul.id);
                const nazmulNoUpper = String(nazmul.member_no || '').toUpperCase();
                const otherMembers = members
                  .filter((m) => String(m.id) !== nazmulId)
                  .sort((a, b) => {
                    const seqDiff = parseMemberSeq(a.member_no) - parseMemberSeq(b.member_no);
                    if (seqDiff !== 0) return seqDiff;
                    const dateDiff = String(a.joined_at || '').localeCompare(String(b.joined_at || ''));
                    if (dateDiff !== 0) return dateDiff;
                    return String(a.id).localeCompare(String(b.id));
                  });
                const nextReferrals: Record<string, StoredMemberReferral> = {
                  ...(extras.memberReferrals || {}),
                };
                delete nextReferrals[nazmulId];
                const FIRST_NAZMUL_REF_LIMIT = 579;
                let keptNazmul = 0;
                let clearedNazmul = 0;
                otherMembers.forEach((m, idx) => {
                  const mid = String(m.id);
                  const existing = nextReferrals[mid];
                  const isNazmulRef =
                    existing &&
                    (String(existing.referrerId || '') === nazmulId ||
                      String(existing.referrerMemberNo || '').toUpperCase() === nazmulNoUpper);
                  if (idx < FIRST_NAZMUL_REF_LIMIT) {
                    if (!existing || isNazmulRef) {
                      nextReferrals[mid] = {
                        referrerId: nazmulId,
                        referrerMemberNo: String(nazmul.member_no),
                        referrerName: String(nazmul.name),
                        referredAt: m.joined_at
                          ? `${String(m.joined_at)}T00:00:00.000Z`
                          : new Date().toISOString(),
                      };
                      keptNazmul += 1;
                    }
                  } else if (isNazmulRef) {
                    delete nextReferrals[mid];
                    clearedNazmul += 1;
                  }
                });
                const saved = await saveSiteExtras({
                  memberReferrals: nextReferrals,
                  referralBackfillNazmulCks101Done: true,
                  referralCapNazmul579Done: true,
                });
                if (saved) {
                  invalidateBootstrapCache();
                  console.log(
                    `One-time referral cap complete: ${keptNazmul} kept for ${nazmul.name} (${nazmul.member_no}), ${clearedNazmul} auto-referrals cleared.`,
                  );
                }
              }
            }
          }
          if (!extras.noisySignupNotifsCleanedDone) {
            const { error: delErr } = await supabase!
              .from('notifications')
              .delete()
              .eq('title', 'নতুন সদস্য যুক্ত হয়েছেন');
            if (!delErr) {
              await saveSiteExtras({ noisySignupNotifsCleanedDone: true });
              invalidateBootstrapCache({ mediaChanged: false });
              console.log('One-time cleanup complete: removed noisy member signup notifications.');
            } else {
              console.error('Signup notifications cleanup error:', delErr.message);
            }
          }
          if (!extras.allMemberPhotosVisibleDone) {
            const { data: allMemVis, error: visErr } = await supabase!
              .from('members')
              .select('id, photo_visible')
              .limit(5000);
            if (!visErr && Array.isArray(allMemVis)) {
              const hiddenIds = allMemVis
                .filter((r) => !Boolean(r.photo_visible))
                .map((r) => String(r.id));
              let updatedCount = 0;
              let hadError = false;
              for (let i = 0; i < hiddenIds.length; i += 40) {
                const chunk = hiddenIds.slice(i, i + 40);
                const { error: uErr } = await supabase!
                  .from('members')
                  .update({ photo_visible: true })
                  .in('id', chunk);
                if (uErr) {
                  hadError = true;
                  console.error('Member photo_visible update chunk error:', uErr.message);
                  break;
                }
                updatedCount += chunk.length;
              }
              if (!hadError) {
                binaryMediaCache.clear();
                await saveSiteExtras({ allMemberPhotosVisibleDone: true });
                invalidateBootstrapCache({ mediaChanged: true });
                console.log(`One-time migration complete: made ${updatedCount} hidden member photos visible.`);
              }
            }
          }
        } catch (err) {
          console.error('One-time startup maintenance error:', err);
        }
      })()
        .then(() => warmMediaManifestCache())
        .then(async (entry) => {
          await loadThumbBundleFromDb();
          const targetCount = Object.keys(entry?.publicManifest?.members || {}).length;
          const targetLogo = Boolean(entry?.publicManifest?.settings?.logoUrl);
          const needsHeal =
            !thumbBundleState.complete ||
            targetCount > Object.keys(thumbBundleState.members).length ||
            (targetLogo && !thumbBundleState.logo);
          if (!needsHeal) return;
          console.log(
            `Healing stale thumb-bundle (have ${Object.keys(thumbBundleState.members).length}/${targetCount}, logo=${Boolean(thumbBundleState.logo)}/${targetLogo})...`,
          );
          for (let step = 0; step < 3; step += 1) {
            const res = await buildMissingThumbsStep(10);
            console.log(`thumb-bundle heal step ${step + 1}:`, res);
            if (res.complete || res.missing === 0 || res.built === 0) break;
          }
        })
        .then(() => fetch(`http://127.0.0.1:${PORT}/api/bootstrap`).catch(() => undefined))
        .catch(() => undefined);
    }
  });
}

if (!process.env.VERCEL) {
  void startServer();
}

export default app;
