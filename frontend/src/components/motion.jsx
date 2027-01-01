import { useEffect, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from 'framer-motion';
import { Check, Loader2, AlertCircle } from 'lucide-react';
import { hapticDetent } from '@/lib/haptics';

/* 1. Skeleton Handoff — smooth crossfade morph with zero CLS */
export function SkeletonHandoff({ loading, skeleton, children, className = '' }) {
  const reduced = useReducedMotion();
  return (
    <AnimatePresence mode="wait" initial={false}>
      {loading ? (
        <motion.div
          key="skeleton"
          initial={{ opacity: 1 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.992 }}
          transition={{ duration: reduced ? 0.01 : 0.18, ease: 'easeOut' }}
          className={className}
        >
          {skeleton}
        </motion.div>
      ) : (
        <motion.div
          key="content"
          initial={reduced ? { opacity: 1 } : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reduced ? 0.01 : 0.24, ease: [0.22, 1, 0.36, 1] }}
          className={className}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* 2. Tab Pill Glide — shared layoutId sliding active indicator */
export function TabPill({ layoutId, className = '' }) {
  const reduced = useReducedMotion();
  return (
    <motion.span
      layoutId={layoutId}
      aria-hidden="true"
      transition={
        reduced
          ? { duration: 0.01 }
          : { type: 'spring', stiffness: 460, damping: 36, mass: 0.7 }
      }
      className={`pointer-events-none absolute inset-0 rounded-xl ${className}`}
    />
  );
}

/* 3. Liquid Heart — elastic reaction feedback for stars, stamps, bookmarks, resolves */
export function ElasticReaction({ active, children, className = '', onClick, ...props }) {
  const reduced = useReducedMotion();
  return (
    <motion.button
      type="button"
      onClick={(e) => {
        hapticDetent(active ? 'soft' : 'tap');
        onClick?.(e);
      }}
      whileTap={reduced ? undefined : { scale: 0.9 }}
      animate={
        reduced
          ? undefined
          : active
          ? { scale: [1, 1.18, 0.96, 1] }
          : { scale: 1 }
      }
      transition={{ duration: 0.32, times: [0, 0.35, 0.7, 1], ease: 'easeOut' }}
      className={className}
      {...props}
    >
      {children}
    </motion.button>
  );
}

/* 5. Velocity Tilt — clamped desktop pointer tilt (disabled on touch & reduced motion) */
export function VelocityTiltCard({ children, className = '', maxTilt = 5 }) {
  const reduced = useReducedMotion();
  const [canTilt, setCanTilt] = useState(false);
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const springX = useSpring(rawX, { stiffness: 260, damping: 26 });
  const springY = useSpring(rawY, { stiffness: 260, damping: 26 });
  const rotateX = useTransform(springY, [-0.5, 0.5], [maxTilt, -maxTilt]);
  const rotateY = useTransform(springX, [-0.5, 0.5], [-maxTilt, maxTilt]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)');
    const sync = () => setCanTilt(Boolean(mq.matches) && !reduced);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, [reduced]);

  const handleMove = (e) => {
    if (!canTilt) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    rawX.set(Math.max(-0.5, Math.min(0.5, (e.clientX - rect.left) / rect.width - 0.5)));
    rawY.set(Math.max(-0.5, Math.min(0.5, (e.clientY - rect.top) / rect.height - 0.5)));
  };

  const handleLeave = () => {
    rawX.set(0);
    rawY.set(0);
  };

  return (
    <motion.div
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
      style={
        canTilt
          ? { rotateX, rotateY, transformPerspective: 900, willChange: 'transform' }
          : undefined
      }
      className={className}
    >
      {children}
    </motion.div>
  );
}

/* 7. Number Roll — smooth tabular-nums rolling counter */
export function NumberRoll({
  value = 0,
  duration = 520,
  prefix = '',
  suffix = '',
  formatter,
  className = '',
}) {
  const reduced = useReducedMotion();
  const target = Number.isFinite(Number(value)) ? Number(value) : 0;
  const [display, setDisplay] = useState(target);
  const prevRef = useRef(target);

  useEffect(() => {
    if (reduced || prevRef.current === target) {
      prevRef.current = target;
      setDisplay(target);
      return undefined;
    }
    const startVal = prevRef.current;
    const startTime = performance.now();
    let rafId = 0;

    const tick = (now) => {
      const progress = Math.min(1, (now - startTime) / duration);
      // easeOutCubic
      const eased = 1 - (1 - progress) ** 3;
      setDisplay(startVal + (target - startVal) * eased);
      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        prevRef.current = target;
        setDisplay(target);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [target, duration, reduced]);

  const rendered = formatter ? formatter(display) : Math.round(display).toLocaleString('en-IN');

  return (
    <span className={`tabular-nums ${className}`}>
      {prefix}
      {rendered}
      {suffix}
    </span>
  );
}

/* 8. Stack Recede — subtly scales/dims underlying stack when a modal/drawer opens */
export function StackRecedeShell({ active, children, className = '' }) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      animate={
        reduced
          ? { opacity: active ? 0.75 : 1 }
          : active
          ? { scale: 0.985, opacity: 0.72 }
          : { scale: 1, opacity: 1 }
      }
      transition={{ duration: reduced ? 0.01 : 0.22, ease: [0.22, 1, 0.36, 1] }}
      style={{ transformOrigin: 'center top' }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/* 9. Hold to Confirm — pointer & keyboard press-and-hold confirmation */
export function HoldToConfirmButton({
  onConfirm,
  duration = 950,
  disabled = false,
  children,
  holdingLabel = 'Keep holding...',
  className = '',
  fillClassName = 'bg-white/25',
  style,
  title,
  'aria-label': ariaLabel,
}) {
  const reduced = useReducedMotion();
  const [holding, setHolding] = useState(false);
  const [doneFlash, setDoneFlash] = useState(false);
  const timerRef = useRef(null);

  const cancelHold = () => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setHolding(false);
  };

  useEffect(() => () => cancelHold(), []);

  const startHold = () => {
    if (disabled || holding) return;
    hapticDetent('soft');
    setHolding(true);
    const holdMs = reduced ? 280 : duration;
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setHolding(false);
      setDoneFlash(true);
      hapticDetent('holdComplete');
      Promise.resolve(onConfirm?.()).catch(() => {});
      window.setTimeout(() => setDoneFlash(false), 700);
    }, holdMs);
  };

  const handleKeyDown = (e) => {
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
      e.preventDefault();
      startHold();
    }
  };

  const handleKeyUp = (e) => {
    if (e.key === ' ' || e.key === 'Enter') {
      cancelHold();
    }
  };

  return (
    <motion.button
      type="button"
      disabled={disabled}
      title={title || 'Press and hold to confirm'}
      aria-label={ariaLabel}
      onPointerDown={startHold}
      onPointerUp={cancelHold}
      onPointerLeave={cancelHold}
      onPointerCancel={cancelHold}
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
      whileTap={reduced ? undefined : { scale: 0.97 }}
      style={style}
      className={`relative overflow-hidden select-none touch-none ${className}`}
    >
      <motion.span
        aria-hidden="true"
        initial={{ scaleX: 0 }}
        animate={{ scaleX: holding ? 1 : 0 }}
        transition={{
          duration: holding ? (reduced ? 0.25 : duration / 1000) : 0.14,
          ease: 'linear',
        }}
        style={{ transformOrigin: 'left center' }}
        className={`pointer-events-none absolute inset-0 ${fillClassName}`}
      />
      <span className="relative z-10 inline-flex items-center justify-center gap-1">
        {doneFlash ? (
          <>
            <Check className="h-4 w-4" /> Confirmed
          </>
        ) : holding ? (
          holdingLabel
        ) : (
          children
        )}
      </span>
    </motion.button>
  );
}

/* 10. Button to Progress — idle → loading spinner → success check / error retry */
export function ProgressButton({
  state = 'idle', // 'idle' | 'loading' | 'success' | 'error'
  idleContent,
  loadingLabel = 'Working...',
  successLabel = 'Done',
  errorLabel = 'Retry',
  className = '',
  disabled = false,
  onClick,
  type = 'button',
  ...props
}) {
  const reduced = useReducedMotion();
  return (
    <motion.button
      type={type}
      disabled={disabled || state === 'loading'}
      onClick={(e) => {
        if (state === 'idle' || state === 'error') hapticDetent('tap');
        onClick?.(e);
      }}
      whileTap={reduced || disabled ? undefined : { scale: 0.98 }}
      className={`relative inline-flex items-center justify-center overflow-hidden transition-colors ${className}`}
      {...props}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={state}
          initial={reduced ? { opacity: 1 } : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, y: -6 }}
          transition={{ duration: reduced ? 0.01 : 0.16, ease: 'easeOut' }}
          className="inline-flex items-center justify-center gap-2"
        >
          {state === 'loading' ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>{loadingLabel}</span>
            </>
          ) : state === 'success' ? (
            <>
              <Check className="h-4 w-4" />
              <span>{successLabel}</span>
            </>
          ) : state === 'error' ? (
            <>
              <AlertCircle className="h-4 w-4" />
              <span>{errorLabel}</span>
            </>
          ) : (
            idleContent
          )}
        </motion.span>
      </AnimatePresence>
    </motion.button>
  );
}
