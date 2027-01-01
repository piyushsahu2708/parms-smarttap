import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  BadgeCheck,
  Bell,
  Camera,
  Check,
  Copy,
  ExternalLink,
  Gift,
  Globe,
  Lock,
  MapPin,
  MessageCircle,
  RefreshCw,
  Share2,
  ShieldCheck,
  Sparkles,
  Star,
  Video,
  Wallet,
  X,
} from 'lucide-react';
import api from '../api';
import { AnimatePresence, motion } from 'framer-motion';
import ParmsLogoMark from '../components/ParmsLogoMark';
import { PublicHubSkeleton } from '../components/PageSkeletons';
import {
  ElasticReaction,
  NumberRoll,
  ProgressButton,
  SkeletonHandoff,
  StackRecedeShell,
  VelocityTiltCard,
} from '../components/motion';
import { hapticDetent } from '../lib/haptics';
import { buildResponsiveImageProps } from '../lib/imageVariants';
import SmartTapExtras from '../components/SmartTapExtras';

const SPIN_REWARDS = [
  '10% Off Next Bill',
  'Free Dessert / Beverage',
  'Double Loyalty Stamp',
  '₹100 Cashback Voucher',
  'Priority Table Pass',
  'Complimentary Add-On',
];

const RAZORPAY_SCRIPT_SRC = 'https://checkout.razorpay.com/v1/checkout.js';
let razorpayScriptPromise = null;

function loadRazorpayCheckoutScript() {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (typeof window.Razorpay === 'function') return Promise.resolve(true);
  if (razorpayScriptPromise) return razorpayScriptPromise;

  razorpayScriptPromise = new Promise((resolve) => {
    const existing = document.querySelector(`script[src="${RAZORPAY_SCRIPT_SRC}"]`);
    if (existing) {
      const onLoad = () => {
        existing.dataset.loaded = '1';
        resolve(typeof window.Razorpay === 'function');
      };
      const onError = () => {
        razorpayScriptPromise = null;
        resolve(false);
      };
      if (existing.dataset.loaded === '1' || typeof window.Razorpay === 'function') {
        resolve(true);
        return;
      }
      existing.addEventListener('load', onLoad, { once: true });
      existing.addEventListener('error', onError, { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = RAZORPAY_SCRIPT_SRC;
    script.async = true;
    script.onload = () => {
      script.dataset.loaded = '1';
      resolve(typeof window.Razorpay === 'function');
    };
    script.onerror = () => {
      razorpayScriptPromise = null;
      resolve(false);
    };
    document.body.appendChild(script);
  });

  return razorpayScriptPromise;
}

function resolveApiPath(path) {
  const base = (api?.defaults?.baseURL || '').replace(/\/+$/, '');
  const clean = path.startsWith('/') ? path : `/${path}`;
  if (base.endsWith('/api')) return clean;
  return clean.startsWith('/api/') ? clean : `/api${clean}`;
}

function normalizeHttpUrl(url) {
  const raw = String(url || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  if (/^data:image\//i.test(raw)) return raw;
  return `https://${raw}`;
}

function extractInstaHandle(rawVal) {
  const raw = String(rawVal || '').trim();
  if (!raw) return '';
  return raw
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, '')
    .replace(/^@/, '')
    .split(/[/?#]/)[0]
    .trim();
}

function normalizeWhatsAppUrl(number, shopName) {
  const digits = String(number || '').replace(/\D/g, '');
  if (!digits) return '';
  const text = encodeURIComponent(`Hi ${shopName || 'Team'}, I scanned your Parms SmartTap hub.`);
  return `https://wa.me/${digits}?text=${text}`;
}

function parseUpiFromLink(upiLink) {
  const raw = String(upiLink || '').trim();
  if (!/^upi:\/\//i.test(raw)) return '';
  try {
    const query = raw.split('?')[1] || '';
    const params = new URLSearchParams(query);
    return (params.get('pa') || '').trim();
  } catch {
    return '';
  }
}

function buildUpiUrl({ upiLink, upiId, payeeName, amount }) {
  const direct = String(upiLink || '').trim();
  if (/^upi:\/\//i.test(direct)) {
    if (!amount || Number(amount) <= 0) return direct;
    const hasAm = /[?&]am=/i.test(direct);
    if (hasAm) {
      return direct.replace(/([?&]am=)[^&]*/i, `$1${encodeURIComponent(String(Number(amount)))}`);
    }
    const sep = direct.includes('?') ? '&' : '?';
    return `${direct}${sep}am=${encodeURIComponent(String(Number(amount)))}&cu=INR`;
  }
  const cleanId = String(upiId || '').trim() || 'parmsgroup@upi';
  const params = new URLSearchParams({
    pa: cleanId,
    pn: String(payeeName || 'Parms SmartTap Merchant').trim(),
    cu: 'INR',
  });
  if (amount && Number(amount) > 0) {
    params.set('am', String(Number(amount)));
  }
  return `upi://pay?${params.toString()}`;
}

function GoldFiligree({ className = '' }) {
  return (
    <svg
      viewBox="0 0 120 70"
      fill="none"
      aria-hidden="true"
      className={`pointer-events-none absolute text-[#D4A72C]/65 ${className}`}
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
  const { shopSlug, code } = useParams();
  const navigate = useNavigate();
  const slug = (shopSlug || code || 'pt-003').trim().toLowerCase();
  const cacheKey = `parms_hub_cache_${slug}`;

  const [shop, setShop] = useState(() => {
    try {
      const raw = localStorage.getItem(cacheKey);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const hasCachedShopRef = useRef(Boolean(shop));
  const fetchSeqRef = useRef(0);
  const payingRef = useRef(false);

  const [loading, setLoading] = useState(!shop);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState('');
  const [holdBanner, setHoldBanner] = useState('');
  const [sharedToast, setSharedToast] = useState('');

  const [claimForm, setClaimForm] = useState({
    shop_name: '',
    username: '',
    email: '',
    password: '',
    phone: '',
    city: 'Pune',
    business_category: 'other',
    google_review_url: '',
    whatsapp_number: '',
  });
  const [claiming, setClaiming] = useState(false);
  const [claimError, setClaimError] = useState('');
  const [claimedSuccess, setClaimedSuccess] = useState('');

  const stampKey = `parms_stamps_${slug}`;
  const [stamps, setStamps] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(stampKey));
      return Number.isFinite(saved) && saved >= 0 ? Math.min(saved, 6) : 0;
    } catch {
      return 0;
    }
  });

  const [spinOpen, setSpinOpen] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [spinAngle, setSpinAngle] = useState(0);
  const [wonReward, setWonReward] = useState('');

  const [upiModalOpen, setUpiModalOpen] = useState(false);
  const [upiAmount, setUpiAmount] = useState('');
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [checkoutState, setCheckoutState] = useState({ loading: false, info: '', error: '' });
  const [linkNotice, setLinkNotice] = useState('');

  const [optIn, setOptIn] = useState(false);
  const [mobile, setMobile] = useState('');
  const [submittingLead, setSubmittingLead] = useState(false);
  const [leadStatus, setLeadStatus] = useState('');
  const [hubBgFailed, setHubBgFailed] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(cacheKey);
      const cached = raw ? JSON.parse(raw) : null;
      setShop(cached);
      hasCachedShopRef.current = Boolean(cached);
      setLoading(!cached);
    } catch {
      setShop(null);
      hasCachedShopRef.current = false;
      setLoading(true);
    }
  }, [cacheKey]);

  const fetchHub = useCallback(
    async (isManualRetry = false, signal = null) => {
      const seq = ++fetchSeqRef.current;
      if (isManualRetry) setRetrying(true);
      else if (!hasCachedShopRef.current) setLoading(true);
      setError('');

      const endpoint = resolveApiPath(`/hub/${encodeURIComponent(slug)}/`);
      let lastErr = null;

      for (let attempt = 0; attempt < 3; attempt += 1) {
        if (signal?.aborted || seq !== fetchSeqRef.current) return;
        try {
          const res = await api.get(endpoint, { timeout: 12000, signal });
          if (signal?.aborted || seq !== fetchSeqRef.current) return;
          const data = res?.data;
          if (data) {
            setShop(data);
            hasCachedShopRef.current = true;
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
          if (signal?.aborted || err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') {
            return;
          }
          lastErr = err;
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
          }
        }
      }

      if (signal?.aborted || seq !== fetchSeqRef.current) return;
      setLoading(false);
      setRetrying(false);
      if (!hasCachedShopRef.current) {
        setError(
          lastErr?.response?.status === 404
            ? `Shop slot "${slug}" not found.`
            : 'Server is waking up (cold start). Tap retry to load live hub.'
        );
      }
    },
    [cacheKey, slug]
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchHub(false, controller.signal);
    return () => {
      controller.abort();
    };
  }, [fetchHub]);

  const branding = shop?.branding || {};
  const shopName = shop?.name || 'SmartTap Merchant';
  const category = shop?.business_category || shop?.category || 'Local Business';
  const city = shop?.city || '';
  const offerBanner = branding.promo_text || shop?.offer_banner || '';
  const bannerUrl = normalizeHttpUrl(branding.banner_url || shop?.banner_url);
  const logoUrl = normalizeHttpUrl(branding.logo_url || shop?.logo_url);
  const hubBgUrl = normalizeHttpUrl(branding.hub_bg_url || shop?.hub_bg_url) || '/hub-bg.png';
  const activeBgSrc = hubBgFailed ? '/hub-bg.png' : hubBgUrl;
  const showBranding =
    shop?.white_label_footer === true ? false : shop?.show_parms_branding !== false;

  useEffect(() => {
    setHubBgFailed(false);
  }, [hubBgUrl]);

  useEffect(() => {
    setLogoFailed(false);
  }, [logoUrl]);

  const reviewHref = `/r/${encodeURIComponent(slug)}`;
  const isSuspended = shop?.status === 'suspended';

  const handleReviewClick = useCallback(
    (e) => {
      if (isSuspended) {
        e.preventDefault();
        setHoldBanner('This shop hub is currently on hold due to pending payment/verification.');
      }
    },
    [isSuspended]
  );

  const handleShareHub = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title: `${shopName} · Parms SmartTap`, url });
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        setSharedToast('Hub link copied!');
        window.setTimeout(() => setSharedToast(''), 2000);
      }
    } catch {
      // ignore share cancel
    }
  };

  const websiteHref = useMemo(() => normalizeHttpUrl(shop?.website_url), [shop?.website_url]);

  const whatsappHref = useMemo(
    () => normalizeWhatsAppUrl(shop?.whatsapp_number, shopName),
    [shop?.whatsapp_number, shopName]
  );

  const rawMapsUrl = normalizeHttpUrl(
    shop?.maps_url || shop?.google_maps_url || shop?.location_url
  );
  const mapsHref =
    rawMapsUrl ||
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
      `${shopName} ${city}`.trim()
    )}`;

  const rawInstaUrl = normalizeHttpUrl(shop?.instagram_url || shop?.instagram);
  const instaHandle = extractInstaHandle(shop?.instagram_url || shop?.instagram);
  const instaHref =
    rawInstaUrl ||
    (instaHandle ? `https://www.instagram.com/${encodeURIComponent(instaHandle)}/` : '');

  const linkedinHref = useMemo(() => normalizeHttpUrl(shop?.linkedin_url), [shop?.linkedin_url]);
  const youtubeHref = useMemo(() => normalizeHttpUrl(shop?.youtube_url), [shop?.youtube_url]);
  const facebookHref = useMemo(() => normalizeHttpUrl(shop?.facebook_url), [shop?.facebook_url]);
  const xHref = useMemo(
    () => normalizeHttpUrl(shop?.x_url || shop?.twitter_url),
    [shop?.x_url, shop?.twitter_url]
  );

  const openDirectLink = useCallback((e, url, fallbackMsg) => {
    e.preventDefault();
    setLinkNotice('');
    if (!url) {
      if (fallbackMsg) setLinkNotice(fallbackMsg);
      return;
    }
    window.location.assign(url);
  }, []);

  const rawUpiLink = String(shop?.upi_link || '').trim();
  const upiId = shop?.upi_id || shop?.upi || parseUpiFromLink(rawUpiLink) || '';

  const upiHref = buildUpiUrl({
    upiLink: rawUpiLink,
    upiId: upiId || 'parmsgroup@upi',
    payeeName: shopName,
    amount: upiAmount,
  });

  const handleCopyUpi = async () => {
    try {
      await navigator.clipboard.writeText(upiId || 'parmsgroup@upi');
      hapticDetent('success');
      setCopiedUpi(true);
      window.setTimeout(() => setCopiedUpi(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleOpenUpi = () => {
    handleCopyUpi();
    window.location.assign(upiHref);
  };

  const handleParmsDirectCheckout = async () => {
    if (payingRef.current) return;
    payingRef.current = true;
    setCheckoutState({ loading: true, info: '', error: '' });
    try {
      const endpoint = resolveApiPath(`/hub/${encodeURIComponent(slug)}/checkout/`);
      const res = await api.post(endpoint, {
        amount: upiAmount ? Number(upiAmount) : undefined,
        plan_code: shop?.plan_tier || 'starter',
      });
      const data = res?.data || {};

      if (data.razorpay_enabled && data.razorpay_key_id && data.razorpay_order_id) {
        const sdkLoaded = await loadRazorpayCheckoutScript();
        if (!sdkLoaded || typeof window.Razorpay !== 'function') {
          setCheckoutState({
            loading: false,
            info: '',
            error: 'Razorpay checkout SDK load nahi hua. Ad-blocker/network check karein.',
          });
          return;
        }

        const rzp = new window.Razorpay({
          key: data.razorpay_key_id,
          amount: Math.round(Number(data.amount_inr || 0) * 100),
          currency: 'INR',
          name: 'Parms Group',
          description: `${shopName} (${slug}) · Order #${data.order_id}`,
          order_id: data.razorpay_order_id,
          notes: {
            order_id: String(data.order_id),
            slot_code: data.slot_code || slug,
          },
          handler: () => {
            setCheckoutState({
              loading: false,
              info: `Payment submitted for Order #${data.order_id}. Webhook confirmation pending.`,
              error: '',
            });
          },
        });

        rzp.on('payment.failed', (resp) => {
          setCheckoutState({
            loading: false,
            info: '',
            error: resp?.error?.description || 'Payment failed or cancelled.',
          });
        });

        setCheckoutState((prev) => ({ ...prev, loading: false }));
        rzp.open();
        return;
      }

      const fallbackId = data.fallback_upi_id || 'parmsgroup@upi';
      try {
        await navigator.clipboard.writeText(fallbackId);
      } catch {
        // ignore
      }
      setCheckoutState({
        loading: false,
        info: `Order #${data.order_id} created (₹${data.amount_inr}). ${
          data.razorpay_error ? `${data.razorpay_error} — ` : 'Gateway keys pending — '
        }fallback UPI copied (${fallbackId}).`,
        error: '',
      });
    } catch (err) {
      setCheckoutState({
        loading: false,
        info: '',
        error: err?.response?.data?.detail || 'Checkout order create nahi ho paya.',
      });
    } finally {
      payingRef.current = false;
    }
  };

  const handleClaimSubmit = async (e) => {
    e.preventDefault();
    hapticDetent('tap');
    setClaiming(true);
    setClaimError('');
    setClaimedSuccess('');
    try {
      const endpoint = resolveApiPath(`/hub/${encodeURIComponent(slug)}/claim/`);
      const res = await api.post(endpoint, claimForm);
      setClaimedSuccess(res?.data?.detail || 'Slot claimed successfully. You can now sign in.');
      setShop((prev) => ({
        ...(prev || {}),
        claimable: false,
        status: 'active',
        name: claimForm.shop_name,
        city: claimForm.city,
        business_category: claimForm.business_category,
        whatsapp_number: claimForm.whatsapp_number,
        google_review_url: claimForm.google_review_url,
      }));
      hasCachedShopRef.current = true;
      try {
        localStorage.removeItem(cacheKey);
      } catch {
        // ignore
      }
    } catch (err) {
      setClaimError(err?.response?.data?.detail || 'Claim submit nahi ho paya.');
    } finally {
      setClaiming(false);
    }
  };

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
      const path = resolveApiPath(`/hub/${encodeURIComponent(slug)}/lead/`);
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

  const priorityItems = useMemo(() => {
    const items = [
      {
        key: 'google_review',
        priority: 1,
        visible: true,
        render: () => (
          <Link
            key="google_review"
            to={isSuspended ? '#' : reviewHref}
            onClick={handleReviewClick}
            aria-disabled={isSuspended}
            className={`flex items-center justify-between gap-3 rounded-3xl border border-[#D4A72C]/50 bg-[#10171C]/78 p-4 backdrop-blur-md transition ${
              isSuspended ? 'opacity-60 cursor-not-allowed pointer-events-none' : 'hover:border-[#F2D16B]'
            }`}
          >
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[#D4A72C]/45 bg-black/45 text-[#F2D16B]">
                <Star className="h-5 w-5 fill-[#F2D16B]" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-base font-bold text-white leading-snug">Rate Us on Google</div>
                <div className="mt-0.5 flex flex-wrap items-center gap-1 text-xs font-semibold text-[#EBD07D]">
                  <span>5.0</span>
                  <span className="tracking-tighter">★★★★★</span>
                </div>
                <div className="mt-0.5 text-xs text-[#C7D6CC] leading-snug">
                  (Review Helper) Tap templates, copy &amp; post on Google
                </div>
              </div>
            </div>
            <span className="shrink-0 whitespace-nowrap rounded-2xl bg-gradient-to-b from-[#F0CE68] to-[#C89B2B] px-4 py-2 text-xs font-extrabold text-[#0B1115] shadow-[0_0_20px_rgba(212,167,44,0.22)]">
              {isSuspended ? 'On Hold' : 'Review Now'}
            </span>
          </Link>
        ),
      },
      {
        key: 'website',
        priority: 2,
        visible: Boolean(websiteHref),
        render: () => (
          <a
            key="website"
            href={websiteHref}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-between gap-3 rounded-3xl border border-[#D4A72C]/38 bg-[#10171C]/78 p-4 backdrop-blur-md transition hover:border-cyan-400/70"
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-cyan-400/30 bg-cyan-950/60 text-cyan-300">
                <Globe className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-base font-bold text-white">Visit Website</div>
                <div className="text-xs text-[#C7D6CC] truncate">{websiteHref}</div>
              </div>
            </div>
            <ExternalLink className="h-4 w-4 shrink-0 text-[#E5C158]" />
          </a>
        ),
      },
      {
        key: 'whatsapp',
        priority: 3,
        visible: Boolean(whatsappHref),
        render: () => (
          <a
            key="whatsapp"
            href={whatsappHref}
            className="flex items-center justify-between gap-3 rounded-3xl border border-[#D4A72C]/38 bg-[#10171C]/78 p-4 backdrop-blur-md transition hover:border-emerald-400/70"
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[#34D399]/[0.25] bg-[#34D399]/[0.12] text-emerald-300">
                <MessageCircle className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-base font-bold text-white">Chat on WhatsApp</div>
                <div className="text-xs text-[#C7D6CC] truncate">
                  Inquiries, orders &amp; direct support
                </div>
              </div>
            </div>
            <MessageCircle className="h-5 w-5 shrink-0 text-emerald-400" />
          </a>
        ),
      },
      {
        key: 'upi',
        priority: 4,
        visible: true,
        render: () => (
          <button
            key="upi"
            type="button"
            onClick={() => {
              setCheckoutState({ loading: false, info: '', error: '' });
              setUpiModalOpen(true);
            }}
            className="flex w-full items-center justify-between gap-3 rounded-3xl border border-[#D4A72C]/38 bg-[#10171C]/78 p-4 text-left backdrop-blur-md transition hover:border-[#E5C158]"
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-sky-400/30 bg-sky-950/60 text-sky-300">
                <Wallet className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-base font-bold text-white">Direct Pay / Settlement</div>
                <div className="text-xs text-[#C7D6CC] truncate">
                  {upiId ? `Merchant UPI: ${upiId}` : 'Parms Group Direct Bank Checkout'}
                </div>
              </div>
            </div>
            <span className="shrink-0 rounded-2xl bg-gradient-to-b from-[#F0CE68] to-[#C89B2B] px-4 py-2 text-xs font-extrabold text-[#0B1115]">
              Pay
            </span>
          </button>
        ),
      },
      {
        key: 'instagram',
        priority: 5,
        visible: Boolean(instaHref),
        render: () => (
          <a
            key="instagram"
            href={instaHref}
            onClick={(e) => openDirectLink(e, instaHref, 'Instagram link not configured.')}
            className="flex items-center justify-between gap-3 rounded-3xl border border-[#D4A72C]/38 bg-[#10171C]/78 p-4 backdrop-blur-md transition hover:border-pink-400/70"
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-pink-400/30 bg-pink-950/50 text-pink-300">
                <Camera className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-base font-bold text-white">Follow on Instagram</div>
                <div className="text-xs text-[#C7D6CC] truncate">
                  {instaHandle ? `@${instaHandle}` : 'Latest updates, reels & specials'}
                </div>
              </div>
            </div>
            <ExternalLink className="h-4 w-4 shrink-0 text-[#E5C158]" />
          </a>
        ),
      },
      {
        key: 'linkedin',
        priority: 6,
        visible: Boolean(linkedinHref),
        render: () => (
          <a
            key="linkedin"
            href={linkedinHref}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-between gap-3 rounded-3xl border border-[#D4A72C]/38 bg-[#10171C]/78 p-4 backdrop-blur-md transition hover:border-blue-400/70"
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-blue-400/30 bg-blue-950/50 text-blue-300">
                <Share2 className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-base font-bold text-white">Connect on LinkedIn</div>
                <div className="text-xs text-[#C7D6CC] truncate">Company profile &amp; updates</div>
              </div>
            </div>
            <ExternalLink className="h-4 w-4 shrink-0 text-[#E5C158]" />
          </a>
        ),
      },
      {
        key: 'youtube',
        priority: 7,
        visible: Boolean(youtubeHref),
        render: () => (
          <a
            key="youtube"
            href={youtubeHref}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-between gap-3 rounded-3xl border border-[#D4A72C]/38 bg-[#10171C]/78 p-4 backdrop-blur-md transition hover:border-red-400/70"
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-red-400/30 bg-red-950/50 text-red-300">
                <Video className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-base font-bold text-white">Watch on YouTube</div>
                <div className="text-xs text-[#C7D6CC] truncate">Videos, tours &amp; announcements</div>
              </div>
            </div>
            <ExternalLink className="h-4 w-4 shrink-0 text-[#E5C158]" />
          </a>
        ),
      },
      {
        key: 'facebook',
        priority: 8,
        visible: Boolean(facebookHref),
        render: () => (
          <a
            key="facebook"
            href={facebookHref}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-between gap-3 rounded-3xl border border-[#D4A72C]/38 bg-[#10171C]/78 p-4 backdrop-blur-md transition hover:border-indigo-400/70"
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-indigo-400/30 bg-indigo-950/50 text-indigo-300">
                <Globe className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-base font-bold text-white">Follow on Facebook</div>
                <div className="text-xs text-[#C7D6CC] truncate">Community page &amp; offers</div>
              </div>
            </div>
            <ExternalLink className="h-4 w-4 shrink-0 text-[#E5C158]" />
          </a>
        ),
      },
      {
        key: 'x',
        priority: 9,
        visible: Boolean(xHref),
        render: () => (
          <a
            key="x"
            href={xHref}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-between gap-3 rounded-3xl border border-[#D4A72C]/38 bg-[#10171C]/78 p-4 backdrop-blur-md transition hover:border-slate-300/70"
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-slate-400/30 bg-slate-900/60 text-slate-200">
                <ExternalLink className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-base font-bold text-white">Follow on X (Twitter)</div>
                <div className="text-xs text-[#C7D6CC] truncate">Live posts &amp; announcements</div>
              </div>
            </div>
            <ExternalLink className="h-4 w-4 shrink-0 text-[#E5C158]" />
          </a>
        ),
      },
      {
        key: 'maps',
        priority: 10,
        visible: true,
        render: () => (
          <a
            key="maps"
            href={mapsHref}
            onClick={(e) => openDirectLink(e, mapsHref, 'Google Maps link not configured.')}
            className="flex items-center justify-between gap-3 rounded-3xl border border-[#D4A72C]/38 bg-[#10171C]/78 p-4 backdrop-blur-md transition hover:border-[#E5C158]"
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-rose-400/30 bg-rose-950/50 text-rose-300">
                <MapPin className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-base font-bold text-white">Open in Google Maps</div>
                <div className="text-xs text-[#C7D6CC] truncate">
                  {rawMapsUrl ? 'Exact shop location' : `${city || 'Local'} · Directions & Hours`}
                </div>
              </div>
            </div>
            <ExternalLink className="h-4 w-4 shrink-0 text-[#E5C158]" />
          </a>
        ),
      },
    ];

    const orderMap = Array.isArray(shop?.links)
      ? shop.links.reduce((acc, entry, idx) => {
          if (entry?.key) acc[String(entry.key)] = entry.priority ?? idx + 1;
          return acc;
        }, {})
      : {};

    return items
      .filter((item) => item.visible)
      .sort((a, b) => (orderMap[a.key] ?? a.priority) - (orderMap[b.key] ?? b.priority));
  }, [
    isSuspended,
    reviewHref,
    handleReviewClick,
    websiteHref,
    whatsappHref,
    upiId,
    instaHref,
    instaHandle,
    openDirectLink,
    linkedinHref,
    youtubeHref,
    facebookHref,
    xHref,
    mapsHref,
    rawMapsUrl,
    city,
    shop?.links,
  ]);

  if (shop?.claimable) {
    return (
      <div className="min-h-screen bg-[#080D11] text-[#F5ECD4] py-4 px-3">
        <form
          onSubmit={handleClaimSubmit}
          className="mx-auto max-w-md rounded-[28px] border border-[#C9A23F]/55 bg-[#10171C]/90 p-4 shadow-2xl backdrop-blur-md space-y-3"
        >
          <div className="flex items-center gap-3">
            <ParmsLogoMark className="h-10 w-10" />
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-[#E5C158]">
                Slot {slug} · Unclaimed Stand
              </div>
              <h1 className="text-base font-extrabold text-white">Claim This SmartTap Hub</h1>
            </div>
          </div>

          {claimError && (
            <div className="rounded-2xl border border-rose-500/40 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
              {claimError}
            </div>
          )}

          <input
            type="text"
            required
            placeholder="Shop Name"
            value={claimForm.shop_name}
            onChange={(e) => setClaimForm({ ...claimForm, shop_name: e.target.value })}
            className="w-full rounded-2xl border border-[#D4A72C]/35 bg-[#0B1115] px-3 py-2 text-xs text-white"
          />

          <div className="grid grid-cols-2 gap-3">
            <input
              type="text"
              required
              placeholder="Login Username"
              value={claimForm.username}
              onChange={(e) => setClaimForm({ ...claimForm, username: e.target.value })}
              className="w-full rounded-2xl border border-[#D4A72C]/35 bg-[#0B1115] px-3 py-2 text-xs text-white"
            />
            <input
              type="email"
              required
              placeholder="Owner Email"
              value={claimForm.email}
              onChange={(e) => setClaimForm({ ...claimForm, email: e.target.value })}
              className="w-full rounded-2xl border border-[#D4A72C]/35 bg-[#0B1115] px-3 py-2 text-xs text-white"
            />
          </div>

          <input
            type="password"
            required
            minLength={6}
            placeholder="Password (min 6 chars)"
            value={claimForm.password}
            onChange={(e) => setClaimForm({ ...claimForm, password: e.target.value })}
            className="w-full rounded-2xl border border-[#D4A72C]/35 bg-[#0B1115] px-3 py-2 text-xs text-white"
          />

          <button
            type="submit"
            disabled={claiming}
            className="w-full rounded-2xl bg-gradient-to-r from-[#F0CE68] to-[#C89B2B] py-3 text-xs font-extrabold text-[#0B1115] disabled:opacity-60"
          >
            {claiming ? 'Claiming Stand...' : 'Claim & Activate Stand'}
          </button>

          <div className="text-center text-xs text-[#C7D6CC]">
            Already claimed?{' '}
            <Link to="/login" className="font-semibold text-[#F2D16B] underline">
              Sign in
            </Link>
          </div>
        </form>
      </div>
    );
  }

  return (
    <SkeletonHandoff loading={loading && !shop} skeleton={<PublicHubSkeleton />}>
    <div className="glass-canvas-emerald min-h-screen text-[#F5ECD4] py-4 px-4">
      <StackRecedeShell active={Boolean(upiModalOpen || spinOpen)}>
      <div className="glass-emerald ambient-glow-gold relative mx-auto max-w-md overflow-hidden rounded-3xl">
        <img
          src={activeBgSrc}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          decoding="async"
          onError={() => {
            if (!hubBgFailed && hubBgUrl !== '/hub-bg.png') {
              setHubBgFailed(true);
            }
          }}
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-top opacity-70"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#080D11]/45 via-[#0A1014]/65 to-[#080D11]/92"
        />

        <div className="relative z-10 p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="type-caption inline-flex items-center gap-2 rounded-full border border-[#34D399]/[0.28] bg-[#10171C]/80 px-4 py-1 text-emerald-200 backdrop-blur-md">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              <span>Verified Merchant · Slot: {slug}</span>
            </div>
            <button
              type="button"
              onClick={handleShareHub}
              className="type-caption inline-flex h-10 items-center gap-1 rounded-full border border-[#D4A72C]/40 bg-[#10171C]/80 px-4 font-semibold text-[#EFE3C2] backdrop-blur-md hover:border-[#F2D16B] transition"
            >
              <Share2 className="h-4 w-4 text-[#E5C158]" />
              <span>Share</span>
            </button>
          </div>

          {sharedToast && (
            <div className="type-caption rounded-2xl border border-[#34D399]/[0.28] bg-[#34D399]/[0.12] px-4 py-2 text-center text-emerald-200 backdrop-blur-md">
              {sharedToast}
            </div>
          )}

          <VelocityTiltCard maxTilt={4}>
          <header className="glass-emerald relative overflow-hidden rounded-3xl px-4 pt-6 pb-6 text-center">
            <GoldFiligree className="left-0 top-0 h-16 w-28" />
            <GoldFiligree className="right-0 top-0 h-16 w-28 -scale-x-100" />

            {bannerUrl && (() => {
              const bannerProps = buildResponsiveImageProps(bannerUrl, null, '(max-width: 480px) 92vw, 420px');
              return (
                <div className="relative z-10 mx-auto mb-4 aspect-[16/9] w-full overflow-hidden rounded-2xl border border-[#D4A72C]/45 bg-slate-950/80">
                  <img
                    src={bannerProps.src}
                    srcSet={bannerProps.srcSet}
                    sizes={bannerProps.sizes}
                    alt={`${shopName} banner`}
                    referrerPolicy="no-referrer"
                    decoding="async"
                    fetchPriority="high"
                    className="h-full w-full object-cover object-[50%_20%]"
                  />
                </div>
              );
            })()}

            <motion.div
              layoutId={`merchant-logo-${slug}`}
              className="relative z-20 mx-auto mb-3.5 flex h-24 w-24 items-center justify-center overflow-hidden rounded-3xl border-2 border-[#D4AF37]/65 bg-[#0A1412] p-2 shadow-[0_12px_32px_rgba(0,0,0,0.45)]"
            >
              {logoUrl && !logoFailed ? (() => {
                const logoProps = buildResponsiveImageProps(logoUrl, null, '96px');
                return (
                  <img
                    src={logoProps.src}
                    srcSet={logoProps.srcSet}
                    sizes={logoProps.sizes}
                    alt={`${shopName} logo`}
                    width={80}
                    height={80}
                    referrerPolicy="no-referrer"
                    decoding="async"
                    onError={() => setLogoFailed(true)}
                    className="h-full w-full object-contain"
                  />
                );
              })() : (
                <ParmsLogoMark className="h-16 w-16" />
              )}
            </motion.div>

            <div className="relative z-10 inline-flex items-center justify-center gap-2">
              <h1 className="type-display text-white drop-shadow">
                {shopName}
              </h1>
              <BadgeCheck className="h-5 w-5 shrink-0 text-[#E5C158]" />
            </div>

            <div className="relative z-10 mt-3 flex justify-center">
              <span className="inline-flex items-center gap-1 rounded-full border border-[#D4A72C]/45 bg-[#0B1115]/80 px-4 py-1 text-xs font-semibold tracking-wider text-[#EBD07D] uppercase">
                <ShieldCheck className="h-3.5 w-3.5 text-[#E5C158]" />
                {category}
                {city ? ` · ${city}` : ''} (Slot: {slug})
              </span>
            </div>

            <p className="relative z-10 mt-2.5 text-xs text-[#DCE8E0]">
              Tap. Connect. Grow.{city ? ` · ${city} Local Merchant` : ''}
            </p>

            {offerBanner && (
              <div className="relative z-10 mt-3 rounded-2xl border border-[#D4A72C]/45 bg-[#D4A72C]/20 px-3 py-2 text-xs font-semibold text-[#F6DF93]">
                <Sparkles className="mr-1 inline h-3.5 w-3.5" />
                {offerBanner}
              </div>
            )}
          </header>
          </VelocityTiltCard>

          <main className="space-y-3">
            {(isSuspended || holdBanner) && (
              <div className="flex items-start gap-2 rounded-2xl border border-rose-500/50 bg-rose-950/75 px-4 py-3 text-xs text-rose-100">
                <Lock className="h-4 w-4 shrink-0 text-rose-300 mt-0.5" />
                <span>{holdBanner || 'This shop hub is currently on hold (payment/status lock).'}</span>
              </div>
            )}

            {linkNotice && (
              <div className="rounded-2xl border border-amber-400/40 bg-amber-950/70 px-4 py-2 text-xs text-amber-100">
                {linkNotice}
              </div>
            )}

            {claimedSuccess && (
              <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#34D399]/[0.28] bg-[#34D399]/[0.12] px-4 py-2 text-xs text-emerald-100">
                <span>{claimedSuccess}</span>
                <button
                  type="button"
                  onClick={() => navigate('/login')}
                  className="shrink-0 rounded-lg bg-[#D4A72C] px-2 py-1 font-bold text-[#0B1115]"
                >
                  Login
                </button>
              </div>
            )}

            {error && (
              <div className="flex items-center justify-between gap-2 rounded-2xl border border-amber-400/40 bg-amber-950/70 px-4 py-2 text-xs text-amber-100">
                <span>{error}</span>
                <button
                  type="button"
                  onClick={() => fetchHub(true)}
                  disabled={retrying}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#D4A72C] px-2 py-1 font-bold text-[#0B1115]"
                >
                  <RefreshCw className={`h-3 w-3 ${retrying ? 'animate-spin' : ''}`} />
                  Retry
                </button>
              </div>
            )}

            {priorityItems.map((item) => item.render())}

            <SmartTapExtras
              shop={{
                ...shop,
                name: shopName,
                whatsapp_number: shop?.whatsapp_number,
                phone: shop?.phone || shop?.whatsapp_number,
                website_url: websiteHref,
                instagram_url: instaHref,
                facebook_url: facebookHref,
                maps_url: mapsHref,
                featured_videos: shop?.featured_videos || branding?.featured_videos || [],
                gallery_images: shop?.gallery_images || branding?.gallery_images || [],
              }}
            />

            <section className="rounded-3xl border border-[#D4A72C]/45 bg-[#10171C]/78 p-4 backdrop-blur-md space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h2 className="flex items-center gap-2 text-base font-bold text-white">
                  <Gift className="h-4 w-4 shrink-0 text-[#F2D16B]" /> Customer Loyalty &amp; Rewards
                </h2>
                <ElasticReaction
                  active={stamps > 0}
                  onClick={handleCollectStamp}
                  className="shrink-0 rounded-full bg-gradient-to-b from-[#F0CE68] to-[#C89B2B] px-4 py-2 text-xs font-extrabold text-[#0B1115]"
                >
                  + Stamp
                </ElasticReaction>
              </div>

              <div>
                <div className="text-xs font-semibold text-white">
                  Get 1 Stamp per Visit — <NumberRoll value={stamps} />/6 Stamps Collected!
                </div>
                <div className="text-xs text-[#C7D6CC]">
                  Next reward: Special Gift / Offer on 6th stamp!
                </div>
              </div>

              <div className="grid grid-cols-6 gap-1 sm:gap-1">
                {[1, 2, 3, 4, 5, 6].map((n) => {
                  const earned = n <= stamps;
                  return (
                    <motion.div
                      key={n}
                      animate={earned ? { scale: [1, 1.14, 1] } : { scale: 1 }}
                      transition={{ duration: 0.28, ease: 'easeOut' }}
                      className={`flex h-9 sm:h-11 items-center justify-center rounded-full text-xs font-bold ${
                        earned
                          ? 'border border-[#F2D16B] bg-gradient-to-b from-[#E5C158] to-[#A67C1E] text-[#080D11]'
                          : 'border border-dashed border-[#D4A72C]/50 bg-[#0B1115]/80 text-[#9BB0A3]'
                      }`}
                    >
                      {earned ? <Check className="h-4 w-4" /> : n}
                    </motion.div>
                  );
                })}
              </div>
            </section>

            <button
              type="button"
              onClick={() => setSpinOpen(true)}
              className="flex w-full items-center justify-between gap-3 rounded-3xl border border-[#D4A72C]/45 bg-[#10171C]/78 p-4 text-left backdrop-blur-md transition hover:border-[#F2D16B]"
            >
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[#D4A72C]/40 bg-[#0B1115] text-[#F2D16B]">
                  <Sparkles className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-base font-bold text-white">Spin &amp; Win Today&apos;s Offer</div>
                  <div className="text-xs text-[#C7D6CC] truncate">
                    {wonReward ? `Won: ${wonReward}` : 'Tap to try your luck on your visit'}
                  </div>
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-gradient-to-b from-[#F0CE68] to-[#C89B2B] px-4 py-2 text-xs font-extrabold text-[#0B1115]">
                Spin
              </span>
            </button>

            <form
              onSubmit={handleOfferSubmit}
              className="rounded-3xl border border-[#D4A72C]/40 bg-[#10171C]/82 p-4 backdrop-blur-md space-y-3"
            >
              <div className="flex items-center gap-2 text-base font-bold text-white">
                <Bell className="h-4 w-4 text-[#F2D16B]" /> Get Special Offers &amp; Updates
              </div>

              <label className="flex items-start gap-2 text-xs text-[#DCE8E0]">
                <input
                  type="checkbox"
                  checked={optIn}
                  onChange={(e) => setOptIn(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[#34D399]"
                />
                <span>I agree to receive updates on WhatsApp from {shopName}.</span>
              </label>

              <div className="flex gap-2">
                <div className="flex flex-1 items-center overflow-hidden rounded-2xl border border-[#D4A72C]/35 bg-[#0B1115]">
                  <span className="border-r border-[#D4A72C]/25 px-3 py-2 text-xs font-semibold text-[#9BB0A3]">
                    +91
                  </span>
                  <input
                    type="tel"
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    placeholder="Enter your mobile number"
                    className="w-full bg-transparent px-3 py-2 text-xs text-white placeholder:text-[#7E9688] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submittingLead}
                  className="shrink-0 rounded-2xl bg-gradient-to-b from-[#F0CE68] to-[#C89B2B] px-5 py-2 text-xs font-extrabold text-[#0B1115] disabled:opacity-60"
                >
                  {submittingLead ? '...' : 'Join'}
                </button>
              </div>

              {leadStatus && <p className="text-xs text-emerald-300">{leadStatus}</p>}
              <p className="text-xs text-[#9BB0A3]">
                We respect your privacy. Direct Google fallback. Unsubscribe in 1 click.
              </p>
            </form>
          </main>

          <footer className="border-t border-[#C9A23F]/25 pt-3 text-center text-xs text-[#C7D6CC] space-y-2">
            {showBranding && (
              <div>
                <div className="font-semibold text-[#EBD07D]">
                  Powered by Parms Group Company — smarttap.parmsgroup.in
                </div>
                <div className="text-[#9BB0A3]">
                  Parms SmartTap · Tap. Connect. Grow.
                </div>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] text-[#9CA3AF]">
              <Link to="/privacy" className="hover:text-[#34D399] transition">Privacy</Link>
              <span aria-hidden="true" className="text-white/20">·</span>
              <Link to="/terms" className="hover:text-[#34D399] transition">Terms</Link>
              <span aria-hidden="true" className="text-white/20">·</span>
              <Link to="/grievance" className="hover:text-[#34D399] transition">Grievance</Link>
              <span aria-hidden="true" className="text-white/20">·</span>
              <Link
                to={`/grievance?type=content_report&slot=${encodeURIComponent(slug)}`}
                className="text-[#E5C76B]/90 hover:text-[#E5C76B] underline underline-offset-2 transition"
              >
                Report Content
              </Link>
            </div>
          </footer>
        </div>
      </div>
      </StackRecedeShell>

      <AnimatePresence>
      {upiModalOpen && (
        <motion.div
          key="upi-modal"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-xs rounded-3xl border border-[#D4A72C]/60 bg-[#10171C]/95 p-4 space-y-3 text-slate-100 backdrop-blur-md"
          >
            <div className="flex items-center justify-between">
              <span className="text-base font-bold text-[#F2D16B]">Pay · {shopName}</span>
              <button
                type="button"
                onClick={() => setUpiModalOpen(false)}
                className="rounded-xl p-1.5 text-slate-300 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <label className="block space-y-1 text-xs text-[#C7D5CC]">
              <span>Amount (₹)</span>
              <input
                type="number"
                min="1"
                step="1"
                value={upiAmount}
                onChange={(e) => setUpiAmount(e.target.value)}
                placeholder="e.g. 2000"
                className="w-full rounded-2xl border border-[#D4A72C]/35 bg-[#0B1115] px-3 py-2 text-xs text-white focus:border-[#F2D16B] focus:outline-none"
              />
            </label>

            <ProgressButton
              state={
                checkoutState.loading
                  ? 'loading'
                  : checkoutState.info
                  ? 'success'
                  : checkoutState.error
                  ? 'error'
                  : 'idle'
              }
              idleContent="Pay Parms Direct (Bank Settlement)"
              loadingLabel="Creating Order..."
              successLabel="Order Ready"
              errorLabel="Retry Checkout"
              onClick={handleParmsDirectCheckout}
              className="w-full rounded-2xl bg-gradient-to-r from-[#F0CE68] to-[#C89B2B] py-2 text-xs font-extrabold text-[#0B1115] disabled:opacity-60"
            />

            {checkoutState.info && (
              <div className="rounded-2xl border border-[#34D399]/[0.28] bg-[#34D399]/[0.12] px-3 py-2 text-xs text-emerald-200">
                {checkoutState.info}
              </div>
            )}
            {checkoutState.error && (
              <div className="rounded-2xl border border-rose-500/40 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
                {checkoutState.error}
              </div>
            )}

            {upiId && (
              <div className="border-t border-[#D4A72C]/25 pt-3 space-y-2">
                <div className="text-xs uppercase tracking-wider text-[#9FB3A6]">
                  Optional Shop Owner UPI
                </div>
                <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#D4A72C]/35 bg-[#0B1115] px-3 py-2 text-xs">
                  <span className="font-mono text-emerald-300 truncate">{upiId}</span>
                  <button
                    type="button"
                    onClick={handleCopyUpi}
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#D4A72C]/20 px-2 py-1 text-xs text-[#F2D16B]"
                  >
                    {copiedUpi ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedUpi ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleOpenUpi}
                  className="flex w-full items-center justify-center rounded-2xl border border-[#D4A72C]/50 bg-[#141D24] py-2 text-xs font-bold text-[#F2D16B]"
                >
                  Open PhonePe / GPay (Owner UPI)
                </button>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      <AnimatePresence>
      {spinOpen && (
        <motion.div
          key="spin-modal"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-xs rounded-3xl border border-[#D4A72C]/60 bg-[#10171C]/95 p-4 text-center backdrop-blur-md space-y-4"
          >
            <div className="flex items-center justify-between">
              <span className="text-base font-bold text-[#F2D16B]">Spin &amp; Win</span>
              <button
                type="button"
                onClick={() => setSpinOpen(false)}
                className="rounded-xl p-1.5 text-slate-300 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mx-auto flex h-36 w-36 items-center justify-center rounded-full border-4 border-[#D4A72C] bg-[#0B1115] shadow-inner">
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
              <div className="rounded-2xl border border-[#34D399]/[0.28] bg-[#34D399]/[0.12] px-3 py-2 text-xs font-bold text-emerald-200">
                You unlocked: {wonReward}
              </div>
            ) : (
              <p className="text-xs text-[#C7D5CC]">Tap below to spin for today&apos;s merchant perk.</p>
            )}

            <button
              type="button"
              onClick={handleSpin}
              disabled={spinning}
              className="w-full rounded-2xl bg-gradient-to-r from-[#F0CE68] to-[#C89B2B] py-2 text-xs font-extrabold text-[#0B1115] disabled:opacity-60"
            >
              {spinning ? 'Spinning...' : wonReward ? 'Spin Again' : 'Spin Wheel'}
            </button>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>
    </div>
    </SkeletonHandoff>
  );
}