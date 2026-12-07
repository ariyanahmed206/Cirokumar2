import { ArrowLeft, Printer } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatBnDate, getInitials, toBnDigits } from '../utils/bengali';
import { ResilientImage } from '../components/ResilientImage';

interface MemberDetailPageProps {
  memberId: string;
  navigate: (path: string) => void;
}

export function MemberDetailPage({ memberId, navigate }: MemberDetailPageProps) {
  const { state } = useStore();
  const member = state.members.find((m) => m.id === memberId);

  if (!member) {
    return (
      <section className="py-20">
        <div className="max-w-xl mx-auto px-4 text-center space-y-4">
          <h1 className="text-2xl font-bold text-slate-900">সদস্য পাওয়া যায়নি</h1>
          <p className="text-sm text-slate-600">
            আপনি যে সদস্যের প্রোফাইল খুঁজছেন তা সরানো হয়েছে বা বিদ্যমান নেই।
          </p>
          <button
            type="button"
            onClick={() => navigate('/members')}
            className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>ফিরে যান</span>
          </button>
        </div>
      </section>
    );
  }

  const memberCommittees = state.committees
    .map((c) => {
      const found = c.assignments.find((a) => a.memberId === member.id);
      return found ? { committeeId: c.id, committeeName: c.name, role: found.role } : null;
    })
    .filter((item): item is { committeeId: string; committeeName: string; role: string } => item !== null);

  return (
    <section className="py-12 lg:py-16">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 space-y-6">
        <div className="flex items-center justify-between gap-4 no-print">
          <button
            type="button"
            onClick={() => navigate('/members')}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 min-h-[40px] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>সদস্য তালিকায় ফিরে যান</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>প্রিন্ট করুন</span>
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          {/* Top Summary */}
          <div className="p-6 sm:p-8 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center gap-6">
            {member.photoVisible && member.photoUrl ? (
              <ResilientImage
                src={member.photoUrl}
                alt={member.name}
                className="w-24 h-24 sm:w-28 sm:h-28 rounded-xl object-cover border border-slate-200 bg-white shrink-0"
              />
            ) : (
              <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-xl bg-white border border-slate-200 text-blue-700 font-bold text-3xl flex items-center justify-center shrink-0">
                {getInitials(member.name)}
              </div>
            )}

            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 tabular-nums">
                <span>সদস্য নং: {member.memberNo}</span>
                <span aria-hidden="true">·</span>
                <span>যোগদানের তারিখ: {formatBnDate(member.joinedAt)}</span>
                {!member.photoVisible ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>ছবি সংরক্ষিত</span>
                  </>
                ) : null}
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">{member.name}</h1>
              <p className="text-base text-slate-700">
                {member.profession} · {member.area}
              </p>
            </div>
          </div>

          {/* Details */}
          <div className="p-6 sm:p-8 space-y-8">
            <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 text-sm">
              <div>
                <dt className="text-xs font-medium text-slate-500">পেশা</dt>
                <dd className="mt-1 font-medium text-slate-900">{member.profession}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">এলাকা</dt>
                <dd className="mt-1 font-medium text-slate-900">{member.area}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">বয়স</dt>
                <dd className="mt-1 font-medium text-slate-900 tabular-nums">
                  {toBnDigits(member.age)} বছর
                </dd>
              </div>
              {member.education ? (
                <div>
                  <dt className="text-xs font-medium text-slate-500">শিক্ষা</dt>
                  <dd className="mt-1 font-medium text-slate-900">{member.education}</dd>
                </div>
              ) : null}
              {member.phone ? (
                <div>
                  <dt className="text-xs font-medium text-slate-500">ফোন</dt>
                  <dd className="mt-1 font-medium text-slate-900 tabular-nums">{member.phone}</dd>
                </div>
              ) : null}
              {member.email ? (
                <div>
                  <dt className="text-xs font-medium text-slate-500">ইমেইল</dt>
                  <dd className="mt-1 font-medium text-slate-900 break-all">{member.email}</dd>
                </div>
              ) : null}
            </dl>

            {member.hobbies ? (
              <div className="pt-6 border-t border-slate-200 space-y-1.5">
                <h2 className="text-xs font-medium text-slate-500">শখ</h2>
                <p className="text-sm sm:text-base text-slate-800">{member.hobbies}</p>
              </div>
            ) : null}

            {member.about ? (
              <div className="pt-6 border-t border-slate-200 space-y-1.5">
                <h2 className="text-xs font-medium text-slate-500">আমার সম্পর্কে</h2>
                <p className="text-sm sm:text-base text-slate-700 leading-relaxed whitespace-pre-line">
                  {member.about}
                </p>
              </div>
            ) : null}

            {memberCommittees.length > 0 ? (
              <div className="pt-6 border-t border-slate-200 space-y-3">
                <h2 className="text-xs font-medium text-slate-500">সাংগঠনিক দায়িত্ব</h2>
                <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {memberCommittees.map((item) => (
                    <li
                      key={item.committeeId}
                      className="px-4 py-3 flex items-center justify-between gap-4 text-sm"
                    >
                      <button
                        type="button"
                        onClick={() => navigate(`/committee/${item.committeeId}`)}
                        className="font-semibold text-blue-700 hover:underline text-left cursor-pointer"
                      >
                        {item.committeeName}
                      </button>
                      <span className="text-slate-600 shrink-0">{item.role}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
