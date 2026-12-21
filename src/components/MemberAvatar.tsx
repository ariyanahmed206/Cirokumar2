import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../context/StoreContext';
import { ASSETS } from '../data/seed';
import { type MediaPreviewSize, toMediaPreviewUrl } from '../utils/bengali';
import {
  getExtMemberThumbSync,
  getLogoThumbSync,
  getMemberThumbSync,
  getThumbBundleVersion,
  subscribeThumbBundle,
} from '../utils/thumbBundleCache';

interface MemberAvatarProps {
  src?: string | null;
  photoVisible?: boolean;
  alt: string;
  className?: string;
  logoClassName?: string;
  previewSize?: MediaPreviewSize;
  priority?: boolean;
  memberId?: string;
  committeeId?: string;
}

function parseMediaTargetFromUrl(url: string): { memberId?: string; committeeId?: string; extMemberId?: string } {
  if (!url || !url.startsWith('/api/media/') || url.includes('priv=1')) return {};
  const mMatch = url.match(/^\/api\/media\/member\/([^/?#]+)/);
  if (mMatch) {
    try {
      return { memberId: decodeURIComponent(mMatch[1]) };
    } catch {
      return { memberId: mMatch[1] };
    }
  }
  const cMatch = url.match(/^\/api\/media\/committee-member\/([^/?#]+)\/([^/?#]+)/);
  if (cMatch) {
    try {
      return {
        committeeId: decodeURIComponent(cMatch[1]),
        extMemberId: decodeURIComponent(cMatch[2]),
      };
    } catch {
      return { committeeId: cMatch[1], extMemberId: cMatch[2] };
    }
  }
  return {};
}

/**
 * Renders a member's profile photo when available & visible, otherwise displays
 * the official Chirokumar Sangha logo cleanly as the default avatar.
 * Reads instant pre-bundled WebP thumbnails from thumbBundleCache so all avatars
 * paint in a single frame without 80+ individual network requests.
 */
export function MemberAvatar({
  src,
  photoVisible = true,
  alt,
  className = '',
  logoClassName = 'bg-white p-0.5',
  previewSize = 'thumb',
  priority = false,
  memberId,
  committeeId,
}: MemberAvatarProps) {
  const { state } = useStore();
  const rawPhoto = photoVisible && typeof src === 'string' ? src.trim() : '';
  const hasPhoto = Boolean(rawPhoto);
  const isPrivateUrl = rawPhoto.includes('priv=1');
  const defaultLogoUrl = state.settings.logoUrl || ASSETS.crest;

  const [bundleVer, setBundleVer] = useState(() => getThumbBundleVersion());
  const [photoLoaded, setPhotoLoaded] = useState(false);
  const [photoFailed, setPhotoFailed] = useState(false);
  const [retryAttempt, setRetryAttempt] = useState(0);
  const [logoFailed, setLogoFailed] = useState(false);

  useEffect(() => subscribeThumbBundle(() => setBundleVer(getThumbBundleVersion())), []);

  const parsedTarget = useMemo(() => parseMediaTargetFromUrl(rawPhoto), [rawPhoto]);
  const resolvedMemberId = memberId || parsedTarget.memberId;
  const resolvedCommitteeId = committeeId || parsedTarget.committeeId;
  const resolvedExtMemberId = resolvedCommitteeId ? (memberId || parsedTarget.extMemberId) : undefined;

  const instantThumb = useMemo(() => {
    if (!hasPhoto || isPrivateUrl) return undefined;
    if (resolvedCommitteeId && resolvedExtMemberId) {
      return getExtMemberThumbSync(resolvedCommitteeId, resolvedExtMemberId);
    }
    if (resolvedMemberId) {
      return getMemberThumbSync(resolvedMemberId);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasPhoto, isPrivateUrl, resolvedCommitteeId, resolvedExtMemberId, resolvedMemberId, bundleVer]);

  const instantLogo = useMemo(() => {
    return getLogoThumbSync();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bundleVer]);

  useEffect(() => {
    setPhotoFailed(false);
    setPhotoLoaded(false);
    setRetryAttempt(0);
  }, [rawPhoto]);

  useEffect(() => {
    setLogoFailed(false);
  }, [defaultLogoUrl]);

  const isInlineThumb = Boolean(instantThumb && instantThumb.startsWith('data:image/'));
  const useBundledThumbDirectly = Boolean(instantThumb && previewSize === 'thumb' && isInlineThumb);
  const basePhotoSrc = useBundledThumbDirectly
    ? instantThumb!
    : instantThumb && previewSize === 'thumb'
      ? instantThumb
      : toMediaPreviewUrl(rawPhoto, previewSize) || rawPhoto;

  const resolvedPhotoSrc =
    !useBundledThumbDirectly && retryAttempt > 0 && basePhotoSrc.startsWith('/api/media/')
      ? `${basePhotoSrc}${basePhotoSrc.includes('?') ? '&' : '?'}rt=${retryAttempt}`
      : basePhotoSrc;

  const handlePhotoError = () => {
    if (useBundledThumbDirectly) {
      setPhotoFailed(true);
      return;
    }
    if (retryAttempt < 2 && basePhotoSrc.startsWith('/api/media/')) {
      const nextAttempt = retryAttempt + 1;
      const delayMs = nextAttempt === 1 ? 900 : 2400;
      window.setTimeout(() => {
        setRetryAttempt(nextAttempt);
      }, delayMs);
      return;
    }
    setPhotoFailed(true);
  };

  const showMemberPhoto = hasPhoto && !photoFailed;
  const resolvedLogoSrc =
    !logoFailed && instantLogo && !defaultLogoUrl.startsWith('data:')
      ? instantLogo
      : !logoFailed && defaultLogoUrl
        ? toMediaPreviewUrl(defaultLogoUrl, 'thumb') || defaultLogoUrl
        : ASSETS.crest;

  if (showMemberPhoto) {
    // Instant inline data URI — no loading shimmer needed, paints synchronously in 0ms
    if (useBundledThumbDirectly) {
      return (
        <img
          src={instantThumb}
          alt={alt}
          decoding="async"
          className={`object-cover ${className}`}
        />
      );
    }

    // For non-thumb sizes (e.g. detail modal) or photos not yet in bundle, show subtle shimmer
    // (or instant low-res thumb under high-res) instead of falsely flashing the default logo
    const showSkeleton = !photoLoaded && !isInlineThumb;
    return (
      <span className={`relative inline-block overflow-hidden ${className}`}>
        {showSkeleton ? (
          <span
            aria-hidden="true"
            className="absolute inset-0 bg-slate-200/80 animate-pulse"
          />
        ) : isInlineThumb && !photoLoaded ? (
          <img
            src={instantThumb}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 w-full h-full object-cover"
          />
        ) : null}
        <img
          src={resolvedPhotoSrc}
          alt={alt}
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          fetchPriority={priority ? 'high' : undefined}
          referrerPolicy="no-referrer"
          onLoad={() => setPhotoLoaded(true)}
          onError={handlePhotoError}
          className={`relative w-full h-full object-cover transition-opacity duration-150 ${
            photoLoaded || isInlineThumb ? 'opacity-100' : 'opacity-0'
          }`}
        />
      </span>
    );
  }

  return (
    <img
      src={resolvedLogoSrc}
      alt={alt}
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => {
        if (!logoFailed && resolvedLogoSrc !== ASSETS.crest) {
          setLogoFailed(true);
        }
      }}
      className={`object-contain ${logoClassName} ${className}`}
    />
  );
}
