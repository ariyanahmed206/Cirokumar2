import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  KeyRound,
  Loader2,
  MessageCircle,
  RefreshCw,
  RotateCcw,
  Search,
  Square,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatBnDate, toBnDigits } from '../utils/bengali';
import { ConfirmActionModal } from './ConfirmActionModal';
import { MemberAvatar } from './MemberAvatar';

export interface PasswordResetRequestItem {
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
}

interface AdminPasswordResetPanelProps {
  onPendingCountChange?: (count: number) => void;
}

export function AdminPasswordResetPanel({ onPendingCountChange }: AdminPasswordResetPanelProps) {
  const { state, getAuthHeaders, adminResetAllMemberPasswords, showToast } = useStore();

  const [requests, setRequests] = useState<PasswordResetRequestItem[]>([]);
  const [customPasswordIds, setCustomPasswordIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [reqFilter, setReqFilter] = useState<'pending' | 'resolved' | 'all'>('pending');
  const [selectedReqIds, setSelectedReqIds] = useState<Set<string>>(new Set());

  const [memberQuery, setMemberQuery] = useState('');
  const [onlyCustomPassword, setOnlyCustomPassword] = useState(false);
  const [selectedMemberIds, setSelectedMemberIds] = useState<Set<string>>(new Set());

  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    tone: 'danger' | 'primary';
    action: () => Promise<void>;
  } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/admin/password-reset-requests', {
        credentials: 'include',
        headers: getAuthHeaders(),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'পাসওয়ার্ড রিসেট আবেদন লোড করা যায়নি');
      }
      const list = Array.isArray(data.requests)
        ? (data.requests as PasswordResetRequestItem[])
        : [];
      setRequests(list);
      const customSet = new Set<string>(
        Array.isArray(data.customPasswordMemberIds) ? data.customPasswordMemberIds : [],
      );
      setCustomPasswordIds(customSet);
      onPendingCountChange?.(list.filter((r) => r.status === 'pending').length);
    } catch (err: any) {
      setErrorMsg(err?.message || 'পাসওয়ার্ড রিসেট তালিকা লোড করতে সমস্যা হয়েছে');
    } finally {
      setLoading(false);
    }
  }, [getAuthHeaders, onPendingCountChange]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const membersById = useMemo(() => {
    const map = new Map<string, (typeof state.members)[number]>();
    for (const m of state.members) map.set(m.id, m);
    return map;
  }, [state.members]);

  const filteredRequests = useMemo(() => {
    if (reqFilter === 'all') return requests;
    return requests.filter((r) => r.status === reqFilter);
  }, [requests, reqFilter]);

  const filteredMembers = useMemo(() => {
    const q = memberQuery.trim().toLowerCase();
    return state.members.filter((m) => {
      if (onlyCustomPassword && !customPasswordIds.has(m.id)) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.memberNo.toLowerCase().includes(q) ||
        (m.phone || '').toLowerCase().includes(q) ||
        (m.email || '').toLowerCase().includes(q)
      );
    });
  }, [state.members, memberQuery, onlyCustomPassword, customPasswordIds]);

  const pendingCount = useMemo(
    () => requests.filter((r) => r.status === 'pending').length,
    [requests],
  );

  const toggleReqSelect = (id: string) => {
    setSelectedReqIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllFilteredReqs = () => {
    const ids = filteredRequests.map((r) => r.id);
    const allSelected = ids.length > 0 && ids.every((id) => selectedReqIds.has(id));
    if (allSelected) {
      setSelectedReqIds((prev) => {
        const next = new Set(prev);
        for (const id of ids) next.delete(id);
        return next;
      });
    } else {
      setSelectedReqIds((prev) => {
        const next = new Set(prev);
        for (const id of ids) next.add(id);
        return next;
      });
    }
  };

  const toggleMemberSelect = (id: string) => {
    setSelectedMemberIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllFilteredMembers = () => {
    const ids = filteredMembers.map((m) => m.id);
    const allSelected = ids.length > 0 && ids.every((id) => selectedMemberIds.has(id));
    if (allSelected) {
      setSelectedMemberIds((prev) => {
        const next = new Set(prev);
        for (const id of ids) next.delete(id);
        return next;
      });
    } else {
      setSelectedMemberIds((prev) => {
        const next = new Set(prev);
        for (const id of ids) next.add(id);
        return next;
      });
    }
  };

  const executeBulkReset = async (memberIds: string[], resolveRequestIds: string[] = []) => {
    setBusy(true);
    try {
      const res = await fetch('/api/admin/members/bulk-reset-passwords', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({ memberIds, resolveRequestIds }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        showToast(data?.error || 'পাসওয়ার্ড রিসেট করা যায়নি', 'error');
        return;
      }
      const affected = Number(data.affectedCount || memberIds.length || 0);
      showToast(
        affected > 0
          ? `${toBnDigits(affected)} জন সদস্যের পাসওয়ার্ড ডিফল্ট (১২৩৪) করা হয়েছে`
          : 'নির্বাচিত আবেদনগুলো সমাধানকৃত হিসেবে চিহ্নিত হয়েছে',
      );
      setSelectedReqIds(new Set());
      setSelectedMemberIds(new Set());
      await loadData();
    } catch {
      showToast('পাসওয়ার্ড রিসেট করতে সমস্যা হয়েছে', 'error');
    } finally {
      setBusy(false);
    }
  };

  const executeDeleteRequests = async (reqIds: string[]) => {
    setBusy(true);
    try {
      const res = await fetch('/api/admin/password-reset-requests/delete', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({ ids: reqIds }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        showToast(data?.error || 'আবেদন মুছে ফেলা যায়নি', 'error');
        return;
      }
      showToast(`${toBnDigits(Number(data.deleted || reqIds.length))} টি আবেদন মুছে ফেলা হয়েছে`);
      setSelectedReqIds(new Set());
      await loadData();
    } catch {
      showToast('আবেদন মুছে ফেলতে সমস্যা হয়েছে', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleBulkResetSelectedRequests = () => {
    const selected = requests.filter((r) => selectedReqIds.has(r.id));
    if (selected.length === 0) return;
    const memberIds = Array.from(
      new Set(selected.map((r) => r.memberId).filter((x): x is string => Boolean(x))),
    );
    const reqIds = selected.map((r) => r.id);
    setConfirmState({
      title: 'নির্বাচিত আবেদনগুলোর পাসওয়ার্ড রিসেট',
      message:
        memberIds.length > 0
          ? `${toBnDigits(memberIds.length)} জন সদস্যের পাসওয়ার্ড ডিফল্ট (১২৩৪) করে দেওয়া হবে এবং নির্বাচিত ${toBnDigits(reqIds.length)} টি আবেদন সমাধানকৃত হিসেবে চিহ্নিত হবে।`
          : `নির্বাচিত ${toBnDigits(reqIds.length)} টি আবেদনে কোনো নির্দিষ্ট সদস্য আইডি যুক্ত নেই — এগুলো সমাধানকৃত হিসেবে চিহ্নিত হবে।`,
      confirmLabel: 'হ্যাঁ, ডিফল্ট (১২৩৪) করুন',
      tone: 'primary',
      action: () => executeBulkReset(memberIds, reqIds),
    });
  };

  const handleBulkDeleteSelectedRequests = () => {
    const reqIds = Array.from(selectedReqIds);
    if (reqIds.length === 0) return;
    setConfirmState({
      title: 'নির্বাচিত আবেদন মুছে ফেলুন',
      message: `নির্বাচিত ${toBnDigits(reqIds.length)} টি পাসওয়ার্ড রিসেট আবেদন তালিকা থেকে স্থায়ীভাবে মুছে ফেলা হবে।`,
      confirmLabel: 'হ্যাঁ, মুছে ফেলুন',
      tone: 'danger',
      action: () => executeDeleteRequests(reqIds),
    });
  };

  const handleBulkResetSelectedMembers = () => {
    const memberIds = Array.from(selectedMemberIds);
    if (memberIds.length === 0) return;
    setConfirmState({
      title: 'নির্বাচিত সদস্যদের পাসওয়ার্ড ডিফল্ট করুন',
      message: `নির্বাচিত ${toBnDigits(memberIds.length)} জন সদস্যের পাসওয়ার্ড একসাথে ডিফল্ট (১২৩৪) করা হবে।`,
      confirmLabel: 'হ্যাঁ, ডিফল্ট (১২৩৪) করুন',
      tone: 'primary',
      action: () => executeBulkReset(memberIds, []),
    });
  };

  const handleResetAllMembers = () => {
    setConfirmState({
      title: 'সবার পাসওয়ার্ড ডিফল্ট (১২৩৪) করুন',
      message:
        'আপনি কি সকল সদস্যের পাসওয়ার্ড এক ক্লিকে ডিফল্ট (1234) করে দিতে চান? পুরোনো কাস্টম পাসওয়ার্ডগুলো মুছে যাবে এবং অপেক্ষমাণ সকল রিসেট আবেদন সমাধানকৃত হবে।',
      confirmLabel: 'হ্যাঁ, সবার পাসওয়ার্ড ১২৩৪ করুন',
      tone: 'danger',
      action: async () => {
        setBusy(true);
        try {
          const res = await adminResetAllMemberPasswords();
          if (!res.ok) {
            showToast(res.error || 'পাসওয়ার্ড রিসেট করা যায়নি', 'error');
            return;
          }
          showToast(
            res.resetCount && res.resetCount > 0
              ? `${toBnDigits(res.resetCount)} জন সদস্যের পাসওয়ার্ড ডিফল্ট (1234) করা হয়েছে`
              : 'সব সদস্যের পাসওয়ার্ড ইতিমধ্যেই ডিফল্ট (1234) অবস্থায় আছে',
          );
          await loadData();
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const allFilteredReqsSelected =
    filteredRequests.length > 0 && filteredRequests.every((r) => selectedReqIds.has(r.id));
  const allFilteredMembersSelected =
    filteredMembers.length > 0 && filteredMembers.every((m) => selectedMemberIds.has(m.id));

  return (
    <div className="space-y-6">
      {/* Top Action Header */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
            <KeyRound className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              পাসওয়ার্ড রিসেট সেন্টার
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
              লগইন পেজ ও লাইভ চ্যাট থেকে আসা পাসওয়ার্ড রিসেট আবেদন দেখুন এবং একসাথে নির্বাচিত বা সকল সদস্যের পাসওয়ার্ড ডিফল্ট (১২৩৪) করুন।
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={loading || busy}
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 disabled:opacity-60 cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>রিফ্রেশ</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleResetAllMembers}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg disabled:opacity-60 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>সবার পাসওয়ার্ড ডিফল্ট (১২৩৪) করুন</span>
          </button>
        </div>
      </div>

      {errorMsg ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs sm:text-sm text-red-700">
          {errorMsg}
        </div>
      ) : null}

      {/* Section A: Incoming Reset Requests from Login & Live Chat */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              পাসওয়ার্ড রিসেট আবেদন (লগইন ও লাইভ চ্যাট)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              অপেক্ষমাণ: <strong>{toBnDigits(pendingCount)} টি</strong> · মোট রেকর্ড:{' '}
              <strong>{toBnDigits(requests.length)} টি</strong>
            </p>
          </div>
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200">
            {(
              [
                { id: 'pending', label: 'অপেক্ষমাণ' },
                { id: 'resolved', label: 'সমাধানকৃত' },
                { id: 'all', label: 'সকল' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setReqFilter(opt.id);
                  setSelectedReqIds(new Set());
                }}
                className={`px-3 py-1 text-xs font-semibold rounded-md transition cursor-pointer ${
                  reqFilter === opt.id
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Bulk action toolbar for requests */}
        {filteredRequests.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 border border-slate-200 px-3 py-2.5">
            <button
              type="button"
              onClick={toggleAllFilteredReqs}
              className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 hover:text-slate-900 cursor-pointer"
            >
              {allFilteredReqsSelected ? (
                <CheckSquare className="w-4 h-4 text-blue-700" />
              ) : (
                <Square className="w-4 h-4 text-slate-400" />
              )}
              <span>সব সিলেক্ট ({toBnDigits(filteredRequests.length)})</span>
            </button>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy || selectedReqIds.size === 0}
                onClick={handleBulkResetSelectedRequests}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-45 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>
                  নির্বাচিতদের পাসওয়ার্ড ডিফল্ট (১২৩৪) করুন
                  {selectedReqIds.size > 0 ? ` (${toBnDigits(selectedReqIds.size)})` : ''}
                </span>
              </button>
              <button
                type="button"
                disabled={busy || selectedReqIds.size === 0}
                onClick={handleBulkDeleteSelectedRequests}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold disabled:opacity-45 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>নির্বাচিত আবেদন মুছুন</span>
              </button>
            </div>
          </div>
        ) : null}

        {loading ? (
          <div className="py-8 flex items-center justify-center gap-2 text-sm text-slate-500">
            <Loader2 className="w-5 h-5 animate-spin text-blue-700" />
            <span>আবেদন লোড হচ্ছে...</span>
          </div>
        ) : filteredRequests.length === 0 ? (
          <div className="py-8 text-center text-sm text-slate-500 rounded-lg border border-dashed border-slate-200 bg-slate-50/50">
            এই ফিল্টারে কোনো পাসওয়ার্ড রিসেট আবেদন নেই।
          </div>
        ) : (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
            {filteredRequests.map((item) => {
              const checked = selectedReqIds.has(item.id);
              const linkedMember = item.memberId ? membersById.get(item.memberId) : undefined;
              return (
                <div
                  key={item.id}
                  className={`p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition ${
                    checked ? 'bg-blue-50/50' : 'bg-white'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleReqSelect(item.id)}
                      aria-label={`${item.name || 'সদস্য'} নির্বাচন`}
                      className="mt-1 w-4 h-4 accent-blue-700 shrink-0 cursor-pointer"
                    />
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">
                          {linkedMember?.name || item.name || 'অজ্ঞাত সদস্য'}
                        </span>
                        {linkedMember?.memberNo || item.memberNo ? (
                          <span className="text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded tabular-nums">
                            {linkedMember?.memberNo || item.memberNo}
                          </span>
                        ) : null}
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded border ${
                            item.source === 'live_chat'
                              ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                              : 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {item.source === 'live_chat' ? (
                            <MessageCircle className="w-3 h-3" />
                          ) : (
                            <UserCheck className="w-3 h-3" />
                          )}
                          <span>{item.source === 'live_chat' ? 'লাইভ চ্যাট' : 'লগইন পেজ'}</span>
                        </span>
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${
                            item.status === 'pending'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          }`}
                        >
                          {item.status === 'pending' ? 'অপেক্ষমাণ' : 'সমাধানকৃত'}
                        </span>
                      </div>
                      {item.note ? (
                        <p className="text-xs text-slate-700 leading-relaxed break-words">
                          {item.note}
                        </p>
                      ) : null}
                      <p className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                        {item.email ? <span>ইমেইল: {item.email}</span> : null}
                        <span>সময়: {formatBnDate(item.createdAt.slice(0, 10))}</span>
                        {item.resolvedAt ? (
                          <span>সমাধান: {formatBnDate(item.resolvedAt.slice(0, 10))}</span>
                        ) : null}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 pl-7 sm:pl-0">
                    {item.status === 'pending' ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          const targetMids = item.memberId ? [item.memberId] : [];
                          setConfirmState({
                            title: 'পাসওয়ার্ড ডিফল্ট (১২৩৪) করুন',
                            message: item.memberId
                              ? `${linkedMember?.name || item.name || 'এই সদস্য'} এর পাসওয়ার্ড ডিফল্ট (১২৩৪) করে আবেদনটি সমাধানকৃত হিসেবে চিহ্নিত করবেন?`
                              : 'এই আবেদনের সাথে নির্দিষ্ট সদস্য আইডি যুক্ত নেই — শুধু সমাধানকৃত হিসেবে চিহ্নিত করবেন?',
                            confirmLabel: 'হ্যাঁ, সম্পন্ন করুন',
                            tone: 'primary',
                            action: () => executeBulkReset(targetMids, [item.id]),
                          });
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>ডিফল্ট (১২৩৪)</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        setConfirmState({
                          title: 'আবেদন মুছে ফেলুন',
                          message: 'এই পাসওয়ার্ড রিসেট আবেদনটি মুছে ফেলতে নিশ্চিত?',
                          confirmLabel: 'হ্যাঁ, মুছুন',
                          tone: 'danger',
                          action: () => executeDeleteRequests([item.id]),
                        })
                      }
                      aria-label="মুছুন"
                      className="p-1.5 rounded-md border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Section B: Member Directory Password Reset (Moved from Members tab) */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              সদস্য তালিকা থেকে পাসওয়ার্ড রিসেট
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              কাস্টম পাসওয়ার্ড সেট করা আছে: <strong>{toBnDigits(customPasswordIds.size)} জন</strong>
              {' · '}বাকি সবার পাসওয়ার্ড ডিফল্ট (১২৩৪)।
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={onlyCustomPassword}
              onChange={(e) => {
                setOnlyCustomPassword(e.target.checked);
                setSelectedMemberIds(new Set());
              }}
              className="w-4 h-4 accent-blue-700"
            />
            <span>শুধু কাস্টম পাসওয়ার্ডধারী দেখান</span>
          </label>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={memberQuery}
              onChange={(e) => setMemberQuery(e.target.value)}
              placeholder="নাম, সদস্য নম্বর, ফোন বা ইমেইল দিয়ে খুঁজুন..."
              className="w-full pl-9 pr-3 py-2 min-h-[40px] text-xs sm:text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={toggleAllFilteredMembers}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer shrink-0"
          >
            {allFilteredMembersSelected ? (
              <CheckSquare className="w-4 h-4 text-blue-700" />
            ) : (
              <Square className="w-4 h-4 text-slate-400" />
            )}
            <span>সব সিলেক্ট ({toBnDigits(filteredMembers.length)})</span>
          </button>
          <button
            type="button"
            disabled={busy || selectedMemberIds.size === 0}
            onClick={handleBulkResetSelectedMembers}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-45 cursor-pointer shrink-0"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>
              নির্বাচিতদের ডিফল্ট (১২৩৪) করুন
              {selectedMemberIds.size > 0 ? ` (${toBnDigits(selectedMemberIds.size)})` : ''}
            </span>
          </button>
        </div>

        <div className="max-h-[460px] overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
          {filteredMembers.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500">কোনো সদস্য পাওয়া যায়নি।</div>
          ) : (
            filteredMembers.slice(0, 200).map((m) => {
              const checked = selectedMemberIds.has(m.id);
              const hasCustom = customPasswordIds.has(m.id);
              return (
                <div
                  key={m.id}
                  className={`px-3.5 py-2.5 flex items-center justify-between gap-3 ${
                    checked ? 'bg-blue-50/50' : 'bg-white hover:bg-slate-50/70'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleMemberSelect(m.id)}
                      aria-label={`${m.name} নির্বাচন`}
                      className="w-4 h-4 accent-blue-700 shrink-0 cursor-pointer"
                    />
                    <MemberAvatar
                      src={m.photoUrl}
                      photoVisible={m.photoVisible}
                      alt={m.name}
                      className="w-8 h-8 rounded-full border border-slate-200 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                          {m.name}
                        </span>
                        <span className="text-[11px] font-medium text-blue-700 tabular-nums">
                          {m.memberNo}
                        </span>
                        {hasCustom ? (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                            কাস্টম পাসওয়ার্ড
                          </span>
                        ) : (
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                            ডিফল্ট (১২৩৪)
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 truncate">
                        {[m.phone, m.email].filter(Boolean).join(' · ') || 'ফোন/ইমেইল নেই'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      setConfirmState({
                        title: 'পাসওয়ার্ড ডিফল্ট (১২৩৪) করুন',
                        message: `${m.name} (${m.memberNo}) এর পাসওয়ার্ড ডিফল্ট (১২৩৪) করে দিতে নিশ্চিত?`,
                        confirmLabel: 'হ্যাঁ, ডিফল্ট করুন',
                        tone: 'primary',
                        action: () => executeBulkReset([m.id], []),
                      })
                    }
                    className="shrink-0 px-2.5 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 cursor-pointer disabled:opacity-50"
                  >
                    ডিফল্ট (১২৩৪)
                  </button>
                </div>
              );
            })
          )}
        </div>
        {filteredMembers.length > 200 ? (
          <p className="text-[11px] text-slate-500">
            প্রথম ২০০ জন দেখানো হচ্ছে — নির্দিষ্ট কাউকে পেতে উপরের সার্চ বক্স ব্যবহার করুন অথবা &ldquo;সব সিলেক্ট&rdquo; চাপলে সব {toBnDigits(filteredMembers.length)} জন নির্বাচিত হবে।
          </p>
        ) : null}
      </div>

      <ConfirmActionModal
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        message={confirmState?.message || ''}
        confirmLabel={confirmState?.confirmLabel || 'নিশ্চিত করুন'}
        cancelLabel="বাতিল"
        busyLabel="সম্পন্ন হচ্ছে..."
        tone={confirmState?.tone || 'primary'}
        busy={busy}
        onConfirm={async () => {
          if (!confirmState) return;
          const act = confirmState.action;
          setConfirmState(null);
          await act();
        }}
        onCancel={() => {
          if (!busy) setConfirmState(null);
        }}
      />
    </div>
  );
}
