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
  /** When true (default for album cards/thumbnails), wide 16:9 covers fit completely inside square containers with blurred ambient backdrop instead of cropping off text/faces. */
  fitWideCover?: boolean;
}

export const ArtworkImage: React.FC<ArtworkImageProps> = ({
  src,
  alt,
  fallbackTitle,
  fallbackArtist,
  className = 'w-full h-full object-cover',
  draggable = false,
  loading = 'eager',
  fitWideCover = true,
}) => {
  const candidates = useMemo(
    () => getArtworkFallbackUrls(src, fallbackTitle ?? alt, fallbackArtist),
    [src, fallbackTitle, fallbackArtist, alt]
  );

  const [index, setIndex] = useState(0);
  const [fitMode, setFitMode] = useState<'cover' | 'letterbox_crop' | 'wide_ambient'>('cover');

  useEffect(() => {
    setIndex(0);
    setFitMode('cover');
  }, [candidates]);

  const activeSrc = candidates[index] || '';
  if (!activeSrc) return null;

  const advanceFallback = () => {
    setFitMode('cover');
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

    if (isYt && nw > 0 && nh > 0) {
      const ratio = nw / nh;
      if (ratio < 1.48) {
        // 4:3 YouTube thumbnails (hqdefault/sddefault) contain top/bottom black bars: crop tightly around center.
        setFitMode('letterbox_crop');
      } else if (fitWideCover && ratio >= 1.5) {
        // 16:9 YouTube thumbnails (maxresdefault/hq720) in square containers: fit whole artwork with blurred backdrop so title/faces aren't sliced off.
        setFitMode('wide_ambient');
      } else {
        setFitMode('cover');
      }
    } else {
      setFitMode('cover');
    }
  };

  if (fitMode === 'wide_ambient') {
    return (
      <span className={`relative block overflow-hidden bg-black ${className}`}>
        <img
          src={activeSrc}
          alt=""
          aria-hidden="true"
          draggable={false}
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-center scale-125 blur-xl opacity-70 brightness-75 pointer-events-none"
        />
        <img
          src={activeSrc}
          alt={alt}
          loading={loading}
          draggable={draggable}
          referrerPolicy="no-referrer"
          onLoad={handleLoad}
          onError={advanceFallback}
          className="relative w-full h-full object-contain object-center"
        />
      </span>
    );
  }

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
        fitMode === 'letterbox_crop' ? 'scale-[1.35]' : ''
      } ${className}`}
    />
  );
};
