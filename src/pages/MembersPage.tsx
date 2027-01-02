import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Briefcase,
  ChevronLeft,
  ChevronRight,
  Feather,
  Heart,
  LogIn,
  Mail,
  MapPin,
  Phone,
  RotateCcw,
  Search,
  UserPlus,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatBnDate, toBnDigits } from '../utils/bengali';
import { MemberAvatar } from '../components/MemberAvatar';
import {
  BD_DIVISIONS,
  getDistrictsForDivision,
  getUpazilasForDistrict,
  parseMemberLocation,
} from '../data/bdLocations';

interface MembersPageProps {
  navigate: (path: string) => void;
  locationSearch?: string;
}

const PAGE_SIZE = 12;

function memberNoValue(memberNo: string): number {
  const match = memberNo.match(/(\d+)/);
  return match ? Number(match[1]) : 999999;
}

export function MembersPage({ navigate, locationSearch = '' }: MembersPageProps) {
  const { state, currentMemberAuth, currentAdmin } = useStore();
  const [query, setQuery] = useState('');
  const [divisionFilter, setDivisionFilter] = useState('সব');
  const [districtFilter, setDistrictFilter] = useState('সব');
  const [upazilaFilter, setUpazilaFilter] = useState('সব');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);

  // Sync URL query params (e.g. /members?division=ঢাকা&district=ঢাকা&upazila=মিরপুর)
  useEffect(() => {
    const params = new URLSearchParams(locationSearch || window.location.search || '');
    const div = params.get('division');
    const dist = params.get('district');
    const upz = params.get('upazila');
    if (div || dist || upz) {
      setDivisionFilter(div || 'সব');
      setDistrictFilter(dist || 'সব');
      setUpazilaFilter(upz || 'সব');
      setPage(1);
    }
  }, [locationSearch]);

  // Parse every member's location once
  const membersWithLoc = useMemo(() => {
    return state.members.map((m) => ({
      member: m,
      loc: parseMemberLocation(m.area),
    }));
  }, [state.members]);

  // Division stats (based on all 8 divisions + actual counts)
  const divisionStats = useMemo(() => {
    const counts = new Map<string, number>();
    BD_DIVISIONS.forEach((d) => counts.set(d.name, 0));
    membersWithLoc.forEach(({ loc }) => {
      if (loc.division) {
        counts.set(loc.division, (counts.get(loc.division) || 0) + 1);
      }
    });
    return BD_DIVISIONS.map((d) => ({
      name: d.name,
      count: counts.get(d.name) || 0,
    })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [membersWithLoc]);

  // District options for selected division (with member counts)
  const districtStats = useMemo(() => {
    if (divisionFilter === 'সব') {
      const counts = new Map<string, number>();
      membersWithLoc.forEach(({ loc }) => {
        if (loc.district) {
          counts.set(loc.district, (counts.get(loc.district) || 0) + 1);
        }
      });
      return Array.from(counts.entries())
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    }

    const baseList = getDistrictsForDivision(divisionFilter);
    const counts = new Map<string, number>();
    baseList.forEach((d) => counts.set(d.name, 0));
    membersWithLoc.forEach(({ loc }) => {
      if (loc.division === divisionFilter && loc.district) {
        counts.set(loc.district, (counts.get(loc.district) || 0) + 1);
      }
    });
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [membersWithLoc, divisionFilter]);

  // Upazila options for selected district (with member counts)
  const upazilaStats = useMemo(() => {
    if (districtFilter === 'সব') return [];
    const baseList = getUpazilasForDistrict(
      divisionFilter === 'সব' ? undefined : divisionFilter,
      districtFilter,
    );
    const counts = new Map<string, number>();
    baseList.forEach((upz) => counts.set(upz, 0));
    membersWithLoc.forEach(({ loc }) => {
      if (loc.district !== districtFilter) return;
      if (divisionFilter !== 'সব' && loc.division !== divisionFilter) return;
      if (loc.upazila) {
        counts.set(loc.upazila, (counts.get(loc.upazila) || 0) + 1);
      }
    });
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [membersWithLoc, divisionFilter, districtFilter]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = membersWithLoc
      .filter(({ member: m, loc }) => {
        if (divisionFilter !== 'সব' && loc.division !== divisionFilter) return false;
        if (districtFilter !== 'সব' && loc.district !== districtFilter) return false;
        if (upazilaFilter !== 'সব' && loc.upazila !== upazilaFilter) return false;
        if (!q) return true;
        return (
          m.name.toLowerCase().includes(q) ||
          m.memberNo.toLowerCase().includes(q) ||
          m.profession.toLowerCase().includes(q) ||
          m.area.toLowerCase().includes(q)
        );
      })
      .map(({ member }) => member);

    return [...list].sort((a, b) => {
      const diff = memberNoValue(a.memberNo) - memberNoValue(b.memberNo);
      return sortOrder === 'asc' ? diff : -diff;
    });
  }, [membersWithLoc, query, divisionFilter, districtFilter, upazilaFilter, sortOrder]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const hasActiveFilter =
    Boolean(query.trim()) ||
    divisionFilter !== 'সব' ||
    districtFilter !== 'সব' ||
    upazilaFilter !== 'সব';

  const resetFilters = () => {
    setQuery('');
    setDivisionFilter('সব');
    setDistrictFilter('সব');
    setUpazilaFilter('সব');
    setPage(1);
  };

  return (
    <section className="py-12 lg:py-16 bg-slate-50/60 min-h-[75vh]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-6 no-print">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200">
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-blue-700 tabular-nums">
              মোট সদস্য: {toBnDigits(state.members.length)} জন
              {hasActiveFilter ? ` · প্রদর্শিত: ${toBnDigits(filtered.length)} জন` : ''}
            </p>
            <h1 className="text-3xl font-bold text-slate-900 tracking-tight">সদস্য প্রোফাইল</h1>
            <p className="text-sm text-slate-600">
              চিরকুমার সংঘ বাংলাদেশ-এর নিবন্ধিত সম্মানিত সদস্যদের তালিকা ও প্রোফাইল।
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => navigate(currentMemberAuth ? '/member/dashboard' : '/member/login')}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-semibold text-blue-800 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>{currentMemberAuth ? 'সদস্য ড্যাশবোর্ড' : 'সদস্য লগিন'}</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/biodata')}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              <span>বায়োডাটা জমা দিন</span>
            </button>
          </div>
        </div>

        {/* Interactive Division -> District Quick Breakdown */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-blue-700" />
              <span>বিভাগ ও জেলা ভিত্তিক সদস্য পরিসংখ্যান</span>
            </p>
            {hasActiveFilter ? (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>ফিল্টার রিসেট</span>
              </button>
            ) : null}
          </div>

          {/* Division chips */}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => {
                setDivisionFilter('সব');
                setDistrictFilter('সব');
                setUpazilaFilter('সব');
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                divisionFilter === 'সব'
                  ? 'bg-blue-700 text-white border-blue-700'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              সকল বিভাগ ({toBnDigits(state.members.length)})
            </button>
            {divisionStats.map((d) => (
              <button
                key={d.name}
                type="button"
                onClick={() => {
                  setDivisionFilter(d.name);
                  setDistrictFilter('সব');
                  setUpazilaFilter('সব');
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer tabular-nums ${
                  divisionFilter === d.name
                    ? 'bg-blue-700 text-white border-blue-700'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {d.name} ({toBnDigits(d.count)})
              </button>
            ))}
          </div>

          {/* District breakdown when a division is selected */}
          {divisionFilter !== 'সব' ? (
            <div className="pt-2.5 border-t border-slate-100 space-y-1.5">
              <p className="text-[11px] font-semibold text-slate-500">
                {divisionFilter} বিভাগের জেলাসমূহ:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {districtStats.map((dist) => (
                  <button
                    key={dist.name}
                    type="button"
                    onClick={() => {
                      const next = districtFilter === dist.name ? 'সব' : dist.name;
                      setDistrictFilter(next);
                      setUpazilaFilter('সব');
                      setPage(1);
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer tabular-nums ${
                      districtFilter === dist.name
                        ? 'bg-slate-900 text-white border-slate-900'
                        : dist.count > 0
                          ? 'bg-blue-50/70 text-blue-900 border-blue-200 hover:bg-blue-100'
                          : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {dist.name} ({toBnDigits(dist.count)})
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {/* Upazila breakdown when a district is selected */}
          {districtFilter !== 'সব' && upazilaStats.length > 0 ? (
            <div className="pt-2.5 border-t border-slate-100 space-y-1.5">
              <p className="text-[11px] font-semibold text-slate-500">
                {districtFilter} জেলার উপজেলাসমূহ:
              </p>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setUpazilaFilter('সব');
                    setPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                    upazilaFilter === 'সব'
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  সকল উপজেলা
                </button>
                {upazilaStats.map((upz) => (
                  <button
                    key={upz.name}
                    type="button"
                    onClick={() => {
                      setUpazilaFilter(upazilaFilter === upz.name ? 'সব' : upz.name);
                      setPage(1);
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer tabular-nums ${
                      upazilaFilter === upz.name
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : upz.count > 0
                          ? 'bg-emerald-50/70 text-emerald-900 border-emerald-200 hover:bg-emerald-100'
                          : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {upz.name} ({toBnDigits(upz.count)})
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        {/* Search, Cascading Area Dropdowns & Sort Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
          <div
            className={`relative ${
              districtFilter !== 'সব'
                ? 'lg:col-span-4'
                : divisionFilter !== 'সব'
                  ? 'lg:col-span-5'
                  : 'lg:col-span-7'
            }`}
          >
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="নাম, সদস্য নং বা এলাকা দিয়ে খুঁজুন..."
              className="w-full pl-10 pr-4 py-2.5 min-h-[44px] text-sm bg-white border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
            />
          </div>

          <select
            aria-label="বিভাগ নির্বাচন করুন"
            value={divisionFilter}
            onChange={(e) => {
              setDivisionFilter(e.target.value);
              setDistrictFilter('সব');
              setUpazilaFilter('সব');
              setPage(1);
            }}
            className={`${districtFilter !== 'সব' ? 'lg:col-span-2' : 'lg:col-span-3'} px-3 py-2.5 min-h-[44px] text-sm bg-white border border-slate-300 rounded-lg focus:border-blue-700 focus:outline-none`}
          >
            <option value="সব">সকল বিভাগ</option>
            {divisionStats.map((d) => (
              <option key={d.name} value={d.name}>
                {d.name} ({toBnDigits(d.count)})
              </option>
            ))}
          </select>

          {divisionFilter !== 'সব' || districtFilter !== 'সব' ? (
            <select
              aria-label="জেলা নির্বাচন করুন"
              value={districtFilter}
              onChange={(e) => {
                setDistrictFilter(e.target.value);
                setUpazilaFilter('সব');
                setPage(1);
              }}
              className="lg:col-span-2 px-3 py-2.5 min-h-[44px] text-sm bg-white border border-slate-300 rounded-lg focus:border-blue-700 focus:outline-none"
            >
              <option value="সব">সকল জেলা</option>
              {districtStats.map((d) => (
                <option key={d.name} value={d.name}>
                  {d.name} ({toBnDigits(d.count)})
                </option>
              ))}
            </select>
          ) : null}

          {districtFilter !== 'সব' ? (
            <select
              aria-label="উপজেলা নির্বাচন করুন"
              value={upazilaFilter}
              onChange={(e) => {
                setUpazilaFilter(e.target.value);
                setPage(1);
              }}
              className="lg:col-span-2 px-3 py-2.5 min-h-[44px] text-sm bg-white border border-slate-300 rounded-lg focus:border-emerald-700 focus:outline-none"
            >
              <option value="সব">সকল উপজেলা</option>
              {upazilaStats.map((u) => (
                <option key={u.name} value={u.name}>
                  {u.name} ({toBnDigits(u.count)})
                </option>
              ))}
            </select>
          ) : null}

          <select
            aria-label="ক্রম নির্বাচন করুন"
            value={sortOrder}
            onChange={(e) => {
              setSortOrder(e.target.value as 'asc' | 'desc');
              setPage(1);
            }}
            className="lg:col-span-2 px-3 py-2.5 min-h-[44px] text-sm bg-white border border-slate-300 rounded-lg focus:border-blue-700 focus:outline-none"
          >
            <option value="asc">ক্রম: পুরনো আগে</option>
            <option value="desc">ক্রম: নতুন আগে</option>
          </select>
        </div>

        {/* 2-Column Profile Card Grid matching reference design */}
        {paginated.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-12 text-center space-y-2">
            <h2 className="text-base font-semibold text-slate-900">কোনো সদস্য পাওয়া যায়নি</h2>
            <p className="text-sm text-slate-600">আপনার অনুসন্ধান বা নির্বাচিত এলাকার সাথে কোনো সদস্য মেলেনি।</p>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={resetFilters}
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

                  <MemberAvatar
                    memberId={member.id}
                    src={member.photoUrl}
                    photoVisible={member.photoVisible}
                    alt={member.name}
                    priority
                    className="w-14 h-14 rounded-full border-2 border-white bg-white shrink-0 shadow-xs"
                  />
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

                {/* Contact & Action Footer */}
                <div
                  className="px-5 sm:px-6 py-4 border-t border-slate-100 mt-auto space-y-3"
                  onClick={(e) => e.stopPropagation()}
                >
                  {(() => {
                    const isSelf = Boolean(currentMemberAuth && currentMemberAuth.id === member.id);
                    const visiblePhone = currentAdmin
                      ? member.phone
                      : isSelf
                        ? currentMemberAuth?.phone || member.phone
                        : undefined;
                    const visibleEmail = currentAdmin
                      ? member.email
                      : isSelf
                        ? currentMemberAuth?.email || member.email
                        : undefined;
                    if (!visiblePhone && !visibleEmail) return null;
                    return (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-700">যোগাযোগ</span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {visiblePhone ? (
                            <a
                              href={`tel:${visiblePhone}`}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50/70 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors"
                            >
                              <Phone className="w-3.5 h-3.5" />
                              <span>ফোন</span>
                            </a>
                          ) : null}
                          {visibleEmail ? (
                            <a
                              href={`mailto:${visibleEmail}`}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50/70 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors"
                            >
                              <Mail className="w-3.5 h-3.5" />
                              <span>ইমেইল</span>
                            </a>
                          ) : null}
                        </div>
                      </div>
                    );
                  })()}

                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        navigate(`/letter/${encodeURIComponent(member.username || member.id)}`)
                      }
                      className="inline-flex items-center justify-center gap-1.5 px-2 py-2 min-h-[38px] text-[11px] sm:text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Feather className="w-3.5 h-3.5 shrink-0" />
                      <span>চিঠি লিখুন</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        navigate(
                          currentMemberAuth?.id === member.id
                            ? '/member/dashboard'
                            : `/member/login?memberNo=${encodeURIComponent(member.memberNo)}`,
                        )
                      }
                      className="inline-flex items-center justify-center gap-1.5 px-2 py-2 min-h-[38px] text-[11px] sm:text-xs font-semibold text-white bg-blue-700 border border-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <LogIn className="w-3.5 h-3.5 shrink-0" />
                      <span>{currentMemberAuth?.id === member.id ? 'ড্যাশবোর্ড' : 'লগইন'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate(`/member/${member.id}`)}
                      className="inline-flex items-center justify-center gap-1 px-2 py-2 min-h-[38px] text-[11px] sm:text-xs font-semibold text-slate-800 bg-slate-50 border border-slate-200 hover:text-blue-700 hover:bg-slate-100 hover:border-slate-300 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <span>বিস্তারিত →</span>
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}

        {/* Pagination */}
        {filtered.length > PAGE_SIZE ? (
          (() => {
            const windowSize = Math.min(4, totalPages);
            const rawStart = Math.floor((safePage - 1) / 3) * 3 + 1;
            const startPage = Math.max(1, Math.min(rawStart, totalPages - windowSize + 1));
            const pageNumbers = Array.from({ length: windowSize }, (_, i) => startPage + i);
            const goToPage = (target: number) => {
              const clamped = Math.max(1, Math.min(totalPages, target));
              setPage(clamped);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            };
            return (
              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-slate-200 text-sm">
                <p className="text-xs text-slate-600 tabular-nums">
                  পৃষ্ঠা {toBnDigits(safePage)} এর {toBnDigits(totalPages)} ({toBnDigits(filtered.length)} সদস্য)
                </p>
                <div className="flex flex-nowrap items-center justify-center gap-1 sm:gap-1.5">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => goToPage(safePage - 1)}
                    className="inline-flex items-center gap-0.5 sm:gap-1 px-2 sm:px-3 py-2 min-h-[38px] text-[11px] sm:text-xs font-semibold rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                    <span>পূর্ববর্তী</span>
                  </button>
                  {pageNumbers.map((num) => {
                    const isActive = num === safePage;
                    return (
                      <button
                        key={num}
                        type="button"
                        onClick={() => goToPage(num)}
                        aria-current={isActive ? 'page' : undefined}
                        aria-label={`পৃষ্ঠা ${toBnDigits(num)}`}
                        className={`min-w-[34px] sm:min-w-[38px] min-h-[38px] px-2 sm:px-2.5 py-2 text-[11px] sm:text-xs font-semibold rounded-lg border transition-colors tabular-nums shrink-0 cursor-pointer ${
                          isActive
                            ? 'bg-blue-700 text-white border-blue-700 shadow-xs'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50 hover:text-blue-700 hover:border-blue-300'
                        }`}
                      >
                        {toBnDigits(num)}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => goToPage(safePage + 1)}
                    className="inline-flex items-center gap-0.5 sm:gap-1 px-2 sm:px-3 py-2 min-h-[38px] text-[11px] sm:text-xs font-semibold rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>পরবর্তী</span>
                    <ChevronRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                  </button>
                </div>
              </div>
            );
          })()
        ) : null}
      </div>
    </section>
  );
}
