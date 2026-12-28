import { useEffect, useState } from 'react';
import ParmsLogoMark from './ParmsLogoMark';

export default function SplashBurst({
  brandName = 'PARMS',
  subLabel = 'GROUP COMPANY · SMARTTAP',
  oncePerSession = true,
  onDone,
}) {
  const storageKey = 'parms_splash_seen_v1';

  const [phase, setPhase] = useState(() => {
    if (!oncePerSession) return 'idle';
    try {
      return sessionStorage.getItem(storageKey) ? 'done' : 'idle';
    } catch {
      return 'idle';
    }
  });

  useEffect(() => {
    if (phase === 'expand') {
      const t = window.setTimeout(() => setPhase('burst'), 1100);
      return () => window.clearTimeout(t);
    }

    if (phase === 'burst') {
      const t = window.setTimeout(() => {
        try {
          if (oncePerSession) sessionStorage.setItem(storageKey, '1');
        } catch {
          // ignore storage errors
        }
        setPhase('done');
      }, 800);
      return () => window.clearTimeout(t);
    }

    if (phase === 'done') {
      onDone?.();
    }
  }, [phase, oncePerSession, onDone]);

  const handleTap = () => {
    if (phase !== 'idle') return;
    setPhase('expand');
  };

  if (phase === 'done') return null;

  const isExpanded = phase === 'expand' || phase === 'burst';
  const isBurst = phase === 'burst';

  return (
    <div
      onClick={handleTap}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') handleTap();
      }}
      aria-label="Tap Parms logo to enter login"
      className={`fixed inset-0 z-50 flex cursor-pointer select-none items-center justify-center overflow-hidden bg-background transition-opacity duration-500 ease-out ${
        isBurst ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Layer 1 — Inner Gold Ring */}
      <span
        style={{ transitionDelay: '0ms' }}
        className={`absolute h-32 w-32 rounded-full border-2 border-primary/80 transition-all duration-1000 ease-out ${
          isBurst
            ? 'scale-[4.5] opacity-0'
            : isExpanded
              ? 'scale-[1.7] opacity-75'
              : 'scale-90 opacity-0'
        }`}
      />

      {/* Layer 2 — Royal Blue Ring */}
      <span
        style={{ transitionDelay: '180ms' }}
        className={`absolute h-32 w-32 rounded-full border-2 border-brand-blue/75 transition-all duration-1000 ease-out ${
          isBurst
            ? 'scale-[6] opacity-0'
            : isExpanded
              ? 'scale-[2.5] opacity-60'
              : 'scale-90 opacity-0'
        }`}
      />

      {/* Layer 3 — Outer Gold Soft Ring */}
      <span
        style={{ transitionDelay: '360ms' }}
        className={`absolute h-32 w-32 rounded-full border border-primary/50 transition-all duration-1000 ease-out ${
          isBurst
            ? 'scale-[7.5] opacity-0'
            : isExpanded
              ? 'scale-[3.3] opacity-45'
              : 'scale-90 opacity-0'
        }`}
      />

      {/* Layer 4 — Ambient Blue Glow Wave */}
      <span
        style={{ transitionDelay: '220ms' }}
        className={`absolute h-36 w-36 rounded-full bg-brand-blue/25 blur-2xl transition-all duration-1000 ease-out ${
          isBurst
            ? 'scale-[7] opacity-0'
            : isExpanded
              ? 'scale-[2.8] opacity-80'
              : 'scale-75 opacity-0'
        }`}
      />

      {/* Center Logo */}
      <div
        className={`relative z-10 flex flex-col items-center gap-3 transition-all duration-700 ease-out ${
          isBurst
            ? 'scale-[1.9] opacity-0'
            : isExpanded
              ? 'scale-105 opacity-100'
              : 'scale-100 opacity-100 active:scale-95'
        }`}
      >
        <div
          className={`flex h-28 w-28 items-center justify-center rounded-3xl border border-primary/50 bg-background shadow-2xl shadow-brand-blue/50 ${
            phase === 'idle' ? 'animate-pulse' : ''
          }`}
        >
          <ParmsLogoMark className="h-20 w-20" />
        </div>

        <div className="text-center">
          <div className="text-lg font-extrabold tracking-[0.22em] text-foreground">
            {brandName}
          </div>
          <div className="text-xs font-semibold tracking-[0.18em] text-primary">
            {subLabel}
          </div>
          {phase === 'idle' && (
            <div className="mt-4 text-xs tracking-widest uppercase text-muted-foreground">
              Tap to enter
            </div>
          )}
        </div>
      </div>
    </div>
  );
}