import { useEffect, useState } from 'react';
import { LogOut, Pencil, PlusCircle, QrCode, RefreshCw, Save, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import api from '../api';
import { EmptyState } from '../components/PageSkeletons';
import { NumberRoll } from '../components/motion';
import { hapticDetent } from '../lib/haptics';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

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

const INITIAL_ONBOARD_FORM = {
  owner_mode: 'new',
  card_code: '',
  shop_name: '',
  owner_username: '',
  owner_email: '',
  owner_password: '',
  phone: '',
  city: 'Pune',
  business_category: 'other',
  custom_business_category: '',
  google_review_url: '',
  website_url: '',
  whatsapp_number: '',
  upi_link: '',
  instagram_url: '',
  linkedin_url: '',
  youtube_url: '',
  facebook_url: '',
  x_url: '',
  maps_url: '',
};

function buildUrlDraft(shop) {
  return {
    google_review_url: shop.google_review_url || '',
    website_url: shop.website_url || '',
    whatsapp_number: shop.whatsapp_number || '',
    upi_link: shop.upi_link || '',
    instagram_url: shop.instagram_url || '',
    linkedin_url: shop.linkedin_url || '',
    youtube_url: shop.youtube_url || '',
    facebook_url: shop.facebook_url || '',
    x_url: shop.x_url || '',
    maps_url: shop.maps_url || '',
  };
}

export default function EmployeeDashboard() {
  const navigate = useNavigate();
  const [slots, setSlots] = useState([]);
  const [myShops, setMyShops] = useState([]);
  const [myPayouts, setMyPayouts] = useState([]);
  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const [editingShopId, setEditingShopId] = useState(null);
  const [urlDraft, setUrlDraft] = useState(buildUrlDraft({}));
  const [savingShopId, setSavingShopId] = useState(null);

  const [form, setForm] = useState(INITIAL_ONBOARD_FORM);
  const [quotaReq, setQuotaReq] = useState({ quantity: 25, city: 'Pune', reason: '' });

  const loadData = async (preserveCode = '') => {
    setErrMsg('');
    try {
      const [slotsRes, shopsRes, payoutsRes] = await Promise.all([
        api.get(resolvePath('/employee/slots/available/'), { headers: getAuthHeaders() }),
        api.get(resolvePath('/employee/shops/'), { headers: getAuthHeaders() }),
        api.get(resolvePath('/employee/payouts/'), { headers: getAuthHeaders() }).catch(() => ({ data: [] })),
      ]);
      const unwrapList = (val) => (Array.isArray(val) ? val : (Array.isArray(val?.results) ? val.results : []));
      const avail = unwrapList(slotsRes.data);
      setSlots(avail);
      setMyShops(unwrapList(shopsRes.data));
      setMyPayouts(unwrapList(payoutsRes.data));
      setForm((prev) => {
        const stillValid = avail.some((s) => s.code === preserveCode || s.code === prev.card_code);
        return {
          ...prev,
          card_code: stillValid ? (prev.card_code || preserveCode) : (avail[0]?.code || ''),
        };
      });
    } catch (err) {
      setErrMsg(err?.response?.data?.detail || 'Employee data load nahi ho paya.');
    }
  };

  useEffect(() => {
    loadData();
    const onFocus = () => loadData();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') loadData();
    };
    const interval = window.setInterval(() => loadData(), 30000);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleOnboard = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErrMsg('');
    setMsg('');
    try {
      const finalCategory =
        form.business_category === 'other'
          ? (form.custom_business_category || '').trim() || 'other'
          : form.business_category;

      const payload =
        form.owner_mode === 'existing'
          ? {
              ...form,
              business_category: finalCategory,
              owner_username: form.owner_username.trim(),
              owner_email: form.owner_email.trim(),
              owner_password: '',
            }
          : {
              ...form,
              business_category: finalCategory,
            };

      const res = await api.post(resolvePath('/employee/onboard/'), payload, {
        headers: getAuthHeaders(),
      });
      const successText = `Shop "${res.data.name}" onboarded on slot ${res.data.card_code} (${
        form.owner_mode === 'existing' ? 'linked to existing owner · ' : ''
      }2 QRs active).`;
      setMsg(successText);
      toast.success(successText);
      hapticDetent('success');
      setForm((prev) => ({
        ...INITIAL_ONBOARD_FORM,
        owner_mode: prev.owner_mode,
        city: prev.city,
      }));
      await loadData();
    } catch (err) {
      const statusCode = err?.response?.status;
      const detail = err?.response?.data?.detail || 'Onboarding failed.';
      setErrMsg(detail);
      toast.error(detail);
      if (statusCode === 409) {
        await loadData();
      }
    } finally {
      setBusy(false);
    }
  };

  const openEditUrls = (shop) => {
    setErrMsg('');
    setMsg('');
    setEditingShopId(shop.id);
    setUrlDraft(buildUrlDraft(shop));
  };

  const handleSaveShopUrls = async (shopId) => {
    setSavingShopId(shopId);
    setErrMsg('');
    setMsg('');
    try {
      const res = await api.patch(resolvePath(`/employee/shops/${shopId}/urls/`), urlDraft, {
        headers: getAuthHeaders(),
      });
      setMyShops((prev) => prev.map((s) => (s.id === shopId ? res.data : s)));
      setEditingShopId(null);
      setMsg(`URLs updated for "${res.data.name}".`);
      toast.success(`URLs updated for "${res.data.name}".`);
    } catch (err) {
      const detail = err?.response?.data?.detail || 'URL update failed.';
      setErrMsg(detail);
      toast.error(detail);
    } finally {
      setSavingShopId(null);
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
  const isExistingOwner = form.owner_mode === 'existing';

  return (
    <div className="glass-canvas min-h-screen text-slate-100 px-4 py-6">
      <div className="mx-auto max-w-2xl space-y-6">
        <header className="glass-elevated flex flex-wrap items-center justify-between gap-4 rounded-2xl p-4">
          <div className="min-w-0">
            <p className="type-caption uppercase tracking-[0.14em] text-emerald-300">
              Parms Sales Field Console
            </p>
            <h1 className="type-heading text-white mt-1">Employee Onboarding</h1>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => loadData()}
              className="type-caption inline-flex h-10 items-center gap-1 rounded-xl border border-white/[0.10] bg-white/[0.04] px-4 text-slate-200 hover:bg-white/[0.08] transition"
            >
              <RefreshCw className="h-4 w-4" /> Refresh
            </button>
            <button
              type="button"
              onClick={logout}
              className="type-caption inline-flex h-10 items-center gap-1 rounded-xl border border-rose-500/35 bg-rose-950/40 px-4 text-rose-200 hover:bg-rose-950/60 transition"
            >
              <LogOut className="h-4 w-4" /> Logout
            </button>
          </div>
        </header>

        {errMsg && <div className="type-caption rounded-xl border border-rose-500/35 bg-rose-950/50 p-4 text-rose-200">{errMsg}</div>}
        {msg && <div className="type-caption rounded-xl border border-[#34D399]/[0.28] bg-[#34D399]/[0.12] p-4 text-emerald-200">{msg}</div>}

        <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="glass-surface rounded-2xl p-4">
            <div className="type-caption text-slate-400">Earned</div>
            <div className="type-heading mt-1 text-white tabular-nums">
              <NumberRoll value={earnedTotal} formatter={formatInr} />
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#0E1726] p-3">
            <div className="text-slate-400">Paid</div>
            <div className="mt-1 text-base font-extrabold text-emerald-300 tabular-nums">
              <NumberRoll value={paidTotal} formatter={formatInr} />
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#0E1726] p-3">
            <div className="text-slate-400">Pending / Due</div>
            <div className="mt-1 text-base font-extrabold text-amber-300 tabular-nums">
              <NumberRoll value={dueTotal} formatter={formatInr} />
            </div>
          </div>
        </section>

        <form
          onSubmit={handleOnboard}
          autoComplete="off"
          className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-1 text-sm font-bold text-white">
              <PlusCircle className="h-4 w-4 text-emerald-400" /> Bind Pre-Created Slot &amp; Initial Links
            </h2>
            <Tabs
              value={form.owner_mode}
              onValueChange={(val) => setForm((prev) => ({ ...prev, owner_mode: val }))}
            >
              <TabsList className="h-auto bg-[#070D17] border border-slate-700 p-0.5 rounded-lg">
                <TabsTrigger value="new" className="px-2 py-1 text-xs data-[state=active]:bg-emerald-500 data-[state=active]:text-slate-950">
                  New Owner
                </TabsTrigger>
                <TabsTrigger value="existing" className="px-2 py-1 text-xs data-[state=active]:bg-emerald-500 data-[state=active]:text-slate-950">
                  Existing Owner
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </div>

          {isExistingOwner && (
            <div className="rounded-xl border border-[#34D399]/[0.28] bg-[#34D399]/[0.12] px-3 py-2 text-xs text-[#34D399]">
              Same owner ke multiple businesses (Hospital, Cloth Store, Restaurant) ke liye existing email/username daalein — naya slot aur dual QR bind hoga.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select
              name="onboard_card_code"
              autoComplete="off"
              value={form.card_code}
              onChange={(e) => setForm({ ...form, card_code: e.target.value })}
              required
              className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
            >
              <option value="">{slots.length ? 'Select live unassigned slot' : 'No live slots available'}</option>
              {slots.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.code} ({s.city})
                </option>
              ))}
            </select>
            <input
              type="text"
              name="onboard_shop_name"
              autoComplete="off"
              placeholder="Shop name (e.g. City Hospital)"
              required
              value={form.shop_name}
              onChange={(e) => setForm({ ...form, shop_name: e.target.value })}
              className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
            />
            <input
              type="text"
              name="new_owner_username"
              autoComplete="off"
              placeholder={isExistingOwner ? 'Existing owner username (optional if email given)' : 'Owner username'}
              required={!isExistingOwner}
              value={form.owner_username}
              onChange={(e) => setForm({ ...form, owner_username: e.target.value })}
              className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
            />
            <input
              type="email"
              name="new_owner_email"
              autoComplete="off"
              placeholder={isExistingOwner ? 'Existing owner email' : 'Owner email'}
              required
              value={form.owner_email}
              onChange={(e) => setForm({ ...form, owner_email: e.target.value })}
              className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
            />
            {!isExistingOwner && (
              <input
                type="password"
                name="new_owner_password"
                autoComplete="new-password"
                placeholder="Owner temporary password (min 6)"
                required
                minLength={6}
                value={form.owner_password}
                onChange={(e) => setForm({ ...form, owner_password: e.target.value })}
                className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
              />
            )}
            <input
              type="text"
              name="onboard_phone"
              autoComplete="off"
              placeholder="Phone"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
            />
            <input
              type="text"
              name="onboard_city"
              autoComplete="off"
              placeholder="City"
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
            />
            <select
              name="onboard_category"
              autoComplete="off"
              value={form.business_category}
              onChange={(e) => setForm({ ...form, business_category: e.target.value })}
              className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
            >
              <option value="other">Other (Custom likhein)</option>
              <option value="hospital">Hospital</option>
              <option value="clinic">Clinic / Doctor</option>
              <option value="restaurant">Restaurant / Cafe</option>
              <option value="retail">Retail / Cloth Store</option>
              <option value="gym">Gym / Fitness</option>
              <option value="salon">Salon / Spa</option>
            </select>
            {form.business_category === 'other' && (
              <input
                type="text"
                name="custom_business_category"
                autoComplete="off"
                required
                placeholder="Apni business category likhein (e.g. Bakery, Kirana)"
                value={form.custom_business_category}
                onChange={(e) => setForm({ ...form, custom_business_category: e.target.value })}
                className="sm:col-span-2 rounded-xl border border-emerald-500/50 bg-[#070D17] px-3 py-2 text-xs text-white focus:border-emerald-400 focus:outline-none"
              />
            )}
          </div>

          <div className="space-y-2 pt-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Hub Links (Priority Order)
            </p>
            <input
              type="url"
              placeholder="1. Google Review URL (https://...)"
              value={form.google_review_url}
              onChange={(e) => setForm({ ...form, google_review_url: e.target.value })}
              className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="url"
                placeholder="2. Website URL (https://...)"
                value={form.website_url}
                onChange={(e) => setForm({ ...form, website_url: e.target.value })}
                className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                placeholder="3. WhatsApp number"
                value={form.whatsapp_number}
                onChange={(e) => setForm({ ...form, whatsapp_number: e.target.value })}
                className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                placeholder="4. UPI Payment Link (upi://pay?...)"
                value={form.upi_link}
                onChange={(e) => setForm({ ...form, upi_link: e.target.value })}
                className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
              />
              <input
                type="url"
                placeholder="5. Instagram URL"
                value={form.instagram_url}
                onChange={(e) => setForm({ ...form, instagram_url: e.target.value })}
                className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
              />
              <input
                type="url"
                placeholder="6. LinkedIn URL"
                value={form.linkedin_url}
                onChange={(e) => setForm({ ...form, linkedin_url: e.target.value })}
                className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
              />
              <input
                type="url"
                placeholder="7. YouTube URL"
                value={form.youtube_url}
                onChange={(e) => setForm({ ...form, youtube_url: e.target.value })}
                className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
              />
              <input
                type="url"
                placeholder="8. Facebook URL"
                value={form.facebook_url}
                onChange={(e) => setForm({ ...form, facebook_url: e.target.value })}
                className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
              />
              <input
                type="url"
                placeholder="9. X (Twitter) URL"
                value={form.x_url}
                onChange={(e) => setForm({ ...form, x_url: e.target.value })}
                className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
              />
            </div>
            <input
              type="url"
              placeholder="10. Google Maps URL"
              value={form.maps_url}
              onChange={(e) => setForm({ ...form, maps_url: e.target.value })}
              className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
            />
          </div>

          <button
            disabled={busy || !form.card_code}
            className="w-full rounded-xl bg-emerald-500 py-2 text-xs font-bold text-slate-950 disabled:opacity-60"
          >
            {busy
              ? 'Onboarding...'
              : isExistingOwner
              ? 'Link Shop to Existing Owner & Bind Slot'
              : 'Activate Shop & Bind Slot'}
          </button>
          <p className="text-[11px] leading-relaxed text-[#9CA3AF]">
            Merchant details are used only to activate their SmartTap hub, dual QRs, and account recovery.
          </p>
        </form>

        <form onSubmit={handleSlotRequest} autoComplete="off" className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-2">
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
              className="rounded-xl border border-[#34D399]/[0.28] bg-[#34D399]/[0.12] text-xs font-semibold text-emerald-200"
            >
              Request Slots
            </button>
          </div>
        </form>

        <section className="space-y-2">
          <h2 className="text-sm font-bold text-white">My Payout History ({myPayouts.length})</h2>
          {myPayouts.length === 0 ? (
            <EmptyState
              title="No payout entries yet"
              description="Commissions from settled shop orders will appear here automatically."
              actionLabel="Refresh Payouts"
              onAction={() => loadData()}
            />
          ) : (
            myPayouts.map((p) => (
              <div key={p.id} className="rounded-xl border border-slate-800 bg-[#0E1726] p-4 text-xs flex items-center justify-between gap-2">
                <div>
                  <p className="font-bold text-white">
                    {p.period_start} → {p.period_end} · {p.units_sold} units
                  </p>
                  <p className="text-slate-400 tabular-nums">
                    Earned: {formatInr(p.earned_commission)} · Paid: {formatInr(p.paid_amount)}
                    {p.utr_ref ? ` · UTR: ${p.utr_ref}` : ''}
                  </p>
                </div>
                <Badge variant="outline" className="border-[#34D399]/[0.28] bg-[#34D399]/[0.12] text-emerald-300">
                  {p.status}
                </Badge>
              </div>
            ))
          )}
        </section>

        <section className="space-y-2">
          <h2 className="text-sm font-bold text-white">My Onboarded Shops ({myShops.length})</h2>
          {myShops.map((shop) => {
            const isEditing = editingShopId === shop.id;
            return (
              <div key={shop.id} className="rounded-xl border border-slate-800 bg-[#0E1726] p-4 text-xs space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-white">{shop.name}</p>
                    <p className="text-slate-400">
                      Slot: {shop.card_code} · {shop.city} · Owner: {shop.username || '—'}
                      {shop.review_url_locked ? ' · Review Locked' : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => (isEditing ? setEditingShopId(null) : openEditUrls(shop))}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#070D17] px-2 py-1 text-emerald-300 hover:border-emerald-500/50"
                    >
                      {isEditing ? <X className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
                      {isEditing ? 'Cancel' : 'Edit URLs'}
                    </button>
                    <span className="inline-flex items-center gap-1 rounded-md bg-slate-800 px-2 py-1 text-emerald-300">
                      <QrCode className="h-3.5 w-3.5" /> {shop.status}
                    </span>
                  </div>
                </div>

                {isEditing && (
                  <div className="rounded-xl border border-slate-800 bg-[#070D17] p-3 space-y-2">
                    <input
                      type="url"
                      placeholder="Google Review URL (https://...)"
                      value={urlDraft.google_review_url}
                      onChange={(e) => setUrlDraft({ ...urlDraft, google_review_url: e.target.value })}
                      className="w-full rounded-lg border border-slate-700 bg-[#0E1726] px-3 py-2 text-xs text-white"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="url"
                        placeholder="Website URL"
                        value={urlDraft.website_url}
                        onChange={(e) => setUrlDraft({ ...urlDraft, website_url: e.target.value })}
                        className="rounded-lg border border-slate-700 bg-[#0E1726] px-3 py-2 text-xs text-white"
                      />
                      <input
                        type="text"
                        placeholder="WhatsApp number"
                        value={urlDraft.whatsapp_number}
                        onChange={(e) => setUrlDraft({ ...urlDraft, whatsapp_number: e.target.value })}
                        className="rounded-lg border border-slate-700 bg-[#0E1726] px-3 py-2 text-xs text-white"
                      />
                      <input
                        type="text"
                        placeholder="UPI Link"
                        value={urlDraft.upi_link}
                        onChange={(e) => setUrlDraft({ ...urlDraft, upi_link: e.target.value })}
                        className="rounded-lg border border-slate-700 bg-[#0E1726] px-3 py-2 text-xs text-white"
                      />
                      <input
                        type="url"
                        placeholder="Instagram URL"
                        value={urlDraft.instagram_url}
                        onChange={(e) => setUrlDraft({ ...urlDraft, instagram_url: e.target.value })}
                        className="rounded-lg border border-slate-700 bg-[#0E1726] px-3 py-2 text-xs text-white"
                      />
                      <input
                        type="url"
                        placeholder="LinkedIn URL"
                        value={urlDraft.linkedin_url}
                        onChange={(e) => setUrlDraft({ ...urlDraft, linkedin_url: e.target.value })}
                        className="rounded-lg border border-slate-700 bg-[#0E1726] px-3 py-2 text-xs text-white"
                      />
                      <input
                        type="url"
                        placeholder="YouTube URL"
                        value={urlDraft.youtube_url}
                        onChange={(e) => setUrlDraft({ ...urlDraft, youtube_url: e.target.value })}
                        className="rounded-lg border border-slate-700 bg-[#0E1726] px-3 py-2 text-xs text-white"
                      />
                      <input
                        type="url"
                        placeholder="Facebook URL"
                        value={urlDraft.facebook_url}
                        onChange={(e) => setUrlDraft({ ...urlDraft, facebook_url: e.target.value })}
                        className="rounded-lg border border-slate-700 bg-[#0E1726] px-3 py-2 text-xs text-white"
                      />
                      <input
                        type="url"
                        placeholder="X (Twitter) URL"
                        value={urlDraft.x_url}
                        onChange={(e) => setUrlDraft({ ...urlDraft, x_url: e.target.value })}
                        className="rounded-lg border border-slate-700 bg-[#0E1726] px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <input
                      type="url"
                      placeholder="Google Maps URL"
                      value={urlDraft.maps_url}
                      onChange={(e) => setUrlDraft({ ...urlDraft, maps_url: e.target.value })}
                      className="w-full rounded-lg border border-slate-700 bg-[#0E1726] px-3 py-2 text-xs text-white"
                    />
                    <button
                      type="button"
                      disabled={savingShopId === shop.id}
                      onClick={() => handleSaveShopUrls(shop.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-60"
                    >
                      <Save className="h-3.5 w-3.5" />
                      {savingShopId === shop.id ? 'Saving...' : 'Save URLs'}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </section>
      </div>
    </div>
  );
}