import React, { useEffect, useRef, useState } from 'react';
import { Volume2, X } from 'lucide-react';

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

  useEffect(() => {
    if (!isOpen) {
      if (videoRef.current) {
        videoRef.current.pause();
        videoRef.current.currentTime = 0;
      }
      setNeedsTapToPlay(false);
      return;
    }

    const v = videoRef.current;
    if (!v) return;

    setNeedsTapToPlay(false);
    v.muted = false;
    v.currentTime = 0;

    const attemptPlay = v.play();
    if (attemptPlay && typeof attemptPlay.catch === 'function') {
      attemptPlay.catch(() => {
        // Browser blocked unmuted autoplay — let user tap once to start with audio
        setNeedsTapToPlay(true);
      });
    }
  }, [isOpen, videoSrc]);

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
    v.muted = false;
    const p = v.play();
    if (p && typeof p.then === 'function') {
      p.then(() => setNeedsTapToPlay(false)).catch(() => {
        setNeedsTapToPlay(false);
      });
    } else {
      setNeedsTapToPlay(false);
    }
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
        <div className="relative bg-slate-950 flex-1 min-h-0 flex items-center justify-center overflow-hidden">
          <video
            ref={videoRef}
            src={videoSrc}
            controls
            playsInline
            preload="auto"
            onPlay={() => setNeedsTapToPlay(false)}
            className="w-full max-h-[68vh] object-contain bg-slate-950"
          />

          {needsTapToPlay ? (
            <button
              type="button"
              onClick={handleManualPlay}
              className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-slate-950/60 text-white cursor-pointer"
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

        {/* Bottom Close Action */}
        <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-center shrink-0">
          <button
            type="button"
            onClick={handleClose}
            className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 min-h-[42px] text-sm font-bold text-white bg-blue-700 hover:bg-blue-800 rounded-xl cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
            <span>বন্ধ করুন</span>
          </button>
        </div>
      </div>
    </div>
  );
}
