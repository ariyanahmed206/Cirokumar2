import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  FileText,
  Newspaper,
  Plus,
  Radio,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { OFFICIAL_SLOGANS } from '../data/seed';
import { HeadlineTickerSettings } from '../types';
import { formatBnDate, toBnDigits } from '../utils/bengali';
import { ConfirmActionModal } from './ConfirmActionModal';

const MAX_SLOGANS = 30;
const MAX_CUSTOM_HEADLINES = 25;

const DEFAULT_TICKER: HeadlineTickerSettings = {
  enabled: true,
  customHeadlines: [],
  selectedNoticeIds: [],
  selectedEventIds: [],
  selectedNewsIds: [],
  includeLatestNotices: true,
  includeLatestEvents: false,
  includeLatestNews: true,
};

function normalizeTickerState(raw?: HeadlineTickerSettings): HeadlineTickerSettings {
  if (!raw) return { ...DEFAULT_TICKER };
  return {
    enabled: raw.enabled !== false,
    customHeadlines: Array.isArray(raw.customHeadlines) ? raw.customHeadlines : [],
    selectedNoticeIds: Array.isArray(raw.selectedNoticeIds) ? raw.selectedNoticeIds : [],
    selectedEventIds: Array.isArray(raw.selectedEventIds) ? raw.selectedEventIds : [],
    selectedNewsIds: Array.isArray(raw.selectedNewsIds) ? raw.selectedNewsIds : [],
    includeLatestNotices: Boolean(raw.includeLatestNotices),
    includeLatestEvents: Boolean(raw.includeLatestEvents),
    includeLatestNews: Boolean(raw.includeLatestNews),
  };
}

interface AdminSlogansAndTickerManagerProps {
  section?: 'all' | 'slogans' | 'ticker';
}

export function AdminSlogansAndTickerManager({ section = 'all' }: AdminSlogansAndTickerManagerProps) {
  const { state, updateSettings, showToast } = useStore();

  // --- Slogans State ---
  const serverSlogans = useMemo(
    () => (state.settings.slogans && state.settings.slogans.length > 0 ? state.settings.slogans : OFFICIAL_SLOGANS),
    [state.settings.slogans],
  );
  const [slogans, setSlogans] = useState<string[]>(serverSlogans);
  const [newSlogan, setNewSlogan] = useState('');
  const [savingSlogans, setSavingSlogans] = useState(false);

  useEffect(() => {
    setSlogans(serverSlogans);
  }, [serverSlogans]);

  const slogansDirty = useMemo(
    () =>
      JSON.stringify(slogans.map((s) => s.trim()).filter(Boolean)) !==
      JSON.stringify(serverSlogans.map((s) => s.trim()).filter(Boolean)),
    [slogans, serverSlogans],
  );

  // --- Headline Ticker State ---
  const serverTicker = useMemo(
    () => normalizeTickerState(state.settings.headlineTicker),
    [state.settings.headlineTicker],
  );
  const [ticker, setTicker] = useState<HeadlineTickerSettings>(serverTicker);
  const [newHeadline, setNewHeadline] = useState('');
  const [sourceTab, setSourceTab] = useState<'notices' | 'events' | 'news'>('notices');
  const [savingTicker, setSavingTicker] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState<'slogans' | 'ticker' | null>(null);

  useEffect(() => {
    setTicker(serverTicker);
  }, [serverTicker]);

  const tickerDirty = useMemo(
    () => JSON.stringify(ticker) !== JSON.stringify(serverTicker),
    [ticker, serverTicker],
  );

  // --- Slogan Handlers ---
  const handleAddSlogan = () => {
    const trimmed = newSlogan.trim();
    if (!trimmed) return;
    if (slogans.length >= MAX_SLOGANS) {
      showToast(`সর্বোচ্চ ${toBnDigits(MAX_SLOGANS)}টি মূলমন্ত্র যোগ করা যাবে`, 'error');
      return;
    }
    setSlogans((prev) => [...prev, trimmed.slice(0, 300)]);
    setNewSlogan('');
  };

  const handleUpdateSlogan = (idx: number, val: string) => {
    setSlogans((prev) => prev.map((item, i) => (i === idx ? val.slice(0, 300) : item)));
  };

  const handleMoveSlogan = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= slogans.length) return;
    setSlogans((prev) => {
      const next = [...prev];
      const temp = next[idx];
      next[idx] = next[target];
      next[target] = temp;
      return next;
    });
  };

  const handleRemoveSlogan = (idx: number) => {
    if (slogans.length <= 1) {
      showToast('অন্তত একটি মূলমন্ত্র থাকতে হবে', 'error');
      return;
    }
    setSlogans((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSaveSlogans = async () => {
    const cleaned = slogans.map((s) => s.trim()).filter(Boolean).slice(0, MAX_SLOGANS);
    if (cleaned.length === 0) {
      showToast('অন্তত একটি বৈধ মূলমন্ত্র লিখুন', 'error');
      return;
    }
    setSavingSlogans(true);
    const ok = await updateSettings({ slogans: cleaned });
    setSavingSlogans(false);
    if (ok) {
      showToast(`মূলমন্ত্র (${toBnDigits(cleaned.length)}টি) সংরক্ষিত হয়েছে`);
    }
  };

  // --- Ticker Handlers ---
  const handleAddHeadline = () => {
    const trimmed = newHeadline.trim();
    if (!trimmed) return;
    if (ticker.customHeadlines.length >= MAX_CUSTOM_HEADLINES) {
      showToast(`সর্বোচ্চ ${toBnDigits(MAX_CUSTOM_HEADLINES)}টি কাস্টম শিরোনাম যোগ করা যাবে`, 'error');
      return;
    }
    setTicker((prev) => ({
      ...prev,
      customHeadlines: [...prev.customHeadlines, trimmed.slice(0, 240)],
    }));
    setNewHeadline('');
  };

  const handleRemoveHeadline = (idx: number) => {
    setTicker((prev) => ({
      ...prev,
      customHeadlines: prev.customHeadlines.filter((_, i) => i !== idx),
    }));
  };

  const toggleSelectedId = (field: 'selectedNoticeIds' | 'selectedEventIds' | 'selectedNewsIds', id: string) => {
    setTicker((prev) => {
      const current = prev[field];
      const exists = current.includes(id);
      return {
        ...prev,
        [field]: exists ? current.filter((x) => x !== id) : [...current, id],
      };
    });
  };

  const handleSaveTicker = async () => {
    const cleaned: HeadlineTickerSettings = {
      enabled: ticker.enabled,
      customHeadlines: ticker.customHeadlines.map((h) => h.trim()).filter(Boolean).slice(0, MAX_CUSTOM_HEADLINES),
      selectedNoticeIds: ticker.selectedNoticeIds,
      selectedEventIds: ticker.selectedEventIds,
      selectedNewsIds: ticker.selectedNewsIds,
      includeLatestNotices: Boolean(ticker.includeLatestNotices),
      includeLatestEvents: Boolean(ticker.includeLatestEvents),
      includeLatestNews: Boolean(ticker.includeLatestNews),
    };
    setSavingTicker(true);
    const ok = await updateSettings({ headlineTicker: cleaned });
    setSavingTicker(false);
    if (ok) {
      showToast('শিরোনাম (নিউজ টিকার) সংরক্ষিত হয়েছে');
    }
  };

  return (
    <>
      {/* Card A: Slogans Manager */}
      {section !== 'ticker' ? (
      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-blue-700" />
              <span>মূলমন্ত্র ব্যবস্থাপনা (হোমপেজ স্লাইডশো)</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              হোমপেজে প্রতি ২ সেকেন্ড পর পর মূলমন্ত্রগুলো স্লাইডশো আকারে পরিবর্তিত হবে। নতুন মূলমন্ত্র যোগ বা সম্পাদনা করুন।
            </p>
          </div>
          <span className="text-xs font-medium text-slate-500 tabular-nums">
            {toBnDigits(slogans.length)} / {toBnDigits(MAX_SLOGANS)}টি
          </span>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={newSlogan}
            onChange={(e) => setNewSlogan(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddSlogan();
              }
            }}
            maxLength={300}
            placeholder="নতুন মূলমন্ত্র লিখুন..."
            className="flex-1 px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
          />
          <button
            type="button"
            onClick={handleAddSlogan}
            disabled={!newSlogan.trim() || slogans.length >= MAX_SLOGANS}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[42px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>যোগ করুন</span>
          </button>
        </div>

        <div className="space-y-2">
          {slogans.map((slogan, idx) => (
            <div
              key={idx}
              className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2"
            >
              <span className="w-6 h-6 rounded bg-white border border-slate-200 text-[11px] font-bold text-slate-600 flex items-center justify-center shrink-0 tabular-nums">
                {toBnDigits(idx + 1)}
              </span>
              <input
                type="text"
                value={slogan}
                onChange={(e) => handleUpdateSlogan(idx, e.target.value)}
                maxLength={300}
                aria-label={`মূলমন্ত্র ${toBnDigits(idx + 1)}`}
                className="flex-1 min-w-0 px-2.5 py-1.5 text-sm text-slate-900 bg-white border border-slate-200 rounded focus:outline-none focus:border-blue-600"
              />
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => handleMoveSlogan(idx, -1)}
                  aria-label="উপরে নিন"
                  className="p-1.5 text-slate-500 hover:bg-white hover:text-slate-900 rounded disabled:opacity-30 cursor-pointer"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === slogans.length - 1}
                  onClick={() => handleMoveSlogan(idx, 1)}
                  aria-label="নিচে নিন"
                  className="p-1.5 text-slate-500 hover:bg-white hover:text-slate-900 rounded disabled:opacity-30 cursor-pointer"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleRemoveSlogan(idx)}
                  aria-label="মূলমন্ত্র মুছুন"
                  className="p-1.5 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setSlogans(OFFICIAL_SLOGANS)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>ডিফল্ট ৪টি মূলমন্ত্র ফিরুন</span>
          </button>
          <button
            type="button"
            disabled={savingSlogans || !slogansDirty}
            onClick={() => setConfirmTarget('slogans')}
            className="px-5 py-2 min-h-[40px] text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
          >
            {savingSlogans ? 'সেভ হচ্ছে...' : 'মূলমন্ত্র সংরক্ষণ করুন'}
          </button>
        </div>
      </div>
      ) : null}

      {/* Card B: Headline Ticker Manager */}
      {section !== 'slogans' ? (
      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Radio className="w-4 h-4 text-red-600" />
              <span>শিরোনাম (নিউজ টিকার) ব্যবস্থাপনা</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              হোমপেজের মূলমন্ত্রের উপরে নিউজ চ্যানেলের মতো ডানে থেকে বামে শিরোনাম চলবে। কাস্টম শিরোনাম লিখুন বা নোটিশ, ইভেন্ট ও নিউজ সিলেক্ট করুন।
            </p>
          </div>
          <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={ticker.enabled}
              onChange={(e) => setTicker((prev) => ({ ...prev, enabled: e.target.checked }))}
              className="w-4 h-4 rounded text-blue-700"
            />
            <span>হোমপেজে শিরোনাম চালু রাখুন</span>
          </label>
        </div>

        {/* Custom Headlines Section */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wide">
              কাস্টম শিরোনাম ({toBnDigits(ticker.customHeadlines.length)}টি)
            </h3>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={newHeadline}
              onChange={(e) => setNewHeadline(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddHeadline();
                }
              }}
              maxLength={240}
              placeholder="কাস্টম শিরোনাম লিখুন (যেমন: নতুন সদস্য সংগ্রহ চলছে...)"
              className="flex-1 px-3 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
            <button
              type="button"
              onClick={handleAddHeadline}
              disabled={!newHeadline.trim() || ticker.customHeadlines.length >= MAX_CUSTOM_HEADLINES}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[42px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>শিরোনাম যোগ</span>
            </button>
          </div>

          {ticker.customHeadlines.length > 0 ? (
            <ul className="space-y-1.5">
              {ticker.customHeadlines.map((line, idx) => (
                <li
                  key={`${idx}-${line.slice(0, 20)}`}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-800"
                >
                  <span className="truncate">{line}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveHeadline(idx)}
                    aria-label="শিরোনাম মুছুন"
                    className="p-1 text-red-600 hover:bg-red-50 rounded shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-400">কোনো কাস্টম শিরোনাম যোগ করা হয়নি।</p>
          )}
        </div>

        {/* Auto Latest & Specific Selection */}
        <div className="pt-3 border-t border-slate-100 space-y-3">
          <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wide">
            নোটিশ, ইভেন্ট ও নিউজ থেকে হেডলাইন নির্বাচন
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <label className="flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-medium text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(ticker.includeLatestNotices)}
                onChange={(e) =>
                  setTicker((prev) => ({ ...prev, includeLatestNotices: e.target.checked }))
                }
                className="w-4 h-4 rounded text-blue-700"
              />
              <span>সর্বশেষ ৩টি নোটিশ অটো দেখাও</span>
            </label>
            <label className="flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-medium text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(ticker.includeLatestEvents)}
                onChange={(e) =>
                  setTicker((prev) => ({ ...prev, includeLatestEvents: e.target.checked }))
                }
                className="w-4 h-4 rounded text-blue-700"
              />
              <span>সর্বশেষ ৩টি ইভেন্ট অটো দেখাও</span>
            </label>
            <label className="flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-medium text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(ticker.includeLatestNews)}
                onChange={(e) =>
                  setTicker((prev) => ({ ...prev, includeLatestNews: e.target.checked }))
                }
                className="w-4 h-4 rounded text-blue-700"
              />
              <span>সর্বশেষ ৩টি নিউজ অটো দেখাও</span>
            </label>
          </div>

          {/* Source Picker Tabs */}
          <div className="rounded-lg border border-slate-200 overflow-hidden">
            <div className="flex border-b border-slate-200 bg-slate-50">
              <button
                type="button"
                onClick={() => setSourceTab('notices')}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                  sourceTab === 'notices'
                    ? 'border-blue-700 bg-white text-blue-700'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>নোটিশ ({toBnDigits(ticker.selectedNoticeIds.length)} নির্বাচিত)</span>
              </button>
              <button
                type="button"
                onClick={() => setSourceTab('events')}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                  sourceTab === 'events'
                    ? 'border-blue-700 bg-white text-blue-700'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>ইভেন্ট ({toBnDigits(ticker.selectedEventIds.length)} নির্বাচিত)</span>
              </button>
              <button
                type="button"
                onClick={() => setSourceTab('news')}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                  sourceTab === 'news'
                    ? 'border-blue-700 bg-white text-blue-700'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                <Newspaper className="w-3.5 h-3.5" />
                <span>নিউজ ({toBnDigits(ticker.selectedNewsIds.length)} নির্বাচিত)</span>
              </button>
            </div>

            <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 bg-white">
              {sourceTab === 'notices' &&
                (state.notices.length === 0 ? (
                  <p className="p-4 text-xs text-slate-500 text-center">কোনো নোটিশ নেই।</p>
                ) : (
                  state.notices.map((n) => (
                    <label
                      key={n.id}
                      className="flex items-start gap-2.5 px-3.5 py-2.5 hover:bg-slate-50 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={ticker.selectedNoticeIds.includes(n.id)}
                        onChange={() => toggleSelectedId('selectedNoticeIds', n.id)}
                        className="mt-0.5 w-4 h-4 rounded text-blue-700 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs sm:text-sm font-medium text-slate-900 truncate">{n.title}</p>
                        <p className="text-[11px] text-slate-500">{formatBnDate(n.date)}</p>
                      </div>
                    </label>
                  ))
                ))}

              {sourceTab === 'events' &&
                (state.events.length === 0 ? (
                  <p className="p-4 text-xs text-slate-500 text-center">কোনো ইভেন্ট নেই।</p>
                ) : (
                  state.events.map((ev) => (
                    <label
                      key={ev.id}
                      className="flex items-start gap-2.5 px-3.5 py-2.5 hover:bg-slate-50 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={ticker.selectedEventIds.includes(ev.id)}
                        onChange={() => toggleSelectedId('selectedEventIds', ev.id)}
                        className="mt-0.5 w-4 h-4 rounded text-blue-700 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs sm:text-sm font-medium text-slate-900 truncate">{ev.title}</p>
                        <p className="text-[11px] text-slate-500">
                          {formatBnDate(ev.date)} {ev.location ? `· ${ev.location}` : ''}
                        </p>
                      </div>
                    </label>
                  ))
                ))}

              {sourceTab === 'news' &&
                (state.news.length === 0 ? (
                  <p className="p-4 text-xs text-slate-500 text-center">কোনো নিউজ নেই।</p>
                ) : (
                  state.news.map((nw) => (
                    <label
                      key={nw.id}
                      className="flex items-start gap-2.5 px-3.5 py-2.5 hover:bg-slate-50 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={ticker.selectedNewsIds.includes(nw.id)}
                        onChange={() => toggleSelectedId('selectedNewsIds', nw.id)}
                        className="mt-0.5 w-4 h-4 rounded text-blue-700 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs sm:text-sm font-medium text-slate-900 truncate">{nw.title}</p>
                        <p className="text-[11px] text-slate-500">
                          {formatBnDate(nw.publishedAt)} {nw.category ? `· ${nw.category}` : ''}
                        </p>
                      </div>
                    </label>
                  ))
                ))}
            </div>
          </div>
        </div>

        <div className="pt-2 border-t border-slate-100 flex items-center justify-end">
          <button
            type="button"
            disabled={savingTicker || !tickerDirty}
            onClick={() => setConfirmTarget('ticker')}
            className="px-5 py-2 min-h-[40px] text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
          >
            {savingTicker ? 'সেভ হচ্ছে...' : 'শিরোনাম সংরক্ষণ করুন'}
          </button>
        </div>
      </div>
      ) : null}

      <ConfirmActionModal
        open={confirmTarget !== null}
        title={
          confirmTarget === 'slogans'
            ? 'মূলমন্ত্র সংশোধন নিশ্চিত করুন'
            : 'নিউজ টিকার সংশোধন নিশ্চিত করুন'
        }
        message={
          confirmTarget === 'slogans'
            ? 'আপনি কি পরিবর্তিত মূলমন্ত্রগুলো সংরক্ষণ করতে চান?'
            : 'আপনি কি শিরোনাম (নিউজ টিকার) সেটিংস সংরক্ষণ করতে চান?'
        }
        busyLabel="সেভ হচ্ছে..."
        busy={savingSlogans || savingTicker}
        onCancel={() => setConfirmTarget(null)}
        onConfirm={async () => {
          if (confirmTarget === 'slogans') {
            await handleSaveSlogans();
          } else if (confirmTarget === 'ticker') {
            await handleSaveTicker();
          }
          setConfirmTarget(null);
        }}
      />
    </>
  );
}
