import React, { useId } from 'react';

interface GanyanRadarLogoProps {
  size?: number;
  className?: string;
}

export const GanyanRadarLogo: React.FC<GanyanRadarLogoProps> = ({
  size = 36,
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const bgId = `gr-bg-${uid}`;
  const sweepId = `gr-sweep-${uid}`;
  const horseId = `gr-horse-${uid}`;
  const accentId = `gr-accent-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={bgId} x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#162238" />
          <stop offset="55%" stopColor="#0F172A" />
          <stop offset="100%" stopColor="#070B14" />
        </linearGradient>
        <linearGradient id={sweepId} x1="32" y1="32" x2="54" y2="12" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#10B981" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#34D399" stopOpacity="0.42" />
        </linearGradient>
        <linearGradient id={horseId} x1="16" y1="16" x2="48" y2="50" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#DCE6F5" />
        </linearGradient>
        <linearGradient id={accentId} x1="14" y1="34" x2="46" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E11D48" />
          <stop offset="100%" stopColor="#FB7185" />
        </linearGradient>
      </defs>

      {/* Beveled Dark Precision Chassis */}
      <rect x="2" y="2" width="60" height="60" rx="15" fill={`url(#${bgId})`} />
      <rect
        x="2.75"
        y="2.75"
        width="58.5"
        height="58.5"
        rx="14.25"
        stroke="rgba(255,255,255,0.16)"
        strokeWidth="1.5"
      />

      {/* Concentric Radar Rings */}
      <circle
        cx="32"
        cy="32"
        r="23"
        stroke="rgba(148,163,184,0.22)"
        strokeWidth="1.2"
      />
      <circle
        cx="32"
        cy="32"
        r="15.2"
        stroke="rgba(16,185,129,0.3)"
        strokeWidth="1.15"
        strokeDasharray="3.2 2.6"
      />

      {/* Radar Crosshair Calibration Ticks */}
      <path
        d="M32 6.5V11M32 53V57.5M6.5 32H11M53 32H57.5"
        stroke="rgba(148,163,184,0.34)"
        strokeWidth="1.25"
        strokeLinecap="round"
      />

      {/* Active Radar Telemetry Sweep Sector */}
      <path d="M32 32L32 9A23 23 0 0 1 52.8 22.3Z" fill={`url(#${sweepId})`} />
      <path
        d="M32 32L51.8 21.8"
        stroke="#34D399"
        strokeWidth="1.5"
        strokeLinecap="round"
      />

      {/* Crimson Speed Arc / Turf Track Ribbon */}
      <path
        d="M13.5 43.5C17.2 35.4 20.5 28.4 27.6 22.2"
        stroke={`url(#${accentId})`}
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      <path
        d="M11.5 47.5C15.6 46 21 45.4 26.5 46"
        stroke="#E11D48"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeOpacity="0.85"
      />

      {/* Aerodynamic Thoroughbred Horse Crest */}
      <path
        d="M19.5 47.5C20.2 39.2 23.2 31.6 27.8 26.2L26.9 21.3C26.7 20.4 27.7 19.7 28.5 20.2L32.8 22.8C34.2 21.9 35.8 21.3 37.3 21.2L39.8 18.2C40.4 17.5 41.5 17.9 41.5 18.8V22.5L47.9 27.8C49 28.7 49.2 30.3 48.3 31.4L46.4 33.7C45.7 34.5 44.5 34.8 43.5 34.4L39.6 32.9C38.6 32.5 37.5 33 37.1 34C36.4 35.9 37.5 38.8 39.6 42.3C40.6 44 41.2 45.8 41.4 47.5H19.5Z"
        fill={`url(#${horseId})`}
      />

      {/* Eye & Bridle Precision Detail */}
      <circle cx="40.6" cy="25.6" r="1.35" fill="#0F172A" />
      <path
        d="M32.2 26.5C33.8 29.4 33.6 33.2 31.6 36.8"
        stroke="#0F172A"
        strokeOpacity="0.22"
        strokeWidth="1.4"
        strokeLinecap="round"
      />

      {/* Locked Radar Target Ping */}
      <circle cx="51.6" cy="21.9" r="3.4" fill="#10B981" fillOpacity="0.28" />
      <circle cx="51.6" cy="21.9" r="1.9" fill="#34D399" />
    </svg>
  );
};

export default GanyanRadarLogo;
