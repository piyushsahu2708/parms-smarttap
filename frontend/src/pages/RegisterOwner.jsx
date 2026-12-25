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
    <div className="min-h-screen flex items-center justify-center bg-[#040b16] p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm space-y-3.5 rounded-2xl border border-[#D4A72C]/30 bg-[#07152b] p-6"
      >
        <div className="flex flex-col items-center">
          <ParmsLogoMark className="h-12 w-12" />
          <h1 className="mt-2 text-lg font-bold text-white">Create Business Owner Account</h1>
          <p className="text-[11px] text-slate-400 text-center">
            Instant signup — slot assignment & review URL lock managed by Parms Team.
          </p>
        </div>

        {error && <p className="text-xs text-rose-400 text-center">{error}</p>}

        <input
          type="text"
          placeholder="Shop / Business name"
          required
          value={form.shop_name}
          onChange={(e) => setForm({ ...form, shop_name: e.target.value })}
          className="w-full rounded-xl border border-[#0F4C9C]/40 bg-[#040b16] px-3 py-2 text-sm text-white"
        />
        <input
          type="text"
          placeholder="Username"
          required
          value={form.username}
          onChange={(e) => setForm({ ...form, username: e.target.value })}
          className="w-full rounded-xl border border-[#0F4C9C]/40 bg-[#040b16] px-3 py-2 text-sm text-white"
        />
        <input
          type="email"
          placeholder="Email"
          required
          value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
          className="w-full rounded-xl border border-[#0F4C9C]/40 bg-[#040b16] px-3 py-2 text-sm text-white"
        />
        <div className="grid grid-cols-2 gap-2">
          <input
            type="text"
            placeholder="Phone"
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
            className="w-full rounded-xl border border-[#0F4C9C]/40 bg-[#040b16] px-3 py-2 text-sm text-white"
          />
          <input
            type="text"
            placeholder="City"
            value={form.city}
            onChange={(e) => setForm({ ...form, city: e.target.value })}
            className="w-full rounded-xl border border-[#0F4C9C]/40 bg-[#040b16] px-3 py-2 text-sm text-white"
          />
        </div>
        <input
          type="password"
          placeholder="Password (min 6 chars)"
          required
          minLength={6}
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
          className="w-full rounded-xl border border-[#0F4C9C]/40 bg-[#040b16] px-3 py-2 text-sm text-white"
        />
        <button
          disabled={loading}
          className="w-full rounded-xl bg-[#D4A72C] py-2.5 text-sm font-semibold text-[#040b16] disabled:opacity-60"
        >
          {loading ? 'Creating...' : 'Create Owner Account'}
        </button>
        <p className="text-center text-xs text-slate-400">
          Already registered?{' '}
          <Link to="/login" className="text-[#D4A72C] underline">
            Sign In
          </Link>
        </p>
      </form>
    </div>
  );
}