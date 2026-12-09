import React, { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ImagePlus, Link as LinkIcon, Upload, X } from 'lucide-react';
import { readImageFile, toBnDigits } from '../utils/bengali';

interface MultiImagePickerProps {
  label: string;
  images: string[];
  onChange: (next: string[]) => void;
  onError: (msg: string) => void;
  maxImages?: number;
  compact?: boolean;
}

const DEFAULT_MAX_IMAGES = 8;
const MAX_SINGLE_DATA_URL_LEN = 750_000;
const MAX_TOTAL_DATA_URL_LEN = 3_400_000;

export function MultiImagePicker({
  label,
  images,
  onChange,
  onError,
  maxImages = DEFAULT_MAX_IMAGES,
  compact = false,
}: MultiImagePickerProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [uploading, setUploading] = useState(false);

  const handleFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const remainingSlots = maxImages - images.length;
    if (remainingSlots <= 0) {
      onError(`সর্বোচ্চ ${toBnDigits(maxImages)}টি ছবি যোগ করা যাবে`);
      if (inputRef.current) inputRef.current.value = '';
      return;
    }

    setUploading(true);
    let currentTotalLen = images.reduce(
      (sum, item) => sum + (item.startsWith('data:') ? item.length : 0),
      0,
    );
    const added: string[] = [];

    for (const file of files.slice(0, remainingSlots)) {
      let res = await readImageFile(file, { maxDim: 1000, quality: 0.76 });
      if (res.ok && res.dataUrl.length > MAX_SINGLE_DATA_URL_LEN) {
        res = await readImageFile(file, { maxDim: 760, quality: 0.62 });
      }
      if (!res.ok) {
        onError(res.error);
        continue;
      }
      if (res.dataUrl.length > 980_000) {
        onError('একটি ছবি অনেক বড় হওয়ায় বাদ দেওয়া হয়েছে');
        continue;
      }
      if (currentTotalLen + res.dataUrl.length > MAX_TOTAL_DATA_URL_LEN) {
        onError('মোট ছবির সাইজ বেশি হয়ে গেছে — অনুগ্রহ করে কম ছবি বা ছোট ছবি দিন');
        break;
      }
      currentTotalLen += res.dataUrl.length;
      added.push(res.dataUrl);
    }

    setUploading(false);
    if (inputRef.current) inputRef.current.value = '';
    if (added.length > 0) {
      onChange([...images, ...added].slice(0, maxImages));
    }
  };

  const handleAddUrl = () => {
    const trimmed = urlInput.trim();
    if (!trimmed) return;
    if (images.length >= maxImages) {
      onError(`সর্বোচ্চ ${toBnDigits(maxImages)}টি ছবি যোগ করা যাবে`);
      return;
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        onError('সঠিক http বা https ছবির লিংক দিন');
        return;
      }
    } catch {
      onError('সঠিক ছবির লিংক দিন');
      return;
    }
    if (!images.includes(trimmed)) {
      onChange([...images, trimmed]);
    }
    setUrlInput('');
  };

  const moveImage = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= images.length) return;
    const next = [...images];
    const tmp = next[index];
    next[index] = next[target];
    next[target] = tmp;
    onChange(next);
  };

  const removeImage = (index: number) => {
    onChange(images.filter((_, i) => i !== index));
  };

  return (
    <div
      className={`rounded-lg border ${
        compact ? 'border-blue-200 bg-white p-3 space-y-2.5' : 'border-slate-200 bg-slate-50/70 p-3.5 space-y-3'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5">
            <ImagePlus className="w-3.5 h-3.5 text-blue-700" />
            {label}
          </span>
          <span className="text-[11px] font-medium text-slate-500 tabular-nums">
            ({toBnDigits(images.length)} / {toBnDigits(maxImages)} ছবি)
          </span>
        </div>

        <input
          ref={inputRef}
          type="file"
          multiple
          accept="image/*"
          onChange={(e) => void handleFiles(e)}
          className="hidden"
        />
        <button
          type="button"
          disabled={uploading || images.length >= maxImages}
          onClick={() => inputRef.current?.click()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-white border border-blue-200 rounded-lg hover:bg-blue-50 disabled:opacity-50 cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>
            {uploading
              ? 'আপলোড হচ্ছে...'
              : images.length > 0
                ? 'আরও ছবি যোগ করুন'
                : 'ছবি আপলোড করুন (একাধিক)'}
          </span>
        </button>
      </div>

      <div className="flex gap-2">
        <div className="relative flex-1">
          <LinkIcon className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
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
            placeholder="অথবা ছবির লিংক যোগ করুন (https://...)"
            className="w-full pl-8 pr-3 py-1.5 min-h-[36px] text-xs bg-white border border-slate-300 rounded-lg"
          />
        </div>
        <button
          type="button"
          onClick={handleAddUrl}
          disabled={!urlInput.trim() || images.length >= maxImages}
          className="px-3 py-1.5 min-h-[36px] text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-45 whitespace-nowrap cursor-pointer"
        >
          যোগ করুন
        </button>
      </div>

      {images.length > 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
          {images.map((src, idx) => (
            <div
              key={`${idx}-${src.slice(0, 28)}`}
              className="rounded-lg border border-slate-200 overflow-hidden bg-white flex flex-col"
            >
              <div className="relative aspect-[16/10] bg-slate-100">
                <img
                  src={src}
                  alt={`ছবি ${toBnDigits(idx + 1)}`}
                  className="w-full h-full object-cover"
                />
                {idx === 0 ? (
                  <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 text-[10px] font-bold bg-blue-700 text-white rounded">
                    থাম্বনেইল
                  </span>
                ) : (
                  <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 text-[10px] font-bold bg-black/70 text-white rounded tabular-nums">
                    {toBnDigits(idx + 1)}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => removeImage(idx)}
                  aria-label="ছবি সরান"
                  className="absolute top-1.5 right-1.5 p-1 rounded-full bg-slate-900/80 text-white hover:bg-red-600 transition-colors cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
              {images.length > 1 ? (
                <div className="px-1.5 py-1 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveImage(idx, -1)}
                    aria-label="আগে নিন"
                    className="p-1 text-slate-600 hover:bg-slate-200/70 rounded disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-[10px] text-slate-500">ক্রম</span>
                  <button
                    type="button"
                    disabled={idx === images.length - 1}
                    onClick={() => moveImage(idx, 1)}
                    aria-label="পরে নিন"
                    className="p-1 text-slate-600 hover:bg-slate-200/70 rounded disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
