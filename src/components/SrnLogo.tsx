import React from 'react';

interface SrnLogoProps {
  size?: number;
  className?: string;
}

export const SrnLogo: React.FC<SrnLogoProps> = ({ size = 36, className = '' }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="SRN Logo"
    >
      <defs>
        <linearGradient id="srnBgGrad" x1="10" y1="8" x2="112" y2="112" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ff2e63" />
          <stop offset="52%" stopColor="#8b5cf6" />
          <stop offset="100%" stopColor="#06b6d4" />
        </linearGradient>
        <linearGradient id="srnShine" x1="20" y1="12" x2="96" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#fbcfe8" stopOpacity="0.7" />
        </linearGradient>
      </defs>
      <rect x="4" y="4" width="112" height="112" rx="32" fill="url(#srnBgGrad)" />
      <rect x="7" y="7" width="106" height="106" rx="29" fill="#090a12" fillOpacity="0.24" stroke="rgba(255,255,255,0.28)" strokeWidth="2" />
      {/* Sonic Waveform Arcs */}
      <circle cx="60" cy="60" r="42" stroke="rgba(255,255,255,0.22)" strokeWidth="2.5" strokeDasharray="16 10" />
      {/* Equalizer Crown Bars */}
      <rect x="33" y="44" width="7" height="32" rx="3.5" fill="url(#srnShine)" />
      <rect x="45" y="31" width="7" height="58" rx="3.5" fill="#ffffff" />
      <rect x="57" y="23" width="7" height="74" rx="3.5" fill="#ffffff" />
      <rect x="69" y="34" width="7" height="52" rx="3.5" fill="url(#srnShine)" />
      <rect x="81" y="47" width="7" height="26" rx="3.5" fill="url(#srnShine)" />
    </svg>
  );
};
