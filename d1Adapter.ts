import type { SupabaseClient } from '@supabase/supabase-js';

export interface D1Config {
  accountId: string;
  databaseId: string;
  apiToken: string;
  timeoutMs?: number;
}

interface D1ApiError {
  code?: number | string;
  message?: string;
}

interface D1QueryResult<T = Record<string, any>> {
  results?: T[];
  success?: boolean;
  meta?: {
    changes?: number;
    last_row_id?: number;
    rows_read?: number;
    rows_written?: number;
  };
}

interface D1ApiResponse<T = Record<string, any>> {
  success: boolean;
  errors?: D1ApiError[];
  messages?: D1ApiError[];
  result?: D1QueryResult<T>[];
}

interface QueryError {
  code: string;
  message: string;
  details?: string;
  hint?: string;
}

interface QueryResponse<T = any> {
  data: T;
  error: QueryError | null;
  count: number | null;
  status: number;
  statusText: string;
}

const IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

const JSON_COLUMNS = new Set([
  'assignments',
  'images',
  'hero_images',
  'before_data',
  'after_data',
  'proposed_data',
  'options',
]);

const BOOLEAN_COLUMNS = new Set(['photo_visible']);

function assertIdent(name: string, kind: 'table' | 'column'): string {
  const clean = name.trim();
  if (!IDENT_RE.test(clean)) {
    throw new Error(`Invalid SQL ${kind} identifier: ${name}`);
  }
  return `"${clean}"`;
}

function serializeValue(column: string, value: unknown): string | number | null {
  if (value === undefined || value === null) return null;
  if (BOOLEAN_COLUMNS.has(column)) {
    return value ? 1 : 0;
  }
  if (typeof value === 'boolean') {
    return value ? 1 : 0;
  }
  if (JSON_COLUMNS.has(column)) {
    if (typeof value === 'string') return value;
    try {
      return JSON.stringify(value);
    } catch {
      return 'null';
    }
  }
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return value as string | number;
}

function deserializeRow(row: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v === null || v === undefined) {
      out[k] = v;
      continue;
    }
    if (BOOLEAN_COLUMNS.has(k)) {
      out[k] = v === 1 || v === true || v === '1' || v === 'true';
      continue;
    }
    if (JSON_COLUMNS.has(k) && typeof v === 'string') {
      const trimmed = v.trim();
      if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
        try {
          out[k] = JSON.parse(trimmed);
          continue;
        } catch {
          out[k] = v;
          continue;
        }
      }
      if (trimmed === 'null') {
        out[k] = null;
        continue;
      }
    }
    out[k] = v;
  }
  return out;
}

function mapD1Error(rawMsg: string, httpStatus?: number): QueryError {
  const msg = rawMsg || 'Cloudflare D1 request failed';
  const lower = msg.toLowerCase();
  if (lower.includes('no such table')) {
    return { code: 'PGRST205', message: msg };
  }
  if (lower.includes('no such column') || lower.includes('has no column named')) {
    return { code: 'PGRST204', message: msg };
  }
  if (lower.includes('unique constraint failed') || lower.includes('primary key constraint failed')) {
    return { code: '23505', message: msg };
  }
  if (lower.includes('check constraint failed')) {
    return { code: '23514', message: msg };
  }
  if (
    lower.includes('daily row read limit') ||
    lower.includes('daily row write limit') ||
    lower.includes('exceeded d1') ||
    (lower.includes('quota') && lower.includes('d1'))
  ) {
    return { code: 'D1_QUOTA_EXCEEDED', message: msg };
  }
  if (httpStatus === 401 || httpStatus === 403 || lower.includes('authentication') || lower.includes('invalid api token')) {
    return { code: 'UNAUTHORIZED_INVALID_API_KEY', message: msg };
  }
  if (lower.includes('timeout') || lower.includes('aborted') || httpStatus === 502 || httpStatus === 503 || httpStatus === 504) {
    return { code: 'TIMEOUT', message: msg };
  }
  return { code: httpStatus ? String(httpStatus) : 'D1_ERROR', message: msg };
}

function parsePostgrestInList(raw: unknown): Array<string | number> {
  if (Array.isArray(raw)) {
    return raw.map((item) => (typeof item === 'number' ? item : String(item)));
  }
  if (typeof raw !== 'string') return [];
  const trimmed = raw.trim();
  if (!trimmed.startsWith('(') || !trimmed.endsWith(')')) {
    return trimmed ? [trimmed] : [];
  }
  const inner = trimmed.slice(1, -1).trim();
  if (!inner) return [];
  const items: Array<string | number> = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (ch === '"' && inner[i - 1] !== '\\') {
      inQuotes = !inQuotes;
      continue;
    }
    if (ch === ',' && !inQuotes) {
      const cleaned = cur.trim();
      if (cleaned.length > 0) items.push(cleaned);
      cur = '';
      continue;
    }
    cur += ch;
  }
  const last = cur.trim();
  if (last.length > 0) items.push(last);
  return items;
}

function parseSelectColumns(selectCols?: string): string {
  if (!selectCols || !selectCols.trim() || selectCols.trim() === '*') {
    return '*';
  }
  const parts = selectCols
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return '*';
  return parts.map((p) => assertIdent(p, 'column')).join(', ');
}

type OpKind = 'select' | 'insert' | 'update' | 'upsert' | 'delete';

interface FilterClause {
  sql: string;
  params: Array<string | number | null>;
}

interface OrderClause {
  column: string;
  ascending: boolean;
}

export interface D1FailoverStatus {
  hasBackup: boolean;
  hasBackup2?: boolean;
  activeSource: 'primary' | 'backup' | 'backup2';
  primaryQuotaBlocked: boolean;
  backupQuotaBlocked: boolean;
  backup2QuotaBlocked?: boolean;
  backupSchemaReady: boolean;
  backup2SchemaReady?: boolean;
  lastFailoverAt: string | null;
  lastFailoverReason: string | null;
  syncDegraded?: boolean;
  pendingOutboxCount?: number;
  epoch?: number;
}

const D1_SCHEMA_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS members (
    id TEXT PRIMARY KEY,
    member_no TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    age INTEGER NOT NULL CHECK (age >= 16 AND age <= 100),
    profession TEXT NOT NULL,
    area TEXT NOT NULL,
    blood_group TEXT,
    education TEXT,
    phone TEXT,
    email TEXT,
    hobbies TEXT,
    about TEXT,
    photo_url TEXT,
    photo_visible INTEGER NOT NULL DEFAULT 1,
    joined_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS committees (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    term TEXT,
    assignments TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    date TEXT NOT NULL,
    time TEXT NOT NULL DEFAULT '',
    location TEXT NOT NULL DEFAULT '',
    image_url TEXT,
    images TEXT NOT NULL DEFAULT '[]',
    pdf_name TEXT,
    pdf_data_url TEXT,
    rsvp_count INTEGER NOT NULL DEFAULT 0 CHECK (rsvp_count >= 0),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS notices (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    date TEXT NOT NULL,
    time TEXT,
    location TEXT,
    image_url TEXT,
    images TEXT NOT NULL DEFAULT '[]',
    pdf_name TEXT,
    pdf_data_url TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS news (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'সংবাদ',
    author TEXT NOT NULL DEFAULT '',
    image_url TEXT,
    images TEXT NOT NULL DEFAULT '[]',
    published_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TEXT NOT NULL,
    link TEXT,
    inserted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS payments (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    number TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('ব্যক্তিগত', 'এজেন্ট')),
    accent_hex TEXT NOT NULL DEFAULT '#1D4ED8'
  )`,
  `CREATE TABLE IF NOT EXISTS contact_messages (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TEXT NOT NULL,
    inserted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS admins (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('admin', 'moderator')),
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS site_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    logo_url TEXT,
    hero_images TEXT NOT NULL DEFAULT '[]',
    app_download_url TEXT NOT NULL DEFAULT '',
    facebook_url TEXT NOT NULL DEFAULT 'https://www.facebook.com/profile.php?id=61576054679841',
    designer_credit TEXT NOT NULL DEFAULT 'ডিজাইনারঃ মোঃ নাজমুল সেখ'
  )`,
  `CREATE TABLE IF NOT EXISTS moderator_activities (
    id TEXT PRIMARY KEY,
    actor_username TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('create', 'update', 'delete', 'bulk_add', 'bulk_remove')),
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    summary TEXT NOT NULL,
    before_data TEXT,
    after_data TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    expires_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+7 days')),
    restored_at TEXT,
    restored_by TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS member_edit_requests (
    id TEXT PRIMARY KEY,
    member_id TEXT NOT NULL,
    member_no TEXT NOT NULL,
    member_name TEXT NOT NULL,
    reason TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    before_data TEXT NOT NULL DEFAULT '{}',
    proposed_data TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    reviewed_at TEXT,
    reviewed_by TEXT,
    review_note TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS polls (
    id TEXT PRIMARY KEY,
    question TEXT NOT NULL,
    description TEXT,
    options TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
    closes_at TEXT,
    created_by TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS poll_votes (
    id TEXT PRIMARY KEY,
    poll_id TEXT NOT NULL,
    member_id TEXT NOT NULL,
    member_no TEXT NOT NULL,
    member_name TEXT NOT NULL,
    member_area TEXT,
    option_id TEXT NOT NULL,
    comment TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (poll_id, member_id)
  )`,
  `CREATE TABLE IF NOT EXISTS push_subscriptions (
    id TEXT PRIMARY KEY,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    user_agent TEXT,
    client_mode TEXT NOT NULL DEFAULT 'browser' CHECK (client_mode IN ('browser', 'pwa')),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    last_used_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS push_config (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    public_key TEXT NOT NULL,
    private_key TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS live_chat_threads (
    id TEXT PRIMARY KEY,
    short_code TEXT NOT NULL,
    visitor_token_hash TEXT NOT NULL,
    visitor_name TEXT NOT NULL,
    visitor_phone TEXT,
    source TEXT NOT NULL DEFAULT 'web',
    fb_psid TEXT,
    status TEXT NOT NULL DEFAULT 'open',
    last_message TEXT,
    last_sender TEXT,
    unread_by_admin INTEGER NOT NULL DEFAULT 0,
    unread_by_visitor INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS live_chat_messages (
    id TEXT PRIMARY KEY,
    thread_id TEXT NOT NULL,
    sender TEXT NOT NULL,
    sender_name TEXT,
    text TEXT NOT NULL,
    fb_mid TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS live_chat_fb_config (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    admin_psid TEXT,
    page_name TEXT,
    link_code TEXT,
    link_code_expires_at TEXT,
    last_webhook_at TEXT,
    last_forwarded_at TEXT,
    last_error TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_members_area ON members (area)`,
  `CREATE INDEX IF NOT EXISTS idx_members_created_at ON members (created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_notices_created_at ON notices (created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_events_created_at ON events (created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_news_created_at ON news (created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_mod_activities_created_at ON moderator_activities (created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_mod_activities_entity_type ON moderator_activities (entity_type, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_mod_activities_entity_pair ON moderator_activities (entity_type, entity_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_members_member_no_nocase ON members (member_no COLLATE NOCASE)`,
  `CREATE INDEX IF NOT EXISTS idx_members_email_nocase ON members (email COLLATE NOCASE)`,
  `CREATE INDEX IF NOT EXISTS idx_admins_username_nocase ON admins (username COLLATE NOCASE)`,
  `CREATE INDEX IF NOT EXISTS idx_live_chat_threads_status_updated ON live_chat_threads (status, updated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_live_chat_threads_token_hash ON live_chat_threads (visitor_token_hash)`,
  `CREATE INDEX IF NOT EXISTS idx_live_chat_threads_short_code ON live_chat_threads (short_code)`,
  `CREATE INDEX IF NOT EXISTS idx_member_edit_requests_status_created ON member_edit_requests (status, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_polls_created_at ON polls (created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_poll_votes_poll_id ON poll_votes (poll_id)`,
  `CREATE INDEX IF NOT EXISTS idx_live_chat_messages_thread_id ON live_chat_messages (thread_id, created_at ASC)`,
  `CREATE TABLE IF NOT EXISTS d1_sync_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    active_source TEXT NOT NULL DEFAULT 'primary',
    epoch INTEGER NOT NULL DEFAULT 1,
    lease_until TEXT,
    last_sync_ok_at TEXT,
    degraded INTEGER NOT NULL DEFAULT 0,
    degraded_reason TEXT,
    updated_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS d1_outbox (
    id TEXT PRIMARY KEY,
    table_name TEXT NOT NULL,
    op TEXT NOT NULL,
    row_id TEXT,
    payload_json TEXT NOT NULL,
    target_source TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS d1_tombstones (
    id TEXT PRIMARY KEY,
    table_name TEXT NOT NULL,
    row_id TEXT NOT NULL,
    deleted_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS d1_id_sequences (
    name TEXT PRIMARY KEY,
    next_value INTEGER NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_d1_outbox_created ON d1_outbox (created_at ASC)`,
  `CREATE INDEX IF NOT EXISTS idx_d1_tombstones_table ON d1_tombstones (table_name, row_id)`,
  `INSERT OR IGNORE INTO d1_sync_state (id, active_source, epoch, degraded) VALUES (1, 'primary', 1, 0)`,
  `INSERT OR IGNORE INTO payments (id, label, number, type, accent_hex) VALUES
    ('bkash', 'বিকাশ', '01700-000000', 'ব্যক্তিগত', '#D12053'),
    ('nagad', 'নগদ', '01800-000000', 'ব্যক্তিগত', '#EC1C24'),
    ('rocket', 'রকেট', '01900-000000', 'ব্যক্তিগত', '#8C3494')`,
  `INSERT OR IGNORE INTO site_settings (id, app_download_url, facebook_url, designer_credit) VALUES
    (1, '', 'https://www.facebook.com/profile.php?id=61576054679841', 'ডিজাইনারঃ মোঃ নাজমুল সেখ')`,
];

function isFailoverWorthyError(err: QueryError | null, status: number): boolean {
  if (!err) return false;
  if (err.code === 'D1_QUOTA_EXCEEDED' || err.code === 'TIMEOUT') return true;
  if (status === 429 || status === 502 || status === 503 || status === 504) return true;
  const msg = String(err.message || '').toLowerCase();
  return (
    msg.includes('daily row read limit') ||
    msg.includes('daily row write limit') ||
    msg.includes('exceeded d1') ||
    msg.includes('upstream request timeout') ||
    msg.includes('network error')
  );
}

interface D1ClientHandle {
  client: SupabaseClient;
  runSql: (
    sql: string,
    params?: Array<string | number | null>,
  ) => Promise<{ rows: Record<string, any>[]; error: QueryError | null; status: number }>;
  isQuotaBlocked: () => boolean;
  ensureSchema: () => Promise<{ ok: boolean; error?: string }>;
  isSchemaReady: () => boolean;
}

function createD1ClientHandle(config: D1Config): D1ClientHandle {
  const accountId = config.accountId.trim();
  const databaseId = config.databaseId.trim();
  const apiToken = config.apiToken.trim();
  const timeoutMs = config.timeoutMs ?? 15_000;
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/d1/database/${encodeURIComponent(databaseId)}/query`;
  let quotaBlockedUntil = 0;
  let lastQuotaMessage = 'Cloudflare D1 daily row read limit exceeded';
  let schemaReady = false;
  let schemaPromise: Promise<{ ok: boolean; error?: string }> | null = null;

  async function runSql(
    sql: string,
    params: Array<string | number | null> = [],
  ): Promise<{ rows: Record<string, any>[]; error: QueryError | null; status: number }> {
    const now = Date.now();
    if (quotaBlockedUntil > now) {
      return {
        rows: [],
        error: { code: 'D1_QUOTA_EXCEEDED', message: lastQuotaMessage },
        status: 429,
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ sql, params }),
        signal: controller.signal,
      });

      const text = await res.text();
      let parsed: D1ApiResponse | null = null;
      try {
        parsed = text ? (JSON.parse(text) as D1ApiResponse) : null;
      } catch {
        const mapped = mapD1Error(text.slice(0, 200) || `HTTP ${res.status}`, res.status);
        if (mapped.code === 'D1_QUOTA_EXCEEDED') {
          quotaBlockedUntil = Date.now() + 5 * 60_000;
          lastQuotaMessage = mapped.message;
        }
        return {
          rows: [],
          error: mapped,
          status: res.status,
        };
      }

      if (!res.ok || !parsed?.success) {
        const errMsg =
          parsed?.errors?.map((e) => e.message).filter(Boolean).join('; ') ||
          `Cloudflare D1 HTTP ${res.status}`;
        const mapped = mapD1Error(errMsg, res.status);
        if (mapped.code === 'D1_QUOTA_EXCEEDED') {
          quotaBlockedUntil = Date.now() + 5 * 60_000;
          lastQuotaMessage = mapped.message;
        }
        return {
          rows: [],
          error: mapped,
          status: res.status,
        };
      }

      const first = parsed.result?.[0];
      if (first && first.success === false) {
        return {
          rows: [],
          error: mapD1Error('Cloudflare D1 query failed', res.status),
          status: 500,
        };
      }

      const rawRows = Array.isArray(first?.results) ? first.results : [];
      return {
        rows: rawRows.map((r) => deserializeRow(r)),
        error: null,
        status: res.status,
      };
    } catch (err: any) {
      const msg =
        err?.name === 'AbortError'
          ? 'upstream request timeout'
          : err?.message || 'Cloudflare D1 network error';
      return {
        rows: [],
        error: mapD1Error(msg, 503),
        status: 503,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  class D1QueryBuilder implements PromiseLike<QueryResponse> {
    private table: string;
    private op: OpKind = 'select';
    private selectCols = '*';
    private wantReturn = false;
    private countExact = false;
    private headOnly = false;
    private payloadRows: Record<string, any>[] = [];
    private updatePatch: Record<string, any> | null = null;
    private filters: FilterClause[] = [];
    private orders: OrderClause[] = [];
    private limitCount: number | null = null;
    private offsetCount: number | null = null;
    private singleMode: 'none' | 'single' | 'maybeSingle' = 'none';

    constructor(table: string) {
      this.table = table;
    }

    select(columns = '*', options?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean }): this {
      if (this.op === 'select') {
        this.selectCols = columns || '*';
      } else {
        this.wantReturn = true;
        if (columns && columns !== '*') {
          this.selectCols = columns;
        }
      }
      if (options?.count) this.countExact = true;
      if (options?.head) this.headOnly = true;
      return this;
    }

    insert(values: Record<string, any> | Record<string, any>[]): this {
      this.op = 'insert';
      this.payloadRows = Array.isArray(values) ? values : [values];
      return this;
    }

    upsert(values: Record<string, any> | Record<string, any>[]): this {
      this.op = 'upsert';
      this.payloadRows = Array.isArray(values) ? values : [values];
      return this;
    }

    update(values: Record<string, any>): this {
      this.op = 'update';
      this.updatePatch = values;
      return this;
    }

    delete(): this {
      this.op = 'delete';
      return this;
    }

    eq(column: string, value: unknown): this {
      const col = assertIdent(column, 'column');
      if (value === null || value === undefined) {
        this.filters.push({ sql: `${col} IS NULL`, params: [] });
      } else {
        this.filters.push({ sql: `${col} = ?`, params: [serializeValue(column, value)] });
      }
      return this;
    }

    neq(column: string, value: unknown): this {
      const col = assertIdent(column, 'column');
      if (value === null || value === undefined) {
        this.filters.push({ sql: `${col} IS NOT NULL`, params: [] });
      } else {
        this.filters.push({
          sql: `(${col} IS NULL OR ${col} != ?)`,
          params: [serializeValue(column, value)],
        });
      }
      return this;
    }

    gt(column: string, value: unknown): this {
      const col = assertIdent(column, 'column');
      this.filters.push({ sql: `${col} > ?`, params: [serializeValue(column, value)] });
      return this;
    }

    gte(column: string, value: unknown): this {
      const col = assertIdent(column, 'column');
      this.filters.push({ sql: `${col} >= ?`, params: [serializeValue(column, value)] });
      return this;
    }

    lt(column: string, value: unknown): this {
      const col = assertIdent(column, 'column');
      this.filters.push({ sql: `${col} < ?`, params: [serializeValue(column, value)] });
      return this;
    }

    lte(column: string, value: unknown): this {
      const col = assertIdent(column, 'column');
      this.filters.push({ sql: `${col} <= ?`, params: [serializeValue(column, value)] });
      return this;
    }

    like(column: string, pattern: string): this {
      const col = assertIdent(column, 'column');
      this.filters.push({ sql: `${col} LIKE ?`, params: [String(pattern)] });
      return this;
    }

    ilike(column: string, pattern: string): this {
      const col = assertIdent(column, 'column');
      const raw = String(pattern);
      // Fast indexed path for exact case-insensitive matches (email, member_no, username)
      // Avoids full table scans of 930+ rows caused by LOWER(col) LIKE LOWER(?)
      if (!raw.includes('%') && !raw.includes('_')) {
        this.filters.push({ sql: `${col} = ? COLLATE NOCASE`, params: [raw] });
      } else {
        this.filters.push({ sql: `LOWER(${col}) LIKE LOWER(?)`, params: [raw] });
      }
      return this;
    }

    is(column: string, value: unknown): this {
      const col = assertIdent(column, 'column');
      if (value === null) {
        this.filters.push({ sql: `${col} IS NULL`, params: [] });
      } else if (value === true) {
        this.filters.push({ sql: `${col} = 1`, params: [] });
      } else if (value === false) {
        this.filters.push({ sql: `${col} = 0`, params: [] });
      } else {
        this.filters.push({ sql: `${col} IS ?`, params: [serializeValue(column, value)] });
      }
      return this;
    }

    in(column: string, values: unknown[]): this {
      const col = assertIdent(column, 'column');
      const list = Array.isArray(values) ? values : [];
      if (list.length === 0) {
        this.filters.push({ sql: '1 = 0', params: [] });
        return this;
      }
      const placeholders = list.map(() => '?').join(', ');
      this.filters.push({
        sql: `${col} IN (${placeholders})`,
        params: list.map((v) => serializeValue(column, v)),
      });
      return this;
    }

    not(column: string, operator: string, value: unknown): this {
      const col = assertIdent(column, 'column');
      const op = operator.trim().toLowerCase();
      if (op === 'is') {
        if (value === null) {
          this.filters.push({ sql: `${col} IS NOT NULL`, params: [] });
        } else if (value === true) {
          this.filters.push({ sql: `${col} != 1`, params: [] });
        } else if (value === false) {
          this.filters.push({ sql: `${col} != 0`, params: [] });
        } else {
          this.filters.push({ sql: `${col} IS NOT ?`, params: [serializeValue(column, value)] });
        }
      } else if (op === 'in') {
        const list = parsePostgrestInList(value);
        if (list.length > 0) {
          const placeholders = list.map(() => '?').join(', ');
          this.filters.push({
            sql: `(${col} IS NULL OR ${col} NOT IN (${placeholders}))`,
            params: list.map((v) => serializeValue(column, v)),
          });
        }
      } else if (op === 'eq') {
        return this.neq(column, value);
      } else if (op === 'ilike') {
        this.filters.push({
          sql: `(${col} IS NULL OR LOWER(${col}) NOT LIKE LOWER(?))`,
          params: [String(value)],
        });
      } else if (op === 'like') {
        this.filters.push({
          sql: `(${col} IS NULL OR ${col} NOT LIKE ?)`,
          params: [String(value)],
        });
      }
      return this;
    }

    order(column: string, options?: { ascending?: boolean }): this {
      this.orders.push({ column, ascending: options?.ascending !== false });
      return this;
    }

    limit(count: number): this {
      this.limitCount = Math.max(0, Math.floor(count));
      return this;
    }

    range(from: number, to: number): this {
      const start = Math.max(0, Math.floor(from));
      const end = Math.max(start, Math.floor(to));
      this.offsetCount = start;
      this.limitCount = end - start + 1;
      return this;
    }

    single(): this {
      this.singleMode = 'single';
      return this;
    }

    maybeSingle(): this {
      this.singleMode = 'maybeSingle';
      return this;
    }

    private buildWhere(): { sql: string; params: Array<string | number | null> } {
      if (this.filters.length === 0) return { sql: '', params: [] };
      const clauses: string[] = [];
      const params: Array<string | number | null> = [];
      for (const f of this.filters) {
        clauses.push(f.sql);
        params.push(...f.params);
      }
      return { sql: ` WHERE ${clauses.join(' AND ')}`, params };
    }

    private buildOrderLimit(): string {
      let sql = '';
      if (this.orders.length > 0) {
        const parts = this.orders.map(
          (o) => `${assertIdent(o.column, 'column')} ${o.ascending ? 'ASC' : 'DESC'}`,
        );
        sql += ` ORDER BY ${parts.join(', ')}`;
      }
      if (this.limitCount !== null) {
        sql += ` LIMIT ${this.limitCount}`;
      } else if (this.offsetCount !== null) {
        sql += ' LIMIT -1';
      }
      if (this.offsetCount !== null) {
        sql += ` OFFSET ${this.offsetCount}`;
      }
      return sql;
    }

    private finalizeRows(rows: Record<string, any>[], count: number | null, status: number): QueryResponse {
      if (this.headOnly) {
        return { data: null, error: null, count, status, statusText: 'OK' };
      }
      if (this.singleMode === 'single') {
        if (rows.length === 0) {
          return {
            data: null,
            error: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' },
            count,
            status: 406,
            statusText: 'Not Acceptable',
          };
        }
        return { data: rows[0], error: null, count, status, statusText: 'OK' };
      }
      if (this.singleMode === 'maybeSingle') {
        return { data: rows[0] ?? null, error: null, count, status, statusText: 'OK' };
      }
      return { data: rows, error: null, count, status, statusText: 'OK' };
    }

    private async executeSelect(): Promise<QueryResponse> {
      const tableSql = assertIdent(this.table, 'table');
      const where = this.buildWhere();

      if (this.countExact && this.headOnly) {
        const res = await runSql(`SELECT COUNT(*) AS cnt FROM ${tableSql}${where.sql}`, where.params);
        if (res.error) {
          return { data: null, error: res.error, count: null, status: res.status, statusText: 'Error' };
        }
        const cnt = Number(res.rows[0]?.cnt ?? 0);
        return { data: null, error: null, count: cnt, status: res.status, statusText: 'OK' };
      }

      const colsSql = parseSelectColumns(this.selectCols);
      const sql = `SELECT ${colsSql} FROM ${tableSql}${where.sql}${this.buildOrderLimit()}`;
      const res = await runSql(sql, where.params);
      if (res.error) {
        return { data: null, error: res.error, count: null, status: res.status, statusText: 'Error' };
      }

      let count: number | null = null;
      if (this.countExact) {
        const cntRes = await runSql(`SELECT COUNT(*) AS cnt FROM ${tableSql}${where.sql}`, where.params);
        count = cntRes.error ? res.rows.length : Number(cntRes.rows[0]?.cnt ?? res.rows.length);
      }
      return this.finalizeRows(res.rows, count, res.status);
    }

    private async executeWriteRow(row: Record<string, any>, isUpsert: boolean): Promise<{
      rows: Record<string, any>[];
      error: QueryError | null;
      status: number;
    }> {
      const tableSql = assertIdent(this.table, 'table');
      const keys = Object.keys(row).filter((k) => row[k] !== undefined);
      if (keys.length === 0) {
        return { rows: [], error: null, status: 200 };
      }
      const colsSql = keys.map((k) => assertIdent(k, 'column')).join(', ');
      const placeholders = keys.map(() => '?').join(', ');
      const params = keys.map((k) => serializeValue(k, row[k]));

      let sql = `INSERT INTO ${tableSql} (${colsSql}) VALUES (${placeholders})`;
      if (isUpsert && keys.includes('id')) {
        const updateKeys = keys.filter((k) => k !== 'id');
        if (updateKeys.length > 0) {
          const sets = updateKeys.map((k) => `${assertIdent(k, 'column')} = excluded.${assertIdent(k, 'column')}`);
          sql += ` ON CONFLICT("id") DO UPDATE SET ${sets.join(', ')}`;
        } else {
          sql += ' ON CONFLICT("id") DO NOTHING';
        }
      } else if (isUpsert) {
        sql = `INSERT OR REPLACE INTO ${tableSql} (${colsSql}) VALUES (${placeholders})`;
      }

      if (this.wantReturn || this.singleMode !== 'none') {
        sql += ` RETURNING ${parseSelectColumns(this.selectCols)}`;
      }
      return runSql(sql, params);
    }

    private async executeInsertOrUpsert(isUpsert: boolean): Promise<QueryResponse> {
      if (this.payloadRows.length === 0) {
        return this.finalizeRows([], 0, 200);
      }
      const collected: Record<string, any>[] = [];
      let lastStatus = 200;
      const concurrency = 4;
      for (let i = 0; i < this.payloadRows.length; i += concurrency) {
        const batch = this.payloadRows.slice(i, i + concurrency);
        const results = await Promise.all(batch.map((row) => this.executeWriteRow(row, isUpsert)));
        for (const r of results) {
          if (r.error) {
            return { data: null, error: r.error, count: null, status: r.status, statusText: 'Error' };
          }
          lastStatus = r.status;
          collected.push(...r.rows);
        }
      }
      return this.finalizeRows(
        this.wantReturn || this.singleMode !== 'none' ? collected : [],
        null,
        lastStatus,
      );
    }

    private async executeUpdate(): Promise<QueryResponse> {
      const tableSql = assertIdent(this.table, 'table');
      const patch = this.updatePatch || {};
      const keys = Object.keys(patch).filter((k) => patch[k] !== undefined);
      if (keys.length === 0) {
        return { data: this.wantReturn ? [] : null, error: null, count: null, status: 200, statusText: 'OK' };
      }
      const sets = keys.map((k) => `${assertIdent(k, 'column')} = ?`).join(', ');
      const setParams = keys.map((k) => serializeValue(k, patch[k]));
      const where = this.buildWhere();
      let sql = `UPDATE ${tableSql} SET ${sets}${where.sql}`;
      if (this.wantReturn || this.singleMode !== 'none') {
        sql += ` RETURNING ${parseSelectColumns(this.selectCols)}`;
      }
      const res = await runSql(sql, [...setParams, ...where.params]);
      if (res.error) {
        return { data: null, error: res.error, count: null, status: res.status, statusText: 'Error' };
      }
      return this.finalizeRows(res.rows, null, res.status);
    }

    private async executeDelete(): Promise<QueryResponse> {
      const tableSql = assertIdent(this.table, 'table');
      const where = this.buildWhere();
      let sql = `DELETE FROM ${tableSql}${where.sql}`;
      if (this.wantReturn || this.singleMode !== 'none') {
        sql += ` RETURNING ${parseSelectColumns(this.selectCols)}`;
      }
      const res = await runSql(sql, where.params);
      if (res.error) {
        return { data: null, error: res.error, count: null, status: res.status, statusText: 'Error' };
      }
      return this.finalizeRows(res.rows, null, res.status);
    }

    private async execute(): Promise<QueryResponse> {
      try {
        if (this.op === 'select') return await this.executeSelect();
        if (this.op === 'insert') return await this.executeInsertOrUpsert(false);
        if (this.op === 'upsert') return await this.executeInsertOrUpsert(true);
        if (this.op === 'update') return await this.executeUpdate();
        return await this.executeDelete();
      } catch (err: any) {
        return {
          data: null,
          error: mapD1Error(err?.message || 'D1 query execution error', 500),
          count: null,
          status: 500,
          statusText: 'Error',
        };
      }
    }

    then<TResult1 = QueryResponse, TResult2 = never>(
      onfulfilled?: ((value: QueryResponse) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
    ): Promise<TResult1 | TResult2> {
      return this.execute().then(onfulfilled, onrejected);
    }
  }

  async function ensureSchema(): Promise<{ ok: boolean; error?: string }> {
    if (schemaReady) return { ok: true };
    if (schemaPromise) return schemaPromise;
    schemaPromise = (async () => {
      try {
        // Fast path: send all DDL statements joined in one call (no bound params)
        const combined = D1_SCHEMA_STATEMENTS.join(';\n') + ';';
        const batchRes = await runSql(combined, []);
        if (!batchRes.error) {
          schemaReady = true;
          return { ok: true };
        }
        if (batchRes.error.code === 'D1_QUOTA_EXCEEDED' || batchRes.error.code === 'UNAUTHORIZED_INVALID_API_KEY') {
          return { ok: false, error: batchRes.error.message };
        }
        // Fallback: execute statements individually so any benign dialect difference won't abort all tables
        let firstErr: string | undefined;
        for (const stmt of D1_SCHEMA_STATEMENTS) {
          const singleRes = await runSql(stmt, []);
          if (singleRes.error && !firstErr) {
            firstErr = singleRes.error.message;
            if (singleRes.error.code === 'D1_QUOTA_EXCEEDED' || singleRes.error.code === 'UNAUTHORIZED_INVALID_API_KEY') {
              return { ok: false, error: firstErr };
            }
          }
        }
        if (firstErr) {
          return { ok: false, error: firstErr };
        }
        schemaReady = true;
        return { ok: true };
      } catch (err: any) {
        return { ok: false, error: err?.message || 'Failed to initialize D1 schema' };
      } finally {
        schemaPromise = null;
      }
    })();
    return schemaPromise;
  }

  const client = {
    from(table: string) {
      return new D1QueryBuilder(table);
    },
  } as unknown as SupabaseClient;

  return {
    client,
    runSql,
    isQuotaBlocked: () => quotaBlockedUntil > Date.now(),
    ensureSchema,
    isSchemaReady: () => schemaReady,
  };
}

export function createD1SupabaseAdapter(config: D1Config): SupabaseClient {
  return createD1ClientHandle(config).client;
}

interface RecordedCall {
  method: string;
  args: unknown[];
}

function replayQuery(client: SupabaseClient, table: string, calls: RecordedCall[]): Promise<QueryResponse> {
  let builder: any = client.from(table);
  for (const c of calls) {
    builder = builder[c.method](...c.args);
  }
  return Promise.resolve(builder as PromiseLike<QueryResponse>);
}

export interface D1TableSyncStat {
  table: string;
  primaryBefore: number;
  backupBefore: number;
  copiedToBackup: number;
  copiedToPrimary: number;
  skippedConflicts: number;
}

export interface D1DualSyncResult {
  ok: boolean;
  winner: 'primary' | 'backup';
  dryRun: boolean;
  primaryMembersBefore: number;
  backupMembersBefore: number;
  backup2MembersBefore?: number | null;
  primaryMembersAfter: number;
  backupMembersAfter: number;
  backup2MembersAfter?: number | null;
  tables: D1TableSyncStat[];
  error?: string;
}

const SYNC_TABLES: Array<{ name: string; idCol: string; batchSize: number; singleton?: boolean }> = [
  { name: 'payments', idCol: 'id', batchSize: 25 },
  { name: 'site_settings', idCol: 'id', batchSize: 1, singleton: true },
  { name: 'admins', idCol: 'id', batchSize: 20 },
  { name: 'members', idCol: 'id', batchSize: 4 },
  { name: 'committees', idCol: 'id', batchSize: 5 },
  { name: 'notices', idCol: 'id', batchSize: 4 },
  { name: 'events', idCol: 'id', batchSize: 4 },
  { name: 'news', idCol: 'id', batchSize: 4 },
  { name: 'notifications', idCol: 'id', batchSize: 25 },
  { name: 'contact_messages', idCol: 'id', batchSize: 25 },
  { name: 'polls', idCol: 'id', batchSize: 15 },
  { name: 'poll_votes', idCol: 'id', batchSize: 30 },
  { name: 'member_edit_requests', idCol: 'id', batchSize: 10 },
  { name: 'push_subscriptions', idCol: 'id', batchSize: 25 },
  { name: 'push_config', idCol: 'id', batchSize: 1, singleton: true },
  { name: 'live_chat_threads', idCol: 'id', batchSize: 20 },
  { name: 'live_chat_messages', idCol: 'id', batchSize: 30 },
  { name: 'live_chat_fb_config', idCol: 'id', batchSize: 1, singleton: true },
  { name: 'moderator_activities', idCol: 'id', batchSize: 5 },
];

const AUTO_CREATED_AT_TABLES = new Set([
  'members', 'committees', 'events', 'notices', 'news',
  'moderator_activities', 'member_edit_requests', 'polls', 'poll_votes',
  'push_subscriptions', 'push_config', 'live_chat_threads', 'live_chat_messages',
]);
const AUTO_INSERTED_AT_TABLES = new Set(['notifications', 'contact_messages']);
const INTERNAL_SYNC_TABLES = new Set(['d1_sync_state', 'd1_outbox', 'd1_tombstones', 'd1_id_sequences']);

function stampDeterministicTimestamps(table: string, op: OpKind, calls: RecordedCall[], nowIso: string): RecordedCall[] {
  if (op !== 'insert' && op !== 'upsert') return calls;
  const wantCreated = AUTO_CREATED_AT_TABLES.has(table);
  const wantInserted = AUTO_INSERTED_AT_TABLES.has(table);
  const wantUpdated = table === 'live_chat_threads';
  if (!wantCreated && !wantInserted && !wantUpdated) return calls;

  return calls.map((c) => {
    if (c.method !== op || !c.args.length) return c;
    const rawPayload = c.args[0];
    const stampOne = (row: unknown) => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) return row;
      const copy: Record<string, any> = { ...(row as Record<string, any>) };
      if (wantCreated && !copy.created_at) copy.created_at = nowIso;
      if (wantInserted && !copy.inserted_at) copy.inserted_at = nowIso;
      if (wantUpdated && !copy.updated_at) copy.updated_at = nowIso;
      return copy;
    };
    const nextPayload = Array.isArray(rawPayload) ? rawPayload.map(stampOne) : stampOne(rawPayload);
    return { method: c.method, args: [nextPayload, ...c.args.slice(1)] };
  });
}

function extractDeletedIds(calls: RecordedCall[]): string[] {
  const ids: string[] = [];
  for (const c of calls) {
    if (c.method === 'eq' && c.args[0] === 'id' && c.args[1] !== undefined && c.args[1] !== null) {
      ids.push(String(c.args[1]));
    } else if (c.method === 'in' && c.args[0] === 'id' && Array.isArray(c.args[1])) {
      for (const v of c.args[1]) {
        if (v !== undefined && v !== null) ids.push(String(v));
      }
    }
  }
  return [...new Set(ids)];
}

export function createFailoverD1SupabaseAdapter(
  primaryConfig: D1Config,
  backupConfig: D1Config,
  backup2Config?: D1Config,
): {
  client: SupabaseClient;
  getStatus: () => D1FailoverStatus;
  ensureBackupSchema: () => Promise<{ ok: boolean; error?: string }>;
  ensureBothSchemas: () => Promise<{
    primary: { ok: boolean; error?: string };
    backup: { ok: boolean; error?: string };
    backup2?: { ok: boolean; error?: string };
  }>;
  getCounts: () => Promise<{
    primaryMembers: number | null;
    backupMembers: number | null;
    backup2Members?: number | null;
  }>;
  syncBothDatabases: (opts?: { dryRun?: boolean }) => Promise<D1DualSyncResult>;
  drainOutbox: () => Promise<{ replayed: number; remaining: number }>;
  reserveNextMemberNo: (fallbackMax?: number) => Promise<string | null>;
} {
  const primary = createD1ClientHandle(primaryConfig);
  const backup = createD1ClientHandle(backupConfig);
  const backup2 = backup2Config ? createD1ClientHandle(backup2Config) : null;
  let activeSource: 'primary' | 'backup' = 'primary';
  let usingBackup2 = false;
  let epoch = 1;
  let lastFailoverAt: string | null = null;
  let lastFailoverReason: string | null = null;
  let syncDegraded = false;
  let pendingOutboxCount = 0;
  let lastStateRefreshAt = 0;
  let outboxDrainInFlight: Promise<{ replayed: number; remaining: number }> | null = null;
  const STATE_CACHE_TTL_MS = 60_000;

  const getHandle = (name: 'primary' | 'backup') => (name === 'primary' ? primary : backup);
  const otherOf = (name: 'primary' | 'backup'): 'primary' | 'backup' =>
    name === 'primary' ? 'backup' : 'primary';

  const makeId = (prefix: string) =>
    `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

  const persistSyncState = async (
    targetName: 'primary' | 'backup',
    degraded: boolean,
    reason: string | null,
    bumpEpoch = false,
  ) => {
    try {
      if (bumpEpoch) epoch += 1;
      const nowIso = new Date().toISOString();
      const target = getHandle(targetName);
      if (target.isQuotaBlocked()) return;
      await target.runSql(
        `INSERT INTO d1_sync_state (id, active_source, epoch, last_sync_ok_at, degraded, degraded_reason, updated_at)
         VALUES (1, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           active_source = excluded.active_source,
           epoch = MAX(d1_sync_state.epoch, excluded.epoch),
           last_sync_ok_at = CASE WHEN excluded.degraded = 0 THEN excluded.last_sync_ok_at ELSE d1_sync_state.last_sync_ok_at END,
           degraded = excluded.degraded,
           degraded_reason = excluded.degraded_reason,
           updated_at = excluded.updated_at`,
        [
          activeSource,
          epoch,
          degraded ? null : nowIso,
          degraded ? 1 : 0,
          reason ? reason.slice(0, 220) : null,
          nowIso,
        ],
      );
    } catch {
      // ignore metadata write errors
    }
  };

  const refreshPersistedStateIfStale = async () => {
    if (Date.now() - lastStateRefreshAt < STATE_CACHE_TTL_MS) return;
    lastStateRefreshAt = Date.now();
    try {
      const h = getHandle(activeSource);
      if (h.isQuotaBlocked() || !h.isSchemaReady()) return;
      const res = await h.runSql(
        `SELECT active_source, epoch, degraded, degraded_reason FROM d1_sync_state WHERE id = 1`,
      );
      if (!res.error && res.rows[0]) {
        const row = res.rows[0];
        const remoteEpoch = Number(row.epoch || 1);
        if (remoteEpoch >= epoch) {
          epoch = remoteEpoch;
          if (row.active_source === 'primary' || row.active_source === 'backup') {
            if (!getHandle(row.active_source).isQuotaBlocked()) {
              activeSource = row.active_source;
            }
          }
          syncDegraded = Number(row.degraded || 0) === 1;
          if (syncDegraded && row.degraded_reason) {
            lastFailoverReason = String(row.degraded_reason).slice(0, 220);
          }
        }
      }
    } catch {
      // ignore
    }
  };

  const markFailover = (to: 'primary' | 'backup', reason: string) => {
    activeSource = to;
    syncDegraded = true;
    lastFailoverAt = new Date().toISOString();
    lastFailoverReason = reason.slice(0, 220);
    void persistSyncState(to, true, lastFailoverReason, true);
  };

  const recordOutbox = async (
    holderName: 'primary' | 'backup',
    targetName: 'primary' | 'backup',
    table: string,
    op: OpKind,
    calls: RecordedCall[],
    errMessage: string,
  ) => {
    if (INTERNAL_SYNC_TABLES.has(table)) return;
    try {
      const holder = getHandle(holderName);
      if (holder.isQuotaBlocked()) return;
      const delIds = op === 'delete' ? extractDeletedIds(calls) : [];
      const rowId = delIds[0] || null;
      await holder.runSql(
        `INSERT INTO d1_outbox (id, table_name, op, row_id, payload_json, target_source, attempts, last_error, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
        [
          makeId('obx'),
          table,
          op,
          rowId,
          JSON.stringify(calls),
          targetName,
          errMessage.slice(0, 240),
          new Date().toISOString(),
        ],
      );
      pendingOutboxCount += 1;
      syncDegraded = true;
    } catch {
      // avoid throwing during outbox logging
    }
  };

  const recordTombstones = async (
    holderName: 'primary' | 'backup',
    table: string,
    ids: string[],
    nowIso: string,
  ) => {
    if (ids.length === 0 || INTERNAL_SYNC_TABLES.has(table)) return;
    const holder = getHandle(holderName);
    if (holder.isQuotaBlocked()) return;
    for (const rid of ids.slice(0, 100)) {
      try {
        await holder.runSql(
          `INSERT OR REPLACE INTO d1_tombstones (id, table_name, row_id, deleted_at) VALUES (?, ?, ?, ?)`,
          [`${table}:${rid}`, table, rid, nowIso],
        );
      } catch {
        // non-fatal
      }
    }
  };

  const drainOutboxOn = async (
    holderName: 'primary' | 'backup',
  ): Promise<{ replayed: number; remaining: number }> => {
    const targetName = otherOf(holderName);
    const holder = getHandle(holderName);
    const target = getHandle(targetName);
    if (holder.isQuotaBlocked() || target.isQuotaBlocked()) {
      return { replayed: 0, remaining: pendingOutboxCount };
    }
    let replayed = 0;
    const res = await holder.runSql(
      `SELECT id, table_name, op, payload_json, attempts FROM d1_outbox WHERE target_source = ? ORDER BY created_at ASC LIMIT 40`,
      [targetName],
    );
    if (res.error) return { replayed: 0, remaining: pendingOutboxCount };
    for (const item of res.rows) {
      let calls: RecordedCall[];
      try {
        calls = JSON.parse(String(item.payload_json || '[]'));
      } catch {
        await holder.runSql(`DELETE FROM d1_outbox WHERE id = ?`, [String(item.id)]);
        continue;
      }
      const replayRes = await replayQuery(target.client, String(item.table_name), calls);
      if (!replayRes.error) {
        await holder.runSql(`DELETE FROM d1_outbox WHERE id = ?`, [String(item.id)]);
        replayed += 1;
      } else if (isFailoverWorthyError(replayRes.error, replayRes.status)) {
        // Stop draining if target hit quota/network again
        break;
      } else {
        const nextAttempts = Number(item.attempts || 0) + 1;
        if (nextAttempts >= 5) {
          await holder.runSql(
            `UPDATE d1_outbox SET attempts = ?, last_error = ? WHERE id = ?`,
            [nextAttempts, String(replayRes.error.message || '').slice(0, 240), String(item.id)],
          );
        } else {
          await holder.runSql(
            `UPDATE d1_outbox SET attempts = ?, last_error = ? WHERE id = ?`,
            [nextAttempts, String(replayRes.error.message || '').slice(0, 240), String(item.id)],
          );
        }
      }
    }
    const cntRes = await holder.runSql(`SELECT COUNT(*) AS cnt FROM d1_outbox`);
    const remaining = cntRes.error ? pendingOutboxCount : Number(cntRes.rows[0]?.cnt ?? 0);
    return { replayed, remaining };
  };

  const drainOutbox = async (): Promise<{ replayed: number; remaining: number }> => {
    if (outboxDrainInFlight) return outboxDrainInFlight;
    outboxDrainInFlight = (async () => {
      try {
        const [r1, r2] = await Promise.all([drainOutboxOn('primary'), drainOutboxOn('backup')]);
        const remaining = r1.remaining + r2.remaining;
        pendingOutboxCount = remaining;
        if (remaining === 0 && !primary.isQuotaBlocked() && !backup.isQuotaBlocked()) {
          syncDegraded = false;
          void persistSyncState(activeSource, false, null, false);
        }
        return { replayed: r1.replayed + r2.replayed, remaining };
      } finally {
        outboxDrainInFlight = null;
      }
    })();
    return outboxDrainInFlight;
  };

  const reserveNextMemberNo = async (fallbackMax = 100): Promise<string | null> => {
    try {
      await Promise.all([primary.ensureSchema(), backup.ensureSchema()]);
      const seqReads = await Promise.all([
        primary.isQuotaBlocked()
          ? Promise.resolve(null)
          : primary.runSql(`SELECT next_value FROM d1_id_sequences WHERE name = 'member_no'`),
        backup.isQuotaBlocked()
          ? Promise.resolve(null)
          : backup.runSql(`SELECT next_value FROM d1_id_sequences WHERE name = 'member_no'`),
      ]);
      const maxReads = await Promise.all([
        primary.isQuotaBlocked()
          ? Promise.resolve(null)
          : primary.runSql(`SELECT MAX(CAST(REPLACE(UPPER("member_no"), 'CKS-', '') AS INTEGER)) AS m FROM "members"`),
        backup.isQuotaBlocked()
          ? Promise.resolve(null)
          : backup.runSql(`SELECT MAX(CAST(REPLACE(UPPER("member_no"), 'CKS-', '') AS INTEGER)) AS m FROM "members"`),
      ]);
      let candidate = Math.max(101, fallbackMax + 1);
      for (const r of seqReads) {
        if (r && !r.error && r.rows[0]?.next_value) {
          candidate = Math.max(candidate, Number(r.rows[0].next_value));
        }
      }
      for (const r of maxReads) {
        if (r && !r.error && r.rows[0]?.m) {
          candidate = Math.max(candidate, Number(r.rows[0].m) + 1);
        }
      }

      // Guard loop: verify candidate does NOT exist in EITHER reachable DB
      for (let guard = 0; guard < 15; guard++) {
        const label = `CKS-${candidate}`;
        const checks = await Promise.all([
          primary.isQuotaBlocked()
            ? Promise.resolve(null)
            : primary.runSql(`SELECT id FROM members WHERE member_no = ? COLLATE NOCASE LIMIT 1`, [label]),
          backup.isQuotaBlocked()
            ? Promise.resolve(null)
            : backup.runSql(`SELECT id FROM members WHERE member_no = ? COLLATE NOCASE LIMIT 1`, [label]),
        ]);
        const existsAnywhere = checks.some((c) => c && !c.error && c.rows.length > 0);
        if (!existsAnywhere) {
          const nowIso = new Date().toISOString();
          const nextVal = candidate + 1;
          await Promise.all([
            primary.isQuotaBlocked()
              ? Promise.resolve()
              : primary.runSql(
                  `INSERT INTO d1_id_sequences (name, next_value, updated_at) VALUES ('member_no', ?, ?)
                   ON CONFLICT(name) DO UPDATE SET next_value = MAX(d1_id_sequences.next_value, excluded.next_value), updated_at = excluded.updated_at`,
                  [nextVal, nowIso],
                ),
            backup.isQuotaBlocked()
              ? Promise.resolve()
              : backup.runSql(
                  `INSERT INTO d1_id_sequences (name, next_value, updated_at) VALUES ('member_no', ?, ?)
                   ON CONFLICT(name) DO UPDATE SET next_value = MAX(d1_id_sequences.next_value, excluded.next_value), updated_at = excluded.updated_at`,
                  [nextVal, nowIso],
                ),
          ]);
          return label;
        }
        candidate += 1;
      }
      return null;
    } catch {
      return null;
    }
  };

  class FailoverQueryBuilder implements PromiseLike<QueryResponse> {
    private table: string;
    private op: OpKind = 'select';
    private calls: RecordedCall[] = [];

    constructor(table: string) {
      this.table = table;
    }

    private record(method: string, args: unknown[]): this {
      this.calls.push({ method, args });
      return this;
    }

    select(...args: unknown[]): this {
      return this.record('select', args);
    }
    insert(...args: unknown[]): this {
      this.op = 'insert';
      return this.record('insert', args);
    }
    upsert(...args: unknown[]): this {
      this.op = 'upsert';
      return this.record('upsert', args);
    }
    update(...args: unknown[]): this {
      this.op = 'update';
      return this.record('update', args);
    }
    delete(...args: unknown[]): this {
      this.op = 'delete';
      return this.record('delete', args);
    }
    eq(...args: unknown[]): this {
      return this.record('eq', args);
    }
    neq(...args: unknown[]): this {
      return this.record('neq', args);
    }
    gt(...args: unknown[]): this {
      return this.record('gt', args);
    }
    gte(...args: unknown[]): this {
      return this.record('gte', args);
    }
    lt(...args: unknown[]): this {
      return this.record('lt', args);
    }
    lte(...args: unknown[]): this {
      return this.record('lte', args);
    }
    like(...args: unknown[]): this {
      return this.record('like', args);
    }
    ilike(...args: unknown[]): this {
      return this.record('ilike', args);
    }
    is(...args: unknown[]): this {
      return this.record('is', args);
    }
    in(...args: unknown[]): this {
      return this.record('in', args);
    }
    not(...args: unknown[]): this {
      return this.record('not', args);
    }
    order(...args: unknown[]): this {
      return this.record('order', args);
    }
    limit(...args: unknown[]): this {
      return this.record('limit', args);
    }
    range(...args: unknown[]): this {
      return this.record('range', args);
    }
    single(): this {
      return this.record('single', []);
    }
    maybeSingle(): this {
      return this.record('maybeSingle', []);
    }

    private async runOn(targetName: 'primary' | 'backup', callsToRun: RecordedCall[]): Promise<QueryResponse> {
      const target = getHandle(targetName);
      if (!target.isSchemaReady()) {
        await target.ensureSchema();
      }
      let res = await replayQuery(target.client, this.table, callsToRun);
      if (res.error?.code === 'PGRST205') {
        await target.ensureSchema();
        res = await replayQuery(target.client, this.table, callsToRun);
      }
      return res;
    }

    private async mirrorWriteAwait(
      holderName: 'primary' | 'backup',
      targetName: 'primary' | 'backup',
      callsToRun: RecordedCall[],
      nowIso: string,
    ): Promise<void> {
      if (INTERNAL_SYNC_TABLES.has(this.table)) return;
      const target = getHandle(targetName);
      if (this.op === 'delete') {
        const delIds = extractDeletedIds(callsToRun);
        if (delIds.length > 0) {
          await recordTombstones(holderName, this.table, delIds, nowIso);
        }
      }
      if (target.isQuotaBlocked()) {
        await recordOutbox(holderName, targetName, this.table, this.op, callsToRun, 'Target DB quota-blocked');
        return;
      }
      try {
        const mirrorRes = await this.runOn(targetName, callsToRun);
        if (mirrorRes.error) {
          await recordOutbox(
            holderName,
            targetName,
            this.table,
            this.op,
            callsToRun,
            mirrorRes.error.message || mirrorRes.error.code,
          );
        } else {
          if (this.op === 'delete') {
            const delIds = extractDeletedIds(callsToRun);
            if (delIds.length > 0) await recordTombstones(targetName, this.table, delIds, nowIso);
          }
          if (pendingOutboxCount > 0) {
            void drainOutbox();
          }
        }
      } catch (err: any) {
        await recordOutbox(
          holderName,
          targetName,
          this.table,
          this.op,
          callsToRun,
          err?.message || 'Mirror write exception',
        );
      }
    }

    private async execute(): Promise<QueryResponse> {
      const isWrite = this.op !== 'select';
      const nowIso = new Date().toISOString();
      const effectiveCalls = isWrite
        ? stampDeterministicTimestamps(this.table, this.op, this.calls, nowIso)
        : this.calls;

      if (!isWrite) {
        void refreshPersistedStateIfStale();
      }

      let first: 'primary' | 'backup' = activeSource;
      if (getHandle(first).isQuotaBlocked() && !getHandle(otherOf(first)).isQuotaBlocked()) {
        first = otherOf(first);
      }
      const second: 'primary' | 'backup' = otherOf(first);

      if (!getHandle(first).isQuotaBlocked()) {
        const firstRes = await this.runOn(first, effectiveCalls);
        if (!firstRes.error) {
          activeSource = first;
          usingBackup2 = false;
          if (isWrite) {
            await this.mirrorWriteAwait(first, second, effectiveCalls, nowIso);
            if (backup2 && !INTERNAL_SYNC_TABLES.has(this.table) && !backup2.isQuotaBlocked()) {
              void (async () => {
                try {
                  if (!backup2.isSchemaReady()) await backup2.ensureSchema();
                  const b2Res = await replayQuery(backup2.client, this.table, effectiveCalls);
                  if (b2Res.error?.code === 'PGRST205') {
                    await backup2.ensureSchema();
                    await replayQuery(backup2.client, this.table, effectiveCalls);
                  }
                } catch {
                  // best-effort third replica mirror
                }
              })();
            }
          }
          return firstRes;
        }
        if (isFailoverWorthyError(firstRes.error, firstRes.status)) {
          if (!getHandle(second).isQuotaBlocked()) {
            const secondRes = await this.runOn(second, effectiveCalls);
            if (!secondRes.error || !isFailoverWorthyError(secondRes.error, secondRes.status)) {
              usingBackup2 = false;
              markFailover(second, firstRes.error.message || firstRes.error.code);
              if (isWrite && !secondRes.error) {
                await recordOutbox(
                  second,
                  first,
                  this.table,
                  this.op,
                  effectiveCalls,
                  firstRes.error.message || 'Failover write queued for recovery',
                );
                if (backup2 && !INTERNAL_SYNC_TABLES.has(this.table) && !backup2.isQuotaBlocked()) {
                  void (async () => {
                    try {
                      if (!backup2.isSchemaReady()) await backup2.ensureSchema();
                      await replayQuery(backup2.client, this.table, effectiveCalls);
                    } catch {
                      // best-effort third replica mirror
                    }
                  })();
                }
              }
              return secondRes;
            }
          }
          if (backup2 && !backup2.isQuotaBlocked()) {
            try {
              if (!backup2.isSchemaReady()) await backup2.ensureSchema();
              const b2Res = await replayQuery(backup2.client, this.table, effectiveCalls);
              if (!b2Res.error || !isFailoverWorthyError(b2Res.error, b2Res.status)) {
                usingBackup2 = true;
                syncDegraded = true;
                lastFailoverAt = new Date().toISOString();
                lastFailoverReason = `Failover to Backup 2: ${(firstRes.error.message || firstRes.error.code).slice(0, 180)}`;
                return b2Res;
              }
            } catch {
              // fall through to original error
            }
          }
        }
        return firstRes;
      }

      if (!getHandle(second).isQuotaBlocked()) {
        const fallbackRes = await this.runOn(second, effectiveCalls);
        if (!fallbackRes.error) {
          usingBackup2 = false;
          markFailover(second, 'Recovered from quota block');
          if (isWrite) {
            await this.mirrorWriteAwait(second, first, effectiveCalls, nowIso);
            if (backup2 && !INTERNAL_SYNC_TABLES.has(this.table) && !backup2.isQuotaBlocked()) {
              void (async () => {
                try {
                  if (!backup2.isSchemaReady()) await backup2.ensureSchema();
                  await replayQuery(backup2.client, this.table, effectiveCalls);
                } catch {
                  // best-effort third replica mirror
                }
              })();
            }
          }
          return fallbackRes;
        }
        if (!isFailoverWorthyError(fallbackRes.error, fallbackRes.status)) {
          return fallbackRes;
        }
      }

      if (backup2 && !backup2.isQuotaBlocked()) {
        if (!backup2.isSchemaReady()) await backup2.ensureSchema();
        const b2FallbackRes = await replayQuery(backup2.client, this.table, effectiveCalls);
        if (!b2FallbackRes.error) {
          usingBackup2 = true;
          syncDegraded = true;
          lastFailoverAt = new Date().toISOString();
          lastFailoverReason = 'Primary & Backup 1 unavailable — serving from Backup 2';
        }
        return b2FallbackRes;
      }

      return this.runOn(second, effectiveCalls);
    }

    then<TResult1 = QueryResponse, TResult2 = never>(
      onfulfilled?: ((value: QueryResponse) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
    ): Promise<TResult1 | TResult2> {
      return this.execute().then(onfulfilled, onrejected);
    }
  }

  async function countMembersOn(target: D1ClientHandle): Promise<number | null> {
    try {
      const res = await target.client.from('members').select('id', { count: 'exact', head: true });
      if (res.error) return null;
      return typeof res.count === 'number' ? res.count : null;
    } catch {
      return null;
    }
  }

  async function fetchIds(
    target: D1ClientHandle,
    table: string,
    idCol: string,
    extraCols?: string,
  ): Promise<Array<Record<string, any>> | null> {
    const out: Array<Record<string, any>> = [];
    const cols = extraCols ? `${idCol}, ${extraCols}` : idCol;
    const pageSize = 1000;
    for (let offset = 0; offset < 20_000; offset += pageSize) {
      const res = await target.client
        .from(table)
        .select(cols)
        .range(offset, offset + pageSize - 1);
      if (res.error) return null;
      const rows = Array.isArray(res.data) ? res.data : [];
      out.push(...rows);
      if (rows.length < pageSize) break;
    }
    return out;
  }

  async function copyMissingRows(
    from: D1ClientHandle,
    to: D1ClientHandle,
    table: string,
    idCol: string,
    ids: Array<string | number>,
    batchSize: number,
    existingMemberNos?: Set<string>,
  ): Promise<{ copied: number; skipped: number }> {
    let copied = 0;
    let skipped = 0;
    for (let i = 0; i < ids.length; i += batchSize) {
      const slice = ids.slice(i, i + batchSize);
      const readRes = await from.client.from(table).select('*').in(idCol, slice);
      if (readRes.error || !Array.isArray(readRes.data) || readRes.data.length === 0) {
        skipped += slice.length;
        continue;
      }
      const rowsToWrite =
        table === 'members' && existingMemberNos
          ? readRes.data.filter((r) => {
              const no = String(r?.member_no || '').trim().toLowerCase();
              if (no && existingMemberNos.has(no)) {
                skipped += 1;
                return false;
              }
              return true;
            })
          : readRes.data;

      if (rowsToWrite.length === 0) continue;

      const writeRes = await to.client.from(table).upsert(rowsToWrite);
      if (!writeRes.error) {
        copied += rowsToWrite.length;
        if (table === 'members' && existingMemberNos) {
          for (const r of rowsToWrite) {
            const no = String(r?.member_no || '').trim().toLowerCase();
            if (no) existingMemberNos.add(no);
          }
        }
        continue;
      }

      // Single-row fallback so one conflict/oversized row cannot abort the batch
      for (const row of rowsToWrite) {
        const singleRes = await to.client.from(table).upsert(row);
        if (!singleRes.error) {
          copied += 1;
          if (table === 'members' && existingMemberNos) {
            const no = String(row?.member_no || '').trim().toLowerCase();
            if (no) existingMemberNos.add(no);
          }
        } else {
          skipped += 1;
        }
      }
    }
    return { copied, skipped };
  }

  async function syncBothDatabases(opts?: { dryRun?: boolean }): Promise<D1DualSyncResult> {
    const dryRun = Boolean(opts?.dryRun);
    try {
      await Promise.all([primary.ensureSchema(), backup.ensureSchema()]);
      if (!dryRun) {
        // First replay any pending durable outbox entries so writes/updates/deletes propagate safely
        await drainOutbox();
      }
      const [pBefore, bBefore] = await Promise.all([
        countMembersOn(primary),
        countMembersOn(backup),
      ]);
      if (pBefore === null || bBefore === null) {
        return {
          ok: false,
          winner: 'primary',
          dryRun,
          primaryMembersBefore: pBefore ?? 0,
          backupMembersBefore: bBefore ?? 0,
          primaryMembersAfter: pBefore ?? 0,
          backupMembersAfter: bBefore ?? 0,
          tables: [],
          error: 'এক বা একাধিক D1 ডাটাবেজ এই মুহূর্তে রিড সীমা বা নেটওয়ার্ক সমস্যার কারণে পড়া যায়নি।',
        };
      }

      // Whichever DB currently holds MORE members (e.g. live 928) wins for shared IDs!
      const winner: 'primary' | 'backup' = pBefore >= bBefore ? 'primary' : 'backup';
      const winnerHandle = winner === 'primary' ? primary : backup;
      const otherHandle = winner === 'primary' ? backup : primary;

      const tables: D1TableSyncStat[] = [];

      for (const tbl of SYNC_TABLES) {
        const extraCols = tbl.name === 'members' ? 'member_no' : undefined;
        const [pRows, bRows] = await Promise.all([
          fetchIds(primary, tbl.name, tbl.idCol, extraCols),
          fetchIds(backup, tbl.name, tbl.idCol, extraCols),
        ]);
        if (!pRows || !bRows) {
          tables.push({
            table: tbl.name,
            primaryBefore: pRows?.length ?? -1,
            backupBefore: bRows?.length ?? -1,
            copiedToBackup: 0,
            copiedToPrimary: 0,
            skippedConflicts: 0,
          });
          continue;
        }

        const pIdSet = new Set(pRows.map((r) => String(r[tbl.idCol])));
        const bIdSet = new Set(bRows.map((r) => String(r[tbl.idCol])));
        const pMemberNos =
          tbl.name === 'members'
            ? new Set(pRows.map((r) => String(r.member_no || '').trim().toLowerCase()).filter(Boolean))
            : undefined;
        const bMemberNos =
          tbl.name === 'members'
            ? new Set(bRows.map((r) => String(r.member_no || '').trim().toLowerCase()).filter(Boolean))
            : undefined;

        // Respect tombstones so deleted rows are NEVER resurrected during reconciliation
        const tombstoneSet = new Set<string>();
        try {
          const [tp, tb] = await Promise.all([
            primary.runSql(`SELECT row_id FROM d1_tombstones WHERE table_name = ?`, [tbl.name]),
            backup.runSql(`SELECT row_id FROM d1_tombstones WHERE table_name = ?`, [tbl.name]),
          ]);
          for (const tr of [...(tp.rows || []), ...(tb.rows || [])]) {
            if (tr?.row_id !== undefined && tr?.row_id !== null) {
              tombstoneSet.add(String(tr.row_id));
            }
          }
        } catch {
          // non-fatal
        }

        const missingInBackupIds = pRows
          .map((r) => r[tbl.idCol])
          .filter((id) => !bIdSet.has(String(id)) && !tombstoneSet.has(String(id)));
        const missingInPrimaryIds = bRows
          .map((r) => r[tbl.idCol])
          .filter((id) => !pIdSet.has(String(id)) && !tombstoneSet.has(String(id)));

        let copiedToBackup = 0;
        let copiedToPrimary = 0;
        let skippedConflicts = 0;

        if (!dryRun) {
          // Remove any row still lingering on one DB that was tombstoned (deleted) on the other
          if (tombstoneSet.size > 0) {
            const staleInP = pRows.map((r) => String(r[tbl.idCol])).filter((id) => tombstoneSet.has(id));
            const staleInB = bRows.map((r) => String(r[tbl.idCol])).filter((id) => tombstoneSet.has(id));
            if (staleInP.length > 0) {
              await primary.client.from(tbl.name).delete().in(tbl.idCol, staleInP);
            }
            if (staleInB.length > 0) {
              await backup.client.from(tbl.name).delete().in(tbl.idCol, staleInB);
            }
          }
          // For singletons and critical system config rows (sys_site_extras_v1 / sys_sync_rev_v1), always mirror from winner -> other
          if (tbl.singleton) {
            const winRows = winner === 'primary' ? pRows : bRows;
            if (winRows.length > 0) {
              const res = await copyMissingRows(
                winnerHandle,
                otherHandle,
                tbl.name,
                tbl.idCol,
                [winRows[0][tbl.idCol]],
                1,
              );
              if (winner === 'primary') copiedToBackup += res.copied;
              else copiedToPrimary += res.copied;
              skippedConflicts += res.skipped;
            }
          } else {
            if (missingInBackupIds.length > 0) {
              const r = await copyMissingRows(
                primary,
                backup,
                tbl.name,
                tbl.idCol,
                missingInBackupIds,
                tbl.batchSize,
                bMemberNos,
              );
              copiedToBackup += r.copied;
              skippedConflicts += r.skipped;
            }
            if (missingInPrimaryIds.length > 0) {
              const r = await copyMissingRows(
                backup,
                primary,
                tbl.name,
                tbl.idCol,
                missingInPrimaryIds,
                tbl.batchSize,
                pMemberNos,
              );
              copiedToPrimary += r.copied;
              skippedConflicts += r.skipped;
            }
            // Keep winner's site_extras & sync_rev mirrored onto other DB so passwords/referrals/blood groups match 100%
            if (tbl.name === 'moderator_activities') {
              const sysIds = ['sys_site_extras_v1', 'sys_sync_rev_v1', 'sys_content_views_v1'];
              const winSet = winner === 'primary' ? pIdSet : bIdSet;
              const presentSys = sysIds.filter((id) => winSet.has(id));
              if (presentSys.length > 0) {
                await copyMissingRows(winnerHandle, otherHandle, tbl.name, tbl.idCol, presentSys, 3);
              }
            }
          }
        } else {
          copiedToBackup = missingInBackupIds.length;
          copiedToPrimary = missingInPrimaryIds.length;
        }

        tables.push({
          table: tbl.name,
          primaryBefore: pRows.length,
          backupBefore: bRows.length,
          copiedToBackup,
          copiedToPrimary,
          skippedConflicts,
        });
      }

      const [pAfter, bAfter, b2After] = await Promise.all([
        countMembersOn(primary),
        countMembersOn(backup),
        backup2 ? countMembersOn(backup2) : Promise.resolve(null),
      ]);

      let finalB2After: number | null = b2After;
      if (!dryRun && backup2 && !backup2.isQuotaBlocked()) {
        try {
          await backup2.ensureSchema();
          for (const tbl of SYNC_TABLES) {
            const extraCols = tbl.name === 'members' ? 'member_no' : undefined;
            const [wRows, b2Rows] = await Promise.all([
              fetchIds(winnerHandle, tbl.name, tbl.idCol, extraCols),
              fetchIds(backup2, tbl.name, tbl.idCol, extraCols),
            ]);
            if (!wRows || !b2Rows) continue;
            const b2IdSet = new Set(b2Rows.map((r) => String(r[tbl.idCol])));
            const missingInB2 = tbl.singleton
              ? wRows.slice(0, 1).map((r) => String(r[tbl.idCol]))
              : wRows.map((r) => String(r[tbl.idCol])).filter((id) => !b2IdSet.has(id));
            if (missingInB2.length > 0) {
              await copyMissingRows(winnerHandle, backup2, tbl.name, tbl.idCol, missingInB2, tbl.batchSize);
            }
            if (tbl.name === 'moderator_activities') {
              const wIdSet = new Set(wRows.map((r) => String(r[tbl.idCol])));
              const sysIds = ['sys_site_extras_v1', 'sys_sync_rev_v1', 'sys_content_views_v1'].filter((id) =>
                wIdSet.has(id),
              );
              if (sysIds.length > 0) {
                await copyMissingRows(winnerHandle, backup2, tbl.name, tbl.idCol, sysIds, 3);
              }
            }
          }
          finalB2After = await countMembersOn(backup2);
        } catch {
          // Keep primary+backup1 sync result intact even if backup2 is temporarily unreachable
        }
      }

      if (!dryRun && pendingOutboxCount === 0 && !primary.isQuotaBlocked() && !backup.isQuotaBlocked()) {
        syncDegraded = false;
        usingBackup2 = false;
        void persistSyncState(activeSource, false, null, false);
      }

      return {
        ok: true,
        winner,
        dryRun,
        primaryMembersBefore: pBefore,
        backupMembersBefore: bBefore,
        backup2MembersBefore: backup2 ? b2After : null,
        primaryMembersAfter: pAfter ?? pBefore,
        backupMembersAfter: bAfter ?? bBefore,
        backup2MembersAfter: backup2 ? finalB2After : null,
        tables,
      };
    } catch (err: any) {
      return {
        ok: false,
        winner: 'primary',
        dryRun,
        primaryMembersBefore: 0,
        backupMembersBefore: 0,
        primaryMembersAfter: 0,
        backupMembersAfter: 0,
        tables: [],
        error: err?.message || 'Dual D1 sync failed',
      };
    }
  }

  const client = {
    from(table: string) {
      return new FailoverQueryBuilder(table);
    },
  } as unknown as SupabaseClient;

  return {
    client,
    getStatus: () => ({
      hasBackup: true,
      hasBackup2: Boolean(backup2),
      activeSource: usingBackup2 ? 'backup2' : activeSource,
      primaryQuotaBlocked: primary.isQuotaBlocked(),
      backupQuotaBlocked: backup.isQuotaBlocked(),
      backup2QuotaBlocked: backup2 ? backup2.isQuotaBlocked() : false,
      backupSchemaReady: backup.isSchemaReady(),
      backup2SchemaReady: backup2 ? backup2.isSchemaReady() : false,
      lastFailoverAt,
      lastFailoverReason,
      syncDegraded,
      pendingOutboxCount,
      epoch,
    }),
    ensureBackupSchema: () => backup.ensureSchema(),
    ensureBothSchemas: async () => {
      const [pRes, bRes, b2Res] = await Promise.all([
        primary.ensureSchema(),
        backup.ensureSchema(),
        backup2 ? backup2.ensureSchema() : Promise.resolve(undefined),
      ]);
      return { primary: pRes, backup: bRes, ...(b2Res ? { backup2: b2Res } : {}) };
    },
    getCounts: async () => {
      const [primaryMembers, backupMembers, backup2Members] = await Promise.all([
        countMembersOn(primary),
        countMembersOn(backup),
        backup2 ? countMembersOn(backup2) : Promise.resolve(null),
      ]);
      return {
        primaryMembers,
        backupMembers,
        ...(backup2 ? { backup2Members } : {}),
      };
    },
    syncBothDatabases,
    drainOutbox,
    reserveNextMemberNo,
  };
}
