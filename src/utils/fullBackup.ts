export interface FullBackupProgress {
  phase: 'export' | 'import';
  message: string;
  done?: number;
  total?: number;
}

export interface FullBackupFile {
  format: 'cksbd-full-backup-v2';
  exportedAt: string;
  members: Array<Record<string, any>>;
  committees?: Array<Record<string, any>>;
  events?: Array<Record<string, any>>;
  notices?: Array<Record<string, any>>;
  news?: Array<Record<string, any>>;
  payments?: Array<Record<string, any>>;
  notifications?: Array<Record<string, any>>;
  settings?: Record<string, any> | null;
  siteExtras?: Record<string, any> | null;
}

export async function exportFullDatabaseBackup(
  getAuthHeaders: () => Record<string, string>,
  onProgress?: (p: FullBackupProgress) => void,
): Promise<{
  ok: true;
  filename: string;
  memberCount: number;
  photoCount: number;
  sizeBytes: number;
} | { ok: false; error: string }> {
  try {
    onProgress?.({ phase: 'export', message: 'সাইট সেটিংস, কমিটি, নোটিশ, ইভেন্ট ও নিউজ সংগ্রহ হচ্ছে...' });

    const metaRes = await fetch('/api/admin/backup-export-chunk', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify({ section: 'meta' }),
    });
    const metaData = (await metaRes.json().catch(() => null)) as Record<string, any> | null;
    if (!metaRes.ok || !metaData?.ok) {
      return { ok: false, error: metaData?.error || 'ব্যাকআপ মেটাডেটা লোড করা যায়নি' };
    }

    const members: Array<Record<string, any>> = [];
    let offset = 0;
    let totalHint = 0;
    let done = false;

    while (!done) {
      onProgress?.({
        phase: 'export',
        message:
          totalHint > 0
            ? `সদস্য ও প্রোফাইল ছবি সেভ হচ্ছে: ${members.length} / ${totalHint}...`
            : `সদস্য ও প্রোফাইল ছবি সেভ হচ্ছে: ${members.length}...`,
        done: members.length,
        total: totalHint || undefined,
      });

      const res: Response = await fetch('/api/admin/backup-export-chunk', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ section: 'members', offset, batchSize: 15 }),
      });
      const chunk: Record<string, any> | null = await res.json().catch(() => null);
      if (!res.ok || !chunk?.ok) {
        return { ok: false, error: chunk?.error || 'সদস্যদের তথ্য ডাউনলোড করা যায়নি' };
      }

      if (typeof chunk.totalHint === 'number' && chunk.totalHint > 0) {
        totalHint = chunk.totalHint;
      }
      const rows = Array.isArray(chunk.rows) ? chunk.rows : [];
      members.push(...rows);

      if (chunk.done || rows.length === 0) {
        done = true;
      } else {
        offset = Number(chunk.nextOffset ?? members.length);
      }
    }

    const photoCount = members.filter(
      (m) => typeof m.photoUrl === 'string' && m.photoUrl.trim().length > 0,
    ).length;

    const payload: FullBackupFile = {
      format: 'cksbd-full-backup-v2',
      exportedAt: new Date().toISOString(),
      members,
      committees: Array.isArray(metaData.committees) ? metaData.committees : [],
      events: Array.isArray(metaData.events) ? metaData.events : [],
      notices: Array.isArray(metaData.notices) ? metaData.notices : [],
      news: Array.isArray(metaData.news) ? metaData.news : [],
      payments: Array.isArray(metaData.payments) ? metaData.payments : [],
      notifications: Array.isArray(metaData.notifications) ? metaData.notifications : [],
      settings: metaData.settings || null,
      siteExtras: metaData.siteExtras || null,
    };

    const jsonText = JSON.stringify(payload);
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    const today = new Date().toISOString().slice(0, 10);
    const filename = `cksbd-full-backup-${today}.json`;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);

    return {
      ok: true,
      filename,
      memberCount: members.length,
      photoCount,
      sizeBytes: blob.size,
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'সম্পূর্ণ ব্যাকআপ তৈরি করতে সমস্যা হয়েছে' };
  }
}

export async function importFullDatabaseBackup(
  rawJson: string,
  getAuthHeaders: () => Record<string, string>,
  onProgress?: (p: FullBackupProgress) => void,
  options?: { mergeMode?: 'append_keep_existing' | 'upsert' },
): Promise<{
  ok: true;
  memberCount: number;
  insertedCount: number;
  skippedCount: number;
  photoCount: number;
} | { ok: false; error: string }> {
  const mergeMode = options?.mergeMode === 'upsert' ? 'upsert' : 'append_keep_existing';
  let parsed: Record<string, any>;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'ব্যাকআপ JSON ফাইলটি সঠিক নয়' };
  }
  if (!parsed || !Array.isArray(parsed.members)) {
    return { ok: false, error: 'এই ব্যাকআপ ফাইলে সদস্য তালিকা (members) পাওয়া যায়নি' };
  }

  const members: Array<Record<string, any>> = parsed.members;
  let insertedCount = 0;
  let skippedCount = 0;

  const postChunk = async (body: Record<string, any>) => {
    const res = await fetch('/api/admin/import', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify({ mode: 'chunk', mergeMode, ...body }),
    });
    const data = (await res.json().catch(() => null)) as Record<string, any> | null;
    if (!res.ok || !data?.ok) {
      throw new Error(data?.error || 'ব্যাকআপ রিস্টোর করতে সমস্যা হয়েছে');
    }
    insertedCount += Number(data.inserted || 0);
    skippedCount += Number(data.skipped || 0);
    return data;
  };

  try {
    // 1. Upload settings, extras, payments, notifications first (one small chunk each if present)
    if (parsed.settings || parsed.siteExtras || parsed.payments || parsed.notifications) {
      onProgress?.({ phase: 'import', message: 'সাইট সেটিংস, পেমেন্ট ও নোটিফিকেশন যুক্ত হচ্ছে...' });
      await postChunk({
        settings: parsed.settings || undefined,
        siteExtras: parsed.siteExtras || undefined,
        payments: Array.isArray(parsed.payments) ? parsed.payments : undefined,
        notifications: Array.isArray(parsed.notifications) ? parsed.notifications : undefined,
      });
    }

    // 2. Committees (may contain external member photos)
    if (Array.isArray(parsed.committees) && parsed.committees.length > 0) {
      onProgress?.({ phase: 'import', message: 'কমিটি ও ছবিসমূহ যুক্ত হচ্ছে...' });
      for (let i = 0; i < parsed.committees.length; i += 2) {
        await postChunk({ committees: parsed.committees.slice(i, i + 2) });
      }
    }

    // 3. Notices, Events, News (small batches so Vercel 4.5 MB limit is never exceeded)
    const contentTables: Array<{ key: 'notices' | 'events' | 'news'; label: string }> = [
      { key: 'notices', label: 'নোটিশ' },
      { key: 'events', label: 'ইভেন্ট' },
      { key: 'news', label: 'নিউজ' },
    ];
    for (const tbl of contentTables) {
      const list = parsed[tbl.key];
      if (!Array.isArray(list) || list.length === 0) continue;
      for (let i = 0; i < list.length; i += 2) {
        onProgress?.({
          phase: 'import',
          message: `${tbl.label} যুক্ত হচ্ছে: ${Math.min(i + 2, list.length)} / ${list.length}...`,
        });
        await postChunk({ [tbl.key]: list.slice(i, i + 2) });
      }
    }

    // 4. Members in small safe batches of 5 (keeps each request tiny even with base64 photos)
    let uploadedMembers = 0;
    const BATCH = 5;
    for (let i = 0; i < members.length; i += BATCH) {
      const slice = members.slice(i, i + BATCH);
      onProgress?.({
        phase: 'import',
        message: `সদস্য ও প্রোফাইল ছবি মার্জ হচ্ছে: ${uploadedMembers} / ${members.length}...`,
        done: uploadedMembers,
        total: members.length,
      });
      await postChunk({ members: slice });
      uploadedMembers += slice.length;
    }

    // 5. Finalize & refresh server caches + sync revision
    onProgress?.({ phase: 'import', message: 'ক্যাশ আপডেট ও সম্পন্ন হচ্ছে...' });
    await postChunk({ finalize: true });

    const photoCount = members.filter(
      (m) => typeof m.photoUrl === 'string' && m.photoUrl.trim().length > 0 && !m.photoUrl.startsWith('/api/media/'),
    ).length;

    return { ok: true, memberCount: uploadedMembers, insertedCount, skippedCount, photoCount };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'ব্যাকআপ ইমপোর্ট ব্যর্থ হয়েছে' };
  }
}
