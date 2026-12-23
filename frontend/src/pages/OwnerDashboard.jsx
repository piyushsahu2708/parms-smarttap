import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  LogOut,
  Nfc,
  QrCode,
  Save,
  Sparkles,
} from 'lucide-react';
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
  const [shop, setShop] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [writingNfc, setWritingNfc] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [copied, setCopied] = useState(false);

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
        const res = await api.get(resolvePath('/owner/shop/'), { headers: authHeaders });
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

  const handleField = (key) => (e) => {
    const val = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setForm((prev) => ({ ...prev, [key]: val }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setStatusMsg('');
    setErrorMsg('');
    try {
      const res = await api.patch(resolvePath('/owner/shop/'), form, { headers: authHeaders });
      setShop(res.data);
      setStatusMsg('Changes saved & live stand updated.');
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Save karne mein error aaya.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyHub = async () => {
    try {
      await navigator.clipboard.writeText(publicHubUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleWriteNfc = async () => {
    setErrorMsg('');
    setStatusMsg('');
    if (typeof window === 'undefined' || !('NDEFReader' in window)) {
      setErrorMsg(
        'Is browser mein direct Web NFC write supported nahi hai. NFC Tools app se yeh URL write karo: ' +
          publicHubUrl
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

  if (loading) {
    return (
      <div className="min-h-screen bg-[#070D17] flex items-center justify-center text-emerald-300 text-sm">
        Loading Parms SmartTap...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#070D17] text-slate-100 p-4 pb-12">
      <div className="mx-auto max-w-md space-y-4">
        {/* Header */}
        <header className="flex items-center justify-between rounded-2xl border border-slate-800/90 bg-[#0E1726] px-4 py-3">
          <div className="flex items-center gap-2.5">
            <ParmsLogoMark className="h-9 w-9" />
            <div>
              <div className="text-sm font-extrabold tracking-[0.14em] text-white leading-none">
                PARMS
              </div>
              <div className="text-[10px] font-semibold tracking-[0.18em] text-[#D4A72C] mt-0.5">
                SMARTTAP OWNER
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-[#121E30] px-3 py-1.5 text-xs text-slate-200 hover:border-rose-400/50"
          >
            <LogOut className="h-3.5 w-3.5" /> Logout
          </button>
        </header>

        {/* Stats Strip */}
        <section className="grid grid-cols-3 gap-2.5">
          <div className="rounded-2xl border border-slate-800/90 bg-[#0E1726] p-3">
            <div className="text-[11px] text-slate-400">Slot</div>
            <div className="mt-1 text-base font-bold text-emerald-300">{slotCode}</div>
          </div>
          <div className="rounded-2xl border border-slate-800/90 bg-[#0E1726] p-3">
            <div className="text-[11px] text-slate-400">Hub Views</div>
            <div className="mt-1 text-base font-bold text-white">{hubViews}</div>
          </div>
          <div className="rounded-2xl border border-slate-800/90 bg-[#0E1726] p-3">
            <div className="text-[11px] text-slate-400">Review Clicks</div>
            <div className="mt-1 text-base font-bold text-[#F2D16B]">{reviewClicks}</div>
          </div>
        </section>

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

        {/* 1. Shop Details & Links Form */}
        <form
          onSubmit={handleSave}
          className="rounded-2xl border border-slate-800/90 bg-[#0E1726] p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h1 className="text-base font-bold text-white">Shop Links & Profile</h1>
            <a
              href={publicHubUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-emerald-300 hover:underline"
            >
              Open Hub <ExternalLink className="h-3 w-3" />
            </a>
          </div>

          <input
            type="text"
            value={form.name}
            onChange={handleField('name')}
            placeholder="Shop Name"
            className="w-full rounded-xl border border-slate-700/80 bg-[#070D17] px-3 py-2.5 text-sm text-white"
          />

          <div className="grid grid-cols-2 gap-2.5">
            <input
              type="text"
              value={form.business_category}
              onChange={handleField('business_category')}
              placeholder="Category"
              className="w-full rounded-xl border border-slate-700/80 bg-[#070D17] px-3 py-2.5 text-sm text-white"
            />
            <input
              type="text"
              value={form.city}
              onChange={handleField('city')}
              placeholder="City"
              className="w-full rounded-xl border border-slate-700/80 bg-[#070D17] px-3 py-2.5 text-sm text-white"
            />
          </div>

          <label className="block space-y-1">
            <span className="text-xs text-slate-300">Google Review URL</span>
            <input
              type="url"
              value={form.google_review_url}
              onChange={handleField('google_review_url')}
              placeholder="Google Review URL"
              className="w-full rounded-xl border border-slate-700/80 bg-[#070D17] px-3 py-2.5 text-sm text-white"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs text-slate-300">WhatsApp Number</span>
            <input
              type="text"
              value={form.whatsapp_number}
              onChange={handleField('whatsapp_number')}
              placeholder="WhatsApp Number"
              className="w-full rounded-xl border border-slate-700/80 bg-[#070D17] px-3 py-2.5 text-sm text-white"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs text-slate-300">Instagram URL</span>
            <input
              type="url"
              value={form.instagram_url}
              onChange={handleField('instagram_url')}
              placeholder="Instagram URL"
              className="w-full rounded-xl border border-slate-700/80 bg-[#070D17] px-3 py-2.5 text-sm text-white"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs text-slate-300">Facebook URL</span>
            <input
              type="url"
              value={form.facebook_url}
              onChange={handleField('facebook_url')}
              placeholder="Facebook URL"
              className="w-full rounded-xl border border-slate-700/80 bg-[#070D17] px-3 py-2.5 text-sm text-white"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs text-slate-300">Google Maps URL</span>
            <input
              type="url"
              value={form.maps_url}
              onChange={handleField('maps_url')}
              placeholder="Google Maps URL"
              className="w-full rounded-xl border border-slate-700/80 bg-[#070D17] px-3 py-2.5 text-sm text-white"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs text-slate-300">UPI Payment Link</span>
            <input
              type="text"
              value={form.upi_link}
              onChange={handleField('upi_link')}
              placeholder="UPI Payment Link"
              className="w-full rounded-xl border border-slate-700/80 bg-[#070D17] px-3 py-2.5 text-sm text-white"
            />
          </label>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300">Growth Offer Banner</span>
              <span className="inline-flex items-center gap-1 text-[#F2D16B] font-medium">
                <Sparkles className="h-3.5 w-3.5" /> Upgrade to Growth
              </span>
            </div>
            <input
              type="text"
              value={form.offer_banner}
              onChange={handleField('offer_banner')}
              placeholder="Festive / Flash Offer Banner"
              className="w-full rounded-xl border border-slate-700/80 bg-[#070D17] px-3 py-2.5 text-sm text-white"
            />
          </div>

          <label className="flex items-center justify-between rounded-xl border border-slate-800 bg-[#121E30] px-3 py-2 text-xs text-slate-200">
            <span>Show Parms Group Company branding</span>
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
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </form>

        {/* 2. Dual-QR Card */}
        <section className="rounded-2xl border border-slate-800/90 bg-[#0E1726] p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <QrCode className="h-4 w-4 text-emerald-400" /> Dual-QR Print Kit
          </div>
          <DualQRCard
            shopName={form.name || 'Parms Merchant'}
            slotCode={slotCode}
            hubUrl={publicHubUrl}
            reviewUrl={reviewUrl}
          />
        </section>

        {/* 3. QR Code & NFC Write Prep */}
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
              onClick={handleCopyHub}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-[#121E30] py-2.5 text-xs font-semibold text-white hover:border-emerald-400/50"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied URL' : 'Copy Hub URL'}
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
    </div>
  );
}