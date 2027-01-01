import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useReducedMotion,
} from 'framer-motion';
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
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import api from '../api';
import SmartTapHexEmblem from '../components/SmartTapHexEmblem';
import ForgotPasswordModal from '../components/ForgotPasswordModal';
import { hapticDetent } from '../lib/haptics';

const SPLASH_KEY = 'smarttap_splash_seen';
const REMEMBER_PREF_KEY = 'parms_remember_me';
const REMEMBER_USER_KEY = 'parms_remembered_user';

const EASE_LUXURY = [0.22, 1, 0.36, 1];

function resolveAuthPath(path) {
  const base = (api?.defaults?.baseURL || '').replace(/\/+$/, '');
  if (base.endsWith('/api')) return path;
  return path.startsWith('/api/') ? path : `/api${path.startsWith('/') ? '' : '/'}${path}`;
}

export default function Login() {
  const navigate = useNavigate();
  const reduced = useReducedMotion();

  const [rememberMe, setRememberMe] = useState(() => {
    try {
      return localStorage.getItem(REMEMBER_PREF_KEY) !== '0';
    } catch {
      return true;
    }
  });
  const [identifier, setIdentifier] = useState(() => {
    try {
      if (localStorage.getItem(REMEMBER_PREF_KEY) === '0') return '';
      return localStorage.getItem(REMEMBER_USER_KEY) || '';
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({ identifier: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [checkingSession, setCheckingSession] = useState(() =>
    Boolean(localStorage.getItem('parms_access_token'))
  );

  // Startup Splash state (skipped if already seen in session or reduced motion enabled)
  const [showSplash, setShowSplash] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
      return sessionStorage.getItem(SPLASH_KEY) !== '1';
    } catch {
      return false;
    }
  });
  const [splashRunId, setSplashRunId] = useState(0);
  const [passkeySupported] = useState(
    () => typeof window !== 'undefined' && typeof window.PublicKeyCredential === 'function'
  );

  const authHandledRef = useRef(false);
  const splashTimerRef = useRef(null);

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

  const completeSplash = useCallback(() => {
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

  const splashVisible = showSplash && !reduced;

  // Auto-transition splash → login card after Phase 2 completes (1.25s)
  useEffect(() => {
    if (!splashVisible) return undefined;
    splashTimerRef.current = window.setTimeout(() => {
      completeSplash();
    }, 1250);
    return () => {
      if (splashTimerRef.current) {
        window.clearTimeout(splashTimerRef.current);
        splashTimerRef.current = null;
      }
    };
  }, [splashVisible, splashRunId, completeSplash]);

  // Verify existing session after splash finishes (or immediately if splash skipped)
  useEffect(() => {
    if (splashVisible) return undefined;
    const token = localStorage.getItem('parms_access_token');
    if (!token) return undefined;
    const timer = window.setTimeout(() => {
      finishRouting(token);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [splashVisible, finishRouting]);

  const handleReplayIntro = () => {
    if (reduced) {
      toast.info('Reduced motion is enabled on your device.');
      return;
    }
    hapticDetent('soft');
    try {
      sessionStorage.removeItem(SPLASH_KEY);
    } catch {
      // ignore
    }
    setSplashRunId((n) => n + 1);
    setShowSplash(true);
  };

  const handleCapsLock = (e) => {
    if (typeof e.getModifierState === 'function') {
      setCapsLockOn(e.getModifierState('CapsLock'));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const cleanId = identifier.trim();
    const nextFieldErrors = {
      identifier: cleanId ? '' : 'Please enter your username or email.',
      password: password ? '' : 'Please enter your password.',
    };
    setFieldErrors(nextFieldErrors);
    if (nextFieldErrors.identifier || nextFieldErrors.password) {
      hapticDetent('warning');
      return;
    }

    hapticDetent('tap');
    setLoading(true);
    authHandledRef.current = false;

    try {
      const res = await api.post(resolveAuthPath('/token/'), {
        username: cleanId,
        password,
      });
      const accessToken = res?.data?.access;
      if (!accessToken) {
        setError('Access token missing from server response.');
        return;
      }

      try {
        localStorage.setItem(REMEMBER_PREF_KEY, rememberMe ? '1' : '0');
        if (rememberMe) {
          localStorage.setItem(REMEMBER_USER_KEY, cleanId);
        } else {
          localStorage.removeItem(REMEMBER_USER_KEY);
        }
      } catch {
        // ignore storage errors
      }

      localStorage.setItem('parms_access_token', accessToken);
      if (res?.data?.refresh) {
        localStorage.setItem('parms_refresh_token', res.data.refresh);
      }
      localStorage.removeItem('parms_role_version');
      hapticDetent('success');
      await finishRouting(accessToken);
    } catch (err) {
      hapticDetent('warning');
      if (err?.response?.status === 429) {
        setError(
          err?.response?.data?.detail ||
            'Too many login attempts. Please wait 15 minutes and try again.'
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

  const stagger = (stepIdx) =>
    reduced
      ? { initial: { opacity: 1, y: 0 }, animate: { opacity: 1, y: 0 } }
      : {
          initial: { opacity: 0, y: 12 },
          animate: { opacity: 1, y: 0 },
          transition: {
            duration: 0.42,
            delay: 0.22 + stepIdx * 0.06,
            ease: EASE_LUXURY,
          },
        };

  return (
    <div className="smarttap-auth-canvas relative min-h-[100dvh] w-full flex items-center justify-center px-4 py-6 sm:py-10">
      {/* Subtle ambient background layers (all pointer-events-none) */}
      <div aria-hidden="true" className="smarttap-ambient-grid pointer-events-none absolute inset-0" />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 h-[540px] w-[540px] rounded-full border border-[#D4AF37]/[0.07]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 h-[760px] w-[760px] rounded-full border border-[#10B981]/[0.05] hidden sm:block"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 h-[360px] w-[520px] rounded-full opacity-55"
        style={{
          background:
            'radial-gradient(ellipse at center, rgba(212,175,55,0.20) 0%, rgba(16,185,129,0.10) 45%, transparent 72%)',
        }}
      />

      {/* Phase 1 — Luxury Diagonal Champagne-Gold Sheen Sweep */}
      {!reduced && (
        <div
          key={`sheen-${splashRunId}`}
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-30 overflow-hidden"
        >
          <div className="smarttap-sheen absolute -inset-y-1/2 left-0 w-[65%]" />
        </div>
      )}

      {/* =================================================================
          STARTUP SPLASH PHASE (0s – 1.25s, morphs seamlessly into card)
          ================================================================= */}
      <AnimatePresence mode="wait">
        {splashVisible ? (
          <motion.div
            key={`splash-${splashRunId}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.35, ease: EASE_LUXURY }}
            className="relative z-20 flex min-h-[100dvh] w-full flex-col items-center justify-center px-6"
          >
            <button
              type="button"
              onClick={completeSplash}
              className="smarttap-focus fixed right-5 top-5 z-40 rounded-full border border-[#D4AF37]/30 bg-[#0A1412]/70 px-4 py-1.5 text-xs font-medium tracking-wider text-[#E5C76B] uppercase backdrop-blur-md transition hover:border-[#E5C76B]/70 hover:text-white"
            >
              Skip
            </button>

            <motion.div
              layoutId="smarttap-logo"
              initial={{ scale: 0.88, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.85, ease: EASE_LUXURY }}
              className="flex flex-col items-center"
            >
              <SmartTapHexEmblem size={148} showWaves={true} />
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.28, ease: EASE_LUXURY }}
              className="mt-5 text-center space-y-1.5"
            >
              <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.24em] text-[#E5C76B]">
                <span>Parms Group Company</span>
                <span aria-hidden="true" className="h-1.5 w-1.5 rotate-45 bg-[#E5C76B]" />
              </div>
              <p className="text-sm font-medium text-[#9FB0AA]">
                Tap. Connect. Grow.
              </p>
            </motion.div>
          </motion.div>
        ) : checkingSession ? (
          <motion.div
            key="session-check"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="relative z-20 flex flex-col items-center gap-4"
          >
            <motion.div layoutId="smarttap-logo">
              <SmartTapHexEmblem size={96} showWaves={true} />
            </motion.div>
            <span className="text-xs font-semibold uppercase tracking-[0.22em] text-[#E5C76B]">
              Opening Dashboard...
            </span>
          </motion.div>
        ) : (
          /* =================================================================
             PHASE 3 & 4 — SHARED-ELEMENT MORPH + STAGGERED LOGIN CARD
             ================================================================= */
          <motion.main
            key="login-card"
            initial={reduced ? { opacity: 1, y: 0 } : { opacity: 0, y: 28 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: reduced ? 0.01 : 0.55, ease: EASE_LUXURY }}
            className="relative z-20 w-full max-w-[400px]"
          >
            <div className="smarttap-glass-card rounded-[28px] p-6 sm:p-7 space-y-5">
              {/* A. Top Brand Header */}
              <header className="flex flex-col items-center text-center">
                <motion.div
                  layoutId="smarttap-logo"
                  transition={{ duration: reduced ? 0.01 : 0.65, ease: EASE_LUXURY }}
                  className="mb-3 flex items-center justify-center"
                >
                  <SmartTapHexEmblem size={92} showWaves={true} />
                </motion.div>

                <motion.div
                  {...stagger(0)}
                  className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-[#E5C76B]"
                >
                  <span>Parms Group Company</span>
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 rotate-45 bg-[#E5C76B] shadow-[0_0_8px_rgba(229,199,107,0.7)]"
                  />
                </motion.div>

                <motion.h1
                  {...stagger(1)}
                  className="smarttap-gold-heading mt-2 text-[22px] sm:text-2xl font-bold tracking-tight"
                >
                  Parms SmartTap Login
                </motion.h1>

                <motion.p
                  {...stagger(2)}
                  className="mt-1.5 text-[13px] leading-relaxed text-[#9FB0AA]"
                >
                  Manage your NFC stand, reviews, and live hub.
                </motion.p>
              </header>

              {/* Inline Error Banner */}
              <AnimatePresence mode="wait">
                {error && (
                  <motion.div
                    key="login-error"
                    role="alert"
                    initial={reduced ? { opacity: 1 } : { opacity: 0, y: -6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={reduced ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.98 }}
                    transition={{ duration: 0.2, ease: EASE_LUXURY }}
                    className="flex items-start gap-2.5 rounded-2xl border border-[#F87171]/35 bg-[#F87171]/12 px-3.5 py-2.5 text-xs text-[#FCA5A5]"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F87171]" />
                    <span className="leading-relaxed">{error}</span>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* B. Authentication Form */}
              <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
                {/* Username or Email */}
                <motion.div {...stagger(3)} className="space-y-1">
                  <label
                    htmlFor="smarttap-identifier"
                    className={`smarttap-field px-3.5 py-2 cursor-text ${
                      fieldErrors.identifier ? 'smarttap-field-error' : ''
                    }`}
                  >
                    <User className="mr-3 h-4 w-4 shrink-0 text-[#D4AF37]" />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="text-[10px] font-medium tracking-wide text-[#9FB0AA]">
                        User / Email
                      </span>
                      <input
                        id="smarttap-identifier"
                        type="text"
                        autoComplete="username"
                        placeholder="Username or email"
                        value={identifier}
                        onChange={(e) => {
                          setIdentifier(e.target.value);
                          if (fieldErrors.identifier) {
                            setFieldErrors((prev) => ({ ...prev, identifier: '' }));
                          }
                        }}
                        aria-invalid={Boolean(fieldErrors.identifier)}
                        aria-describedby={fieldErrors.identifier ? 'identifier-error' : undefined}
                        className="w-full bg-transparent text-sm text-[#F4F7F6] placeholder:text-[#667872] focus:outline-none"
                      />
                    </span>
                  </label>
                  {fieldErrors.identifier && (
                    <p id="identifier-error" className="pl-2 text-[11px] text-[#F87171]">
                      {fieldErrors.identifier}
                    </p>
                  )}
                </motion.div>

                {/* Password */}
                <motion.div {...stagger(4)} className="space-y-1">
                  <label
                    htmlFor="smarttap-password"
                    className={`smarttap-field px-3.5 py-2 cursor-text ${
                      fieldErrors.password ? 'smarttap-field-error' : ''
                    }`}
                  >
                    <Lock className="mr-3 h-4 w-4 shrink-0 text-[#D4AF37]" />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="text-[10px] font-medium tracking-wide text-[#9FB0AA]">
                        Password
                      </span>
                      <input
                        id="smarttap-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        placeholder="Password"
                        value={password}
                        onKeyDown={handleCapsLock}
                        onKeyUp={handleCapsLock}
                        onBlur={() => setCapsLockOn(false)}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (fieldErrors.password) {
                            setFieldErrors((prev) => ({ ...prev, password: '' }));
                          }
                        }}
                        aria-invalid={Boolean(fieldErrors.password)}
                        aria-describedby={fieldErrors.password ? 'password-error' : undefined}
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
                      className="smarttap-focus flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#9FB0AA] transition hover:bg-white/5 hover:text-[#E5C76B]"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </label>
                  {fieldErrors.password && (
                    <p id="password-error" className="pl-2 text-[11px] text-[#F87171]">
                      {fieldErrors.password}
                    </p>
                  )}
                  <AnimatePresence>
                    {capsLockOn && (
                      <motion.p
                        initial={{ opacity: 0, y: -2 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -2 }}
                        className="flex items-center gap-1 pl-2 text-[11px] text-[#E5C76B]"
                      >
                        <AlertTriangle className="h-3 w-3 shrink-0" /> Caps Lock is on
                      </motion.p>
                    )}
                  </AnimatePresence>
                </motion.div>

                {/* Utility Row: Remember Me + Forgot Password */}
                <motion.div
                  {...stagger(5)}
                  className="flex items-center justify-between gap-2 pt-0.5 text-xs"
                >
                  <label className="inline-flex cursor-pointer items-center gap-2 select-none text-[#C8D5D0]">
                    <span className="relative flex h-4.5 w-4.5 items-center justify-center">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => {
                          setRememberMe(e.target.checked);
                          hapticDetent('soft');
                        }}
                        className="peer sr-only"
                      />
                      <span
                        className={`flex h-[18px] w-[18px] items-center justify-center rounded-md border transition peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#D4AF37] ${
                          rememberMe
                            ? 'border-[#D4AF37] bg-[#10B981] text-[#05140E]'
                            : 'border-[#9FB0AA]/35 bg-[#0A1412]'
                        }`}
                      >
                        {rememberMe && <Check className="h-3 w-3 stroke-[3]" />}
                      </span>
                    </span>
                    <span>Remember me</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => {
                      hapticDetent('soft');
                      setForgotOpen(true);
                    }}
                    className="smarttap-focus inline-flex items-center gap-1 font-medium text-[#E5C76B] underline decoration-[#D4AF37]/50 underline-offset-4 transition hover:text-[#F5DE8C] hover:decoration-[#F5DE8C]"
                  >
                    <span>Forgot password?</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </motion.div>

                {/* Primary CTA */}
                <motion.div {...stagger(6)} className="pt-1.5">
                  <motion.button
                    type="submit"
                    disabled={loading}
                    whileHover={reduced || loading ? undefined : { scale: 1.01 }}
                    whileTap={reduced || loading ? undefined : { scale: 0.98 }}
                    className="smarttap-gold-cta flex h-12 w-full items-center justify-center gap-2 rounded-full text-sm font-bold tracking-wide"
                  >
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
                  </motion.button>
                </motion.div>
              </form>

              {/* C. Account Creation Section */}
              <motion.div {...stagger(7)} className="space-y-3 pt-1">
                <div className="flex items-center gap-3">
                  <span className="h-px flex-1 bg-gradient-to-r from-transparent to-white/15" />
                  <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#9FB0AA]">
                    New to SmartTap? Create Account
                  </span>
                  <span className="h-px flex-1 bg-gradient-to-l from-transparent to-white/15" />
                </div>

                <div className="space-y-2.5">
                  <Link
                    to="/register/owner"
                    className="smarttap-owner-card smarttap-focus group flex items-center justify-between gap-3 rounded-2xl px-3.5 py-3"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#10B981]/35 bg-[#0F3D31] text-[#34D399]">
                        <Building2 className="h-5 w-5" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#F4F7F6] truncate">
                          Business Owner Account
                        </div>
                        <div className="text-[11px] text-[#A9C2BA] truncate">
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
                  </Link>

                  <Link
                    to="/register/employee"
                    className="smarttap-employee-card smarttap-focus group flex items-center justify-between gap-3 rounded-2xl px-3.5 py-3"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/35 bg-[#232018] text-[#E5C76B]">
                        <IdCard className="h-5 w-5" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#F4F7F6] truncate">
                          Employee Account
                        </div>
                        <div className="text-[11px] text-[#9FB0AA] truncate">
                          Join as staff or operator
                        </div>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-[#E5C76B] transition-transform duration-200 group-hover:translate-x-0.5" />
                  </Link>
                </div>
              </motion.div>

              {/* D. Footer & Trust Strip */}
              <motion.footer {...stagger(8)} className="flex flex-col items-center gap-2.5 pt-1 text-center">
                {passkeySupported && (
                  <button
                    type="button"
                    onClick={() =>
                      toast.info(
                        'Passkey / Face ID sign-in can be enabled after signing in with your password.'
                      )
                    }
                    className="smarttap-focus inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.04] px-3 py-1 text-[11px] font-medium text-[#C8D5D0] transition hover:border-[#D4AF37]/40 hover:text-white"
                  >
                    <ScanFace className="h-3.5 w-3.5 text-[#E5C76B]" />
                    <span>Face ID · Quick Sign-In</span>
                  </button>
                )}

                <div className="inline-flex flex-wrap items-center justify-center gap-1.5 text-[11px] text-[#8FA29B]">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#10B981]" />
                  <span>256-bit Encrypted · Parms Group © 2027 · Pune Operations</span>
                </div>

                <button
                  type="button"
                  onClick={handleReplayIntro}
                  className="smarttap-focus inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.14em] text-[#8FA29B] transition hover:text-[#E5C76B]"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Replay Intro</span>
                </button>
              </motion.footer>
            </div>
          </motion.main>
        )}
      </AnimatePresence>

      {/* Animated Forgot Password Modal wired to real OTP reset endpoints */}
      <ForgotPasswordModal
        open={forgotOpen}
        initialIdentifier={identifier}
        onClose={() => setForgotOpen(false)}
      />
    </div>
  );
}
