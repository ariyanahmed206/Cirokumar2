import React, { useState } from 'react';
import {
  ArrowRight,
  Award,
  Download,
  ImagePlus,
  KeyRound,
  LogIn,
  MessageCircle,
  Play,
  PlayCircle,
  UserCog,
  UserPlus,
} from 'lucide-react';
import { VideoGuideModal } from '../components/VideoGuideModal';
import { toBnDigits } from '../utils/bengali';

interface GuidelinesPageProps {
  navigate: (path: string) => void;
}

interface GuideItem {
  id: string;
  title: string;
  subtitle: string;
  stepsSummary: string;
  videoSrc: string;
  downloadName: string;
  durationLabel: string;
  actionLabel: string;
  actionPath?: string;
  openLiveChat?: boolean;
  icon: React.ComponentType<{ className?: string }>;
  cardTone: string;
  iconTone: string;
  badgeTone: string;
  btnTone: string;
}

const GUIDE_ITEMS: GuideItem[] = [
  {
    id: 'biodata',
    title: 'হোমপেজ থেকে বায়োডাটা জমা দেওয়ার নিয়ম',
    subtitle: 'নতুন সদস্য হিসেবে নিবন্ধন, ছবি আপলোড ও ইউনিক CKS সদস্য নম্বর তৈরি।',
    stepsSummary: 'মাত্র ২টি সহজ ধাপ',
    videoSrc: '/downloads/how-to-submit-biodata.mp4?v=3',
    downloadName: 'how-to-submit-biodata.mp4',
    durationLabel: 'নতুন সদস্য',
    actionLabel: 'বায়োডাটা ফর্ম খুলুন',
    actionPath: '/biodata',
    icon: UserPlus,
    cardTone: 'bg-blue-50/70 border-blue-200 hover:border-blue-400',
    iconTone: 'bg-blue-700 text-white',
    badgeTone: 'bg-blue-100 text-blue-800',
    btnTone: 'bg-blue-700 hover:bg-blue-800 text-white',
  },
  {
    id: 'login',
    title: 'কীভাবে সদস্য লগইন করবেন',
    subtitle: 'হোমপেজ থেকেই "সদস্য লগিন" বাটনে ক্লিক করে ড্যাশবোর্ডে প্রবেশের নিয়ম।',
    stepsSummary: 'আসল স্ক্রিনশটসহ সহজ ধাপ',
    videoSrc: '/downloads/how-to-login.mp4?v=3',
    downloadName: 'how-to-login.mp4',
    durationLabel: 'সদস্য লগইন',
    actionLabel: 'লগইন পেজ খুলুন',
    actionPath: '/member/login',
    icon: LogIn,
    cardTone: 'bg-indigo-50/70 border-indigo-200 hover:border-indigo-400',
    iconTone: 'bg-indigo-700 text-white',
    badgeTone: 'bg-indigo-100 text-indigo-800',
    btnTone: 'bg-indigo-700 hover:bg-indigo-800 text-white',
  },
  {
    id: 'reset-password',
    title: 'পাসওয়ার্ড রিসেট করার নিয়ম',
    subtitle: 'হোমপেজের "সদস্য লগিন" থেকে ফোন/ইমেইল দিয়ে নিজেই পাসওয়ার্ড রিসেট করুন।',
    stepsSummary: 'হোমপেজ স্ক্রিনশটসহ সম্পূর্ণ ধাপ',
    videoSrc: '/downloads/how-to-reset-password.mp4?v=3',
    downloadName: 'how-to-reset-password.mp4',
    durationLabel: 'পাসওয়ার্ড রিসেট',
    actionLabel: 'রিসেট পেজ খুলুন',
    actionPath: '/member/login?tab=reset',
    icon: KeyRound,
    cardTone: 'bg-amber-50/80 border-amber-200 hover:border-amber-400',
    iconTone: 'bg-amber-500 text-slate-950',
    badgeTone: 'bg-amber-100 text-amber-900',
    btnTone: 'bg-amber-500 hover:bg-amber-600 text-slate-950',
  },
  {
    id: 'edit-profile',
    title: 'তথ্য ও ছবি সংশোধন করার নিয়ম',
    subtitle: 'হোমপেজ স্ক্রিনশটসহ লগইন করে নিজের নাম, ছবি, ঠিকানা, পেশা ও পাসওয়ার্ড আপডেট করুন।',
    stepsSummary: 'হোমপেজ স্ক্রিনশটসহ সম্পূর্ণ ধাপ',
    videoSrc: '/downloads/how-to-edit-profile.mp4?v=3',
    downloadName: 'how-to-edit-profile.mp4',
    durationLabel: 'প্রোফাইল আপডেট',
    actionLabel: 'ড্যাশবোর্ডে যান',
    actionPath: '/member/dashboard',
    icon: UserCog,
    cardTone: 'bg-teal-50/70 border-teal-200 hover:border-teal-400',
    iconTone: 'bg-teal-700 text-white',
    badgeTone: 'bg-teal-100 text-teal-800',
    btnTone: 'bg-teal-700 hover:bg-teal-800 text-white',
  },
  {
    id: 'certificate',
    title: 'সার্টিফিকেট ডাউনলোড করার নিয়ম',
    subtitle: 'হোমপেজ থেকে লগইন করে QR কোড ও অফিশিয়াল স্বাক্ষরযুক্ত সদস্য সনদ ডাউনলোড করুন।',
    stepsSummary: 'হোমপেজ স্ক্রিনশটসহ সহজ ধাপ',
    videoSrc: '/downloads/how-to-download-certificate.mp4?v=3',
    downloadName: 'how-to-download-certificate.mp4',
    durationLabel: 'অফিশিয়াল সনদ',
    actionLabel: 'ড্যাশবোর্ড খুলুন',
    actionPath: '/member/dashboard',
    icon: Award,
    cardTone: 'bg-emerald-50/70 border-emerald-200 hover:border-emerald-400',
    iconTone: 'bg-emerald-700 text-white',
    badgeTone: 'bg-emerald-100 text-emerald-800',
    btnTone: 'bg-emerald-700 hover:bg-emerald-800 text-white',
  },
  {
    id: 'photocard',
    title: 'ডিজিটাল ফটোকার্ড বানানোর নিয়ম (লগিন করে)',
    subtitle: 'হোমপেজ থেকে লগইন করে নিজের ছবি, নাম ও সদস্য নম্বরসহ স্টাইলিশ ফটোকার্ড তৈরি করুন।',
    stepsSummary: 'হোমপেজ স্ক্রিনশটসহ সহজ ধাপ',
    videoSrc: '/downloads/how-to-make-photocard.mp4?v=3',
    downloadName: 'how-to-make-photocard.mp4',
    durationLabel: 'ফটোকার্ড ও আইডি',
    actionLabel: 'ফটোকার্ড বানান',
    actionPath: '/photocard',
    icon: ImagePlus,
    cardTone: 'bg-sky-50/70 border-sky-200 hover:border-sky-400',
    iconTone: 'bg-sky-700 text-white',
    badgeTone: 'bg-sky-100 text-sky-800',
    btnTone: 'bg-sky-700 hover:bg-sky-800 text-white',
  },
  {
    id: 'contact-admin',
    title: 'এডমিনের সাথে যোগাযোগ করার নিয়ম',
    subtitle: 'হোমপেজ স্ক্রিনশটসহ লাইভ চ্যাটে এক ক্লিকে সমাধান ও সরাসরি যোগাযোগের নিয়ম।',
    stepsSummary: 'হোমপেজ স্ক্রিনশটসহ সহজ ধাপ',
    videoSrc: '/downloads/how-to-contact-admin.mp4?v=3',
    downloadName: 'how-to-contact-admin.mp4',
    durationLabel: 'এডমিন সহায়তা',
    actionLabel: 'লাইভ চ্যাট খুলুন',
    openLiveChat: true,
    icon: MessageCircle,
    cardTone: 'bg-purple-50/70 border-purple-200 hover:border-purple-400',
    iconTone: 'bg-purple-700 text-white',
    badgeTone: 'bg-purple-100 text-purple-800',
    btnTone: 'bg-purple-700 hover:bg-purple-800 text-white',
  },
];

export function GuidelinesPage({ navigate }: GuidelinesPageProps) {
  const [activeGuide, setActiveGuide] = useState<GuideItem | null>(null);

  const openLiveChat = () => {
    window.dispatchEvent(new CustomEvent('cksb:open-live-chat'));
  };

  return (
    <div className="bg-slate-50/60 min-h-[75vh]">
      {/* Hero Banner */}
      <section className="bg-gradient-to-br from-blue-950 via-blue-900 to-indigo-900 text-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-6">
            <div className="space-y-3 max-w-2xl">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-400/20 border border-amber-300/40 text-amber-200 text-xs font-bold">
                <PlayCircle className="w-4 h-4 shrink-0" />
                <span>বাংলা ভয়েসসহ সম্পূর্ণ ভিডিও গাইডলাইন</span>
              </div>
              <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight leading-tight">
                সব কাজের সহজ ভিডিও গাইডলাইন
              </h1>
              <p className="text-sm sm:text-base text-blue-100 leading-relaxed">
                বায়োডাটা জমা, সদস্য লগইন, পাসওয়ার্ড রিসেট, তথ্য সংশোধন, সার্টিফিকেট ডাউনলোড, ডিজিটাল ফটোকার্ড তৈরি ও এডমিনের সাথে যোগাযোগ — সবকিছু দেখে নিন মাত্র কয়েক সেকেন্ডে।
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5 shrink-0">
              <button
                type="button"
                onClick={openLiveChat}
                className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-amber-400 text-slate-950 text-sm font-bold hover:bg-amber-300 transition-colors cursor-pointer shadow-sm"
              >
                <MessageCircle className="w-4 h-4" />
                <span>এক ক্লিকে লাইভ চ্যাট সহায়তা</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Guides Grid */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <div className="flex items-center justify-between gap-3 mb-6">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-slate-900">
              মোট {toBnDigits(GUIDE_ITEMS.length)}টি বাংলা ভিডিও গাইড
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
              যেকোনো কার্ডে "ভিডিও দেখুন" বাটনে ক্লিক করলেই অডিওসহ চালু হবে।
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
          {GUIDE_ITEMS.map((guide, index) => {
            const Icon = guide.icon;
            return (
              <article
                key={guide.id}
                className={`rounded-2xl border p-4 sm:p-5 flex flex-col justify-between gap-4 transition-all shadow-xs hover:shadow-md ${guide.cardTone}`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 shadow-xs ${guide.iconTone}`}
                      >
                        <Icon className="w-5 h-5" />
                      </span>
                      <div className="min-w-0">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-bold ${guide.badgeTone}`}
                        >
                          ভিডিও {toBnDigits(index + 1)} · {guide.durationLabel}
                        </span>
                        <p className="text-[11px] font-medium text-slate-500 mt-0.5">
                          {guide.stepsSummary}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <h3 className="text-base sm:text-lg font-bold text-slate-900 leading-snug">
                      {guide.title}
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                      {guide.subtitle}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col gap-2 pt-2 border-t border-slate-900/10">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveGuide(guide)}
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[42px] rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer ${guide.btnTone}`}
                    >
                      <Play className="w-4 h-4 fill-current shrink-0" />
                      <span>ভিডিও দেখুন</span>
                    </button>
                    <a
                      href={guide.videoSrc}
                      download={guide.downloadName}
                      title="ভিডিও ডাউনলোড করুন"
                      aria-label={`${guide.title} ডাউনলোড`}
                      className="inline-flex items-center justify-center w-[42px] h-[42px] rounded-xl bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors shrink-0"
                    >
                      <Download className="w-4 h-4" />
                    </a>
                  </div>

                  {guide.openLiveChat ? (
                    <button
                      type="button"
                      onClick={openLiveChat}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-xl bg-white border border-slate-300 text-slate-800 text-xs sm:text-sm font-semibold hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <span>{guide.actionLabel}</span>
                      <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                    </button>
                  ) : guide.actionPath ? (
                    <button
                      type="button"
                      onClick={() => navigate(guide.actionPath!)}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-xl bg-white border border-slate-300 text-slate-800 text-xs sm:text-sm font-semibold hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <span>{guide.actionLabel}</span>
                      <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                    </button>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>

        {/* Bottom Help Box */}
        <div className="mt-8 rounded-2xl border border-blue-200 bg-white p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 shadow-xs">
          <div className="space-y-1">
            <h3 className="text-base sm:text-lg font-bold text-slate-900">
              এখনও কোনো সমস্যা হচ্ছে?
            </h3>
            <p className="text-xs sm:text-sm text-slate-600">
              লাইভ চ্যাটে গিয়ে এক ক্লিকে অটো সমাধান নিন অথবা সরাসরি এডমিনের সাথে কথা বলুন।
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5 shrink-0">
            <button
              type="button"
              onClick={openLiveChat}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-bold cursor-pointer transition-colors"
            >
              <MessageCircle className="w-4 h-4" />
              <span>লাইভ চ্যাট খুলুন</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/contact')}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-semibold cursor-pointer transition-colors"
            >
              <span>যোগাযোগ পেজ</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>

      <VideoGuideModal
        isOpen={Boolean(activeGuide)}
        onClose={() => setActiveGuide(null)}
        title={activeGuide?.title || ''}
        subtitle={activeGuide?.stepsSummary}
        videoSrc={activeGuide?.videoSrc || ''}
      />
    </div>
  );
}
