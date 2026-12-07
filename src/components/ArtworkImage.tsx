import React, { useEffect, useMemo, useState } from 'react';
import { getArtworkFallbackUrls } from '../utils/artworkEngine';

interface ArtworkImageProps {
  src?: string;
  alt: string;
  fallbackTitle?: string;
  fallbackArtist?: string;
  className?: string;
  draggable?: boolean;
  loading?: 'lazy' | 'eager';
}

export const ArtworkImage: React.FC<ArtworkImageProps> = ({
  src,
  alt,
  fallbackTitle,
  fallbackArtist,
  className = 'w-full h-full object-cover',
  draggable = false,
  loading = 'eager',
}) => {
  const candidates = useMemo(
    () => getArtworkFallbackUrls(src, fallbackTitle ?? alt, fallbackArtist),
    [src, fallbackTitle, fallbackArtist, alt]
  );

  const [index, setIndex] = useState(0);
  const [needsLetterboxCrop, setNeedsLetterboxCrop] = useState(false);

  useEffect(() => {
    setIndex(0);
    setNeedsLetterboxCrop(false);
  }, [candidates]);

  const activeSrc = candidates[index] || '';
  if (!activeSrc) return null;

  const advanceFallback = () => {
    setNeedsLetterboxCrop(false);
    setIndex((prev) => (prev + 1 < candidates.length ? prev + 1 : prev));
  };

  const handleLoad: React.ReactEventHandler<HTMLImageElement> = (e) => {
    const img = e.currentTarget;
    const nw = img.naturalWidth || 0;
    const nh = img.naturalHeight || 0;
    const isYt = activeSrc.includes('i.ytimg.com');

    // YouTube returns a 120x90 stub image when maxresdefault/hq720 doesn't exist
    if (isYt && nw > 0 && nw <= 120 && index + 1 < candidates.length) {
      advanceFallback();
      return;
    }

    // YouTube 4:3 thumbnails (hqdefault/sddefault) contain top/bottom black bars around 16:9 content;
    // scale smoothly around center so the black letterbox bars are cropped out cleanly.
    if (isYt && nw > 0 && nh > 0 && nw / nh < 1.48) {
      setNeedsLetterboxCrop(true);
    } else {
      setNeedsLetterboxCrop(false);
    }
  };

  return (
    <img
      src={activeSrc}
      alt={alt}
      loading={loading}
      draggable={draggable}
      referrerPolicy="no-referrer"
      onLoad={handleLoad}
      onError={advanceFallback}
      className={`object-cover object-center origin-center transition-transform duration-300 ${
        needsLetterboxCrop ? 'scale-[1.35]' : ''
      } ${className}`}
    />
  );
};
