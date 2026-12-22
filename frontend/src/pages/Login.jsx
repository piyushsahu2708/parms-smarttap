import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api from '../api';

export default function Login() {
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api.post('/token/', { username, password });
      localStorage.setItem('parms_access_token', res.data.access);
      localStorage.setItem('parms_refresh_token', res.data.refresh);

      try {
        await api.get('/admin/shops/');
        navigate('/admin');
      } catch {
        navigate('/app');
      }
    } catch {
      setError('Invalid username or password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950 p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-6"
      >
        <h1 className="text-xl font-bold text-white">Parms SmartTap Login</h1>
        {error && <p className="text-sm text-rose-400">{error}</p>}
        <input
          type="text"
          placeholder="Username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          required
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white"
        />
        <input
          type="password"
          placeholder="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white"
        />
        <button
          disabled={loading}
          className="w-full rounded-xl bg-emerald-500 py-2.5 font-semibold text-slate-950 disabled:opacity-60"
        >
          {loading ? 'Signing in...' : 'Sign In'}
        </button>
        <p className="text-center text-xs text-slate-400">
          New shop?{' '}
          <Link to="/request" className="text-emerald-400 underline">
            Request Shop Account
          </Link>
        </p>
      </form>
    </div>
  );
}