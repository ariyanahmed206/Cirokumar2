import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ImagePlus, Link as LinkIcon, RotateCcw, Trash2 } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { ASSETS } from '../data/seed';
import { readImageFile, toBnDigits } from '../utils/bengali';
import { ResilientImage } from './ResilientImage';
import { ConfirmActionModal } from './ConfirmActionModal';

const MAX_SLIDES = 10;

export function HeroSlideshowManager() {
  const { state, updateSettings, showToast } = useStore();
  const [slides, setSlides] = useState<string[]>(state.settings.heroImages || []);
  const [urlInput, setUrlInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const serverHeroKey = JSON.stringify(state.settings.heroImages || []);
  const prevServerHeroKeyRef = useRef(serverHeroKey);

  useEffect(() => {
    if (prevServerHeroKeyRef.current !== serverHeroKey) {
      prevServerHeroKeyRef.current = serverHeroKey;
      setSlides(state.settings.heroImages || []);
    }
  }, [serverHeroKey, state.settings.heroImages]);

  const isDirty = JSON.stringify(slides) !== serverHeroKey;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const remaining = MAX_SLIDES - slides.length;
    if (remaining <= 0) {
      showToast(`সর্বোচ্চ ${toBnDigits(MAX_SLIDES)}টি ছবি যোগ করা যাবে`, 'error');
      return;
    }

    setUploading(true);
    const added: string[] = [];
    for (const file of files.slice(0, remaining)) {
      const res = await readImageFile(file, {
        maxDim: 1400,
        quality: 0.8,
        targetBytes: 140_000,
      });
      if (!res.ok) {
        showToast(res.error, 'error');
        continue;
      }
      if (res.dataUrl.length > 880_000) {
        showToast('একটি ছবি অনেক বড় হওয়ায় বাদ দেওয়া হয়েছে', 'error');
      } else {
        added.push(res.dataUrl);
      }
    }
    setUploading(false);
    if (fileInputRef.current) fileInputRef.current.value = '';

    if (added.length > 0) {
      setSlides((prev) => [...prev, ...added].slice(0, MAX_SLIDES));
      showToast(`${toBnDigits(added.length)}টি ছবি যোগ হয়েছে — সংরক্ষণ করুন বাটনে ক্লিক করুন`, 'info');
    }
  };

  const handleAddUrl = () => {
    const trimmed = urlInput.trim();
    if (!trimmed) return;
    if (slides.length >= MAX_SLIDES) {
      showToast(`সর্বোচ্চ ${toBnDigits(MAX_SLIDES)}টি ছবি যোগ করা যাবে`, 'error');
      return;
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        showToast('সঠিক http বা https ছবির লিংক দিন', 'error');
        return;
      }
    } catch {
      showToast('সঠিক ছবির লিংক দিন', 'error');
      return;
    }
    setSlides((prev) => [...prev, trimmed]);
    setUrlInput('');
  };

  const moveSlide = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= slides.length) return;
    setSlides((prev) => {
      const next = [...prev];
      const temp = next[index];
      next[index] = next[target];
      next[target] = temp;
      return next;
    });
  };

  const removeSlide = (index: number) => {
    setSlides((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSave = async () => {
    setSaving(true);
    const ok = await updateSettings({ heroImages: slides });
    setSaving(false);
    if (ok) {
      showToast(
        slides.length > 1
          ? `হোমপেজ স্লাইডশো (${toBnDigits(slides.length)}টি ছবি) সংরক্ষিত হয়েছে`
          : slides.length === 1
            ? 'হোমপেজের ছবি সংরক্ষিত হয়েছে'
            : 'ডিফল্ট হোমপেজ ছবি ফিরিয়ে আনা হয়েছে',
      );
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">হোমপেজের ছবি ও স্লাইডশো</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            একটি বা একাধিক ছবি যোগ করুন (সর্বোচ্চ {toBnDigits(MAX_SLIDES)}টি)। একাধিক ছবি দিলে হোমপেজে প্রতি ১ সেকেন্ড পর পর স্লাইডশো চলবে।
          </p>
        </div>
        <span className="text-xs font-medium text-slate-500 tabular-nums">
          {toBnDigits(slides.length)} / {toBnDigits(MAX_SLIDES)} ছবি
        </span>
      </div>

      {/* Upload & URL Controls */}
      <div className="flex flex-col sm:flex-row gap-2.5">
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/*"
          onChange={handleFileChange}
          className="hidden"
        />
        <button
          type="button"
          disabled={uploading || slides.length >= MAX_SLIDES}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
        >
          <ImagePlus className="w-4 h-4" />
          <span>{uploading ? 'আপলোড হচ্ছে...' : 'ছবি আপলোড করুন'}</span>
        </button>

        <div className="flex-1 flex gap-2">
          <div className="relative flex-1">
            <LinkIcon className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddUrl();
                }
              }}
              placeholder="অথবা ছবির লিংক পেস্ট করুন (https://...)"
              className="w-full pl-9 pr-3 py-2 min-h-[42px] text-xs sm:text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <button
            type="button"
            onClick={handleAddUrl}
            disabled={!urlInput.trim() || slides.length >= MAX_SLIDES}
            className="px-3.5 py-2 min-h-[42px] text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            যোগ করুন
          </button>
        </div>
      </div>

      {/* Slide Previews */}
      {slides.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 flex flex-col sm:flex-row items-center gap-4">
          <div className="w-32 h-20 rounded-md overflow-hidden border border-slate-200 shrink-0 bg-slate-100">
            <ResilientImage
              src={ASSETS.hero}
              alt="ডিফল্ট হোমপেজ ছবি"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="text-center sm:text-left">
            <p className="text-sm font-semibold text-slate-800">বর্তমানে ডিফল্ট ছবি চালু আছে</p>
            <p className="text-xs text-slate-500 mt-0.5">
              নতুন ছবি আপলোড করলে বা লিংক দিলে ডিফল্ট ছবির পরিবর্তে সেটি দেখানো হবে।
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {slides.map((src, idx) => (
            <div
              key={`${idx}-${src.slice(0, 28)}`}
              className="rounded-lg border border-slate-200 overflow-hidden bg-slate-50 flex flex-col"
            >
              <div className="relative aspect-[16/10] bg-slate-200">
                <ResilientImage
                  src={src}
                  alt={`স্লাইড ${toBnDigits(idx + 1)}`}
                  className="w-full h-full object-cover"
                />
                <span className="absolute top-2 left-2 px-2 py-0.5 text-[11px] font-bold bg-black/70 text-white rounded tabular-nums">
                  {toBnDigits(idx + 1)}
                </span>
              </div>
              <div className="p-2 flex items-center justify-between gap-1 bg-white border-t border-slate-200">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveSlide(idx, -1)}
                    aria-label="আগে নিন"
                    className="p-1.5 text-slate-600 hover:bg-slate-100 rounded disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === slides.length - 1}
                    onClick={() => moveSlide(idx, 1)}
                    aria-label="পরে নিন"
                    className="p-1.5 text-slate-600 hover:bg-slate-100 rounded disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => removeSlide(idx)}
                  aria-label="ছবি সরান"
                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50 rounded cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>মুছুন</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Save / Reset Bar */}
      <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
        {slides.length > 0 ? (
          <button
            type="button"
            onClick={() => setSlides([])}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>ডিফল্ট ছবিতে ফিরুন</span>
          </button>
        ) : (
          <span className="text-xs text-slate-400">কোনো কাস্টম ছবি নির্বাচিত নেই</span>
        )}
        <button
          type="button"
          disabled={saving || !isDirty}
          onClick={() => setConfirmOpen(true)}
          className="px-5 py-2 min-h-[40px] text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
        >
          {saving ? 'সেভ হচ্ছে...' : 'ছবি সংরক্ষণ করুন'}
        </button>
      </div>

      <ConfirmActionModal
        open={confirmOpen}
        title="হোমপেজ ছবি সংশোধন নিশ্চিত করুন"
        message={`আপনি কি হোমপেজের ${toBnDigits(slides.length)}টি ছবি সংরক্ষণ করতে চান?`}
        busyLabel="সেভ হচ্ছে..."
        busy={saving}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={async () => {
          await handleSave();
          setConfirmOpen(false);
        }}
      />
    </div>
  );
}
