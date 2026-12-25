import { useEffect, useState } from 'react';
import { LogOut, PlusCircle, QrCode, RefreshCw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import api from '../api';

function resolvePath(path) {
  const base = (api?.defaults?.baseURL || '').replace(/\/+$/, '');
  if (base.endsWith('/api')) return path;
  return path.startsWith('/api/') ? path : `/api${path.startsWith('/') ? '' : '/'}${path}`;
}

function getAuthHeaders() {
  const t = localStorage.getItem('parms_access_token');
  return t ? { Authorization: `Bearer ${t}` } : {};
}

function formatInr(val) {
  return `₹${Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export default function EmployeeDashboard() {
  const navigate = useNavigate();
  const [slots, setSlots] = useState([]);
  const [myShops, setMyShops] = useState([]);
  const [myPayouts, setMyPayouts] = useState([]);
  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState({
    card_code: '',
    shop_name: '',
    owner_username: '',
    owner_email: '',
    owner_password: '',
    phone: '',
    city: 'Pune',
    business_category: 'other',
    google_review_url: '',
    whatsapp_number: '',
    instagram_url: '',
    facebook_url: '',
    maps_url: '',
    upi_link: '',
  });
  const [quotaReq, setQuotaReq] = useState({ quantity: 25, city: 'Pune', reason: '' });

  const loadData = async () => {
    setErrMsg('');
    try {
      const [slotsRes, shopsRes, payoutsRes] = await Promise.all([
        api.get(resolvePath('/employee/slots/available/'), { headers: getAuthHeaders() }),
        api.get(resolvePath('/employee/shops/'), { headers: getAuthHeaders() }),
        api.get(resolvePath('/employee/payouts/'), { headers: getAuthHeaders() }).catch(() => ({ data: [] })),
      ]);
      const avail = Array.isArray(slotsRes.data) ? slotsRes.data : [];
      setSlots(avail);
      setMyShops(Array.isArray(shopsRes.data) ? shopsRes.data : []);
      setMyPayouts(Array.isArray(payoutsRes.data) ? payoutsRes.data : []);
      if (avail.length > 0) {
        setForm((prev) => ({ ...prev, card_code: prev.card_code || avail[0].code }));
      }
    } catch (err) {
      setErrMsg(err?.response?.data?.detail || 'Employee data load nahi ho paya.');
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleOnboard = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErrMsg('');
    setMsg('');
    try {
      const res = await api.post(resolvePath('/employee/onboard/'), form, { headers: getAuthHeaders() });
      setMsg(`Shop "${res.data.name}" onboarded on slot ${res.data.card_code} (2 QRs active).`);
      setForm({
        card_code: '',
        shop_name: '',
        owner_username: '',
        owner_email: '',
        owner_password: '',
        phone: '',
        city: 'Pune',
        business_category: 'other',
        google_review_url: '',
        whatsapp_number: '',
        instagram_url: '',
        facebook_url: '',
        maps_url: '',
        upi_link: '',
      });
      await loadData();
    } catch (err) {
      setErrMsg(err?.response?.data?.detail || 'Onboarding failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSlotRequest = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErrMsg('');
    setMsg('');
    try {
      await api.post(resolvePath('/employee/requests/slots/'), quotaReq, { headers: getAuthHeaders() });
      setMsg('Extra slot request admin ko bhej di gayi hai.');
      setQuotaReq({ quantity: 25, city: 'Pune', reason: '' });
    } catch (err) {
      setErrMsg(err?.response?.data?.detail || 'Slot request failed.');
    } finally {
      setBusy(false);
    }
  };

  const logout = () => {
    localStorage.clear();
    sessionStorage.clear();
    navigate('/login', { replace: true });
  };

  const earnedTotal = myPayouts.reduce((sum, p) => sum + Number(p.earned_commission || 0), 0);
  const paidTotal = myPayouts.reduce((sum, p) => sum + Number(p.paid_amount || 0), 0);
  const dueTotal = Math.max(0, earnedTotal - paidTotal);

  return (
    <div className="min-h-screen bg-[#070D17] text-slate-100 px-4 py-6">
      <div className="mx-auto max-w-2xl space-y-5">
        <header className="flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-emerald-300">Parms Sales Field Console</p>
            <h1 className="text-xl font-bold text-white">Employee Onboarding</h1>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={loadData}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-[#0E1726] px-3 py-2 text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-1 rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200"
            >
              <LogOut className="h-3.5 w-3.5" /> Logout
            </button>
          </div>
        </header>

        {errMsg && <div className="rounded-xl border border-rose-500/40 bg-rose-950/50 p-3 text-xs text-rose-200">{errMsg}</div>}
        {msg && <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/50 p-3 text-xs text-emerald-200">{msg}</div>}

        <section className="grid grid-cols-3 gap-2.5 text-xs">
          <div className="rounded-xl border border-slate-800 bg-[#0E1726] p-3">
            <div className="text-slate-400">Earned</div>
            <div className="mt-1 text-base font-extrabold text-white tabular-nums">{formatInr(earnedTotal)}</div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#0E1726] p-3">
            <div className="text-slate-400">Paid</div>
            <div className="mt-1 text-base font-extrabold text-emerald-300 tabular-nums">{formatInr(paidTotal)}</div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#0E1726] p-3">
            <div className="text-slate-400">Pending / Due</div>
            <div className="mt-1 text-base font-extrabold text-amber-300 tabular-nums">{formatInr(dueTotal)}</div>
          </div>
        </section>

        <form onSubmit={handleOnboard} className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-3">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-white">
            <PlusCircle className="h-4 w-4 text-emerald-400" /> Bind Pre-Created Slot & Initial Links
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <select
              value={form.card_code}
              onChange={(e) => setForm({ ...form, card_code: e.target.value })}
              required
              className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
            >
              <option value="">Select unassigned slot</option>
              {slots.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.code} ({s.city})
                </option>
              ))}
            </select>
            <input
              type="text"
              placeholder="Shop name"
              required
              value={form.shop_name}
              onChange={(e) => setForm({ ...form, shop_name: e.target.value })}
              className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
            />
            <input
              type="text"
              placeholder="Owner username"
              required
              value={form.owner_username}
              onChange={(e) => setForm({ ...form, owner_username: e.target.value })}
              className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
            />
            <input
              type="email"
              placeholder="Owner email"
              required
              value={form.owner_email}
              onChange={(e) => setForm({ ...form, owner_email: e.target.value })}
              className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
            />
            <input
              type="password"
              placeholder="Owner temporary password (min 6)"
              required
              minLength={6}
              value={form.owner_password}
              onChange={(e) => setForm({ ...form, owner_password: e.target.value })}
              className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
            />
            <input
              type="text"
              placeholder="WhatsApp number"
              value={form.whatsapp_number}
              onChange={(e) => setForm({ ...form, whatsapp_number: e.target.value })}
              className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
            />
            <input
              type="url"
              placeholder="Instagram URL"
              value={form.instagram_url}
              onChange={(e) => setForm({ ...form, instagram_url: e.target.value })}
              className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
            />
            <input
              type="url"
              placeholder="Google Maps URL"
              value={form.maps_url}
              onChange={(e) => setForm({ ...form, maps_url: e.target.value })}
              className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
            />
          </div>
          <input
            type="url"
            placeholder="Google Review URL (https://...)"
            value={form.google_review_url}
            onChange={(e) => setForm({ ...form, google_review_url: e.target.value })}
            className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
          />
          <button
            disabled={busy}
            className="w-full rounded-xl bg-emerald-500 py-2.5 text-xs font-bold text-slate-950 disabled:opacity-60"
          >
            {busy ? 'Onboarding...' : 'Activate Shop & Bind Slot'}
          </button>
        </form>

        <form onSubmit={handleSlotRequest} className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-2.5">
          <h2 className="text-sm font-bold text-white">Request Extra Stock Slots</h2>
          <div className="grid grid-cols-3 gap-2">
            <input
              type="number"
              min={5}
              max={250}
              value={quotaReq.quantity}
              onChange={(e) => setQuotaReq({ ...quotaReq, quantity: Number(e.target.value) })}
              className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
            />
            <input
              type="text"
              placeholder="City"
              value={quotaReq.city}
              onChange={(e) => setQuotaReq({ ...quotaReq, city: e.target.value })}
              className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 text-xs font-semibold text-emerald-200"
            >
              Request Slots
            </button>
          </div>
        </form>

        <section className="space-y-2.5">
          <h2 className="text-sm font-bold text-white">My Payout History ({myPayouts.length})</h2>
          {myPayouts.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-[#0E1726] p-3.5 text-xs text-slate-400">
              Abhi koi payout entry nahi hai.
            </div>
          ) : (
            myPayouts.map((p) => (
              <div key={p.id} className="rounded-xl border border-slate-800 bg-[#0E1726] p-3.5 text-xs flex items-center justify-between gap-2">
                <div>
                  <p className="font-bold text-white">
                    {p.period_start} → {p.period_end} · {p.units_sold} units
                  </p>
                  <p className="text-slate-400 tabular-nums">
                    Earned: {formatInr(p.earned_commission)} · Paid: {formatInr(p.paid_amount)}
                    {p.utr_ref ? ` · UTR: ${p.utr_ref}` : ''}
                  </p>
                </div>
                <span className="rounded-md bg-slate-800 px-2 py-1 text-emerald-300 font-semibold">
                  {p.status}
                </span>
              </div>
            ))
          )}
        </section>

        <section className="space-y-2.5">
          <h2 className="text-sm font-bold text-white">My Onboarded Shops ({myShops.length})</h2>
          {myShops.map((shop) => (
            <div key={shop.id} className="rounded-xl border border-slate-800 bg-[#0E1726] p-3.5 text-xs flex items-center justify-between">
              <div>
                <p className="font-bold text-white">{shop.name}</p>
                <p className="text-slate-400">Slot: {shop.card_code} · {shop.city}</p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-md bg-slate-800 px-2 py-1 text-emerald-300">
                <QrCode className="h-3.5 w-3.5" /> {shop.status}
              </span>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}