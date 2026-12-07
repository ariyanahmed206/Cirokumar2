import { useMemo, useState } from 'react';
import {
  BookOpen,
  Briefcase,
  ChevronLeft,
  ChevronRight,
  Download,
  Heart,
  Mail,
  MapPin,
  Phone,
  Search,
  UserPlus,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { Member } from '../types';
import { formatBnDate, getInitials, toBnDigits } from '../utils/bengali';
import { ResilientImage } from '../components/ResilientImage';
import { DigitalIdCardModal } from '../components/DigitalIdCardModal';

interface MembersPageProps {
  navigate: (path: string) => void;
}

const PAGE_SIZE = 12;

function memberNoValue(memberNo: string): number {
  const match = memberNo.match(/(\d+)/);
  return match ? Number(match[1]) : 999999;
}

export function MembersPage({ navigate }: MembersPageProps) {
  const { state } = useStore();
  const [query, setQuery] = useState('');
  const [areaFilter, setAreaFilter] = useState('সব');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [idCardMember, setIdCardMember] = useState<Member | null>(null);

  const areaOptions = useMemo(() => {
    const counts = new Map<string, number>();
    state.members.forEach((m) => {
      const a = m.area.trim();
      if (!a) return;
      counts.set(a, (counts.get(a) || 0) + 1);
    });
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [state.members]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = state.members.filter((m) => {
      const areaOk = areaFilter === 'সব' || m.area.trim() === areaFilter;
      if (!areaOk) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.memberNo.toLowerCase().includes(q) ||
        m.profession.toLowerCase().includes(q) ||
        m.area.toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      const diff = memberNoValue(a.memberNo) - memberNoValue(b.memberNo);
      return sortOrder === 'asc' ? diff : -diff;
    });
  }, [state.members, query, areaFilter, sortOrder]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  return (
    <section className="py-12 lg:py-16 bg-slate-50/60 min-h-[75vh]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-8 no-print">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200">
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-blue-700 tabular-nums">
              মোট সদস্য: {toBnDigits(state.members.length)} জন
            </p>
            <h1 className="text-3xl font-bold text-slate-900 tracking-tight">সদস্য প্রোফাইল</h1>
            <p className="text-sm text-slate-600">
              চিরকুমার সংঘ বাংলাদেশ-এর নিবন্ধিত সম্মানিত সদস্যদের তালিকা ও ডিজিটাল আইডি কার্ড।
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/biodata')}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
          >
            <UserPlus className="w-4 h-4" />
            <span>বায়োডাটা জমা দিন</span>
          </button>
        </div>

        {/* Search, Area Select & Sort Controls */}
        <div className="flex flex-col md:flex-row md:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="নাম বা সদস্য নং দিয়ে খুঁজুন..."
              className="w-full pl-10 pr-4 py-2.5 min-h-[44px] text-sm bg-white border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
            />
          </div>

          <select
            aria-label="এলাকা নির্বাচন করুন"
            value={areaFilter}
            onChange={(e) => {
              setAreaFilter(e.target.value);
              setPage(1);
            }}
            className="md:w-56 px-3.5 py-2.5 min-h-[44px] text-sm bg-white border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
          >
            <option value="সব">সকল এলাকা ({toBnDigits(state.members.length)})</option>
            {areaOptions.map(([area, count]) => (
              <option key={area} value={area}>
                {area} ({toBnDigits(count)})
              </option>
            ))}
          </select>

          <select
            aria-label="ক্রম নির্বাচন করুন"
            value={sortOrder}
            onChange={(e) => {
              setSortOrder(e.target.value as 'asc' | 'desc');
              setPage(1);
            }}
            className="md:w-44 px-3.5 py-2.5 min-h-[44px] text-sm bg-white border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
          >
            <option value="asc">ক্রম: পুরনো আগে</option>
            <option value="desc">ক্রম: নতুন আগে</option>
          </select>
        </div>

        {/* 2-Column Profile Card Grid matching reference design */}
        {paginated.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-12 text-center space-y-2">
            <h2 className="text-base font-semibold text-slate-900">কোনো সদস্য পাওয়া যায়নি</h2>
            <p className="text-sm text-slate-600">আপনার অনুসন্ধানের সাথে কোনো সদস্য মেলেনি।</p>
            {(query || areaFilter !== 'সব') && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setAreaFilter('সব');
                  setPage(1);
                }}
                className="mt-3 px-4 py-2 text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
              >
                ফিল্টার রিসেট করুন
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {paginated.map((member) => (
              <article
                key={member.id}
                onClick={() => navigate(`/member/${member.id}`)}
                className="group rounded-2xl border border-slate-200 bg-white shadow-xs hover:shadow-md hover:border-blue-300 transition-all overflow-hidden flex flex-col cursor-pointer"
              >
                {/* Blue Header Band with Right Circular Avatar */}
                <div className="bg-blue-600 px-5 sm:px-6 py-4 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <h2 className="text-lg sm:text-xl font-bold text-white leading-snug truncate">
                      {member.name}
                    </h2>
                    <p className="text-xs text-blue-100 tabular-nums mt-0.5">
                      সদস্য নং: {member.memberNo}
                    </p>
                  </div>

                  {member.photoVisible && member.photoUrl ? (
                    <ResilientImage
                      src={member.photoUrl}
                      alt={member.name}
                      className="w-14 h-14 rounded-full object-cover border-2 border-white bg-white shrink-0 shadow-xs"
                    />
                  ) : (
                    <div className="w-14 h-14 rounded-full bg-white text-blue-700 font-bold text-lg border-2 border-white/90 flex items-center justify-center shrink-0">
                      {getInitials(member.name)}
                    </div>
                  )}
                </div>

                {/* 2-Column Info Grid */}
                <div className="px-5 sm:px-6 py-5 grid grid-cols-2 gap-x-5 gap-y-4 text-sm">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Briefcase className="w-4 h-4 text-blue-600 mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs text-slate-500">পেশা</p>
                      <p className="font-medium text-slate-900 truncate">{member.profession}</p>
                    </div>
                  </div>

                  <div className="min-w-0">
                    <p className="text-xs text-slate-500">বয়স</p>
                    <p className="font-medium text-slate-900 tabular-nums">
                      {toBnDigits(member.age)} বছর
                    </p>
                  </div>

                  <div className="flex items-start gap-2.5 min-w-0">
                    <MapPin className="w-4 h-4 text-blue-600 mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs text-slate-500">এলাকা</p>
                      <p className="font-medium text-slate-900 truncate">{member.area}</p>
                    </div>
                  </div>

                  <div className="min-w-0">
                    <p className="text-xs text-slate-500">যোগদানের তারিখ</p>
                    <p className="font-medium text-slate-900 tabular-nums truncate">
                      {formatBnDate(member.joinedAt)}
                    </p>
                  </div>

                  {member.education ? (
                    <div className="flex items-start gap-2.5 min-w-0">
                      <BookOpen className="w-4 h-4 text-blue-600 mt-0.5 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs text-slate-500">শিক্ষা</p>
                        <p className="font-medium text-slate-900 truncate">{member.education}</p>
                      </div>
                    </div>
                  ) : null}

                  {member.hobbies ? (
                    <div className="flex items-start gap-2.5 min-w-0">
                      <Heart className="w-4 h-4 text-blue-600 mt-0.5 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs text-slate-500">শখ</p>
                        <p className="font-medium text-slate-900 truncate">{member.hobbies}</p>
                      </div>
                    </div>
                  ) : null}
                </div>

                {/* About Section */}
                {member.about ? (
                  <div className="px-5 sm:px-6 py-4 border-t border-slate-100 space-y-1">
                    <h3 className="text-sm font-bold text-slate-900">আমার সম্পর্কে</h3>
                    <p className="text-xs sm:text-sm text-slate-600 leading-relaxed line-clamp-3 whitespace-pre-line">
                      {member.about}
                    </p>
                  </div>
                ) : null}

                {/* Contact & ID Card Download Footer */}
                <div
                  className="px-5 sm:px-6 py-4 border-t border-slate-100 mt-auto space-y-2.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <p className="text-xs font-bold text-slate-900">যোগাযোগ ও কার্ড</p>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {member.phone ? (
                        <a
                          href={`tel:${member.phone}`}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50/70 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          <span>ফোন</span>
                        </a>
                      ) : null}
                      {member.email ? (
                        <a
                          href={`mailto:${member.email}`}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50/70 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          <span>ইমেইল</span>
                        </a>
                      ) : null}
                    </div>

                    <div className="flex items-center gap-2 ml-auto">
                      <button
                        type="button"
                        onClick={() => setIdCardMember(member)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>আইডি কার্ড</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate(`/member/${member.id}`)}
                        className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:text-blue-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                      >
                        বিস্তারিত →
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}

        {/* Pagination */}
        {filtered.length > PAGE_SIZE ? (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-4 border-t border-slate-200 text-sm">
            <p className="text-xs text-slate-600 tabular-nums">
              পৃষ্ঠা {toBnDigits(safePage)} এর {toBnDigits(totalPages)} ({toBnDigits(filtered.length)} সদস্য)
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => {
                  setPage((p) => Math.max(1, p - 1));
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="inline-flex items-center gap-1 px-3.5 py-2 min-h-[40px] text-xs font-semibold rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>পূর্ববর্তী</span>
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => {
                  setPage((p) => Math.min(totalPages, p + 1));
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="inline-flex items-center gap-1 px-3.5 py-2 min-h-[40px] text-xs font-semibold rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <span>পরবর্তী</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {/* Gemini Digital ID Card Preview & Download Modal */}
      {idCardMember ? (
        <DigitalIdCardModal member={idCardMember} onClose={() => setIdCardMember(null)} />
      ) : null}
    </section>
  );
}
