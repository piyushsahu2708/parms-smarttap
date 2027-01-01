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

    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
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
    <div className="glass-canvas min-h-screen flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="glass-elevated ambient-glow-gold w-full max-w-sm rounded-3xl p-6 space-y-6"
      >
        <div className="flex flex-col items-center text-center gap-2">
          <ParmsLogoMark className="h-14 w-14" />
          <h1 className="type-heading text-white">Set New Password</h1>
          <p className="type-caption text-slate-400">
            Choose a strong password of at least 8 characters.
          </p>
        </div>

        {error && (
          <p className="type-caption rounded-xl border border-rose-500/35 bg-rose-950/50 p-4 text-rose-200 text-center">
            {error}
          </p>
        )}
        {message && (
          <p className="type-caption rounded-xl border border-[#34D399]/[0.28] bg-[#34D399]/[0.12] p-4 text-emerald-200 text-center">
            {message}
          </p>
        )}

        <div className="space-y-4">
          <input
            type="password"
            placeholder="New password (min 8 chars)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="new-password"
            className="ui-input"
          />

          <input
            type="password"
            placeholder="Confirm new password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
            autoComplete="new-password"
            className="ui-input"
          />
        </div>

        <div className="space-y-4">
          <button disabled={loading} className="ui-btn-primary w-full">
            {loading ? 'Updating...' : 'Update Password'}
          </button>

          <p className="type-caption text-center text-slate-400">
            <Link to="/login" className="text-[#D4A72C] underline underline-offset-4 hover:text-[#e5ba40]">
              Back to Login
            </Link>
          </p>
        </div>
      </form>
    </div>
  );
}