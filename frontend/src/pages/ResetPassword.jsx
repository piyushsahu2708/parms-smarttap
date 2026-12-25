import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import api from '../api';
import ParmsLogoMark from '../components/ParmsLogoMark';

function resolvePath(path) {
  const base = (api?.defaults?.baseURL || '').replace(/\/+$/, '');
  return base.endsWith('/api') ? path : `/api${path}`;
}

export default function ResetPassword() {
  const { uid, token } = useParams();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');

    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const res = await api.post(resolvePath('/password-reset/confirm/'), {
        uid,
        token,
        new_password: password,
      });
      setMessage(res?.data?.detail || 'Password updated successfully.');
      window.setTimeout(() => navigate('/login', { replace: true }), 1800);
    } catch (err) {
      setError(err?.response?.data?.detail || 'Invalid or expired reset link.');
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
          <h1 className="mt-2 text-xl font-bold text-white">Set New Password</h1>
        </div>

        {error && <p className="text-sm text-rose-400 text-center">{error}</p>}
        {message && (
          <p className="rounded-xl border border-emerald-500/40 bg-emerald-950/50 p-3 text-xs text-emerald-200 text-center">
            {message}
          </p>
        )}

        <input
          type="password"
          placeholder="New password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          autoComplete="new-password"
          className="w-full rounded-xl border border-[#0F4C9C]/40 bg-[#040b16] px-3 py-2.5 text-sm text-white placeholder-slate-500 focus:border-[#D4A72C]/70 focus:outline-none"
        />

        <input
          type="password"
          placeholder="Confirm new password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          required
          autoComplete="new-password"
          className="w-full rounded-xl border border-[#0F4C9C]/40 bg-[#040b16] px-3 py-2.5 text-sm text-white placeholder-slate-500 focus:border-[#D4A72C]/70 focus:outline-none"
        />

        <button
          disabled={loading}
          className="w-full rounded-xl bg-[#D4A72C] py-2.5 font-semibold text-[#040b16] hover:bg-[#e5ba40] disabled:opacity-60 transition"
        >
          {loading ? 'Updating...' : 'Update Password'}
        </button>

        <p className="text-center text-xs text-slate-400">
          <Link to="/login" className="text-[#D4A72C] underline hover:text-[#e5ba40]">
            Back to Login
          </Link>
        </p>
      </form>
    </div>
  );
}