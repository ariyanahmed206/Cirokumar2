import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  HardDrive,
  ImageDown,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { downloadMembersCsv, toBnDigits } from '../utils/bengali';
import { exportFullDatabaseBackup, importFullDatabaseBackup } from '../utils/fullBackup';
import { ConfirmActionModal } from './ConfirmActionModal';

type StorageCleanupTarget =
  | 'expired_activities'
  | 'old_calls'
  | 'old_dm_media'
  | 'old_dm_messages'
  | 'old_group_messages'
  | 'old_live_chat'
  | 'resolved_edit_requests';

interface StorageCategoryStat {
  key: string;
  label: string;
  description: string;
  rows: number;
  bytes: number;
  protected: boolean;
}

interface StorageCleanupOption {
  target: StorageCleanupTarget;
  label: string;
  description: string;
  count: number;
  bytes: number;
  safeNote: string;
}

interface StorageStatsResponse {
  limitBytes: number;
  rawBytes: number;
  estimatedUsedBytes: number;
  remainingBytes: number;
  usagePercent: number;
  totalRows: number;
  retentionDays: number;
  categories: StorageCategoryStat[];
  cleanupOptions: StorageCleanupOption[];
  dbProvider?: 'd1' | 'supabase' | 'none';
  generatedAt: string;
  partialWarning?: string;
  stale?: boolean;
}

interface D1DbStatusPayload {
  provider?: 'd1' | 'supabase' | 'none';
  hasBackup?: boolean;
  hasBackup2?: boolean;
  activeSource?: 'primary' | 'backup' | 'backup2';
  primaryQuotaBlocked?: boolean;
  backupQuotaBlocked?: boolean;
  backup2QuotaBlocked?: boolean;
  backupSchemaReady?: boolean;
  backup2SchemaReady?: boolean;
  lastFailoverAt?: string | null;
  lastFailoverReason?: string | null;
  syncDegraded?: boolean;
  pendingOutboxCount?: number;
  memberCounts?: {
    primaryMembers: number | null;
    backupMembers: number | null;
    backup2Members?: number | null;
  } | null;
  dualSyncInProgress?: boolean;
  autoSyncIntervalMinutes?: number | null;
  nextAutoSyncAt?: string | null;
  lastSync?: {
    ok: boolean;
    winner: 'primary' | 'backup';
    dryRun: boolean;
    primaryMembersBefore: number;
    backupMembersBefore: number;
    backup2MembersBefore?: number | null;
    primaryMembersAfter: number;
    backupMembersAfter: number;
    backup2MembersAfter?: number | null;
    copiedToBackup: number;
    copiedToPrimary: number;
    skippedConflicts: number;
    at: string | null;
    error: string | null;
  } | null;
}

function formatBytesBn(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '০ KB';
  if (bytes < 1024) return `${toBnDigits(Math.round(bytes))} B`;
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${toBnDigits(kb >= 100 ? Math.round(kb) : kb.toFixed(1))} KB`;
  }
  const mb = kb / 1024;
  return `${toBnDigits(mb >= 100 ? Math.round(mb) : mb.toFixed(2))} MB`;
}

export function AdminStoragePanel() {
  const { state, getAuthHeaders, showToast } = useStore();
  const [retentionDays, setRetentionDays] = useState<number>(30);
  const [stats, setStats] = useState<StorageStatsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [pendingTarget, setPendingTarget] = useState<StorageCleanupOption | null>(null);
  const [cleaning, setCleaning] = useState<boolean>(false);
  const [optimizing, setOptimizing] = useState<boolean>(false);
  const [optimizeStatus, setOptimizeStatus] = useState<string>('');
  const [backupBusy, setBackupBusy] = useState<'export' | 'import' | null>(null);
  const [backupStatus, setBackupStatus] = useState<string>('');
  const [backupMergeMode, setBackupMergeMode] = useState<'append_keep_existing' | 'upsert'>(
    'append_keep_existing',
  );
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const [d1Status, setD1Status] = useState<D1DbStatusPayload | null>(null);
  const [d1CountsBusy, setD1CountsBusy] = useState(false);
  const [d1SyncBusy, setD1SyncBusy] = useState(false);
  const [d1SyncConfirmOpen, setD1SyncConfirmOpen] = useState(false);
  const [d1ActionMsg, setD1ActionMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const loadD1Status = useCallback(async () => {
    try {
      const res = await fetch('/api/db-status', { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (res.ok && data) {
        setD1Status(data as D1DbStatusPayload);
      }
    } catch {
      // non-blocking
    }
  }, []);

  const handleCheckD1Counts = async () => {
    setD1CountsBusy(true);
    setD1ActionMsg(null);
    try {
      const res = await fetch('/api/admin/dual-d1-counts', {
        cache: 'no-store',
        credentials: 'include',
        headers: getAuthHeaders(),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) {
        const msg = data?.error || 'সদস্য সংখ্যা চেক করা যায়নি';
        setD1ActionMsg({ tone: 'error', text: msg });
        showToast(msg, 'error');
        return;
      }
      setD1Status((prev) => ({
        ...(prev || {}),
        ...(data.status || {}),
        memberCounts: {
          primaryMembers: data.primaryMembers ?? null,
          backupMembers: data.backupMembers ?? null,
          backup2Members:
            data.backup2Members !== undefined ? data.backup2Members : prev?.memberCounts?.backup2Members,
        },
      }));
      setD1ActionMsg({ tone: 'ok', text: 'সবগুলো D1 ডাটাবেইজের বর্তমান সদস্য সংখ্যা আপডেট করা হয়েছে।' });
    } catch {
      setD1ActionMsg({ tone: 'error', text: 'সার্ভারের সাথে সংযোগ করা যায়নি' });
    } finally {
      setD1CountsBusy(false);
    }
  };

  const handleConfirmD1Sync = async () => {
    setD1SyncBusy(true);
    setD1ActionMsg(null);
    try {
      const res = await fetch('/api/admin/sync-dual-d1', {
        method: 'POST',
        credentials: 'include',
        headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ dryRun: false }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        const msg = data?.error || 'ডাটাবেইজ সিঙ্ক করা যায়নি';
        setD1ActionMsg({ tone: 'error', text: msg });
        showToast(msg, 'error');
        return;
      }
      const b2Text =
        data.backup2MembersAfter !== null && data.backup2MembersAfter !== undefined
          ? `, ব্যাকআপ ২: ${toBnDigits(data.backup2MembersAfter)}`
          : '';
      const msg = `সিঙ্ক সম্পন্ন! মেইন: ${toBnDigits(data.primaryMembersAfter)}, ব্যাকআপ ১: ${toBnDigits(data.backupMembersAfter)}${b2Text} জন সদস্য।`;
      setD1ActionMsg({ tone: 'ok', text: msg });
      showToast(msg);
      await loadD1Status();
      await loadStats(retentionDays, true);
    } catch {
      const msg = 'ডাটাবেইজ সিঙ্ক করতে সমস্যা হয়েছে';
      setD1ActionMsg({ tone: 'error', text: msg });
      showToast(msg, 'error');
    } finally {
      setD1SyncBusy(false);
      setD1SyncConfirmOpen(false);
    }
  };

  const loadStats = useCallback(
    async (days = retentionDays, forceRefresh = false) => {
      setLoading(true);
      setErrorMsg('');
      try {
        const res = await fetch(
          `/api/admin/storage-stats?days=${days}${forceRefresh ? '&refresh=1' : ''}`,
          {
            credentials: 'include',
            headers: getAuthHeaders(),
          },
        );
        const data = await res.json().catch(() => null);
        if (!res.ok || !data) {
          throw new Error(data?.error || 'ডাটাবেজ স্টোরেজের হিসাব লোড করা যায়নি');
        }
        setStats(data as StorageStatsResponse);
      } catch (err: any) {
        setErrorMsg(err?.message || 'ডাটাবেজ স্টোরেজ লোড করতে সমস্যা হয়েছে');
      } finally {
        setLoading(false);
      }
    },
    [getAuthHeaders, retentionDays],
  );

  useEffect(() => {
    void loadStats(retentionDays, false);
    void loadD1Status();
  }, [loadStats, loadD1Status, retentionDays]);

  const handleConfirmCleanup = async () => {
    if (!pendingTarget) return;
    setCleaning(true);
    try {
      const res = await fetch('/api/admin/storage-cleanup', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          target: pendingTarget.target,
          olderThanDays: retentionDays,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'ক্লিনআপ সম্পন্ন করা যায়নি');
      }
      const affected = Number(data.deletedCount || 0) + Number(data.updatedCount || 0);
      const freedLabel = formatBytesBn(Number(data.freedBytes || 0));
      showToast(
        affected > 0
          ? `${toBnDigits(affected)} টি আইটেম পরিষ্কার করে প্রায় ${freedLabel} জায়গা খালি হয়েছে`
          : 'পরিষ্কার করার মতো পুরোনো কোনো আইটেম পাওয়া যায়নি',
      );
      setPendingTarget(null);
      await loadStats(retentionDays, true);
    } catch (err: any) {
      showToast(err?.message || 'ক্লিনআপ ব্যর্থ হয়েছে', 'error');
    } finally {
      setCleaning(false);
    }
  };

  const handleOptimizeAllImages = async () => {
    if (optimizing) return;
    setOptimizing(true);
    let table: string | null = 'settings';
    let offset = 0;
    let totalScanned = 0;
    let totalOptimized = 0;
    let totalSaved = 0;
    const tableLabels: Record<string, string> = {
      settings: 'লোগো ও হিরো ছবি',
      committees: 'কমিটির ছবি',
      notices: 'নোটিশের ছবি',
      events: 'ইভেন্টের ছবি',
      news: 'নিউজের ছবি',
      members: 'সদস্যদের ছবি',
    };
    try {
      while (table) {
        setOptimizeStatus(
          `${tableLabels[table] || table} পরীক্ষা হচ্ছে... (এখন পর্যন্ত ${toBnDigits(totalOptimized)}টি ছোট হয়েছে, ${formatBytesBn(totalSaved)} বেঁচেছে)`,
        );
        const res: Response = await fetch('/api/admin/optimize-images', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders(),
          },
          body: JSON.stringify({ table, offset, batchSize: 8 }),
        });
        const data: Record<string, any> | null = await res.json().catch(() => null);
        if (!res.ok || !data?.ok) {
          throw new Error(data?.error || 'ছবি ছোট করতে সমস্যা হয়েছে');
        }
        totalScanned += Number(data.scanned || 0);
        totalOptimized += Number(data.optimized || 0);
        totalSaved += Number(data.savedBytes || 0);
        if (data.done || !data.nextTable) {
          table = null;
        } else {
          table = String(data.nextTable);
          offset = Number(data.nextOffset || 0);
        }
      }
      const summary =
        totalOptimized > 0
          ? `সম্পন্ন! ${toBnDigits(totalScanned)}টি রেকর্ড পরীক্ষা করে ${toBnDigits(totalOptimized)}টি ছবি ~১০০ KB-তে ছোট করা হয়েছে (মোট ${formatBytesBn(totalSaved)} জায়গা বেঁচেছে)।`
          : `সম্পন্ন! ${toBnDigits(totalScanned)}টি রেকর্ড পরীক্ষা করা হয়েছে — সব ছবি আগেই ~১০০ KB বা তার কম।`;
      setOptimizeStatus(summary);
      showToast(summary);
      await loadStats(retentionDays, true);
    } catch (err: any) {
      const msg = err?.message || 'ছবি অপ্টিমাইজ ব্যর্থ হয়েছে';
      setOptimizeStatus(msg);
      showToast(msg, 'error');
    } finally {
      setOptimizing(false);
    }
  };

  const handleFullBackupDownload = async () => {
    if (backupBusy) return;
    setBackupBusy('export');
    setBackupStatus('ব্যাকআপ শুরু হচ্ছে...');
    const res = await exportFullDatabaseBackup(getAuthHeaders, (p) => setBackupStatus(p.message));
    setBackupBusy(null);
    if (!res.ok) {
      setBackupStatus(res.error);
      showToast(res.error, 'error');
      return;
    }
    const msg = `সম্পন্ন! ${toBnDigits(res.memberCount)} জন সদস্য ও ${toBnDigits(res.photoCount)} টি প্রোফাইল ছবিসহ সম্পূর্ণ ব্যাকআপ (${formatBytesBn(res.sizeBytes)}) ডাউনলোড হয়েছে।`;
    setBackupStatus(msg);
    showToast(msg);
  };

  const handleFullBackupRestore = async (file: File) => {
    if (backupBusy) return;
    setBackupBusy('import');
    setBackupStatus('ব্যাকআপ ফাইল পড়া হচ্ছে...');
    try {
      const rawJson = await file.text();
      const res = await importFullDatabaseBackup(
        rawJson,
        getAuthHeaders,
        (p) => setBackupStatus(p.message),
        { mergeMode: backupMergeMode },
      );
      if (!res.ok) {
        setBackupStatus(res.error);
        showToast(res.error, 'error');
        return;
      }
      const failedNote =
        res.failedCount && res.failedCount > 0
          ? ` (${toBnDigits(res.failedCount)} টি রেকর্ড ব্যর্থ হয়েছে)`
          : '';
      const msg =
        backupMergeMode === 'append_keep_existing'
          ? `সম্পন্ন! ${toBnDigits(res.insertedCount)} জন নতুন সদস্য আগেরগুলোর সাথে যুক্ত হয়েছে (${toBnDigits(res.skippedCount)} জন আগে থেকেই ছিল, তাই বদলানো হয়নি)${failedNote}। ফাইলে মোট ${toBnDigits(res.photoCount)} টি ছবি ছিল।`
          : `সম্পন্ন! ${toBnDigits(res.memberCount)} জন সদস্য ও ${toBnDigits(res.photoCount)} টি ছবি আপডেট/ওভাররাইট হয়েছে${failedNote}।`;
      setBackupStatus(msg);
      showToast(msg);
      await loadStats(retentionDays, true);
    } finally {
      setBackupBusy(null);
      if (backupInputRef.current) backupInputRef.current.value = '';
    }
  };

  const pct = stats?.usagePercent ?? 0;
  const barColor =
    pct >= 85 ? 'bg-red-600' : pct >= 65 ? 'bg-amber-500' : 'bg-emerald-600';
  const badgeColor =
    pct >= 85
      ? 'bg-red-50 text-red-700 border-red-200'
      : pct >= 65
        ? 'bg-amber-50 text-amber-800 border-amber-200'
        : 'bg-emerald-50 text-emerald-700 border-emerald-200';

  return (
    <div className="space-y-6">
      {/* Cloudflare D1 Multi-Database Backup & One-Click Sync */}
      {d1Status?.provider === 'd1' && d1Status?.hasBackup ? (
        <div className="rounded-xl border border-blue-200 bg-white p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  ক্লাউডফ্লেয়ার D1 ব্যাকআপ ও সিঙ্ক
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  বর্তমানে সক্রিয়:{' '}
                  <strong className="text-blue-700">
                    {d1Status.activeSource === 'backup2'
                      ? 'ব্যাকআপ ২'
                      : d1Status.activeSource === 'backup'
                        ? 'ব্যাকআপ ১'
                        : 'মেইন ডাটাবেইজ'}
                  </strong>
                  {' · '}প্রতি {toBnDigits(d1Status.autoSyncIntervalMinutes || 60)} মিনিট (১ ঘণ্টা) পর পর অটো সিঙ্ক চালু আছে।
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={d1CountsBusy || d1SyncBusy}
                onClick={() => void handleCheckD1Counts()}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
              >
                {d1CountsBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>সংখ্যা চেক করুন</span>
              </button>
              <button
                type="button"
                disabled={d1SyncBusy || d1CountsBusy}
                onClick={() => setD1SyncConfirmOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-bold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
              >
                {d1SyncBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Database className="w-3.5 h-3.5" />
                )}
                <span>{d1SyncBusy ? 'সিঙ্ক হচ্ছে...' : 'সব ডাটাবেইজ সিঙ্ক করুন'}</span>
              </button>
            </div>
          </div>

          <div
            className={`grid grid-cols-1 gap-3 ${
              d1Status.hasBackup2 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
            }`}
          >
            {[
              {
                key: 'primary',
                label: 'মেইন D1',
                active: d1Status.activeSource === 'primary',
                blocked: Boolean(d1Status.primaryQuotaBlocked),
                count: d1Status.memberCounts?.primaryMembers ?? null,
              },
              {
                key: 'backup',
                label: 'ব্যাকআপ ১',
                active: d1Status.activeSource === 'backup',
                blocked: Boolean(d1Status.backupQuotaBlocked),
                count: d1Status.memberCounts?.backupMembers ?? null,
              },
              ...(d1Status.hasBackup2
                ? [
                    {
                      key: 'backup2',
                      label: 'ব্যাকআপ ২',
                      active: d1Status.activeSource === 'backup2',
                      blocked: Boolean(d1Status.backup2QuotaBlocked),
                      count: d1Status.memberCounts?.backup2Members ?? null,
                    },
                  ]
                : []),
            ].map((db) => (
              <div
                key={db.key}
                className={`rounded-xl border p-3.5 flex items-center justify-between gap-2 ${
                  db.blocked
                    ? 'border-rose-200 bg-rose-50/50'
                    : db.active
                      ? 'border-blue-300 bg-blue-50/40'
                      : 'border-slate-200 bg-slate-50/60'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    <span>{db.label}</span>
                    {db.active ? (
                      <span className="text-[10px] font-semibold text-blue-700 bg-blue-100 px-1.5 py-0.5 rounded">
                        সক্রিয়
                      </span>
                    ) : null}
                  </p>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    {db.blocked ? 'সীমা শেষ / সাময়িকভাবে বন্ধ' : 'সংযুক্ত ও প্রস্তুত'}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-sm font-bold text-slate-900 tabular-nums">
                    {db.count !== null ? `${toBnDigits(db.count)}` : '—'}
                  </p>
                  <p className="text-[10px] text-slate-500">সদস্য</p>
                </div>
              </div>
            ))}
          </div>

          {d1ActionMsg ? (
            <div
              className={`rounded-lg border px-3.5 py-2.5 text-xs font-medium ${
                d1ActionMsg.tone === 'error'
                  ? 'border-rose-200 bg-rose-50 text-rose-800'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-800'
              }`}
            >
              {d1ActionMsg.text}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Header & Summary Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                ডাটাবেজ স্টোরেজ ও ক্লিনআপ
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                {stats?.dbProvider === 'd1'
                  ? 'Cloudflare D1 ফ্রি প্ল্যানের ৫ GB সীমার বিপরীতে কোন অংশে কতটুকু জায়গা ব্যবহার হচ্ছে তা দেখুন এবং পুরোনো অপ্রয়োজনীয় ডেটা নিরাপদে খালি করুন।'
                  : 'Supabase ফ্রি প্ল্যানের ৫০০ MB সীমার বিপরীতে কোন অংশে কতটুকু জায়গা ব্যবহার হচ্ছে তা দেখুন এবং পুরোনো অপ্রয়োজনীয় ডেটা নিরাপদে খালি করুন।'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadStats(retentionDays, true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 disabled:opacity-60 cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>রিফ্রেশ</span>
          </button>
        </div>

        {errorMsg ? (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs sm:text-sm text-red-700 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        ) : null}

        {stats?.partialWarning ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs sm:text-sm text-amber-800 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{stats.partialWarning}</span>
          </div>
        ) : null}

        {loading && !stats ? (
          <div className="py-10 flex flex-col items-center justify-center gap-2 text-slate-500 text-sm">
            <Loader2 className="w-6 h-6 animate-spin text-blue-700" />
            <span>ডাটাবেজ স্টোরেজ হিসাব করা হচ্ছে...</span>
          </div>
        ) : stats ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <p className="text-xs font-medium text-slate-500">আনুমানিক ব্যবহৃত স্টোরেজ</p>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-xl font-bold text-slate-900">
                    {formatBytesBn(stats.estimatedUsedBytes)}
                  </span>
                  <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${badgeColor}`}>
                    {toBnDigits(stats.usagePercent.toFixed(1))}%
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  কাঁচা ডেটা: {formatBytesBn(stats.rawBytes)} (+১৫% ইনডেক্স ওভারহেড)
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <p className="text-xs font-medium text-slate-500">মোট খালি জায়গা (ফ্রি প্ল্যান)</p>
                <p className="mt-1 text-xl font-bold text-emerald-700">
                  {formatBytesBn(stats.remainingBytes)}
                </p>
                <p className="text-[11px] text-slate-500 mt-1">
                  মোট বরাদ্দ: {formatBytesBn(stats.limitBytes)} (
                  {stats.dbProvider === 'd1' ? '৫ GB' : '৫০০ MB'})
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <p className="text-xs font-medium text-slate-500">মোট সংরক্ষিত রেকর্ড</p>
                <p className="mt-1 text-xl font-bold text-slate-900">
                  {toBnDigits(stats.totalRows)} টি
                </p>
                <p className="text-[11px] text-slate-500 mt-1">
                  সব টেবিল ও চ্যাট রেকর্ড মিলিয়ে
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-600 font-medium">
                <span>ডিস্ক ব্যবহারের অগ্রগতি</span>
                <span>
                  {formatBytesBn(stats.estimatedUsedBytes)} /{' '}
                  {stats.dbProvider === 'd1' ? '৫ GB' : '৫০০ MB'}
                </span>
              </div>
              <div className="w-full h-3.5 rounded-full bg-slate-100 border border-slate-200 overflow-hidden">
                <div
                  className={`h-full transition-all duration-500 ${barColor}`}
                  style={{ width: `${Math.max(pct > 0 ? 1.5 : 0, Math.min(100, pct))}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-500">
                {stats.dbProvider === 'd1'
                  ? 'বি.দ্র.: এটি অ্যাপের সঞ্চিত ডেটার ওজন ভিত্তিক নির্ভরযোগ্য হিসাব। Cloudflare Dashboard → Workers & Pages → D1 থেকেও সরাসরি ব্যবহার যাচাই করতে পারবেন।'
                  : 'বি.দ্র.: এটি অ্যাপের সঞ্চিত ডেটার ওজন ভিত্তিক নির্ভরযোগ্য হিসাব। Supabase Dashboard → Project Settings → Usage থেকে সরাসরি সার্ভারের ডিস্ক ব্যবহারও যাচাই করতে পারবেন।'}
              </p>
            </div>
          </div>
        ) : null}
      </div>

      {/* Image Size Optimizer (~100 KB) */}
      <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-5 sm:p-6 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
              <ImageDown className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                সব ছবি ~১০০ KB-তে ছোট করুন
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                আগে আপলোড করা বড় সদস্য, নোটিশ, ইভেন্ট, নিউজ, কমিটি, লোগো ও হিরো ছবিগুলো এক ক্লিকে ~১০০ KB WebP-তে ছোট করে স্টোরেজ ও ইগ্রেস বাঁচান। নতুন আপলোডগুলোও এখন স্বয়ংক্রিয়ভাবে ~১০০ KB হয়ে জমা হবে।
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={optimizing}
            onClick={() => void handleOptimizeAllImages()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-60 cursor-pointer shrink-0"
          >
            {optimizing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <ImageDown className="w-4 h-4" />
            )}
            <span>{optimizing ? 'ছবি ছোট হচ্ছে...' : 'এখনই সব ছবি ছোট করুন'}</span>
          </button>
        </div>
        {optimizeStatus ? (
          <p className="text-xs font-medium text-blue-900 bg-white/80 border border-blue-200 rounded-lg px-3.5 py-2">
            {optimizeStatus}
          </p>
        ) : null}
      </div>

      {/* Unified Full Backup & Restore (includes ALL photos + CSV) */}
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-5 sm:p-6 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              সম্পূর্ণ ব্যাকআপ ও রিস্টোর (ছবিসহ)
            </h3>
            <p className="text-xs text-slate-600">
              সকল সদস্য, প্রোফাইল তথ্য, আসল প্রোফাইল ছবি, কমিটি, নোটিশ, ইভেন্ট, নিউজ, লোগো ও হিরো ব্যানার এক ফাইলে (ছবিসহ JSON) ডাউনলোড বা নতুন ডাটাবেজে (Cloudflare D1 / Supabase) রিস্টোর করুন।
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={Boolean(backupBusy)}
              onClick={() => void handleFullBackupDownload()}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-60 cursor-pointer"
            >
              {backupBusy === 'export' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>{backupBusy === 'export' ? 'সেভ হচ্ছে...' : 'ছবিসহ ব্যাকআপ ডাউনলোড'}</span>
            </button>
            <button
              type="button"
              disabled={Boolean(backupBusy)}
              onClick={() => {
                downloadMembersCsv(state.members);
                showToast('সদস্য তালিকা CSV ডাউনলোড হয়েছে');
              }}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg disabled:opacity-60 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>সদস্য তালিকা (CSV)</span>
            </button>
            <input
              ref={backupInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFullBackupRestore(file);
              }}
            />
            <button
              type="button"
              disabled={Boolean(backupBusy)}
              onClick={() => backupInputRef.current?.click()}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-800 bg-white border border-emerald-300 hover:bg-emerald-50 rounded-lg disabled:opacity-60 cursor-pointer"
            >
              {backupBusy === 'import' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              <span>{backupBusy === 'import' ? 'রিস্টোর হচ্ছে...' : 'নতুন ডাটাবেজে রিস্টোর'}</span>
            </button>
          </div>
        </div>
        <div className="rounded-lg border border-emerald-200/80 bg-white/75 p-3 space-y-2">
          <p className="text-[11px] font-semibold text-slate-700">আপলোডের সময় মার্জ মোড বেছে নিন:</p>
          <div className="flex flex-col sm:flex-row gap-2">
            <label className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs cursor-pointer transition ${
              backupMergeMode === 'append_keep_existing'
                ? 'border-emerald-500 bg-emerald-50 text-emerald-900 font-semibold'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}>
              <input
                type="radio"
                name="storageBackupMergeMode"
                value="append_keep_existing"
                checked={backupMergeMode === 'append_keep_existing'}
                onChange={() => setBackupMergeMode('append_keep_existing')}
                className="accent-emerald-700"
              />
              <span>আগেরগুলোর সাথে যুক্ত করুন (নিরাপদ মার্জ — সুপারিশকৃত)</span>
            </label>
            <label className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs cursor-pointer transition ${
              backupMergeMode === 'upsert'
                ? 'border-amber-500 bg-amber-50 text-amber-900 font-semibold'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}>
              <input
                type="radio"
                name="storageBackupMergeMode"
                value="upsert"
                checked={backupMergeMode === 'upsert'}
                onChange={() => setBackupMergeMode('upsert')}
                className="accent-amber-600"
              />
              <span>আগের ব্যাকআপের তথ্য দিয়ে আপডেট/ওভাররাইট করুন (তথ্য ঠিক করতে)</span>
            </label>
          </div>
          <p className="text-[11px] text-slate-500">
            পুরোনো ব্যাকআপ ফাইল থেকে বদলে যাওয়া সদস্যের তথ্য ও ছবি আগের মতো ফিরিয়ে আনতে দ্বিতীয় অপশন (&ldquo;আপডেট/ওভাররাইট&rdquo;) বেছে নিন। বড় ছবিগুলো আপলোডের সময় ব্রাউজারেই স্বয়ংক্রিয়ভাবে ছোট হয়ে নিরাপদে সেভ হবে।
          </p>
        </div>
        {backupStatus ? (
          <p className="text-xs font-medium text-emerald-900 bg-white/85 border border-emerald-200 rounded-lg px-3.5 py-2">
            {backupStatus}
          </p>
        ) : null}
      </div>

      {/* Breakdown by Category */}
      {stats ? (
        <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-blue-700" />
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              খাতভিত্তিক স্টোরেজ বিবরণ
            </h3>
          </div>

          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
            {stats.categories.map((cat) => {
              const sharePct =
                stats.rawBytes > 0 ? Math.round((cat.bytes / stats.rawBytes) * 100) : 0;
              return (
                <div
                  key={cat.key}
                  className="p-3.5 sm:p-4 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">{cat.label}</span>
                      {cat.protected ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 rounded">
                          <ShieldCheck className="w-3 h-3" />
                          সুরক্ষিত মূল তথ্য
                        </span>
                      ) : null}
                    </div>
                    <p className="text-xs text-slate-500">{cat.description}</p>
                  </div>

                  <div className="sm:text-right shrink-0 space-y-1 min-w-[140px]">
                    <div className="flex sm:justify-end items-baseline gap-2">
                      <span className="text-sm font-bold text-slate-900">
                        {formatBytesBn(cat.bytes)}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        ({toBnDigits(cat.rows)} টি)
                      </span>
                    </div>
                    <div className="w-full sm:w-36 sm:ml-auto h-1.5 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full bg-blue-600 rounded-full"
                        style={{ width: `${Math.max(cat.bytes > 0 ? 3 : 0, sharePct)}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Safe Cleanup Panel */}
      {stats ? (
        <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-blue-700" />
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  নিরাপদ স্টোরেজ ক্লিনআপ
                </h3>
              </div>
              <p className="text-xs text-slate-600 mt-0.5">
                সদস্য প্রোফাইল, কমিটি, নোটিশ, নিউজ, গঠনতন্ত্র বা সাইট সেটিংস কখনোই মুছবে না — কেবল পুরোনো লগ ও চ্যাট মিডিয়া পরিষ্কার হবে।
              </p>
            </div>

            <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-lg border border-slate-200">
              {[7, 30, 60, 90].map((d) => (
                <button
                  key={d}
                  type="button"
                  disabled={loading}
                  onClick={() => setRetentionDays(d)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition cursor-pointer ${
                    retentionDays === d
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {toBnDigits(d)} দিন+
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {stats.cleanupOptions.map((opt) => {
              const isFullDmDelete = opt.target === 'old_dm_messages';
              const hasItems = opt.count > 0;
              return (
                <div
                  key={opt.target}
                  className={`rounded-xl border p-4 flex flex-col justify-between gap-3 ${
                    isFullDmDelete
                      ? 'border-amber-200 bg-amber-50/40'
                      : 'border-slate-200 bg-slate-50/60'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-sm font-bold text-slate-900 leading-snug">
                        {opt.label}
                      </h4>
                      <span
                        className={`shrink-0 text-[11px] font-semibold px-2 py-0.5 rounded border ${
                          hasItems
                            ? 'bg-blue-50 text-blue-700 border-blue-200'
                            : 'bg-slate-100 text-slate-500 border-slate-200'
                        }`}
                      >
                        {formatBytesBn(opt.bytes)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">{opt.description}</p>
                    <p className="text-[11px] text-slate-500 flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>{opt.safeNote}</span>
                    </p>
                  </div>

                  <div className="pt-2 border-t border-slate-200/70 flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-700">
                      খুঁজে পাওয়া গেছে: <strong>{toBnDigits(opt.count)} টি</strong>
                    </span>
                    <button
                      type="button"
                      disabled={!hasItems || cleaning}
                      onClick={() => setPendingTarget(opt)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                        isFullDmDelete
                          ? 'bg-red-600 hover:bg-red-700 text-white'
                          : 'bg-blue-700 hover:bg-blue-800 text-white'
                      }`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>পরিষ্কার করুন</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      <ConfirmActionModal
        open={Boolean(pendingTarget)}
        title={pendingTarget?.label || 'স্টোরেজ পরিষ্কার করুন'}
        message={
          pendingTarget
            ? `${toBnDigits(pendingTarget.count)} টি পুরোনো আইটেম (প্রায় ${formatBytesBn(pendingTarget.bytes)}) পরিষ্কার করা হবে।\n\n${pendingTarget.safeNote}।\n\nআপনি কি এগিয়ে যেতে নিশ্চিত?`
            : ''
        }
        confirmLabel="হ্যাঁ, পরিষ্কার করুন"
        cancelLabel="বাতিল"
        busyLabel="পরিষ্কার হচ্ছে..."
        tone={pendingTarget?.target === 'old_dm_messages' ? 'danger' : 'primary'}
        busy={cleaning}
        onConfirm={handleConfirmCleanup}
        onCancel={() => {
          if (!cleaning) setPendingTarget(null);
        }}
      />

      <ConfirmActionModal
        open={d1SyncConfirmOpen}
        title="সব ক্লাউডফ্লেয়ার D1 ডাটাবেইজ সিঙ্ক করুন"
        message={
          d1Status?.hasBackup2
            ? 'মেইন, ব্যাকআপ ১ ও ব্যাকআপ ২ — তিনটি ডাটাবেইজের টেবিল ও সব পুরোনো রেকর্ড নিরাপদভাবে মিলিয়ে সিঙ্ক করা হবে। আপনি কি শুরু করতে চান?'
            : 'মেইন ও ব্যাকআপ ১ — দুটি ডাটাবেইজের টেবিল ও সব পুরোনো রেকর্ড নিরাপদভাবে মিলিয়ে সিঙ্ক করা হবে। আপনি কি শুরু করতে চান?'
        }
        confirmLabel="হ্যাঁ, সিঙ্ক করুন"
        cancelLabel="বাতিল"
        busyLabel="সিঙ্ক হচ্ছে..."
        tone="primary"
        busy={d1SyncBusy}
        onConfirm={() => void handleConfirmD1Sync()}
        onCancel={() => {
          if (!d1SyncBusy) setD1SyncConfirmOpen(false);
        }}
      />
    </div>
  );
}
