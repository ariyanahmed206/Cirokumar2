import { useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Briefcase,
  Download,
  Heart,
  Mail,
  MapPin,
  Phone,
  Printer,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatBnDate, getInitials, toBnDigits } from '../utils/bengali';
import { ResilientImage } from '../components/ResilientImage';
import { DigitalIdCardModal } from '../components/DigitalIdCardModal';

interface MemberDetailPageProps {
  memberId: string;
  navigate: (path: string) => void;
}

export function MemberDetailPage({ memberId, navigate }: MemberDetailPageProps) {
  const { state } = useStore();
  const [idCardOpen, setIdCardOpen] = useState(false);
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
    .filter(
      (item): item is { committeeId: string; committeeName: string; role: string } =>
        item !== null,
    );

  return (
    <section className="py-12 lg:py-16 bg-slate-50/60 min-h-[75vh]">
      <div className={`max-w-3xl mx-auto px-4 sm:px-6 space-y-6 ${idCardOpen ? 'no-print' : ''}`}>
        <div className="flex flex-wrap items-center justify-between gap-3 no-print">
          <button
            type="button"
            onClick={() => navigate('/members')}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 min-h-[40px] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>সদস্য তালিকায় ফিরে যান</span>
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIdCardOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>ডিজিটাল আইডি কার্ড</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>প্রোফাইল প্রিন্ট</span>
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          {/* Blue Header */}
          <div className="p-6 sm:p-8 bg-blue-600 flex items-center justify-between gap-6">
            <div className="space-y-1 min-w-0">
              <h1 className="text-2xl sm:text-3xl font-bold text-white leading-tight">
                {member.name}
              </h1>
              <p className="text-sm text-blue-100 tabular-nums">
                সদস্য নং: {member.memberNo}
                {!member.photoVisible ? ' · ছবি সংরক্ষিত' : ''}
              </p>
            </div>

            {member.photoVisible && member.photoUrl ? (
              <ResilientImage
                src={member.photoUrl}
                alt={member.name}
                className="w-20 h-20 sm:w-24 sm:h-24 rounded-full object-cover border-3 border-white bg-white shrink-0 shadow-sm"
              />
            ) : (
              <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-white text-blue-700 font-bold text-3xl border-3 border-white flex items-center justify-center shrink-0">
                {getInitials(member.name)}
              </div>
            )}
          </div>

          {/* Details Grid */}
          <div className="p-6 sm:p-8 space-y-6">
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-6 text-sm">
              <div className="flex items-start gap-3">
                <Briefcase className="w-4 h-4 text-blue-600 mt-1 shrink-0" />
                <div>
                  <dt className="text-xs font-medium text-slate-500">পেশা</dt>
                  <dd className="mt-0.5 font-medium text-slate-900">{member.profession}</dd>
                </div>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">বয়স</dt>
                <dd className="mt-0.5 font-medium text-slate-900 tabular-nums">
                  {toBnDigits(member.age)} বছর
                </dd>
              </div>
              <div className="flex items-start gap-3">
                <MapPin className="w-4 h-4 text-blue-600 mt-1 shrink-0" />
                <div>
                  <dt className="text-xs font-medium text-slate-500">এলাকা</dt>
                  <dd className="mt-0.5 font-medium text-slate-900">{member.area}</dd>
                </div>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">যোগদানের তারিখ</dt>
                <dd className="mt-0.5 font-medium text-slate-900 tabular-nums">
                  {formatBnDate(member.joinedAt)}
                </dd>
              </div>
              {member.education ? (
                <div className="flex items-start gap-3">
                  <BookOpen className="w-4 h-4 text-blue-600 mt-1 shrink-0" />
                  <div>
                    <dt className="text-xs font-medium text-slate-500">শিক্ষা</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">{member.education}</dd>
                  </div>
                </div>
              ) : null}
              {member.hobbies ? (
                <div className="flex items-start gap-3">
                  <Heart className="w-4 h-4 text-blue-600 mt-1 shrink-0" />
                  <div>
                    <dt className="text-xs font-medium text-slate-500">শখ</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">{member.hobbies}</dd>
                  </div>
                </div>
              ) : null}
            </dl>

            {member.about ? (
              <div className="pt-6 border-t border-slate-100 space-y-1.5">
                <h2 className="text-base font-bold text-slate-900">আমার সম্পর্কে</h2>
                <p className="text-sm sm:text-base text-slate-700 leading-relaxed whitespace-pre-line">
                  {member.about}
                </p>
              </div>
            ) : null}

            {member.phone || member.email ? (
              <div className="pt-6 border-t border-slate-100 space-y-3">
                <h2 className="text-base font-bold text-slate-900">যোগাযোগ</h2>
                <div className="flex flex-wrap items-center gap-3">
                  {member.phone ? (
                    <a
                      href={`tel:${member.phone}`}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium text-blue-700 bg-blue-50/70 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors tabular-nums"
                    >
                      <Phone className="w-4 h-4" />
                      <span>{member.phone}</span>
                    </a>
                  ) : null}
                  {member.email ? (
                    <a
                      href={`mailto:${member.email}`}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium text-blue-700 bg-blue-50/70 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors break-all"
                    >
                      <Mail className="w-4 h-4 shrink-0" />
                      <span>{member.email}</span>
                    </a>
                  ) : null}
                </div>
              </div>
            ) : null}

            {memberCommittees.length > 0 ? (
              <div className="pt-6 border-t border-slate-100 space-y-3">
                <h2 className="text-base font-bold text-slate-900">সাংগঠনিক দায়িত্ব</h2>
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

      {idCardOpen ? (
        <DigitalIdCardModal member={member} onClose={() => setIdCardOpen(false)} />
      ) : null}
    </section>
  );
}
