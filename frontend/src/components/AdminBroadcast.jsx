import { useEffect, useState } from 'react';

const TEMPLATES = {
  doctor: {
    subject: 'Digital Clinic & Appointment Website for {shop_name}',
    message:
      'Hi {shop_name} team,\n\nWe saw your SmartTap stand ({slot_code}) is live. Parms Group builds fast clinic websites with doctor profiles, timings, and direct WhatsApp appointment booking.\n\nReply here if you want a quick free demo link!',
  },
  cafe: {
    subject: 'QR Digital Menu & Website for {shop_name}',
    message:
      'Hi {shop_name} team,\n\nWant to turn your SmartTap QR visitors into repeat orders? Parms Group can launch a sleek digital menu & café website for {shop_name}.\n\nReply for a sample preview!',
  },
  gym: {
    subject: 'Gym Website & Member App for {shop_name}',
    message:
      'Hi {shop_name} team,\n\nWe can set up a mobile-first website with class timings, membership plans, and trial booking for {shop_name}.\n\nReply to see a quick demo!',
  },
  travels: {
    subject: 'Booking & Service Website for {shop_name}',
    message:
      'Hi {shop_name} team,\n\nYour SmartTap stand ({slot_code}) is live! Parms Group builds fast booking & inquiry websites for travel and ambulance services with one-tap Call & WhatsApp buttons.\n\nReply here if you want a quick demo preview!',
  },
  other: {
    subject: 'Business Website Upgrade for {shop_name} — Parms Group',
    message:
      'Hi {shop_name} team,\n\nWe saw your SmartTap stand ({slot_code}) is active. Parms Group builds mobile-first websites tailored for your business to turn QR scans into repeat customers.\n\nReply if you would like a quick demo link!',
  },
};

function resolveAuthToken(explicitToken) {
  if (explicitToken && String(explicitToken).trim()) {
    return String(explicitToken).trim();
  }
  const localKeys = ['access', 'access_token', 'parms_access_token', 'parms_token', 'token', 'jwt'];
  for (const key of localKeys) {
    try {
      const val = localStorage.getItem(key);
      if (val && val.trim()) return val.trim();
    } catch {
      // ignore
    }
  }
  const sessionKeys = ['parms_admin_verified_token', 'access', 'token'];
  for (const key of sessionKeys) {
    try {
      const val = sessionStorage.getItem(key);
      if (val && val.trim()) return val.trim();
    } catch {
      // ignore
    }
  }
  return '';
}

export default function AdminBroadcast({ apiBase, token, defaultOpen = true }) {
  const cleanApiBase = (apiBase || 'https://parms-smarttap.onrender.com/api').replace(/\/+$/, '');
  const authToken = resolveAuthToken(token);

  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [category, setCategory] = useState('all');
  const [categories, setCategories] = useState([]);
  const [search, setSearch] = useState('');
  const [customers, setCustomers] = useState([]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [subject, setSubject] = useState('Website Upgrade for {shop_name} — Parms Group');
  const [message, setMessage] = useState('');
  const [channel, setChannel] = useState('both'); // email | whatsapp | both
  const [force, setForce] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  const buildHeaders = (extra = {}) => {
    const headers = { ...extra };
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    return headers;
  };

  const loadCustomers = async () => {
    setLoading(true);
    setError('');
    try {
      const url = `${cleanApiBase}/admin/broadcast/customers/?category=${encodeURIComponent(category)}&q=${encodeURIComponent(search)}`;
      const res = await fetch(url, { headers: buildHeaders() });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.detail || `Failed to load customers (HTTP ${res.status})`);
        setCustomers([]);
        setSelectedIds([]);
        return;
      }
      setCustomers(data.customers || []);
      if (Array.isArray(data.categories)) setCategories(data.categories);
      setSelectedIds((data.customers || []).map((c) => c.shop_id));
    } catch (err) {
      setError(err?.message || 'Network error while loading customers.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) loadCustomers();
  }, [category, isOpen]);

  const applyTemplate = (cat) => {
    const tpl = TEMPLATES[cat];
    if (tpl) {
      setSubject(tpl.subject);
      setMessage(tpl.message);
    }
  };

  const toggleId = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const allSelected = customers.length > 0 && selectedIds.length === customers.length;
  const toggleAll = () => {
    if (allSelected) setSelectedIds([]);
    else setSelectedIds(customers.map((c) => c.shop_id));
  };

  const handleSend = async () => {
    if (!message.trim() || selectedIds.length === 0) return;
    setLoading(true);
    setError('');
    setResult(null);
    try {
      const res = await fetch(`${cleanApiBase}/admin/broadcast/send/`, {
        method: 'POST',
        headers: buildHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          category,
          shop_ids: selectedIds,
          subject,
          message,
          channel,
          force,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.detail || `Broadcast failed (HTTP ${res.status})`);
        return;
      }
      setResult(data);
      loadCustomers();
    } catch (err) {
      setError(err?.message || 'Network error while sending broadcast.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-4 text-slate-100 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Category Broadcast (Parms Group)</h2>
          <p className="text-xs text-slate-400">
            Filter business owners by category, compose email message, and queue selective WhatsApp links.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setIsOpen((v) => !v)}
          className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium border border-slate-700 hover:bg-slate-700"
        >
          {isOpen ? 'Hide' : 'Open Broadcast'}
        </button>
      </div>

      {isOpen && (
        <>
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                applyTemplate(e.target.value);
              }}
              className="rounded-lg bg-slate-800 px-3 py-2 text-sm border border-slate-700"
            >
              <option value="all">All Categories</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat.toUpperCase()}
                </option>
              ))}
            </select>

            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && loadCustomers()}
              placeholder="Search shop, email, phone..."
              className="min-w-[200px] flex-1 rounded-lg bg-slate-800 px-3 py-2 text-sm border border-slate-700"
            />
            <button
              type="button"
              onClick={loadCustomers}
              disabled={loading}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium hover:bg-indigo-500 disabled:opacity-50"
            >
              {loading ? 'Loading...' : 'Filter'}
            </button>
          </div>

          {error && (
            <div className="rounded-xl bg-red-950/70 border border-red-700 px-4 py-3 text-sm text-red-200">
              {error}
            </div>
          )}

          {/* Email & Message Composer (Always Visible) */}
          <div className="rounded-xl bg-slate-900 p-4 border border-slate-800 space-y-3">
            <input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Email Subject (supports {shop_name})"
              className="w-full rounded-lg bg-slate-800 px-3 py-2 text-sm border border-slate-700"
            />
            <textarea
              rows={5}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write the email/message to send (supports {shop_name}, {slot_code}, {city})"
              className="w-full rounded-lg bg-slate-800 px-3 py-2 text-sm border border-slate-700"
            />
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
                className="rounded-lg bg-slate-800 px-3 py-2 border border-slate-700"
              >
                <option value="email">Email Only</option>
                <option value="whatsapp">WhatsApp Queue Only</option>
                <option value="both">Email + WhatsApp Queue</option>
              </select>
              <label className="flex items-center gap-2 text-slate-300">
                <input
                  type="checkbox"
                  checked={force}
                  onChange={(e) => setForce(e.target.checked)}
                />
                Ignore 7-day cooldown
              </label>
              <button
                type="button"
                onClick={handleSend}
                disabled={loading || selectedIds.length === 0 || !message.trim()}
                className="ml-auto rounded-lg bg-emerald-600 px-5 py-2 font-medium hover:bg-emerald-500 disabled:opacity-50"
              >
                {loading ? 'Working...' : `Send to ${selectedIds.length} selected`}
              </button>
            </div>
          </div>

          {result && (
            <div className="rounded-xl bg-slate-900 p-4 border border-slate-700 text-sm space-y-2">
              <p>
                Email Sent: <b>{result.email_sent?.length || 0}</b> | Skipped (7d):{' '}
                <b>{result.email_skipped?.length || 0}</b> | Failed:{' '}
                <b>{result.email_failed?.length || 0}</b>
              </p>
              {result.wa_queue?.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <p className="font-semibold text-emerald-400">WhatsApp Queue (click individually):</p>
                  <div className="flex flex-wrap gap-2">
                    {result.wa_queue.map((item) => (
                      <a
                        key={item.shop_id}
                        href={item.wa_link}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-md bg-emerald-700 px-3 py-1.5 text-xs hover:bg-emerald-600"
                      >
                        WhatsApp {item.shop_name}
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-900 text-slate-400">
                <tr>
                  <th className="p-3">
                    <input type="checkbox" checked={allSelected} onChange={toggleAll} />
                  </th>
                  <th className="p-3">Shop</th>
                  <th className="p-3">Category</th>
                  <th className="p-3">Email</th>
                  <th className="p-3">Phone</th>
                  <th className="p-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {customers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-4 text-center text-slate-400">
                      {loading ? 'Loading customers...' : 'No customers found.'}
                    </td>
                  </tr>
                ) : (
                  customers.map((c) => (
                    <tr key={c.shop_id} className="hover:bg-slate-900/60">
                      <td className="p-3">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(c.shop_id)}
                          onChange={() => toggleId(c.shop_id)}
                        />
                      </td>
                      <td className="p-3 font-medium">
                        {c.shop_name} <span className="text-xs text-slate-400">({c.slot_code})</span>
                      </td>
                      <td className="p-3 capitalize">{c.category}</td>
                      <td className="p-3">{c.owner_email || '—'}</td>
                      <td className="p-3">{c.phone || '—'}</td>
                      <td className="p-3">
                        {c.recently_pitched ? (
                          <span className="rounded bg-amber-900/60 px-2 py-0.5 text-xs text-amber-300">
                            Pitched {c.last_pitched_at}
                          </span>
                        ) : (
                          <span className="rounded bg-emerald-900/50 px-2 py-0.5 text-xs text-emerald-300">
                            Ready
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}