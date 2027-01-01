import { useEffect, useMemo, useRef, useState } from 'react';
import useDebouncedValue from '@/hooks/useDebouncedValue';
import { EmptyState, ListSkeleton } from '@/components/PageSkeletons';
import { HoldToConfirmButton } from '@/components/motion';

const TEMPLATES = {
  doctor: {
    subject: 'Digital Clinic & Appointment Website for {shop_name}',
    message:
      'Hi {shop_name} team,\n\nYour SmartTap stand ({slot_code}) is live. Parms Group builds fast clinic websites with doctor profiles, consultation timings, and direct WhatsApp booking.\n\nReply if you want a quick free demo link.',
  },
  cafe: {
    subject: 'QR Digital Menu & Website for {shop_name}',
    message:
      'Hi {shop_name} team,\n\nTurn your SmartTap QR visitors into repeat orders. Parms Group builds clean digital menus and cafe websites for {shop_name}.\n\nReply for a sample preview.',
  },
  gym: {
    subject: 'Gym Website & Member Flow for {shop_name}',
    message:
      'Hi {shop_name} team,\n\nParms Group builds mobile-first websites with class timings, membership plans, and trial bookings for {shop_name}.\n\nReply to see a quick demo.',
  },
  travels: {
    subject: 'Booking & Inquiry Website for {shop_name}',
    message:
      'Hi {shop_name} team,\n\nYour SmartTap stand ({slot_code}) is active. Parms Group builds fast booking and service websites with one-tap Call and WhatsApp actions.\n\nReply if you want a quick demo preview.',
  },
  other: {
    subject: 'Website Upgrade for {shop_name} — Parms Group',
    message:
      'Hi {shop_name} team,\n\nWe saw your SmartTap stand ({slot_code}) is live. Parms Group builds fast, mobile-first websites to convert local QR scans into repeat customers.\n\nReply if you would like a quick demo.',
  },
};

function resolveAuthToken(explicitToken) {
  if (explicitToken && String(explicitToken).trim()) return String(explicitToken).trim();
  const localKeys = ['access', 'access_token', 'parms_access_token', 'parms_token', 'token', 'jwt'];
  for (const key of localKeys) {
    try {
      const v = localStorage.getItem(key);
      if (v && v.trim()) return v.trim();
    } catch {}
  }
  const sessionKeys = ['parms_admin_verified_token', 'access', 'token'];
  for (const key of sessionKeys) {
    try {
      const v = sessionStorage.getItem(key);
      if (v && v.trim()) return v.trim();
    } catch {}
  }
  return '';
}

export default function AdminBroadcast({ apiBase, token }) {
  const cleanApiBase = (apiBase || 'https://parms-smarttap.onrender.com/api').replace(/\/+$/, '');
  const authToken = resolveAuthToken(token);

  const [category, setCategory] = useState('all');
  const [categories, setCategories] = useState([]);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const abortRef = useRef(null);
  const [customers, setCustomers] = useState([]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [subject, setSubject] = useState(TEMPLATES.other.subject);
  const [message, setMessage] = useState(TEMPLATES.other.message);
  const [channel, setChannel] = useState('both'); // email | whatsapp | both
  const [force, setForce] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  const headers = useMemo(() => {
    const h = { 'Content-Type': 'application/json' };
    if (authToken) h.Authorization = `Bearer ${authToken}`;
    return h;
  }, [authToken]);

  const loadCustomers = async (catOverride = category, qOverride = debouncedSearch) => {
    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError('');
    try {
      const url = `${cleanApiBase}/admin/broadcast/customers/?category=${encodeURIComponent(
        catOverride
      )}&q=${encodeURIComponent(qOverride)}`;
      const res = await fetch(url, {
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
        signal: controller.signal,
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.detail || `Failed to load customers (HTTP ${res.status})`);
        setCustomers([]);
        setSelectedIds([]);
        return;
      }
      const list = data.customers || [];
      setCustomers(list);
      if (Array.isArray(data.categories)) setCategories(data.categories);
      setSelectedIds(list.map((c) => c.shop_id));
    } catch (err) {
      if (err?.name === 'AbortError') return;
      setError(err?.message || 'Network error while loading customers.');
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    loadCustomers(category, debouncedSearch);
    return () => {
      if (abortRef.current) abortRef.current.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, debouncedSearch]);

  const applyTemplate = (cat) => {
    const tpl = TEMPLATES[cat] || TEMPLATES.other;
    setSubject(tpl.subject);
    setMessage(tpl.message);
  };

  const toggleId = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const allSelected = customers.length > 0 && selectedIds.length === customers.length;
  const toggleAll = () => setSelectedIds(allSelected ? [] : customers.map((c) => c.shop_id));

  const handleSend = async () => {
    if (!message.trim() || selectedIds.length === 0) return;
    setLoading(true);
    setError('');
    setResult(null);
    try {
      const res = await fetch(`${cleanApiBase}/admin/broadcast/send/`, {
        method: 'POST',
        headers,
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
      await loadCustomers(category, search);
    } catch (err) {
      setError(err?.message || 'Network error while sending broadcast.');
    } finally {
      setLoading(false);
    }
  };

  const readyCount = customers.filter((c) => !c.recently_pitched).length;

  return (
    <div className="space-y-4 rounded-2xl border border-slate-800 bg-[#0b1220] p-4 text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
        <div>
          <h2 className="text-base font-semibold tracking-tight">Category Broadcast — Parms Group</h2>
          <p className="text-xs text-slate-400">
            Select business category, edit email body, send bulk email, and open selective WhatsApp chats.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="rounded-full border border-slate-700 bg-slate-900 px-2 py-1 text-slate-300">
            Matched: {customers.length}
          </span>
          <span className="rounded-full border border-[#34D399]/[0.28] bg-[#34D399]/[0.12] px-2 py-1 text-[#34D399]">
            Ready (7d): {readyCount}
          </span>
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
        <select
          value={category}
          onChange={(e) => {
            const nextCat = e.target.value;
            setCategory(nextCat);
            applyTemplate(nextCat);
          }}
          className="sm:col-span-3 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm outline-none focus:border-emerald-500"
        >
          <option value="all">All Categories</option>
          {['doctor', 'cafe', 'restaurant', 'gym', 'travels', 'other', ...categories]
            .filter((v, i, a) => a.indexOf(v) === i)
            .map((cat) => (
              <option key={cat} value={cat}>
                {cat.toUpperCase()}
              </option>
            ))}
        </select>

        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && loadCustomers(category, search)}
          placeholder="Search shop, email, phone..."
          className="sm:col-span-7 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm outline-none focus:border-emerald-500"
        />

        <button
          type="button"
          onClick={() => loadCustomers(category, search)}
          disabled={loading}
          className="sm:col-span-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium hover:bg-indigo-500 disabled:opacity-50"
        >
          {loading ? 'Loading...' : 'Apply'}
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-700/80 bg-red-950/70 px-4 py-3 text-sm text-red-200">
          {error}
        </div>
      )}

      {/* Email & Message Composer */}
      <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
            Email Composer
          </span>
          <div className="flex flex-wrap gap-1">
            {Object.keys(TEMPLATES).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => applyTemplate(k)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-xs capitalize text-slate-200 hover:bg-slate-700"
              >
                {k} template
              </button>
            ))}
          </div>
        </div>

        <input
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="Subject (supports {shop_name})"
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-2 text-sm outline-none focus:border-emerald-500"
        />

        <textarea
          rows={5}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Message body (supports {shop_name}, {slot_code}, {city})"
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-2 text-sm leading-relaxed outline-none focus:border-emerald-500"
        />

        <div className="flex flex-wrap items-center gap-3 pt-1 text-sm">
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
          >
            <option value="email">Email Only</option>
            <option value="whatsapp">WhatsApp Queue Only</option>
            <option value="both">Email + WhatsApp Queue</option>
          </select>

          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={force}
              onChange={(e) => setForce(e.target.checked)}
              className="rounded border-slate-600"
            />
            Ignore 7-day cooldown
          </label>

          <HoldToConfirmButton
            onConfirm={handleSend}
            disabled={loading || selectedIds.length === 0 || !message.trim()}
            holdingLabel="Hold to send..."
            className="ml-auto rounded-xl border border-[#34D399]/[0.28] bg-[#34D399]/[0.12] px-5 py-2 text-sm font-semibold text-[#34D399] hover:bg-[#34D399]/[0.18] disabled:opacity-50"
          >
            {loading ? 'Sending...' : `Hold to Send (${selectedIds.length})`}
          </HoldToConfirmButton>
        </div>
      </div>

      {/* Results & WhatsApp Queue */}
      {result && (
        <div className="space-y-2 rounded-2xl border border-slate-700 bg-slate-900 p-4 text-sm">
          <div className="flex flex-wrap gap-3 text-xs">
            <span className="rounded-md bg-[#34D399]/[0.12] px-2 py-1 text-emerald-300">
              Email Sent: <b>{result.email_sent?.length || 0}</b>
            </span>
            <span className="rounded-md bg-amber-950 px-2 py-1 text-amber-300">
              Skipped (7d): <b>{result.email_skipped?.length || 0}</b>
            </span>
            <span className="rounded-md bg-rose-950 px-2 py-1 text-rose-300">
              Failed: <b>{result.email_failed?.length || 0}</b>
            </span>
          </div>

          {result.wa_queue?.length > 0 && (
            <div className="space-y-2 pt-1">
              <p className="text-xs font-semibold text-emerald-400">
                Selective WhatsApp Queue (tap each owner to send):
              </p>
              <div className="flex flex-wrap gap-2">
                {result.wa_queue.map((item) => (
                  <a
                    key={item.shop_id}
                    href={item.wa_link}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-lg border border-[#34D399]/[0.28] bg-[#34D399]/[0.12] px-3 py-2 text-xs font-medium text-[#34D399] hover:bg-[#34D399]/[0.18]"
                  >
                    WhatsApp {item.shop_name}
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Customers Table */}
      <div className="overflow-x-auto rounded-2xl border border-slate-800">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-900 text-xs uppercase text-slate-400">
            <tr>
              <th className="p-3">
                <input type="checkbox" checked={allSelected} onChange={toggleAll} />
              </th>
              <th className="p-3">Business</th>
              <th className="p-3">Category</th>
              <th className="p-3">Email</th>
              <th className="p-3">Phone</th>
              <th className="p-3">7d Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80 bg-slate-950/60">
            {loading ? (
              <tr>
                <td colSpan={6} className="p-4">
                  <ListSkeleton rows={4} rowClassName="h-10" />
                </td>
              </tr>
            ) : customers.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-4">
                  <EmptyState
                    title="No customers match this filter"
                    description="Try clearing your search or switching back to all categories."
                    actionLabel="Reset filters"
                    onAction={() => {
                      setCategory('all');
                      setSearch('');
                    }}
                  />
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
                  <td className="p-3 capitalize text-slate-300">{c.category}</td>
                  <td className="p-3 text-slate-300">{c.owner_email || '—'}</td>
                  <td className="p-3 text-slate-300">{c.phone || '—'}</td>
                  <td className="p-3">
                    {c.recently_pitched ? (
                      <span className="rounded-md bg-amber-950/80 px-2 py-0.5 text-xs text-amber-300">
                        Pitched {c.last_pitched_at}
                      </span>
                    ) : (
                      <span className="rounded-md border border-[#34D399]/[0.24] bg-[#34D399]/[0.12] px-2 py-0.5 text-xs text-[#34D399]">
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
    </div>
  );
}