'use client';

import React from 'react';

/**
 * Clean animated SVG illustration for the landing page Hero.
 * Shows mobile phones syncing a music queue into a monitor display (no red/blue equalizer bars).
 */
export function HeroSvgArt() {
  return (
    <div style={{ width: '100%', maxWidth: '460px', margin: '0 auto' }}>
      <style>{`
        .ct-svg-pulse {
          animation: ctSvgPulse 3s ease-in-out infinite;
          transform-origin: center;
        }
        .ct-svg-dash {
          stroke-dasharray: 6 8;
          animation: ctSvgDash 2s linear infinite;
        }
        .ct-svg-float {
          animation: ctSvgFloat 4.2s ease-in-out infinite;
        }
        .ct-svg-wave {
          animation: ctSvgWave 3.2s ease-in-out infinite;
        }
        @keyframes ctSvgPulse {
          0%, 100% { opacity: 0.3; transform: scale(0.96); }
          50% { opacity: 0.75; transform: scale(1.04); }
        }
        @keyframes ctSvgDash {
          to { stroke-dashoffset: -28; }
        }
        @keyframes ctSvgFloat {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-6px); }
        }
        @keyframes ctSvgWave {
          0%, 100% { opacity: 0.35; }
          50% { opacity: 0.9; }
        }
      `}</style>
      <svg viewBox="0 0 420 260" fill="none" xmlns="http://www.w3.org/2000/svg" style={{ width: '100%', height: 'auto', display: 'block' }}>
        <defs>
          <linearGradient id="ctSoftLine" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="rgba(255,255,255,0.2)" />
            <stop offset="50%" stopColor="rgba(255,255,255,0.75)" />
            <stop offset="100%" stopColor="rgba(255,255,255,0.2)" />
          </linearGradient>
          <linearGradient id="ctGlassScreen" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="rgba(255,255,255,0.16)" />
            <stop offset="100%" stopColor="rgba(255,255,255,0.04)" />
          </linearGradient>
        </defs>

        {/* Ambient ring */}
        <circle cx="272" cy="126" r="92" stroke="rgba(255,255,255,0.22)" strokeWidth="1" className="ct-svg-pulse" />

        {/* Dashed sync paths */}
        <path d="M90 88 C 125 88, 130 112, 162 112" stroke="url(#ctSoftLine)" strokeWidth="2" className="ct-svg-dash" />
        <path d="M90 176 C 125 176, 132 138, 162 138" stroke="url(#ctSoftLine)" strokeWidth="2" className="ct-svg-dash" />

        {/* Mobile Phone 1 */}
        <g className="ct-svg-float">
          <rect x="26" y="48" width="64" height="92" rx="14" fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.3)" strokeWidth="1.4" />
          <rect x="35" y="62" width="46" height="30" rx="6" fill="rgba(255,255,255,0.14)" />
          <rect x="35" y="100" width="38" height="6" rx="3" fill="rgba(255,255,255,0.55)" />
          <rect x="35" y="112" width="26" height="5" rx="2.5" fill="rgba(255,255,255,0.28)" />
          <circle cx="58" cy="128" r="5" fill="rgba(255,255,255,0.8)" />
        </g>

        {/* Mobile Phone 2 */}
        <g className="ct-svg-float" style={{ animationDelay: '1.1s' }}>
          <rect x="26" y="152" width="64" height="72" rx="14" fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.24)" strokeWidth="1.4" />
          <rect x="35" y="166" width="46" height="8" rx="4" fill="rgba(255,255,255,0.5)" />
          <rect x="35" y="180" width="34" height="6" rx="3" fill="rgba(255,255,255,0.28)" />
          <circle cx="44" cy="202" r="7" fill="rgba(255,255,255,0.28)" />
          <circle cx="64" cy="202" r="7" fill="rgba(255,255,255,0.16)" />
        </g>

        {/* Main Display Monitor */}
        <rect x="162" y="54" width="232" height="142" rx="18" fill="url(#ctGlassScreen)" stroke="rgba(255,255,255,0.32)" strokeWidth="1.5" />
        <rect x="242" y="204" width="72" height="8" rx="4" fill="rgba(255,255,255,0.22)" />
        <rect x="272" y="196" width="12" height="10" fill="rgba(255,255,255,0.18)" />

        {/* LIVE badge */}
        <rect x="176" y="68" width="58" height="20" rx="10" fill="rgba(48,209,88,0.2)" stroke="rgba(48,209,88,0.5)" strokeWidth="1" />
        <circle cx="187" cy="78" r="3.5" fill="#30d158" />
        <text x="195" y="82" fill="#ffffff" fontSize="9.5" fontWeight="700" fontFamily="Inter, sans-serif">LIVE</text>

        {/* Play circle */}
        <circle cx="236" cy="126" r="24" fill="rgba(255,255,255,0.14)" stroke="rgba(255,255,255,0.42)" strokeWidth="1.2" />
        <polygon points="230,115 230,137 248,126" fill="#ffffff" />

        {/* Minimal Queue Lines inside monitor (replaced red/blue equalizer bars) */}
        <g transform="translate(284, 102)">
          <rect x="0" y="0" width="92" height="12" rx="6" fill="rgba(255,255,255,0.16)" className="ct-svg-wave" />
          <rect x="0" y="20" width="76" height="10" rx="5" fill="rgba(255,255,255,0.1)" className="ct-svg-wave" style={{ animationDelay: '0.4s' }} />
          <rect x="0" y="38" width="60" height="10" rx="5" fill="rgba(255,255,255,0.08)" className="ct-svg-wave" style={{ animationDelay: '0.8s' }} />
        </g>

        {/* Progress bar */}
        <rect x="176" y="174" width="204" height="5" rx="2.5" fill="rgba(255,255,255,0.14)" />
        <rect x="176" y="174" width="118" height="5" rx="2.5" fill="rgba(255,255,255,0.75)" />

        {/* Floating heart */}
        <g className="ct-svg-float" style={{ animationDelay: '0.5s' }}>
          <circle cx="386" cy="48" r="14" fill="rgba(255,255,255,0.12)" stroke="rgba(255,255,255,0.35)" strokeWidth="1" />
          <text x="379" y="53" fontSize="13">❤️</text>
        </g>
      </svg>
    </div>
  );
}

/** Animated step illustration: Create Room + Secret Key */
export function StepCreateSvg() {
  return (
    <svg viewBox="0 0 120 72" fill="none" style={{ width: '100%', height: '68px', display: 'block' }}>
      <rect x="8" y="12" width="104" height="48" rx="12" fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.22)" />
      <rect x="20" y="24" width="46" height="8" rx="4" fill="rgba(255,255,255,0.45)" />
      <rect x="20" y="38" width="32" height="6" rx="3" fill="rgba(255,255,255,0.22)" />
      <circle cx="90" cy="36" r="12" fill="rgba(48,209,88,0.2)" stroke="rgba(48,209,88,0.55)" />
      <path d="M85 36h10M90 31v10" stroke="#a7f3be" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** Animated step illustration: Share & Connect Monitor */
export function StepSyncSvg() {
  return (
    <svg viewBox="0 0 120 72" fill="none" style={{ width: '100%', height: '68px', display: 'block' }}>
      <rect x="10" y="16" width="28" height="42" rx="6" fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.28)" />
      <path d="M42 37h26" stroke="rgba(255,255,255,0.6)" strokeWidth="2" strokeDasharray="4 5" />
      <rect x="72" y="14" width="38" height="34" rx="7" fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.28)" />
      <rect x="82" y="52" width="18" height="4" rx="2" fill="rgba(255,255,255,0.28)" />
      <polygon points="88,25 88,37 98,31" fill="rgba(255,255,255,0.85)" />
    </svg>
  );
}

/** Animated step illustration: Vote & Reactions */
export function StepQueueSvg() {
  return (
    <svg viewBox="0 0 120 72" fill="none" style={{ width: '100%', height: '68px', display: 'block' }}>
      <rect x="10" y="14" width="68" height="14" rx="7" fill="rgba(255,255,255,0.14)" stroke="rgba(255,255,255,0.24)" />
      <rect x="10" y="34" width="56" height="12" rx="6" fill="rgba(255,255,255,0.08)" />
      <rect x="10" y="52" width="44" height="10" rx="5" fill="rgba(255,255,255,0.05)" />
      <circle cx="96" cy="28" r="14" fill="rgba(255,255,255,0.1)" stroke="rgba(255,255,255,0.28)" />
      <text x="89" y="33" fontSize="13">🔥</text>
      <circle cx="92" cy="54" r="10" fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.2)" />
      <text x="87" y="58" fontSize="10">❤️</text>
    </svg>
  );
}
