/**
 * Safe Web Vibration API haptic detent helper.
 * Silent no-op on desktop / iOS Safari / browsers without navigator.vibrate
 * or when the user prefers reduced motion.
 */

const PATTERNS = {
  tap: 10,
  soft: 6,
  success: [12, 36, 18],
  warning: [22, 40, 22],
  holdComplete: [16, 28, 24],
};

function prefersReducedMotion() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function hapticDetent(kind = 'tap') {
  try {
    if (prefersReducedMotion()) return;
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    navigator.vibrate(PATTERNS[kind] ?? PATTERNS.tap);
  } catch {
    // ignore unsupported/blocked vibration calls
  }
}
