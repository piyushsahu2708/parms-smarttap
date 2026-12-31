import { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  Download,
  ExternalLink,
  Globe,
  Home,
  KeyRound,
  Link2,
  Lock,
  LogOut,
  MapPin,
  MessageCircle,
  MessageSquareWarning,
  Nfc,
  Phone,
  QrCode,
  Radio,
  Save,
  Send,
  Settings,
  Share2,
  ShieldCheck,
  Sparkles,
  Star,
  TrendingUp,
  Video,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import api from '../api';
import ParmsLogoMark from '../components/ParmsLogoMark';
import DualQRCard from '../components/DualQRCard';
import BrandingEditor from '@/components/owner/BrandingEditor';
import FollowupDueList from '@/components/owner/FollowupDueList';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';

const ACTIVE_SHOP_STORAGE_KEY = 'parms_active_shop_id';

const CATEGORY_OPTIONS = [
  { value: 'hospital', label: 'Hospital' },
  { value: 'clinic', label: 'Clinic / Doctor' },
  { value: 'restaurant', label: 'Restaurant / Cafe' },
  { value: 'retail', label: 'Retail / Cloth Store' },
  { value: 'gym', label: 'Gym / Fitness' },
  { value: 'salon', label: 'Salon / Spa' },
  { value: 'other', label: 'Other (Custom likhein)' },
];

function resolvePath(path) {
  const base = (api?.defaults?.baseURL || '').replace(/\/+$/, '');
  if (base.endsWith('/api')) return path;
  return path.startsWith('/api/') ? path : `/api${path.startsWith('/') ? '' : '/'}${path}`;
}

function withShopQuery(path, shopId) {
  if (!shopId) return path;
  const sep = path.includes('?') ? '&' : '?';
  return `${path}${sep}shop_id=${encodeURIComponent(shopId)}`;
}

function normalizeUrlInput(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (/^(upi:|mailto:|tel:)/i.test(trimmed)) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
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

const TAB_TRIGGER_CLASS =
  'rounded-lg px-3 py-2 text-xs font-semibold text-slate-300 transition ' +
  'data-[state=inactive]:text-slate-300 data-[state=inactive]:hover:text-white ' +
  'data-[state=active]:bg-emerald-500/18 data-[state=active]:text-emerald-300 ' +
  'data-[state=active]:border data-[state=active]:border-emerald-400/40 data-[state=active]:shadow-none';

export default function OwnerDashboard() {
  const navigate = useNavigate();
  const loadedRef = useRef(false);
  const [activeTab, setActiveTab] = useState('home');
  const [ownedShops, setOwnedShops] = useState([]);
  const [activeShopId, setActiveShopId] = useState(() => localStorage.getItem(ACTIVE_SHOP_STORAGE_KEY) || '');
  const [allShopsSummary, setAllShopsSummary] = useState(false);
  const [shop, setShop] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [writingNfc, setWritingNfc] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [isAdminUser, setIsAdminUser] = useState(false);
  const [copiedKey, setCopiedKey] = useState('');

  // Access Token self-claim state
  const [accessTokenInput, setAccessTokenInput] = useState('');
  const [claimingToken, setClaimingToken] = useState(false);
  const [claimResult, setClaimResult] = useState(null);

  const [selectedCategory, setSelectedCategory] = useState('other');
  const [customCategory, setCustomCategory] = useState('');

  const [ownerRequests, setOwnerRequests] = useState([]);
  const [feedbackList, setFeedbackList] = useState([]);
  const [loadingFeedback, setLoadingFeedback] = useState(false);
  const [resolvingId, setResolvingId] = useState(null);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [reviewReqUrl, setReviewReqUrl] = useState('');
  const [reviewReqReason, setReviewReqReason] = useState('');
  const [submittingReq, setSubmittingReq] = useState(false);

  const [form, setForm] = useState({
    name: '',
    username: '',
    account_email: '',
    business_category: '',
    city: '',
    plan_tier: 'starter',
    offer_banner: '',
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
    show_parms_branding: true,
  });

  const syncCategoryState = (rawCategory) => {
    const incomingCat = String(rawCategory || '').trim();
    const isPreset = CATEGORY_OPTIONS.some(
      (opt) => opt.value !== 'other' && opt.value === incomingCat.toLowerCase()
    );
    setSelectedCategory(isPreset ? incomingCat.toLowerCase() : 'other');
    setCustomCategory(isPreset ? '' : incomingCat);
  };

  const syncShopState = (data) => {
    setShop(data);
    if (data?.id) {
      const sid = String(data.id);
      setActiveShopId(sid);
      localStorage.setItem(ACTIVE_SHOP_STORAGE_KEY, sid);
    }
    syncCategoryState(data?.business_category);
    setForm({
      name: data?.name || '',
      username: data?.username || '',
      account_email: data?.account_email || '',
      business_category: data?.business_category || '',
      city: data?.city || '',
      plan_tier: data?.plan_tier || 'starter',
      offer_banner: data?.offer_banner || '',
      google_review_url: data?.google_review_url || '',
      website_url: data?.website_url || '',
      whatsapp_number: data?.whatsapp_number || '',
      upi_link: data?.upi_link || '',
      instagram_url: data?.instagram_url || '',
      linkedin_url: data?.linkedin_url || '',
      youtube_url: data?.youtube_url || '',
      facebook_url: data?.facebook_url || '',
      x_url: data?.x_url || data?.twitter_url || '',
      maps_url: data?.maps_url || data?.google_maps_url || '',
      show_parms_branding: data?.show_parms_branding !== false,
    });
  };

  const loadOwnerRequests = async (headers, shopId) => {
    try {
      const res = await api.get(resolvePath(withShopQuery('/owner/requests/', shopId)), { headers });
      setOwnerRequests(Array.isArray(res.data) ? res.data : []);
    } catch {
      setOwnerRequests([]);
    }
  };

  const loadFeedbackInbox = async (slotCodeForApi, shopId) => {
    const code = (slotCodeForApi || '').trim().toLowerCase();
    if (!code) return;
    setLoadingFeedback(true);
    try {
      const token = localStorage.getItem('parms_access_token');
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await api.get(resolvePath(withShopQuery(`/owner/shops/${code}/feedback/`, shopId)), {
        headers,
      });
      setFeedbackList(Array.isArray(res.data) ? res.data : []);
    } catch {
      setFeedbackList([]);
    } finally {
      setLoadingFeedback(false);
    }
  };

  const selectShopById = async (targetShopId) => {
    const token = localStorage.getItem('parms_access_token');
    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await api.get(resolvePath(withShopQuery('/owner/shop/', targetShopId)), { headers });
      syncShopState(res.data);
      setOwnedShops((prev) => prev.map((s) => (s.id === res.data.id ? res.data : s)));
      await loadOwnerRequests(headers, res.data.id);
      const code = (res.data?.card_code || res.data?.code || '').trim().toLowerCase();
      if (code) {
        await loadFeedbackInbox(code, res.data.id);
      } else {
        setFeedbackList([]);
      }
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Selected shop load nahi ho paya.');
    }
  };

  const handleClaimStandByToken = async (e) => {
    e.preventDefault();
    const cleanToken = accessTokenInput.trim().toUpperCase();
    if (!cleanToken) return;
    setClaimingToken(true);
    setErrorMsg('');
    setStatusMsg('');
    setClaimResult(null);
    try {
      const token = localStorage.getItem('parms_access_token');
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await api.post(
        resolvePath('/owner/slots/claim/'),
        { access_token: cleanToken },
        { headers }
      );
      const data = res?.data || {};
      setClaimResult(data);
      setAccessTokenInput('');
      setStatusMsg(data.detail || `Stand ${data.slot_code} activated!`);
      toast.success(data.detail || 'Stand activated successfully.');

      const listRes = await api.get(resolvePath('/owner/shops/'), { headers }).catch(() => ({ data: [] }));
      const shopsArr = Array.isArray(listRes.data) ? listRes.data : [];
      setOwnedShops(shopsArr);

      if (data.shop) {
        syncShopState(data.shop);
        const code = (data.shop.card_code || data.slot_code || '').trim().toLowerCase();
        if (code) {
          await loadFeedbackInbox(code, data.shop.id);
        }
      }
      setActiveTab('qr');
    } catch (err) {
      if (err?.response?.status === 401) {
        handleLogout();
        return;
      }
      const msg = err?.response?.data?.detail || 'Invalid or already claimed access token.';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setClaimingToken(false);
    }
  };

  const handleToggleResolveFeedback = async (item) => {
    if (!item?.id) return;
    setResolvingId(item.id);
    try {
      const token = localStorage.getItem('parms_access_token');
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const nextResolved = !item.is_resolved;
      const res = await api.post(
        resolvePath(`/owner/feedback/${item.id}/resolve/`),
        { is_resolved: nextResolved },
        { headers }
      );
      const updatedState =
        typeof res?.data?.is_resolved === 'boolean' ? res.data.is_resolved : nextResolved;
      setFeedbackList((prev) =>
        prev.map((fb) => (fb.id === item.id ? { ...fb, is_resolved: updatedState } : fb))
      );
      toast.success(updatedState ? 'Feedback resolved.' : 'Feedback reopened.');
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Feedback update nahi ho paya.');
    } finally {
      setResolvingId(null);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('parms_access_token');
    localStorage.removeItem('parms_refresh_token');
    localStorage.removeItem('parms_role');
    localStorage.removeItem(ACTIVE_SHOP_STORAGE_KEY);
    sessionStorage.removeItem('parms_admin_verified_token');
    navigate('/login', { replace: true });
  };

  useEffect(() => {
    const token = localStorage.getItem('parms_access_token');
    if (!token) {
      navigate('/login', { replace: true });
      return;
    }

    if (loadedRef.current) return;
    loadedRef.current = true;

    let active = true;
    const headers = { Authorization: `Bearer ${token}` };

    const loadOwnerShop = async () => {
      setLoading(true);
      setErrorMsg('');

      if (hasAdminClaims(token)) {
        try {
          await api.get(resolvePath('/admin/shops/'), { headers });
          if (active) navigate('/admin', { replace: true });
          return;
        } catch (adminErr) {
          if (adminErr?.response?.status !== 403 && active) {
            setIsAdminUser(true);
          }
        }
      }

      try {
        const listRes = await api.get(resolvePath('/owner/shops/'), { headers }).catch(() => ({ data: [] }));
        const shopsArr = Array.isArray(listRes.data) ? listRes.data : [];
        if (active) setOwnedShops(shopsArr);

        const savedId = localStorage.getItem(ACTIVE_SHOP_STORAGE_KEY) || '';
        const preferredShop =
          shopsArr.find((s) => String(s.id) === String(savedId)) || shopsArr[0] || null;

        const shopRes = await api.get(
          resolvePath(withShopQuery('/owner/shop/', preferredShop?.id || savedId || '')),
          { headers }
        );
        if (!active) return;
        syncShopState(shopRes.data);
        await loadOwnerRequests(headers, shopRes.data.id);
        const code = (shopRes.data?.card_code || shopRes.data?.code || '').trim().toLowerCase();
        if (code) {
          await loadFeedbackInbox(code, shopRes.data.id);
        }
      } catch (err) {
        if (!active) return;
        const statusCode = err?.response?.status;
        if (statusCode === 401) {
          handleLogout();
          return;
        }

        try {
          await api.get(resolvePath('/admin/shops/'), { headers });
          if (active) navigate('/admin', { replace: true });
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
  }, [navigate]);

  const rawSlotCode = (shop?.card_code || shop?.code || '').trim().toLowerCase();
  const hasAssignedSlot = Boolean(rawSlotCode);
  const slotCode = rawSlotCode || 'unassigned';
  const reviewLocked = shop?.review_url_locked !== false;

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://parms-smarttap.vercel.app';
  const apiBase = (api?.defaults?.baseURL || 'http://127.0.0.1:8000/api').replace(/\/+$/, '');
  const publicHubUrl = hasAssignedSlot
    ? shop?.public_hub_url || `${origin}/s/${rawSlotCode}`
    : '';
  const reviewHelperUrl = hasAssignedSlot ? `${origin}/r/${rawSlotCode}` : '';
  const reviewUrl = hasAssignedSlot
    ? shop?.review_redirect_url || `${apiBase}/hub/${rawSlotCode}/review/`
    : '';
  const hubQrImageUrl = hasAssignedSlot
    ? `https://api.qrserver.com/v1/create-qr-code/?size=320x320&margin=12&data=${encodeURIComponent(
        publicHubUrl
      )}`
    : '';

  const shopHubViews = Number(shop?.hub_views_count ?? shop?.hub_views ?? 0);
  const shopReviewClicks = Number(shop?.review_clicks_count ?? shop?.review_clicks ?? 0);
  const totalHubViews = allShopsSummary
    ? ownedShops.reduce((sum, s) => sum + Number(s.hub_views_count ?? s.hub_views ?? 0), 0)
    : shopHubViews;
  const totalReviewClicks = allShopsSummary
    ? ownedShops.reduce((sum, s) => sum + Number(s.review_clicks_count ?? s.review_clicks ?? 0), 0)
    : shopReviewClicks;
  const conversionRate =
    totalHubViews > 0 ? Math.round((totalReviewClicks / totalHubViews) * 100) : 0;
  const openFeedbackCount = feedbackList.filter((fb) => !fb.is_resolved).length;

  const activeShopPayload = {
    ...(shop || {}),
    code: hasAssignedSlot ? rawSlotCode : 'pt-003',
    name: form.name || shop?.name || 'Shop Owner',
    category:
      selectedCategory === 'other'
        ? (customCategory || '').trim() || 'Local Business'
        : selectedCategory,
    google_review_url: form.google_review_url,
    offer_banner: form.offer_banner,
    gallery_images: shop?.gallery_images || [],
    featured_videos: shop?.featured_videos || [],
    branding: {
      ...(shop?.branding || {}),
      banner_url: shop?.branding?.banner_url || shop?.banner_url || '',
      logo_url: shop?.branding?.logo_url || shop?.logo_url || '',
      promo_text: shop?.branding?.promo_text || form.offer_banner || '',
      review_templates: shop?.branding?.review_templates || [],
      require_phone_on_review: Boolean(shop?.branding?.require_phone_on_review),
      gallery_images: shop?.gallery_images || shop?.branding?.gallery_images || [],
      featured_videos: shop?.featured_videos || shop?.branding?.featured_videos || [],
    },
  };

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
      const token = localStorage.getItem('parms_access_token');
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const { google_review_url: _ignoredReviewUrl, username: _ignoredUser, ...restForm } = form;
      const finalCategory =
        selectedCategory === 'other'
          ? (customCategory || '').trim() || 'other'
          : selectedCategory;

      const payload = {
        ...restForm,
        shop_id: shop?.id || activeShopId || undefined,
        name: (form.name || '').trim(),
        city: (form.city || '').trim(),
        business_category: finalCategory,
        account_email: (form.account_email || '').trim(),
        whatsapp_number: (form.whatsapp_number || '').trim(),
        upi_link: (form.upi_link || '').trim(),
        offer_banner: (form.offer_banner || '').trim(),
        website_url: normalizeUrlInput(form.website_url),
        instagram_url: normalizeUrlInput(form.instagram_url),
        linkedin_url: normalizeUrlInput(form.linkedin_url),
        youtube_url: normalizeUrlInput(form.youtube_url),
        facebook_url: normalizeUrlInput(form.facebook_url),
        x_url: normalizeUrlInput(form.x_url),
        maps_url: normalizeUrlInput(form.maps_url),
      };
      const res = await api.patch(resolvePath(withShopQuery('/owner/shop/', shop?.id)), payload, {
        headers,
      });
      syncShopState(res.data);
      setOwnedShops((prev) => prev.map((s) => (s.id === res.data.id ? res.data : s)));
      setStatusMsg('Changes saved & live stand updated.');
      toast.success('Changes saved & live stand updated.');
    } catch (err) {
      if (err?.response?.status === 401) {
        handleLogout();
        return;
      }
      const data = err?.response?.data;
      const msg =
        data?.detail ||
        (typeof data === 'object' && data
          ? Object.entries(data)
              .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`)
              .join(' | ')
          : 'Save karne mein error aaya.');
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleBrandingSaved = (updated) => {
    setShop((prev) => {
      const next = {
        ...(prev || {}),
        ...(updated || {}),
        gallery_images: updated?.gallery_images ?? prev?.gallery_images ?? [],
        featured_videos: updated?.featured_videos ?? prev?.featured_videos ?? [],
        branding: {
          ...(prev?.branding || {}),
          ...(updated?.branding || {}),
        },
      };
      if (updated?.name) {
        const nextCat = updated.category || form.business_category;
        syncCategoryState(nextCat);
        setForm((f) => ({
          ...f,
          name: updated.name,
          business_category: nextCat,
          google_review_url: updated.google_review_url ?? f.google_review_url,
          offer_banner: updated?.branding?.promo_text ?? f.offer_banner,
          show_parms_branding:
            typeof updated?.white_label_footer === 'boolean'
              ? !updated.white_label_footer
              : f.show_parms_branding,
        }));
      }
      return next;
    });
  };

  const handleSubmitReviewRequest = async (e) => {
    e.preventDefault();
    setSubmittingReq(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const token = localStorage.getItem('parms_access_token');
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      await api.post(
        resolvePath(withShopQuery('/owner/requests/', shop?.id)),
        {
          shop_id: shop?.id,
          requested_value: normalizeUrlInput(reviewReqUrl),
          reason: reviewReqReason.trim(),
        },
        { headers }
      );
      setReviewReqUrl('');
      setReviewReqReason('');
      setShowReviewModal(false);
      setStatusMsg('Google Review URL change request admin ko bhej di gayi hai.');
      toast.success('Review URL change request sent to admin.');
      await loadOwnerRequests(headers, shop?.id);
    } catch (err) {
      if (err?.response?.status === 401) {
        handleLogout();
        return;
      }
      const msg = err?.response?.data?.detail || 'Request submit nahi ho payi.';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSubmittingReq(false);
    }
  };

  const handleCopy = async (text, key) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      toast.success('Link copied to clipboard.');
      window.setTimeout(() => setCopiedKey(''), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleWriteNfc = async () => {
    setErrorMsg('');
    setStatusMsg('');
    if (!hasAssignedSlot) {
      setErrorMsg('Pehle Access Token se stand link karo, uske baad NFC write hoga.');
      return;
    }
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
      toast.success('NTAG213 tag written successfully.');
    } catch (err) {
      setErrorMsg(err?.message || 'NFC write cancel ya fail ho gaya. Tag ko phone ke paas rakho.');
    } finally {
      setWritingNfc(false);
    }
  };

  const weeklyBars = [
    { day: 'Mon', taps: Math.max(20, totalHubViews * 2), clicks: Math.max(8, totalReviewClicks * 2) },
    { day: 'Tue', taps: 42, clicks: 19 },
    { day: 'Wed', taps: 58, clicks: 27 },
    { day: 'Thu', taps: 34, clicks: 15 },
    { day: 'Fri', taps: 76, clicks: 39 },
    { day: 'Sat', taps: 92, clicks: 48 },
    { day: 'Sun', taps: 64, clicks: 31 },
  ];
  const maxBar = Math.max(...weeklyBars.map((b) => b.taps), 1);
  const pendingReviewReq = ownerRequests.find(
    (r) => r.request_type === 'review_url_change' && r.status === 'pending'
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-[#070D17] flex items-center justify-center text-emerald-300 text-sm tracking-wide">
        Loading Parms SmartTap Owner Studio...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#070D17] text-slate-100 pb-24">
      <div className="mx-auto max-w-5xl px-4 pt-4 space-y-4">
        <header className="flex items-center justify-between rounded-2xl border border-slate-800 bg-[#0D1624]/95 px-4 py-3 backdrop-blur shadow-lg shadow-black/25">
          <div className="flex items-center gap-2.5">
            <ParmsLogoMark className="h-9 w-9" />
            <div>
              <div className="text-sm font-extrabold tracking-[0.14em] text-white leading-none">
                PARMS
              </div>
              <div className="text-[10px] font-semibold tracking-[0.18em] text-[#E5B93C] mt-0.5">
                SMARTTAP
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {ownedShops.length > 1 && (
              <select
                value={shop?.id || activeShopId || ''}
                onChange={(e) => selectShopById(e.target.value)}
                aria-label="Switch business"
                className="rounded-xl border border-emerald-500/40 bg-[#121E30] px-2.5 py-1.5 text-xs font-semibold text-emerald-200 focus:outline-none"
              >
                {ownedShops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.card_code || 'pending'})
                  </option>
                ))}
              </select>
            )}
            <Badge
              variant="outline"
              className="hidden sm:inline-flex border-emerald-400/40 bg-emerald-500/12 text-emerald-300 font-medium"
            >
              Slot: {slotCode}
            </Badge>
            <button
              type="button"
              onClick={() => setActiveTab('analytics')}
              className="relative rounded-xl border border-slate-700 bg-[#121E30] p-2 text-emerald-300 hover:border-emerald-400/40 hover:bg-[#18283F]"
              aria-label="Notifications"
            >
              <Bell className="h-4 w-4" />
              {openFeedbackCount > 0 && (
                <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-amber-400 ring-2 ring-[#121E30]" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-emerald-400/60 bg-[#13253B] text-xs font-bold text-emerald-200 hover:border-emerald-300"
              title="Account Settings"
            >
              {(form.name || 'P').slice(0, 1).toUpperCase()}
            </button>
          </div>
        </header>

        {!hasAssignedSlot && (
          <form
            onSubmit={handleClaimStandByToken}
            className="rounded-2xl border border-[#D4A72C]/50 bg-[#0E1B2B] p-4 space-y-2.5"
          >
            <div className="flex items-center gap-2 text-xs font-bold text-[#F2D16B]">
              <KeyRound className="h-4 w-4" /> Activate Your Stand with Access Token
            </div>
            <p className="text-[11px] text-slate-300">
              Stand ke peeche sticker par likha Access Token daalein — dono QR codes (Review &amp; Social Hub) unlock ho jayenge.
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                required
                value={accessTokenInput}
                onChange={(e) => setAccessTokenInput(e.target.value.toUpperCase())}
                placeholder="e.g. PT05-9K4M-2X"
                className="flex-1 rounded-xl border border-[#D4A72C]/40 bg-[#070D17] px-3 py-2 text-xs font-mono uppercase text-white focus:border-[#F2D16B] focus:outline-none"
              />
              <button
                type="submit"
                disabled={claimingToken}
                className="rounded-xl bg-gradient-to-r from-[#F0CE68] to-[#C89B2B] px-4 py-2 text-xs font-extrabold text-[#071B13] disabled:opacity-60"
              >
                {claimingToken ? 'Activating...' : 'Claim Stand'}
              </button>
            </div>
          </form>
        )}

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

        {claimResult && (
          <div className="rounded-xl border border-emerald-400/40 bg-emerald-950/40 px-3.5 py-2.5 text-xs text-emerald-100 space-y-1">
            <div className="font-bold">Activated Slot: {claimResult.slot_code}</div>
            <div className="break-all">Hub QR URL: {claimResult.hub_url}</div>
            <div className="break-all">Review QR URL: {claimResult.review_qr_url}</div>
          </div>
        )}

        {activeTab === 'home' && (
          <div className="mx-auto max-w-md space-y-4">
            <section className="rounded-2xl border border-slate-800 bg-gradient-to-br from-[#132236] via-[#0E1726] to-[#0A111D] p-4 shadow-xl">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h1 className="text-xl font-bold text-white">
                    Namaste, {form.name || 'Shop Owner'}
                  </h1>
                  <p className="text-xs text-slate-300 mt-0.5">
                    Slot:{' '}
                    <span className="text-emerald-300 font-semibold">{slotCode}</span> ·{' '}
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
                {hasAssignedSlot ? (
                  <div className="flex flex-col items-end gap-1.5">
                    <a
                      href={publicHubUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/40 bg-emerald-500/12 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20"
                    >
                      Live Hub <ExternalLink className="h-3 w-3" />
                    </a>
                    <Link
                      to={`/r/${rawSlotCode}`}
                      className="inline-flex items-center gap-1 rounded-xl border border-[#D4A72C]/40 bg-[#D4A72C]/12 px-2.5 py-1 text-[10px] font-semibold text-[#F2D16B] hover:bg-[#D4A72C]/20"
                    >
                      Review Helper
                    </Link>
                  </div>
                ) : (
                  <span className="rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] text-slate-300">
                    Pending Slot
                  </span>
                )}
              </div>

              {ownedShops.length > 1 && (
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {ownedShops.map((s) => {
                    const isSelected = !allShopsSummary && Number(s.id) === Number(shop?.id);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          setAllShopsSummary(false);
                          selectShopById(s.id);
                        }}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold border transition ${
                          isSelected
                            ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                            : 'border-slate-700 bg-[#0D1624] text-slate-300 hover:text-white'
                        }`}
                      >
                        <Building2 className="h-3 w-3" /> {s.name} · {s.card_code || '—'}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setAllShopsSummary((prev) => !prev)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold border transition ${
                      allShopsSummary
                        ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                        : 'border-slate-700 bg-[#0D1624] text-slate-400 hover:text-white'
                    }`}
                  >
                    All ({ownedShops.length})
                  </button>
                </div>
              )}

              <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/12 px-2.5 py-1 text-emerald-300 font-medium">
                  <Crown className="h-3 w-3" /> {shop?.status || 'pending'}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-[#121E30] px-2.5 py-1 text-teal-200 font-medium capitalize">
                  <Sparkles className="h-3 w-3" /> {form.plan_tier} Tier
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTab('settings')}
                  className="inline-flex items-center gap-1 rounded-full border border-[#D4A72C]/60 bg-[#E5B93C] px-2.5 py-1 text-slate-950 font-semibold hover:bg-[#F2D16B]"
                >
                  <Zap className="h-3 w-3" /> Upgrade to Growth
                </button>
              </div>
            </section>

            <section className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-emerald-300 flex items-center gap-1.5">
                  <TrendingUp className="h-4 w-4" />{' '}
                  {allShopsSummary ? 'Combined Activity (All Shops)' : 'Live Activity & Stand Status'}
                </h2>
                <span className="text-[11px] font-medium text-slate-300">{conversionRate}% CTR</span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-800 bg-[#121E30] p-3">
                  <div className="text-[11px] text-slate-400">Hub Taps</div>
                  <div className="mt-1 text-2xl font-extrabold text-white">{totalHubViews}</div>
                  <div className="mt-1 text-[11px] text-emerald-400">Live NFC &amp; QR</div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-[#121E30] p-3">
                  <div className="text-[11px] text-slate-400">Google Reviews</div>
                  <div className="mt-1 text-2xl font-extrabold text-[#F2D16B]">{totalReviewClicks}</div>
                  <div className="mt-1 text-[11px] text-slate-400">Tracked redirects</div>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-teal-500/25 bg-gradient-to-r from-[#0F2433] to-[#121E30] px-3.5 py-2.5">
                <div className="flex items-center gap-2.5">
                  <Radio className="h-4 w-4 text-emerald-400" />
                  <div>
                    <div className="text-xs font-semibold text-white">NTAG213 Stand</div>
                    <div className="text-[11px] text-slate-400">
                      {hasAssignedSlot ? `Slot ${rawSlotCode} · Ready` : 'Claim access token to link'}
                    </div>
                  </div>
                </div>
                <span className="rounded-lg border border-emerald-500/40 bg-emerald-500/12 px-2 py-1 text-[10px] font-semibold text-emerald-300">
                  {hasAssignedSlot ? 'READY' : 'PENDING'}
                </span>
              </div>
            </section>

            <section className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-2.5">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Quick Actions
              </h2>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setActiveTab('links')}
                  className="flex items-center gap-2 rounded-xl border border-slate-800 bg-[#121E30] px-3 py-2.5 text-xs font-semibold text-white hover:border-emerald-400/50"
                >
                  <Link2 className="h-4 w-4 text-emerald-400" /> Edit Links &amp; Brand
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('qr')}
                  className="flex items-center gap-2 rounded-xl border border-slate-800 bg-[#121E30] px-3 py-2.5 text-xs font-semibold text-white hover:border-emerald-400/50"
                >
                  <QrCode className="h-4 w-4 text-teal-300" /> View QR Kit
                </button>
                {hasAssignedSlot ? (
                  <a
                    href={reviewHelperUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-2 rounded-xl border border-slate-800 bg-[#121E30] px-3 py-2.5 text-xs font-semibold text-white hover:border-emerald-400/50"
                  >
                    <ExternalLink className="h-4 w-4 text-emerald-400" /> Test Review Page
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowReviewModal(true)}
                    className="flex items-center gap-2 rounded-xl border border-slate-800 bg-[#121E30] px-3 py-2.5 text-xs font-semibold text-amber-200"
                  >
                    <Lock className="h-4 w-4" /> Request Review URL
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveTab('analytics')}
                  className="flex items-center gap-2 rounded-xl border border-slate-800 bg-[#121E30] px-3 py-2.5 text-xs font-semibold text-white hover:border-emerald-400/50"
                >
                  <Clock className="h-4 w-4 text-[#F2D16B]" /> Follow-Ups &amp; Stats
                </button>
              </div>
            </section>
          </div>
        )}

        {activeTab === 'qr' && (
          <div className="mx-auto max-w-md space-y-4">
            {!hasAssignedSlot ? (
              <div className="rounded-2xl border border-slate-800 bg-[#0E1726] p-6 text-center text-xs text-slate-400">
                QR Kit Access Token claim karne ke baad unlock hoga.
              </div>
            ) : (
              <>
                <section className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h1 className="text-lg font-bold text-white">Your SmartTap QR Print Kit</h1>
                      <p className="text-xs text-slate-400">Slot: {rawSlotCode} · Dual-QR Table Stand</p>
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
                    slotCode={rawSlotCode}
                    hubUrl={publicHubUrl}
                    reviewUrl={reviewUrl}
                  />
                </section>

                <section className="rounded-2xl border border-teal-500/30 bg-[#0E1726] p-4 space-y-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="flex items-center gap-2 text-base font-bold text-white">
                        <Nfc className="h-4 w-4 text-teal-300" /> QR Code &amp; NFC Write Prep
                      </h2>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {form.name || 'Shop'} · Slot {rawSlotCode}
                      </p>
                    </div>
                    <span className="rounded-full border border-teal-400/35 bg-teal-500/15 px-2.5 py-1 text-[11px] font-semibold text-teal-200">
                      NTAG213 Ready
                    </span>
                  </div>

                  <div className="flex flex-col items-center rounded-2xl bg-white p-4">
                    <img
                      src={hubQrImageUrl}
                      alt={`Hub QR for ${rawSlotCode}`}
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
                      download={`parms-${rawSlotCode}-hub-qr.png`}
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
              </>
            )}
          </div>
        )}

        {activeTab === 'links' && (
          <Tabs defaultValue="links" className="w-full space-y-4">
            <TabsList className="grid w-full max-w-md grid-cols-2 h-auto p-1 rounded-xl bg-[#0D1624] border border-slate-800">
              <TabsTrigger value="links" className={TAB_TRIGGER_CLASS}>
                Instant Links
              </TabsTrigger>
              <TabsTrigger value="branding" className={TAB_TRIGGER_CLASS}>
                Branding &amp; Templates
              </TabsTrigger>
            </TabsList>

            <TabsContent value="links" className="space-y-4">
              <div className="mx-auto max-w-md space-y-4">
                <form
                  onSubmit={handleSave}
                  className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-3.5"
                >
                  <div>
                    <h1 className="text-lg font-bold text-white">Instant Link Management</h1>
                    <p className="text-xs text-slate-400">
                      Updates live on {form.name || 'your stand'} immediately (priority order).
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-xs font-medium text-[#F2D16B]">
                        <Star className="h-3.5 w-3.5" /> 1. Google Review URL
                      </span>
                      <button
                        type="button"
                        disabled={Boolean(pendingReviewReq)}
                        onClick={() => {
                          setReviewReqUrl(form.google_review_url || '');
                          setShowReviewModal(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-950/35 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-900/40 disabled:opacity-60"
                      >
                        <Lock className="h-3 w-3" />
                        {pendingReviewReq ? 'Request Pending' : 'Request Change'}
                      </button>
                    </div>
                    <input
                      type="url"
                      value={form.google_review_url}
                      readOnly={reviewLocked}
                      placeholder="https://g.page/r/..."
                      className="w-full rounded-xl border border-slate-700/80 bg-[#070D17]/80 px-3 py-2.5 text-sm text-slate-300 focus:outline-none"
                    />
                    <p className="text-[11px] text-slate-400">
                      Google Review URL directly edit nahi hota — change ke liye Admin approval request bhejein.
                    </p>
                  </div>

                  <label className="block space-y-1">
                    <span className="flex items-center gap-1.5 text-xs font-medium text-cyan-300">
                      <Globe className="h-3.5 w-3.5" /> 2. Website URL
                    </span>
                    <input
                      type="text"
                      value={form.website_url}
                      onChange={handleField('website_url')}
                      placeholder="https://yourbusiness.com"
                      className="w-full rounded-xl border border-slate-700/80 bg-[#070D17] px-3 py-2.5 text-sm text-white focus:border-emerald-400 focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="flex items-center gap-1.5 text-xs font-medium text-emerald-400">
                      <MessageCircle className="h-3.5 w-3.5" /> 3. WhatsApp Business Number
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
                    <span className="flex items-center gap-1.5 text-xs font-medium text-sky-400">
                      <Wallet className="h-3.5 w-3.5" /> 4. Optional Shop UPI ID (Customer-to-Shop)
                    </span>
                    <input
                      type="text"
                      value={form.upi_link}
                      onChange={handleField('upi_link')}
                      placeholder="shopname@okaxis (direct Parms bank settlement via checkout)"
                      className="w-full rounded-xl border border-slate-700/80 bg-[#070D17] px-3 py-2.5 text-sm text-white focus:border-emerald-400 focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="flex items-center gap-1.5 text-xs font-medium text-pink-400">
                      <Camera className="h-3.5 w-3.5" /> 5. Instagram Profile
                    </span>
                    <input
                      type="text"
                      value={form.instagram_url}
                      onChange={handleField('instagram_url')}
                      placeholder="https://instagram.com/yourshop"
                      className="w-full rounded-xl border border-slate-700/80 bg-[#070D17] px-3 py-2.5 text-sm text-white focus:border-emerald-400 focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="flex items-center gap-1.5 text-xs font-medium text-blue-400">
                      <Share2 className="h-3.5 w-3.5" /> 6. LinkedIn Profile
                    </span>
                    <input
                      type="text"
                      value={form.linkedin_url}
                      onChange={handleField('linkedin_url')}
                      placeholder="https://linkedin.com/company/yourshop"
                      className="w-full rounded-xl border border-slate-700/80 bg-[#070D17] px-3 py-2.5 text-sm text-white focus:border-emerald-400 focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="flex items-center gap-1.5 text-xs font-medium text-red-400">
                      <Video className="h-3.5 w-3.5" /> 7. YouTube Channel
                    </span>
                    <input
                      type="text"
                      value={form.youtube_url}
                      onChange={handleField('youtube_url')}
                      placeholder="https://youtube.com/@yourshop"
                      className="w-full rounded-xl border border-slate-700/80 bg-[#070D17] px-3 py-2.5 text-sm text-white focus:border-emerald-400 focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="flex items-center gap-1.5 text-xs font-medium text-indigo-300">
                      <Globe className="h-3.5 w-3.5" /> 8. Facebook Page
                    </span>
                    <input
                      type="text"
                      value={form.facebook_url}
                      onChange={handleField('facebook_url')}
                      placeholder="https://facebook.com/yourshop"
                      className="w-full rounded-xl border border-slate-700/80 bg-[#070D17] px-3 py-2.5 text-sm text-white focus:border-emerald-400 focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
                      <ExternalLink className="h-3.5 w-3.5" /> 9. X (Twitter) Profile
                    </span>
                    <input
                      type="text"
                      value={form.x_url}
                      onChange={handleField('x_url')}
                      placeholder="https://x.com/yourshop"
                      className="w-full rounded-xl border border-slate-700/80 bg-[#070D17] px-3 py-2.5 text-sm text-white focus:border-emerald-400 focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="flex items-center gap-1.5 text-xs font-medium text-rose-400">
                      <MapPin className="h-3.5 w-3.5" /> 10. Google Maps Location
                    </span>
                    <input
                      type="text"
                      value={form.maps_url}
                      onChange={handleField('maps_url')}
                      placeholder="https://maps.app.goo.gl/..."
                      className="w-full rounded-xl border border-slate-700/80 bg-[#070D17] px-3 py-2.5 text-sm text-white focus:border-emerald-400 focus:outline-none"
                    />
                  </label>

                  <button
                    type="submit"
                    disabled={saving}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-emerald-500/20 hover:brightness-105 disabled:opacity-60"
                  >
                    <Save className="h-4 w-4" />
                    {saving ? 'Saving...' : 'Save Changes & Update Stand'}
                  </button>
                </form>

                {ownerRequests.length > 0 && (
                  <section className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-2.5">
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Change Request Status
                    </h2>
                    {ownerRequests.map((req) => (
                      <div
                        key={req.id}
                        className="rounded-xl border border-slate-800 bg-[#070D17] p-3 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-white">Review URL Request #{req.id}</span>
                          <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] uppercase text-emerald-300">
                            {req.status}
                          </span>
                        </div>
                        <p className="text-slate-300 break-all">{req.requested_value}</p>
                      </div>
                    ))}
                  </section>
                )}
              </div>
            </TabsContent>

            <TabsContent value="branding">
              <BrandingEditor shop={activeShopPayload} onSaved={handleBrandingSaved} />
            </TabsContent>
          </Tabs>
        )}

        {activeTab === 'analytics' && (
          <Tabs defaultValue="stats" className="w-full space-y-4">
            <TabsList className="grid w-full max-w-lg grid-cols-3 h-auto p-1 rounded-xl bg-[#0D1624] border border-slate-800">
              <TabsTrigger value="stats" className={TAB_TRIGGER_CLASS}>
                Insights
              </TabsTrigger>
              <TabsTrigger value="feedback" className={TAB_TRIGGER_CLASS}>
                Feedback{openFeedbackCount > 0 ? ` (${openFeedbackCount})` : ''}
              </TabsTrigger>
              <TabsTrigger value="followups" className={TAB_TRIGGER_CLASS}>
                30-Day Follow-Ups
              </TabsTrigger>
            </TabsList>

            <TabsContent value="stats" className="space-y-4">
              <div className="mx-auto max-w-md space-y-4">
                <section className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-4">
                  <div>
                    <h1 className="text-lg font-bold text-white">Insights &amp; Engagement</h1>
                    <p className="text-xs text-slate-400">Real-time hub taps &amp; review redirects</p>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div className="rounded-xl border border-slate-800 bg-[#121E30] p-3 text-center">
                      <div className="text-[10px] text-slate-400">Taps</div>
                      <div className="mt-1 text-lg font-extrabold text-white">{totalHubViews}</div>
                    </div>
                    <div className="rounded-xl border border-slate-800 bg-[#121E30] p-3 text-center">
                      <div className="text-[10px] text-slate-400">Reviews</div>
                      <div className="mt-1 text-lg font-extrabold text-[#F2D16B]">{totalReviewClicks}</div>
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
            </TabsContent>

            <TabsContent value="feedback" className="space-y-4">
              <div className="mx-auto max-w-md space-y-3">
                <section className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="flex items-center gap-1.5 text-base font-bold text-white">
                        <MessageSquareWarning className="h-4 w-4 text-amber-400" /> Private Feedback Inbox
                      </h2>
                      <p className="text-xs text-slate-400">
                        1–3★ customer issues resolved privately before Google.
                      </p>
                    </div>
                    {hasAssignedSlot && (
                      <button
                        type="button"
                        onClick={() => loadFeedbackInbox(rawSlotCode, shop?.id)}
                        className="rounded-lg border border-slate-700 bg-[#121E30] px-2.5 py-1 text-[11px] text-emerald-300 hover:bg-[#18283F]"
                      >
                        Refresh
                      </button>
                    )}
                  </div>

                  {!hasAssignedSlot ? (
                    <div className="rounded-xl border border-slate-800 bg-[#070D17] p-4 text-center text-xs text-slate-400">
                      Slot assign hone ke baad feedback inbox active hoga.
                    </div>
                  ) : loadingFeedback ? (
                    <div className="rounded-xl border border-slate-800 bg-[#070D17] p-4 text-center text-xs text-slate-400">
                      Loading feedback...
                    </div>
                  ) : feedbackList.length === 0 ? (
                    <div className="rounded-xl border border-slate-800 bg-[#070D17] p-4 text-center text-xs text-slate-400">
                      Abhi tak koi private feedback nahi aaya hai.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {feedbackList.map((fb) => (
                        <div
                          key={fb.id}
                          className={`rounded-xl border p-3 text-xs space-y-2 ${
                            fb.is_resolved
                              ? 'border-slate-800/70 bg-[#070D17]/70 opacity-80'
                              : 'border-amber-500/35 bg-[#121E30]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="rounded-md bg-amber-500/15 px-2 py-0.5 font-bold text-amber-300">
                                {fb.rating || 1}★
                              </span>
                              <span className="font-semibold text-white">{fb.reason || 'Issue'}</span>
                            </div>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                fb.is_resolved
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : 'bg-rose-500/15 text-rose-300'
                              }`}
                            >
                              {fb.is_resolved ? 'Resolved' : 'Open'}
                            </span>
                          </div>

                          <p className="text-slate-200 leading-relaxed">{fb.message}</p>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            {fb.contact_phone ? (
                              <a
                                href={`https://wa.me/${String(fb.contact_phone).replace(/\D/g, '')}`}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] text-emerald-300 hover:underline"
                              >
                                <Phone className="h-3 w-3" /> {fb.contact_phone}
                              </a>
                            ) : (
                              <span className="text-[11px] text-slate-500">No phone shared</span>
                            )}

                            <button
                              type="button"
                              disabled={resolvingId === fb.id}
                              onClick={() => handleToggleResolveFeedback(fb)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#070D17] px-2.5 py-1 text-[11px] font-semibold text-white hover:border-emerald-400/50 disabled:opacity-60"
                            >
                              <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                              {resolvingId === fb.id
                                ? 'Updating...'
                                : fb.is_resolved
                                ? 'Reopen'
                                : 'Mark Resolved'}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </TabsContent>

            <TabsContent value="followups">
              <FollowupDueList shop={activeShopPayload} />
            </TabsContent>
          </Tabs>
        )}

        {activeTab === 'settings' && (
          <div className="mx-auto max-w-md space-y-4">
            <form
              onSubmit={handleClaimStandByToken}
              className="rounded-2xl border border-[#D4A72C]/45 bg-[#0E1726] p-4 space-y-2.5"
            >
              <div className="flex items-center gap-2 text-sm font-bold text-[#F2D16B]">
                <KeyRound className="h-4 w-4" /> Link Another Stand (Access Token)
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={accessTokenInput}
                  onChange={(e) => setAccessTokenInput(e.target.value.toUpperCase())}
                  placeholder="e.g. PT06-4A9C-7E"
                  className="flex-1 rounded-xl border border-[#D4A72C]/35 bg-[#070D17] px-3 py-2 text-xs font-mono uppercase text-white"
                />
                <button
                  type="submit"
                  disabled={claimingToken}
                  className="rounded-xl bg-gradient-to-r from-[#F0CE68] to-[#C89B2B] px-4 py-2 text-xs font-extrabold text-[#071B13] disabled:opacity-60"
                >
                  {claimingToken ? 'Linking...' : 'Claim'}
                </button>
              </div>
            </form>

            <form
              onSubmit={handleSave}
              className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-3.5"
            >
              <h1 className="text-lg font-bold text-white">Shop &amp; Plan Settings</h1>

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
                  <select
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value)}
                    className="w-full rounded-xl border border-slate-700/80 bg-[#070D17] px-3 py-2.5 text-sm text-white"
                  >
                    {CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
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

              {selectedCategory === 'other' && (
                <label className="block space-y-1">
                  <span className="text-xs text-emerald-300">Custom Category</span>
                  <input
                    type="text"
                    required
                    value={customCategory}
                    onChange={(e) => setCustomCategory(e.target.value)}
                    placeholder="Apni category likhein (e.g. Kirana Store, Dental)"
                    className="w-full rounded-xl border border-emerald-500/50 bg-[#070D17] px-3 py-2.5 text-sm text-white focus:border-emerald-400 focus:outline-none"
                  />
                </label>
              )}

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
          </div>
        )}
      </div>

      {showReviewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <form
            onSubmit={handleSubmitReviewRequest}
            className="w-full max-w-sm space-y-3 rounded-2xl border border-slate-700 bg-[#0E1726] p-5"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white">Request Google Review URL Change</h2>
              <button
                type="button"
                onClick={() => setShowReviewModal(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <input
              type="text"
              required
              value={reviewReqUrl}
              onChange={(e) => setReviewReqUrl(e.target.value)}
              placeholder="https://g.page/r/..."
              className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
            />
            <textarea
              rows={3}
              value={reviewReqReason}
              onChange={(e) => setReviewReqReason(e.target.value)}
              placeholder="Reason for change (optional)"
              className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
            />
            <button
              type="submit"
              disabled={submittingReq}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-500 py-2.5 text-xs font-bold text-slate-950 disabled:opacity-60"
            >
              <Send className="h-3.5 w-3.5" />
              {submittingReq ? 'Sending...' : 'Submit Request'}
            </button>
          </form>
        </div>
      )}

      <nav className="fixed bottom-0 inset-x-0 z-40 border-t border-slate-800 bg-[#0A111D]/95 backdrop-blur">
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
                    ? 'text-emerald-300 bg-emerald-500/15 border border-emerald-400/25'
                    : 'text-slate-300 hover:text-white'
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