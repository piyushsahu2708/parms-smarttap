import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Bell,
  Camera,
  Check,
  Copy,
  Crown,
  ExternalLink,
  Home,
  Link2,
  LogOut,
  MapPin,
  MessageCircle,
  QrCode,
  Radio,
  Save,
  Settings,
  Sparkles,
  Star,
  TrendingUp,
  Wallet,
  Zap,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import api from '../api';
import ParmsLogoMark from '../components/ParmsLogoMark';
import DualQRCard from '../components/DualQRCard';

function resolvePath(path) {
  const base = (api?.defaults?.baseURL || '').replace(/\/+$/, '');
  if (base.endsWith('/api')) return path;
  return path.startsWith('/api/') ? path : `/api${path.startsWith('/') ? '' : '/'}${path}`;
}

export default function OwnerDashboard() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('home');
  const [shop, setShop] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedKey, setCopiedKey] = useState('');

  const [form, setForm] = useState({
    name: '',
    business_category: '',
    city: '',
    plan_tier: 'starter',
    offer_banner: '',
    google_review_url: '',
    whatsapp_number: '',
    instagram_url: '',
    facebook_url: '',
    maps_url: '',
    upi_link: '',
    show_parms_branding: true,
  });

  const authHeaders = useMemo(() => {
    const token = localStorage.getItem('parms_access_token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  }, []);

  useEffect(() => {
    let active = true;
    const loadOwnerShop = async () => {
      setLoading(true);
      setErrorMsg('');
      try {
        const res = await api.get(resolvePath('/owner/shop/'), {
          headers: authHeaders,
        });
        if (!active) return;
        const data = res.data;
        setShop(data);
        setForm({
          name: data?.name || '',
          business_category: data?.business_category || '',
          city: data?.city || '',
          plan_tier: data?.plan_tier || 'starter',
          offer_banner: data?.offer_banner || '',
          google_review_url: data?.google_review_url || '',
          whatsapp_number: data?.whatsapp_number || '',
          instagram_url: data?.instagram_url || '',
          facebook_url: data?.facebook_url || '',
          maps_url: data?.maps_url || data?.google_maps_url || '',
          upi_link: data?.upi_link || '',
          show_parms_branding: data?.show_parms_branding !== false,
        });
      } catch (err) {
        if (!active) return;
        if (err?.response?.status === 401) {
          navigate('/login', { replace: true });
          return;
        }
        setErrorMsg(err?.response?.data?.detail || 'Shop profile load nahi ho paya.');
      } finally {
        if (active) setLoading(false);
      }
    };
    loadOwnerShop();
    return () => {
      active = false;
    };
  }, [authHeaders, navigate]);

  const slotCode = (shop?.card_code || 'pt-003').toLowerCase();
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://parms-smarttap.vercel.app';
  const publicHubUrl = shop?.public_hub_url || `${origin}/s/${slotCode}`;
  const reviewUrl =
    shop?.review_redirect_url ||
    `${(api?.defaults?.baseURL || 'http://127.0.0.1:8000/api').replace(/\/$/, '')}/hub/${slotCode}/review/`;

  const hubViews = Number(shop?.hub_views_count ?? shop?.hub_views ?? 0);
  const reviewClicks = Number(shop?.review_clicks_count ?? shop?.review_clicks ?? 0);
  const conversionRate = hubViews > 0 ? Math.round((reviewClicks / hubViews) * 100) : 0;

  const handleField = (key) => (e) => {
    const val = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setForm((prev) => ({ ...prev, [key]: val }));
  };

  const handleSave = async (e) => {
    if (e) e.preventDefault();
    setSaving(true);
    setStatusMsg('');
    setErrorMsg('');
    try {
      const res = await api.patch(resolvePath('/owner/shop/'), form, {
        headers: authHeaders,
      });
      setShop(res.data);
      setStatusMsg('Changes saved & live stand updated.');
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Save karne mein error aaya.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async (text, key) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(''), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('parms_access_token');
    localStorage.removeItem('parms_refresh_token');
    navigate('/login', { replace: true });
  };

  const weeklyBars = [
    { day: 'Mon', taps: Math.max(20, hubViews * 2), clicks: Math.max(8, reviewClicks * 2) },
    { day: 'Tue', taps: 42, clicks: 19 },
    { day: 'Wed', taps: 58, clicks: 27 },
    { day: 'Thu', taps: 34, clicks: 15 },
    { day: 'Fri', taps: 76, clicks: 39 },
    { day: 'Sat', taps: 92, clicks: 48 },
    { day: 'Sun', taps: 64, clicks: 31 },
  ];
  const maxBar = Math.max(...weeklyBars.map((b) => b.taps), 1);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0B0A08] flex items-center justify-center text-[#D4A72C] text-sm tracking-wide">
        Loading Parms SmartTap Owner Studio...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0B0A08] text-[#F5EFE2] pb-24">
      <div className="mx-auto max-w-md px-4 pt-4 space-y-4">
        {/* Top Brand Bar */}
        <header className="flex items-center justify-between rounded-2xl border border-[#D4A72C]/25 bg-[#14120F]/95 px-4 py-3 backdrop-blur">
          <div className="flex items-center gap-2.5">
            <ParmsLogoMark className="h-9 w-9" />
            <div>
              <div className="text-sm font-extrabold tracking-[0.14em] text-white leading-none">
                PARMS
              </div>
              <div className="text-[10px] font-semibold tracking-[0.18em] text-[#D4A72C] mt-0.5">
                SMARTTAP
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('analytics')}
              className="relative rounded-xl border border-[#D4A72C]/25 bg-[#1B1813] p-2 text-[#D4A72C] hover:bg-[#242019]"
              aria-label="Notifications"
            >
              <Bell className="h-4 w-4" />
              <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-emerald-400" />
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-[#D4A72C]/50 bg-[#D4A72C]/15 text-xs font-bold text-[#D4A72C]"
              title="Account Settings"
            >
              {(form.name || 'P').slice(0, 1).toUpperCase()}
            </button>
          </div>
        </header>

        {/* Feedback Banners */}
        {errorMsg && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-950/50 px-3.5 py-2.5 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}
        {statusMsg && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/50 px-3.5 py-2.5 text-xs text-emerald-200">
            {statusMsg}
          </div>
        )}

        {/* TAB 1: HOME / OWNER DASHBOARD */}
        {activeTab === 'home' && (
          <div className="space-y-4">
            <section className="rounded-2xl border border-[#D4A72C]/25 bg-gradient-to-b from-[#1A1610] to-[#12100D] p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h1 className="text-xl font-bold text-white">
                    Namaste, {form.name || 'Shop Owner'}
                  </h1>
                  <p className="text-xs text-[#B9AE99] mt-0.5">
                    Slot: <span className="text-[#D4A72C] font-semibold">{slotCode}</span> ·{' '}
                    {form.city || 'Pune'}
                  </p>
                </div>
                <a
                  href={publicHubUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-xl border border-[#D4A72C]/40 bg-[#D4A72C]/10 px-2.5 py-1.5 text-[11px] font-semibold text-[#E5C158]"
                >
                  Live Hub <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-emerald-300 font-medium">
                  <Crown className="h-3 w-3" /> Online
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-[#D4A72C]/40 bg-[#D4A72C]/12 px-2.5 py-1 text-[#E5C158] font-medium capitalize">
                  <Sparkles className="h-3 w-3" /> {form.plan_tier} Tier
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTab('settings')}
                  className="inline-flex items-center gap-1 rounded-full border border-[#D4A72C]/50 bg-[#D4A72C] px-2.5 py-1 text-[#0B0A08] font-semibold"
                >
                  <Zap className="h-3 w-3" /> Upgrade to Growth
                </button>
              </div>
            </section>

            {/* Live Activity & Stand Status */}
            <section className="rounded-2xl border border-[#D4A72C]/20 bg-[#14120F] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#E5C158] flex items-center gap-1.5">
                  <TrendingUp className="h-4 w-4" /> Live Activity & Stand Status
                </h2>
                <span className="text-[11px] text-[#9D927D]">{conversionRate}% CTR</span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-[#D4A72C]/20 bg-[#1B1813] p-3">
                  <div className="text-[11px] text-[#B9AE99]">Hub Taps</div>
                  <div className="mt-1 text-2xl font-extrabold text-white">{hubViews}</div>
                  <div className="mt-1 text-[11px] text-emerald-400">Live NFC & QR</div>
                </div>
                <div className="rounded-xl border border-[#D4A72C]/20 bg-[#1B1813] p-3">
                  <div className="text-[11px] text-[#B9AE99]">Google Reviews</div>
                  <div className="mt-1 text-2xl font-extrabold text-[#E5C158]">{reviewClicks}</div>
                  <div className="mt-1 text-[11px] text-[#B9AE99]">Tracked redirects</div>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-[#D4A72C]/20 bg-[#1B1813] px-3.5 py-2.5">
                <div className="flex items-center gap-2.5">
                  <Radio className="h-4 w-4 text-emerald-400" />
                  <div>
                    <div className="text-xs font-semibold text-white">Active NTAG213 Stand</div>
                    <div className="text-[11px] text-[#9D927D]">
                      Encoded · Slot {slotCode} · 1–3 cm read range
                    </div>
                  </div>
                </div>
                <span className="rounded-lg border border-[#D4A72C]/35 bg-[#D4A72C]/10 px-2 py-1 text-[10px] font-semibold text-[#E5C158]">
                  READY
                </span>
              </div>
            </section>

            {/* Quick Actions */}
            <section className="rounded-2xl border border-[#D4A72C]/20 bg-[#14120F] p-4 space-y-2.5">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#B9AE99]">
                Quick Actions
              </h2>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setActiveTab('links')}
                  className="flex items-center gap-2 rounded-xl border border-[#D4A72C]/25 bg-[#1B1813] px-3 py-2.5 text-xs font-semibold text-white hover:border-[#D4A72C]/60"
                >
                  <Link2 className="h-4 w-4 text-[#D4A72C]" /> Edit Links
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('qr')}
                  className="flex items-center gap-2 rounded-xl border border-[#D4A72C]/25 bg-[#1B1813] px-3 py-2.5 text-xs font-semibold text-white hover:border-[#D4A72C]/60"
                >
                  <QrCode className="h-4 w-4 text-[#D4A72C]" /> View QR Kit
                </button>
                <a
                  href={publicHubUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-2 rounded-xl border border-[#D4A72C]/25 bg-[#1B1813] px-3 py-2.5 text-xs font-semibold text-white hover:border-[#D4A72C]/60"
                >
                  <ExternalLink className="h-4 w-4 text-emerald-400" /> Test Tag
                </a>
                <button
                  type="button"
                  onClick={() => setActiveTab('analytics')}
                  className="flex items-center gap-2 rounded-xl border border-[#D4A72C]/25 bg-[#1B1813] px-3 py-2.5 text-xs font-semibold text-white hover:border-[#D4A72C]/60"
                >
                  <BarChart3 className="h-4 w-4 text-[#D4A72C]" /> Analytics
                </button>
              </div>
            </section>
          </div>
        )}

        {/* TAB 2: DUAL-QR STUDIO */}
        {activeTab === 'qr' && (
          <div className="space-y-4">
            <section className="rounded-2xl border border-[#D4A72C]/25 bg-[#14120F] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h1 className="text-lg font-bold text-white">Your SmartTap QR Print Kit</h1>
                  <p className="text-xs text-[#B9AE99]">Slot: {slotCode} · Dual-QR Table Stand</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(publicHubUrl, 'hub')}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#D4A72C]/40 bg-[#D4A72C]/15 px-3 py-1.5 text-xs font-semibold text-[#E5C158]"
                >
                  {copiedKey === 'hub' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedKey === 'hub' ? 'Copied' : 'Copy Hub'}
                </button>
              </div>

              <DualQRCard
                shopName={form.name || 'Parms Merchant'}
                slotCode={slotCode}
                hubUrl={publicHubUrl}
                reviewUrl={reviewUrl}
              />
            </section>
          </div>
        )}

        {/* TAB 3: LINK MANAGER */}
        {activeTab === 'links' && (
          <form
            onSubmit={handleSave}
            className="rounded-2xl border border-[#D4A72C]/25 bg-[#14120F] p-4 space-y-3.5"
          >
            <div>
              <h1 className="text-lg font-bold text-white">Instant Link Management</h1>
              <p className="text-xs text-[#B9AE99]">Updates live on your stand immediately.</p>
            </div>

            <label className="block space-y-1">
              <span className="flex items-center gap-1.5 text-xs font-medium text-[#E5C158]">
                <Star className="h-3.5 w-3.5" /> Google Review URL
              </span>
              <input
                type="url"
                value={form.google_review_url}
                onChange={handleField('google_review_url')}
                placeholder="https://g.page/r/..."
                className="w-full rounded-xl border border-[#D4A72C]/25 bg-[#0B0A08] px-3 py-2.5 text-sm text-white focus:border-[#D4A72C] focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="flex items-center gap-1.5 text-xs font-medium text-emerald-400">
                <MessageCircle className="h-3.5 w-3.5" /> WhatsApp Business Number
              </span>
              <input
                type="text"
                value={form.whatsapp_number}
                onChange={handleField('whatsapp_number')}
                placeholder="919876543210"
                className="w-full rounded-xl border border-[#D4A72C]/25 bg-[#0B0A08] px-3 py-2.5 text-sm text-white focus:border-[#D4A72C] focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="flex items-center gap-1.5 text-xs font-medium text-pink-400">
                <Camera className="h-3.5 w-3.5" /> Instagram Profile
              </span>
              <input
                type="url"
                value={form.instagram_url}
                onChange={handleField('instagram_url')}
                placeholder="https://instagram.com/yourshop"
                className="w-full rounded-xl border border-[#D4A72C]/25 bg-[#0B0A08] px-3 py-2.5 text-sm text-white focus:border-[#D4A72C] focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="flex items-center gap-1.5 text-xs font-medium text-rose-400">
                <MapPin className="h-3.5 w-3.5" /> Google Maps Location
              </span>
              <input
                type="url"
                value={form.maps_url}
                onChange={handleField('maps_url')}
                placeholder="https://maps.app.goo.gl/..."
                className="w-full rounded-xl border border-[#D4A72C]/25 bg-[#0B0A08] px-3 py-2.5 text-sm text-white focus:border-[#D4A72C] focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="flex items-center gap-1.5 text-xs font-medium text-sky-400">
                <Wallet className="h-3.5 w-3.5" /> UPI Payment Link
              </span>
              <input
                type="text"
                value={form.upi_link}
                onChange={handleField('upi_link')}
                placeholder="upi://pay?pa=shop@okaxis&pn=Shop"
                className="w-full rounded-xl border border-[#D4A72C]/25 bg-[#0B0A08] px-3 py-2.5 text-sm text-white focus:border-[#D4A72C] focus:outline-none"
              />
            </label>

            <button
              type="submit"
              disabled={saving}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#D4A72C] to-[#B8891B] py-3 text-sm font-bold text-[#0B0A08] shadow-lg shadow-[#D4A72C]/20 disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving...' : 'Save Changes & Update Stand'}
            </button>
          </form>
        )}

        {/* TAB 4: ANALYTICS & INSIGHTS */}
        {activeTab === 'analytics' && (
          <div className="space-y-4">
            <section className="rounded-2xl border border-[#D4A72C]/25 bg-[#14120F] p-4 space-y-4">
              <div>
                <h1 className="text-lg font-bold text-white">Insights & Engagement</h1>
                <p className="text-xs text-[#B9AE99]">Real-time hub taps & review redirects</p>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-xl border border-[#D4A72C]/20 bg-[#1B1813] p-3 text-center">
                  <div className="text-[10px] text-[#B9AE99]">Taps</div>
                  <div className="mt-1 text-lg font-extrabold text-white">{hubViews}</div>
                </div>
                <div className="rounded-xl border border-[#D4A72C]/20 bg-[#1B1813] p-3 text-center">
                  <div className="text-[10px] text-[#B9AE99]">Reviews</div>
                  <div className="mt-1 text-lg font-extrabold text-[#E5C158]">{reviewClicks}</div>
                </div>
                <div className="rounded-xl border border-[#D4A72C]/20 bg-[#1B1813] p-3 text-center">
                  <div className="text-[10px] text-[#B9AE99]">CTR</div>
                  <div className="mt-1 text-lg font-extrabold text-emerald-400">
                    {conversionRate}%
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-[#D4A72C]/20 bg-[#1B1813] p-3.5">
                <div className="mb-3 flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">Weekly Activity</span>
                  <span className="text-[#D4A72C]">Slot {slotCode}</span>
                </div>
                <div className="flex h-36 items-end justify-between gap-2 pt-2">
                  {weeklyBars.map((b) => (
                    <div key={b.day} className="flex flex-1 flex-col items-center gap-1.5">
                      <div className="flex w-full items-end justify-center gap-1 h-28">
                        <div
                          style={{ height: `${Math.max(12, (b.taps / maxBar) * 100)}%` }}
                          className="w-2.5 rounded-t bg-[#D4A72C]"
                        />
                        <div
                          style={{ height: `${Math.max(8, (b.clicks / maxBar) * 100)}%` }}
                          className="w-2 rounded-t bg-[#0F4C9C]"
                        />
                      </div>
                      <span className="text-[10px] text-[#9D927D]">{b.day}</span>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </div>
        )}

        {/* TAB 5: SETTINGS & PLAN */}
        {activeTab === 'settings' && (
          <form
            onSubmit={handleSave}
            className="rounded-2xl border border-[#D4A72C]/25 bg-[#14120F] p-4 space-y-3.5"
          >
            <h1 className="text-lg font-bold text-white">Shop & Plan Settings</h1>

            <label className="block space-y-1">
              <span className="text-xs text-[#B9AE99]">Shop Name</span>
              <input
                type="text"
                value={form.name}
                onChange={handleField('name')}
                className="w-full rounded-xl border border-[#D4A72C]/25 bg-[#0B0A08] px-3 py-2.5 text-sm text-white"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs text-[#B9AE99]">Category</span>
                <input
                  type="text"
                  value={form.business_category}
                  onChange={handleField('business_category')}
                  className="w-full rounded-xl border border-[#D4A72C]/25 bg-[#0B0A08] px-3 py-2.5 text-sm text-white"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-[#B9AE99]">City</span>
                <input
                  type="text"
                  value={form.city}
                  onChange={handleField('city')}
                  className="w-full rounded-xl border border-[#D4A72C]/25 bg-[#0B0A08] px-3 py-2.5 text-sm text-white"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-xs text-[#B9AE99]">Plan Tier</span>
              <select
                value={form.plan_tier}
                onChange={handleField('plan_tier')}
                className="w-full rounded-xl border border-[#D4A72C]/25 bg-[#0B0A08] px-3 py-2.5 text-sm text-white"
              >
                <option value="starter">Starter (₹2,000 one-time)</option>
                <option value="growth">Growth (₹499–₹799/mo)</option>
              </select>
            </label>

            {form.plan_tier === 'growth' && (
              <label className="block space-y-1">
                <span className="text-xs text-[#E5C158]">Offer Banner</span>
                <input
                  type="text"
                  value={form.offer_banner}
                  onChange={handleField('offer_banner')}
                  placeholder="10% off on your next visit with Google Review"
                  className="w-full rounded-xl border border-[#D4A72C]/25 bg-[#0B0A08] px-3 py-2.5 text-sm text-white"
                />
              </label>
            )}

            <label className="flex items-center justify-between rounded-xl border border-[#D4A72C]/20 bg-[#1B1813] px-3.5 py-2.5 text-xs text-white">
              <span>Show Parms Group Company branding on hub</span>
              <input
                type="checkbox"
                checked={form.show_parms_branding}
                onChange={handleField('show_parms_branding')}
                className="h-4 w-4 accent-[#D4A72C]"
              />
            </label>

            <button
              type="submit"
              disabled={saving}
              className="w-full rounded-xl bg-[#D4A72C] py-2.5 text-sm font-bold text-[#0B0A08] disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Settings'}
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-500/35 bg-rose-950/30 py-2.5 text-xs font-semibold text-rose-300"
            >
              <LogOut className="h-4 w-4" /> Sign Out
            </button>
          </form>
        )}
      </div>

      {/* Bottom Luxury Navigation Bar */}
      <nav className="fixed bottom-0 inset-x-0 z-40 border-t border-[#D4A72C]/25 bg-[#0E0C0A]/95 backdrop-blur">
        <div className="mx-auto grid max-w-md grid-cols-5 px-1 py-1.5">
          {[
            { id: 'home', label: 'Home', Icon: Home },
            { id: 'qr', label: 'QR Kits', Icon: QrCode },
            { id: 'links', label: 'Links', Icon: Link2 },
            { id: 'analytics', label: 'Analytics', Icon: BarChart3 },
            { id: 'settings', label: 'Settings', Icon: Settings },
          ].map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`flex flex-col items-center justify-center rounded-xl py-1.5 text-[10px] font-semibold transition ${
                  active ? 'text-[#E5C158] bg-[#D4A72C]/12' : 'text-[#9D927D] hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 mb-0.5" />
                {label}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}