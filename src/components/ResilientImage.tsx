import { useEffect, useState } from 'react';
import { Shield } from 'lucide-react';

interface ResilientImageProps {
  src?: string;
  fallbackSrc?: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
  priority?: boolean;
}

export function ResilientImage({
  src,
  fallbackSrc,
  alt,
  className = '',
  fallbackLabel,
  priority = false,
}: ResilientImageProps) {
  const [activeSrc, setActiveSrc] = useState<string | undefined>(src || fallbackSrc);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setActiveSrc(src || fallbackSrc);
    setFailed(false);
  }, [src, fallbackSrc]);

  if (!activeSrc || failed) {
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
      src={activeSrc}
      alt={alt}
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      fetchPriority={priority ? 'high' : undefined}
      referrerPolicy="no-referrer"
      onError={() => {
        if (fallbackSrc && activeSrc !== fallbackSrc) {
          setActiveSrc(fallbackSrc);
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
}

export function FittedThumbnail({
  src,
  alt,
  fallbackLabel,
  className = '',
  imgClassName = '',
  priority = false,
}: FittedThumbnailProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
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
      className={`relative w-full h-full overflow-hidden bg-slate-100 flex items-center justify-center ${className}`}
    >
      <img
        src={src}
        alt=""
        aria-hidden="true"
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover scale-110 blur-xl opacity-25 pointer-events-none select-none"
      />
      <img
        src={src}
        alt={alt}
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        fetchPriority={priority ? 'high' : undefined}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`relative z-10 w-full h-full object-contain ${imgClassName}`}
      />
    </div>
  );
}
