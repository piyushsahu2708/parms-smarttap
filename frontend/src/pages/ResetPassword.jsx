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
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm space-y-4 rounded-2xl border border-primary/30 bg-background p-6 shadow-2xl shadow-brand-blue/20"
      >
        <div className="mb-2 flex flex-col items-center">
          <ParmsLogoMark className="h-14 w-14" />
          <h1 className="mt-2 text-xl font-bold text-foreground">Set New Password</h1>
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
          className="w-full rounded-xl border border-brand-blue/40 bg-background px-3 py-2.5 text-sm text-foreground placeholder-muted-foreground focus:border-primary/70 focus:outline-none"
        />

        <input
          type="password"
          placeholder="Confirm new password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          required
          autoComplete="new-password"
          className="w-full rounded-xl border border-brand-blue/40 bg-background px-3 py-2.5 text-sm text-foreground placeholder-muted-foreground focus:border-primary/70 focus:outline-none"
        />

        <button
          disabled={loading}
          className="w-full rounded-xl bg-primary py-2.5 font-semibold text-background hover:bg-primary/90 disabled:opacity-60 transition"
        >
          {loading ? 'Updating...' : 'Update Password'}
        </button>

        <p className="text-center text-xs text-muted-foreground">
          <Link to="/login" className="text-primary underline hover:text-primary">
            Back to Login
          </Link>
        </p>
      </form>
    </div>
  );
}