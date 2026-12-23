import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Copy, Lock, LogOut, Save, Sparkles } from 'lucide-react';
import api from '../api';
import DualQRCard from '../components/DualQRCard';
import ShopQrCard from '../components/ShopQrCard';

const EMPTY_FORM = {
  google_review_url: '',
  whatsapp_number: '',
  instagram_url: '',
  facebook_url: '',
  maps_url: '',
  upi_link: '',
  offer_banner: '',
};

function normalizeUrl(val) {
  const trimmed = (val || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function getPublicHubOrigin() {
  const envOrigin = (import.meta.env.VITE_PUBLIC_HUB_ORIGIN || '').trim();
  if (envOrigin) return envOrigin.replace(/\/+$/, '');
  return window.location.origin.replace(/\/+$/, '');
}

export default function OwnerDashboard() {
  const navigate = useNavigate();
  const toastTimerRef = useRef(null);
  const copyTimerRef = useRef(null);

  const [shop, setShop] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [toast, setToast] = useState(null);

  const showToast = (type, text) => {
    setToast({ type, text });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4000);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const syncShopToForm = (data) => {
    setShop(data);
    setForm({
      google_review_url: data.google_review_url || '',
      whatsapp_number: data.whatsapp_number || '',
      instagram_url: data.instagram_url || '',
      facebook_url: data.facebook_url || '',
      maps_url: data.maps_url ?? data.google_maps_url ?? '',
      upi_link: data.upi_link || '',
      offer_banner: data.offer_banner || '',
    });
  };

  useEffect(() => {
    let active = true;
    const loadShop = async () => {
      setLoading(true);
      try {
        const res = await api.get('/owner/shop/');
        if (active) syncShopToForm(res.data);
      } catch (err) {
        if (!active) return;
        if (err.response?.status === 401) {
          navigate('/login', { replace: true });
          return;
        }
        showToast('error', err.response?.data?.detail || 'Failed to load shop details.');
      } finally {
        if (active) setLoading(false);
      }
    };
    loadShop();
    return () => {
      active = false;
    };
  }, [navigate]);

  const handleChange = (field) => (e) => {
    setForm((prev) => ({ ...prev, [field]: e.target.value }));
  };

  const isReviewLocked = Boolean(
    shop?.review_url_locked ?? shop?.google_review_locked ?? shop?.is_review_locked
  );
  const isGrowth = shop?.plan_tier === 'growth';
  const hubCode = shop?.card_code || 'pt-002';
  const publicHubUrl = `${getPublicHubOrigin()}/s/${hubCode}`;
  const hubTaps = shop?.hub_views_count ?? shop?.total_taps ?? shop?.hub_taps ?? 0;
  const reviewClicks = shop?.review_clicks_count ?? 0;

  const handleCopyHub = async () => {
    try {
      await navigator.clipboard.writeText(publicHubUrl);
      setCopied(true);
      showToast('success', 'Public Hub link copied.');
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast('error', 'Could not copy link.');
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('parms_access_token');
    localStorage.removeItem('parms_refresh_token');
    navigate('/login', { replace: true });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);

    const payload = {
      whatsapp_number: form.whatsapp_number.trim(),
      instagram_url: normalizeUrl(form.instagram_url),
      facebook_url: normalizeUrl(form.facebook_url),
      maps_url: normalizeUrl(form.maps_url),
      upi_link: form.upi_link.trim(),
    };

    if (!isReviewLocked) {
      payload.google_review_url = normalizeUrl(form.google_review_url);
    }
    if (isGrowth) {
      payload.offer_banner = form.offer_banner.trim();
    }

    try {
      const res = await api.patch('/owner/shop/', payload);
      syncShopToForm(res.data);
      showToast('success', 'Hub links saved.');
    } catch (err) {
      const status = err.response?.status;
      const detail =
        err.response?.data?.detail ||
        err.response?.data?.google_review_url?.[0] ||
        'Could not save changes.';

      if (status === 401) {
        navigate('/login', { replace: true });
        return;
      }
      if (status === 403) {
        showToast('warn', detail);
        try {
          const fresh = await api.get('/owner/shop/');
          syncShopToForm(fresh.data);
        } catch {
          // ignore secondary refresh error
        }
        return;
      }
      showToast('error', detail);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-6 text-slate-300">
        Loading owner dashboard...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 pb-14">
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 max-w-sm rounded-xl border px-4 py-3 text-sm font-medium shadow-2xl ${
            toast.type === 'success'
              ? 'border-emerald-500/50 bg-emerald-950/95 text-emerald-200'
              : toast.type === 'warn'
                ? 'border-amber-500/50 bg-amber-950/95 text-amber-200'
                : 'border-rose-500/50 bg-rose-950/95 text-rose-200'
          }`}
        >
          {toast.text}
        </div>
      )}

      <div className="mx-auto max-w-3xl px-4 pt-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/90 p-5">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-xl font-bold text-white">{shop?.name || 'My Shop'}</h1>
              <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
                {shop?.status || 'active'}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Slot: {hubCode} · Plan: {(shop?.plan_tier || 'starter').toUpperCase()}
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <a
                href={publicHubUrl}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-medium text-emerald-400 hover:underline"
              >
                {publicHubUrl}
              </a>
              <button
                type="button"
                onClick={handleCopyHub}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700 transition"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="text-right">
              <div className="text-2xl font-bold text-emerald-400">{hubTaps}</div>
              <div className="text-xs text-slate-400">Hub Taps</div>
            </div>
            <div className="text-right">
              <div className="text-2xl font-bold text-sky-400">{reviewClicks}</div>
              <div className="text-xs text-slate-400">Review Clicks</div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-300 hover:border-slate-700 hover:text-white transition"
            >
              <LogOut className="h-3.5 w-3.5" />
              Logout
            </button>
          </div>
        </div>

        <DualQRCard slotCode={hubCode} shopName={shop?.name} />

        <form
          onSubmit={handleSave}
          noValidate
          className="rounded-2xl border border-slate-800 bg-slate-900/90 p-6 space-y-4"
        >
          <h2 className="text-base font-semibold text-white">Hub Links</h2>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-medium text-slate-300">Google Review URL</label>
              {isReviewLocked && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-400">
                  <Lock className="h-3.5 w-3.5" />
                  Locked by Parms Admin
                </span>
              )}
            </div>
            <input
              type="text"
              value={form.google_review_url}
              onChange={handleChange('google_review_url')}
              disabled={isReviewLocked || saving}
              placeholder="Google Review URL"
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 disabled:cursor-not-allowed disabled:opacity-60"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              WhatsApp Number (e.g. 919876543210)
            </label>
            <input
              type="text"
              value={form.whatsapp_number}
              onChange={handleChange('whatsapp_number')}
              disabled={saving}
              placeholder="WhatsApp Number (e.g. 919876543210)"
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 disabled:opacity-60"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">Instagram URL</label>
            <input
              type="text"
              value={form.instagram_url}
              onChange={handleChange('instagram_url')}
              disabled={saving}
              placeholder="Instagram URL"
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 disabled:opacity-60"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">Facebook URL</label>
            <input
              type="text"
              value={form.facebook_url}
              onChange={handleChange('facebook_url')}
              disabled={saving}
              placeholder="Facebook URL"
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 disabled:opacity-60"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Google Maps URL
            </label>
            <input
              type="text"
              value={form.maps_url}
              onChange={handleChange('maps_url')}
              disabled={saving}
              placeholder="Google Maps URL"
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 disabled:opacity-60"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              UPI Payment Link
            </label>
            <input
              type="text"
              value={form.upi_link}
              onChange={handleChange('upi_link')}
              disabled={saving}
              placeholder="UPI Payment Link"
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 disabled:opacity-60"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-medium text-slate-300">Growth Offer Banner</label>
              {!isGrowth && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-400">
                  <Sparkles className="h-3.5 w-3.5" />
                  Upgrade to Growth
                </span>
              )}
            </div>
            <input
              type="text"
              value={form.offer_banner}
              onChange={handleChange('offer_banner')}
              disabled={!isGrowth || saving}
              placeholder="Festive / Flash Offer Banner"
              className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 disabled:cursor-not-allowed disabled:opacity-60"
            />
          </div>

          <div className="pt-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60 transition"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>

        <ShopQrCard hubUrl={publicHubUrl} cardCode={hubCode} shopName={shop?.name} />
      </div>
    </div>
  );
}