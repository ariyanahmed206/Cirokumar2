import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Download, Loader2, RotateCcw, Volume2, X } from 'lucide-react';

interface VideoGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  videoSrc: string;
}

export function VideoGuideModal({
  isOpen,
  onClose,
  title,
  subtitle,
  videoSrc,
}: VideoGuideModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [needsTapToPlay, setNeedsTapToPlay] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  const cleanDownloadHref = videoSrc.split('?')[0];
  const fileName = cleanDownloadHref.split('/').pop() || 'guide-video.mp4';

  useEffect(() => {
    if (!isOpen) {
      if (videoRef.current) {
        videoRef.current.pause();
        videoRef.current.currentTime = 0;
      }
      setNeedsTapToPlay(false);
      setIsLoading(true);
      setHasError(false);
      return;
    }

    const v = videoRef.current;
    if (!v) return;

    setNeedsTapToPlay(false);
    setIsLoading(true);
    setHasError(false);
    v.muted = false;
    v.currentTime = 0;
    try {
      v.load();
    } catch {
      // ignore load failure
    }

    const attemptPlay = v.play();
    if (attemptPlay && typeof attemptPlay.catch === 'function') {
      attemptPlay.catch(() => {
        // Browser blocked unmuted autoplay — let user tap once to start with audio
        setNeedsTapToPlay(true);
      });
    }
  }, [isOpen, videoSrc, retryKey]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleClose = () => {
    if (videoRef.current) {
      videoRef.current.pause();
    }
    onClose();
  };

  const handleManualPlay = () => {
    const v = videoRef.current;
    if (!v) return;
    setHasError(false);
    v.muted = false;
    const p = v.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        setNeedsTapToPlay(false);
        setIsLoading(false);
      }).catch(() => {
        // Fallback: try muted play if device strictly blocks unmuted gesture
        v.muted = true;
        v.play().catch(() => {});
        setNeedsTapToPlay(false);
      });
    } else {
      setNeedsTapToPlay(false);
    }
  };

  const handleRetry = () => {
    setHasError(false);
    setIsLoading(true);
    setRetryKey((k) => k + 1);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-[70] bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 no-print"
    >
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-sm sm:max-w-[400px] overflow-hidden flex flex-col max-h-[94vh]">
        {/* Header */}
        <div className="px-4 py-3 bg-gradient-to-r from-blue-900 to-blue-700 text-white flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold leading-snug">{title}</h2>
            {subtitle ? (
              <p className="text-[11px] sm:text-xs text-blue-100 mt-0.5 leading-snug">
                {subtitle}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="বন্ধ করুন"
            className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white shrink-0 cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Vertical 9:16 Video Player */}
        <div className="relative bg-slate-950 flex-1 min-h-[300px] flex items-center justify-center overflow-hidden">
          <video
            key={`${videoSrc}-${retryKey}`}
            ref={videoRef}
            controls
            playsInline
            preload="metadata"
            onLoadStart={() => {
              setIsLoading(true);
              setHasError(false);
            }}
            onLoadedData={() => {
              setIsLoading(false);
              setHasError(false);
            }}
            onCanPlay={() => {
              setIsLoading(false);
              setHasError(false);
            }}
            onPlaying={() => {
              setNeedsTapToPlay(false);
              setIsLoading(false);
              setHasError(false);
            }}
            onError={() => {
              setIsLoading(false);
              setNeedsTapToPlay(false);
              setHasError(true);
            }}
            className="w-full max-h-[66vh] object-contain bg-slate-950"
          >
            <source src={videoSrc} type="video/mp4" />
          </video>

          {isLoading && !hasError ? (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/65 text-white">
              <Loader2 className="w-8 h-8 animate-spin text-amber-400" />
              <span className="text-xs font-semibold text-slate-100">ভিডিও লোড হচ্ছে...</span>
            </div>
          ) : null}

          {hasError ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-5 text-center bg-slate-950/92 text-white">
              <AlertCircle className="w-9 h-9 text-amber-400" />
              <p className="text-sm font-bold leading-snug">ভিডিওটি লোড করা যায়নি</p>
              <p className="text-xs text-slate-300 leading-relaxed">
                নেটওয়ার্ক ধীর হলে আবার চেষ্টা করুন অথবা সরাসরি ডাউনলোড করে দেখুন।
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={handleRetry}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold hover:bg-amber-300 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>আবার চেষ্টা করুন</span>
                </button>
                <a
                  href={videoSrc}
                  download={fileName}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>ডাউনলোড</span>
                </a>
              </div>
            </div>
          ) : null}

          {needsTapToPlay && !hasError && !isLoading ? (
            <button
              type="button"
              onClick={handleManualPlay}
              className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-slate-950/55 text-white cursor-pointer"
            >
              <span className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-amber-400 text-slate-950 shadow-lg">
                <Volume2 className="w-7 h-7" />
              </span>
              <span className="px-4 py-1.5 rounded-full bg-white/95 text-slate-900 text-xs sm:text-sm font-bold shadow-md">
                অডিওসহ ভিডিও চালু করুন
              </span>
            </button>
          ) : null}
        </div>

        {/* Bottom Actions */}
        <div className="px-3.5 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center gap-2 shrink-0">
          <a
            href={videoSrc}
            download={fileName}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[42px] text-xs sm:text-sm font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-xl transition-colors shrink-0"
          >
            <Download className="w-4 h-4" />
            <span>ডাউনলোড</span>
          </a>
          <button
            type="button"
            onClick={handleClose}
            className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 min-h-[42px] text-sm font-bold text-white bg-blue-700 hover:bg-blue-800 rounded-xl cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
            <span>বন্ধ করুন</span>
          </button>
        </div>
      </div>
    </div>
  );
}
