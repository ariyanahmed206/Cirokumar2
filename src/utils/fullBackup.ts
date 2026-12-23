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

async function compressBackupPhotoIfLarge(raw: unknown): Promise<string | undefined> {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('/api/media/')) return undefined;
  // Already compact or external URL
  if (!trimmed.startsWith('data:image/') || trimmed.length <= 220_000) {
    return trimmed;
  }
  if (typeof document === 'undefined') return trimmed;

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = trimmed;
    });
    const maxDim = 760;
    const iw = img.naturalWidth || img.width || 1;
    const ih = img.naturalHeight || img.height || 1;
    const scale = Math.min(1, maxDim / Math.max(iw, ih));
    const tw = Math.max(1, Math.round(iw * scale));
    const th = Math.max(1, Math.round(ih * scale));

    const canvas = document.createElement('canvas');
    canvas.width = tw;
    canvas.height = th;
    const ctx = canvas.getContext('2d');
    if (!ctx) return trimmed;
    ctx.drawImage(img, 0, 0, tw, th);

    for (const q of [0.74, 0.62, 0.5]) {
      const webp = canvas.toDataURL('image/webp', q);
      if (webp.startsWith('data:image/webp') && webp.length < trimmed.length && webp.length <= 180_000) {
        return webp;
      }
      const jpg = canvas.toDataURL('image/jpeg', q);
      if (jpg.length < trimmed.length && jpg.length <= 180_000) {
        return jpg;
      }
    }
    const finalJpg = canvas.toDataURL('image/jpeg', 0.45);
    return finalJpg.length < trimmed.length ? finalJpg : trimmed;
  } catch {
    return trimmed;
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
  failedCount?: number;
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
  let failedCount = 0;

  const postChunk = async (body: Record<string, any>, retries = 1): Promise<Record<string, any>> => {
    let lastErr: Error | null = null;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        const res = await fetch('/api/admin/import', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
          body: JSON.stringify({ mode: 'chunk', mergeMode, ...body }),
        });
        const data = (await res.json().catch(() => null)) as Record<string, any> | null;
        if (res.status === 413) {
          throw new Error('একটি ছবির আকার বেশি বড় (Payload Too Large)');
        }
        if (!res.ok || !data?.ok) {
          const msg = data?.error || `ব্যাকআপ রিস্টোর করতে সমস্যা হয়েছে (HTTP ${res.status})`;
          if (data?.quotaExceeded || /daily row read limit|daily row write limit/i.test(msg)) {
            throw new Error(msg);
          }
          throw new Error(msg);
        }
        insertedCount += Number(data.inserted || 0);
        skippedCount += Number(data.skipped || 0);
        return data;
      } catch (err: any) {
        lastErr = err instanceof Error ? err : new Error(String(err || 'Import error'));
        if (/daily row read limit|daily row write limit|Payload Too Large/i.test(lastErr.message)) {
          throw lastErr;
        }
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, 450));
        }
      }
    }
    throw lastErr || new Error('ব্যাকআপ রিস্টোর করতে সমস্যা হয়েছে');
  };

  try {
    // 1. Upload settings, extras, payments first
    if (parsed.settings || parsed.siteExtras || parsed.payments) {
      onProgress?.({ phase: 'import', message: 'সাইট সেটিংস ও পেমেন্ট তথ্য যুক্ত হচ্ছে...' });
      await postChunk({
        settings: parsed.settings || undefined,
        siteExtras: parsed.siteExtras || undefined,
        payments: Array.isArray(parsed.payments) ? parsed.payments : undefined,
      });
    }

    // 1b. Notifications in safe chunks of 50
    if (Array.isArray(parsed.notifications) && parsed.notifications.length > 0) {
      const notifs = parsed.notifications;
      for (let i = 0; i < notifs.length; i += 50) {
        onProgress?.({
          phase: 'import',
          message: `নোটিফিকেশন যুক্ত হচ্ছে: ${Math.min(i + 50, notifs.length)} / ${notifs.length}...`,
        });
        await postChunk({ notifications: notifs.slice(i, i + 50) });
      }
    }

    // 2. Committees (one at a time so photos never exceed body limit)
    if (Array.isArray(parsed.committees) && parsed.committees.length > 0) {
      for (let i = 0; i < parsed.committees.length; i += 1) {
        onProgress?.({
          phase: 'import',
          message: `কমিটি ও ছবিসমূহ যুক্ত হচ্ছে: ${i + 1} / ${parsed.committees.length}...`,
        });
        await postChunk({ committees: [parsed.committees[i]] });
      }
    }

    // 3. Notices, Events, News (one record at a time so huge base64 galleries stay tiny)
    const contentTables: Array<{ key: 'notices' | 'events' | 'news'; label: string }> = [
      { key: 'notices', label: 'নোটিশ' },
      { key: 'events', label: 'ইভেন্ট' },
      { key: 'news', label: 'নিউজ' },
    ];
    for (const tbl of contentTables) {
      const list = parsed[tbl.key];
      if (!Array.isArray(list) || list.length === 0) continue;
      for (let i = 0; i < list.length; i += 1) {
        const item = { ...(list[i] || {}) };
        if (item.imageUrl) {
          item.imageUrl = await compressBackupPhotoIfLarge(item.imageUrl);
        }
        if (Array.isArray(item.images)) {
          const nextImgs: string[] = [];
          for (const img of item.images) {
            const c = await compressBackupPhotoIfLarge(img);
            if (c) nextImgs.push(c);
          }
          item.images = nextImgs;
        }
        onProgress?.({
          phase: 'import',
          message: `${tbl.label} যুক্ত হচ্ছে: ${i + 1} / ${list.length}...`,
        });
        await postChunk({ [tbl.key]: [item] });
      }
    }

    // 4. Members: compress huge photos client-side & chunk dynamically <= 650 KB per request
    const MAX_CHUNK_CHARS = 650_000;
    const MAX_BATCH = 5;
    let uploadedMembers = 0;
    let idx = 0;

    while (idx < members.length) {
      const batch: Array<Record<string, any>> = [];
      let approxChars = 0;

      while (idx < members.length && batch.length < MAX_BATCH) {
        const rawMember = members[idx] || {};
        const nextMember: Record<string, any> = { ...rawMember };
        if (nextMember.photoUrl) {
          nextMember.photoUrl = await compressBackupPhotoIfLarge(nextMember.photoUrl);
        }
        const entryLen = JSON.stringify(nextMember).length;
        if (batch.length > 0 && approxChars + entryLen > MAX_CHUNK_CHARS) {
          break;
        }
        batch.push(nextMember);
        approxChars += entryLen;
        idx += 1;
      }

      onProgress?.({
        phase: 'import',
        message: `সদস্য ও প্রোফাইল ছবি রিস্টোর হচ্ছে: ${uploadedMembers} / ${members.length}...`,
        done: uploadedMembers,
        total: members.length,
      });

      try {
        await postChunk({ members: batch });
      } catch (batchErr: any) {
        const msg = String(batchErr?.message || '');
        if (/daily row read limit|daily row write limit/i.test(msg)) {
          throw batchErr;
        }
        // Fallback: send one-by-one so one giant/corrupt record cannot abort the whole import
        for (const singleMember of batch) {
          try {
            await postChunk({ members: [singleMember] }, 0);
          } catch {
            // Final retry without photo so text info is still restored safely
            try {
              await postChunk({ members: [{ ...singleMember, photoUrl: undefined }] }, 0);
            } catch {
              failedCount += 1;
            }
          }
        }
      }
      uploadedMembers += batch.length;
    }

    // 5. Finalize & refresh server caches + sync revision
    onProgress?.({ phase: 'import', message: 'ক্যাশ আপডেট ও সম্পন্ন হচ্ছে...' });
    await postChunk({ finalize: true });

    const photoCount = members.filter(
      (m) => typeof m.photoUrl === 'string' && m.photoUrl.trim().length > 0 && !m.photoUrl.startsWith('/api/media/'),
    ).length;

    return { ok: true, memberCount: uploadedMembers, insertedCount, skippedCount, failedCount, photoCount };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'ব্যাকআপ ইমপোর্ট ব্যর্থ হয়েছে' };
  }
}
