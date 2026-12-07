import React, { useState } from 'react';
import { CheckCircle2, ExternalLink, Send } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { isValidEmail } from '../utils/bengali';

export function ContactPage() {
  const { state, submitContactMessage, showToast } = useStore();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!name.trim() || !email.trim() || !message.trim()) {
      setError('অনুগ্রহ করে সকল ক্ষেত্র পূরণ করুন');
      return;
    }
    if (!isValidEmail(email)) {
      setError('অনুগ্রহ করে একটি সঠিক ইমেইল ঠিকানা লিখুন');
      return;
    }
    const ok = await submitContactMessage(name, email, message);
    if (!ok) return;
    setSent(true);
    setName('');
    setEmail('');
    setMessage('');
    showToast('আপনার বার্তা পাঠানো হয়েছে!');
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
          <form
            onSubmit={handleSubmit}
            noValidate
            className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 sm:p-8 space-y-5"
          >
            {error ? (
              <div role="alert" className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
                {error}
              </div>
            ) : null}

            {sent ? (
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
              className="inline-flex items-center justify-center gap-2 px-6 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>বার্তা পাঠান</span>
            </button>
          </form>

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

            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-2 text-sm text-slate-600">
              <h2 className="text-base font-bold text-slate-900">কেন্দ্রীয় ঠিকানা</h2>
              <p>ঢাকা, বাংলাদেশ</p>
              <p className="text-xs text-slate-500">প্রতিষ্ঠিত: ২০২৫ · অনলাইন ও বিভাগীয় কার্যক্রম</p>
            </div>
          </aside>
        </div>
      </div>
    </section>
  );
}
