import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Eye, EyeOff } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import api from '../api';
import SmartTapHexEmblem from '../components/SmartTapHexEmblem';
import ForgotPasswordModal from '../components/ForgotPasswordModal';

const SPLASH_KEY = 'smarttap_splash_seen';
const EASE_SMOOTH = [0.22, 1, 0.36, 1];

// 4 staggered concentric NFC/radar ripple rings (GPU transform + opacity only)
const RIPPLE_RINGS = [
  { delay: 0.8, color: 'rgba(212, 175, 55, 0.55)' },
  { delay: 1.05, color: 'rgba(94, 152, 146, 0.50)' },
  { delay: 1.3, color: 'rgba(212, 175, 55, 0.45)' },
  { delay: 1.55, color: 'rgba(100, 128, 138, 0.42)' },
];

function resolveAuthPath(path) {
  const base = (api?.defaults?.baseURL || '').replace(/\/+$/, '');
  if (base.endsWith('/api')) return path;
  return path.startsWith('/api/') ? path : `/api${path.startsWith('/') ? '' : '/'}${path}`;
}

export default function Login() {
  const navigate = useNavigate();
  const reduced = useReducedMotion();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [checkingSession, setCheckingSession] = useState(() =>
    Boolean(localStorage.getItem('parms_access_token'))
  );

  // Splash plays once per session via sessionStorage; skipped when reduced motion is preferred
  const [showSplash, setShowSplash] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
      return sessionStorage.getItem(SPLASH_KEY) !== '1';
    } catch {
      return false;
    }
  });

  const authHandledRef = useRef(false);
  const splashTimerRef = useRef(null);

  const splashVisible = showSplash && !reduced;

  const clearSession = useCallback(() => {
    localStorage.removeItem('parms_access_token');
    localStorage.removeItem('parms_refresh_token');
    localStorage.removeItem('parms_role');
    localStorage.removeItem('parms_role_version');
    sessionStorage.removeItem('parms_admin_verified_token');
    authHandledRef.current = false;
  }, []);

  const finishRouting = useCallback(
    async (accessToken) => {
      if (authHandledRef.current) return;
      authHandledRef.current = true;
      const headers = { Authorization: `Bearer ${accessToken}` };

      try {
        const meRes = await api.get(resolveAuthPath('/auth/me/'), { headers });
        const { role, approval_status, is_staff, is_superuser, role_version } = meRes?.data || {};
        if (role_version !== undefined && role_version !== null) {
          localStorage.setItem('parms_role_version', String(role_version));
        }

        if (is_staff || is_superuser || role === 'admin') {
          localStorage.setItem('parms_role', 'admin');
          sessionStorage.setItem('parms_admin_verified_token', accessToken);
          navigate('/admin', { replace: true });
          return;
        }
        if (role === 'employee') {
          if (approval_status !== 'approved') {
            clearSession();
            setCheckingSession(false);
            setError('Your employee account is pending approval.');
            return;
          }
          localStorage.setItem('parms_role', 'employee');
          navigate('/employee', { replace: true });
          return;
        }
        localStorage.setItem('parms_role', 'owner');
        navigate('/app', { replace: true });
      } catch (err) {
        clearSession();
        setCheckingSession(false);
        setError(err?.response?.data?.detail || 'Session verification failed.');
      }
    },
    [clearSession, navigate]
  );

  const dismissSplash = useCallback(() => {
    if (splashTimerRef.current) {
      window.clearTimeout(splashTimerRef.current);
      splashTimerRef.current = null;
    }
    try {
      sessionStorage.setItem(SPLASH_KEY, '1');
    } catch {
      // ignore storage errors
    }
    setShowSplash(false);
  }, []);

  // Auto-advance splash → login card after concentric radar rings (~2.2s)
  useEffect(() => {
    if (!splashVisible) return undefined;
    splashTimerRef.current = window.setTimeout(() => {
      dismissSplash();
    }, 2200);
    return () => {
      if (splashTimerRef.current) {
        window.clearTimeout(splashTimerRef.current);
        splashTimerRef.current = null;
      }
    };
  }, [splashVisible, dismissSplash]);

  // Verify existing session after splash finishes (or immediately if skipped)
  useEffect(() => {
    if (splashVisible) return undefined;
    const token = localStorage.getItem('parms_access_token');
    if (!token) return undefined;
    const timer = window.setTimeout(() => {
      finishRouting(token);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [splashVisible, finishRouting]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    authHandledRef.current = false;

    try {
      const res = await api.post(resolveAuthPath('/token/'), {
        username: identifier.trim(),
        password,
      });
      const accessToken = res?.data?.access;
      if (!accessToken) {
        setError('Access token missing.');
        return;
      }
      localStorage.setItem('parms_access_token', accessToken);
      if (res?.data?.refresh) localStorage.setItem('parms_refresh_token', res.data.refresh);
      localStorage.removeItem('parms_role_version');
      await finishRouting(accessToken);
    } catch (err) {
      if (err?.response?.status === 429) {
        setError(
          err?.response?.data?.detail ||
            'Bahut zyada login attempts hue hain. 15 minute baad try karein.'
        );
      } else if (!err?.response) {
        setError('Network error. Please check your connection and try again.');
      } else {
        setError(err?.response?.data?.detail || 'Invalid username/email or password.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="smarttap-auth-canvas relative min-h-[100dvh] w-full overflow-hidden flex items-center justify-center px-4 py-8">
      <AnimatePresence mode="wait">
        {splashVisible ? (
          /* =============================================================
             1. FLAT RADAR-RING SPLASH SCREEN (0.0s – 2.2s, tap to skip)
             ============================================================= */
          <motion.div
            key="splash-screen"
            onClick={dismissSplash}
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.45, ease: EASE_SMOOTH }}
            className="fixed inset-0 z-30 flex cursor-pointer flex-col items-center justify-center bg-[#060D0B] px-6 select-none"
          >
            {/* Emblem + Concentric Radar/NFC Ripple Rings */}
            <div className="relative flex h-28 w-28 items-center justify-center">
              {RIPPLE_RINGS.map((ring, idx) => (
                <motion.span
                  key={idx}
                  aria-hidden="true"
                  initial={{ scale: 0.6, opacity: 0 }}
                  animate={{ scale: [0.6, 2.4], opacity: [0.55, 0] }}
                  transition={{
                    duration: 1.35,
                    delay: ring.delay,
                    ease: EASE_SMOOTH,
                  }}
                  style={{ borderColor: ring.color }}
                  className="pointer-events-none absolute inset-0 rounded-full border will-change-transform"
                />
              ))}

              <motion.div
                layoutId="smarttap-emblem-badge"
                initial={{ opacity: 0, scale: 0.92 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.55, ease: EASE_SMOOTH }}
                className="smarttap-emblem-badge relative z-10 flex h-24 w-24 items-center justify-center rounded-2xl p-2"
              >
                <SmartTapHexEmblem size={76} showWaves={false} />
              </motion.div>
            </div>

            {/* Splash Brand Copy */}
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.2, ease: EASE_SMOOTH }}
              className="mt-7 flex flex-col items-center text-center"
            >
              <span className="text-2xl font-extrabold uppercase tracking-[0.22em] text-white">
                PARMS
              </span>
              <span className="mt-1.5 text-[11px] font-semibold uppercase tracking-[0.24em] text-[#D4AF37]">
                GROUP COMPANY · SMARTTAP
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  dismissSplash();
                }}
                className="smarttap-focus mt-6 rounded-full px-4 py-1.5 text-[11px] font-medium uppercase tracking-[0.22em] text-slate-400 transition hover:text-[#D4AF37]"
              >
                TAP TO ENTER
              </button>
            </motion.div>
          </motion.div>
        ) : checkingSession ? (
          <motion.div
            key="session-loading"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="flex flex-col items-center gap-4"
          >
            <div className="smarttap-emblem-badge flex h-16 w-16 items-center justify-center rounded-2xl p-1.5">
              <SmartTapHexEmblem size={50} showWaves={false} />
            </div>
            <span className="text-xs font-semibold uppercase tracking-[0.2em] text-[#D4AF37]">
              Opening Dashboard...
            </span>
          </motion.div>
        ) : (
          /* =============================================================
             2 & 3. CLEAN SETTLED LOGIN CARD
             ============================================================= */
          <motion.form
            key="login-card"
            onSubmit={handleSubmit}
            initial={reduced ? { opacity: 1, y: 0 } : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: reduced ? 0.01 : 0.45, ease: EASE_SMOOTH }}
            className="smarttap-glass-card w-full max-w-sm rounded-3xl p-6 sm:p-7 space-y-6"
          >
            {/* Header Emblem + Headings */}
            <div className="flex flex-col items-center text-center gap-2">
              <motion.div
                layoutId="smarttap-emblem-badge"
                transition={{ duration: reduced ? 0.01 : 0.45, ease: EASE_SMOOTH }}
                className="smarttap-emblem-badge mb-1 flex h-16 w-16 items-center justify-center rounded-2xl p-1.5"
              >
                <SmartTapHexEmblem size={50} showWaves={false} />
              </motion.div>
              <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#D4AF37]">
                PARMS GROUP COMPANY
              </span>
              <h1 className="text-xl font-bold tracking-tight text-white">
                Parms SmartTap Login
              </h1>
              <p className="text-sm text-slate-400">
                Manage your NFC stand, reviews, and live hub.
              </p>
            </div>

            {/* Inline API Error Banner */}
            <AnimatePresence mode="wait">
              {error && (
                <motion.p
                  key="error-banner"
                  role="alert"
                  initial={reduced ? { opacity: 1 } : { opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
                  transition={{ duration: 0.18 }}
                  className="rounded-xl border border-rose-500/35 bg-rose-950/50 px-4 py-3 text-center text-xs text-rose-200"
                >
                  {error}
                </motion.p>
              )}
            </AnimatePresence>

            {/* Inputs */}
            <div className="space-y-3.5">
              <div className="smarttap-field px-4 py-2.5">
                <input
                  type="text"
                  autoComplete="username"
                  placeholder="Username or email"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  required
                  className="w-full bg-transparent text-sm text-white placeholder:text-slate-500 focus:outline-none"
                />
              </div>

              <div className="smarttap-field px-4 py-2.5">
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="w-full bg-transparent pr-2 text-sm text-white placeholder:text-slate-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="smarttap-focus flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:text-white"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {/* Primary CTA + Forgot Password */}
            <div className="space-y-3.5">
              <button
                type="submit"
                disabled={loading}
                className="smarttap-gold-cta flex h-12 w-full items-center justify-center rounded-xl text-sm font-semibold"
              >
                {loading ? 'Signing in...' : 'Sign In'}
              </button>

              <p className="text-center text-xs">
                <button
                  type="button"
                  onClick={() => setForgotOpen(true)}
                  className="smarttap-focus text-[#D4AF37] underline underline-offset-4 transition hover:text-[#E2BE4A]"
                >
                  Forgot password?
                </button>
              </p>
            </div>

            {/* Account Creation Buttons */}
            <div className="border-t border-white/[0.08] pt-5 space-y-2.5">
              <p className="text-center text-[11px] font-medium uppercase tracking-[0.18em] text-slate-400">
                CREATE NEW ACCOUNT
              </p>
              <Link
                to="/register/owner"
                className="smarttap-focus flex h-11 w-full items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-950/45 text-sm font-medium text-emerald-300 transition hover:border-emerald-400/60 hover:bg-emerald-900/45"
              >
                Business Owner Account
              </Link>
              <Link
                to="/register/employee"
                className="smarttap-focus flex h-11 w-full items-center justify-center rounded-xl border border-white/[0.12] bg-[#0D151C] text-sm font-medium text-slate-200 transition hover:border-white/25 hover:bg-[#131E28]"
              >
                Employee Account
              </Link>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      {/* Forgot Password Modal (wired to real OTP endpoints) */}
      <ForgotPasswordModal
        open={forgotOpen}
        initialIdentifier={identifier}
        onClose={() => setForgotOpen(false)}
      />
    </div>
  );
}
