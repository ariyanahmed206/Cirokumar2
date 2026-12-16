import { useState } from 'react';
import { Check, RefreshCw, UserCheck, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { MemberEditProposal, MemberEditRequest, MemberEditStatus } from '../types';
import { ResilientImage } from './ResilientImage';
import { getInitials, toBnDigits } from '../utils/bengali';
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

export function AdminMemberEditsPanel() {
  const {
    memberEditRequests,
    refreshMemberEditRequests,
    approveMemberEditRequest,
    rejectMemberEditRequest,
    showToast,
  } = useStore();

  const [filter, setFilter] = useState<'all' | MemberEditStatus>('pending');
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [pendingConfirm, setPendingConfirm] = useState<{
    req: MemberEditRequest;
    action: 'approve' | 'reject';
  } | null>(null);

  const counts = {
    pending: memberEditRequests.filter((r) => r.status === 'pending').length,
    approved: memberEditRequests.filter((r) => r.status === 'approved').length,
    rejected: memberEditRequests.filter((r) => r.status === 'rejected').length,
  };

  const filtered = memberEditRequests.filter((r) =>
    filter === 'all' ? true : r.status === filter,
  );

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshMemberEditRequests();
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
      showToast(`'${req.memberName}'-এর সংশোধন আবেদন রিজেক্ট করা হয়েছে — পূর্বের তথ্যই বহাল রয়েছে`, 'info');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">সদস্য তথ্য ও ছবি সংশোধন আবেদন</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            সদস্যরা নিজেরা তথ্য বা ছবি পরিবর্তন করলে এখানে দেখা যাবে — আপনি অ্যাপ্রুভ করলে তবেই প্রোফাইলে আপডেট হবে।
          </p>
        </div>
        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span>রিফ্রেশ</span>
        </button>
      </div>

      {/* Filter buttons */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        {(
          [
            { id: 'pending', label: `অপেক্ষমাণ (${toBnDigits(counts.pending)})` },
            { id: 'approved', label: `অনুমোদিত (${toBnDigits(counts.approved)})` },
            { id: 'rejected', label: `বাতিলকৃত (${toBnDigits(counts.rejected)})` },
            { id: 'all', label: `সকল (${toBnDigits(memberEditRequests.length)})` },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setFilter(item.id)}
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

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-10 text-center space-y-2">
          <UserCheck className="w-8 h-8 text-slate-400 mx-auto" />
          <p className="text-sm font-medium text-slate-700">
            {filter === 'pending'
              ? 'কোনো অপেক্ষমাণ সংশোধন আবেদন নেই'
              : 'এই তালিকায় কোনো আবেদন পাওয়া যায়নি'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((req) => {
            const changedFields = FIELD_LABELS.filter(
              ({ key }) => req.proposedData[key] !== undefined,
            );
            const hasPhotoChange = req.proposedData.photoUrl !== undefined;

            return (
              <div
                key={req.id}
                className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 sm:p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-0.5">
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
                              : 'bg-red-100 text-red-700'
                        }`}
                      >
                        {req.status === 'pending'
                          ? 'অপেক্ষমাণ'
                          : req.status === 'approved'
                            ? 'অনুমোদিত'
                            : 'বাতিলকৃত'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 tabular-nums">
                      আবেদনের সময়: {formatDateTimeBn(req.createdAt)}
                      {req.reviewedAt
                        ? ` · পর্যালোচনা: ${formatDateTimeBn(req.reviewedAt)} (${req.reviewedBy || 'admin'})`
                        : ''}
                    </p>
                    {req.reason ? (
                      <p className="text-xs text-slate-700 pt-1">
                        <span className="font-semibold">সদস্যের মন্তব্য:</span> {req.reason}
                      </p>
                    ) : null}
                    {req.reviewNote ? (
                      <p className="text-xs text-slate-600">
                        <span className="font-semibold">এডমিন নোট:</span> {req.reviewNote}
                      </p>
                    ) : null}
                  </div>
                </div>

                {/* Photo comparison */}
                {hasPhotoChange ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-white p-3.5">
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-semibold text-slate-500">পূর্বের ছবি</p>
                      <div className="flex items-center gap-3">
                        {req.beforeData.photoUrl ? (
                          <ResilientImage
                            src={req.beforeData.photoUrl}
                            alt="পূর্বের ছবি"
                            className="w-16 h-16 rounded-full object-cover border border-slate-200"
                          />
                        ) : (
                          <div className="w-16 h-16 rounded-full bg-slate-100 text-slate-500 font-bold text-lg flex items-center justify-center">
                            {getInitials(req.memberName)}
                          </div>
                        )}
                        <span className="text-xs text-slate-600">
                          {req.beforeData.photoUrl ? 'পুরনো ছবি' : 'কোনো ছবি ছিল না'}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <p className="text-[11px] font-semibold text-blue-700">নতুন প্রস্তাবিত ছবি</p>
                      <div className="flex items-center gap-3">
                        {req.proposedData.photoUrl ? (
                          <ResilientImage
                            src={req.proposedData.photoUrl}
                            alt="নতুন ছবি"
                            className="w-16 h-16 rounded-full object-cover border-2 border-blue-500"
                          />
                        ) : (
                          <div className="w-16 h-16 rounded-full bg-red-50 text-red-600 font-bold text-xs flex items-center justify-center border border-red-200 text-center px-1">
                            ছবি সরানো হবে
                          </div>
                        )}
                        <span className="text-xs font-medium text-slate-800">
                          {req.proposedData.photoUrl ? 'নতুন আপলোডকৃত ছবি' : 'প্রোফাইল ছবি মুছে ফেলা হবে'}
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

                {req.status === 'pending' ? (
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
                        disabled={busyId === req.id}
                        onClick={() => setPendingConfirm({ req, action: 'reject' })}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 disabled:opacity-60 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>{busyId === req.id ? 'অপেক্ষা করুন...' : 'রিজেক্ট করুন'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => setPendingConfirm({ req, action: 'approve' })}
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
        title={
          pendingConfirm?.action === 'reject'
            ? 'সংশোধন আবেদন বাতিল করুন'
            : 'সদস্যের সংশোধন অনুমোদন করুন'
        }
        message={
          pendingConfirm
            ? pendingConfirm.action === 'reject'
              ? `আপনি কি '${pendingConfirm.req.memberName}'-এর সংশোধন আবেদনটি রিজেক্ট করতে চান?`
              : `আপনি কি '${pendingConfirm.req.memberName}'-এর প্রস্তাবিত তথ্য প্রোফাইলে সেভ ও অনুমোদন করতে চান?`
            : ''
        }
        tone={pendingConfirm?.action === 'reject' ? 'danger' : 'primary'}
        busyLabel={pendingConfirm?.action === 'reject' ? 'বাতিল হচ্ছে...' : 'সেভ হচ্ছে...'}
        busy={Boolean(pendingConfirm && busyId === pendingConfirm.req.id)}
        onCancel={() => setPendingConfirm(null)}
        onConfirm={async () => {
          if (!pendingConfirm) return;
          if (pendingConfirm.action === 'approve') {
            await handleApprove(pendingConfirm.req);
          } else {
            await handleReject(pendingConfirm.req);
          }
          setPendingConfirm(null);
        }}
      />
    </div>
  );
}
