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
    if (!oncePerSession) return 'hold';
    try {
      return sessionStorage.getItem(storageKey) ? 'done' : 'hold';
    } catch {
      return 'hold';
    }
  });

  useEffect(() => {
    if (phase === 'done') {
      onDone?.();
      return;
    }

    const burstTimer = window.setTimeout(() => setPhase('burst'), 500);
    const doneTimer = window.setTimeout(() => {
      try {
        if (oncePerSession) sessionStorage.setItem(storageKey, '1');
      } catch {
        // ignore storage errors
      }
      setPhase('done');
      onDone?.();
    }, 1250);

    return () => {
      window.clearTimeout(burstTimer);
      window.clearTimeout(doneTimer);
    };
  }, [phase, oncePerSession, onDone]);

  if (phase === 'done') return null;

  return (
    <div
      aria-hidden="true"
      className={`fixed inset-0 z-50 flex items-center justify-center bg-[#040b16] transition-opacity duration-300 ${
        phase === 'burst' ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Blast / Shockwave Rings */}
      <span
        className={`absolute h-32 w-32 rounded-full border-2 border-[#D4A72C]/70 transition-all duration-700 ease-out ${
          phase === 'burst' ? 'scale-[7.5] opacity-0' : 'scale-100 opacity-90'
        }`}
      />
      <span
        className={`absolute h-32 w-32 rounded-full bg-[#0F4C9C]/35 blur-xl transition-all duration-700 ease-out ${
          phase === 'burst' ? 'scale-[6] opacity-0' : 'scale-95 opacity-80'
        }`}
      />

      {/* Center Logo */}
      <div
        className={`relative flex flex-col items-center gap-3 transition-transform duration-700 ease-out ${
          phase === 'burst' ? 'scale-[2.3]' : 'scale-100'
        }`}
      >
        <div className="flex h-28 w-28 items-center justify-center rounded-3xl border border-[#D4A72C]/40 bg-[#07152b] shadow-2xl shadow-[#0F4C9C]/40">
          <ParmsLogoMark className="h-20 w-20" />
        </div>
        <div className="text-center">
          <div className="text-lg font-extrabold tracking-[0.22em] text-white">
            {brandName}
          </div>
          <div className="text-[10px] font-semibold tracking-[0.18em] text-[#D4A72C]">
            {subLabel}
          </div>
        </div>
      </div>
    </div>
  );
}