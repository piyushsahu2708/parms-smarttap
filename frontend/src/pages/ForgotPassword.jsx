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
    <div className="glass-canvas min-h-screen flex items-center justify-center p-4">
      <div className="glass-elevated ambient-glow-gold w-full max-w-sm rounded-3xl p-6 space-y-6">
        <div className="flex flex-col items-center text-center gap-2">
          <ParmsLogoMark className="h-14 w-14" />
          <span className="type-caption uppercase tracking-[0.2em] text-[#D4A72C]">
            Parms Group Company
          </span>
          <h1 className="type-heading text-white">Forgot Password</h1>
          <p className="type-body text-slate-400">
            {step === 'email' && 'Enter your registered email to receive a 6-digit OTP.'}
            {step === 'otp' && `Enter the 6-digit OTP sent to ${email} and set a new password.`}
            {step === 'success' && 'Your password has been updated.'}
          </p>
        </div>

        {error && (
          <p className="type-caption rounded-xl border border-rose-500/35 bg-rose-950/50 p-4 text-rose-200 text-center">
            {error}
          </p>
        )}

        {message && step !== 'success' && (
          <p className="type-caption rounded-xl border border-[#34D399]/[0.28] bg-[#34D399]/[0.12] p-4 text-emerald-200 text-center">
            {message}
          </p>
        )}

        {step === 'email' && (
          <form onSubmit={handleEmailSubmit} className="space-y-4">
            <input
              type="email"
              autoComplete="email"
              placeholder="Registered email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={loading}
              required
              className="ui-input"
            />
            <button type="submit" disabled={loading} className="ui-btn-primary w-full">
              {loading ? 'Sending OTP...' : 'Send OTP'}
            </button>
          </form>
        )}

        {step === 'otp' && (
          <form onSubmit={handleResetSubmit} className="space-y-4">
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
              className="ui-input text-center tracking-[0.35em] font-semibold"
            />
            <input
              type="password"
              autoComplete="new-password"
              placeholder="New password (min 8 chars)"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              disabled={loading}
              required
              className="ui-input"
            />
            <input
              type="password"
              autoComplete="new-password"
              placeholder="Confirm new password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={loading}
              required
              className="ui-input"
            />
            <button type="submit" disabled={loading} className="ui-btn-primary w-full">
              {loading ? 'Resetting password...' : 'Reset Password'}
            </button>

            <div className="flex items-center justify-between type-caption text-slate-400">
              <button
                type="button"
                onClick={() => {
                  setStep('email');
                  setOtp('');
                  setError('');
                  setMessage('');
                }}
                disabled={loading}
                className="text-slate-300 underline underline-offset-4 hover:text-white disabled:opacity-60"
              >
                Change email
              </button>
              <button
                type="button"
                onClick={handleResendOtp}
                disabled={loading || cooldown > 0}
                className="text-[#D4A72C] underline underline-offset-4 hover:text-[#e5ba40] disabled:opacity-50"
              >
                {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend OTP'}
              </button>
            </div>
          </form>
        )}

        {step === 'success' && (
          <div className="space-y-4 text-center">
            <p className="type-caption rounded-xl border border-[#34D399]/[0.28] bg-[#34D399]/[0.12] p-4 text-emerald-200">
              {message || 'Password reset successful.'}
            </p>
            <button type="button" onClick={() => navigate('/login')} className="ui-btn-primary w-full">
              Go to Login
            </button>
          </div>
        )}

        <p className="type-caption text-center text-slate-400">
          Remembered your password?{' '}
          <Link to="/login" className="text-[#D4A72C] underline underline-offset-4 hover:text-[#e5ba40]">
            Back to Login
          </Link>
        </p>
      </div>
    </div>
  );
}