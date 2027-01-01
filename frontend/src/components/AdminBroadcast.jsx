import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Mail, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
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

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function resolveAuthToken(explicitToken) {
  if (explicitToken && String(explicitToken).trim()) return String(explicitToken).trim();
  const localKeys = ['access', 'access_token', 'parms_access_token', 'parms_token', 'token', 'jwt'];
  for (const key of localKeys) {
    try {
      const v = localStorage.getItem(key);
      if (v && v.trim()) return v.trim();
    } catch {
      // ignore storage errors
    }
  }
  const sessionKeys = ['parms_admin_verified_token', 'access', 'token'];
  for (const key of sessionKeys) {
    try {
      const v = sessionStorage.getItem(key);
      if (v && v.trim()) return v.trim();
    } catch {
      // ignore storage errors
    }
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
  const [channel, setChannel] = useState('email'); // email | whatsapp | both
  const [force, setForce] = useState(false);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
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
    const timer = window.setTimeout(() => {
      loadCustomers(category, debouncedSearch);
    }, 0);
    return () => {
      window.clearTimeout(timer);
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

  const selectedCustomers = useMemo(
    () => customers.filter((c) => selectedIds.includes(c.shop_id)),
    [customers, selectedIds]
  );

  const emailPreviewStats = useMemo(() => {
    let valid = 0;
    let missing = 0;
    for (const c of selectedCustomers) {
      const addr = String(c.owner_email || '').trim();
      if (addr && EMAIL_RE.test(addr)) valid += 1;
      else missing += 1;
    }
    return { valid, missing };
  }, [selectedCustomers]);

  const readyCount = customers.filter((c) => !c.recently_pitched).length;

  const handleSend = async () => {
    if (!subject.trim()) {
      setError('Email subject is required.');
      return;
    }
    if (!message.trim() || selectedIds.length === 0) return;

    const cleanShopIds = selectedIds.filter((id) => id !== null && id !== undefined);
    setSending(true);
    setError('');
    setResult(null);
    const toastId = toast.loading(`Sending broadcast to ${cleanShopIds.length} recipient(s)...`);

    try {
      const res = await fetch(`${cleanApiBase}/admin/broadcast/send/`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          category,
          shop_ids: cleanShopIds,
          subject: subject.trim(),
          message: message.trim(),
          channel,
          force,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (data && (data.email_sent || data.email_failed || data.email_skipped)) {
        setResult(data);
      }
      if (!res.ok) {
        const extra =
          Array.isArray(data?.errors) && data.errors.length > 0 && !data?.detail
            ? ` — ${data.errors[0]}`
            : '';
        const msg = `${data?.detail || `Broadcast failed (HTTP ${res.status})`}${extra}`;
        setError(msg);
        toast.error(msg, { id: toastId });
        return;
      }
      const sentCount = data.sent_count ?? data.email_sent?.length ?? 0;
      const failedCount = data.failed_count ?? data.email_failed?.length ?? 0;
      const skippedCount = data.skipped_count ?? data.email_skipped?.length ?? 0;
      toast.success(
        `Broadcast done — Sent: ${sentCount}, Failed: ${failedCount}, Skipped: ${skippedCount}`,
        { id: toastId }
      );
      await loadCustomers(category, debouncedSearch);
    } catch (err) {
      const rawMsg = err?.message || 'Network error while sending broadcast.';
      const msg = /failed to fetch/i.test(rawMsg)
        ? 'Request blocked or timed out (CORS / Render SMTP port 587 timeout). Push the latest backend and set RESEND_API_KEY on Render (HTTPS port 443) so broadcasts send instantly.'
        : rawMsg;
      setError(msg);
      toast.error(msg, { id: toastId });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-4 rounded-2xl border border-[#D4AF37]/22 bg-[rgba(11,24,20,0.88)] p-4 text-[#F4F7F6] backdrop-blur-xl">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold tracking-tight text-[#F4F7F6]">
            <Mail className="h-4 w-4 text-[#E5C76B]" />
            Category Broadcast — Parms Group
          </h2>
          <p className="text-xs text-[#9FB0AA]">
            Select recipients, preview valid email count, and deliver batched emails with live status.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full border border-white/[0.12] bg-[#0A1412] px-2.5 py-1 text-[#C8D5D0]">
            Matched: {customers.length}
          </span>
          <span className="rounded-full border border-[#10B981]/35 bg-[#10B981]/14 px-2.5 py-1 text-[#34D399]">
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
          className="min-h-[44px] sm:col-span-3 rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-3 py-2 text-sm text-[#F4F7F6] outline-none focus:border-[#D4AF37]"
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
          className="min-h-[44px] sm:col-span-7 rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-3 py-2 text-sm text-[#F4F7F6] placeholder:text-[#9FB0AA]/60 outline-none focus:border-[#D4AF37]"
        />

        <button
          type="button"
          onClick={() => loadCustomers(category, search)}
          disabled={loading || sending}
          className="min-h-[44px] sm:col-span-2 rounded-xl border border-[#D4AF37]/30 bg-[#D4AF37]/14 px-4 py-2 text-sm font-semibold text-[#E5C76B] transition hover:bg-[#D4AF37]/22 disabled:opacity-50"
        >
          {loading ? 'Loading...' : 'Apply'}
        </button>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-500/45 bg-rose-950/55 px-4 py-3 text-xs text-rose-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
          <span className="break-words">{error}</span>
        </div>
      )}

      {/* Email & Message Composer */}
      <div className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#06100D]/80 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-[#9FB0AA]">
            Email Composer
          </span>
          <div className="flex flex-wrap gap-1.5">
            {Object.keys(TEMPLATES).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => applyTemplate(k)}
                className="rounded-lg border border-white/[0.10] bg-[#0A1412] px-2.5 py-1 text-xs capitalize text-[#C8D5D0] transition hover:border-[#D4AF37]/45 hover:text-[#F4F7F6]"
              >
                {k} template
              </button>
            ))}
          </div>
        </div>

        <input
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="Subject (supports {shop_name}, {slot_code})"
          className="min-h-[44px] w-full rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-4 py-2 text-sm text-[#F4F7F6] outline-none focus:border-[#D4AF37]"
        />

        <textarea
          rows={5}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Message body (supports {shop_name}, {slot_code}, {city})"
          className="w-full rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-4 py-2.5 text-sm leading-relaxed text-[#F4F7F6] outline-none focus:border-[#D4AF37]"
        />

        {/* Pre-send recipient preview */}
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#D4AF37]/18 bg-[#0B1814]/80 px-3 py-2 text-xs">
          <span className="text-[#9FB0AA]">
            Selected: <strong className="text-[#F4F7F6]">{selectedIds.length}</strong>
          </span>
          <span className="text-white/20">·</span>
          <span className="text-[#34D399]">
            Valid emails: <strong>{emailPreviewStats.valid}</strong>
          </span>
          {emailPreviewStats.missing > 0 && (
            <>
              <span className="text-white/20">·</span>
              <span className="text-amber-300">
                Missing/invalid email: <strong>{emailPreviewStats.missing}</strong>
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1 text-sm">
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value)}
            className="min-h-[44px] rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-3 py-2 text-sm text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
          >
            <option value="email">Email Only</option>
            <option value="whatsapp">WhatsApp Queue Only</option>
            <option value="both">Email + WhatsApp Queue</option>
          </select>

          <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-xs text-[#C8D5D0]">
            <input
              type="checkbox"
              checked={force}
              onChange={(e) => setForce(e.target.checked)}
              className="h-4 w-4 rounded accent-[#10B981]"
            />
            Ignore 7-day cooldown
          </label>

          <HoldToConfirmButton
            onConfirm={handleSend}
            disabled={loading || sending || selectedIds.length === 0 || !message.trim() || !subject.trim()}
            holdingLabel="Keep holding..."
            fillClassName="bg-[#06100D]/20"
            className="ml-auto inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#F5DE8C]/40 bg-gradient-to-r from-[#E5C76B] via-[#D4AF37] to-[#9C791B] px-5 py-2.5 text-sm font-extrabold text-[#06100D] shadow-[0_8px_22px_-8px_rgba(212,175,55,0.55)] transition hover:brightness-105 disabled:opacity-55"
          >
            {sending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Sending...</span>
              </>
            ) : (
              <span>Hold to Send ({selectedIds.length})</span>
            )}
          </HoldToConfirmButton>
        </div>
      </div>

      {/* Results & Per-Recipient Failure Breakdown */}
      {result && (
        <div className="space-y-3 rounded-2xl border border-[#D4AF37]/24 bg-[#0B1814]/90 p-4 text-sm">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1 rounded-md border border-[#10B981]/35 bg-[#10B981]/14 px-2.5 py-1 text-[#34D399]">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Sent: <b>{result.sent_count ?? result.email_sent?.length ?? 0}</b>
            </span>
            <span className="rounded-md border border-rose-500/35 bg-rose-950/60 px-2.5 py-1 text-rose-300">
              Failed: <b>{result.failed_count ?? result.email_failed?.length ?? 0}</b>
            </span>
            <span className="rounded-md border border-amber-500/35 bg-amber-950/55 px-2.5 py-1 text-amber-300">
              Skipped (7d): <b>{result.skipped_count ?? result.email_skipped?.length ?? 0}</b>
            </span>
            {result.email_provider && (
              <span className="rounded-md border border-white/[0.10] bg-[#0A1412] px-2.5 py-1 text-[#9FB0AA]">
                Provider: <b className="uppercase text-[#F4F7F6]">{result.email_provider}</b>
              </span>
            )}
          </div>

          {result.email_failed?.length > 0 && (
            <div className="space-y-1.5 rounded-xl border border-rose-500/30 bg-rose-950/35 p-3 text-xs">
              <div className="font-semibold text-rose-200">Delivery Errors</div>
              <ul className="space-y-1 text-rose-200/90">
                {result.email_failed.map((f, idx) => (
                  <li key={`${f.shop_id ?? 'direct'}-${f.email || idx}`} className="break-words">
                    <strong>{f.shop_name || f.email || `Shop #${f.shop_id}`}</strong>
                    {f.email ? ` (${f.email})` : ''}: {f.reason || f.error || 'failed'}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {result.wa_queue?.length > 0 && (
            <div className="space-y-2 pt-1">
              <p className="text-xs font-semibold text-[#34D399]">
                Selective WhatsApp Queue (tap each owner to send):
              </p>
              <div className="flex flex-wrap gap-2">
                {result.wa_queue.map((item) => (
                  <a
                    key={item.shop_id}
                    href={item.wa_link}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-lg border border-[#10B981]/35 bg-[#10B981]/14 px-3 py-2 text-xs font-medium text-[#34D399] hover:bg-[#10B981]/22"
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
      <div className="overflow-x-auto rounded-2xl border border-[#D4AF37]/18">
        <table className="w-full text-left text-sm">
          <thead className="bg-[#06100D] text-xs uppercase text-[#9FB0AA]">
            <tr>
              <th className="p-3">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={toggleAll}
                  className="h-4 w-4 accent-[#10B981]"
                />
              </th>
              <th className="p-3">Business</th>
              <th className="p-3">Category</th>
              <th className="p-3">Email</th>
              <th className="p-3">Phone</th>
              <th className="p-3">7d Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.06] bg-[#0A1412]/70">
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
              customers.map((c) => {
                const hasValidEmail = Boolean(c.owner_email && EMAIL_RE.test(String(c.owner_email).trim()));
                return (
                  <tr key={c.shop_id} className="hover:bg-[#0B1814]">
                    <td className="p-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(c.shop_id)}
                        onChange={() => toggleId(c.shop_id)}
                        className="h-4 w-4 accent-[#10B981]"
                      />
                    </td>
                    <td className="p-3 font-medium text-[#F4F7F6]">
                      {c.shop_name}{' '}
                      <span className="text-xs text-[#9FB0AA]">({c.slot_code || 'no slot'})</span>
                    </td>
                    <td className="p-3 capitalize text-[#C8D5D0]">{c.category}</td>
                    <td className={`p-3 ${hasValidEmail ? 'text-[#C8D5D0]' : 'text-amber-300'}`}>
                      {c.owner_email || 'Missing email'}
                    </td>
                    <td className="p-3 text-[#C8D5D0]">{c.phone || '—'}</td>
                    <td className="p-3">
                      {c.recently_pitched ? (
                        <span className="rounded-md border border-amber-500/35 bg-amber-950/60 px-2 py-0.5 text-xs text-amber-300">
                          Pitched {c.last_pitched_at}
                        </span>
                      ) : (
                        <span className="rounded-md border border-[#10B981]/30 bg-[#10B981]/14 px-2 py-0.5 text-xs text-[#34D399]">
                          Ready
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
