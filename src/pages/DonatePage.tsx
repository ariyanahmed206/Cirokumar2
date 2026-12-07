import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { useStore } from '../context/StoreContext';

const STEPS = [
  'উপরের যেকোনো পেমেন্ট পদ্ধতি থেকে নম্বর কপি করুন।',
  'আপনার মোবাইল ব্যাংকিং অ্যাপ খুলুন।',
  'নম্বরটি পেস্ট করে পাঠাতে চান এমন পরিমাণ লিখুন।',
  'রেফারেন্স এ “CKSBD” অথবা আপনার সদস্য নং লিখুন।',
  'লেনদেন সম্পূর্ণ করুন।',
];

const BN_STEP_NUMS = ['১.', '২.', '৩.', '৪.', '৫.'];

export function DonatePage() {
  const { state, showToast } = useStore();
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = async (id: string, number: string, label: string) => {
    const clean = number.replace(/[^0-9+]/g, '') || number;
    try {
      await navigator.clipboard.writeText(clean);
      setCopiedId(id);
      showToast(`${label} নম্বর কপি হয়েছে`);
      window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 2200);
    } catch {
      showToast('নম্বর কপি করা যায়নি, অনুগ্রহ করে হাতে লিখে নিন', 'error');
    }
  };

  return (
    <section className="py-12 lg:py-16">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 space-y-10">
        <div className="pb-6 border-b border-slate-200 space-y-2 max-w-2xl">
          <p className="text-xs font-medium text-blue-700">সহায়তা ও রক্ষণাবেক্ষণ</p>
          <h1 className="text-3xl font-bold text-slate-900 tracking-tight">অবদান রাখুন</h1>
          <p className="text-base text-slate-600">
            চিরকুমার সংঘ বাংলাদেশ এর ওয়েবসাইট রক্ষণাবেক্ষণে সহায়তা করুন।
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 sm:p-8 space-y-2">
          <h2 className="text-lg font-bold text-slate-900">আপনার অবদান গুরুত্বপূর্ণ</h2>
          <p className="text-sm sm:text-base text-slate-700 leading-relaxed max-w-3xl">
            এই ওয়েবসাইটটি চিরকুমার সংঘ বাংলাদেশ এর সকল কার্যক্রম পরিচালনা এবং সদস্যদের তথ্য সংরক্ষণের জন্য ব্যবহৃত হয়। আপনার দান এই প্ল্যাটফর্মটি চালু রাখতে এবং উন্নত করতে সাহায্য করবে।
          </p>
        </div>

        {/* Payment methods grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {state.payments.map((pm) => {
            const isCopied = copiedId === pm.id;
            return (
              <div
                key={pm.id}
                className="rounded-xl border border-slate-200 bg-white p-6 flex flex-col justify-between space-y-6"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xl font-bold text-slate-900">{pm.label}</h3>
                    <span className="text-xs font-medium text-slate-500">{pm.type}</span>
                  </div>
                  <div className="pt-2 border-t border-slate-100">
                    <p className="text-xs text-slate-500 mb-1">নম্বর</p>
                    <p className="text-lg font-bold text-slate-900 tracking-wide tabular-nums select-all">
                      {pm.number}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleCopy(pm.id, pm.number, pm.label)}
                  className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
                    isCopied
                      ? 'bg-slate-900 text-white'
                      : 'bg-blue-700 text-white hover:bg-blue-800'
                  }`}
                >
                  {isCopied ? (
                    <>
                      <Check className="w-4 h-4" />
                      <span>কপি হয়েছে</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      <span>কপি করুন</span>
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>

        {/* Instructions */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 space-y-5">
          <h2 className="text-lg font-bold text-slate-900">কীভাবে অবদান রাখবেন</h2>
          <ol className="divide-y divide-slate-100">
            {STEPS.map((step, idx) => (
              <li key={idx} className="py-3.5 flex items-baseline gap-4 text-sm sm:text-base text-slate-700">
                <span className="font-bold text-blue-700 tabular-nums w-6 shrink-0">
                  {BN_STEP_NUMS[idx]}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
          <p className="pt-4 border-t border-slate-100 text-sm text-slate-600">
            আপনার অবদানের জন্য আমরা কৃতজ্ঞ। এটি আমাদের সংস্থাকে আরও শক্তিশালী করবে।
          </p>
        </div>
      </div>
    </section>
  );
}
