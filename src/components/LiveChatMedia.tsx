import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Image as ImageIcon, Mic, Square, Trash2, X } from 'lucide-react';
import { LiveChatMessage } from '../types';
import { readImageFile, toBnDigits } from '../utils/bengali';

const MAX_VOICE_SECONDS = 120;
const MAX_VOICE_DATA_URL_LEN = 1_250_000;

export function formatVoiceDurationBn(sec?: number): string {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${toBnDigits(m)}:${toBnDigits(String(rem).padStart(2, '0'))}`;
}

function pickSupportedAudioMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return undefined;
}

export interface PendingChatMedia {
  imageUrl?: string;
  audioUrl?: string;
  audioDurationSec?: number;
}

export function useLiveChatMediaComposer(onError: (msg: string) => void) {
  const [pendingImage, setPendingImage] = useState<string | null>(null);
  const [pendingAudio, setPendingAudio] = useState<{ url: string; durationSec: number } | null>(null);
  const [processingImage, setProcessingImage] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);
  const cancelledRef = useRef<boolean>(false);

  const stopTracks = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {
        // ignore stop errors on unmount
      }
      stopTracks();
    };
  }, [stopTracks]);

  const handleImageFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      setProcessingImage(true);
      const res = await readImageFile(file, {
        maxDim: 1080,
        quality: 0.78,
        targetBytes: 150_000,
      });
      setProcessingImage(false);
      if (!res.ok) {
        onError(res.error || 'ছবি প্রসেস করা যায়নি');
        return;
      }
      setPendingAudio(null);
      setPendingImage(res.dataUrl);
    },
    [onError],
  );

  const openImagePicker = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const stopRecording = useCallback(() => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        stopTracks();
        setRecording(false);
      }
    } else {
      stopTracks();
      setRecording(false);
    }
  }, [stopTracks]);

  const cancelRecording = useCallback(() => {
    cancelledRef.current = true;
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        // ignore
      }
    }
    stopTracks();
    setRecording(false);
    setRecordSeconds(0);
    chunksRef.current = [];
  }, [stopTracks]);

  const startRecording = useCallback(async () => {
    if (recording) return;
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      onError('আপনার ব্রাউজারে ভয়েস রেকর্ডিং সমর্থিত নয়');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = pickSupportedAudioMime();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 32_000 })
        : new MediaRecorder(stream);

      cancelledRef.current = false;
      chunksRef.current = [];
      mediaStreamRef.current = stream;
      mediaRecorderRef.current = recorder;
      startedAtRef.current = Date.now();
      setPendingImage(null);
      setPendingAudio(null);
      setRecordSeconds(0);
      setRecording(true);

      recorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const wasCancelled = cancelledRef.current;
        const durationSec = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
        const finalMime = recorder.mimeType || mimeType || 'audio/webm';
        const blobs = chunksRef.current;
        chunksRef.current = [];
        stopTracks();
        setRecording(false);
        setRecordSeconds(0);

        if (wasCancelled || blobs.length === 0) return;

        const audioBlob = new Blob(blobs, { type: finalMime });
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = typeof reader.result === 'string' ? reader.result : '';
          if (!dataUrl || dataUrl.length > MAX_VOICE_DATA_URL_LEN) {
            onError('ভয়েস মেসেজ অনেক বড় হয়ে গেছে — দয়া করে আরও ছোট করে রেকর্ড করুন');
            return;
          }
          setPendingAudio({ url: dataUrl, durationSec: Math.min(durationSec, MAX_VOICE_SECONDS) });
        };
        reader.onerror = () => {
          onError('ভয়েস মেসেজ তৈরি করা যায়নি');
        };
        reader.readAsDataURL(audioBlob);
      };

      recorder.start(250);
      timerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAtRef.current) / 1000);
        setRecordSeconds(elapsed);
        if (elapsed >= MAX_VOICE_SECONDS) {
          stopRecording();
        }
      }, 250);
    } catch {
      stopTracks();
      setRecording(false);
      onError('মাইক্রোফোন অনুমতি পাওয়া যায়নি — ব্রাউজার সেটিংস থেকে মাইক অনুমতি দিন');
    }
  }, [recording, onError, stopRecording, stopTracks]);

  const clearPendingMedia = useCallback(() => {
    setPendingImage(null);
    setPendingAudio(null);
  }, []);

  const hasPendingMedia = Boolean(pendingImage || pendingAudio);

  return {
    fileInputRef,
    pendingImage,
    pendingAudio,
    processingImage,
    recording,
    recordSeconds,
    hasPendingMedia,
    openImagePicker,
    handleImageFileChange,
    startRecording,
    stopRecording,
    cancelRecording,
    clearPendingMedia,
  };
}

export function LiveChatMessageContent({
  msg,
  isSelfSide,
  onPreviewImage,
}: {
  msg: LiveChatMessage;
  isSelfSide: boolean;
  onPreviewImage: (url: string) => void;
}) {
  const showImage = Boolean(msg.imageUrl);
  const showAudio = Boolean(msg.audioUrl);
  const showText = Boolean(msg.text && msg.text.trim());

  return (
    <div className="space-y-1.5">
      {showImage && msg.imageUrl ? (
        <button
          type="button"
          onClick={() => onPreviewImage(msg.imageUrl!)}
          className="block rounded-xl overflow-hidden border border-black/10 cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-400"
          aria-label="ছবি বড় করে দেখুন"
        >
          <img
            src={msg.imageUrl}
            alt="চ্যাটে পাঠানো ছবি"
            className="max-h-52 w-auto max-w-full object-cover block"
          />
        </button>
      ) : null}

      {showAudio && msg.audioUrl ? (
        <div
          className={`flex flex-col gap-1 rounded-xl px-2 py-1.5 ${
            isSelfSide ? 'bg-white/15' : 'bg-slate-100'
          }`}
        >
          <audio
            controls
            preload="metadata"
            src={msg.audioUrl}
            className="h-8 w-[210px] sm:w-[235px] max-w-full"
          />
          {typeof msg.audioDurationSec === 'number' && msg.audioDurationSec > 0 ? (
            <span
              className={`text-[10px] font-medium tabular-nums ${
                isSelfSide ? 'text-blue-100' : 'text-slate-500'
              }`}
            >
              ভয়েস মেসেজ · {formatVoiceDurationBn(msg.audioDurationSec)}
            </span>
          ) : null}
        </div>
      ) : null}

      {showText ? <p>{msg.text}</p> : null}
    </div>
  );
}

export function LiveChatPendingMediaBar({
  pendingImage,
  pendingAudio,
  processingImage,
  recording,
  recordSeconds,
  onClear,
  onStopRecording,
  onCancelRecording,
}: {
  pendingImage: string | null;
  pendingAudio: { url: string; durationSec: number } | null;
  processingImage: boolean;
  recording: boolean;
  recordSeconds: number;
  onClear: () => void;
  onStopRecording: () => void;
  onCancelRecording: () => void;
}) {
  if (!recording && !pendingImage && !pendingAudio && !processingImage) return null;

  return (
    <div className="border-t border-slate-200 bg-slate-50 px-3 py-2 flex items-center justify-between gap-2 shrink-0">
      {recording ? (
        <>
          <div className="flex items-center gap-2 text-xs font-semibold text-red-700 min-w-0">
            <span className="w-2.5 h-2.5 rounded-full bg-red-600 animate-pulse shrink-0" />
            <span className="truncate">রেকর্ডিং চলছে...</span>
            <span className="tabular-nums shrink-0">{formatVoiceDurationBn(recordSeconds)}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onCancelRecording}
              className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 cursor-pointer"
            >
              বাতিল
            </button>
            <button
              type="button"
              onClick={onStopRecording}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>থামান</span>
            </button>
          </div>
        </>
      ) : processingImage ? (
        <span className="text-xs text-slate-600">ছবি প্রস্তুত হচ্ছে...</span>
      ) : pendingImage ? (
        <>
          <div className="flex items-center gap-2 min-w-0">
            <img
              src={pendingImage}
              alt="পাঠানোর ছবি"
              className="w-11 h-11 rounded-lg object-cover border border-slate-300 shrink-0"
            />
            <span className="text-xs font-medium text-slate-700 truncate">ছবি প্রস্তুত আছে</span>
          </div>
          <button
            type="button"
            onClick={onClear}
            aria-label="ছবি সরান"
            className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer shrink-0"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </>
      ) : pendingAudio ? (
        <>
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <audio
              controls
              preload="metadata"
              src={pendingAudio.url}
              className="h-8 max-w-[215px] w-full"
            />
            <span className="text-[11px] text-slate-600 tabular-nums shrink-0">
              {formatVoiceDurationBn(pendingAudio.durationSec)}
            </span>
          </div>
          <button
            type="button"
            onClick={onClear}
            aria-label="ভয়েস সরান"
            className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer shrink-0"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </>
      ) : null}
    </div>
  );
}

export function LiveChatMediaButtons({
  fileInputRef,
  recording,
  disabled,
  onOpenImagePicker,
  onFileChange,
  onStartRecording,
  onStopRecording,
}: {
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  recording: boolean;
  disabled: boolean;
  onOpenImagePicker: () => void;
  onFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onStartRecording: () => void;
  onStopRecording: () => void;
}) {
  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        onChange={onFileChange}
        className="hidden"
      />
      <button
        type="button"
        onClick={onOpenImagePicker}
        disabled={disabled || recording}
        aria-label="ছবি যোগ করুন"
        title="ছবি পাঠান"
        className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer shrink-0 transition-colors"
      >
        <ImageIcon className="w-4 h-4" />
      </button>
      <button
        type="button"
        onClick={recording ? onStopRecording : onStartRecording}
        disabled={disabled}
        aria-label={recording ? 'ভয়েস রেকর্ডিং থামান' : 'ভয়েস মেসেজ রেকর্ড করুন'}
        title={recording ? 'রেকর্ডিং থামান' : 'ভয়েস মেসেজ'}
        className={`inline-flex items-center justify-center w-9 h-9 rounded-xl border cursor-pointer shrink-0 transition-colors disabled:opacity-50 ${
          recording
            ? 'border-red-600 bg-red-600 text-white hover:bg-red-700'
            : 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
        }`}
      >
        {recording ? <Square className="w-3.5 h-3.5 fill-current" /> : <Mic className="w-4 h-4" />}
      </button>
    </>
  );
}

export function LiveChatImageLightbox({
  imageUrl,
  onClose,
}: {
  imageUrl: string | null;
  onClose: () => void;
}) {
  if (!imageUrl) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ছবির প্রিভিউ"
      onClick={onClose}
      className="fixed inset-0 z-[70] bg-black/80 p-4 flex items-center justify-center"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="বন্ধ করুন"
        className="fixed top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
      >
        <X className="w-5 h-5" />
      </button>
      <img
        src={imageUrl}
        alt="বড় ছবি"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[88vh] max-w-[92vw] rounded-xl object-contain bg-black/40 shadow-2xl"
      />
    </div>
  );
}
