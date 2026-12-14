import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Lock,
  MessageSquareText,
  Share2,
  Vote,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatBnDate, toBnDigits } from '../utils/bengali';
import { buildShareUrl } from '../utils/shareUrl';
import { PollItem } from '../types';
import { ShareModal } from '../components/ShareAndPreview';

interface PollsPageProps {
  navigate: (path: string) => void;
}

const VOTED_POLLS_KEY = 'cksb_voted_polls_v1';

function loadVotedMap(): Record<string, { optionId: string; memberNo: string }> {
  try {
    const raw = localStorage.getItem(VOTED_POLLS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveVotedRecord(pollId: string, optionId: string, memberNo: string) {
  try {
    const current = loadVotedMap();
    current[pollId] = { optionId, memberNo };
    localStorage.setItem(VOTED_POLLS_KEY, JSON.stringify(current));
  } catch {
    // ignore
  }
}

export function PollsPage({ navigate }: PollsPageProps) {
  const { state, isBootstrapping, votePoll, showToast } = useStore();
  const polls = state.polls || [];

  const [filter, setFilter] = useState<'all' | 'active' | 'closed'>('all');
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>({});
  const [memberNos, setMemberNos] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem('cksb_last_member_no');
      return saved ? ({ _default: saved } as Record<string, string>) : {};
    } catch {
      return {} as Record<string, string>;
    }
  });
  const [comments, setComments] = useState<Record<string, string>>({});
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [votedMap, setVotedMap] = useState<Record<string, { optionId: string; memberNo: string }>>(
    () => loadVotedMap(),
  );
  const [sharePoll, setSharePoll] = useState<PollItem | null>(null);

  const filteredPolls = useMemo(() => {
    if (filter === 'active') return polls.filter((p) => p.status === 'active');
    if (filter === 'closed') return polls.filter((p) => p.status === 'closed');
    return polls;
  }, [polls, filter]);

  const activeCount = polls.filter((p) => p.status === 'active').length;

  const handleVoteSubmit = async (poll: PollItem) => {
    const optionId = selectedOptions[poll.id];
    const memberNo = (memberNos[poll.id] ?? memberNos._default ?? '').trim();
    const comment = (comments[poll.id] || '').trim();

    if (!optionId) {
      showToast('অনুগ্রহ করে যেকোনো একটি অপশন নির্বাচন করুন', 'error');
      return;
    }
    if (!memberNo) {
      showToast('ভোট দিতে আপনার সদস্য নম্বর লিখুন (যেমন: CKS-239)', 'error');
      return;
    }

    setSubmittingId(poll.id);
    const res = await votePoll(poll.id, { optionId, memberNo, comment });
    setSubmittingId(null);

    if (!res.ok) {
      showToast(res.error || 'ভোট দেওয়া যায়নি', 'error');
      return;
    }

    const finalNo = res.memberNo || memberNo;
    try {
      localStorage.setItem('cksb_last_member_no', finalNo);
    } catch {
      // ignore
    }
    saveVotedRecord(poll.id, optionId, finalNo);
    setVotedMap(loadVotedMap());
    setComments((prev) => ({ ...prev, [poll.id]: '' }));
    showToast(
      `ধন্যবাদ ${res.memberName || ''}! আপনার ভোট ও মতামত সফলভাবে সংরক্ষিত হয়েছে।`,
    );
  };

  return (
    <section className="py-12 lg:py-16 bg-slate-50/60 min-h-[75vh]">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200">
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-blue-700 tabular-nums">
              চলমান ভোট: {toBnDigits(activeCount)} টি · মোট পোল: {toBnDigits(polls.length)} টি
            </p>
            <h1 className="text-3xl font-bold text-slate-900 tracking-tight flex items-center gap-2.5">
              <Vote className="w-7 h-7 text-blue-700" />
              <span>সদস্যদের ভোট ও মতামত</span>
            </h1>
            <p className="text-sm text-slate-600">
              ট্যুর, মাসিক আড্ডা ও সংগঠনের গুরুত্বপূর্ণ সিদ্ধান্তে আপনার সদস্য নম্বর দিয়ে ভোট ও মতামত দিন।
            </p>
          </div>

          <button
            type="button"
            onClick={() => navigate('/members')}
            className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer self-start sm:self-auto"
          >
            নিজের সদস্য নম্বর খুঁজুন →
          </button>
        </div>

        {/* Filter Tabs */}
        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          {(
            [
              { id: 'all', label: `সব (${toBnDigits(polls.length)})` },
              { id: 'active', label: `চলমান (${toBnDigits(activeCount)})` },
              { id: 'closed', label: `সমাপ্ত (${toBnDigits(polls.length - activeCount)})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-4 py-1.5 min-h-[36px] text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                filter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {isBootstrapping && polls.length === 0 ? (
          <div className="space-y-4">
            {[0, 1].map((i) => (
              <div key={i} className="rounded-xl border border-slate-200 bg-white p-6 space-y-3 animate-pulse">
                <div className="h-5 w-2/3 bg-slate-200 rounded" />
                <div className="h-10 w-full bg-slate-100 rounded" />
                <div className="h-10 w-full bg-slate-100 rounded" />
              </div>
            ))}
          </div>
        ) : filteredPolls.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-12 text-center space-y-2">
            <Vote className="w-8 h-8 text-slate-400 mx-auto" />
            <h2 className="text-base font-semibold text-slate-900">
              {filter === 'active'
                ? 'এই মুহূর্তে কোনো চলমান ভোট নেই'
                : 'এখনও কোনো পোল তৈরি করা হয়নি'}
            </h2>
            <p className="text-sm text-slate-600">
              সংগঠনের পরবর্তী সিদ্ধান্ত বা ট্যুরের জন্য এডমিন পোল চালু করলে এখানে দেখতে পাবেন।
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {filteredPolls.map((poll) => {
              const myVote = votedMap[poll.id];
              const isActive = poll.status === 'active';
              const pickedOptionId = selectedOptions[poll.id] || myVote?.optionId || '';
              const showResults = !isActive || Boolean(myVote) || poll.totalVotes > 0;
              const currentMemberNo = memberNos[poll.id] ?? memberNos._default ?? '';

              return (
                <article
                  key={poll.id}
                  className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-7 space-y-5 shadow-2xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1.5 flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {isActive ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse" />
                            ভোট চলছে
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold border border-slate-200">
                            <Lock className="w-3 h-3" />
                            ভোট সমাপ্ত
                          </span>
                        )}
                        <span className="text-slate-500 tabular-nums">
                          মোট ভোট: <strong className="text-slate-800">{toBnDigits(poll.totalVotes)}</strong> টি
                        </span>
                        {poll.closesAt ? (
                          <span className="inline-flex items-center gap-1 text-slate-500 tabular-nums">
                            <Clock className="w-3.5 h-3.5" />
                            শেষ তারিখ: {formatBnDate(poll.closesAt)}
                          </span>
                        ) : null}
                      </div>
                      <h2 className="text-lg sm:text-xl font-bold text-slate-900 leading-snug">
                        {poll.question}
                      </h2>
                      {poll.description ? (
                        <p className="text-sm text-slate-600 leading-relaxed whitespace-pre-line">
                          {poll.description}
                        </p>
                      ) : null}
                    </div>

                    <button
                      type="button"
                      onClick={() => setSharePoll(poll)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 cursor-pointer shrink-0"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>শেয়ার</span>
                    </button>
                  </div>

                  {/* Poll Options */}
                  <div className="space-y-2.5">
                    {poll.options.map((opt) => {
                      const pct =
                        poll.totalVotes > 0
                          ? Math.round((opt.votes / poll.totalVotes) * 100)
                          : 0;
                      const isPicked = pickedOptionId === opt.id;
                      const isMyVotedChoice = myVote?.optionId === opt.id;

                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={!isActive || Boolean(myVote)}
                          onClick={() =>
                            setSelectedOptions((prev) => ({ ...prev, [poll.id]: opt.id }))
                          }
                          className={`relative w-full text-left rounded-xl border p-3.5 transition-all overflow-hidden ${
                            isPicked
                              ? 'border-blue-700 bg-blue-50/40 ring-2 ring-blue-700/15'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          } ${!isActive || myVote ? 'cursor-default' : 'cursor-pointer'}`}
                        >
                          {showResults ? (
                            <div
                              className={`absolute inset-y-0 left-0 transition-all duration-500 ${
                                isMyVotedChoice ? 'bg-blue-100/80' : 'bg-slate-100/90'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          ) : null}

                          <div className="relative z-10 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                                  isPicked
                                    ? 'border-blue-700 bg-blue-700'
                                    : 'border-slate-400 bg-white'
                                }`}
                              >
                                {isPicked ? <span className="w-1.5 h-1.5 rounded-full bg-white" /> : null}
                              </span>
                              <span className="text-sm font-semibold text-slate-900 break-words">
                                {opt.text}
                              </span>
                              {isMyVotedChoice ? (
                                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-700 shrink-0">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  আপনার ভোট
                                </span>
                              ) : null}
                            </div>

                            {showResults ? (
                              <span className="text-xs font-bold text-slate-700 tabular-nums shrink-0">
                                {toBnDigits(pct)}% ({toBnDigits(opt.votes)})
                              </span>
                            ) : null}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Vote Submission Form (shown if active and user hasn't voted from this device) */}
                  {isActive && !myVote ? (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                        <div className="sm:col-span-4">
                          <label
                            htmlFor={`poll-mem-${poll.id}`}
                            className="block text-xs font-semibold text-slate-700 mb-1"
                          >
                            আপনার সদস্য নম্বর *
                          </label>
                          <input
                            id={`poll-mem-${poll.id}`}
                            type="text"
                            value={currentMemberNo}
                            onChange={(e) =>
                              setMemberNos((prev) => ({ ...prev, [poll.id]: e.target.value }))
                            }
                            placeholder="যেমন: CKS-239 বা 239"
                            className="w-full px-3 py-2 min-h-[40px] text-sm bg-white border border-slate-300 rounded-lg focus:border-blue-700 focus:outline-none uppercase tabular-nums"
                          />
                        </div>
                        <div className="sm:col-span-8">
                          <label
                            htmlFor={`poll-cmt-${poll.id}`}
                            className="block text-xs font-semibold text-slate-700 mb-1"
                          >
                            আপনার মতামত / পরামর্শ (ঐচ্ছিক)
                          </label>
                          <input
                            id={`poll-cmt-${poll.id}`}
                            type="text"
                            maxLength={240}
                            value={comments[poll.id] || ''}
                            onChange={(e) =>
                              setComments((prev) => ({ ...prev, [poll.id]: e.target.value }))
                            }
                            placeholder="কেন এই অপশনটি বেছে নিলেন বা কোনো পরামর্শ থাকলে লিখুন..."
                            className="w-full px-3 py-2 min-h-[40px] text-sm bg-white border border-slate-300 rounded-lg focus:border-blue-700 focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[11px] text-slate-500">
                          প্রতি সদস্য নম্বর দিয়ে একটি পোলে একবারই ভোট দেওয়া যাবে।
                        </p>
                        <button
                          type="button"
                          disabled={submittingId === poll.id}
                          onClick={() => handleVoteSubmit(poll)}
                          className="inline-flex items-center gap-1.5 px-5 py-2 min-h-[40px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                        >
                          <Vote className="w-3.5 h-3.5" />
                          <span>
                            {submittingId === poll.id ? 'জমা হচ্ছে...' : 'ভোট নিশ্চিত করুন'}
                          </span>
                        </button>
                      </div>
                    </div>
                  ) : myVote ? (
                    <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 flex items-center gap-2 text-xs text-blue-900">
                      <CheckCircle2 className="w-4 h-4 text-blue-700 shrink-0" />
                      <span>
                        সদস্য নম্বর <strong>{myVote.memberNo}</strong> থেকে আপনার ভোট ইতিমধ্যে গৃহীত হয়েছে।
                      </span>
                    </div>
                  ) : null}

                  {/* Member Comments Section */}
                  {poll.comments && poll.comments.length > 0 ? (
                    <div className="pt-3 border-t border-slate-100 space-y-2.5">
                      <p className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                        <MessageSquareText className="w-3.5 h-3.5 text-blue-700" />
                        <span>সদস্যদের মতামত ({toBnDigits(poll.comments.length)})</span>
                      </p>
                      <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                        {poll.comments.map((c) => (
                          <div
                            key={c.id}
                            className="rounded-lg bg-slate-50 border border-slate-200/80 px-3.5 py-2.5 text-xs space-y-1"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-bold text-slate-900">
                                {c.memberName}{' '}
                                <span className="font-normal text-slate-500">({c.memberNo})</span>
                              </span>
                              <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-medium border border-blue-200/70">
                                {c.optionText}
                              </span>
                            </div>
                            <p className="text-slate-700 leading-relaxed">{c.comment}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </div>

      <ShareModal
        isOpen={Boolean(sharePoll)}
        onClose={() => setSharePoll(null)}
        title={sharePoll?.question || ''}
        summary="চিরকুমার সংঘ বাংলাদেশ-এর এই ভোটে আপনার মতামত দিন।"
        url={buildShareUrl('/polls')}
      />
    </section>
  );
}
