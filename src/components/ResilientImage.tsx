import { useEffect, useState } from 'react';
import { Shield } from 'lucide-react';
import { type MediaPreviewSize, toMediaPreviewUrl } from '../utils/bengali';

interface ResilientImageProps {
  src?: string;
  fallbackSrc?: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
  priority?: boolean;
  previewSize?: MediaPreviewSize;
}

export function ResilientImage({
  src,
  fallbackSrc,
  alt,
  className = '',
  fallbackLabel,
  priority = false,
  previewSize = 'card',
}: ResilientImageProps) {
  const resolvedSrc = toMediaPreviewUrl(src, previewSize);
  const resolvedFallback = toMediaPreviewUrl(fallbackSrc, previewSize);
  const [activeSrc, setActiveSrc] = useState<string | undefined>(resolvedSrc || resolvedFallback);
  const [retryAttempt, setRetryAttempt] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setActiveSrc(resolvedSrc || resolvedFallback);
    setRetryAttempt(0);
    setFailed(false);
  }, [resolvedSrc, resolvedFallback]);

  const effectiveSrc =
    activeSrc && retryAttempt > 0 && activeSrc.startsWith('/api/media/')
      ? `${activeSrc}${activeSrc.includes('?') ? '&' : '?'}rt=${retryAttempt}`
      : activeSrc;

  if (!effectiveSrc || failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 via-blue-50/60 to-slate-200 text-slate-500 select-none ${className}`}
      >
        <Shield className="w-8 h-8 text-blue-700/60 mb-1.5" strokeWidth={1.5} />
        {fallbackLabel ? (
          <span className="text-xs font-medium text-slate-600 px-3 text-center">{fallbackLabel}</span>
        ) : null}
      </div>
    );
  }

  return (
    <img
      src={effectiveSrc}
      alt={alt}
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      fetchPriority={priority ? 'high' : undefined}
      referrerPolicy="no-referrer"
      onError={() => {
        if (retryAttempt < 2 && activeSrc && activeSrc.startsWith('/api/media/')) {
          const next = retryAttempt + 1;
          window.setTimeout(() => setRetryAttempt(next), next === 1 ? 1000 : 2500);
          return;
        }
        if (resolvedFallback && activeSrc !== resolvedFallback) {
          setActiveSrc(resolvedFallback);
          setRetryAttempt(0);
        } else {
          setFailed(true);
        }
      }}
      className={className}
    />
  );
}

interface FittedThumbnailProps {
  src?: string;
  alt: string;
  fallbackLabel?: string;
  className?: string;
  imgClassName?: string;
  priority?: boolean;
  previewSize?: MediaPreviewSize;
}

export function FittedThumbnail({
  src,
  alt,
  fallbackLabel,
  className = '',
  imgClassName = '',
  priority = false,
  previewSize = 'card',
}: FittedThumbnailProps) {
  const resolvedSrc = toMediaPreviewUrl(src, previewSize);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [resolvedSrc]);

  if (!resolvedSrc || failed) {
    return (
      <ResilientImage
        src={undefined}
        alt={alt}
        fallbackLabel={fallbackLabel}
        className={`w-full h-full ${className}`}
      />
    );
  }

  return (
    <div
      className={`relative w-full h-full overflow-hidden bg-gradient-to-br from-slate-100 via-slate-50 to-slate-200/80 flex items-center justify-center ${className}`}
    >
      <img
        src={resolvedSrc}
        alt={alt}
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        fetchPriority={priority ? 'high' : undefined}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`w-full h-full object-contain ${imgClassName}`}
      />
    </div>
  );
}
