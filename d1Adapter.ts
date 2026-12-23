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
  activeSource: 'primary' | 'backup';
  primaryQuotaBlocked: boolean;
  backupQuotaBlocked: boolean;
  backupSchemaReady: boolean;
  lastFailoverAt: string | null;
  lastFailoverReason: string | null;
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
  `CREATE INDEX IF NOT EXISTS idx_member_edit_requests_status_created ON member_edit_requests (status, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_polls_created_at ON polls (created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_poll_votes_poll_id ON poll_votes (poll_id)`,
  `CREATE INDEX IF NOT EXISTS idx_live_chat_messages_thread_id ON live_chat_messages (thread_id, created_at ASC)`,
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
      this.filters.push({ sql: `LOWER(${col}) LIKE LOWER(?)`, params: [String(pattern)] });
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

export function createFailoverD1SupabaseAdapter(
  primaryConfig: D1Config,
  backupConfig: D1Config,
): {
  client: SupabaseClient;
  getStatus: () => D1FailoverStatus;
  ensureBackupSchema: () => Promise<{ ok: boolean; error?: string }>;
} {
  const primary = createD1ClientHandle(primaryConfig);
  const backup = createD1ClientHandle(backupConfig);
  let activeSource: 'primary' | 'backup' = 'primary';
  let lastFailoverAt: string | null = null;
  let lastFailoverReason: string | null = null;

  const markFailover = (reason: string) => {
    activeSource = 'backup';
    lastFailoverAt = new Date().toISOString();
    lastFailoverReason = reason.slice(0, 220);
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

    private async execute(): Promise<QueryResponse> {
      const isWrite = this.op !== 'select';

      // Fast path: if primary is currently quota-blocked, go straight to backup D1
      if (primary.isQuotaBlocked()) {
        if (!backup.isSchemaReady()) {
          await backup.ensureSchema();
        }
        const backupRes = await replayQuery(backup.client, this.table, this.calls);
        if (!backupRes.error || backupRes.error.code !== 'PGRST205') {
          activeSource = 'backup';
          return backupRes;
        }
        await backup.ensureSchema();
        return replayQuery(backup.client, this.table, this.calls);
      }

      const primaryRes = await replayQuery(primary.client, this.table, this.calls);
      if (!primaryRes.error) {
        activeSource = 'primary';
        // Best-effort background mirror of writes to backup D1 so both DBs stay in sync
        if (isWrite && !backup.isQuotaBlocked()) {
          void (async () => {
            try {
              if (!backup.isSchemaReady()) {
                await backup.ensureSchema();
              }
              await replayQuery(backup.client, this.table, this.calls);
            } catch {
              // Keep primary write fast and never fail primary on mirror error
            }
          })();
        }
        return primaryRes;
      }

      if (isFailoverWorthyError(primaryRes.error, primaryRes.status)) {
        markFailover(primaryRes.error.message || primaryRes.error.code);
        if (!backup.isSchemaReady()) {
          await backup.ensureSchema();
        }
        let backupRes = await replayQuery(backup.client, this.table, this.calls);
        if (backupRes.error?.code === 'PGRST205') {
          await backup.ensureSchema();
          backupRes = await replayQuery(backup.client, this.table, this.calls);
        }
        return backupRes;
      }

      return primaryRes;
    }

    then<TResult1 = QueryResponse, TResult2 = never>(
      onfulfilled?: ((value: QueryResponse) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
    ): Promise<TResult1 | TResult2> {
      return this.execute().then(onfulfilled, onrejected);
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
      activeSource,
      primaryQuotaBlocked: primary.isQuotaBlocked(),
      backupQuotaBlocked: backup.isQuotaBlocked(),
      backupSchemaReady: backup.isSchemaReady(),
      lastFailoverAt,
      lastFailoverReason,
    }),
    ensureBackupSchema: () => backup.ensureSchema(),
  };
}
