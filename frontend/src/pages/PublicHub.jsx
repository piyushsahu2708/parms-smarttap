import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  BadgeCheck,
  Bell,
  Camera,
  Check,
  ExternalLink,
  Gift,
  MapPin,
  MessageCircle,
  RefreshCw,
  Sparkles,
  Star,
  Wallet,
  X,
} from 'lucide-react';
import api from '../api';
import ParmsLogoMark from '../components/ParmsLogoMark';

const SPIN_REWARDS = [
  '10% Off Next Bill',
  'Free Dessert / Beverage',
  'Double Loyalty Stamp',
  '₹100 Cashback Voucher',
  'Priority Table Pass',
  'Complimentary Add-On',
];

function resolveHubPath(slug) {
  const base = (api?.defaults?.baseURL || '').replace(/\/+$/, '');
  const cleanSlug = encodeURIComponent((slug || '').trim().toLowerCase());
  const path = `/hub/${cleanSlug}/`;
  return base.endsWith('/api') ? path : `/api${path}`;
}

function normalizeWhatsAppUrl(number, shopName) {
  const digits = String(number || '').replace(/\D/g, '');
  if (!digits) return '';
  const text = encodeURIComponent(`Hi ${shopName || 'Team'}, I scanned your Parms SmartTap hub.`);
  return `https://wa.me/${digits}?text=${text}`;
}

function GoldFiligree({ className = '' }) {
  return (
    <svg
      viewBox="0 0 120 70"
      fill="none"
      aria-hidden="true"
      className={`pointer-events-none absolute text-[#D4A72C]/60 ${className}`}
    >
      <path
        d="M4 6C34 6 56 18 68 38C50 32 32 34 18 46M8 10C22 22 30 38 30 60M42 12C58 10 76 14 96 24"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <circle cx="14" cy="14" r="2.5" fill="currentColor" />
      <circle cx="62" cy="24" r="2" fill="currentColor" />
    </svg>
  );
}

export default function PublicHub() {
  const { shopSlug } = useParams();
  const slug = (shopSlug || 'pt-003').toLowerCase();
  const cacheKey = `parms_hub_cache_${slug}`;

  const [shop, setShop] = useState(() => {
    try {
      const raw = localStorage.getItem(cacheKey);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(!shop);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState('');

  const stampKey = `parms_stamps_${slug}`;
  const [stamps, setStamps] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(stampKey));
      return Number.isFinite(saved) && saved >= 0 ? Math.min(saved, 6) : 4;
    } catch {
      return 4;
    }
  });

  const [spinOpen, setSpinOpen] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [spinAngle, setSpinAngle] = useState(0);
  const [wonReward, setWonReward] = useState('');

  const [optIn, setOptIn] = useState(true);
  const [mobile, setMobile] = useState('');
  const [submittingLead, setSubmittingLead] = useState(false);
  const [leadStatus, setLeadStatus] = useState('');

  const fetchHub = useCallback(
    async (isManualRetry = false) => {
      if (isManualRetry) setRetrying(true);
      else if (!shop) setLoading(true);
      setError('');

      const endpoint = resolveHubPath(slug);
      let lastErr = null;

      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          const res = await api.get(endpoint, { timeout: 12000 });
          const data = res?.data;
          if (data) {
            setShop(data);
            try {
              localStorage.setItem(cacheKey, JSON.stringify(data));
            } catch {
              // ignore storage errors
            }
          }
          setLoading(false);
          setRetrying(false);
          return;
        } catch (err) {
          lastErr = err;
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
          }
        }
      }

      setLoading(false);
      setRetrying(false);
      if (!shop) {
        setError(
          lastErr?.response?.status === 404
            ? `Shop slot "${slug}" not found.`
            : 'Server is waking up (cold start). Tap retry to load live hub.'
        );
      }
    },
    [cacheKey, shop, slug]
  );

  useEffect(() => {
    fetchHub(false);
  }, [fetchHub]);

  const apiBase = (api?.defaults?.baseURL || 'http://127.0.0.1:8000/api').replace(/\/+$/, '');
  const reviewHref =
    shop?.review_redirect_url ||
    shop?.google_review_url ||
    `${apiBase}/hub/${slug}/review/`;

  const whatsappHref = useMemo(
    () => normalizeWhatsAppUrl(shop?.whatsapp_number, shop?.name),
    [shop?.whatsapp_number, shop?.name]
  );

  const mapsHref = shop?.maps_url || shop?.google_maps_url || '';
  const instaHref = shop?.instagram_url || '';
  const upiHref = shop?.upi_link || '';

  const handleCollectStamp = () => {
    setStamps((prev) => {
      const next = prev >= 6 ? 1 : prev + 1;
      try {
        localStorage.setItem(stampKey, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const handleSpin = () => {
    if (spinning) return;
    setSpinning(true);
    setWonReward('');
    const idx = Math.floor(Math.random() * SPIN_REWARDS.length);
    const nextAngle = spinAngle + 360 * 4 + idx * (360 / SPIN_REWARDS.length);
    setSpinAngle(nextAngle);
    window.setTimeout(() => {
      setWonReward(SPIN_REWARDS[idx]);
      setSpinning(false);
    }, 1800);
  };

  const handleOfferSubmit = async (e) => {
    e.preventDefault();
    const cleaned = mobile.replace(/\D/g, '');
    if (cleaned.length < 10) {
      setLeadStatus('Please enter a valid 10-digit mobile number.');
      return;
    }
    setSubmittingLead(true);
    setLeadStatus('');
    try {
      const path = apiBase.endsWith('/api') ? `/hub/${slug}/lead/` : `/api/hub/${slug}/lead/`;
      await api.post(path, { phone: cleaned, opt_in_offers: optIn });
      setLeadStatus('Subscribed! Weekly offers & updates enabled.');
      setMobile('');
    } catch {
      try {
        localStorage.setItem(`parms_lead_${slug}`, JSON.stringify({ phone: cleaned, optIn }));
      } catch {
        // ignore storage errors
      }
      setLeadStatus('Saved for updates. You can also message us on WhatsApp.');
      setMobile('');
    } finally {
      setSubmittingLead(false);
    }
  };

  const shopName = shop?.name || 'Omkar — Pune';
  const category = shop?.business_category || 'Specialty & Services';
  const city = shop?.city || 'Pune';
  const offerBanner = shop?.offer_banner || '';
  const showBranding = shop?.show_parms_branding !== false;

  if (loading && !shop) {
    return (
      <div className="min-h-screen bg-[#061510] flex flex-col items-center justify-center gap-3 p-6 text-center text-[#F3E6C4]">
        <ParmsLogoMark className="h-14 w-14" />
        <p className="text-sm font-medium">Loading {slug} hub...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#05120D] text-[#F5ECD4] py-3 px-3">
      <div
        className="mx-auto max-w-md overflow-hidden rounded-[28px] border border-[#C9A23F]/55 shadow-2xl"
        style={{
          backgroundImage:
            "linear-gradient(180deg, rgba(5,22,15,0.52) 0%, rgba(5,18,12,0.74) 55%, rgba(4,13,9,0.92) 100%), url('/hub-bg.jpg')",
          backgroundSize: 'cover',
          backgroundPosition: 'center top',
          backgroundRepeat: 'no-repeat',
        }}
      >
        {/* Royal Header with Corner Filigree */}
        <header className="relative border-b border-[#C9A23F]/40 px-5 pt-6 pb-5 text-center">
          <GoldFiligree className="left-0 top-0 h-16 w-28" />
          <GoldFiligree className="right-0 top-0 h-16 w-28 -scale-x-100" />

          <div className="relative mx-auto mb-3 flex h-20 w-20 items-center justify-center rounded-2xl border-2 border-[#D4A72C] bg-[#071B13]/90 shadow-lg shadow-black/50">
            <ParmsLogoMark className="h-14 w-14" />
          </div>

          <div className="relative inline-flex items-center justify-center gap-1.5">
            <h1 className="text-2xl font-extrabold tracking-tight text-white">{shopName}</h1>
            <BadgeCheck className="h-5 w-5 shrink-0 text-[#E5C158]" />
          </div>

          <div className="relative mt-2 inline-flex max-w-full flex-wrap items-center justify-center gap-1.5 rounded-full border border-[#D4A72C]/45 bg-black/45 px-3 py-1 text-[11px] font-semibold tracking-wide text-[#EBD07D]">
            <span className="uppercase">
              {category} · {city}
            </span>
            <span className="text-[#D4A72C]">(Slot: {slug})</span>
          </div>

          <p className="relative mt-2 text-xs text-[#D5E0D8]">
            Tap. Connect. Grow. · {city} Local Merchant
          </p>

          {offerBanner && (
            <div className="relative mt-3 rounded-xl border border-[#D4A72C]/50 bg-[#D4A72C]/20 px-3 py-2 text-xs font-semibold text-[#F6DF93]">
              <Sparkles className="mr-1 inline h-3.5 w-3.5" />
              {offerBanner}
            </div>
          )}
        </header>

        <main className="space-y-3 p-4">
          {error && (
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-amber-400/40 bg-amber-950/70 px-3.5 py-2.5 text-xs text-amber-100">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => fetchHub(true)}
                disabled={retrying}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#D4A72C] px-2.5 py-1 font-bold text-[#071B13]"
              >
                <RefreshCw className={`h-3 w-3 ${retrying ? 'animate-spin' : ''}`} />
                Retry
              </button>
            </div>
          )}

          {/* 1. Rate Us on Google */}
          <a
            href={reviewHref}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-between gap-2.5 rounded-2xl border border-[#D4A72C]/50 bg-[#0D291D]/75 p-3.5 backdrop-blur-md transition hover:border-[#F2D16B]"
          >
            <div className="flex min-w-0 flex-1 items-start gap-2.5">
              <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#D4A72C]/45 bg-black/40 text-[#F2D16B]">
                <Star className="h-5 w-5 fill-[#F2D16B]" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-white leading-snug">Rate Us on Google</div>
                <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-[#EBD07D]">
                  <span>5.0</span>
                  <span className="tracking-tighter">★★★★★</span>
                  <span className="text-[#C7D6CC]">(Google Review)</span>
                </div>
                <div className="text-[11px] text-[#B3C4B8]">Your feedback helps us grow!</div>
              </div>
            </div>
            <span className="shrink-0 whitespace-nowrap rounded-xl bg-gradient-to-b from-[#F0CE68] to-[#C89B2B] px-3 py-2 text-[11px] font-extrabold text-[#0A1A12] shadow">
              Review Now
            </span>
          </a>

          {/* 2. Chat on WhatsApp */}
          {whatsappHref && (
            <a
              href={whatsappHref}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-between gap-3 rounded-2xl border border-[#D4A72C]/40 bg-[#0D271C]/75 p-3.5 backdrop-blur-md transition hover:border-emerald-400/70"
            >
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300">
                  <MessageCircle className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-white">Chat on WhatsApp</div>
                  <div className="text-xs text-[#C7D6CC] truncate">
                    Inquiries, orders & direct support
                  </div>
                </div>
              </div>
              <MessageCircle className="h-5 w-5 shrink-0 text-emerald-400" />
            </a>
          )}

          {/* 3. Open in Google Maps */}
          {mapsHref && (
            <a
              href={mapsHref}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-between gap-3 rounded-2xl border border-[#D4A72C]/40 bg-[#0D271C]/75 p-3.5 backdrop-blur-md transition hover:border-[#E5C158]"
            >
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/20 text-rose-300">
                  <MapPin className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-white">Open in Google Maps</div>
                  <div className="text-xs text-[#C7D6CC] truncate">
                    {city}, Maharashtra · Directions & Hours
                  </div>
                </div>
              </div>
              <ExternalLink className="h-4 w-4 shrink-0 text-[#E5C158]" />
            </a>
          )}

          {/* 4. Follow on Instagram */}
          {instaHref && (
            <a
              href={instaHref}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-between gap-3 rounded-2xl border border-[#D4A72C]/40 bg-[#0D271C]/75 p-3.5 backdrop-blur-md transition hover:border-pink-400/70"
            >
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-pink-500/20 text-pink-300">
                  <Camera className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-white">Follow on Instagram</div>
                  <div className="text-xs text-[#C7D6CC] truncate">
                    Latest updates, reels & daily specials
                  </div>
                </div>
              </div>
              <ExternalLink className="h-4 w-4 shrink-0 text-[#E5C158]" />
            </a>
          )}

          {/* 5. Quick Pay via UPI */}
          {upiHref && (
            <a
              href={upiHref}
              className="flex items-center justify-between gap-3 rounded-2xl border border-[#D4A72C]/40 bg-[#0D271C]/75 p-3.5 backdrop-blur-md transition hover:border-[#E5C158]"
            >
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/20 text-sky-300">
                  <Wallet className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-white">Quick Pay via UPI</div>
                  <div className="text-xs text-[#C7D6CC] truncate">
                    Instant transfer via GPay, PhonePe, Paytm
                  </div>
                </div>
              </div>
              <ExternalLink className="h-4 w-4 shrink-0 text-[#E5C158]" />
            </a>
          )}

          {/* 6. Customer Loyalty & Rewards */}
          <section className="rounded-2xl border border-[#D4A72C]/45 bg-[#0C241A]/80 p-3.5 backdrop-blur-md space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-bold text-[#F2D16B]">
                <Gift className="h-4 w-4 shrink-0" /> Customer Loyalty & Rewards
              </h2>
              <button
                type="button"
                onClick={handleCollectStamp}
                className="shrink-0 rounded-lg border border-[#D4A72C]/50 bg-[#D4A72C]/20 px-2.5 py-1 text-[11px] font-semibold text-[#F5E09B]"
              >
                + Stamp
              </button>
            </div>

            <div>
              <div className="text-xs font-semibold text-white">
                Get 1 Stamp per Visit — {stamps}/6 Stamps Collected!
              </div>
              <div className="text-[11px] text-[#C7D6CC]">
                Next reward: Special Gift / Offer on 6th stamp!
              </div>
            </div>

            <div className="grid grid-cols-6 gap-1.5">
              {[1, 2, 3, 4, 5, 6].map((n) => {
                const earned = n <= stamps;
                return (
                  <div
                    key={n}
                    className={`flex h-11 items-center justify-center rounded-full text-[10px] font-extrabold ${
                      earned
                        ? 'border border-[#F2D16B] bg-gradient-to-b from-[#E5C158] to-[#A67C1E] text-[#091A12]'
                        : 'border border-dashed border-[#D4A72C]/55 bg-black/35 text-[#B3C4B8]'
                    }`}
                  >
                    {earned ? <Check className="h-4 w-4" /> : n}
                  </div>
                );
              })}
            </div>
          </section>

          {/* 7. Spin & Win Offer */}
          <button
            type="button"
            onClick={() => setSpinOpen(true)}
            className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#D4A72C]/50 bg-gradient-to-r from-[#133526]/85 to-[#1D2D1B]/85 p-3.5 text-left backdrop-blur-md transition hover:border-[#F2D16B]"
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <Sparkles className="h-5 w-5 shrink-0 text-[#F2D16B]" />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-white">Spin & Win Today&apos;s Offer</div>
                <div className="text-xs text-[#C7D6CC] truncate">
                  {wonReward ? `Won: ${wonReward}` : 'Tap to try your luck on your visit'}
                </div>
              </div>
            </div>
            <span className="shrink-0 rounded-xl border border-[#D4A72C]/50 bg-[#D4A72C]/20 px-3 py-1 text-xs font-bold text-[#F5E09B]">
              Spin
            </span>
          </button>

          {/* 8. Offers Opt-in */}
          <form
            onSubmit={handleOfferSubmit}
            className="rounded-2xl border border-[#D4A72C]/40 bg-[#0A1E15]/85 p-3.5 backdrop-blur-md space-y-2.5"
          >
            <div className="flex items-center gap-2 text-sm font-bold text-[#F2D16B]">
              <Bell className="h-4 w-4" /> Get Special Offers & Updates
            </div>

            <label className="flex items-start gap-2 text-xs text-[#D6E2DA]">
              <input
                type="checkbox"
                checked={optIn}
                onChange={(e) => setOptIn(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#D4A72C]"
              />
              <span>Notify me of weekly offers, updates & direct support via WhatsApp/SMS</span>
            </label>

            <div className="flex gap-2">
              <input
                type="tel"
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                placeholder="Enter your mobile number"
                className="w-full rounded-xl border border-[#D4A72C]/35 bg-[#05120D]/80 px-3 py-2 text-sm text-white placeholder-[#8FA597] focus:border-[#F2D16B] focus:outline-none"
              />
              <button
                type="submit"
                disabled={submittingLead}
                className="shrink-0 rounded-xl bg-[#D4A72C] px-3.5 py-2 text-xs font-bold text-[#071B13] disabled:opacity-60"
              >
                {submittingLead ? '...' : 'Join'}
              </button>
            </div>

            {leadStatus && <p className="text-[11px] text-emerald-300">{leadStatus}</p>}
            <p className="text-[10px] text-[#9FB3A6]">
              We respect your privacy. Direct Google fallback. Unsubscribe in 1 click.
            </p>
          </form>
        </main>

        {showBranding && (
          <footer className="relative border-t border-[#C9A23F]/40 bg-[#06150E]/90 px-4 py-3 text-center text-[11px] text-[#C8D6CD]">
            <div className="font-semibold text-[#EBD07D]">
              Powered by Parms Group — smarttap.parms.in
            </div>
            <div className="text-[10px] text-[#8FA597]">
              Parms SmartTap · Tap. Connect. Grow.
            </div>
          </footer>
        )}
      </div>

      {spinOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xs rounded-3xl border border-[#D4A72C]/60 bg-[#0C261B] p-5 text-center space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-[#F2D16B]">Spin & Win</span>
              <button
                type="button"
                onClick={() => setSpinOpen(false)}
                className="rounded-lg p-1 text-slate-300 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mx-auto flex h-36 w-36 items-center justify-center rounded-full border-4 border-[#D4A72C] bg-[#071811] shadow-inner">
              <div
                style={{
                  transform: `rotate(${spinAngle}deg)`,
                  transition: spinning ? 'transform 1.8s cubic-bezier(0.16, 1, 0.3, 1)' : 'none',
                }}
                className="flex h-28 w-28 items-center justify-center rounded-full border-2 border-dashed border-[#E5C158]"
              >
                <Sparkles className="h-10 w-10 text-[#F2D16B]" />
              </div>
            </div>

            {wonReward ? (
              <div className="rounded-xl border border-emerald-400/40 bg-emerald-950/60 px-3 py-2 text-xs font-bold text-emerald-200">
                You unlocked: {wonReward}
              </div>
            ) : (
              <p className="text-xs text-[#C7D5CC]">Tap below to spin for today&apos;s merchant perk.</p>
            )}

            <button
              type="button"
              onClick={handleSpin}
              disabled={spinning}
              className="w-full rounded-xl bg-gradient-to-r from-[#F0CE68] to-[#C89B2B] py-2.5 text-sm font-extrabold text-[#071B13] disabled:opacity-60"
            >
              {spinning ? 'Spinning...' : wonReward ? 'Spin Again' : 'Spin Wheel'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}