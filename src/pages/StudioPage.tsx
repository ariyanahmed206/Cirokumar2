import React, { useEffect, useState } from 'react';
import { ImagePlus, Palette, Quote } from 'lucide-react';
import { PhotocardPage } from './PhotocardPage';
import { QuotePosterMaker } from '../components/QuotePosterMaker';

export type StudioTab = 'photocard' | 'quote';

interface StudioPageProps {
  navigate: (path: string) => void;
  initialTab?: StudioTab;
}

export function StudioPage({ navigate, initialTab = 'photocard' }: StudioPageProps) {
  const [activeTab, setActiveTab] = useState<StudioTab>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    try {
      const qTab = (new URLSearchParams(window.location.search || '').get('tab') || '')
        .trim()
        .toLowerCase();
      if (qTab === 'quote' || qTab === 'poster') {
        setActiveTab('quote');
      } else if (qTab === 'photocard') {
        setActiveTab('photocard');
      }
    } catch {
      // ignore invalid query
    }
  }, []);

  const handleSwitchTab = (tab: StudioTab) => {
    setActiveTab(tab);
    try {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
    } catch {
      window.scrollTo(0, 0);
    }
  };

  return (
    <section className="py-8 sm:py-10 bg-slate-50/70 min-h-[78vh]">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 space-y-6">
        {/* Studio Header */}
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 border border-blue-200 text-blue-800 text-xs font-bold">
            <Palette className="w-3.5 h-3.5" />
            <span>ডিজাইন স্টুডিও</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">
            ফটোকার্ড, পোস্টার ও ছবি তৈরি
          </h1>
          <p className="text-sm sm:text-base text-slate-600">
            পছন্দের টুল বেছে নিয়ে সাথে সাথেই ডিজাইন তৈরি, ডাউনলোড ও শেয়ার করুন — কোনো তথ্য ডাটাবেজে সেভ হয় না।
          </p>
        </div>

        {/* Tool Switcher Cards */}
        <div className="grid grid-cols-2 gap-3 max-w-2xl mx-auto">
          <button
            type="button"
            onClick={() => handleSwitchTab('photocard')}
            className={`flex flex-col sm:flex-row items-center justify-center sm:justify-start gap-2 sm:gap-3 p-3.5 sm:p-4 rounded-2xl border text-center sm:text-left transition-all cursor-pointer ${
              activeTab === 'photocard'
                ? 'border-blue-700 bg-blue-700 text-white shadow-md'
                : 'border-slate-200 bg-white text-slate-800 hover:border-blue-400 hover:bg-blue-50/50'
            }`}
          >
            <span
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                activeTab === 'photocard'
                  ? 'bg-white/20 text-white'
                  : 'bg-blue-50 text-blue-700'
              }`}
            >
              <ImagePlus className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold leading-snug">
                ফটোকার্ড বানান
              </p>
              <p
                className={`text-[11px] leading-tight mt-0.5 hidden sm:block ${
                  activeTab === 'photocard' ? 'text-blue-100' : 'text-slate-500'
                }`}
              >
                নাম ও ছবি দিয়ে সদস্য কার্ড
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => handleSwitchTab('quote')}
            className={`flex flex-col sm:flex-row items-center justify-center sm:justify-start gap-2 sm:gap-3 p-3.5 sm:p-4 rounded-2xl border text-center sm:text-left transition-all cursor-pointer ${
              activeTab === 'quote'
                ? 'border-amber-500 bg-amber-500 text-slate-950 shadow-md'
                : 'border-slate-200 bg-white text-slate-800 hover:border-amber-400 hover:bg-amber-50/50'
            }`}
          >
            <span
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                activeTab === 'quote'
                  ? 'bg-slate-950/15 text-slate-950'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              <Quote className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold leading-snug">
                উক্তির পোস্টার বানান
              </p>
              <p
                className={`text-[11px] leading-tight mt-0.5 hidden sm:block ${
                  activeTab === 'quote' ? 'text-slate-900/80' : 'text-slate-500'
                }`}
              >
                নাম, টেক্সট ও ছবি দিয়ে পোস্টার
              </p>
            </div>
          </button>
        </div>

        {/* Active Tool Panel */}
        <div>
          {activeTab === 'photocard' ? (
            <PhotocardPage navigate={navigate} embedded />
          ) : (
            <QuotePosterMaker />
          )}
        </div>
      </div>
    </section>
  );
}
