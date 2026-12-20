import { useEffect, useState } from 'react';
import { useStore } from '../context/StoreContext';
import { ASSETS } from '../data/seed';
import { type MediaPreviewSize, toMediaPreviewUrl } from '../utils/bengali';

interface MemberAvatarProps {
  src?: string | null;
  photoVisible?: boolean;
  alt: string;
  className?: string;
  logoClassName?: string;
  previewSize?: MediaPreviewSize;
  priority?: boolean;
}

/**
 * Renders a member's profile photo when available & visible, otherwise displays
 * the official Chirokumar Sangha logo cleanly as the default avatar.
 */
export function MemberAvatar({
  src,
  photoVisible = true,
  alt,
  className = '',
  logoClassName = 'bg-white p-0.5',
  previewSize = 'thumb',
  priority = false,
}: MemberAvatarProps) {
  const { state } = useStore();
  const rawPhoto = photoVisible && typeof src === 'string' ? src.trim() : '';
  const hasPhoto = Boolean(rawPhoto);
  const defaultLogoUrl = state.settings.logoUrl || ASSETS.crest;

  const [photoFailed, setPhotoFailed] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);

  useEffect(() => {
    setPhotoFailed(false);
  }, [rawPhoto]);

  useEffect(() => {
    setLogoFailed(false);
  }, [defaultLogoUrl]);

  const showMemberPhoto = hasPhoto && !photoFailed;
  const resolvedLogoSrc =
    !logoFailed && defaultLogoUrl
      ? toMediaPreviewUrl(defaultLogoUrl, 'thumb') || defaultLogoUrl
      : ASSETS.crest;

  if (showMemberPhoto) {
    const resolvedPhoto = toMediaPreviewUrl(rawPhoto, previewSize) || rawPhoto;
    return (
      <img
        src={resolvedPhoto}
        alt={alt}
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        fetchPriority={priority ? 'high' : undefined}
        referrerPolicy="no-referrer"
        onError={() => setPhotoFailed(true)}
        className={`object-cover ${className}`}
      />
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
