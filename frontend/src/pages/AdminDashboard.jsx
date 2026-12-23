import { useEffect, useState } from 'react';
import { Lock, QrCode, Unlock } from 'lucide-react';
import api from '../api';
import DualQRCard from '../components/DualQRCard';

export default function AdminDashboard() {
  const [shops, setShops] = useState([]);
  const [slotInputs, setSlotInputs] = useState({});
  const [openQrShopId, setOpenQrShopId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadShops = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/admin/shops/');
      setShops(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      setError(
        err.response?.data?.detail ||
          `Failed to load shops (${err.response?.status || 'network error'}).`
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadShops();
  }, []);

  const approveShop = async (shop) => {
    setError('');
    setNotice('');
    const code = (slotInputs[shop.id] ?? shop.card_code ?? '').trim();
    if (!code) {
      setError('Enter a card slot code like pt-002 before approving.');
      return;
    }
    try {
      const res = await api.post(`/admin/shops/${shop.id}/approve/`, {
        card_code: code,
        slot_code: code,
      });
      setShops((prev) => prev.map((item) => (item.id === shop.id ? res.data : item)));
      setNotice(`${res.data.name} is active on slot ${res.data.card_code}.`);
    } catch (err) {
      setError(err.response?.data?.detail || 'Approve failed.');
    }
  };

  const switchPlan = async (id) => {
    setError('');
    setNotice('');
    try {
      const res = await api.post(`/admin/shops/${id}/switch-plan/`);
      setShops((prev) => prev.map((item) => (item.id === id ? res.data : item)));
      setNotice(`Plan updated to ${res.data.plan_tier}.`);
    } catch (err) {
      setError(err.response?.data?.detail || 'Plan switch failed.');
    }
  };

  const toggleReviewLock = async (id) => {
    setError('');
    setNotice('');
    try {
      const res = await api.post(`/admin/shops/${id}/toggle-review-lock/`);
      setShops((prev) => prev.map((item) => (item.id === id ? res.data : item)));
      setNotice(
        res.data.review_url_locked
          ? 'Google Review URL locked.'
          : 'Google Review URL unlocked.'
      );
    } catch (err) {
      setError(err.response?.data?.detail || 'Lock toggle failed.');
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-6">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold text-white">Parms Admin — Directory & Lock Controls</h1>
          <button
            type="button"
            onClick={loadShops}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800"
          >
            Refresh
          </button>
        </div>

        {loading && <p className="text-sm text-slate-400">Loading shops...</p>}
        {notice && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm text-emerald-300">
            {notice}
          </div>
        )}
        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-300">
            {error}
          </div>
        )}

        {!loading && !error && shops.length === 0 && (
          <p className="text-sm text-slate-400">No shops found.</p>
        )}

        <div className="space-y-3">
          {shops.map((shop) => {
            const hubViews = shop.hub_views_count ?? shop.total_taps ?? shop.hub_taps ?? 0;
            const reviewClicks = shop.review_clicks_count ?? 0;
            const isQrOpen = openQrShopId === shop.id;

            return (
              <div
                key={shop.id}
                className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900 p-4"
              >
                <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-white">{shop.name}</span>
                      <span className="rounded-full bg-slate-800 px-2 py-0.5 text-xs text-emerald-400">
                        {shop.status}
                      </span>
                      <span className="rounded-full bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
                        Hub: {hubViews}
                      </span>
                      <span className="rounded-full bg-slate-800 px-2 py-0.5 text-xs text-sky-300">
                        Reviews: {reviewClicks}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-400">
                      {shop.business_category} · {shop.city} · Plan: {shop.plan_tier} · Slot:{' '}
                      {shop.card_code || 'none'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      placeholder="pt-002"
                      value={slotInputs[shop.id] ?? shop.card_code ?? ''}
                      onChange={(e) =>
                        setSlotInputs({ ...slotInputs, [shop.id]: e.target.value })
                      }
                      className="w-24 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white"
                    />
                    <button
                      type="button"
                      onClick={() => approveShop(shop)}
                      className="rounded-lg bg-emerald-500 px-3 py-1.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400"
                    >
                      {shop.status === 'active' ? 'Re-assign Slot' : 'Approve & Assign'}
                    </button>
                    <button
                      type="button"
                      onClick={() => switchPlan(shop.id)}
                      className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-sm text-slate-100 hover:bg-slate-700"
                    >
                      Switch Plan
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleReviewLock(shop.id)}
                      className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-sm font-medium ${
                        shop.review_url_locked
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                          : 'bg-slate-800 text-slate-200 border border-slate-700'
                      }`}
                    >
                      {shop.review_url_locked ? (
                        <>
                          <Lock className="h-3.5 w-3.5" /> Locked
                        </>
                      ) : (
                        <>
                          <Unlock className="h-3.5 w-3.5" /> Lock Review URL
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setOpenQrShopId(isQrOpen ? null : shop.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800"
                    >
                      <QrCode className="h-3.5 w-3.5 text-emerald-400" />
                      {isQrOpen ? 'Hide QRs' : 'Get QRs'}
                    </button>
                  </div>
                </div>

                {isQrOpen && (
                  <DualQRCard slotCode={shop.card_code} shopName={shop.name} />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}