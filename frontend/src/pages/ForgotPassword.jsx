import { useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api';
import ParmsLogoMark from '../components/ParmsLogoMark';

function resolvePath(path) {
  const base = (api?.defaults?.baseURL || '').replace(/\/+$/, '');
  return base.endsWith('/api') ? path : `/api${path}`;
}

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    setLoading(true);
    try {
      const res = await api.post(resolvePath('/password-reset/'), {
        email: email.trim(),
      });
      setMessage(
        res?.data?.detail ||
          'If an account exists, a password reset link has been sent to your email.'
      );
      setEmail('');
    } catch (err) {
      setError(err?.response?.data?.detail || 'Could not send reset email. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#040b16] p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm space-y-4 rounded-2xl border border-[#D4A72C]/30 bg-[#07152b] p-6 shadow-2xl shadow-[#0F4C9C]/20"
      >
        <div className="mb-2 flex flex-col items-center">
          <ParmsLogoMark className="h-14 w-14" />
          <span className="mt-2 text-[10px] font-semibold tracking-[0.22em] text-[#D4A72C]">
            PARMS GROUP COMPANY
          </span>
          <h1 className="mt-1 text-xl font-bold text-white">Forgot Password</h1>
          <p className="mt-1 text-center text-xs text-slate-400">
            Enter your registered email or username to receive a reset link.
          </p>
        </div>

        {error && <p className="text-sm text-rose-400 text-center">{error}</p>}
        {message && (
          <p className="rounded-xl border border-emerald-500/40 bg-emerald-950/50 p-3 text-xs text-emerald-200 text-center">
            {message}
          </p>
        )}

        <input
          type="text"
          placeholder="Registered email or username"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          className="w-full rounded-xl border border-[#0F4C9C]/40 bg-[#040b16] px-3 py-2.5 text-sm text-white placeholder-slate-500 focus:border-[#D4A72C]/70 focus:outline-none"
        />

        <button
          disabled={loading}
          className="w-full rounded-xl bg-[#D4A72C] py-2.5 font-semibold text-[#040b16] hover:bg-[#e5ba40] disabled:opacity-60 transition"
        >
          {loading ? 'Sending link...' : 'Send Reset Link'}
        </button>

        <p className="text-center text-xs text-slate-400">
          Remembered your password?{' '}
          <Link to="/login" className="text-[#D4A72C] underline hover:text-[#e5ba40]">
            Back to Login
          </Link>
        </p>
      </form>
    </div>
  );
}