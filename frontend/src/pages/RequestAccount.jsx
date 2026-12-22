import { useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api';

export default function RequestAccount() {
  const [form, setForm] = useState({
    username: '',
    password: '',
    email: '',
    shop_name: '',
    phone: '',
    city: 'Pune',
    business_category: 'clinic',
  });
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    setLoading(true);
    try {
      const res = await api.post('/auth/request-account/', form);
      setMessage(res.data?.message || 'Request submitted. Waiting for approval.');
    } catch (err) {
      if (!err.response) {
        setError('Backend unreachable (check Django runserver on :8000 or CORS).');
      } else {
        const data = err.response.data;
        const detail =
          typeof data === 'string'
            ? data
            : Object.entries(data || {})
                .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`)
                .join(' | ');
        setError(`Error ${err.response.status}: ${detail || 'Submission failed.'}`);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950 p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md space-y-3 rounded-2xl border border-slate-800 bg-slate-900 p-6"
      >
        <h1 className="text-xl font-bold text-white">Request Shop Account</h1>
        {message && <p className="text-sm text-emerald-400">{message}</p>}
        {error && <p className="text-xs text-rose-400 break-words">{error}</p>}
        {[
          ['shop_name', 'Shop / Clinic Name'],
          ['phone', 'Phone Number'],
          ['city', 'City'],
          ['email', 'Email'],
          ['username', 'Login Username'],
        ].map(([key, label]) => (
          <input
            key={key}
            placeholder={label}
            value={form[key]}
            onChange={(e) => setForm({ ...form, [key]: e.target.value })}
            required
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          />
        ))}
        <input
          type="password"
          placeholder="Password (min 6 chars)"
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
          required
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
        />
        <select
          value={form.business_category}
          onChange={(e) => setForm({ ...form, business_category: e.target.value })}
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
        >
          <option value="clinic">Clinic / Doctor</option>
          <option value="hospital">Hospital</option>
          <option value="restaurant">Restaurant / Cafe</option>
          <option value="gym">Gym / Fitness</option>
          <option value="salon">Salon / Spa</option>
          <option value="retail">Retail / Garments</option>
          <option value="other">Other</option>
        </select>
        <button
          disabled={loading}
          className="w-full rounded-xl bg-emerald-500 py-2.5 font-semibold text-slate-950 disabled:opacity-60"
        >
          {loading ? 'Submitting...' : 'Submit for Approval'}
        </button>
        <p className="text-center text-xs text-slate-400">
          Already approved?{' '}
          <Link to="/login" className="text-emerald-400 underline">
            Login
          </Link>
        </p>
      </form>
    </div>
  );
}