import { useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api';
import ParmsLogoMark from '../components/ParmsLogoMark';

function resolvePath(path) {
  const base = (api?.defaults?.baseURL || '').replace(/\/+$/, '');
  if (base.endsWith('/api')) return path;
  return path.startsWith('/api/') ? path : `/api${path.startsWith('/') ? '' : '/'}${path}`;
}

export default function RegisterEmployee() {
  const [form, setForm] = useState({
    full_name: '',
    username: '',
    email: '',
    phone: '',
    city: 'Pune',
    employee_code: '',
    password: '',
  });
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await api.post(resolvePath('/auth/register/employee/'), form);
      setSubmitted(true);
    } catch (err) {
      const data = err?.response?.data;
      setError(
        data?.detail ||
          data?.username?.[0] ||
          data?.email?.[0] ||
          'Employee registration failed.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      {submitted ? (
        <div className="w-full max-w-sm space-y-4 rounded-2xl border border-emerald-500/40 bg-background p-6 text-center">
          <h1 className="text-lg font-bold text-emerald-300">Approval Pending</h1>
          <p className="text-xs text-foreground/80">
            Aapka sales employee account submit ho gaya hai. Parms Admin approve karne ke baad aap
            field setup console access kar sakoge.
          </p>
          <Link
            to="/login"
            className="inline-block rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-background"
          >
            Back to Login
          </Link>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="w-full max-w-sm space-y-3 rounded-2xl border border-primary/30 bg-background p-6"
        >
          <div className="flex flex-col items-center">
            <ParmsLogoMark className="h-12 w-12" />
            <h1 className="mt-2 text-lg font-bold text-foreground">Create Sales Employee Account</h1>
            <p className="text-xs text-muted-foreground text-center">
              Requires Parms Admin approval before field onboarding access.
            </p>
          </div>
          {error && <p className="text-xs text-rose-400 text-center">{error}</p>}
          <input
            type="text"
            placeholder="Full name"
            required
            value={form.full_name}
            onChange={(e) => setForm({ ...form, full_name: e.target.value })}
            className="w-full rounded-xl border border-brand-blue/40 bg-background px-3 py-2 text-sm text-foreground"
          />
          <input
            type="text"
            placeholder="Username"
            required
            value={form.username}
            onChange={(e) => setForm({ ...form, username: e.target.value })}
            className="w-full rounded-xl border border-brand-blue/40 bg-background px-3 py-2 text-sm text-foreground"
          />
          <input
            type="email"
            placeholder="Work email"
            required
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            className="w-full rounded-xl border border-brand-blue/40 bg-background px-3 py-2 text-sm text-foreground"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              placeholder="Phone"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="w-full rounded-xl border border-brand-blue/40 bg-background px-3 py-2 text-sm text-foreground"
            />
            <input
              type="text"
              placeholder="City / Zone"
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              className="w-full rounded-xl border border-brand-blue/40 bg-background px-3 py-2 text-sm text-foreground"
            />
          </div>
          <input
            type="password"
            placeholder="Password (min 6 chars)"
            required
            minLength={6}
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            className="w-full rounded-xl border border-brand-blue/40 bg-background px-3 py-2 text-sm text-foreground"
          />
          <button
            disabled={loading}
            className="w-full rounded-xl bg-primary py-2.5 text-sm font-semibold text-background disabled:opacity-60"
          >
            {loading ? 'Submitting...' : 'Request Employee Access'}
          </button>
          <p className="text-center text-xs text-muted-foreground">
            <Link to="/login" className="text-primary underline">
              Back to Login
            </Link>
          </p>
        </form>
      )}
    </div>
  );
}
