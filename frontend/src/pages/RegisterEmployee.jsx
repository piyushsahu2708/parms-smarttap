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
    <div className="glass-canvas min-h-screen flex items-center justify-center p-4">
      {submitted ? (
        <div className="glass-elevated ambient-glow-emerald w-full max-w-sm rounded-3xl p-6 space-y-6 text-center">
          <h1 className="type-heading text-emerald-300">Approval Pending</h1>
          <p className="type-body text-slate-300">
            Aapka sales employee account submit ho gaya hai. Parms Admin approve karne ke baad aap
            field setup console access kar sakoge.
          </p>
          <Link to="/login" className="ui-btn-primary w-full">
            Back to Login
          </Link>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="glass-elevated ambient-glow-gold w-full max-w-sm rounded-3xl p-6 space-y-6"
        >
          <div className="flex flex-col items-center text-center gap-2">
            <ParmsLogoMark className="h-12 w-12" />
            <h1 className="type-heading text-white">Create Sales Employee Account</h1>
            <p className="type-caption text-slate-400">
              Requires Parms Admin approval before field onboarding access.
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
              placeholder="Full name"
              required
              value={form.full_name}
              onChange={(e) => setForm({ ...form, full_name: e.target.value })}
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
              placeholder="Work email"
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
                placeholder="City / Zone"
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
              {loading ? 'Submitting...' : 'Request Employee Access'}
            </button>
            <p className="text-center text-[11px] leading-relaxed text-[#9CA3AF]">
              We use your details solely to verify and manage your staff account.{' '}
              <Link to="/privacy" className="text-[#34D399] underline underline-offset-2">Privacy</Link>
              {' · '}
              <Link to="/terms" className="text-[#34D399] underline underline-offset-2">Terms</Link>
              {' · '}
              <Link to="/grievance" className="text-[#34D399] underline underline-offset-2">Grievance</Link>
            </p>
            <p className="type-caption text-center text-slate-400">
              <Link to="/login" className="text-[#D4A72C] hover:text-[#e5ba40] underline underline-offset-4">
                Back to Login
              </Link>
            </p>
          </div>
        </form>
      )}
    </div>
  );
}