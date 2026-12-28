import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api from '../api';
import ParmsLogoMark from '../components/ParmsLogoMark';

function resolvePath(path) {
  const base = (api?.defaults?.baseURL || '').replace(/\/+$/, '');
  return base.endsWith('/api') ? path : `/api${path}`;
}

export default function ForgotPassword() {
  const navigate = useNavigate();

  const [step, setStep] = useState('email'); // 'email' | 'otp' | 'success'
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const requestOtp = async (normalizedEmail) => {
    const res = await api.post(resolvePath('/auth/forgot-password/'), {
      email: normalizedEmail,
    });
    setMessage(
      res?.data?.message || 'If this email is registered, an OTP has been sent.'
    );
    setCooldown(60);
  };

  const handleEmailSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');

    const normalized = email.trim().toLowerCase();
    if (!normalized || !normalized.includes('@')) {
      setError('Please enter a valid registered email address.');
      return;
    }

    setLoading(true);
    try {
      setEmail(normalized);
      await requestOtp(normalized);
      setStep('otp');
    } catch (err) {
      setError(
        err?.response?.data?.detail || 'Unable to send OTP right now. Please try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (cooldown > 0 || loading) return;
    setError('');
    setMessage('');
    setLoading(true);
    try {
      await requestOtp(email.trim().toLowerCase());
    } catch (err) {
      setError(
        err?.response?.data?.detail || 'Unable to resend OTP. Please try again.'
      );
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
      setError('Please enter a valid 6-digit OTP.');
      return;
    }
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirm password do not match.');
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
      setMessage(res?.data?.message || 'Password reset successful.');
      setStep('success');
      setOtp('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setError(
        err?.response?.data?.detail || 'Invalid or expired OTP.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <div className="w-full max-w-sm space-y-4 rounded-2xl border border-primary/30 bg-background p-6 shadow-2xl shadow-brand-blue/20">
        <div className="mb-2 flex flex-col items-center">
          <ParmsLogoMark className="h-14 w-14" />
          <span className="mt-2 text-xs font-semibold tracking-[0.22em] text-primary">
            PARMS GROUP COMPANY
          </span>
          <h1 className="mt-1 text-xl font-bold text-foreground">Forgot Password</h1>
          <p className="mt-1 text-center text-xs text-muted-foreground">
            {step === 'email' && 'Enter your registered email to receive a 6-digit OTP.'}
            {step === 'otp' && `Enter the 6-digit OTP sent to ${email} and set a new password.`}
            {step === 'success' && 'Your password has been updated.'}
          </p>
        </div>

        {error && (
          <p className="rounded-xl border border-rose-500/40 bg-rose-950/50 p-3 text-xs text-rose-200 text-center">
            {error}
          </p>
        )}

        {message && step !== 'success' && (
          <p className="rounded-xl border border-emerald-500/40 bg-emerald-950/50 p-3 text-xs text-emerald-200 text-center">
            {message}
          </p>
        )}

        {step === 'email' && (
          <form onSubmit={handleEmailSubmit} className="space-y-3">
            <input
              type="email"
              autoComplete="email"
              placeholder="Registered email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={loading}
              required
              className="w-full rounded-xl border border-brand-blue/40 bg-background px-3 py-2.5 text-sm text-foreground placeholder-muted-foreground focus:border-primary/70 focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-primary py-2.5 font-semibold text-background hover:bg-primary/90 disabled:opacity-60 transition"
            >
              {loading ? 'Sending OTP...' : 'Send OTP'}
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
              required
              className="w-full rounded-xl border border-brand-blue/40 bg-background px-3 py-2.5 text-center text-base tracking-[0.35em] text-foreground placeholder-muted-foreground focus:border-primary/70 focus:outline-none"
            />
            <input
              type="password"
              autoComplete="new-password"
              placeholder="New password (min 8 chars)"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              disabled={loading}
              required
              className="w-full rounded-xl border border-brand-blue/40 bg-background px-3 py-2.5 text-sm text-foreground placeholder-muted-foreground focus:border-primary/70 focus:outline-none"
            />
            <input
              type="password"
              autoComplete="new-password"
              placeholder="Confirm new password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={loading}
              required
              className="w-full rounded-xl border border-brand-blue/40 bg-background px-3 py-2.5 text-sm text-foreground placeholder-muted-foreground focus:border-primary/70 focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-primary py-2.5 font-semibold text-background hover:bg-primary/90 disabled:opacity-60 transition"
            >
              {loading ? 'Resetting password...' : 'Reset Password'}
            </button>

            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <button
                type="button"
                onClick={() => {
                  setStep('email');
                  setOtp('');
                  setError('');
                  setMessage('');
                }}
                disabled={loading}
                className="text-foreground/80 underline hover:text-foreground disabled:opacity-60"
              >
                Change email
              </button>
              <button
                type="button"
                onClick={handleResendOtp}
                disabled={loading || cooldown > 0}
                className="text-primary underline hover:text-primary disabled:opacity-50"
              >
                {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend OTP'}
              </button>
            </div>
          </form>
        )}

        {step === 'success' && (
          <div className="space-y-3 text-center">
            <p className="rounded-xl border border-emerald-500/40 bg-emerald-950/50 p-3 text-xs text-emerald-200">
              {message || 'Password reset successful.'}
            </p>
            <button
              type="button"
              onClick={() => navigate('/login')}
              className="w-full rounded-xl bg-primary py-2.5 font-semibold text-background hover:bg-primary/90 transition"
            >
              Go to Login
            </button>
          </div>
        )}

        <p className="text-center text-xs text-muted-foreground">
          Remembered your password?{' '}
          <Link to="/login" className="text-primary underline hover:text-primary">
            Back to Login
          </Link>
        </p>
      </div>
    </div>
  );
}