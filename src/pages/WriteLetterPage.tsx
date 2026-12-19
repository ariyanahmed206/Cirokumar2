import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Check, CheckCircle2, Feather, Send, Share2, User } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { LetterDesignId } from '../types';
import { getInitials, toBnDigits } from '../utils/bengali';
import { buildMemberLetterUrl } from '../utils/shareUrl';
import { ResilientImage } from '../components/ResilientImage';
import { ShareModal } from '../components/ShareAndPreview';
import { LETTER_DESIGNS, LetterPaperEditor } from '../components/LetterStationery';
import { renderLetterCardOgDataUrl } from '../utils/letterImageRenderer';

interface WriteLetterPageProps {
  memberRef: string;
  navigate: (path: string) => void;
}

interface RecipientInfo {
  id: string;
  memberNo: string;
  name: string;
  profession: string;
  area: string;
  photoVisible: boolean;
  photoUrl?: string;
  username?: string;
}

export function WriteLetterPage({ memberRef, navigate }: WriteLetterPageProps) {
  const { state, isBootstrapping, sendPublicMemberLetter, showToast } = useStore();
  const decodedRef = useMemo(() => decodeURIComponent(memberRef || '').trim(), [memberRef]);
  const cleanRefLower = useMemo(() => decodedRef.replace(/^@+/, '').toLowerCase(), [decodedRef]);

  const localMatch = useMemo<RecipientInfo | null>(() => {
    const found = state.members.find(
      (m) =>
        m.id === decodedRef ||
        m.memberNo.toLowerCase() === cleanRefLower ||
        (m.username && m.username.toLowerCase() === cleanRefLower),
    );
    if (!found) return null;
    return {
      id: found.id,
      memberNo: found.memberNo,
      name: found.name,
      profession: found.profession,
      area: found.area,
      photoVisible: found.photoVisible,
      photoUrl: found.photoUrl,
      username: found.username,
    };
  }, [state.members, decodedRef, cleanRefLower]);

  const [fetchedRecipient, setFetchedRecipient] = useState<RecipientInfo | null>(null);
  const [fetching, setFetching] = useState(false);

  const [designId, setDesignId] = useState<LetterDesignId>('notebook');
  const [message, setMessage] = useState('');
  const [senderName, setSenderName] = useState('');
  const [sending, setSending] = useState(false);
  const [sentDone, setSentDone] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);

  const recipient = localMatch || fetchedRecipient;

  useEffect(() => {
    if (localMatch || !decodedRef) return;
    let cancelled = false;
    setFetching(true);
    void fetch(`/api/public/letter-recipient/${encodeURIComponent(decodedRef)}`, {
      cache: 'no-store',
    })
      .then((res) => res.json().then((body) => ({ ok: res.ok, body })))
      .then(({ ok, body }) => {
        if (cancelled) return;
        if (ok && body?.ok && body.recipient) {
          setFetchedRecipient(body.recipient as RecipientInfo);
        } else {
          setFetchedRecipient(null);
        }
      })
      .catch(() => {
        if (!cancelled) setFetchedRecipient(null);
      })
      .finally(() => {
        if (!cancelled) setFetching(false);
      });
    return () => {
      cancelled = true;
    };
  }, [localMatch, decodedRef]);

  useEffect(() => {
    if (recipient) {
      document.title = `${recipient.name}-কে চিঠি লিখুন — চিরকুমার সংঘ বাংলাদেশ`;
    }
  }, [recipient]);

  if ((isBootstrapping || fetching) && !recipient) {
    return (
      <section className="min-h-[78vh] bg-[#0F1424] text-white py-24">
        <div className="max-w-xl mx-auto px-4 text-center space-y-3">
          <div className="w-8 h-8 border-2 border-indigo-400 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm text-slate-300">চিঠির পাতা প্রস্তুত হচ্ছে...</p>
        </div>
      </section>
    );
  }

  if (!recipient) {
    return (
      <section className="min-h-[78vh] bg-[#0F1424] text-white py-20">
        <div className="max-w-lg mx-auto px-4 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-slate-800 text-slate-300 flex items-center justify-center mx-auto">
            <Feather className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-bold">সদস্য পাওয়া যায়নি</h1>
          <p className="text-sm text-slate-400">
            এই চিঠি লিংকটি সঠিক নয় অথবা সদস্যটি খুঁজে পাওয়া যায়নি।
          </p>
          <button
            type="button"
            onClick={() => navigate('/members')}
            className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>সদস্য তালিকায় ফিরুন</span>
          </button>
        </div>
      </section>
    );
  }

  const letterLink = buildMemberLetterUrl(recipient);
  const profilePath = `/member/${encodeURIComponent(recipient.username || recipient.id)}`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanMsg = message.trim();
    const cleanSender = senderName.trim();

    if (!cleanMsg) {
      showToast('অনুগ্রহ করে আপনার চিঠির বার্তা লিখুন', 'error');
      return;
    }
    if (!cleanSender) {
      showToast('অনুগ্রহ করে ইতি-এর পর আপনার নাম লিখুন', 'error');
      return;
    }

    setSending(true);
    try {
      const cardImageDataUrl = await renderLetterCardOgDataUrl(
        {
          senderName: cleanSender,
          recipientName: recipient.name,
          message: cleanMsg,
          designId,
        },
        letterLink,
      ).catch(() => undefined);
      const res = await sendPublicMemberLetter(
        recipient.id,
        cleanSender,
        cleanMsg,
        designId,
        cardImageDataUrl,
      );
      if (!res.ok) {
        showToast(res.error || 'চিঠি পাঠানো যায়নি', 'error');
        return;
      }
      setSentDone(true);
      setMessage('');
      showToast(`${recipient.name}-কে চিঠি পাঠানো হয়েছে!`);
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="min-h-[82vh] bg-[#0F1424] text-white py-8 sm:py-12">
      <div className="max-w-2xl mx-auto px-4 sm:px-6 space-y-6">
        {/* Compact Top Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={() => navigate('/members')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs sm:text-sm font-semibold text-slate-200 bg-slate-800/80 border border-slate-700 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>ফিরে যান</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs sm:text-sm font-semibold text-slate-200 bg-slate-800/80 border border-slate-700 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5 shrink-0" />
              <span>শেয়ার</span>
            </button>
            <button
              type="button"
              onClick={() => navigate(profilePath)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs sm:text-sm font-semibold text-indigo-200 bg-indigo-950/70 border border-indigo-700/60 hover:bg-indigo-900/70 rounded-lg transition-colors cursor-pointer"
            >
              <User className="w-3.5 h-3.5 shrink-0" />
              <span>প্রোফাইল</span>
            </button>
          </div>
        </div>

        {/* Recipient Identity Card */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/75 p-4 sm:p-5 flex items-center gap-3.5">
          {recipient.photoVisible && recipient.photoUrl ? (
            <ResilientImage
              src={recipient.photoUrl}
              alt={recipient.name}
              className="w-14 h-14 rounded-full object-cover border-2 border-indigo-400/60 bg-slate-800 shrink-0"
            />
          ) : (
            <div className="w-14 h-14 rounded-full bg-indigo-600/30 border border-indigo-400/40 text-indigo-200 font-bold text-lg flex items-center justify-center shrink-0">
              {getInitials(recipient.name)}
            </div>
          )}
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="text-xs font-medium text-indigo-300">চিরকুমার চিঠি · গোপন ও খোলা বার্তা</p>
            <h1 className="text-lg sm:text-xl font-bold text-white truncate">
              {recipient.name}-কে চিঠি লিখুন
            </h1>
            <p className="text-xs text-slate-400 truncate tabular-nums">
              সদস্য নং: {recipient.memberNo}
              {recipient.username ? ` · @${recipient.username}` : ''}
              {recipient.area ? ` · ${recipient.area}` : ''}
            </p>
          </div>
        </div>

        {sentDone ? (
          <div className="rounded-2xl border border-emerald-500/30 bg-slate-900/90 p-8 text-center space-y-5">
            <div className="w-14 h-14 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <div className="space-y-2">
              <h2 className="text-xl sm:text-2xl font-bold text-white">
                চিঠি সফলভাবে পাঠানো হয়েছে!
              </h2>
              <p className="text-sm text-slate-300 max-w-md mx-auto leading-relaxed">
                আপনার চিঠিটি {recipient.name}-এর ড্যাশবোর্ডে পৌঁছে গেছে। তিনি চিঠিটি পড়ে চাইলে উত্তর লিখে সোশ্যাল মিডিয়ায় শেয়ার করতে পারবেন।
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setSentDone(false)}
                className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg cursor-pointer"
              >
                <Feather className="w-4 h-4" />
                <span>আরেকটি চিঠি লিখুন</span>
              </button>
              <button
                type="button"
                onClick={() => navigate(profilePath)}
                className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] text-sm font-semibold text-slate-200 bg-slate-800 border border-slate-700 hover:bg-slate-700 rounded-lg cursor-pointer"
              >
                <span>প্রোফাইলে যান</span>
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Stationery Design Picker */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-300">
                কাগজের ডিজাইন পছন্দ করুন:
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {LETTER_DESIGNS.map((d) => {
                  const active = designId === d.id;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setDesignId(d.id)}
                      className={`flex items-center gap-2 px-2.5 py-2 min-h-[40px] rounded-xl border text-left transition-all cursor-pointer ${
                        active
                          ? 'border-indigo-400 bg-indigo-600/25 text-white shadow-xs'
                          : 'border-slate-700/80 bg-slate-900/70 text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      <span
                        className="w-5 h-5 rounded-md border border-white/25 shrink-0 flex items-center justify-center"
                        style={{
                          background: `linear-gradient(135deg, ${d.swatchBg} 65%, ${d.swatchAccent} 100%)`,
                        }}
                      >
                        {active ? <Check className="w-3 h-3 text-slate-900 drop-shadow-xs" /> : null}
                      </span>
                      <span className="text-xs font-semibold truncate">{d.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live Editable Chithi Paper */}
            <LetterPaperEditor
              designId={designId}
              message={message}
              onMessageChange={setMessage}
              senderName={senderName}
              onSenderNameChange={setSenderName}
              recipientName={recipient.name}
            />

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <p className="text-xs text-slate-400 tabular-nums">
                অক্ষর: {toBnDigits(message.length)} / {toBnDigits(2000)}
              </p>

              <button
                type="submit"
                disabled={sending || !message.trim()}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 min-h-[46px] text-sm font-bold text-white bg-indigo-600 hover:bg-indigo-500 rounded-xl disabled:opacity-50 transition-colors cursor-pointer shadow-lg shadow-indigo-950/50"
              >
                <Send className="w-4 h-4" />
                <span>{sending ? 'চিঠি পাঠানো হচ্ছে...' : 'চিঠি পাঠান'}</span>
              </button>
            </div>
          </form>
        )}

        {/* Recipient Chithi Link Footer */}
        <div className="pt-4 border-t border-slate-800/80 text-center space-y-1">
          <p className="text-[11px] text-slate-400">এই সদস্যের চিঠি লিখুন লিংক:</p>
          <p className="text-xs font-mono text-indigo-300 break-all">{letterLink}</p>
        </div>
      </div>

      <ShareModal
        isOpen={shareOpen}
        onClose={() => setShareOpen(false)}
        title={`${recipient.name}-কে চিঠি লিখুন`}
        summary={`${recipient.name}-কে গোপন বা খোলা চিঠি পাঠাতে নিচের লিংকে যান:`}
        url={letterLink}
      />
    </section>
  );
}
