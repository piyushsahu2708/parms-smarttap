import { useId } from 'react';
import { useReducedMotion } from 'framer-motion';

/**
 * Rounded-hexagon fingerprint NFC emblem for Parms Group — SmartTap.
 * Uses only GPU-composited transform/opacity animations for NFC arcs.
 */
export default function SmartTapHexEmblem({
  size = 112,
  showWaves = true,
  className = '',
}) {
  const uid = useId().replace(/:/g, '');
  const reduced = useReducedMotion();
  const goldGradId = `st-gold-${uid}`;
  const hexBgId = `st-hexbg-${uid}`;
  const glowId = `st-glow-${uid}`;

  return (
    <div
      className={`relative inline-flex items-center justify-center select-none ${className}`}
      style={{ width: showWaves ? Math.round(size * 1.95) : size, height: size }}
    >
      {/* Subtle golden ambient halo (static, pointer-events-none) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute rounded-full"
        style={{
          width: size * 1.25,
          height: size * 1.25,
          background:
            'radial-gradient(circle, rgba(212,175,55,0.26) 0%, rgba(52,211,153,0.06) 42%, transparent 72%)',
        }}
      />

      <svg
        viewBox={showWaves ? '0 0 220 120' : '50 0 120 120'}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="relative z-10 h-full w-full"
        role="img"
        aria-label="Parms Group SmartTap emblem"
      >
        <defs>
          <linearGradient id={goldGradId} x1="65" y1="8" x2="155" y2="112" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F5DE8C" />
            <stop offset="50%" stopColor="#D4AF37" />
            <stop offset="100%" stopColor="#A9821E" />
          </linearGradient>
          <linearGradient id={hexBgId} x1="110" y1="10" x2="110" y2="110" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#141D24" />
            <stop offset="100%" stopColor="#06120F" />
          </linearGradient>
          <filter id={glowId} x="-25%" y="-25%" width="150%" height="150%">
            <feGaussianBlur stdDeviation="2.2" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Left NFC Wave Arcs */}
        {showWaves && (
          <g aria-hidden="true">
            <path
              d="M48 39 C38 51 38 69 48 81"
              stroke={`url(#${goldGradId})`}
              strokeWidth="2.4"
              strokeLinecap="round"
              className={reduced ? 'opacity-50' : 'smarttap-nfc-arc-inner'}
            />
            <path
              d="M36 30 C21 47 21 73 36 90"
              stroke={`url(#${goldGradId})`}
              strokeWidth="2.1"
              strokeLinecap="round"
              className={reduced ? 'opacity-30' : 'smarttap-nfc-arc-outer'}
            />
          </g>
        )}

        {/* Right NFC Wave Arcs */}
        {showWaves && (
          <g aria-hidden="true">
            <path
              d="M172 39 C182 51 182 69 172 81"
              stroke={`url(#${goldGradId})`}
              strokeWidth="2.4"
              strokeLinecap="round"
              className={reduced ? 'opacity-50' : 'smarttap-nfc-arc-inner'}
            />
            <path
              d="M184 30 C199 47 199 73 184 90"
              stroke={`url(#${goldGradId})`}
              strokeWidth="2.1"
              strokeLinecap="round"
              className={reduced ? 'opacity-30' : 'smarttap-nfc-arc-outer'}
            />
          </g>
        )}

        {/* Outer Rounded Hexagon Frame */}
        <path
          d="M104 9 Q110 5.5 116 9 L152 30 Q158 33.5 158 40.5 L158 79.5 Q158 86.5 152 90 L116 111 Q110 114.5 104 111 L68 90 Q62 86.5 62 79.5 L62 40.5 Q62 33.5 68 30 Z"
          fill={`url(#${hexBgId})`}
          stroke={`url(#${goldGradId})`}
          strokeWidth="3.2"
          filter={`url(#${glowId})`}
        />

        {/* Inner subtle emerald-gold bevel */}
        <path
          d="M105.5 17 Q110 14.5 114.5 17 L145.5 35 Q150 37.5 150 42.5 L150 77.5 Q150 82.5 145.5 85 L114.5 103 Q110 105.5 105.5 103 L74.5 85 Q70 82.5 70 77.5 L70 42.5 Q70 37.5 74.5 35 Z"
          stroke="#10B981"
          strokeOpacity="0.28"
          strokeWidth="1.2"
        />

        {/* Concentric Fingerprint / SmartTap "P" Ridges */}
        <g
          stroke={`url(#${goldGradId})`}
          strokeWidth="4.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        >
          {/* Outer ridge */}
          <path d="M84 74 V57 C84 42.6 95.6 31 110 31 C124.4 31 136 42.6 136 57 C136 60 135.5 62.5 134.5 65" />
          <path d="M132 73 C128 80 120 84.5 111 85" />

          {/* Mid ridge */}
          <path d="M92.5 80 V57 C92.5 47.3 100.3 39.5 110 39.5 C119.7 39.5 127.5 47.3 127.5 57 C127.5 66.7 119.7 74.5 110 74.5 H108" />

          {/* Core "P" stem + loop */}
          <path d="M101.5 99 V57 C101.5 52.3 105.3 48.5 110 48.5 C114.7 48.5 118.5 52.3 118.5 57 C118.5 61.7 114.7 65.5 110 65.5 H101.5" />
        </g>
      </svg>
    </div>
  );
}
