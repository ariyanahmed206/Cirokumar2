import React, { useState } from 'react';
import { CheckCircle2, ExternalLink, Mail, MessageCircle, Send, UserCheck } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { LiveChatMessage, LiveChatThread } from '../types';
import { getInitials, isValidEmail } from '../utils/bengali';
import { ResilientImage } from '../components/ResilientImage';

const VISITOR_TOKEN_KEY = 'cksb_live_chat_token_v1';
const CHAT_CACHE_KEY = 'cksb_live_chat_cache_v1';
const CHAT_PROFILE_KEY = 'cksb_live_chat_profile_v1';

export function ContactPage() {
  const {
    state,
    isCloudSynced,
    currentMemberAuth,
    getMemberAuthHeaders,
    submitContactMessage,
    showToast,
  } = useStore();
  const [activeChannel, setActiveChannel] = useState<'site' | 'email' | null>(null);

  // Email Form State
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [emailSending, setEmailSending] = useState(false);
  const [emailError, setEmailError] = useState('');
  const [emailSent, setEmailSent] = useState(false);

  // Site (Live Chat) Form State
  const [memberNo, setMemberNo] = useState('');
  const [siteName, setSiteName] = useState('');
  const [siteMessage, setSiteMessage] = useState('');
  const [siteSending, setSiteSending] = useState(false);
  const [siteError, setSiteError] = useState('');
  const [siteSent, setSiteSent] = useState(false);

  const handleSelectChannel = (channel: 'site' | 'email') => {
    setActiveChannel((prev) => (prev === channel ? prev : channel));
    setEmailError('');
    setSiteError('');
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError('');
    setEmailSent(false);
    if (!name.trim() || !email.trim() || !message.trim()) {
      setEmailError('অনুগ্রহ করে সকল ক্ষেত্র পূরণ করুন');
      return;
    }
    if (!isValidEmail(email)) {
      setEmailError('অনুগ্রহ করে একটি সঠিক ইমেইল ঠিকানা লিখুন');
      return;
    }
    setEmailSending(true);
    const ok = await submitContactMessage(name, email, message);
    setEmailSending(false);
    if (!ok) return;
    setEmailSent(true);
    setName('');
    setEmail('');
    setMessage('');
    showToast('আপনার বার্তা ইমেইলে পাঠানো হয়েছে!');
  };

  const handleSiteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSiteError('');
    setSiteSent(false);

    if (!siteMessage.trim()) {
      setSiteError('অনুগ্রহ করে আপনার মেসেজ লিখুন');
      return;
    }
    if (!isCloudSynced) {
      setSiteError('অফলাইন মোডে সাইটের লাইভ চ্যাটে বার্তা পাঠানো যাচ্ছে না');
      return;
    }

    setSiteSending(true);
    try {
      let existingToken = '';
      try {
        existingToken = localStorage.getItem(VISITOR_TOKEN_KEY) || '';
      } catch {
        existingToken = '';
      }

      const headers = currentMemberAuth
        ? getMemberAuthHeaders()
        : { 'Content-Type': 'application/json' };
      const res = await fetch('/api/chat/messages', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({
          token: existingToken || undefined,
          memberNo: currentMemberAuth ? undefined : memberNo.trim() || undefined,
          name: currentMemberAuth ? undefined : siteName.trim() || undefined,
          text: siteMessage.trim(),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        visitorToken?: string;
        thread?: LiveChatThread;
        message?: LiveChatMessage;
        error?: string;
      };

      if (!res.ok || !body.ok || !body.thread || !body.message) {
        setSiteError(body.error || 'বার্তা পাঠানো যায়নি');
        return;
      }

      try {
        if (body.visitorToken) {
          localStorage.setItem(VISITOR_TOKEN_KEY, body.visitorToken);
        }
        if (!currentMemberAuth) {
          localStorage.setItem(
            CHAT_PROFILE_KEY,
            JSON.stringify({ name: siteName.trim(), memberNo: memberNo.trim() }),
          );
        }
        const rawCache = localStorage.getItem(CHAT_CACHE_KEY);
        const prevCache = rawCache ? (JSON.parse(rawCache) as { messages?: LiveChatMessage[] }) : {};
        const prevMsgs = Array.isArray(prevCache.messages) ? prevCache.messages : [];
        const nextMsgs = prevMsgs.some((m) => m.id === body.message!.id)
          ? prevMsgs
          : [...prevMsgs, body.message!];
        localStorage.setItem(
          CHAT_CACHE_KEY,
          JSON.stringify({ thread: body.thread, messages: nextMsgs }),
        );
      } catch {
        // ignore storage quota errors
      }
      window.dispatchEvent(new Event('cksb-chat-updated'));

      setSiteSent(true);
      setMemberNo('');
      setSiteName('');
      setSiteMessage('');
      showToast('আপনার মেসেজ এডমিন লাইভ চ্যাটে পাঠানো হয়েছে!');
    } catch {
      setSiteError('সার্ভারের সাথে সংযোগ করা যায়নি');
    } finally {
      setSiteSending(false);
    }
  };

  return (
    <section className="py-12 lg:py-16">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 space-y-10">
        <div className="pb-6 border-b border-slate-200 space-y-1.5">
          <p className="text-xs font-medium text-blue-700">সহায়তা ও পরামর্শ</p>
          <h1 className="text-3xl font-bold text-slate-900 tracking-tight">আমাদের সাথে যোগাযোগ করুন</h1>
          <p className="text-sm text-slate-600">আপনার প্রশ্ন বা পরামর্শ আমাদের কাছে পাঠান।</p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 sm:p-8 space-y-6">
            <div className="space-y-3">
              <p className="text-sm font-semibold text-slate-800">
                যোগাযোগের মাধ্যম নির্বাচন করুন
              </p>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => handleSelectChannel('site')}
                  aria-pressed={activeChannel === 'site'}
                  className={`flex flex-col items-start gap-1.5 rounded-xl border p-4 text-left transition-all cursor-pointer ${
                    activeChannel === 'site'
                      ? 'border-blue-700 bg-blue-50/70 ring-2 ring-blue-700/15'
                      : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <span
                    className={`inline-flex items-center gap-2 text-base font-bold ${
                      activeChannel === 'site' ? 'text-blue-700' : 'text-slate-900'
                    }`}
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>সাইট</span>
                  </span>
                  <span className="text-xs text-slate-500">
                    এডমিনের লাইভ চ্যাটে বার্তা পাঠান
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectChannel('email')}
                  aria-pressed={activeChannel === 'email'}
                  className={`flex flex-col items-start gap-1.5 rounded-xl border p-4 text-left transition-all cursor-pointer ${
                    activeChannel === 'email'
                      ? 'border-blue-700 bg-blue-50/70 ring-2 ring-blue-700/15'
                      : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <span
                    className={`inline-flex items-center gap-2 text-base font-bold ${
                      activeChannel === 'email' ? 'text-blue-700' : 'text-slate-900'
                    }`}
                  >
                    <Mail className="w-4 h-4" />
                    <span>ইমেল</span>
                  </span>
                  <span className="text-xs text-slate-500">
                    সরাসরি ইমেইলে বার্তা পাঠান
                  </span>
                </button>
              </div>
            </div>

            {activeChannel === 'site' ? (
              <form onSubmit={handleSiteSubmit} noValidate className="space-y-5 pt-2 border-t border-slate-100">
                {siteError ? (
                  <div role="alert" className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
                    {siteError}
                  </div>
                ) : null}

                {siteSent ? (
                  <div className="p-4 rounded-lg bg-blue-50 border border-blue-200 text-sm text-blue-900 flex items-center gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-blue-700 shrink-0" />
                    <span>আপনার মেসেজ এডমিন লাইভ চ্যাটে পাঠানো হয়েছে! নিচের লাইভ চ্যাট বাটনেও উত্তর দেখতে পারবেন।</span>
                  </div>
                ) : null}

                {currentMemberAuth ? (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 flex items-center gap-3">
                    {currentMemberAuth.photoUrl ? (
                      <ResilientImage
                        src={currentMemberAuth.photoUrl}
                        alt={currentMemberAuth.name}
                        className="w-10 h-10 rounded-full object-cover border border-emerald-300 shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-800 text-xs font-bold flex items-center justify-center border border-emerald-300 shrink-0">
                        {getInitials(currentMemberAuth.name)}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                        <span className="truncate">{currentMemberAuth.name}</span>
                        <UserCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                      </p>
                      <p className="text-xs text-emerald-800 tabular-nums">
                        সদস্য নং: {currentMemberAuth.memberNo} · মেসেজ পাঠালে এডমিন আপনার নাম, সদস্য নং ও ছবি দেখতে পাবেন
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="site-name" className="block text-sm font-medium text-slate-800 mb-1.5">
                        নাম (ঐচ্ছিক)
                      </label>
                      <input
                        id="site-name"
                        type="text"
                        value={siteName}
                        onChange={(e) => setSiteName(e.target.value)}
                        placeholder="আপনার নাম লিখুন (না লিখলেও চলবে)"
                        className="w-full px-3.5 py-2.5 min-h-[44px] text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="site-member-no" className="block text-sm font-medium text-slate-800 mb-1.5">
                        সদস্য নং (ঐচ্ছিক)
                      </label>
                      <input
                        id="site-member-no"
                        type="text"
                        value={memberNo}
                        onChange={(e) => setMemberNo(e.target.value)}
                        placeholder="যেমন: CKS-১০১ (সদস্য না হলে ফাঁকা রাখুন)"
                        className="w-full px-3.5 py-2.5 min-h-[44px] text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label htmlFor="site-message" className="block text-sm font-medium text-slate-800 mb-1.5">
                    মেসেজ *
                  </label>
                  <textarea
                    id="site-message"
                    rows={5}
                    required
                    value={siteMessage}
                    onChange={(e) => setSiteMessage(e.target.value)}
                    placeholder="আপনার মেসেজ লিখুন"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none resize-y"
                  />
                </div>

                <button
                  type="submit"
                  disabled={siteSending}
                  className="inline-flex items-center justify-center gap-2 px-6 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span>{siteSending ? 'পাঠানো হচ্ছে...' : 'মেসেজ পাঠান'}</span>
                </button>
              </form>
            ) : null}

            {activeChannel === 'email' ? (
              <form onSubmit={handleEmailSubmit} noValidate className="space-y-5 pt-2 border-t border-slate-100">
                {emailError ? (
                  <div role="alert" className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
                    {emailError}
                  </div>
                ) : null}

                {emailSent ? (
                  <div className="p-4 rounded-lg bg-blue-50 border border-blue-200 text-sm text-blue-900 flex items-center gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-blue-700 shrink-0" />
                    <span>আপনার বার্তা পাঠানো হয়েছে! শীঘ্রই আমাদের প্রতিনিধি যোগাযোগ করবেন।</span>
                  </div>
                ) : null}

                <div>
                  <label htmlFor="contact-name" className="block text-sm font-medium text-slate-800 mb-1.5">
                    আপনার নাম *
                  </label>
                  <input
                    id="contact-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="নাম লিখুন"
                    className="w-full px-3.5 py-2.5 min-h-[44px] text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="contact-email" className="block text-sm font-medium text-slate-800 mb-1.5">
                    ইমেইল *
                  </label>
                  <input
                    id="contact-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="ইমেইল লিখুন"
                    className="w-full px-3.5 py-2.5 min-h-[44px] text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="contact-message" className="block text-sm font-medium text-slate-800 mb-1.5">
                    বার্তা *
                  </label>
                  <textarea
                    id="contact-message"
                    rows={5}
                    required
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="আপনার বার্তা লিখুন"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 focus:outline-none resize-y"
                  />
                </div>

                <button
                  type="submit"
                  disabled={emailSending}
                  className="inline-flex items-center justify-center gap-2 px-6 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span>{emailSending ? 'পাঠানো হচ্ছে...' : 'বার্তা পাঠান'}</span>
                </button>
              </form>
            ) : null}
          </div>

          <aside className="lg:col-span-5 space-y-5">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 space-y-4">
              <h2 className="text-lg font-bold text-slate-900">আমাদের ফেসবুক পেজ</h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                দ্রুত সাড়া পেতে আমাদের অফিসিয়াল ফেসবুক পেজে বার্তা পাঠান অথবা সাম্প্রতিক আপডেট অনুসরণ করুন।
              </p>
              <a
                href={state.settings.facebookUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors"
              >
                <span>ফেসবুক পেজে যান</span>
                <ExternalLink className="w-4 h-4" />
              </a>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 text-sm text-slate-600">
              <div className="space-y-1.5">
                <h2 className="text-base font-bold text-slate-900">কেন্দ্রীয় ঠিকানা</h2>
                <p>অনলাইন</p>
                <p className="text-xs text-slate-500">প্রতিষ্ঠিত: ২০২৫ · অনলাইন ও বিভাগীয় কার্যক্রম</p>
              </div>
              <div className="pt-3 border-t border-slate-100 space-y-1">
                <h3 className="text-sm font-bold text-slate-900">চিঠি পাঠানোর অস্থায়ী ঠিকানা:</h3>
                <p className="font-semibold text-slate-800">চিরকুমার সংঘ বাংলাদেশ</p>
                <p>সাবানা রোড, বনবাড়িয়া - ৬৭০১</p>
                <p>সিরাজগঞ্জ সদর, সিরাজগঞ্জ</p>
                <p>
                  মোবাঃ{' '}
                  <a
                    href="tel:+8809649487206"
                    className="font-semibold text-blue-700 hover:underline tabular-nums"
                  >
                    +৮৮০৯৬৪৯৪৮৭২০৬
                  </a>
                </p>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </section>
  );
}
