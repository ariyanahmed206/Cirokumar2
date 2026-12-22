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

export function createD1SupabaseAdapter(config: D1Config): SupabaseClient {
  const accountId = config.accountId.trim();
  const databaseId = config.databaseId.trim();
  const apiToken = config.apiToken.trim();
  const timeoutMs = config.timeoutMs ?? 15_000;
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/d1/database/${encodeURIComponent(databaseId)}/query`;

  async function runSql(
    sql: string,
    params: Array<string | number | null> = [],
  ): Promise<{ rows: Record<string, any>[]; error: QueryError | null; status: number }> {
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
        return {
          rows: [],
          error: mapD1Error(text.slice(0, 200) || `HTTP ${res.status}`, res.status),
          status: res.status,
        };
      }

      if (!res.ok || !parsed?.success) {
        const errMsg =
          parsed?.errors?.map((e) => e.message).filter(Boolean).join('; ') ||
          `Cloudflare D1 HTTP ${res.status}`;
        return {
          rows: [],
          error: mapD1Error(errMsg, res.status),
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

  return {
    from(table: string) {
      return new D1QueryBuilder(table);
    },
  } as unknown as SupabaseClient;
}
