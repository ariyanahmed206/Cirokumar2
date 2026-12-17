import { useMemo, useState } from 'react';
import { Award, Gift, Search, ShieldCheck, Trophy, UserCheck, Users, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { Member } from '../types';
import { ResilientImage } from '../components/ResilientImage';
import { formatBnDate, getInitials, toBnDigits } from '../utils/bengali';

interface ReferralRankingPageProps {
  navigate: (path: string) => void;
}

interface ReferralRankEntry {
  rank: number;
  member: Member;
  referralCount: number;
  referredMembers: Member[];
}

export function ReferralRankingPage({ navigate }: ReferralRankingPageProps) {
  const { state, currentMemberAuth } = useStore();
  const [search, setSearch] = useState('');
  const [expandedMemberId, setExpandedMemberId] = useState<string | null>(null);

  const { leaderboard, totalReferrals } = useMemo(() => {
    const byId = new Map<string, Member>();
    const byNo = new Map<string, Member>();
    for (const m of state.members || []) {
      byId.set(m.id, m);
      if (m.memberNo) {
        byNo.set(m.memberNo.toUpperCase(), m);
      }
    }

    const referredMap = new Map<string, Member[]>();
    let total = 0;

    for (const m of state.members || []) {
      let referrer: Member | undefined;
      if (m.referredByMemberId) {
        referrer = byId.get(m.referredByMemberId);
      }
      if (!referrer && m.referredByMemberNo) {
        referrer = byNo.get(m.referredByMemberNo.toUpperCase());
      }
      if (referrer && referrer.id !== m.id) {
        total += 1;
        const list = referredMap.get(referrer.id) || [];
        list.push(m);
        referredMap.set(referrer.id, list);
      }
    }

    const sorted: ReferralRankEntry[] = Array.from(referredMap.entries())
      .map(([memberId, referredMembers]) => ({
        rank: 0,
        member: byId.get(memberId)!,
        referralCount: referredMembers.length,
        referredMembers: [...referredMembers].sort((a, b) =>
          (b.joinedAt || '').localeCompare(a.joinedAt || ''),
        ),
      }))
      .filter((item) => Boolean(item.member))
      .sort((a, b) => {
        if (b.referralCount !== a.referralCount) return b.referralCount - a.referralCount;
        return (a.member.memberNo || '').localeCompare(b.member.memberNo || '');
      })
      .map((item, idx) => ({ ...item, rank: idx + 1 }));

    return { leaderboard: sorted, totalReferrals: total };
  }, [state.members]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return leaderboard;
    return leaderboard.filter(
      (entry) =>
        (entry.member.name || '').toLowerCase().includes(q) ||
        (entry.member.memberNo || '').toLowerCase().includes(q) ||
        (entry.member.area || '').toLowerCase().includes(q) ||
        (entry.member.username && entry.member.username.toLowerCase().includes(q.replace(/^@+/, ''))),
    );
  }, [leaderboard, search]);

  const topThree = leaderboard.slice(0, 3);
  const myEntry = currentMemberAuth
    ? leaderboard.find((e) => e.member.id === currentMemberAuth.id) || null
    : null;

  return (
    <section className="py-10 lg:py-14 bg-slate-50/70 min-h-[75vh]">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 space-y-6">
        {/* Header & Action */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <p className="text-xs font-bold uppercase tracking-wide text-blue-700 flex items-center gap-1.5">
              <Trophy className="w-3.5 h-3.5" />
              <span>সংগঠন লিডারবোর্ড</span>
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
              রেফারেন্স মেম্বার র‍্যাংকিং
            </h1>
            <p className="text-sm text-slate-600 max-w-2xl">
              কোন সদস্যের ইনভাইট লিংক বা রেফারেন্স ব্যবহার করে কতজন নতুন সদস্য যুক্ত হয়েছেন তার সম্পূর্ণ তালিকা।
            </p>
          </div>

          <button
            type="button"
            onClick={() =>
              navigate(currentMemberAuth ? '/member/dashboard?section=invite' : '/member/login')
            }
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] text-xs sm:text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Gift className="w-4 h-4" />
            <span>{currentMemberAuth ? 'আমার ইনভাইট লিংক দেখুন' : 'ইনভাইট করতে লগইন করুন'}</span>
          </button>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs text-slate-500 font-medium">মোট রেফারকৃত সদস্য</p>
              <p className="text-xl font-bold text-slate-900 tabular-nums">
                {toBnDigits(totalReferrals)} জন
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <UserCheck className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs text-slate-500 font-medium">সক্রিয় রেফারার</p>
              <p className="text-xl font-bold text-slate-900 tabular-nums">
                {toBnDigits(leaderboard.length)} জন
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
              <Award className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs text-slate-500 font-medium">
                {currentMemberAuth ? 'আপনার অবস্থান' : 'শীর্ষ রেফারার'}
              </p>
              <p className="text-base sm:text-lg font-bold text-slate-900 truncate tabular-nums">
                {currentMemberAuth
                  ? myEntry
                    ? `#${toBnDigits(myEntry.rank)} · ${toBnDigits(myEntry.referralCount)} জন`
                    : 'এখনো রেফার হয়নি'
                  : leaderboard[0]
                    ? `${leaderboard[0].member.name} (${toBnDigits(leaderboard[0].referralCount)} জন)`
                    : 'তথ্য নেই'}
              </p>
            </div>
          </div>
        </div>

        {/* Top 3 Podium Cards */}
        {topThree.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            {topThree.map((entry) => {
              const isFirst = entry.rank === 1;
              return (
                <button
                  key={entry.member.id}
                  type="button"
                  onClick={() => navigate(`/member/${entry.member.username || entry.member.id}`)}
                  className={`rounded-xl border p-5 text-left transition-colors cursor-pointer flex items-center gap-3.5 ${
                    isFirst
                      ? 'border-amber-300 bg-amber-50/40 hover:bg-amber-50'
                      : 'border-slate-200 bg-white hover:border-blue-300'
                  }`}
                >
                  <div className="relative shrink-0">
                    {entry.member.photoVisible && entry.member.photoUrl ? (
                      <ResilientImage
                        src={entry.member.photoUrl}
                        alt={entry.member.name}
                        className="w-12 h-12 rounded-full object-cover border border-slate-200 bg-white"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-full bg-blue-100 text-blue-700 font-bold text-sm flex items-center justify-center">
                        {getInitials(entry.member.name)}
                      </div>
                    )}
                    <span
                      className={`absolute -top-1.5 -right-1.5 w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center tabular-nums border border-white ${
                        isFirst
                          ? 'bg-amber-500 text-white'
                          : entry.rank === 2
                            ? 'bg-slate-600 text-white'
                            : 'bg-orange-700 text-white'
                      }`}
                    >
                      {toBnDigits(entry.rank)}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="text-sm font-bold text-slate-900 truncate">
                      {entry.member.name}
                    </p>
                    <p className="text-xs text-slate-500 truncate tabular-nums">
                      {entry.member.memberNo} · {entry.member.area}
                    </p>
                    <p className="text-xs font-bold text-blue-700 tabular-nums pt-0.5">
                      মোট রেফার: {toBnDigits(entry.referralCount)} জন
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        ) : null}

        {/* Full Leaderboard Table */}
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="p-4 border-b border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              সদস্য অনুযায়ী রেফার তালিকা ({toBnDigits(filtered.length)} জন)
            </h2>
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="নাম, সদস্য নং বা এলাকা খুঁজুন..."
                aria-label="তালিকায় খুঁজুন"
                className="w-full pl-9 pr-8 py-2 min-h-[38px] text-xs sm:text-sm bg-white border border-slate-300 rounded-lg focus:border-blue-700 focus:outline-none"
              />
              {search ? (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="খোঁজ মুছুন"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : null}
            </div>
          </div>

          {leaderboard.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <Trophy className="w-10 h-10 text-slate-300 mx-auto" />
              <h3 className="text-base font-bold text-slate-900">
                এখনো কোনো রেফারেন্স রেকর্ড যুক্ত হয়নি
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
                সদস্য ড্যাশবোর্ডের “ইনভাইট ও রেফারেল” অপশন থেকে আপনার ব্যক্তিগত ইনভাইট লিংক বন্ধুদের পাঠান। কেউ ওই লিংক থেকে বায়োডাটা জমা দিলে এখানে আপনার র‍্যাংকিং দেখাবে।
              </p>
              <button
                type="button"
                onClick={() =>
                  navigate(
                    currentMemberAuth ? '/member/dashboard?section=invite' : '/member/login',
                  )
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
              >
                <Gift className="w-3.5 h-3.5" />
                <span>ইনভাইট লিংক নিন</span>
              </button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              “{search}” দিয়ে কোনো রেফারার খুঁজে পাওয়া যায়নি।
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filtered.map((entry) => {
                const isExpanded = expandedMemberId === entry.member.id;
                const isMe = currentMemberAuth?.id === entry.member.id;
                return (
                  <div key={entry.member.id} className={isMe ? 'bg-blue-50/40' : ''}>
                    <div className="px-4 sm:px-5 py-3.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 hover:bg-slate-50/80 transition-colors">
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <span
                          className={`w-8 text-center text-sm font-bold tabular-nums shrink-0 ${
                            entry.rank === 1
                              ? 'text-amber-600'
                              : entry.rank === 2
                                ? 'text-slate-700'
                                : entry.rank === 3
                                  ? 'text-orange-700'
                                  : 'text-slate-500'
                          }`}
                        >
                          #{toBnDigits(entry.rank)}
                        </span>

                        {entry.member.photoVisible && entry.member.photoUrl ? (
                          <ResilientImage
                            src={entry.member.photoUrl}
                            alt={entry.member.name}
                            className="w-10 h-10 rounded-full object-cover border border-slate-200 shrink-0"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-blue-100 text-blue-700 font-bold text-xs flex items-center justify-center shrink-0">
                            {getInitials(entry.member.name)}
                          </div>
                        )}

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <button
                              type="button"
                              onClick={() =>
                                navigate(`/member/${entry.member.username || entry.member.id}`)
                              }
                              className="text-sm font-bold text-slate-900 hover:text-blue-700 hover:underline truncate cursor-pointer"
                            >
                              {entry.member.name}
                            </button>
                            {isMe ? (
                              <span className="text-[11px] font-bold text-blue-700 whitespace-nowrap">
                                (আপনি)
                              </span>
                            ) : null}
                          </div>
                          <p className="text-xs text-slate-500 truncate tabular-nums">
                            {entry.member.memberNo} · {entry.member.area}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0 ml-11 sm:ml-0">
                        <div className="text-right tabular-nums">
                          <p className="text-sm font-bold text-slate-900">
                            {toBnDigits(entry.referralCount)} জন
                          </p>
                          <p className="text-[11px] text-slate-500">রেফার করেছেন</p>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            setExpandedMemberId(isExpanded ? null : entry.member.id)
                          }
                          className="px-3 py-1.5 min-h-[34px] text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg whitespace-nowrap cursor-pointer"
                        >
                          {isExpanded ? 'বন্ধ করুন' : 'তালিকা দেখুন'}
                        </button>
                      </div>
                    </div>

                    {isExpanded ? (
                      <div className="px-4 sm:px-5 pb-4 pt-1 bg-slate-50/70 border-t border-slate-100">
                        <p className="text-xs font-semibold text-slate-600 mb-2">
                          {entry.member.name}-এর ইনভাইটে যোগদানকারী সদস্যবৃন্দ:
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                          {entry.referredMembers.map((rm) => (
                            <button
                              key={rm.id}
                              type="button"
                              onClick={() => navigate(`/member/${rm.username || rm.id}`)}
                              className="flex items-center gap-2.5 p-2.5 rounded-lg border border-slate-200 bg-white hover:border-blue-300 text-left cursor-pointer"
                            >
                              <div className="w-8 h-8 rounded-full bg-emerald-50 text-emerald-700 font-bold text-xs flex items-center justify-center shrink-0">
                                {getInitials(rm.name)}
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-bold text-slate-900 truncate">
                                  {rm.name}
                                </p>
                                <p className="text-[11px] text-slate-500 truncate tabular-nums">
                                  {rm.memberNo} · {formatBnDate(rm.joinedAt)}
                                </p>
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 flex items-start gap-2.5 text-xs text-slate-600">
          <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            ইনভাইট লিংক থেকে নতুন কেউ বায়োডাটা জমা দিলে বা বায়োডাটা ফর্মে আপনার সদস্য নম্বর রেফারেন্স হিসেবে লিখলে র‍্যাংকিং স্বয়ংক্রিয়ভাবে আপডেট হয়।
          </p>
        </div>
      </div>
    </section>
  );
}
