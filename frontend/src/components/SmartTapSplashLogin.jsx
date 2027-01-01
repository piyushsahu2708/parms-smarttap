import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Check,
  ChevronRight,
  Eye,
  EyeOff,
  IdCard,
  Loader2,
  Lock,
  RotateCcw,
  ScanFace,
  ShieldCheck,
  User,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { hapticDetent } from '../lib/haptics';

const SPLASH_KEY = 'smarttap_splash_seen';
const EASE_LUXURY = [0.22, 1, 0.36, 1];

// Deterministic twinkling gold dust particles (top-left -> bottom-right flow)
const GOLD_DUST = Array.from({ length: 26 }, (_, i) => ({
  id: i,
  left: `${((i * 37) % 94) + 2}%`,
  top: `${((i * 29) % 86) + 4}%`,
  size: (i % 3) + 1.8,
  duration: 2.2 + (i % 5) * 0.48,
  delay: (i % 7) * 0.22,
}));

// Sparkles flanking the hexagon during Phase 3 NFC side-wave flashes
const WAVE_SPARKLES = [
  { id: 'l1', x: -86, y: -22, delay: 0.1 },
  { id: 'l2', x: -102, y: 8, delay: 0.35 },
  { id: 'l3', x: -78, y: 34, delay: 0.6 },
  { id: 'r1', x: 86, y: -20, delay: 0.15 },
  { id: 'r2', x: 104, y: 10, delay: 0.4 },
  { id: 'r3', x: 78, y: 32, delay: 0.65 },
];

/**
 * Rounded-hexagon emerald & gold fingerprint emblem with 3 concentric
 * NFC wave arcs on each side + optional Phase 2 border shimmer sweep.
 */
function HexNfcEmblem({ size = 108, waveIntensity = 'idle', shimmer = false }) {
  const uid = useId().replace(/:/g, '');
  const reduced = useReducedMotion();
  const goldId = `st10-gold-${uid}`;
  const bgId = `st10-bg-${uid}`;
  const clipId = `st10-clip-${uid}`;

  const waveClass = (idx) => {
    if (reduced || waveIntensity === 'off') return 'opacity-0';
    if (waveIntensity === 'flash') {
      return idx === 1 ? 'st10-wave-1' : idx === 2 ? 'st10-wave-2' : 'st10-wave-3';
    }
    return idx === 1 ? 'opacity-45' : idx === 2 ? 'opacity-28' : 'opacity-16';
  };

  return (
    <div
      className="relative inline-flex items-center justify-center select-none"
      style={{ width: Math.round(size * 2.15), height: size }}
    >
      {/* Side sparkle dust during Phase 3 */}
      {!reduced &&
        waveIntensity === 'flash' &&
        WAVE_SPARKLES.map((sp) => (
          <motion.span
            key={sp.id}
            aria-hidden="true"
            initial={{ opacity: 0, scale: 0.3 }}
            animate={{ opacity: [0, 0.95, 0], scale: [0.3, 1.15, 0.3] }}
            transition={{
              duration: 1.25,
              delay: sp.delay,
              repeat: Infinity,
              ease: 'easeInOut',
            }}
            style={{
              left: '50%',
              top: '50%',
              marginLeft: sp.x,
              marginTop: sp.y,
            }}
            className="pointer-events-none absolute h-1.5 w-1.5 rounded-full bg-[#F9E8AD] shadow-[0_0_8px_rgba(245,222,140,0.85)]"
          />
        ))}

      <svg
        viewBox="0 0 260 120"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="relative z-10 h-full w-full"
        role="img"
        aria-label="Parms Group SmartTap emblem"
      >
        <defs>
          <linearGradient id={goldId} x1="85" y1="8" x2="175" y2="112" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F9E8AD" />
            <stop offset="50%" stopColor="#D4AF37" />
            <stop offset="100%" stopColor="#A8821D" />
          </linearGradient>
          <linearGradient id={bgId} x1="130" y1="10" x2="130" y2="110" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0A2820" />
            <stop offset="100%" stopColor="#050C0A" />
          </linearGradient>
          <clipPath id={clipId}>
            <path d="M124 9 Q130 5.5 136 9 L172 30 Q178 33.5 178 40.5 L178 79.5 Q178 86.5 172 90 L136 111 Q130 114.5 124 111 L88 90 Q82 86.5 82 79.5 L82 40.5 Q82 33.5 88 30 Z" />
          </clipPath>
        </defs>

        {/* Left 3 concentric NFC wave arcs */}
        <g aria-hidden="true">
          <path
            d="M69 40 C60 52 60 68 69 80"
            stroke={`url(#${goldId})`}
            strokeWidth="2.5"
            strokeLinecap="round"
            className={waveClass(1)}
          />
          <path
            d="M55 30 C41 47 41 73 55 90"
            stroke={`url(#${goldId})`}
            strokeWidth="2.2"
            strokeLinecap="round"
            className={waveClass(2)}
          />
          <path
            d="M41 20 C22 43 22 77 41 100"
            stroke={`url(#${goldId})`}
            strokeWidth="1.9"
            strokeLinecap="round"
            className={waveClass(3)}
          />
        </g>

        {/* Right 3 concentric NFC wave arcs */}
        <g aria-hidden="true">
          <path
            d="M191 40 C200 52 200 68 191 80"
            stroke={`url(#${goldId})`}
            strokeWidth="2.5"
            strokeLinecap="round"
            className={waveClass(1)}
          />
          <path
            d="M205 30 C219 47 219 73 205 90"
            stroke={`url(#${goldId})`}
            strokeWidth="2.2"
            strokeLinecap="round"
            className={waveClass(2)}
          />
          <path
            d="M219 20 C238 43 238 77 219 100"
            stroke={`url(#${goldId})`}
            strokeWidth="1.9"
            strokeLinecap="round"
            className={waveClass(3)}
          />
        </g>

        {/* Outer rounded hexagon frame */}
        <path
          d="M124 9 Q130 5.5 136 9 L172 30 Q178 33.5 178 40.5 L178 79.5 Q178 86.5 172 90 L136 111 Q130 114.5 124 111 L88 90 Q82 86.5 82 79.5 L82 40.5 Q82 33.5 88 30 Z"
          fill={`url(#${bgId})`}
          stroke={`url(#${goldId})`}
          strokeWidth="3.2"
        />

        {/* Inner emerald bevel */}
        <path
          d="M125.5 17 Q130 14.5 134.5 17 L165.5 35 Q170 37.5 170 42.5 L170 77.5 Q170 82.5 165.5 85 L134.5 103 Q130 105.5 125.5 103 L94.5 85 Q90 82.5 90 77.5 L90 42.5 Q90 37.5 94.5 35 Z"
          stroke="#10B981"
          strokeOpacity="0.3"
          strokeWidth="1.2"
        />

        {/* Concentric Fingerprint / SmartTap "P" Ridges */}
        <g
          stroke={`url(#${goldId})`}
          strokeWidth="4.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        >
          <path d="M104 74 V57 C104 42.6 115.6 31 130 31 C144.4 31 156 42.6 156 57 C156 60 155.5 62.5 154.5 65" />
          <path d="M152 73 C148 80 140 84.5 131 85" />
          <path d="M112.5 80 V57 C112.5 47.3 120.3 39.5 130 39.5 C139.7 39.5 147.5 47.3 147.5 57 C147.5 66.7 139.7 74.5 130 74.5 H128" />
          <path d="M121.5 99 V57 C121.5 52.3 125.3 48.5 130 48.5 C134.7 48.5 138.5 52.3 138.5 57 C138.5 61.7 134.7 65.5 130 65.5 H121.5" />
        </g>

        {/* Phase 2 crisp gold shimmer sweep clipped to hexagon */}
        {shimmer && !reduced && (
          <g clipPath={`url(#${clipId})`} aria-hidden="true">
            <rect
              x="80"
              y="0"
              width="34"
              height="120"
              fill="rgba(255, 246, 208, 0.42)"
              className="st10-emblem-shimmer"
            />
          </g>
        )}
      </svg>
    </div>
  );
}

/**
 * Exact 10.0s 6-phase splash-to-login motion experience for Parms SmartTap:
 *   Phase 1 [0.0s – 1.2s]: Diagonal silk ribbons & twinkling gold dust
 *   Phase 2 [1.2s – 2.4s]: Hexagon emblem entry (#0A2820 fill, gold rim) + warm bloom
 *   Phase 3 [2.4s – 4.3s]: 3L + 3R NFC pulse waves & ribbon dissolve
 *   Phase 4 [4.3s – 6.2s]: Shared-element morph to Login dark-glass card & radar rings
 *   Phase 5 [6.2s – 8.5s]: Create Account cards stagger reveal
 *   Phase 6 [8.5s – 10.0s]: Quick Sign-In, periodic gold sheen sweep & settled footer
 */
export default function SmartTapSplashLogin({
  identifier,
  onIdentifierChange,
  password,
  onPasswordChange,
  rememberMe,
  onRememberMeChange,
  loading = false,
  error = '',
  checkingSession = false,
  onSubmit,
  onForgotPassword,
  onSelectOwnerSignup,
  onSelectEmployeeSignup,
  passkeySupported = false,
  onPasskeyHint,
  forceReplay = false,
  onSplashComplete,
  exiting = false,
}) {
  const reduced = useReducedMotion();

  const [runId, setRunId] = useState(0);
  const [phase, setPhase] = useState(() => {
    if (typeof window === 'undefined') return 6;
    try {
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return 6;
      if (forceReplay) return 1;
      return sessionStorage.getItem(SPLASH_KEY) === '1' ? 6 : 1;
    } catch {
      return 6;
    }
  });
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [ctaSheenKey, setCtaSheenKey] = useState(0);
  // Muted by default so browser autoplay policies never block rendering
  const [audioEnabled, setAudioEnabled] = useState(false);

  const timersRef = useRef([]);
  const audioCtxRef = useRef(null);
  const completedRef = useRef(false);
  const activePhase = reduced ? 6 : phase;

  const notifyComplete = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    onSplashComplete?.();
  }, [onSplashComplete]);

  const stopAmbientAudio = useCallback(() => {
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  }, []);

  const startAmbientAudio = useCallback(() => {
    if (typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    stopAmbientAudio();
    try {
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const now = ctx.currentTime;

      const master = ctx.createGain();
      master.gain.setValueAtTime(0.0001, now);
      master.gain.exponentialRampToValueAtTime(0.06, now + 1.4);
      master.gain.exponentialRampToValueAtTime(0.0001, now + 10.2);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(920, now);
      lp.frequency.exponentialRampToValueAtTime(1600, now + 5.5);
      lp.frequency.exponentialRampToValueAtTime(760, now + 10.0);

      master.connect(lp);
      lp.connect(ctx.destination);

      // Soft warm fifth synth pad (C3, G3, D4)
      [130.81, 196.0, 293.66].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = i === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        g.gain.setValueAtTime(i === 0 ? 0.34 : 0.16, now);
        osc.connect(g);
        g.connect(master);
        osc.start(now);
        osc.stop(now + 10.3);
      });

      // Gentle bell/chime arpeggio rising across the 10-second arc
      const chimes = [
        { t: 1.25, f: 523.25 }, // C5
        { t: 2.45, f: 659.25 }, // E5
        { t: 3.35, f: 783.99 }, // G5
        { t: 4.4, f: 987.77 },  // B5
        { t: 6.25, f: 1174.66 }, // D6
        { t: 8.5, f: 1318.51 }, // E6
      ];
      chimes.forEach(({ t, f }) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, now + t);
        g.gain.setValueAtTime(0.0001, now + t);
        g.gain.exponentialRampToValueAtTime(0.24, now + t + 0.08);
        g.gain.exponentialRampToValueAtTime(0.0001, now + t + 1.45);
        osc.connect(g);
        g.connect(master);
        osc.start(now + t);
        osc.stop(now + t + 1.55);
      });
    } catch {
      stopAmbientAudio();
    }
  }, [stopAmbientAudio]);

  const toggleAmbientAudio = () => {
    if (audioEnabled) {
      setAudioEnabled(false);
      stopAmbientAudio();
    } else {
      setAudioEnabled(true);
      startAmbientAudio();
    }
  };

  useEffect(() => () => stopAmbientAudio(), [stopAmbientAudio]);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  }, []);

  const skipToFinal = useCallback(() => {
    clearTimers();
    stopAmbientAudio();
    setAudioEnabled(false);
    try {
      sessionStorage.setItem(SPLASH_KEY, '1');
    } catch {
      // ignore storage errors
    }
    setPhase(6);
    notifyComplete();
  }, [clearTimers, stopAmbientAudio, notifyComplete]);

  // If reduced motion or already seen on mount, signal completion immediately
  useEffect(() => {
    if (reduced || (!forceReplay && activePhase >= 6)) {
      const id = window.setTimeout(() => notifyComplete(), 0);
      return () => window.clearTimeout(id);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);

  // Schedule exact 10.0s choreography matching the 6 timed phases
  useEffect(() => {
    if (reduced || activePhase >= 6) return undefined;
    clearTimers();
    completedRef.current = false;

    const t2 = window.setTimeout(() => setPhase(2), 1200);
    const t3 = window.setTimeout(() => setPhase(3), 2400);
    const t4 = window.setTimeout(() => setPhase(4), 4300);
    const t5 = window.setTimeout(() => setPhase(5), 6200);
    const t6 = window.setTimeout(() => {
      setPhase(6);
      setCtaSheenKey((k) => k + 1);
      try {
        sessionStorage.setItem(SPLASH_KEY, '1');
      } catch {
        // ignore storage errors
      }
      notifyComplete();
    }, 8500);

    timersRef.current = [t2, t3, t4, t5, t6];
    return clearTimers;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId, reduced]);

  // Periodic slow gold metallic sheen sweep across Sign In -> once settled
  useEffect(() => {
    if (reduced || activePhase < 6) return undefined;
    const interval = window.setInterval(() => {
      setCtaSheenKey((k) => k + 1);
    }, 4800);
    return () => window.clearInterval(interval);
  }, [activePhase, reduced]);

  const handleReplayIntro = () => {
    if (reduced) return;
    hapticDetent('soft');
    clearTimers();
    try {
      sessionStorage.removeItem(SPLASH_KEY);
    } catch {
      // ignore
    }
    if (audioEnabled) startAmbientAudio();
    setPhase(1);
    setRunId((n) => n + 1);
  };

  const handleCapsLock = (e) => {
    if (typeof e.getModifierState === 'function') {
      setCapsLockOn(e.getModifierState('CapsLock'));
    }
  };

  const showRibbons = !reduced && activePhase <= 3;
  const showLoginForm = activePhase >= 4;
  const showCreateAccount = activePhase >= 5;
  const showQuickSignIn = activePhase >= 6;

  const stagger = (idx, baseDelay = 0.08) =>
    reduced
      ? { initial: { opacity: 1, y: 0 }, animate: { opacity: 1, y: 0 } }
      : {
          initial: { opacity: 0, y: 12 },
          animate: { opacity: 1, y: 0 },
          transition: {
            duration: 0.45,
            delay: baseDelay + idx * 0.07,
            ease: EASE_LUXURY,
          },
        };

  return (
    <motion.div
      animate={
        exiting && !reduced
          ? { opacity: 0, scale: 0.985 }
          : { opacity: 1, scale: 1 }
      }
      transition={{ duration: reduced ? 0.01 : 0.34, ease: EASE_LUXURY }}
      style={{
        paddingTop: 'max(20px, env(safe-area-inset-top, 0px))',
        paddingBottom: 'max(20px, env(safe-area-inset-bottom, 0px))',
      }}
      className="st10-canvas relative min-h-[100dvh] w-full overflow-hidden flex items-center justify-center px-4"
    >
      {/* Phase 1–3: Diagonal flowing champagne-gold silk ribbons (dissolve at Phase 3 end) */}
      <AnimatePresence>
        {showRibbons && (
          <motion.div
            key={`ribbons-${runId}`}
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: activePhase === 3 ? 0.14 : 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: activePhase === 3 ? 1.5 : 0.65, ease: EASE_LUXURY }}
            className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
          >
            <div className="st10-ribbon-a absolute -inset-x-1/2 top-[12%] h-40 sm:h-52" />
            <div className="st10-ribbon-b absolute -inset-x-1/2 top-[44%] h-28 sm:h-36" />
            <div className="st10-ribbon-c absolute -inset-x-1/2 top-[72%] h-24 sm:h-32" />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Fine twinkling gold dust particles sweeping top-left -> bottom-right */}
      {!reduced && activePhase <= 3 && (
        <div
          key={`dust-${runId}`}
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
        >
          {GOLD_DUST.map((pt) => (
            <motion.span
              key={pt.id}
              initial={{ opacity: 0 }}
              animate={{ opacity: activePhase === 3 ? 0.35 : 0.9 }}
              transition={{ duration: 1.1 }}
              style={{
                left: pt.left,
                top: pt.top,
                width: pt.size,
                height: pt.size,
                animationDuration: `${pt.duration}s`,
                animationDelay: `${pt.delay}s`,
              }}
              className="st10-dust absolute rounded-full bg-[#F5DE8C] shadow-[0_0_8px_rgba(229,199,107,0.8)]"
            />
          ))}
        </div>
      )}

      {/* Faint concentric radar rings behind settled header (Phase 4 & 5) */}
      {showLoginForm && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-0 flex items-center justify-center"
        >
          <span
            className={`absolute h-[420px] w-[420px] rounded-full border border-[#D4AF37]/[0.10] ${
              reduced ? '' : 'st10-radar-ring'
            }`}
          />
          <span
            style={{ animationDelay: '0.9s' }}
            className={`absolute h-[620px] w-[620px] rounded-full border border-[#10B981]/[0.07] ${
              reduced ? '' : 'st10-radar-ring'
            }`}
          />
          <span
            style={{ animationDelay: '1.8s' }}
            className={`hidden sm:block absolute h-[820px] w-[820px] rounded-full border border-[#D4AF37]/[0.05] ${
              reduced ? '' : 'st10-radar-ring'
            }`}
          />
        </div>
      )}

      {/* Ambient Audio Toggle (muted by default) & Skip Intro pill during Phases 1–5 */}
      <AnimatePresence>
        {activePhase < 6 && (
          <motion.div
            key="splash-controls"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.25 }}
            style={{ top: 'max(14px, env(safe-area-inset-top, 0px))' }}
            className="fixed inset-x-4 z-40 mx-auto flex max-w-[440px] items-center justify-between gap-2"
          >
            <button
              type="button"
              onClick={toggleAmbientAudio}
              aria-pressed={audioEnabled}
              aria-label={audioEnabled ? 'Mute ambient audio' : 'Enable ambient audio'}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#D4AF37]/30 bg-[#050C0A]/80 px-3.5 text-[11px] font-semibold text-[#C8D5D0] backdrop-blur-md transition hover:border-[#D4AF37]/60 hover:text-[#E5C76B] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4AF37]"
            >
              {audioEnabled ? (
                <Volume2 className="h-3.5 w-3.5 text-[#E5C76B]" />
              ) : (
                <VolumeX className="h-3.5 w-3.5 text-[#9FB0AA]" />
              )}
              <span>{audioEnabled ? 'Sound On' : 'Muted'}</span>
            </button>

            <button
              type="button"
              onClick={skipToFinal}
              className="min-h-[44px] rounded-full border border-[#D4AF37]/35 bg-[#050C0A]/80 px-4 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#E5C76B] backdrop-blur-md transition hover:border-[#F5DE8C] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4AF37]"
            >
              Skip Intro
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* =================================================================
          SPLASH STAGES (Phases 1 – 3)
          ================================================================= */}
      <AnimatePresence mode="wait">
        {!showLoginForm ? (
          <motion.div
            key={`splash-stage-${runId}`}
            initial={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.45, ease: EASE_LUXURY }}
            className="relative z-10 flex min-h-[70dvh] w-full flex-col items-center justify-center"
          >
            {/* Phase 2 [1.2s–2.3s] & Phase 3 [2.4s–4.3s]: Emblem flash bloom + NFC side waves */}
            <AnimatePresence>
              {activePhase >= 2 && (
                <motion.div
                  key={`splash-emblem-${runId}`}
                  layoutId="smarttap-logo"
                  initial={{ scale: 0.85, y: 18, opacity: 0 }}
                  animate={{ scale: 1, y: 0, opacity: 1 }}
                  transition={{ duration: 0.85, ease: EASE_LUXURY }}
                  className="relative flex items-center justify-center"
                >
                  {/* Warm champagne radial flash bloom behind emblem */}
                  <motion.div
                    aria-hidden="true"
                    initial={{ scale: 0.5, opacity: 0 }}
                    animate={
                      activePhase === 2
                        ? { scale: [0.5, 1.45, 1.2], opacity: [0, 0.85, 0.35] }
                        : { scale: 1.25, opacity: 0.28 }
                    }
                    transition={{ duration: 1.05, ease: EASE_LUXURY }}
                    className="pointer-events-none absolute h-64 w-64 rounded-full"
                    style={{
                      background:
                        'radial-gradient(circle, rgba(245,222,140,0.48) 0%, rgba(212,175,55,0.18) 38%, rgba(52,211,153,0.06) 62%, transparent 74%)',
                    }}
                  />

                  <HexNfcEmblem
                    size={138}
                    waveIntensity={activePhase >= 3 ? 'flash' : 'off'}
                    shimmer={activePhase === 2}
                  />
                </motion.div>
              )}
            </AnimatePresence>

            {/* Brand micro-label appears gently during Phase 2–3 */}
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: activePhase >= 2 ? 1 : 0, y: activePhase >= 2 ? 0 : 12 }}
              transition={{ duration: 0.55, delay: 0.22, ease: EASE_LUXURY }}
              className="mt-6 text-center"
            >
              <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.24em] text-[#E5C76B]">
                <span>Parms Group Company</span>
                <span aria-hidden="true" className="h-1.5 w-1.5 rotate-45 bg-[#E5C76B]" />
              </div>
              <p className="mt-1.5 text-sm font-medium text-[#9FB0AA]">
                {activePhase === 1
                  ? 'Initializing SmartTap...'
                  : activePhase === 2
                  ? 'Parms SmartTap'
                  : 'Ready to Connect'}
              </p>
            </motion.div>
          </motion.div>
        ) : checkingSession ? (
          <motion.div
            key="session-checking"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="relative z-10 flex flex-col items-center gap-3"
          >
            <motion.div layoutId="smarttap-logo">
              <HexNfcEmblem size={88} waveIntensity="flash" />
            </motion.div>
            <span className="text-xs font-semibold uppercase tracking-[0.22em] text-[#E5C76B]">
              Opening Dashboard...
            </span>
          </motion.div>
        ) : (
          /* =============================================================
             PHASE 4 [4.5s – 6.4s] & PHASE 5 [7.1s – 9.4s]
             Header Settle + Glass Login Card + Create Account Cascade
             ============================================================= */
          <motion.main
            key="login-stage"
            layout
            initial={reduced ? { opacity: 1, y: 0 } : { opacity: 0, y: 26 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: reduced ? 0.01 : 0.6, ease: EASE_LUXURY }}
            className="relative z-10 w-full max-w-[440px]"
          >
            <motion.div
              layout
              transition={{ duration: reduced ? 0.01 : 0.65, ease: EASE_LUXURY }}
              className={`st10-card rounded-[28px] px-6 sm:px-7 ${
                showCreateAccount ? 'py-5 sm:py-6 space-y-4' : 'py-7 sm:py-8 space-y-5'
              }`}
            >
              {/* Header settles at top with shared-element emblem */}
              <motion.header layout className="flex flex-col items-center text-center">
                <motion.div
                  layoutId="smarttap-logo"
                  transition={{ duration: reduced ? 0.01 : 0.65, ease: EASE_LUXURY }}
                  className={showCreateAccount ? 'mb-2' : 'mb-3'}
                >
                  <HexNfcEmblem
                    size={showCreateAccount ? 84 : 96}
                    waveIntensity="idle"
                  />
                </motion.div>

                <motion.div
                  {...stagger(0)}
                  className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-[#E5C76B]"
                >
                  <span>Parms Group Company</span>
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 rotate-45 bg-[#E5C76B] shadow-[0_0_8px_rgba(229,199,107,0.75)]"
                  />
                </motion.div>

                <motion.h1
                  {...stagger(1)}
                  className="st10-gold-title mt-1.5 text-[22px] sm:text-2xl font-bold tracking-tight"
                >
                  Parms SmartTap Login
                </motion.h1>

                <motion.p
                  {...stagger(2)}
                  className="mt-1 text-[13px] leading-relaxed text-[#9FB0AA]"
                >
                  Manage your NFC stand, reviews, and live hub.
                </motion.p>
              </motion.header>

              {/* Inline Error Banner */}
              <AnimatePresence mode="wait">
                {error && (
                  <motion.div
                    key="st10-error"
                    role="alert"
                    initial={reduced ? { opacity: 1 } : { opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
                    transition={{ duration: 0.2 }}
                    className="flex items-start gap-2.5 rounded-2xl border border-[#F87171]/35 bg-[#F87171]/12 px-3.5 py-2.5 text-xs text-[#FCA5A5]"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F87171]" />
                    <span className="leading-relaxed">{error}</span>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Login Form */}
              <form onSubmit={onSubmit} className="space-y-3">
                <motion.label
                  {...stagger(3)}
                  htmlFor="st10-identifier"
                  className="st10-field cursor-text px-3.5 py-2"
                >
                  <User className="mr-3 h-4 w-4 shrink-0 text-[#D4AF37]" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-[10px] font-medium tracking-wide text-[#9FB0AA]">
                      User / Email
                    </span>
                    <input
                      id="st10-identifier"
                      type="text"
                      required
                      autoComplete="username"
                      placeholder="Username or email"
                      value={identifier}
                      onChange={(e) => onIdentifierChange(e.target.value)}
                      className="w-full bg-transparent text-sm text-[#F4F7F6] placeholder:text-[#667872] focus:outline-none"
                    />
                  </span>
                </motion.label>

                <motion.div {...stagger(4)} className="space-y-1">
                  <label
                    htmlFor="st10-password"
                    className="st10-field cursor-text px-3.5 py-2"
                  >
                    <Lock className="mr-3 h-4 w-4 shrink-0 text-[#D4AF37]" />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="text-[10px] font-medium tracking-wide text-[#9FB0AA]">
                        Password
                      </span>
                      <input
                        id="st10-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        placeholder="Password"
                        value={password}
                        onKeyDown={handleCapsLock}
                        onKeyUp={handleCapsLock}
                        onBlur={() => setCapsLockOn(false)}
                        onChange={(e) => onPasswordChange(e.target.value)}
                        className="w-full bg-transparent pr-2 text-sm text-[#F4F7F6] placeholder:text-[#667872] focus:outline-none"
                      />
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setShowPassword((prev) => !prev);
                        hapticDetent('soft');
                      }}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#9FB0AA] transition hover:bg-white/5 hover:text-[#E5C76B] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#D4AF37]"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </label>
                  {capsLockOn && (
                    <p className="flex items-center gap-1 pl-2 text-[11px] text-[#E5C76B]">
                      <AlertTriangle className="h-3 w-3 shrink-0" /> Caps Lock is on
                    </p>
                  )}
                </motion.div>

                {/* Utility row */}
                <motion.div
                  {...stagger(5)}
                  className="flex items-center justify-between gap-2 pt-0.5 text-xs"
                >
                  <label className="inline-flex cursor-pointer items-center gap-2 select-none text-[#C8D5D0]">
                    <span className="relative flex h-[18px] w-[18px] items-center justify-center">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => {
                          onRememberMeChange(e.target.checked);
                          hapticDetent('soft');
                        }}
                        className="peer sr-only"
                      />
                      <span
                        className={`flex h-[18px] w-[18px] items-center justify-center rounded-md border transition peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#D4AF37] ${
                          rememberMe
                            ? 'border-[#D4AF37] bg-[#10B981] text-[#0B1115]'
                            : 'border-[#9FB0AA]/35 bg-[#0B1115]'
                        }`}
                      >
                        {rememberMe && <Check className="h-3 w-3 stroke-[3]" />}
                      </span>
                    </span>
                    <span>Remember me</span>
                  </label>

                  <button
                    type="button"
                    onClick={onForgotPassword}
                    className="inline-flex items-center gap-1 font-medium text-[#E5C76B] underline decoration-[#D4AF37]/50 underline-offset-4 transition hover:text-[#F9E8AD] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4AF37]"
                  >
                    <span>Forgot password?</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </motion.div>

                {/* Primary Champagne-Gold CTA with timed horizontal metallic sheen sweep */}
                <motion.div {...stagger(6)} className="pt-1">
                  <motion.button
                    type="submit"
                    disabled={loading}
                    whileHover={reduced || loading ? undefined : { scale: 1.01 }}
                    whileTap={reduced || loading ? undefined : { scale: 0.98 }}
                    className="st10-gold-cta flex h-12 w-full items-center justify-center gap-2 rounded-full text-sm font-bold tracking-wide"
                  >
                    {!reduced && ctaSheenKey > 0 && (
                      <span
                        key={ctaSheenKey}
                        aria-hidden="true"
                        className="st10-cta-sheen pointer-events-none absolute inset-y-0 left-0 w-1/2"
                      />
                    )}
                    <span className="relative z-10 inline-flex items-center gap-2">
                      {loading ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Signing In...</span>
                        </>
                      ) : (
                        <>
                          <span>Sign In</span>
                          <ArrowRight className="h-4 w-4" />
                        </>
                      )}
                    </span>
                  </motion.button>
                </motion.div>
              </form>

              {/* PHASE 5 [7.1s – 9.4s]: Create Account Cascade */}
              <AnimatePresence>
                {showCreateAccount && (
                  <motion.div
                    key="create-account-cascade"
                    layout
                    initial={reduced ? { opacity: 1 } : { opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: reduced ? 0.01 : 0.4, ease: EASE_LUXURY }}
                    className="space-y-3 pt-1"
                  >
                    <motion.div
                      initial={reduced ? { opacity: 1, y: 0 } : { opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: reduced ? 0.01 : 0.42, delay: 0.08, ease: EASE_LUXURY }}
                      className="flex items-center gap-3"
                    >
                      <span className="h-px flex-1 bg-gradient-to-r from-transparent to-white/15" />
                      <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#9FB0AA]">
                        New to SmartTap? Create Account
                      </span>
                      <span className="h-px flex-1 bg-gradient-to-l from-transparent to-white/15" />
                    </motion.div>

                    {/* 1) Business Owner Account */}
                    <motion.button
                      type="button"
                      onClick={onSelectOwnerSignup}
                      initial={reduced ? { opacity: 1, y: 0 } : { opacity: 0, y: 18 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: reduced ? 0.01 : 0.48, delay: 0.24, ease: EASE_LUXURY }}
                      className="st10-owner-card group flex w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#10B981]"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#10B981]/35 bg-[#142026] text-[#34D399]">
                          <Building2 className="h-5 w-5" />
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-bold text-[#F4F7F6]">
                            Business Owner Account
                          </div>
                          <div className="truncate text-[11px] text-[#A9C2BA]">
                            Register your shop &amp; NFC stands
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span className="rounded-full border border-[#D4AF37]/50 bg-[#D4AF37]/14 px-2.5 py-0.5 text-[10px] font-semibold text-[#E5C76B]">
                          Popular
                        </span>
                        <ChevronRight className="h-4 w-4 text-[#34D399] transition-transform duration-200 group-hover:translate-x-0.5" />
                      </div>
                    </motion.button>

                    {/* 2) Employee Account */}
                    <motion.button
                      type="button"
                      onClick={onSelectEmployeeSignup}
                      initial={reduced ? { opacity: 1, y: 0 } : { opacity: 0, y: 18 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: reduced ? 0.01 : 0.48, delay: 0.42, ease: EASE_LUXURY }}
                      className="st10-employee-card group flex w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4AF37]"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/35 bg-[#232018] text-[#E5C76B]">
                          <IdCard className="h-5 w-5" />
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-bold text-[#F4F7F6]">
                            Employee Account
                          </div>
                          <div className="truncate text-[11px] text-[#9FB0AA]">
                            Join as staff or operator
                          </div>
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-[#E5C76B] transition-transform duration-200 group-hover:translate-x-0.5" />
                    </motion.button>

                    {/* 3) Face ID · Quick Sign-In pill (Phase 6: 8.5s–10.0s, only if handler provided) */}
                    {showQuickSignIn && passkeySupported && onPasskeyHint && (
                      <motion.div
                        initial={reduced ? { opacity: 1, y: 0 } : { opacity: 0, y: 14 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: reduced ? 0.01 : 0.45, delay: 0.62, ease: EASE_LUXURY }}
                        className="flex justify-center pt-0.5"
                      >
                        <button
                          type="button"
                          onClick={onPasskeyHint}
                          className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.04] px-3.5 py-1 text-[11px] font-medium text-[#C8D5D0] transition hover:border-[#D4AF37]/45 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#D4AF37]"
                        >
                          <ScanFace className="h-3.5 w-3.5 text-[#E5C76B]" />
                          <span>Face ID · Quick Sign-In</span>
                        </button>
                      </motion.div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Trust Strip & Replay Intro trigger */}
              <motion.footer
                {...stagger(7, 0.2)}
                className="flex flex-col items-center gap-2 pt-1 text-center"
              >
                <div className="inline-flex flex-wrap items-center justify-center gap-1.5 text-[11px] text-[#8FA29B]">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#34D399]" />
                  <span>256-bit Encrypted · Parms Group © 2027 · Pune Operations</span>
                </div>
                <div className="inline-flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] text-[#9CA3AF]">
                  <Link to="/privacy" className="hover:text-[#34D399] transition">Privacy</Link>
                  <span aria-hidden="true" className="text-white/20">·</span>
                  <Link to="/terms" className="hover:text-[#34D399] transition">Terms</Link>
                  <span aria-hidden="true" className="text-white/20">·</span>
                  <Link to="/grievance" className="hover:text-[#34D399] transition">Grievance</Link>
                </div>
                {!reduced && (
                  <button
                    type="button"
                    onClick={handleReplayIntro}
                    className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.14em] text-[#8FA29B] transition hover:text-[#E5C76B] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#D4AF37]"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Replay Intro</span>
                  </button>
                )}
              </motion.footer>
            </motion.div>
          </motion.main>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
