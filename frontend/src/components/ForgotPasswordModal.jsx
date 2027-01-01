import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, CheckCircle2, KeyRound, Loader2, Mail, ShieldCheck, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import api from '../api';

function resolvePath(path) {
  const base = (api?.defaults?.baseURL || '').replace(/\/+$/, '');
  return base.endsWith('/api') ? path : `/api${path}`;
}

function ForgotPasswordDialogBody({ initialIdentifier = '', onClose }) {
  const [step, setStep] = useState('email'); // 'email' | 'otp' | 'success'
  const [email, setEmail] = useState(() =>
    initialIdentifier && initialIdentifier.includes('@')
      ? initialIdentifier.trim().toLowerCase()
      : ''
  );
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const sendOtpRequest = async (normalizedEmail) => {
    const res = await api.post(resolvePath('/auth/forgot-password/'), {
      email: normalizedEmail,
    });
    setMessage(res?.data?.message || 'If this email is registered, a 6-digit OTP has been sent.');
    setCooldown(60);
  };

  const handleEmailSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    const normalized = email.trim().toLowerCase();
    if (!normalized || !normalized.includes('@')) {
      setError('Please enter your registered email address.');
      return;
    }
    setLoading(true);
    try {
      setEmail(normalized);
      await sendOtpRequest(normalized);
      setStep('otp');
    } catch (err) {
      setError(err?.response?.data?.detail || 'Unable to send OTP right now. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0 || loading) return;
    setError('');
    setMessage('');
    setLoading(true);
    try {
      await sendOtpRequest(email.trim().toLowerCase());
    } catch (err) {
      setError(err?.response?.data?.detail || 'Unable to resend OTP right now.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    const cleanOtp = otp.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setError('Please enter the 6-digit OTP sent to your email.');
      return;
    }
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await api.post(resolvePath('/auth/reset-password/'), {
        email: email.trim().toLowerCase(),
        otp: cleanOtp,
        new_password: newPassword,
        confirm_password: confirmPassword,
      });
      setMessage(res?.data?.message || 'Password updated successfully.');
      setOtp('');
      setNewPassword('');
      setConfirmPassword('');
      setStep('success');
    } catch (err) {
      setError(err?.response?.data?.detail || 'Invalid or expired OTP.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#E5C76B]">
            <KeyRound className="h-3.5 w-3.5" /> Account Recovery
          </span>
          <h2 id="forgot-modal-title" className="text-lg font-bold text-white">
            Reset Password
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close password reset dialog"
          className="smarttap-focus flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-[#9FB0AA] transition hover:border-[#D4AF37]/50 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <p className="text-xs leading-relaxed text-[#9FB0AA]">
        {step === 'email' && 'Enter your registered email address and we will send a single-use 6-digit OTP.'}
        {step === 'otp' && `Enter the 6-digit OTP sent to ${email} and choose a new password.`}
        {step === 'success' && 'Your password has been reset. You can now sign in safely.'}
      </p>

      <AnimatePresence mode="wait">
        {error && (
          <motion.p
            key="forgot-error"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            className="rounded-xl border border-[#F87171]/35 bg-[#F87171]/12 px-3 py-2.5 text-xs text-[#FCA5A5]"
          >
            {error}
          </motion.p>
        )}
        {message && step !== 'success' && !error && (
          <motion.p
            key="forgot-msg"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            className="rounded-xl border border-[#10B981]/35 bg-[#142026]/60 px-3 py-2.5 text-xs text-emerald-200"
          >
            {message}
          </motion.p>
        )}
      </AnimatePresence>

      {step === 'email' && (
        <form onSubmit={handleEmailSubmit} className="space-y-4">
          <div className="smarttap-field px-3.5 py-2.5">
            <Mail className="mr-3 h-4 w-4 shrink-0 text-[#D4AF37]" />
            <input
              type="email"
              autoFocus
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@yourshop.com"
              disabled={loading}
              className="w-full bg-transparent text-sm text-[#F4F7F6] placeholder:text-[#6E807A] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="smarttap-gold-cta flex h-11 w-full items-center justify-center gap-2 rounded-full text-sm font-bold"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Sending OTP...
              </>
            ) : (
              <>
                Send Reset OTP <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </form>
      )}

      {step === 'otp' && (
        <form onSubmit={handleResetSubmit} className="space-y-3">
          <input
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            placeholder="6-digit OTP"
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
            disabled={loading}
            className="smarttap-field w-full px-4 py-2.5 text-center text-base font-bold tracking-[0.35em] text-[#F4F7F6] placeholder:tracking-normal placeholder:font-normal placeholder:text-[#6E807A] focus:outline-none"
          />
          <input
            type="password"
            autoComplete="new-password"
            placeholder="New password (min 8 chars)"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            disabled={loading}
            className="smarttap-field w-full px-4 py-2.5 text-sm text-[#F4F7F6] placeholder:text-[#6E807A] focus:outline-none"
          />
          <input
            type="password"
            autoComplete="new-password"
            placeholder="Confirm new password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            disabled={loading}
            className="smarttap-field w-full px-4 py-2.5 text-sm text-[#F4F7F6] placeholder:text-[#6E807A] focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading}
            className="smarttap-gold-cta flex h-11 w-full items-center justify-center gap-2 rounded-full text-sm font-bold"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Resetting...
              </>
            ) : (
              'Update Password'
            )}
          </button>
          <div className="flex items-center justify-between pt-1 text-xs text-[#9FB0AA]">
            <button
              type="button"
              onClick={() => {
                setStep('email');
                setError('');
                setMessage('');
              }}
              className="smarttap-focus hover:text-white underline underline-offset-4"
            >
              Change email
            </button>
            <button
              type="button"
              disabled={loading || cooldown > 0}
              onClick={handleResend}
              className="smarttap-focus text-[#E5C76B] hover:text-[#F5DE8C] disabled:opacity-50"
            >
              {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend OTP'}
            </button>
          </div>
        </form>
      )}

      {step === 'success' && (
        <div className="space-y-4">
          <div className="flex items-center gap-2.5 rounded-2xl border border-[#10B981]/40 bg-[#142026]/55 p-3.5 text-xs text-emerald-200">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-[#10B981]" />
            <span>{message || 'Your password has been updated.'}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="smarttap-gold-cta flex h-11 w-full items-center justify-center rounded-full text-sm font-bold"
          >
            Back to Sign In
          </button>
        </div>
      )}

      <div className="flex items-center justify-between border-t border-white/10 pt-3 text-[11px] text-[#9FB0AA]">
        <span className="inline-flex items-center gap-1">
          <ShieldCheck className="h-3.5 w-3.5 text-[#10B981]" />
          Single-use encrypted OTP
        </span>
        <Link
          to="/forgot-password"
          onClick={onClose}
          className="smarttap-focus text-[#E5C76B] hover:underline"
        >
          Full page
        </Link>
      </div>
    </div>
  );
}

export default function ForgotPasswordModal({ open, initialIdentifier = '', onClose }) {
  const reduced = useReducedMotion();
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="forgot-password-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduced ? 0.01 : 0.18 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="forgot-modal-title"
        >
          <motion.div
            key="forgot-password-panel"
            initial={reduced ? { opacity: 1 } : { opacity: 0, y: 20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.97 }}
            transition={{ duration: reduced ? 0.01 : 0.24, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="smarttap-glass-card w-full max-w-sm rounded-3xl p-6 text-[#F4F7F6]"
          >
            <ForgotPasswordDialogBody initialIdentifier={initialIdentifier} onClose={onClose} />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
