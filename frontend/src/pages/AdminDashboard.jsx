import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Layers,
  Lock,
  LogOut,
  Printer,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Unlock,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import api from '../api';
import DualQRCard from '../components/DualQRCard';

function resolvePath(path) {
  const base = (api?.defaults?.baseURL || '').replace(/\/+$/, '');
  if (base.endsWith('/api')) return path;
  return path.startsWith('/api/') ? path : `/api${path.startsWith('/') ? '' : '/'}${path}`;
}

function getAuthHeaders() {
  const token = localStorage.getItem('parms_access_token');
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export default function AdminDashboard() {
  const navigate = useNavigate();
  const [shops, setShops] = useState([]);
  const [slots, setSlots] = useState([]);
  const [slotInputs, setSlotInputs] = useState({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [showPrintGrid, setShowPrintGrid] = useState(false);
  const [onlyUnclaimedPrint, setOnlyUnclaimedPrint] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [selectedQrShop, setSelectedQrShop] = useState(null);
  const [copiedId, setCopiedId] = useState(null);

  const [batchForm, setBatchForm] = useState({
    prefix: 'pt-',
    start: 1,
    end: 100,
    pad: 3,
    city: 'Pune',
    plan_tier: 'starter',
  });

  const loadAll = async () => {
    setLoading(true);
    setErrorMsg('');
    const headers = getAuthHeaders();
    try {
      const [shopsRes, slotsRes] = await Promise.all([
        api.get(resolvePath('/admin/shops/'), { headers }),
        api.get(resolvePath('/admin/slots/'), { headers }).catch(() => ({ data: [] })),
      ]);

      const shopList = Array.isArray(shopsRes.data) ? shopsRes.data : [];
      setShops(shopList);

      const nextInputs = {};
      shopList.forEach((s) => {
        nextInputs[s.id] = s.card_code || '';
      });
      setSlotInputs(nextInputs);

      const slotList = Array.isArray(slotsRes.data) ? slotsRes.data : [];
      setSlots(slotList);
    } catch (err) {
      if (err?.response?.status === 401 || err?.response?.status === 403) {
        localStorage.removeItem('parms_access_token');
        localStorage.removeItem('parms_refresh_token');
        navigate('/login', { replace: true });
        return;
      }
      setErrorMsg(err?.response?.data?.detail || 'Admin data load nahi ho paya.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const replaceShopInState = (updatedShop) => {
    setShops((prev) => prev.map((item) => (item.id === updatedShop.id ? updatedShop : item)));
    setSlotInputs((prev) => ({
      ...prev,
      [updatedShop.id]: updatedShop.card_code || prev[updatedShop.id] || '',
    }));
  };

  const handleReassignSlot = async (shopId) => {
    const code = (slotInputs[shopId] || '').trim().toLowerCase();
    if (!code) {
      setErrorMsg('Slot code daalo (jaise pt-001).');
      return;
    }
    setBusyId(shopId);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await api.post(
        resolvePath(`/admin/shops/${shopId}/approve/`),
        { card_code: code },
        { headers: getAuthHeaders() }
      );
      replaceShopInState(res.data);
      setStatusMsg(`Slot ${code} assigned to ${res.data.name || 'shop'}.`);
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Slot assign nahi ho paya.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSwitchPlan = async (shopId) => {
    setBusyId(shopId);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await api.post(
        resolvePath(`/admin/shops/${shopId}/switch-plan/`),
        {},
        { headers: getAuthHeaders() }
      );
      replaceShopInState(res.data);
      setStatusMsg(`Plan updated to ${res.data.plan_tier}.`);
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Plan switch nahi ho paya.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleLock = async (shopId) => {
    setBusyId(shopId);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await api.post(
        resolvePath(`/admin/shops/${shopId}/toggle-review-lock/`),
        {},
        { headers: getAuthHeaders() }
      );
      replaceShopInState(res.data);
      setStatusMsg(
        res.data.review_url_locked ? 'Review URL locked.' : 'Review URL unlocked.'
      );
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Lock toggle nahi ho paya.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateBatch = async (e) => {
    e.preventDefault();
    setBatchBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await api.post(
        resolvePath('/admin/slots/batch/'),
        {
          prefix: batchForm.prefix.trim().toLowerCase() || 'pt-',
          start: Number(batchForm.start) || 1,
          end: Number(batchForm.end) || 100,
          pad: Number(batchForm.pad) || 3,
          city: batchForm.city.trim() || 'Pune',
          plan_tier: batchForm.plan_tier,
        },
        { headers: getAuthHeaders() }
      );
      setStatusMsg(
        `Batch ready: ${res.data.created_count} created, ${res.data.skipped_count} skipped.`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Batch slots create nahi ho paye.');
    } finally {
      setBatchBusy(false);
    }
  };

  const handleCopyEmail = async (email, shopId) => {
    if (!email) return;
    try {
      await navigator.clipboard.writeText(email);
      setCopiedId(shopId);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handlePrintSlots = () => {
    setShowPrintGrid(true);
    window.setTimeout(() => window.print(), 150);
  };

  const handleLogout = () => {
    localStorage.removeItem('parms_access_token');
    localStorage.removeItem('parms_refresh_token');
    navigate('/login', { replace: true });
  };

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://parms-smarttap.vercel.app';
  const apiBase = (api?.defaults?.baseURL || 'http://127.0.0.1:8000/api').replace(/\/$/, '');

  const printableSlots = useMemo(() => {
    if (!onlyUnclaimedPrint) return slots;
    return slots.filter((slot) => !slot.is_assigned || slot.status !== 'active');
  }, [slots, onlyUnclaimedPrint]);

  return (
    <div className="min-h-screen bg-[#070D17] text-slate-100 px-4 py-6 print:bg-white print:text-black print:p-2">
      <div className="mx-auto max-w-2xl space-y-5 print:hidden">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
              <ShieldCheck className="h-4 w-4" /> Parms Group Admin
            </div>
            <h1 className="text-2xl font-extrabold text-white leading-tight">
              Parms Admin — Directory & Lock Controls
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              Shops: {shops.length} · Slots: {slots.length} · Owner accounts & emails visible below
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowPrintGrid((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-[#0E1726] px-3 py-2 text-xs font-semibold text-slate-200 hover:border-emerald-400/50"
            >
              <QrCode className="h-4 w-4 text-emerald-300" />{' '}
              {showPrintGrid ? 'Hide Grid' : 'QR Grid'}
            </button>
            <button
              type="button"
              onClick={handlePrintSlots}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
            >
              <Printer className="h-4 w-4 text-emerald-300" /> Print
            </button>
            <button
              type="button"
              onClick={loadAll}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-[#0E1726] px-3 py-2 text-xs font-semibold text-white hover:border-emerald-400/50"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-950/70"
            >
              <LogOut className="h-4 w-4" /> Logout
            </button>
          </div>
        </header>

        <form
          onSubmit={handleCreateBatch}
          className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-bold text-white">
              <Layers className="h-4 w-4 text-emerald-400" /> Batch Generate Dummy Slots
            </h2>
            <span className="text-[11px] text-slate-400">
              {batchForm.prefix}
              {String(batchForm.start).padStart(Number(batchForm.pad) || 3, '0')} →{' '}
              {batchForm.prefix}
              {String(batchForm.end).padStart(Number(batchForm.pad) || 3, '0')}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <label className="space-y-1 text-xs">
              <span className="text-slate-400">Prefix</span>
              <input
                type="text"
                value={batchForm.prefix}
                onChange={(e) => setBatchForm({ ...batchForm, prefix: e.target.value })}
                className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-slate-400">Start</span>
              <input
                type="number"
                min={1}
                value={batchForm.start}
                onChange={(e) => setBatchForm({ ...batchForm, start: e.target.value })}
                className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-slate-400">End</span>
              <input
                type="number"
                min={1}
                value={batchForm.end}
                onChange={(e) => setBatchForm({ ...batchForm, end: e.target.value })}
                className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-slate-400">City</span>
              <input
                type="text"
                value={batchForm.city}
                onChange={(e) => setBatchForm({ ...batchForm, city: e.target.value })}
                className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={onlyUnclaimedPrint}
                onChange={(e) => setOnlyUnclaimedPrint(e.target.checked)}
                className="h-3.5 w-3.5 accent-emerald-400"
              />
              Print grid mein sirf unclaimed/dummy slots dikhao
            </label>
          </div>

          <button
            type="submit"
            disabled={batchBusy}
            className="w-full rounded-xl bg-emerald-500 py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
          >
            {batchBusy ? 'Generating Batch...' : 'Generate Dummy Slots Batch'}
          </button>
        </form>

        {errorMsg && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-950/50 px-4 py-2.5 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}
        {statusMsg && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/50 px-4 py-2.5 text-xs text-emerald-200">
            {statusMsg}
          </div>
        )}

        {selectedQrShop && (
          <div className="rounded-2xl border border-emerald-500/40 bg-[#0E1726] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-white">
                  QR Kit — {selectedQrShop.name} ({selectedQrShop.card_code})
                </h3>
                <p className="text-xs text-slate-400">
                  Owner: {selectedQrShop.username || '—'} ·{' '}
                  {selectedQrShop.account_email || 'No email set'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedQrShop(null)}
                className="rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-300"
              >
                Close
              </button>
            </div>
            <DualQRCard
              shopName={selectedQrShop.name || 'Parms Merchant'}
              slotCode={(selectedQrShop.card_code || 'pt-001').toLowerCase()}
              hubUrl={
                selectedQrShop.public_hub_url ||
                `${origin}/s/${(selectedQrShop.card_code || 'pt-001').toLowerCase()}`
              }
              reviewUrl={
                selectedQrShop.review_redirect_url ||
                `${apiBase}/hub/${(selectedQrShop.card_code || 'pt-001').toLowerCase()}/review/`
              }
            />
          </div>
        )}

        {loading ? (
          <div className="rounded-2xl border border-slate-800 bg-[#0E1726] p-6 text-center text-sm text-slate-400">
            Loading shops...
          </div>
        ) : (
          <div className="space-y-3.5">
            {shops.map((shop) => {
              const hubViews = Number(shop.hub_views_count ?? shop.hub_views ?? 0);
              const reviewClicks = Number(shop.review_clicks_count ?? shop.review_clicks ?? 0);
              const isBusy = busyId === shop.id;

              return (
                <div
                  key={shop.id}
                  className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-bold text-white mr-1">
                      {shop.name || 'Unnamed Shop'}
                    </h2>
                    <span className="rounded-md bg-emerald-500/15 border border-emerald-500/35 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                      {shop.status || 'pending'}
                    </span>
                    <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200">
                      Hub: {hubViews}
                    </span>
                    <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[11px] text-[#F2D16B]">
                      Reviews: {reviewClicks}
                    </span>
                  </div>

                  <p className="text-xs text-slate-400">
                    {shop.business_category || shop.category || 'other'} · {shop.city || 'Pune'} ·
                    Plan: {shop.plan_tier || 'starter'} · Slot:{' '}
                    <span className="text-slate-200 font-medium">
                      {shop.card_code || 'unassigned'}
                    </span>
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800/90 bg-[#070D17] px-3 py-2 text-xs">
                    <div className="text-slate-300 break-all">
                      <span className="text-slate-500">User:</span>{' '}
                      <span className="font-semibold text-white">{shop.username || '—'}</span>
                      <span className="mx-2 text-slate-600">·</span>
                      <span className="text-slate-500">Email:</span>{' '}
                      {shop.account_email ? (
                        <span className="font-medium text-emerald-300">{shop.account_email}</span>
                      ) : (
                        <span className="font-medium text-amber-300">No email set</span>
                      )}
                    </div>
                    {shop.account_email && (
                      <button
                        type="button"
                        onClick={() => handleCopyEmail(shop.account_email, shop.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#121E30] px-2 py-1 text-[11px] text-slate-200 hover:border-emerald-400/50"
                      >
                        {copiedId === shop.id ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-400" /> Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" /> Copy
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={slotInputs[shop.id] ?? ''}
                      onChange={(e) =>
                        setSlotInputs((prev) => ({ ...prev, [shop.id]: e.target.value }))
                      }
                      placeholder="pt-001"
                      className="w-28 rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
                    />
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleReassignSlot(shop.id)}
                      className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
                    >
                      Re-assign Slot
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleSwitchPlan(shop.id)}
                      className="rounded-xl border border-slate-700 bg-[#121E30] px-3 py-2 text-xs font-semibold text-white hover:border-slate-500 disabled:opacity-60"
                    >
                      Switch Plan
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleToggleLock(shop.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-[#121E30] px-3 py-2 text-xs font-semibold text-white hover:border-slate-500 disabled:opacity-60"
                    >
                      {shop.review_url_locked ? (
                        <>
                          <Unlock className="h-3.5 w-3.5 text-amber-300" /> Unlock Review URL
                        </>
                      ) : (
                        <>
                          <Lock className="h-3.5 w-3.5 text-slate-300" /> Lock Review URL
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedQrShop(shop)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-[#121E30] px-3 py-2 text-xs font-semibold text-white hover:border-emerald-400/50"
                    >
                      <QrCode className="h-3.5 w-3.5 text-emerald-300" /> Get QRs
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {showPrintGrid && (
        <section className="mx-auto max-w-5xl mt-6 print:mt-0 print:block">
          <div className="mb-3 flex items-center justify-between print:mb-2">
            <div>
              <h2 className="text-base font-bold text-white print:text-black">
                Parms SmartTap — Slot QR Print Sheet ({printableSlots.length})
              </h2>
              <p className="text-xs text-slate-400 print:text-slate-600">
                Scan any QR to open & claim or view live hub
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 print:grid-cols-4 gap-3">
            {printableSlots.map((slot) => {
              const hubUrl = slot.hub_url || `${origin}/s/${slot.code}`;
              const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=8&data=${encodeURIComponent(
                hubUrl
              )}`;
              return (
                <div
                  key={slot.id || slot.code}
                  className="rounded-xl border border-slate-700 bg-white p-2.5 text-center text-black break-inside-avoid"
                >
                  <img
                    src={qrUrl}
                    alt={`QR ${slot.code}`}
                    className="mx-auto h-28 w-28 object-contain"
                  />
                  <div className="mt-1.5 text-xs font-extrabold uppercase tracking-wide">
                    {slot.code}
                  </div>
                  <div className="text-[10px] text-slate-600 truncate">
                    {slot.shop_name || 'Unclaimed Stand'}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}