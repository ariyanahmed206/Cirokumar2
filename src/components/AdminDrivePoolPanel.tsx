import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  ExternalLink,
  HardDrive,
  Loader2,
  Plus,
  Power,
  RefreshCw,
  ShieldCheck,
  Star,
  Trash2,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { DrivePoolNodeSummary } from '../types';
import { buildCksbDriveBridgeScript } from '../utils/appsScriptTemplate';
import { toBnDigits } from '../utils/bengali';
import { ConfirmActionModal } from './ConfirmActionModal';

function formatGbOrMbBn(bytes?: number): string {
  if (bytes === undefined || bytes === null || !Number.isFinite(bytes) || bytes <= 0) {
    return '০ MB';
  }
  const mb = bytes / (1024 * 1024);
  if (mb < 1024) return `${toBnDigits(mb >= 100 ? Math.round(mb) : mb.toFixed(1))} MB`;
  const gb = mb / 1024;
  return `${toBnDigits(gb.toFixed(2))} GB`;
}

function generateRandomSecret(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let out = 'cksb_';
  const arr = new Uint8Array(24);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
    for (let i = 0; i < arr.length; i++) {
      out += chars[arr[i] % chars.length];
    }
    return out;
  }
  for (let i = 0; i < 24; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function AdminDrivePoolPanel() {
  const { getAuthHeaders, showToast } = useStore();
  const [nodes, setNodes] = useState<DrivePoolNodeSummary[]>([]);
  const [totalLimitBytes, setTotalLimitBytes] = useState<number>(0);
  const [totalFreeBytes, setTotalFreeBytes] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [showGuide, setShowGuide] = useState<boolean>(true);

  const [draftSecret, setDraftSecret] = useState<string>(() => generateRandomSecret());
  const [copiedScript, setCopiedScript] = useState<boolean>(false);

  const [label, setLabel] = useState<string>('');
  const [scriptUrl, setScriptUrl] = useState<string>('');
  const [isPrimary, setIsPrimary] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DrivePoolNodeSummary | null>(null);

  const scriptCode = useMemo(() => buildCksbDriveBridgeScript(draftSecret), [draftSecret]);

  const loadPool = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/drive-pool', {
        credentials: 'include',
        headers: getAuthHeaders(),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) {
        throw new Error(data?.error || 'Google Drive পুল লোড করা যায়নি');
      }
      setNodes(Array.isArray(data.nodes) ? data.nodes : []);
      setTotalLimitBytes(Number(data.totalLimitBytes || 0));
      setTotalFreeBytes(Number(data.totalFreeBytes || 0));
    } catch (err: any) {
      showToast(err?.message || 'লোড করতে সমস্যা হয়েছে', 'error');
    } finally {
      setLoading(false);
    }
  }, [getAuthHeaders, showToast]);

  useEffect(() => {
    void loadPool();
  }, [loadPool]);

  const handleCopyScript = async () => {
    try {
      await navigator.clipboard.writeText(scriptCode);
      setCopiedScript(true);
      showToast('Apps Script কোড কপি হয়েছে — script.google.com-এ পেস্ট করে Deploy করুন');
      window.setTimeout(() => setCopiedScript(false), 3000);
    } catch {
      showToast('কপি করা যায়নি, ম্যানুয়ালি সিলেক্ট করে কপি করুন', 'error');
    }
  };

  const handleAddNode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scriptUrl.trim()) {
      showToast('Google Apps Script Web App লিংক দিন', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/drive-pool', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          label: label.trim() || `Google Drive #${nodes.length + 1}`,
          scriptUrl: scriptUrl.trim(),
          secret: draftSecret,
          isPrimary: isPrimary || nodes.length === 0,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'ড্রাইভ অ্যাকাউন্ট সংযুক্ত করা যায়নি');
      }
      showToast('Google Drive অ্যাকাউন্ট সফলভাবে যুক্ত ও যাচাই হয়েছে!');
      setLabel('');
      setScriptUrl('');
      setIsPrimary(false);
      setDraftSecret(generateRandomSecret());
      await loadPool();
    } catch (err: any) {
      showToast(err?.message || 'সংযোগ ব্যর্থ হয়েছে', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTestNode = async (id: string) => {
    setBusyId(id);
    try {
      const res = await fetch(`/api/admin/drive-pool/${encodeURIComponent(id)}/test`, {
        method: 'POST',
        credentials: 'include',
        headers: getAuthHeaders(),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'সংযোগ পরীক্ষা ব্যর্থ');
      }
      showToast('সংযোগ সচল ও স্টোরেজ তথ্য আপডেট হয়েছে');
      await loadPool();
    } catch (err: any) {
      showToast(err?.message || 'টেস্ট ব্যর্থ হয়েছে', 'error');
      await loadPool();
    } finally {
      setBusyId(null);
    }
  };

  const handlePatchNode = async (id: string, patch: { enabled?: boolean; isPrimary?: boolean }) => {
    setBusyId(id);
    try {
      const res = await fetch(`/api/admin/drive-pool/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'আপডেট করা যায়নি');
      }
      showToast(
        patch.isPrimary
          ? 'প্রাইমারি Google Sheet ও Drive নির্ধারণ করা হয়েছে'
          : patch.enabled
            ? 'ড্রাইভ অ্যাকাউন্ট সক্রিয় করা হয়েছে'
            : 'ড্রাইভ অ্যাকাউন্ট সাময়িক বন্ধ করা হয়েছে',
      );
      await loadPool();
    } catch (err: any) {
      showToast(err?.message || 'আপডেট ব্যর্থ হয়েছে', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteNode = async () => {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    try {
      const res = await fetch(`/api/admin/drive-pool/${encodeURIComponent(deleteTarget.id)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: getAuthHeaders(),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'মুছে ফেলা যায়নি');
      }
      showToast('ড্রাইভ সংযোগ তালিকা থেকে সরানো হয়েছে');
      setDeleteTarget(null);
      await loadPool();
    } catch (err: any) {
      showToast(err?.message || 'মুছে ফেলা যায়নি', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Pool Overview */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
              <Cloud className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                মাল্টি-অ্যাকাউন্ট Google Drive ও Sheets (কমিউনিটি ফিড)
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                একাধিক Google অ্যাকাউন্টের ১৫ GB করে ফ্রি ড্রাইভ ও গুগল শিট স্থায়ীভাবে (২৪/৭) যুক্ত করুন। কমিউনিটি ফিডের সব ছবি, পোস্ট, লাইক ও কমেন্ট এখানেই থাকবে — মূল ডাটাবেজের ৫০০ MB জায়গা মোটেও খরচ হবে না।
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadPool()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            <span>রিফ্রেশ</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <p className="text-xs text-slate-500 font-medium">যুক্ত Google Drive অ্যাকাউন্ট</p>
            <p className="mt-1 text-xl font-bold text-slate-900">
              {toBnDigits(nodes.filter((n) => n.enabled).length)} টি সক্রিয়
            </p>
            <p className="text-[11px] text-slate-500 mt-1">মোট যুক্ত: {toBnDigits(nodes.length)} টি</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <p className="text-xs text-slate-500 font-medium">সম্মিলিত ফ্রি ড্রাইভ স্পেস</p>
            <p className="mt-1 text-xl font-bold text-emerald-700">
              {formatGbOrMbBn(totalFreeBytes)}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              মোট বরাদ্দ: {formatGbOrMbBn(totalLimitBytes)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <p className="text-xs text-slate-500 font-medium">Supabase ডাটাবেজ খরচ</p>
            <p className="mt-1 text-xl font-bold text-blue-700">০ MB</p>
            <p className="text-[11px] text-slate-500 mt-1">সব পোস্ট ও ছবি ড্রাইভ/শিটে থাকে</p>
          </div>
        </div>
      </div>

      {/* Connected Nodes List */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-blue-700" />
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              সংযুক্ত Google অ্যাকাউন্ট তালিকা
            </h3>
          </div>
        </div>

        {nodes.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center space-y-1.5">
            <p className="text-sm font-semibold text-slate-700">এখনো কোনো Google Drive অ্যাকাউন্ট যুক্ত করা হয়নি</p>
            <p className="text-xs text-slate-500">
              নিচের নির্দেশনা দেখে আপনার ১ম Google অ্যাকাউন্ট যুক্ত করলে সাথে সাথে কমিউনিটি ফিড চালু হয়ে যাবে।
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {nodes.map((node) => {
              const limit = Number(node.storageLimitBytes || 0);
              const used = Number(node.storageUsedBytes || 0);
              const free = Number(node.storageFreeBytes || 0);
              const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
              const isBusy = busyId === node.id;
              return (
                <div
                  key={node.id}
                  className={`rounded-xl border p-4 space-y-3 ${
                    node.enabled ? 'border-slate-200 bg-white' : 'border-slate-200 bg-slate-50 opacity-80'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">{node.label}</span>
                        {node.isPrimary ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200 rounded">
                            <Star className="w-3 h-3" />
                            প্রাইমারি Sheet + Drive
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 rounded">
                            অতিরিক্ত ছবি Drive
                          </span>
                        )}
                        {!node.enabled ? (
                          <span className="px-2 py-0.5 text-[11px] font-semibold bg-slate-200 text-slate-700 rounded">
                            বন্ধ
                          </span>
                        ) : null}
                      </div>
                      <p className="text-xs text-slate-600 break-all">
                        {node.email ? `${node.email} · ` : ''}
                        <span dir="ltr" className="text-slate-400">
                          {node.scriptHostPath}
                        </span>
                      </p>
                      {node.lastError ? (
                        <p className="text-xs text-red-600 flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>{node.lastError}</span>
                        </p>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {node.sheetUrl ? (
                        <a
                          href={node.sheetUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Google Sheet দেখুন</span>
                        </a>
                      ) : null}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleTestNode(node.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                        <span>টেস্ট</span>
                      </button>
                      {!node.isPrimary ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handlePatchNode(node.id, { isPrimary: true })}
                          className="px-2.5 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer disabled:opacity-50"
                        >
                          প্রাইমারি করুন
                        </button>
                      ) : null}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handlePatchNode(node.id, { enabled: !node.enabled })}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                      >
                        <Power className="w-3.5 h-3.5" />
                        <span>{node.enabled ? 'বন্ধ' : 'চালু'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setDeleteTarget(node)}
                        aria-label="মুছুন"
                        className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {limit > 0 ? (
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center justify-between text-[11px] text-slate-600">
                        <span>
                          খালি আছে: <strong className="text-emerald-700">{formatGbOrMbBn(free)}</strong> /{' '}
                          {formatGbOrMbBn(limit)} ({toBnDigits(pct)}% ব্যবহৃত)
                        </span>
                        <span>আপলোডকৃত ছবি: {toBnDigits(node.uploadedPhotosCount || 0)} টি</span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            pct >= 85 ? 'bg-red-600' : pct >= 65 ? 'bg-amber-500' : 'bg-emerald-600'
                          }`}
                          style={{ width: `${Math.max(pct > 0 ? 2 : 0, pct)}%` }}
                        />
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Setup Wizard + Add Node Form */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              নতুন Google Drive অ্যাকাউন্ট সংযুক্ত করুন
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              যে কয়টি Google অ্যাকাউন্ট যুক্ত করবেন, প্রতিটিতে ১৫ GB করে স্বয়ংক্রিয়ভাবে ছবি রাখার ক্ষমতা বাড়বে।
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowGuide((v) => !v)}
            className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
          >
            {showGuide ? 'সেটআপ কোড লুকান' : 'সেটআপ কোড দেখুন'}
          </button>
        </div>

        {showGuide ? (
          <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-4 space-y-3">
            <div className="text-xs text-slate-800 space-y-1.5 leading-relaxed">
              <p className="font-bold text-blue-900">৩০ সেকেন্ডের সেটআপ নিয়ম (প্রতিটি Google অ্যাকাউন্টের জন্য):</p>
              <p>
                ১. আপনার যে Google অ্যাকাউন্টের ড্রাইভ ব্যবহার করতে চান, সেটি দিয়ে{' '}
                <a
                  href="https://script.google.com/home"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-bold text-blue-700 underline"
                >
                  script.google.com
                </a>{' '}
                খুলে <strong>New project</strong>-এ ক্লিক করুন।
              </p>
              <p>২. নিচের কোডটি কপি করে আগের সব লেখা মুছে পেস্ট করুন এবং Save (Ctrl+S) দিন।</p>
              <p>
                ৩. উপরে ডানে <strong>Deploy → New deployment → Type: Web app</strong> বেছে{' '}
                <strong>Execute as: Me</strong> এবং <strong>Who has access: Anyone</strong> দিয়ে Deploy করুন এবং প্রথমবার Drive ও Sheets পারমিশন Allow করুন।
              </p>
              <p>৪. পাওয়া <strong>Web app URL</strong>-টি নিচের ঘরে পেস্ট করে যুক্ত করুন।</p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] font-mono text-slate-600">
                অটো সিক্রেট কী: <strong>{draftSecret}</strong>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDraftSecret(generateRandomSecret())}
                  className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  নতুন সিক্রেট
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyScript()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
                >
                  {copiedScript ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedScript ? 'কপি হয়েছে' : 'Apps Script কপি করুন'}</span>
                </button>
              </div>
            </div>

            <pre className="max-h-48 overflow-auto rounded-lg bg-slate-900 text-slate-100 p-3 text-[11px] leading-relaxed select-all" dir="ltr">
              {scriptCode}
            </pre>
          </div>
        ) : null}

        <form onSubmit={handleAddNode} className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                অ্যাকাউন্টের নাম / পরিচিতি
              </label>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="যেমন: মূল ড্রাইভ #১ বা ছবি ড্রাইভ #২"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Apps Script Web App URL *
              </label>
              <input
                type="url"
                required
                dir="ltr"
                value={scriptUrl}
                onChange={(e) => setScriptUrl(e.target.value)}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={isPrimary || nodes.length === 0}
                disabled={nodes.length === 0}
                onChange={(e) => setIsPrimary(e.target.checked)}
                className="rounded border-slate-300 text-blue-700"
              />
              <span>এই অ্যাকাউন্টের Google Sheet-এ ফিডের পোস্ট, লাইক ও কমেন্ট রাখুন (প্রাইমারি)</span>
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Plus className="w-4 h-4" />
              )}
              <span>{submitting ? 'যাচাই ও সংযুক্ত হচ্ছে...' : 'যাচাই করে যুক্ত করুন'}</span>
            </button>
          </div>
          <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>
              সিক্রেট কী শুধুমাত্র সার্ভারের সাথে সংযোগে ব্যবহৃত হয় এবং কখনোই সাধারণ ভিজিটর বা সদস্যদের কাছে প্রকাশ করা হয় না।
            </span>
          </p>
        </form>
      </div>

      <ConfirmActionModal
        open={Boolean(deleteTarget)}
        title="ড্রাইভ অ্যাকাউন্ট সরিয়ে দিন"
        message={`আপনি কি "${deleteTarget?.label || ''}" অ্যাকাউন্টটি তালিকা থেকে সরাতে চান? এতে আপনার Google Drive-এর আসল ফাইল বা Sheet মুছবে না, কেবল সাইটের সংযোগ বিচ্ছিন্ন হবে।`}
        confirmLabel="হ্যাঁ, সরান"
        cancelLabel="বাতিল"
        tone="danger"
        busy={Boolean(busyId)}
        onConfirm={handleDeleteNode}
        onCancel={() => {
          if (!busyId) setDeleteTarget(null);
        }}
      />
    </div>
  );
}
