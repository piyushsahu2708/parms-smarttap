import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api from '../api';
import ParmsLogoMark from '../components/ParmsLogoMark';

function resolvePath(path) {
  const base = (api?.defaults?.baseURL || '').replace(/\/+$/, '');
  if (base.endsWith('/api')) return path;
  return path.startsWith('/api/') ? path : `/api${path.startsWith('/') ? '' : '/'}${path}`;
}

export default function RegisterOwner() {
  const navigate = useNavigate();
  const [form, setForm] = useState({
    shop_name: '',
    username: '',
    email: '',
    phone: '',
    city: 'Pune',
    business_category: 'other',
    password: '',
  });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await api.post(resolvePath('/auth/register/owner/'), form);
      navigate('/login', { replace: true });
    } catch (err) {
      const data = err?.response?.data;
      setError(
        data?.detail ||
          data?.username?.[0] ||
          data?.email?.[0] ||
          'Owner account creation failed.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="glass-canvas min-h-screen flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="glass-elevated ambient-glow-emerald w-full max-w-sm rounded-3xl p-6 space-y-6"
      >
        <div className="flex flex-col items-center text-center gap-2">
          <ParmsLogoMark className="h-12 w-12" />
          <h1 className="type-heading text-white">Create Business Owner Account</h1>
          <p className="type-caption text-slate-400">
            Instant signup — slot assignment &amp; review URL lock managed by Parms Team.
          </p>
        </div>

        {error && (
          <p className="type-caption rounded-xl border border-rose-500/35 bg-rose-950/50 p-4 text-rose-200 text-center">
            {error}
          </p>
        )}

        <div className="space-y-4">
          <input
            type="text"
            placeholder="Shop / Business name"
            required
            value={form.shop_name}
            onChange={(e) => setForm({ ...form, shop_name: e.target.value })}
            className="ui-input"
          />
          <input
            type="text"
            placeholder="Username"
            required
            value={form.username}
            onChange={(e) => setForm({ ...form, username: e.target.value })}
            className="ui-input"
          />
          <input
            type="email"
            placeholder="Email"
            required
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            className="ui-input"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <input
              type="text"
              placeholder="Phone"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="ui-input"
            />
            <input
              type="text"
              placeholder="City"
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              className="ui-input"
            />
          </div>
          <input
            type="password"
            placeholder="Password (min 6 chars)"
            required
            minLength={6}
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            className="ui-input"
          />
        </div>

        <div className="space-y-4">
          <button disabled={loading} className="ui-btn-primary w-full">
            {loading ? 'Creating...' : 'Create Owner Account'}
          </button>
          <p className="text-center text-[11px] leading-relaxed text-[#9CA3AF]">
            We use your details only to create your SmartTap account and manage your stand.{' '}
            <Link to="/privacy" className="text-[#34D399] underline underline-offset-2">Privacy</Link>
            {' · '}
            <Link to="/terms" className="text-[#34D399] underline underline-offset-2">Terms</Link>
            {' · '}
            <Link to="/grievance" className="text-[#34D399] underline underline-offset-2">Grievance</Link>
          </p>
          <p className="type-caption text-center text-slate-400">
            Already registered?{' '}
            <Link to="/login" className="text-[#D4A72C] hover:text-[#e5ba40] underline underline-offset-4">
              Sign In
            </Link>
          </p>
        </div>
      </form>
    </div>
  );
}