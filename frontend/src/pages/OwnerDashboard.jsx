import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Bell,
  Camera,
  Check,
  Copy,
  Crown,
  Download,
  ExternalLink,
  Home,
  Link2,
  LogOut,
  MapPin,
  MessageCircle,
  Nfc,
  QrCode,
  Radio,
  Save,
  Settings,
  ShieldCheck,
  Sparkles,
  Star,
  TrendingUp,
  Wallet,
  Zap,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import api from '../api';
import ParmsLogoMark from '../components/ParmsLogoMark';
import DualQRCard from '../components/DualQRCard';

function resolvePath(path) {
  const base = (api?.defaults?.baseURL || '').replace(/\/+$/, '');
  if (base.endsWith('/api')) return path;
  return path.startsWith('/api/') ? path : `/api${path.startsWith('/') ? '' : '/'}${path}`;
}

function decodeJwtPayload(token) {
  try {
    const payloadPart = token?.split('.')[1];
    if (!payloadPart) return null;
    const normalized = payloadPart.replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(normalized));
  } catch {
    return null;
  }
}

function hasAdminClaims(token) {
  const payload = decodeJwtPayload(token);
  return Boolean(payload?.is_staff || payload?.is_superuser || payload?.role === 'admin');
}

export default function OwnerDashboard() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('home');
  const [shop, setShop] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [writingNfc, setWritingNfc] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [isAdminUser, setIsAdminUser] = useState(false);
  const [copiedKey, setCopiedKey] = useState('');

  const [form, setForm] = useState({
    name: '',
    username: '',
    account_email: '',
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

  const syncShopState = (data) => {
    setShop(data);
    setForm({
      name: data?.name || '',
      username: data?.username || '',
      account_email: data?.account_email || '',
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
  };

  useEffect(() => {
    let active = true;
    const token = localStorage.getItem('parms_access_token');

    if (!token) {
      navigate('/login', { replace: true });
      return () => {
        active = false;
      };
    }

    const loadOwnerShop = async () => {
      setLoading(true);
      setErrorMsg('');

      if (hasAdminClaims(token)) {
        try {
          await api.get(resolvePath('/admin/shops/'), { headers: authHeaders });
          if (active) {
            navigate('/admin', { replace: true });
          }
          return;
        } catch (adminErr) {
          if (adminErr?.response?.status !== 403 && active) {
            setIsAdminUser(true);
          }
        }
      }

      try {
        const res = await api.get(resolvePath('/owner/shop/'), {
          headers: authHeaders,
        });
        if (!active) return;
        syncShopState(res.data);
      } catch (err) {
        if (!active) return;
        const status = err?.response?.status;
        if (status === 401) {
          localStorage.removeItem('parms_access_token');
          localStorage.removeItem('parms_refresh_token');
          navigate('/login', { replace: true });
          return;
        }

        try {
          await api.get(resolvePath('/admin/shops/'), { headers: authHeaders });
          if (active) {
            navigate('/admin', { replace: true });
          }
          return;
        } catch (adminErr) {
          if (adminErr?.response?.status !== 403 && active) {
            setIsAdminUser(true);
          }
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
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://parms-smarttap.vercel.app';
  const publicHubUrl = shop?.public_hub_url || `${origin}/s/${slotCode}`;
  const reviewUrl =
    shop?.review_redirect_url ||
    `${(api?.defaults?.baseURL || 'http://127.0.0.1:8000/api').replace(/\/$/, '')}/hub/${slotCode}/review/`;
  const hubQrImageUrl = `https://api.qrserver.com/v1/create-qr-code/?size=320x320&margin=12&data=${encodeURIComponent(
    publicHubUrl
  )}`;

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
      const payload = {
        ...form,
        account_email: (form.account_email || '').trim(),
      };
      const res = await api.patch(resolvePath('/owner/shop/'), payload, {
        headers: authHeaders,
      });
      syncShopState(res.data);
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

  const handleWriteNfc = async () => {
    setErrorMsg('');
    setStatusMsg('');
    if (typeof window === 'undefined' || !('NDEFReader' in window)) {
      setErrorMsg(
        `Is browser mein Web NFC write supported nahi hai. NFC Tools se yeh URL write karo: ${publicHubUrl}`
      );
      return;
    }
    try {
      setWritingNfc(true);
      const writer = new window.NDEFReader();
      await writer.write({
        records: [{ recordType: 'url', data: publicHubUrl }],
      });
      setStatusMsg(`NTAG213 tag written with ${publicHubUrl}`);
    } catch (err) {
      setErrorMsg(err?.message || 'NFC write cancel ya fail ho gaya. Tag ko phone ke paas rakho.');
    } finally {
      setWritingNfc(false);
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
      <div className="min-h-screen bg-[#070D17] flex items-center justify-center text-emerald-300 text-sm tracking-wide">
        Loading Parms SmartTap Owner Studio...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#070D17] text-slate-100 pb-24">
      <div className="mx-auto max-w-md px-4 pt-4 space-y-4">
        {/* Top Brand Bar */}
        <header className="flex items-center justify-between rounded-2xl border border-slate-800/90 bg-[#0D1624]/95 px-4 py-3 backdrop-blur">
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
              className="relative rounded-xl border border-slate-700/80 bg-[#121E30] p-2 text-emerald-300 hover:bg-[#18283F]"
              aria-label="Notifications"
            >
              <Bell className="h-4 w-4" />
              <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-emerald-400" />
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-emerald-400/50 bg-[#13253B] text-xs font-bold text-emerald-300"
              title="Account Settings"
            >
              {(form.name || 'P').slice(0, 1).toUpperCase()}
            </button>
          </div>
        </header>

        {/* Feedback Banners */}
        {errorMsg && (
          <div className="space-y-2.5 rounded-xl border border-rose-500/40 bg-rose-950/50 px-3.5 py-3 text-xs text-rose-200">
            <p>{errorMsg}</p>
            {isAdminUser && (
              <div className="flex items-center gap-2">
                <Link
                  to="/admin"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#D4A72C] px-3 py-1.5 font-semibold text-[#040b16]"
                >
                  <ShieldCheck className="h-3.5 w-3.5" /> Open Admin Console
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="rounded-lg border border-slate-600 px-3 py-1.5 text-slate-200"
                >
                  Sign Out
                </button>
              </div>
            )}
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
            <section className="rounded-2xl border border-slate-800/90 bg-gradient-to-br from-[#122033] via-[#0E1726] to-[#0A111D] p-4 shadow-xl">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h1 className="text-xl font-bold text-white">
                    Namaste, {form.name || 'Shop Owner'}
                  </h1>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Slot: <span className="text-emerald-300 font-semibold">{slotCode}</span> ·{' '}
                    {form.city || 'Pune'}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Signed in as{' '}
                    <span className="text-slate-200 font-medium">{form.username || '—'}</span> ·{' '}
                    <span className={form.account_email ? 'text-emerald-300' : 'text-amber-300'}>
                      {form.account_email || 'No recovery email set'}
                    </span>
                  </p>
                </div>
                <a
                  href={publicHubUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-300"
                >
                  Live Hub <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-emerald-300 font-medium">
                  <Crown className="h-3 w-3" /> Online
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-[#121E30] px-2.5 py-1 text-teal-200 font-medium capitalize">
                  <Sparkles className="h-3 w-3" /> {form.plan_tier} Tier
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTab('settings')}
                  className="inline-flex items-center gap-1 rounded-full border border-[#D4A72C]/50 bg-[#D4A72C] px-2.5 py-1 text-slate-950 font-semibold"
                >
                  <Zap className="h-3 w-3" /> Upgrade to Growth
                </button>
              </div>
            </section>

            <section className="rounded-2xl border border-slate-800/90 bg-[#0E1726] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-emerald-300 flex items-center gap-1.5">
                  <TrendingUp className="h-4 w-4" /> Live Activity & Stand Status
                </h2>
                <span className="text-[11px] text-slate-400">{conversionRate}% CTR</span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-800 bg-[#121E30] p-3">
                  <div className="text-[11px] text-slate-400">Hub Taps</div>
                  <div className="mt-1 text-2xl font-extrabold text-white">{hubViews}</div>
                  <div className="mt-1 text-[11px] text-emerald-400">Live NFC & QR</div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-[#121E30] p-3">
                  <div className="text-[11px] text-slate-400">Google Reviews</div>
                  <div className="mt-1 text-2xl font-extrabold text-[#F2D16B]">{reviewClicks}</div>
                  <div className="mt-1 text-[11px] text-slate-400">Tracked redirects</div>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-teal-500/25 bg-gradient-to-r from-[#0F2433] to-[#121E30] px-3.5 py-2.5">
                <div className="flex items-center gap-2.5">
                  <Radio className="h-4 w-4 text-emerald-400" />
                  <div>
                    <div className="text-xs font-semibold text-white">Active NTAG213 Stand</div>
                    <div className="text-[11px] text-slate-400">
                      Encoded · Slot {slotCode} · 1–3 cm read range
                    </div>
                  </div>
                </div>
                <span className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2 py-1 text-[10px] font-semibold text-emerald-300">
                  READY
                </span>
              </div>
            </section>

            <section className="rounded-2xl border border-slate-800/90 bg-[#0E1726] p-4 space-y-2.5">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Quick Actions
              </h2>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setActiveTab('links')}
                  className="flex items-center gap-2 rounded-xl border border-slate-800 bg-[#121E30] px-3 py-2.5 text-xs font-semibold text-white hover:border-emerald-400/50"
                >
                  <Link2 className="h-4 w-4 text-emerald-400" /> Edit Links
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('qr')}
                  className="flex items-center gap-2 rounded-xl border border-slate-800 bg-[#121E30] px-3 py-2.5 text-xs font-semibold text-white hover:border-emerald-400/50"
                >
                  <QrCode className="h-4 w-4 text-teal-300" /> View QR Kit
                </button>
                <a
                  href={publicHubUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-2 rounded-xl border border-slate-800 bg-[#121E30] px-3 py-2.5 text-xs font-semibold text-white hover:border-emerald-400/50"
                >
                  <ExternalLink className="h-4 w-4 text-emerald-400" /> Test Tag
                </a>
                <button
                  type="button"
                  onClick={() => setActiveTab('analytics')}
                  className="flex items-center gap-2 rounded-xl border border-slate-800 bg-[#121E30] px-3 py-2.5 text-xs font-semibold text-white hover:border-emerald-400/50"
                >
                  <BarChart3 className="h-4 w-4 text-[#F2D16B]" /> Analytics
                </button>
              </div>
            </section>
          </div>
        )}

        {/* TAB 2: DUAL-QR STUDIO + 3RD NFC WRITE PREP */}
        {activeTab === 'qr' && (
          <div className="space-y-4">
            <section className="rounded-2xl border border-slate-800/90 bg-[#0E1726] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h1 className="text-lg font-bold text-white">Your SmartTap QR Print Kit</h1>
                  <p className="text-xs text-slate-400">Slot: {slotCode} · Dual-QR Table Stand</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(publicHubUrl, 'hub')}
                  className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300"
                >
                  {copiedKey === 'hub' ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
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

            {/* 3rd Card: QR Code & NFC Write Prep */}
            <section className="rounded-2xl border border-teal-500/30 bg-[#0E1726] p-4 space-y-3.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-bold text-white">
                    <Nfc className="h-4 w-4 text-teal-300" /> QR Code & NFC Write Prep
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {form.name || 'Shop'} · Slot {slotCode}
                  </p>
                </div>
                <span className="rounded-full border border-teal-400/35 bg-teal-500/15 px-2.5 py-1 text-[11px] font-semibold text-teal-200">
                  NTAG213 Ready
                </span>
              </div>

              <div className="flex flex-col items-center rounded-2xl bg-white p-4">
                <img
                  src={hubQrImageUrl}
                  alt={`Hub QR for ${slotCode}`}
                  className="h-48 w-48 object-contain"
                />
              </div>

              <div className="rounded-xl border border-slate-800 bg-[#070D17] px-3 py-2 text-xs text-slate-300 break-all">
                {publicHubUrl}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleCopy(publicHubUrl, 'nfc_hub')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-[#121E30] py-2.5 text-xs font-semibold text-white hover:border-emerald-400/50"
                >
                  {copiedKey === 'nfc_hub' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedKey === 'nfc_hub' ? 'Copied URL' : 'Copy Hub URL'}
                </button>

                <a
                  href={hubQrImageUrl}
                  download={`parms-${slotCode}-hub-qr.png`}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-[#121E30] py-2.5 text-xs font-semibold text-white hover:border-emerald-400/50"
                >
                  <Download className="h-3.5 w-3.5 text-emerald-400" /> Download QR
                </a>
              </div>

              <button
                type="button"
                onClick={handleWriteNfc}
                disabled={writingNfc}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-teal-400/40 bg-teal-500/15 py-2.5 text-xs font-bold text-teal-200 hover:bg-teal-500/25 disabled:opacity-60"
              >
                <Nfc className="h-4 w-4" />
                {writingNfc ? 'Hold NTAG213 Tag Near Phone...' : 'Write URL to NFC Tag'}
              </button>
            </section>
          </div>
        )}

        {/* TAB 3: LINK MANAGER */}
        {activeTab === 'links' && (
          <form
            onSubmit={handleSave}
            className="rounded-2xl border border-slate-800/90 bg-[#0E1726] p-4 space-y-3.5"
          >
            <div>
              <h1 className="text-lg font-bold text-white">Instant Link Management</h1>
              <p className="text-xs text-slate-400">Updates live on your stand immediately.</p>
            </div>

            <label className="block space-y-1">
              <span className="flex items-center gap-1.5 text-xs font-medium text-[#F2D16B]">
                <Star className="h-3.5 w-3.5" /> Google Review URL
              </span>
              <input
                type="url"
                value={form.google_review_url}
                onChange={handleField('google_review_url')}
                placeholder="https://g.page/r/..."
                className="w-full rounded-xl border border-slate-700/80 bg-[#070D17] px-3 py-2.5 text-sm text-white focus:border-emerald-400 focus:outline-none"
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
                className="w-full rounded-xl border border-slate-700/80 bg-[#070D17] px-3 py-2.5 text-sm text-white focus:border-emerald-400 focus:outline-none"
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
                className="w-full rounded-xl border border-slate-700/80 bg-[#070D17] px-3 py-2.5 text-sm text-white focus:border-emerald-400 focus:outline-none"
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
                className="w-full rounded-xl border border-slate-700/80 bg-[#070D17] px-3 py-2.5 text-sm text-white focus:border-emerald-400 focus:outline-none"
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
                className="w-full rounded-xl border border-slate-700/80 bg-[#070D17] px-3 py-2.5 text-sm text-white focus:border-emerald-400 focus:outline-none"
              />
            </label>

            <button
              type="submit"
              disabled={saving}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-emerald-500/20 disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving...' : 'Save Changes & Update Stand'}
            </button>
          </form>
        )}

        {/* TAB 4: ANALYTICS & INSIGHTS */}
        {activeTab === 'analytics' && (
          <div className="space-y-4">
            <section className="rounded-2xl border border-slate-800/90 bg-[#0E1726] p-4 space-y-4">
              <div>
                <h1 className="text-lg font-bold text-white">Insights & Engagement</h1>
                <p className="text-xs text-slate-400">Real-time hub taps & review redirects</p>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-xl border border-slate-800 bg-[#121E30] p-3 text-center">
                  <div className="text-[10px] text-slate-400">Taps</div>
                  <div className="mt-1 text-lg font-extrabold text-white">{hubViews}</div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-[#121E30] p-3 text-center">
                  <div className="text-[10px] text-slate-400">Reviews</div>
                  <div className="mt-1 text-lg font-extrabold text-[#F2D16B]">{reviewClicks}</div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-[#121E30] p-3 text-center">
                  <div className="text-[10px] text-slate-400">CTR</div>
                  <div className="mt-1 text-lg font-extrabold text-emerald-400">
                    {conversionRate}%
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-[#121E30] p-3.5">
                <div className="mb-3 flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">Weekly Activity</span>
                  <span className="text-emerald-300">Slot {slotCode}</span>
                </div>
                <div className="flex h-36 items-end justify-between gap-2 pt-2">
                  {weeklyBars.map((b) => (
                    <div key={b.day} className="flex flex-1 flex-col items-center gap-1.5">
                      <div className="flex w-full items-end justify-center gap-1 h-28">
                        <div
                          style={{ height: `${Math.max(12, (b.taps / maxBar) * 100)}%` }}
                          className="w-2.5 rounded-t bg-emerald-400"
                        />
                        <div
                          style={{ height: `${Math.max(8, (b.clicks / maxBar) * 100)}%` }}
                          className="w-2 rounded-t bg-[#0F4C9C]"
                        />
                      </div>
                      <span className="text-[10px] text-slate-400">{b.day}</span>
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
            className="rounded-2xl border border-slate-800/90 bg-[#0E1726] p-4 space-y-3.5"
          >
            <h1 className="text-lg font-bold text-white">Shop & Plan Settings</h1>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs text-slate-400">Login Username</span>
                <input
                  type="text"
                  value={form.username}
                  disabled
                  className="w-full rounded-xl border border-slate-800 bg-[#070D17]/70 px-3 py-2.5 text-sm text-slate-400"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-slate-400">Recovery Email</span>
                <input
                  type="email"
                  value={form.account_email}
                  onChange={handleField('account_email')}
                  placeholder="owner@shop.com"
                  className="w-full rounded-xl border border-slate-700/80 bg-[#070D17] px-3 py-2.5 text-sm text-white focus:border-emerald-400 focus:outline-none"
                />
              </label>
            </div>
            <p className="text-[11px] text-slate-400 -mt-1.5">
              Forgot Password reset link isi email par bheja jayega.
            </p>

            <label className="block space-y-1">
              <span className="text-xs text-slate-400">Shop Name</span>
              <input
                type="text"
                value={form.name}
                onChange={handleField('name')}
                className="w-full rounded-xl border border-slate-700/80 bg-[#070D17] px-3 py-2.5 text-sm text-white"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs text-slate-400">Category</span>
                <input
                  type="text"
                  value={form.business_category}
                  onChange={handleField('business_category')}
                  className="w-full rounded-xl border border-slate-700/80 bg-[#070D17] px-3 py-2.5 text-sm text-white"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-slate-400">City</span>
                <input
                  type="text"
                  value={form.city}
                  onChange={handleField('city')}
                  className="w-full rounded-xl border border-slate-700/80 bg-[#070D17] px-3 py-2.5 text-sm text-white"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-xs text-slate-400">Plan Tier</span>
              <select
                value={form.plan_tier}
                onChange={handleField('plan_tier')}
                className="w-full rounded-xl border border-slate-700/80 bg-[#070D17] px-3 py-2.5 text-sm text-white"
              >
                <option value="starter">Starter (₹2,000 one-time)</option>
                <option value="growth">Growth (₹499–₹799/mo)</option>
              </select>
            </label>

            {form.plan_tier === 'growth' && (
              <label className="block space-y-1">
                <span className="text-xs text-emerald-300">Offer Banner</span>
                <input
                  type="text"
                  value={form.offer_banner}
                  onChange={handleField('offer_banner')}
                  placeholder="10% off on your next visit with Google Review"
                  className="w-full rounded-xl border border-slate-700/80 bg-[#070D17] px-3 py-2.5 text-sm text-white"
                />
              </label>
            )}

            <label className="flex items-center justify-between rounded-xl border border-slate-800 bg-[#121E30] px-3.5 py-2.5 text-xs text-slate-200">
              <span>Show Parms Group Company branding on hub</span>
              <input
                type="checkbox"
                checked={form.show_parms_branding}
                onChange={handleField('show_parms_branding')}
                className="h-4 w-4 accent-emerald-400"
              />
            </label>

            <button
              type="submit"
              disabled={saving}
              className="w-full rounded-xl bg-emerald-500 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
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

      {/* Bottom Navigation Bar */}
      <nav className="fixed bottom-0 inset-x-0 z-40 border-t border-slate-800/90 bg-[#0A111D]/95 backdrop-blur">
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
                  active
                    ? 'text-emerald-300 bg-emerald-500/12'
                    : 'text-slate-400 hover:text-white'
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