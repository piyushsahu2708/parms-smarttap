import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api from '../api';

export default function RequestAccount() {
  const navigate = useNavigate();
  const [form, setForm] = useState({
    shop_name: '',
    phone: '',
    city: 'Pune',
    email: '',
    username: '',
    password: '',
    category: 'Restaurant / Cafe',
  });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSubmitting(true);

    try {
      await api.post('/shops/request/', {
        ...form,
        shop_name: form.shop_name.trim(),
        phone: form.phone.trim(),
        city: form.city.trim(),
        email: form.email.trim(),
        username: form.username.trim(),
      });
      setSuccess('Request submitted! Admin approval ke baad login kar sakte ho.');
      setTimeout(() => navigate('/login'), 1200);
    } catch (err) {
      const status = err?.response?.status;
      const data = err?.response?.data;
      if (typeof data === 'string' && data.includes('<!doctype html>')) {
        setError(`Error ${status || 404}: /api/shops/request/ backend par nahi mila.`);
      } else {
        setError(
          data?.detail ||
            (data && typeof data === 'object' ? JSON.stringify(data) : '') ||
            `Request failed (${status || 'network error'}).`
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md space-y-3 rounded-2xl border border-border bg-secondary p-6"
      >
        <h1 className="text-xl font-bold text-foreground">Request Shop Account</h1>
        {error && <p className="text-sm text-rose-400 break-words">{error}</p>}
        {success && <p className="text-sm text-emerald-400">{success}</p>}

        <input
          name="shop_name"
          placeholder="Shop Name"
          value={form.shop_name}
          onChange={handleChange}
          required
          className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground"
        />
        <input
          name="phone"
          placeholder="Phone"
          value={form.phone}
          onChange={handleChange}
          required
          className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground"
        />
        <input
          name="city"
          placeholder="City"
          value={form.city}
          onChange={handleChange}
          required
          className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground"
        />
        <input
          name="email"
          type="email"
          placeholder="Email"
          value={form.email}
          onChange={handleChange}
          required
          className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground"
        />
        <input
          name="username"
          placeholder="Username"
          value={form.username}
          onChange={handleChange}
          required
          className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground"
        />
        <input
          name="password"
          type="password"
          placeholder="Password"
          value={form.password}
          onChange={handleChange}
          required
          className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground"
        />

        <select
          name="category"
          value={form.category}
          onChange={handleChange}
          className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground"
        >
          <option value="Restaurant / Cafe">Restaurant / Cafe</option>
          <option value="Clinic / Doctor">Clinic / Doctor</option>
          <option value="Gym / Fitness">Gym / Fitness</option>
          <option value="Retail / Store">Retail / Store</option>
        </select>

        <button
          disabled={submitting}
          className="w-full rounded-xl bg-emerald-500 py-2.5 font-semibold text-primary-foreground disabled:opacity-60"
        >
          {submitting ? 'Submitting...' : 'Submit for Approval'}
        </button>

        <p className="text-center text-xs text-muted-foreground">
          Already approved?{' '}
          <Link to="/login" className="text-emerald-400 underline">
            Login
          </Link>
        </p>
      </form>
    </div>
  );
}