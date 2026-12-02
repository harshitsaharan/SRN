import React, { useId } from 'react';

interface SrnLogoProps {
  size?: number;
  className?: string;
  animated?: boolean;
  playing?: boolean;
}

export const SrnLogo: React.FC<SrnLogoProps> = ({
  size = 36,
  className = '',
  animated = true,
  playing = false,
}) => {
  const uid = useId().replace(/:/g, '');
  const rimId = `srnRim-${uid}`;
  const coreId = `srnCore-${uid}`;
  const prismId = `srnPrism-${uid}`;
  const pulseId = `srnPulse-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`select-none ${playing ? 'srn-logo-playing' : animated ? 'srn-logo-idle' : ''} ${className}`}
      aria-label="SRN Logo"
    >
      <defs>
        <linearGradient id={rimId} x1="8" y1="8" x2="112" y2="112" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ff2e63" />
          <stop offset="50%" stopColor="#8b5cf6" />
          <stop offset="100%" stopColor="#06b6d4" />
        </linearGradient>

        <radialGradient id={coreId} cx="50%" cy="35%" r="72%">
          <stop offset="0%" stopColor="#261646" />
          <stop offset="55%" stopColor="#100f1f" />
          <stop offset="100%" stopColor="#05060c" />
        </radialGradient>

        <linearGradient id={prismId} x1="36" y1="30" x2="90" y2="90" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="55%" stopColor="#f5d0fe" />
          <stop offset="100%" stopColor="#67e8f9" />
        </linearGradient>

        <linearGradient id={pulseId} x1="20" y1="60" x2="100" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ff2e63" />
          <stop offset="50%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#22d3ee" />
        </linearGradient>
      </defs>

      {/* Deep Obsidian Glass Squircle Shell */}
      <rect x="4" y="4" width="112" height="112" rx="34" fill={`url(#${rimId})`} />
      <rect
        x="7"
        y="7"
        width="106"
        height="106"
        rx="31"
        fill={`url(#${coreId})`}
        stroke="rgba(255,255,255,0.28)"
        strokeWidth="1.5"
      />

      {/* Top Glass Specular Arc */}
      <path
        d="M28 16 C48 11, 72 11, 92 16"
        stroke="rgba(255,255,255,0.42)"
        strokeWidth="2.5"
        strokeLinecap="round"
      />

      {/* Vinyl Sonic Orbit Ring + Rotating Satellite Spark */}
      <g className={animated ? 'srn-logo-orbit' : undefined}>
        <circle
          cx="60"
          cy="60"
          r="41"
          stroke={`url(#${rimId})`}
          strokeOpacity="0.48"
          strokeWidth="2.2"
          strokeDasharray="46 14 14 14"
          strokeLinecap="round"
        />
        <circle
          cx="60"
          cy="60"
          r="33"
          stroke="rgba(255,255,255,0.12)"
          strokeWidth="1.2"
        />
        {/* Orbiting Cyber Cyan Beacon */}
        <circle cx="96" cy="40" r="3.8" fill="#22d3ee" />
        <circle cx="96" cy="40" r="6.8" fill="#22d3ee" fillOpacity="0.28" />
        {/* Counter Satellite Rose Spark */}
        <circle cx="24" cy="80" r="2.8" fill="#ff2e63" />
      </g>

      {/* Center Sonic Prism Play Emblem */}
      <path
        d="M47 36.5 C47 33.7 50.1 32 52.5 33.5 L86.5 56.9 C88.6 58.3 88.6 61.5 86.5 62.9 L52.5 86.5 C50.1 88 47 86.3 47 83.5 Z"
        fill={`url(#${prismId})`}
        fillOpacity="0.96"
      />

      {/* Inner Dark Acoustic Chamber Cutout */}
      <path
        d="M53.5 46.5 L74.2 60 L53.5 73.5 Z"
        fill="#0b0b18"
        fillOpacity="0.92"
      />

      {/* Dynamic Frequency Wave Slicing Across Prism */}
      <path
        d="M22 62 H34 L41 48 L49 71 L58 51 L66 66 L73 59 H98"
        stroke={`url(#${pulseId})`}
        strokeWidth="4.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};
