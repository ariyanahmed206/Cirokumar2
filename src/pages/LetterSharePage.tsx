import { useEffect, useState } from 'react';
import { ArrowLeft, Download, Feather, MailOpen, Share2, User } from 'lucide-react';
import { MemberLetter } from '../types';
import { buildMemberLetterUrl, buildShareUrl } from '../utils/shareUrl';
import { ShareModal } from '../components/ShareAndPreview';
import { LetterPaperShowcase } from '../components/LetterStationery';
import { renderLetterCardOgDataUrl, renderLetterCardPngBlob } from '../utils/letterImageRenderer';
import { useStore } from '../context/StoreContext';

interface LetterSharePageProps {
  letterId: string;
  navigate: (path: string) => void;
}

export function LetterSharePage({ letterId, navigate }: LetterSharePageProps) {
  const { showToast } = useStore();
  const [letter, setLetter] = useState<MemberLetter | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [shareOpen, setShareOpen] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const [previewCardUrl, setPreviewCardUrl] = useState<string | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    void fetch(`/api/public/letter/${encodeURIComponent(letterId)}`, { cache: 'no-store' })
      .then((res) => res.json().then((body) => ({ ok: res.ok, body })))
      .then(({ ok, body }) => {
        if (cancelled) return;
        if (!ok || !body?.ok || !body.letter) {
          setError(body?.error || 'চিঠিটি পাওয়া যায়নি বা মুছে ফেলা হয়েছে');
          setLetter(null);
          return;
        }
        setLetter(body.letter as MemberLetter);
      })
      .catch(() => {
        if (!cancelled) {
          setError('চিঠিটি লোড করা যায়নি');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [letterId]);

  useEffect(() => {
    if (letter) {
      document.title = `${letter.recipientName}-কে ${letter.senderName}-এর চিঠি — চিরকুমার সংঘ বাংলাদেশ`;
    }
  }, [letter]);

  if (loading) {
    return (
      <section className="py-24 bg-[#0F1424] text-white min-h-[75vh]">
        <div className="max-w-xl mx-auto px-4 text-center space-y-3">
          <div className="w-8 h-8 border-2 border-indigo-400 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-medium text-slate-300">চিঠি লোড হচ্ছে...</p>
        </div>
      </section>
    );
  }

  if (!letter || error) {
    return (
      <section className="py-20 bg-[#0F1424] text-white min-h-[75vh]">
        <div className="max-w-xl mx-auto px-4 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-slate-800 text-slate-300 flex items-center justify-center mx-auto">
            <MailOpen className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-bold">চিঠি পাওয়া যায়নি</h1>
          <p className="text-sm text-slate-400">
            {error || 'এই চিঠিটি মুছে ফেলা হয়েছে অথবা লিংকটি সঠিক নয়।'}
          </p>
          <button
            type="button"
            onClick={() => navigate('/members')}
            className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-500 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>সদস্য তালিকায় যান</span>
          </button>
        </div>
      </section>
    );
  }

  const recipientSlug = letter.recipientUsername || letter.recipientMemberId;
  const recipientProfilePath = `/member/${encodeURIComponent(recipientSlug)}`;
  const recipientWritePath = `/letter/${encodeURIComponent(recipientSlug)}`;
  const recipientLetterUrl = buildMemberLetterUrl({
    id: letter.recipientMemberId,
    username: letter.recipientUsername,
  });
  const shareUrl = buildShareUrl(`/letter/${letter.id}`);
  const shareSummary = letter.replyText
    ? `প্রেরক ${letter.senderName}: "${letter.message.slice(0, 110)}"\n\n${letter.recipientName}-এর উত্তর: "${letter.replyText.slice(0, 110)}"`
    : `প্রেরক ${letter.senderName}: "${letter.message.slice(0, 160)}"`;

  const handleDownloadImage = async () => {
    setImageBusy(true);
    try {
      const blob = await renderLetterCardPngBlob(letter, recipientLetterUrl);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `chithi-${letter.recipientMemberNo || 'card'}-${letter.id.slice(-6)}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      showToast('চিঠির ছবি ডাউনলোড হয়েছে!');
    } catch {
      showToast('ছবি ডাউনলোড করা যায়নি', 'error');
    } finally {
      setImageBusy(false);
    }
  };

  const handleShareImageFile = async () => {
    setImageBusy(true);
    try {
      const blob = await renderLetterCardPngBlob(letter, recipientLetterUrl);
      const file = new File([blob], `chithi-${letter.id.slice(-6)}.png`, {
        type: 'image/png',
      });
      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [file] })
      ) {
        await navigator.share({
          files: [file],
          title: `${letter.recipientName}-কে ${letter.senderName}-এর চিঠি`,
          text: `${shareSummary}\n\nচিঠি লিখুন: ${recipientLetterUrl}`,
          url: shareUrl,
        });
        return;
      }
      // Fallback: download PNG automatically and inform user
      const dlUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = `chithi-${letter.id.slice(-6)}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(dlUrl), 4000);
      showToast('চিঠির ছবি ডাউনলোড হয়েছে — এখন সোশ্যাল মিডিয়ায় আপলোড/শেয়ার করতে পারবেন!');
    } catch {
      // ignore dismissed share sheet
    } finally {
      setImageBusy(false);
    }
  };

  const handleOpenShareModal = () => {
    setShareOpen(true);
    if (!previewCardUrl) {
      void renderLetterCardOgDataUrl(letter, recipientLetterUrl)
        .then((url) => setPreviewCardUrl(url))
        .catch(() => undefined);
    }
  };

  return (
    <section className="py-10 lg:py-14 bg-[#0F1424] text-white min-h-[82vh]">
      <div className="max-w-2xl mx-auto px-4 sm:px-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={() => navigate('/members')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs sm:text-sm font-semibold text-slate-200 bg-slate-800/80 border border-slate-700 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>ফিরে যান</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => navigate(recipientProfilePath)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs sm:text-sm font-semibold text-slate-200 bg-slate-800/80 border border-slate-700 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            >
              <User className="w-3.5 h-3.5 shrink-0" />
              <span>প্রোফাইল</span>
            </button>

            <button
              type="button"
              onClick={() => navigate(recipientWritePath)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs sm:text-sm font-semibold text-amber-200 bg-amber-950/60 border border-amber-700/60 hover:bg-amber-900/60 rounded-lg transition-colors cursor-pointer"
            >
              <Feather className="w-3.5 h-3.5 shrink-0" />
              <span>চিঠি লিখুন</span>
            </button>
          </div>
        </div>

        <LetterPaperShowcase
          designId={letter.designId}
          senderName={letter.senderName}
          recipientName={letter.recipientName}
          message={letter.message}
          replyText={letter.replyText}
          recipientLetterUrl={recipientLetterUrl}
          onOpenRecipientLink={() => navigate(recipientWritePath)}
        />

        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
          <button
            type="button"
            disabled={imageBusy}
            onClick={() => void handleDownloadImage()}
            className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-slate-100 bg-slate-800 border border-slate-700 hover:bg-slate-700 rounded-xl disabled:opacity-60 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>{imageBusy ? 'প্রস্তুত হচ্ছে...' : 'ছবি ডাউনলোড করুন (PNG)'}</span>
          </button>

          <button
            type="button"
            onClick={handleOpenShareModal}
            className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-xl cursor-pointer"
          >
            <Share2 className="w-4 h-4" />
            <span>সোশ্যাল মিডিয়ায় শেয়ার করুন</span>
          </button>
        </div>
      </div>

      <ShareModal
        isOpen={shareOpen}
        onClose={() => setShareOpen(false)}
        title={`${letter.recipientName}-কে ${letter.senderName}-এর চিঠি ও উত্তর`}
        summary={shareSummary}
        url={shareUrl}
        previewImageUrl={previewCardUrl || letter.cardImageUrl || undefined}
        onDownloadImage={handleDownloadImage}
        onShareImage={handleShareImageFile}
        imageBusy={imageBusy}
      />
    </section>
  );
}
