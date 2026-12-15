import React, { useId } from 'react';

interface SeedWaveLogoProps {
  size?: number;
  className?: string;
  plain?: boolean;
}

/**
 * Custom SeedWave Brand Emblem:
 * Sculpted geometric S-wave ribbon & glowing acoustic seed core
 * inside a volcanic sunset glass squircle (or backgroundless glyph when plain=true).
 */
export const SeedWaveLogo: React.FC<SeedWaveLogoProps> = ({ size = 38, className, plain = false }) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const bgId = `sw-bg-${uid}`;
  const sheenId = `sw-sheen-${uid}`;
  const ribbonTopId = `sw-rtop-${uid}`;
  const ribbonBotId = `sw-rbot-${uid}`;
  const glowId = `sw-glow-${uid}`;

  if (plain) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="11 11 42 42"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        style={{ display: 'block', flexShrink: 0 }}
        aria-hidden="true"
      >
        <path
          d="M17 26.5C17 18.8 23.8 14 32.8 14C39.2 14 44.3 16.5 47 20.6C47.7 21.7 47.3 23.2 46.1 23.8C45 24.4 43.6 24 42.9 23C40.9 20.1 37.3 18.5 32.8 18.5C26.5 18.5 22 21.7 22 26.3C22 29.8 25.1 31.4 31.8 32.5L34.2 32.9C35.8 33.2 36.8 34.7 36.4 36.2C36 37.6 34.6 38.4 33.1 38.1L30.5 37.6C21.5 36.1 17 32.8 17 26.5Z"
          fill="currentColor"
        />
        <path
          d="M47 37.5C47 45.2 40.2 50 31.2 50C24.8 50 19.7 47.5 17 43.4C16.3 42.3 16.7 40.8 17.9 40.2C19 39.6 20.4 40 21.1 41C23.1 43.9 26.7 45.5 31.2 45.5C37.5 45.5 42 42.3 42 37.7C42 34.2 38.9 32.6 32.2 31.5L29.8 31.1C28.2 30.8 27.2 29.3 27.6 27.8C28 26.4 29.4 25.6 30.9 25.9L33.5 26.4C42.5 27.9 47 31.2 47 37.5Z"
          fill="currentColor"
        />
        <circle cx="14.5" cy="34.5" r="2.2" fill="currentColor" opacity="0.82" />
        <circle cx="49.5" cy="29.5" r="2.2" fill="currentColor" opacity="0.82" />
        <circle cx="32" cy="32" r="3.4" fill="currentColor" />
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      style={{
        display: 'block',
        flexShrink: 0,
        filter: 'drop-shadow(0 6px 14px rgba(255, 77, 26, 0.34))',
      }}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={bgId} x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF8A2B" />
          <stop offset="48%" stopColor="#FF4814" />
          <stop offset="100%" stopColor="#9E1622" />
        </linearGradient>

        <radialGradient id={sheenId} cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(18 12) rotate(48) scale(44)">
          <stop offset="0%" stopColor="#FFF5D6" stopOpacity="0.42" />
          <stop offset="55%" stopColor="#FF7A1A" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.22" />
        </radialGradient>

        <linearGradient id={ribbonTopId} x1="16" y1="15" x2="49" y2="35" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#FFE0C2" />
        </linearGradient>

        <linearGradient id={ribbonBotId} x1="15" y1="30" x2="48" y2="50" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFD2A8" />
          <stop offset="100%" stopColor="#FFFFFF" />
        </linearGradient>

        <radialGradient id={glowId} cx="32" cy="32" r="14" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFF7D6" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#FFB84D" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Squircle Base */}
      <rect x="2" y="2" width="60" height="60" rx="17" fill={`url(#${bgId})`} />
      <rect x="2" y="2" width="60" height="60" rx="17" fill={`url(#${sheenId})`} />
      {/* Subtle Glass Rim */}
      <rect
        x="2.75"
        y="2.75"
        width="58.5"
        height="58.5"
        rx="16.25"
        stroke="rgba(255, 255, 255, 0.28)"
        strokeWidth="1.5"
      />

      {/* Soft ambient core halo */}
      <circle cx="32" cy="32" r="14" fill={`url(#${glowId})`} opacity="0.28" />

      {/* Upper Kinetic Sound-Wave Ribbon (forms upper S-curve) */}
      <path
        d="M17 26.5C17 18.8 23.8 14 32.8 14C39.2 14 44.3 16.5 47 20.6C47.7 21.7 47.3 23.2 46.1 23.8C45 24.4 43.6 24 42.9 23C40.9 20.1 37.3 18.5 32.8 18.5C26.5 18.5 22 21.7 22 26.3C22 29.8 25.1 31.4 31.8 32.5L34.2 32.9C35.8 33.2 36.8 34.7 36.4 36.2C36 37.6 34.6 38.4 33.1 38.1L30.5 37.6C21.5 36.1 17 32.8 17 26.5Z"
        fill={`url(#${ribbonTopId})`}
      />

      {/* Lower Kinetic Sound-Wave Ribbon (interlocking lower S-curve) */}
      <path
        d="M47 37.5C47 45.2 40.2 50 31.2 50C24.8 50 19.7 47.5 17 43.4C16.3 42.3 16.7 40.8 17.9 40.2C19 39.6 20.4 40 21.1 41C23.1 43.9 26.7 45.5 31.2 45.5C37.5 45.5 42 42.3 42 37.7C42 34.2 38.9 32.6 32.2 31.5L29.8 31.1C28.2 30.8 27.2 29.3 27.6 27.8C28 26.4 29.4 25.6 30.9 25.9L33.5 26.4C42.5 27.9 47 31.2 47 37.5Z"
        fill={`url(#${ribbonBotId})`}
      />

      {/* Acoustic Equalizer Seed Dots (Left & Right micro-nodes) */}
      <circle cx="14.5" cy="34.5" r="2.2" fill="#FFF3DC" opacity="0.88" />
      <circle cx="49.5" cy="29.5" r="2.2" fill="#FFF3DC" opacity="0.88" />

      {/* Central Luminous Seed Node */}
      <circle cx="32" cy="32" r="3.4" fill="#FFFFFF" />
    </svg>
  );
};
