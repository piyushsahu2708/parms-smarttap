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
};

export default function AdminBroadcast({ apiBase, token }) {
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
  const [result, setResult] = useState(null);

  const loadCustomers = async () => {
    setLoading(true);
    try {
      const url = `${apiBase}/admin/broadcast/customers/?category=${encodeURIComponent(category)}&q=${encodeURIComponent(search)}`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      setCustomers(data.customers || []);
      if (data.categories) setCategories(data.categories);
      setSelectedIds((data.customers || []).map((c) => c.shop_id));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCustomers();
  }, [category]);

  const applyTemplate = (cat) => {
    const tpl = TEMPLATES[cat];
    if (tpl) {
      setSubject(tpl.subject);
      setMessage(tpl.message);
    }
  };

  const toggleId = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSend = async () => {
    if (!message.trim() || selectedIds.length === 0) return;
    setLoading(true);
    setResult(null);
    try {
      const res = await fetch(`${apiBase}/admin/broadcast/send/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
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
      setResult(data);
      loadCustomers(); // refresh cooldown badges
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5 p-4 text-slate-100">
      <div className="flex flex-wrap items-center gap-3">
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
          placeholder="Search shop, email, phone..."
          className="rounded-lg bg-slate-800 px-3 py-2 text-sm border border-slate-700"
        />
        <button
          onClick={loadCustomers}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium hover:bg-indigo-500"
        >
          Filter
        </button>
      </div>

      {/* Composer */}
      <div className="rounded-xl bg-slate-900 p-4 border border-slate-800 space-y-3">
        <input
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="Email Subject (supports {shop_name})"
          className="w-full rounded-lg bg-slate-800 px-3 py-2 text-sm border border-slate-700"
        />
        <textarea
          rows={4}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Message (supports {shop_name}, {slot_code}, {city})"
          className="w-full rounded-lg bg-slate-800 px-3 py-2 text-sm border border-slate-700"
        />
        <div className="flex flex-wrap items-center gap-4 text-sm">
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
            onClick={handleSend}
            disabled={loading || selectedIds.length === 0}
            className="ml-auto rounded-lg bg-emerald-600 px-5 py-2 font-medium hover:bg-emerald-500 disabled:opacity-50"
          >
            {loading ? 'Working...' : `Send to ${selectedIds.length} selected`}
          </button>
        </div>
      </div>

      {/* Result Banner */}
      {result && (
        <div className="rounded-xl bg-slate-900 p-4 border border-slate-700 text-sm space-y-2">
          <p>
            Email Sent: <b>{result.email_sent?.length || 0}</b> | Skipped (7d):{' '}
            <b>{result.email_skipped?.length || 0}</b> | Failed:{' '}
            <b>{result.email_failed?.length || 0}</b>
          </p>
          {result.wa_queue?.length > 0 && (
            <div className="space-y-1 pt-2">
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

      {/* Customer List */}
      <div className="overflow-x-auto rounded-xl border border-slate-800">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-900 text-slate-400">
            <tr>
              <th className="p-3">Sel</th>
              <th className="p-3">Shop</th>
              <th className="p-3">Category</th>
              <th className="p-3">Email</th>
              <th className="p-3">Phone</th>
              <th className="p-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {customers.map((c) => (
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
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}