import React, { useEffect, useState } from 'react';

interface ArtistAvatarProps {
  src?: string;
  name: string;
  className?: string;
  imgClassName?: string;
  textClassName?: string;
  objectPosition?: 'top' | 'center';
}

const AVATAR_GRADIENTS = [
  'from-rose-500/80 via-fuchsia-600/75 to-zinc-900',
  'from-indigo-500/80 via-violet-600/75 to-zinc-900',
  'from-emerald-500/80 via-teal-600/75 to-zinc-900',
  'from-amber-500/80 via-orange-600/75 to-zinc-900',
  'from-sky-500/80 via-blue-600/75 to-zinc-900',
  'from-pink-500/80 via-rose-600/75 to-zinc-900',
];

export function isUsableAvatarUrl(url?: string): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('data:image/svg+xml')) return false;
  if (lower.includes('default-artist') || lower.includes('artist-default')) return false;
  return true;
}

function getArtistInitials(name: string): string {
  const words = name
    .trim()
    .split(/[\s&,/]+/)
    .map((w) => w.replace(/[^a-zA-Z0-9\u0900-\u097F\u0A00-\u0A7F]/g, ''))
    .filter(Boolean);
  if (words.length === 0) return '♪';
  if (words.length === 1) {
    return words[0].slice(0, 2).toUpperCase();
  }
  return `${words[0][0] || ''}${words[words.length - 1][0] || ''}`.toUpperCase();
}

function hashName(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) {
    h = (h * 31 + name.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

export const ArtistAvatar: React.FC<ArtistAvatarProps> = ({
  src,
  name,
  className = 'w-14 h-14 rounded-full',
  imgClassName = '',
  textClassName = 'text-sm',
  objectPosition = 'top',
}) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const usableSrc = !failed && isUsableAvatarUrl(src) ? src!.trim() : '';
  const gradient = AVATAR_GRADIENTS[hashName(name) % AVATAR_GRADIENTS.length];
  const initials = getArtistInitials(name);

  if (usableSrc) {
    return (
      <div className={`relative overflow-hidden bg-zinc-900 ${className}`}>
        <img
          src={usableSrc}
          alt={name}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className={`w-full h-full object-cover ${
            objectPosition === 'top' ? 'object-top' : 'object-center'
          } ${imgClassName}`}
        />
      </div>
    );
  }

  return (
    <div
      aria-label={name}
      className={`relative overflow-hidden bg-gradient-to-br ${gradient} flex items-center justify-center select-none ${className}`}
    >
      <span className={`font-black tracking-tight text-white/95 drop-shadow ${textClassName}`}>
        {initials}
      </span>
    </div>
  );
};
