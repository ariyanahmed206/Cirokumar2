import { useState } from 'react';
import { Check, RefreshCw, Trash2, Undo2, UserCheck, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { MemberEditProposal, MemberEditRequest, MemberEditStatus } from '../types';
import { ResilientImage } from './ResilientImage';
import { toBnDigits } from '../utils/bengali';
import { MemberAvatar } from './MemberAvatar';
import { ConfirmActionModal } from './ConfirmActionModal';

const FIELD_LABELS: { key: keyof MemberEditProposal; label: string }[] = [
  { key: 'name', label: 'নাম' },
  { key: 'age', label: 'বয়স' },
  { key: 'profession', label: 'পেশা' },
  { key: 'area', label: 'এলাকা' },
  { key: 'bloodGroup', label: 'রক্তের গ্রুপ' },
  { key: 'education', label: 'শিক্ষাগত যোগ্যতা' },
  { key: 'phone', label: 'ফোন নম্বর' },
  { key: 'email', label: 'ইমেইল' },
  { key: 'hobbies', label: 'শখ' },
  { key: 'about', label: 'আমার সম্পর্কে' },
  { key: 'photoVisible', label: 'ছবি প্রদর্শন' },
];

function formatFieldVal(key: keyof MemberEditProposal, val: unknown): string {
  if (val === undefined || val === null || val === '') return 'নেই';
  if (key === 'age') return `${toBnDigits(Number(val))} বছর`;
  if (key === 'photoVisible') return val ? 'দৃশ্যমান' : 'লুকানো';
  return String(val);
}

function formatDateTimeBn(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString('bn-BD', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function isRevertedNote(note?: string | null): boolean {
  return Boolean(note && note.includes('পূর্বাবস্থায়'));
}

type PendingConfirmState =
  | { mode: 'single'; req: MemberEditRequest; action: 'approve' | 'reject' | 'revert' }
  | { mode: 'bulk_approve' | 'bulk_delete'; ids: string[] }
  | null;

export function AdminMemberEditsPanel() {
  const {
    memberEditRequests,
    refreshMemberEditRequests,
    approveMemberEditRequest,
    rejectMemberEditRequest,
    revertMemberEditRequest,
    bulkApproveMemberEditRequests,
    bulkDeleteMemberEditRequests,
    showToast,
  } = useStore();

  const [filter, setFilter] = useState<'all' | MemberEditStatus>('all');
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmState>(null);

  const counts = {
    pending: memberEditRequests.filter((r) => r.status === 'pending').length,
    approved: memberEditRequests.filter((r) => r.status === 'approved').length,
    rejected: memberEditRequests.filter((r) => r.status === 'rejected').length,
  };

  const filtered = memberEditRequests.filter((r) =>
    filter === 'all' ? true : r.status === filter,
  );

  const filteredIds = filtered.map((r) => r.id);
  const allFilteredSelected =
    filteredIds.length > 0 && filteredIds.every((id) => selectedIds.has(id));
  const selectedPendingIds = filtered
    .filter((r) => selectedIds.has(r.id) && r.status === 'pending')
    .map((r) => r.id);
  const selectedVisibleIds = filteredIds.filter((id) => selectedIds.has(id));

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredIds));
    }
  };

  const handleFilterChange = (nextFilter: 'all' | MemberEditStatus) => {
    setFilter(nextFilter);
    setSelectedIds(new Set());
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshMemberEditRequests();
      setSelectedIds(new Set());
    } finally {
      setRefreshing(false);
    }
  };

  const handleApprove = async (req: MemberEditRequest) => {
    setBusyId(req.id);
    try {
      const res = await approveMemberEditRequest(req.id, reviewNotes[req.id]?.trim() || undefined);
      if (!res.ok) {
        showToast(res.error || 'অ্যাপ্রুভ করা যায়নি', 'error');
        return;
      }
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(req.id);
        return next;
      });
      showToast(`'${req.memberName}'-এর সংশোধন অনুমোদিত হয়েছে`);
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (req: MemberEditRequest) => {
    setBusyId(req.id);
    try {
      const res = await rejectMemberEditRequest(req.id, reviewNotes[req.id]?.trim() || undefined);
      if (!res.ok) {
        showToast(res.error || 'রিজেক্ট করা যায়নি', 'error');
        return;
      }
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(req.id);
        return next;
      });
      showToast(`'${req.memberName}'-এর সংশোধন আবেদন রিজেক্ট করা হয়েছে — পূর্বের তথ্যই বহাল রয়েছে`, 'info');
    } finally {
      setBusyId(null);
    }
  };

  const handleRevert = async (req: MemberEditRequest) => {
    setBusyId(req.id);
    try {
      const res = await revertMemberEditRequest(req.id, reviewNotes[req.id]?.trim() || undefined);
      if (!res.ok) {
        showToast(res.error || 'পূর্বাবস্থায় ফেরানো যায়নি', 'error');
        return;
      }
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(req.id);
        return next;
      });
      showToast(`'${req.memberName}'-এর তথ্য পূর্বাবস্থায় ফিরিয়ে নেওয়া হয়েছে`);
    } finally {
      setBusyId(null);
    }
  };

  const handleBulkApprove = async (ids: string[]) => {
    if (ids.length === 0) return;
    setBulkBusy(true);
    try {
      const res = await bulkApproveMemberEditRequests(ids);
      if (!res.ok) {
        showToast(res.error || 'একসাথে অনুমোদন করা যায়নি', 'error');
        return;
      }
      setSelectedIds(new Set());
      const approved = res.approved ?? ids.length;
      const skipped = res.skipped ?? 0;
      showToast(
        skipped > 0
          ? `${toBnDigits(approved)} টি সংশোধন অনুমোদিত হয়েছে (${toBnDigits(skipped)} টি বাদ পড়েছে)`
          : `${toBnDigits(approved)} টি সংশোধন একসাথে অনুমোদিত হয়েছে`,
      );
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkDelete = async (ids: string[]) => {
    if (ids.length === 0) return;
    setBulkBusy(true);
    try {
      const res = await bulkDeleteMemberEditRequests(ids);
      if (!res.ok) {
        showToast(res.error || 'একসাথে ডিলিট করা যায়নি', 'error');
        return;
      }
      setSelectedIds(new Set());
      const deleted = res.deleted ?? ids.length;
      showToast(`${toBnDigits(deleted)} টি সংশোধন রেকর্ড মুছে ফেলা হয়েছে`);
    } finally {
      setBulkBusy(false);
    }
  };

  const confirmTitle = !pendingConfirm
    ? ''
    : pendingConfirm.mode === 'bulk_approve'
      ? 'নির্বাচিত সংশোধন অনুমোদন করুন'
      : pendingConfirm.mode === 'bulk_delete'
        ? 'নির্বাচিত রেকর্ড মুছে ফেলুন'
        : pendingConfirm.mode === 'single' && pendingConfirm.action === 'revert'
          ? 'তথ্য পূর্বাবস্থায় ফিরুন'
          : pendingConfirm.mode === 'single' && pendingConfirm.action === 'reject'
            ? 'সংশোধন আবেদন বাতিল করুন'
            : 'সদস্যের সংশোধন অনুমোদন করুন';

  const confirmMessage = !pendingConfirm
    ? ''
    : pendingConfirm.mode === 'bulk_approve'
      ? `আপনি কি নির্বাচিত ${toBnDigits(pendingConfirm.ids.length)} টি অপেক্ষমাণ সংশোধন আবেদন একসাথে অনুমোদন করে প্রোফাইলে সেভ করতে চান?`
      : pendingConfirm.mode === 'bulk_delete'
        ? `আপনি কি নির্বাচিত ${toBnDigits(pendingConfirm.ids.length)} টি সংশোধন রেকর্ড স্থায়ীভাবে মুছে ফেলতে চান? (সদস্যদের মূল প্রোফাইল তথ্য অক্ষত থাকবে।)`
        : pendingConfirm.mode === 'single'
          ? pendingConfirm.action === 'revert'
            ? `আপনি কি '${pendingConfirm.req.memberName}'-এর এই পরিবর্তনটি বাতিল করে পূর্বের তথ্য ও ছবি ফিরিয়ে আনতে চান?`
            : pendingConfirm.action === 'reject'
              ? `আপনি কি '${pendingConfirm.req.memberName}'-এর সংশোধন আবেদনটি রিজেক্ট করতে চান?`
              : `আপনি কি '${pendingConfirm.req.memberName}'-এর প্রস্তাবিত তথ্য প্রোফাইলে সেভ ও অনুমোদন করতে চান?`
          : '';

  const confirmTone =
    pendingConfirm?.mode === 'bulk_delete' ||
    (pendingConfirm?.mode === 'single' &&
      (pendingConfirm.action === 'reject' || pendingConfirm.action === 'revert'))
      ? 'danger'
      : 'primary';

  const confirmBusyLabel = !pendingConfirm
    ? 'অপেক্ষা করুন...'
    : pendingConfirm.mode === 'bulk_delete'
      ? 'মুছে ফেলা হচ্ছে...'
      : pendingConfirm.mode === 'bulk_approve'
        ? 'অনুমোদন হচ্ছে...'
        : pendingConfirm.mode === 'single' && pendingConfirm.action === 'revert'
          ? 'পূর্বাবস্থায় ফেরানো হচ্ছে...'
          : pendingConfirm.mode === 'single' && pendingConfirm.action === 'reject'
            ? 'বাতিল হচ্ছে...'
            : 'সেভ হচ্ছে...';

  const confirmBusy = Boolean(
    pendingConfirm &&
      (pendingConfirm.mode === 'single' ? busyId === pendingConfirm.req.id : bulkBusy),
  );

  const filterTabs: Array<{ id: 'all' | MemberEditStatus; label: string }> = [
    { id: 'all', label: `সকল (${toBnDigits(memberEditRequests.length)})` },
    { id: 'approved', label: `কার্যকর (${toBnDigits(counts.approved)})` },
    { id: 'rejected', label: `ফেরত / বাতিল (${toBnDigits(counts.rejected)})` },
    ...(counts.pending > 0
      ? [{ id: 'pending' as const, label: `অপেক্ষমাণ (${toBnDigits(counts.pending)})` }]
      : []),
  ];

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">সদস্য তথ্য ও ছবি সংশোধন ইতিহাস</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            সদস্যরা তথ্য বা ছবি পরিবর্তন করলে তা স্বয়ংক্রিয়ভাবে আপডেট হয়ে যায়। এখানে সব পরিবর্তন দেখা যাবে — প্রয়োজনে &lsquo;পূর্বাবস্থায় ফিরুন&rsquo; বাটনে ক্লিক করে আগের তথ্য ফিরিয়ে নিতে পারবেন।
          </p>
        </div>
        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing || bulkBusy}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span>রিফ্রেশ</span>
        </button>
      </div>

      {/* Filter buttons */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        {filterTabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => handleFilterChange(item.id)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
              filter === item.id
                ? 'bg-blue-700 text-white border-blue-700'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Select-all & Bulk action toolbar */}
      {filtered.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={allFilteredSelected}
              onChange={toggleSelectAllFiltered}
              disabled={bulkBusy}
              className="w-4 h-4 rounded border-slate-300 accent-blue-700 cursor-pointer"
            />
            <span>
              সব সিলেক্ট করুন ({toBnDigits(selectedVisibleIds.length)} / {toBnDigits(filtered.length)})
            </span>
          </label>

          {selectedVisibleIds.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              {selectedPendingIds.length > 0 ? (
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() =>
                    setPendingConfirm({ mode: 'bulk_approve', ids: selectedPendingIds })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>
                    নির্বাচিত অনুমোদন করুন ({toBnDigits(selectedPendingIds.length)})
                  </span>
                </button>
              ) : null}
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() =>
                  setPendingConfirm({ mode: 'bulk_delete', ids: selectedVisibleIds })
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-60 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  নির্বাচিত মুছুন ({toBnDigits(selectedVisibleIds.length)})
                </span>
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => setSelectedIds(new Set())}
                className="px-2.5 py-1.5 min-h-[34px] text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                বাতিল
              </button>
            </div>
          ) : (
            <span className="text-[11px] text-slate-500">
              একাধিক রেকর্ড মুছতে বামপাশের বক্সে টিক দিন
            </span>
          )}
        </div>
      ) : null}

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-10 text-center space-y-2">
          <UserCheck className="w-8 h-8 text-slate-400 mx-auto" />
          <p className="text-sm font-medium text-slate-700">
            এই তালিকায় কোনো তথ্য সংশোধন রেকর্ড পাওয়া যায়নি
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((req) => {
            const changedFields = FIELD_LABELS.filter(
              ({ key }) => req.proposedData[key] !== undefined,
            );
            const hasPhotoChange = req.proposedData.photoUrl !== undefined;
            const isSelected = selectedIds.has(req.id);
            const isAuto = req.reviewedBy === 'auto';
            const reverted = req.status === 'rejected' && isRevertedNote(req.reviewNote);

            return (
              <div
                key={req.id}
                className={`rounded-xl border p-4 sm:p-5 space-y-4 transition-colors ${
                  isSelected
                    ? 'border-blue-400 bg-blue-50/35'
                    : 'border-slate-200 bg-slate-50/50'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      disabled={bulkBusy}
                      aria-label={`${req.memberName}-এর রেকর্ড সিলেক্ট করুন`}
                      onChange={() => toggleSelectOne(req.id)}
                      className="mt-1 w-4 h-4 rounded border-slate-300 accent-blue-700 shrink-0 cursor-pointer"
                    />
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm sm:text-base font-bold text-slate-900">
                          {req.memberName}
                        </h3>
                        <span className="text-xs font-semibold text-blue-700 tabular-nums">
                          {req.memberNo}
                        </span>
                        <span
                          className={`px-2 py-0.5 text-[11px] font-semibold rounded ${
                            req.status === 'pending'
                              ? 'bg-amber-100 text-amber-800'
                              : req.status === 'approved'
                                ? 'bg-emerald-100 text-emerald-800'
                                : reverted
                                  ? 'bg-slate-200 text-slate-800'
                                  : 'bg-red-100 text-red-700'
                          }`}
                        >
                          {req.status === 'pending'
                            ? 'অপেক্ষমাণ'
                            : req.status === 'approved'
                              ? isAuto
                                ? 'স্বয়ংক্রিয় আপডেট'
                                : 'অনুমোদিত'
                              : reverted
                                ? 'পূর্বাবস্থায় ফেরত'
                                : 'বাতিলকৃত'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 tabular-nums">
                        পরিবর্তনের সময়: {formatDateTimeBn(req.createdAt)}
                        {req.reviewedAt && !isAuto
                          ? ` · একশন: ${formatDateTimeBn(req.reviewedAt)} (${req.reviewedBy || 'admin'})`
                          : ''}
                      </p>
                      {req.reason ? (
                        <p className="text-xs text-slate-700 pt-1">
                          <span className="font-semibold">মন্তব্য:</span> {req.reason}
                        </p>
                      ) : null}
                      {req.reviewNote && !isAuto ? (
                        <p className="text-xs text-slate-600">
                          <span className="font-semibold">এডমিন নোট:</span> {req.reviewNote}
                        </p>
                      ) : null}
                    </div>
                  </div>
                </div>

                {/* Photo comparison */}
                {hasPhotoChange ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-white p-3.5">
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-semibold text-slate-500">পূর্বের ছবি</p>
                      <div className="flex items-center gap-3">
                        <MemberAvatar
                          src={req.beforeData.photoUrl}
                          photoVisible={Boolean(req.beforeData.photoUrl)}
                          alt="পূর্বের ছবি"
                          className="w-16 h-16 rounded-full border border-slate-200 bg-white shrink-0"
                        />
                        <span className="text-xs text-slate-600">
                          {req.beforeData.photoUrl ? 'পুরনো ছবি' : 'কোনো ছবি ছিল না'}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <p className="text-[11px] font-semibold text-blue-700">নতুন ছবি</p>
                      <div className="flex items-center gap-3">
                        {req.proposedData.photoUrl ? (
                          <ResilientImage
                            src={req.proposedData.photoUrl}
                            alt="নতুন ছবি"
                            className="w-16 h-16 rounded-full object-cover border-2 border-blue-500"
                          />
                        ) : (
                          <div className="w-16 h-16 rounded-full bg-red-50 text-red-600 font-bold text-xs flex items-center justify-center border border-red-200 text-center px-1">
                            ছবি সরানো হয়েছে
                          </div>
                        )}
                        <span className="text-xs font-medium text-slate-800">
                          {req.proposedData.photoUrl ? 'নতুন আপলোডকৃত ছবি' : 'প্রোফাইল ছবি মুছে ফেলা হয়েছে'}
                        </span>
                      </div>
                    </div>
                  </div>
                ) : null}

                {/* Field diff table */}
                {changedFields.length > 0 ? (
                  <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                    <table className="w-full text-xs sm:text-sm text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                          <th className="py-2 px-3 font-medium w-32">তথ্য</th>
                          <th className="py-2 px-3 font-medium">পূর্বের তথ্য</th>
                          <th className="py-2 px-3 font-medium text-blue-700">সংশোধিত তথ্য</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {changedFields.map(({ key, label }) => (
                          <tr key={key}>
                            <td className="py-2.5 px-3 font-medium text-slate-700 align-top">
                              {label}
                            </td>
                            <td className="py-2.5 px-3 text-slate-500 align-top whitespace-pre-line">
                              {formatFieldVal(key, req.beforeData[key])}
                            </td>
                            <td className="py-2.5 px-3 font-semibold text-slate-900 bg-blue-50/40 align-top whitespace-pre-line">
                              {formatFieldVal(key, req.proposedData[key])}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}

                {req.status === 'approved' ? (
                  <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <input
                      type="text"
                      value={reviewNotes[req.id] || ''}
                      onChange={(e) =>
                        setReviewNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                      }
                      placeholder="পূর্বাবস্থায় ফেরানোর কারণ (ঐচ্ছিক)"
                      className="flex-1 px-3 py-2 min-h-[38px] text-xs bg-white border border-slate-300 rounded-lg"
                    />
                    <button
                      type="button"
                      disabled={busyId === req.id || bulkBusy}
                      onClick={() => setPendingConfirm({ mode: 'single', req, action: 'revert' })}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 disabled:opacity-60 cursor-pointer shrink-0"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                      <span>{busyId === req.id ? 'ফেরানো হচ্ছে...' : 'পূর্বাবস্থায় ফিরুন'}</span>
                    </button>
                  </div>
                ) : req.status === 'pending' ? (
                  <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <input
                      type="text"
                      value={reviewNotes[req.id] || ''}
                      onChange={(e) =>
                        setReviewNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                      }
                      placeholder="মন্তব্য (ঐচ্ছিক)"
                      className="flex-1 px-3 py-2 min-h-[38px] text-xs bg-white border border-slate-300 rounded-lg"
                    />
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busyId === req.id || bulkBusy}
                        onClick={() => setPendingConfirm({ mode: 'single', req, action: 'reject' })}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 disabled:opacity-60 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>{busyId === req.id ? 'অপেক্ষা করুন...' : 'রিজেক্ট করুন'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === req.id || bulkBusy}
                        onClick={() => setPendingConfirm({ mode: 'single', req, action: 'approve' })}
                        className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[38px] text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{busyId === req.id ? 'সেভ হচ্ছে...' : 'অ্যাপ্রুভ করুন'}</span>
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      <ConfirmActionModal
        open={pendingConfirm !== null}
        title={confirmTitle}
        message={confirmMessage}
        tone={confirmTone}
        busyLabel={confirmBusyLabel}
        busy={confirmBusy}
        onCancel={() => {
          if (!confirmBusy) setPendingConfirm(null);
        }}
        onConfirm={async () => {
          if (!pendingConfirm) return;
          if (pendingConfirm.mode === 'single') {
            if (pendingConfirm.action === 'approve') {
              await handleApprove(pendingConfirm.req);
            } else if (pendingConfirm.action === 'revert') {
              await handleRevert(pendingConfirm.req);
            } else {
              await handleReject(pendingConfirm.req);
            }
          } else if (pendingConfirm.mode === 'bulk_approve') {
            await handleBulkApprove(pendingConfirm.ids);
          } else {
            await handleBulkDelete(pendingConfirm.ids);
          }
          setPendingConfirm(null);
        }}
      />
    </div>
  );
}
