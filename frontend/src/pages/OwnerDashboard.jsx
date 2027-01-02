import { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Home,
  KeyRound,
  Link2,
  Lock,
  LogOut,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquareWarning,
  MousePointerClick,
  Nfc,
  Phone,
  QrCode,
  Radio,
  RefreshCw,
  Send,
  Settings,
  Share2,
  ShieldCheck,
  Star,
  Tag,
  TrendingUp,
  User,
  Video,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { toast } from 'sonner';
import api from '../api';
import DualQRCard from '../components/DualQRCard';
import ScannableQrCanvas from '../components/ScannableQrCanvas';
import { downloadScannableQrPng, normalizeQrUrl } from '@/lib/qrUtils';
import { AppHeader, BottomNav, GlassCard, SegmentedTabs } from '@/components/ui/smarttap-primitives';
import { EmptyState, ListSkeleton, OwnerDashboardSkeleton } from '../components/PageSkeletons';
import {
  ElasticReaction,
  HoldToConfirmButton,
  NumberRoll,
  ProgressButton,
  SkeletonHandoff,
  StackRecedeShell,
} from '../components/motion';
import { hapticDetent } from '../lib/haptics';
import BrandingEditor from '@/components/owner/BrandingEditor';
import FollowupDueList from '@/components/owner/FollowupDueList';
import StandSecurityCard from '@/components/owner/StandSecurityCard';
import { Tabs, TabsContent } from '@/components/ui/tabs';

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

function formatDisplayTitle(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  return s
    .toLowerCase()
    .replace(/\b([a-z])/g, (_, ch) => ch.toUpperCase());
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

export default function OwnerDashboard() {
  const navigate = useNavigate();
  const loadedRef = useRef(false);
  const [activeTab, setActiveTab] = useState('home');
  const [linksSubTab, setLinksSubTab] = useState('links');
  const [analyticsSubTab, setAnalyticsSubTab] = useState('stats');
  const [qrShowCenterLogo, setQrShowCenterLogo] = useState(true);
  const [ownedShops, setOwnedShops] = useState([]);
  const [activeShopId, setActiveShopId] = useState(() => localStorage.getItem(ACTIVE_SHOP_STORAGE_KEY) || '');
  const [allShopsSummary, setAllShopsSummary] = useState(false);
  const [shop, setShop] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState('idle');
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

  // Data Rights & Nominee UI draft state (persisted locally until Phase 2 API sync)
  const [nominee, setNominee] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('parms_owner_nominee_draft') || 'null');
      return saved && typeof saved === 'object'
        ? { name: saved.name || '', contact: saved.contact || '', relation: saved.relation || '' }
        : { name: '', contact: '', relation: '' };
    } catch {
      return { name: '', contact: '', relation: '' };
    }
  });
  const [nomineeSavedMsg, setNomineeSavedMsg] = useState('');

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
      const data = res.data;
      setOwnerRequests(Array.isArray(data) ? data : (Array.isArray(data?.results) ? data.results : []));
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
      const data = res.data;
      setFeedbackList(Array.isArray(data) ? data : (Array.isArray(data?.results) ? data.results : []));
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
    if (e?.preventDefault) e.preventDefault();
    const cleanToken = accessTokenInput.trim().toUpperCase();
    if (!cleanToken) {
      toast.error('Please enter the Access Token printed on your stand.');
      return;
    }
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
    const prevResolved = Boolean(item.is_resolved);
    const nextResolved = !prevResolved;
    setResolvingId(item.id);
    // Optimistic UI update with rollback on failure
    setFeedbackList((prev) =>
      prev.map((fb) => (fb.id === item.id ? { ...fb, is_resolved: nextResolved } : fb))
    );
    try {
      const token = localStorage.getItem('parms_access_token');
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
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
      setFeedbackList((prev) =>
        prev.map((fb) => (fb.id === item.id ? { ...fb, is_resolved: prevResolved } : fb))
      );
      toast.error(err?.response?.data?.detail || 'Feedback update nahi ho paya. Reverted.');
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

  const configuredHubOrigin = (import.meta.env.VITE_PUBLIC_HUB_ORIGIN || '').replace(/\/+$/, '');
  const origin =
    configuredHubOrigin ||
    (typeof window !== 'undefined' ? window.location.origin : 'https://parms-smarttap.vercel.app');
  const apiBase = (api?.defaults?.baseURL || 'http://127.0.0.1:8000/api').replace(/\/+$/, '');
  const publicHubUrl = hasAssignedSlot
    ? normalizeQrUrl(shop?.public_hub_url, `${origin}/s/${rawSlotCode}`)
    : '';
  const reviewHelperUrl = hasAssignedSlot ? normalizeQrUrl(`${origin}/r/${rawSlotCode}`) : '';
  const reviewUrl = hasAssignedSlot
    ? normalizeQrUrl(shop?.review_redirect_url, `${apiBase}/hub/${rawSlotCode}/review/`)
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
    setSaveStatus('loading');
    setStatusMsg('');
    setErrorMsg('');
    try {
      const token = localStorage.getItem('parms_access_token');
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const { username: _ignoredUser, plan_tier: _ignoredPlan, ...restForm } = form;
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
        google_review_url: normalizeUrlInput(form.google_review_url),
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
      hapticDetent('success');
      setSaveStatus('success');
      window.setTimeout(() => setSaveStatus('idle'), 1800);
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
      setSaveStatus('error');
      window.setTimeout(() => setSaveStatus('idle'), 2200);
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
      hapticDetent('success');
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

  return (
    <>
    <AppHeader
      slotCode={slotCode}
      ownedShops={ownedShops}
      activeShopId={shop?.id || activeShopId || ''}
      onSelectShop={selectShopById}
      hasUnread={openFeedbackCount > 0}
      avatarChar={(form.name || 'P').slice(0, 1).toUpperCase()}
      onNotificationsClick={() => setActiveTab('analytics')}
      onAvatarClick={() => setActiveTab('settings')}
    />

    <SkeletonHandoff
      loading={loading}
      skeleton={
        <div
          style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 84px)' }}
          className="pb-[calc(96px+env(safe-area-inset-bottom))]"
        >
          <OwnerDashboardSkeleton />
        </div>
      }
    >
    <div
      style={{
        paddingTop: 'calc(env(safe-area-inset-top, 0px) + 84px)',
        background:
          'radial-gradient(40rem 26rem at 15% 0%, rgba(52,211,153,0.07), transparent 60%), radial-gradient(36rem 24rem at 92% 4%, rgba(212,175,55,0.07), transparent 60%), linear-gradient(180deg, #080D11 0%, #0A1115 55%, #0C1418 100%)',
      }}
      className="min-h-screen overflow-x-hidden scroll-pt-24 text-[#F4F7F6] pb-[calc(112px+env(safe-area-inset-bottom))]"
    >
      <StackRecedeShell active={showReviewModal}>
      <div className="mx-auto max-w-5xl px-4 space-y-4">

        {!hasAssignedSlot && (
          <form
            onSubmit={handleClaimStandByToken}
            className="rounded-2xl border border-[#D4A72C]/50 bg-[#0E1B2B] p-4 space-y-2"
          >
            <div className="flex items-center gap-2 text-xs font-bold text-[#F2D16B]">
              <KeyRound className="h-4 w-4" /> Activate Your Stand with Access Token
            </div>
            <p className="text-xs text-slate-300">
              Stand ke peeche sticker par likha Access Token daalein — dono QR codes (Review &amp; Social Hub) unlock ho jayenge.
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                required
                value={accessTokenInput}
                onChange={(e) => setAccessTokenInput(e.target.value.toUpperCase())}
                placeholder="e.g. PT05-9K4M-2X"
                className="flex-1 rounded-xl border border-[#D4AF37]/40 bg-[#0A1412] px-3 py-2 text-xs font-mono uppercase text-[#F4F7F6] focus:border-[#E5C76B] focus:outline-none"
              />
              <HoldToConfirmButton
                disabled={claimingToken || !accessTokenInput.trim()}
                holdingLabel="Hold to claim..."
                onConfirm={() => handleClaimStandByToken()}
                className="rounded-xl bg-gradient-to-r from-[#F0CE68] to-[#C89B2B] px-4 py-2 text-xs font-extrabold text-[#0B1115] disabled:opacity-60"
              >
                {claimingToken ? 'Activating...' : 'Hold to Claim'}
              </HoldToConfirmButton>
            </div>
          </form>
        )}

        {errorMsg && (
          <div className="space-y-2 rounded-xl border border-rose-500/40 bg-rose-950/50 px-4 py-3 text-xs text-rose-200">
            <p>{errorMsg}</p>
            {isAdminUser && (
              <div className="flex items-center gap-2">
                <Link
                  to="/admin"
                  className="inline-flex items-center gap-1 rounded-lg bg-[#D4A72C] px-3 py-2 font-semibold text-[#040b16]"
                >
                  <ShieldCheck className="h-3.5 w-3.5" /> Open Admin Console
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="rounded-lg border border-white/[0.14] bg-[#0A1412] px-3 py-2 text-[#E4ECE8]"
                >
                  Sign Out
                </button>
              </div>
            )}
          </div>
        )}
        {statusMsg && (
          <div className="rounded-xl border border-[#34D399]/[0.28] bg-[#34D399]/[0.12] px-4 py-2 text-xs text-emerald-200">
            {statusMsg}
          </div>
        )}

        {claimResult && (
          <div className="rounded-xl border border-[#34D399]/[0.28] bg-[#34D399]/[0.12] px-4 py-2 text-xs text-emerald-100 space-y-1">
            <div className="font-bold">Activated Slot: {claimResult.slot_code}</div>
            <div className="break-all">Hub QR URL: {claimResult.hub_url}</div>
            <div className="break-all">Review QR URL: {claimResult.review_qr_url}</div>
          </div>
        )}

        {activeTab === 'home' && (
          <div className="mx-auto max-w-md space-y-4">
            {/* B. Merchant Welcome & Account Card */}
            <GlassCard className="relative overflow-hidden p-4 space-y-3">
              {/* Restrained ambient corner glow */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-12 -top-12 h-36 w-36 rounded-full opacity-45"
                style={{
                  background:
                    'radial-gradient(circle, rgba(212,175,55,0.28) 0%, rgba(52,211,153,0.06) 48%, transparent 72%)',
                }}
              />

              <div className="relative z-10 flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-2">
                  <h1 className="text-[19px] font-bold leading-snug tracking-tight text-[#F4F7F6] line-clamp-2 break-words">
                    Namaste, {formatDisplayTitle(form.name) || 'Shop Owner'}
                  </h1>

                  <div className="space-y-1.5 text-xs text-[#9FB0AA]">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-[#D4AF37]" />
                      <span className="truncate">
                        Slot:{' '}
                        <span className="font-semibold text-emerald-300">{slotCode}</span> ·{' '}
                        <span className="text-[#DCE6E2]">{formatDisplayTitle(form.city) || 'Pune'}</span>
                      </span>
                    </div>
                    <div className="flex min-w-0 items-start gap-1.5">
                      <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      <div className="min-w-0 flex-1 leading-snug">
                        <div className="truncate">
                          Signed in as{' '}
                          <span className="font-medium text-[#F4F7F6]">
                            {formatDisplayTitle(form.username) || '—'}
                          </span>
                        </div>
                        <div
                          className={`mt-0.5 text-xs truncate ${
                            form.account_email ? 'text-[#9CA3AF]' : 'text-amber-300'
                          }`}
                        >
                          {form.account_email || 'No recovery email set'}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {hasAssignedSlot ? (
                  <div className="flex shrink-0 flex-col items-stretch gap-2">
                    <a
                      href={publicHubUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-[#34D399]/[0.28] bg-[#34D399]/[0.12] px-3 text-xs font-semibold text-emerald-300 transition hover:border-emerald-400/70 hover:bg-[#34D399]/[0.18]"
                    >
                      <span>Live Hub</span>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                    </a>
                    <Link
                      to={`/r/${rawSlotCode}`}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-[#D4AF37]/40 bg-[#D4AF37]/12 px-3 text-xs font-semibold text-[#F5DE8C] transition hover:border-[#E5C76B]/70 hover:bg-[#D4AF37]/20"
                    >
                      <span>Review Helper</span>
                    </Link>
                  </div>
                ) : (
                  <span className="inline-flex min-h-[44px] shrink-0 items-center rounded-xl border border-white/12 bg-white/[0.05] px-3 text-xs font-medium text-[#9FB0AA]">
                    Pending Slot
                  </span>
                )}
              </div>

              {ownedShops.length > 1 && (
                <div className="relative z-10 flex flex-wrap items-center gap-1.5">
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
                        className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition ${
                          isSelected
                            ? 'border-emerald-400/60 bg-[#34D399]/[0.18] text-emerald-200'
                            : 'border-white/12 bg-[#07120F] text-[#9FB0AA] hover:text-white'
                        }`}
                      >
                        <Building2 className="h-3 w-3 shrink-0" /> {s.name} · {s.card_code || '—'}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setAllShopsSummary((prev) => !prev)}
                    className={`min-h-[36px] rounded-lg border px-2.5 text-xs font-semibold transition ${
                      allShopsSummary
                        ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                        : 'border-white/12 bg-[#07120F] text-[#9FB0AA] hover:text-white'
                    }`}
                  >
                    All ({ownedShops.length})
                  </button>
                </div>
              )}

              <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#34D399]/[0.28] bg-[#34D399]/[0.12] px-2.5 py-1 text-xs font-semibold capitalize text-emerald-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    {shop?.status || 'pending'}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-white/12 bg-white/[0.06] px-2.5 py-1 text-xs font-medium capitalize text-[#C8D5D0]">
                    <ShieldCheck className="h-3 w-3 text-[#E5C76B]" />
                    {form.plan_tier} Tier
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('settings')}
                  style={{
                    background: 'linear-gradient(135deg, #E5C76B 0%, #D4AF37 55%, #9C791B 100%)',
                  }}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full px-4 text-xs font-extrabold text-[#06100D] shadow-[0_8px_22px_-8px_rgba(212,175,55,0.65)] transition hover:brightness-105 active:scale-[0.98]"
                >
                  <Zap className="h-3.5 w-3.5 shrink-0" />
                  <span>Upgrade to Growth</span>
                </button>
              </div>
            </GlassCard>

            {/* C. Live Activity & Stand Status Section */}
            <GlassCard className="p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-[#F4F7F6]">
                  <TrendingUp className="h-4 w-4 shrink-0 text-emerald-400" />
                  <span className="truncate">
                    {allShopsSummary ? 'Combined Activity (All Shops)' : 'Live Activity & Stand Status'}
                  </span>
                </h2>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#34D399]/[0.28] bg-[#34D399]/[0.12] px-2.5 py-1 text-xs font-semibold text-emerald-300 tabular-nums">
                  <TrendingUp className="h-3 w-3" />
                  <NumberRoll value={conversionRate} suffix="% CTR" />
                </span>
              </div>

              {/* 2-Column KPI Grid */}
              <div className="grid grid-cols-2 gap-3">
                {/* Hub Taps KPI */}
                <div className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0A1412]/90 p-3.5">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-medium text-[#9FB0AA]">Hub Taps</span>
                    <Nfc className="h-4 w-4 shrink-0 text-emerald-400/90" />
                  </div>
                  <div className="mt-1.5 text-[32px] font-extrabold leading-none tracking-tight text-[#F4F7F6] tabular-nums">
                    <NumberRoll value={totalHubViews} />
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-1">
                    <span className="text-[11px] font-medium text-emerald-400 truncate">
                      NFC &amp; QR Live
                    </span>
                    <svg
                      viewBox="0 0 48 16"
                      fill="none"
                      aria-hidden="true"
                      className="h-4 w-10 shrink-0 opacity-85"
                    >
                      <path
                        d="M1 13 L10 10 L19 11 L28 6 L37 7 L47 2"
                        stroke="#10B981"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </div>
                </div>

                {/* Google Reviews KPI */}
                <div className="relative overflow-hidden rounded-2xl border border-[#D4AF37]/24 bg-[#0A1412]/90 p-3.5">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-medium text-[#9FB0AA]">Google Reviews</span>
                    <span
                      aria-hidden="true"
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[#D4AF37]/40 bg-[#D4AF37]/15 text-[11px] font-extrabold text-[#E5C76B]"
                    >
                      G
                    </span>
                  </div>
                  <div className="mt-1.5 text-[32px] font-extrabold leading-none tracking-tight text-[#E5C76B] tabular-nums">
                    <NumberRoll value={totalReviewClicks} />
                  </div>
                  <div className="mt-2 text-[11px] font-medium text-[#9FB0AA] truncate">
                    Tracked Redirects
                  </div>
                </div>
              </div>

              {/* Hardware Status Strip */}
              <div className="relative flex items-center justify-between gap-2 overflow-hidden rounded-2xl border border-[#34D399]/[0.22] bg-gradient-to-r from-[#10171C] via-[#0F161B] to-[#10171C] px-3.5 py-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#34D399]/[0.28] bg-[#34D399]/[0.12] text-emerald-300">
                    <Radio className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#F4F7F6] truncate">
                      NTAG213 Smart Stand
                    </div>
                    <div className="text-[11px] text-[#9FB0AA] truncate">
                      {hasAssignedSlot ? `Slot ${rawSlotCode} · Ready` : 'Claim access token to link'}
                    </div>
                  </div>
                </div>

                <div className="relative flex shrink-0 items-center gap-2">
                  {/* Subtle radiating emerald NFC arcs */}
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    aria-hidden="true"
                    className="pointer-events-none hidden min-[380px]:block h-5 w-5 text-emerald-400/60"
                  >
                    <path d="M6 18 A12 12 0 0 1 18 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                    <path d="M10 18 A8 8 0 0 1 18 10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                    <circle cx="15.5" cy="15.5" r="1.5" fill="currentColor" />
                  </svg>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold tracking-wide ${
                      hasAssignedSlot
                        ? 'border-[#34D399]/[0.32] bg-[#34D399]/[0.12] text-emerald-300'
                        : 'border-amber-400/40 bg-amber-500/12 text-amber-200'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        hasAssignedSlot ? 'bg-emerald-400' : 'bg-amber-400'
                      }`}
                    />
                    {hasAssignedSlot ? 'READY' : 'PENDING'}
                  </span>
                </div>
              </div>
            </GlassCard>

            {/* D. Quick Actions Grid */}
            <section className="space-y-3 pt-1 pb-2">
              <div className="flex items-center gap-3 px-1">
                <h2 className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.2em] text-[#9FB0AA]">
                  Quick Actions
                </h2>
                <span className="h-px flex-1 bg-gradient-to-r from-white/15 to-transparent" />
              </div>

              <div className="grid grid-cols-2 items-stretch gap-3">
                <button
                  type="button"
                  onClick={() => setActiveTab('links')}
                  style={{
                    backgroundColor: 'rgba(11, 24, 20, 0.84)',
                    borderColor: 'rgba(212, 175, 55, 0.18)',
                  }}
                  className="flex h-full min-h-[60px] items-center gap-2.5 rounded-2xl border px-3 py-3 text-left text-xs font-semibold text-[#F4F7F6] backdrop-blur-md transition hover:border-emerald-400/50 active:scale-[0.98]"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-500/30 bg-[#34D399]/[0.12] text-emerald-300">
                    <Link2 className="h-4 w-4" />
                  </span>
                  <span className="leading-snug">Edit Links &amp; Brand</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('qr')}
                  style={{
                    backgroundColor: 'rgba(11, 24, 20, 0.84)',
                    borderColor: 'rgba(212, 175, 55, 0.18)',
                  }}
                  className="flex h-full min-h-[60px] items-center gap-2.5 rounded-2xl border px-3 py-3 text-left text-xs font-semibold text-[#F4F7F6] backdrop-blur-md transition hover:border-emerald-400/50 active:scale-[0.98]"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-teal-400/30 bg-teal-500/12 text-teal-300">
                    <QrCode className="h-4 w-4" />
                  </span>
                  <span className="leading-snug">View QR Kit</span>
                </button>

                {hasAssignedSlot ? (
                  <a
                    href={reviewHelperUrl}
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      backgroundColor: 'rgba(16, 23, 28, 0.82)',
                      borderColor: 'rgba(255, 255, 255, 0.08)',
                    }}
                    className="flex h-full min-h-[60px] items-center gap-2.5 rounded-2xl border px-3 py-3 text-left text-xs font-semibold text-[#F4F7F6] backdrop-blur-md transition hover:border-emerald-400/50 active:scale-[0.98]"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-500/30 bg-[#34D399]/[0.12] text-emerald-300">
                      <ExternalLink className="h-4 w-4" />
                    </span>
                    <span className="leading-snug">Test Review Page</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowReviewModal(true)}
                    style={{
                      backgroundColor: 'rgba(11, 24, 20, 0.84)',
                      borderColor: 'rgba(212, 175, 55, 0.24)',
                    }}
                    className="flex h-full min-h-[60px] items-center gap-2.5 rounded-2xl border px-3 py-3 text-left text-xs font-semibold text-[#F5DE8C] backdrop-blur-md transition hover:border-[#D4AF37]/60 active:scale-[0.98]"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/30 bg-[#D4AF37]/12 text-[#E5C76B]">
                      <Lock className="h-4 w-4" />
                    </span>
                    <span className="leading-snug">Request Review URL</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setActiveTab('analytics')}
                  style={{
                    backgroundColor: 'rgba(11, 24, 20, 0.84)',
                    borderColor: 'rgba(212, 175, 55, 0.18)',
                  }}
                  className="flex h-full min-h-[60px] items-center gap-2.5 rounded-2xl border px-3 py-3 text-left text-xs font-semibold text-[#F4F7F6] backdrop-blur-md transition hover:border-[#D4AF37]/50 active:scale-[0.98]"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/30 bg-[#D4AF37]/12 text-[#E5C76B]">
                    <Clock className="h-4 w-4" />
                  </span>
                  <span className="leading-snug">Follow-Ups &amp; Stats</span>
                </button>
              </div>
            </section>
          </div>
        )}

        {activeTab === 'qr' && (
          <div className="mx-auto w-full max-w-md min-w-0 overflow-x-hidden space-y-4 pb-6">
            {!hasAssignedSlot ? (
              <GlassCard className="min-w-0 overflow-hidden p-6 text-center text-xs text-[#9FB0AA]">
                QR Kit Access Token claim karne ke baad unlock hoga.
              </GlassCard>
            ) : (
              <>
                <GlassCard className="min-w-0 overflow-hidden p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h1 className="text-lg font-bold text-[#F4F7F6]">Your SmartTap QR Print Kit</h1>
                      <p className="text-xs text-[#9FB0AA]">Slot: {rawSlotCode} · Dual-QR Table Stand</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(publicHubUrl, 'hub')}
                      className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border border-[#10B981]/35 bg-[#10B981]/14 px-3 py-2 text-xs font-semibold text-[#34D399] transition hover:bg-[#10B981]/20"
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
                    showCenterLogo={qrShowCenterLogo}
                    onToggleCenterLogo={setQrShowCenterLogo}
                  />
                </GlassCard>

                <GlassCard className="min-w-0 overflow-hidden p-4 space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="flex items-center gap-2 text-base font-bold text-[#F4F7F6]">
                        <Nfc className="h-4 w-4 text-[#34D399]" /> QR Code &amp; NFC Write Prep
                      </h2>
                      <p className="text-xs text-[#9FB0AA] mt-0.5">
                        {form.name || 'Shop'} · Slot {rawSlotCode}
                      </p>
                    </div>
                    <span className="rounded-full border border-[#10B981]/35 bg-[#10B981]/14 px-2.5 py-1 text-xs font-semibold text-[#34D399]">
                      NTAG213 Ready
                    </span>
                  </div>

                  <ScannableQrCanvas
                    value={publicHubUrl}
                    label={`Hub QR for ${rawSlotCode}`}
                    renderSize={512}
                    showCenterLogo={qrShowCenterLogo}
                  />

                  <div className="rounded-xl border border-[#9FB0AA]/20 bg-[#0A1412] px-3 py-2 text-xs text-[#C8D5D0] break-all select-all">
                    {publicHubUrl}
                  </div>

                  <div className="relative z-10 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopy(publicHubUrl, 'nfc_hub')}
                      className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1 rounded-xl border border-[#D4AF37]/24 bg-[#0A1412] py-2 text-xs font-semibold text-[#F4F7F6] transition hover:border-[#D4AF37]/55"
                    >
                      {copiedKey === 'nfc_hub' ? (
                        <Check className="h-3.5 w-3.5 text-[#34D399]" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedKey === 'nfc_hub' ? 'Copied URL' : 'Copy Hub URL'}
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const ok = await downloadScannableQrPng(
                            publicHubUrl,
                            `parms-${rawSlotCode}-hub-qr.png`,
                            { showCenterLogo: qrShowCenterLogo }
                          );
                          if (ok) toast.success(`Downloaded parms-${rawSlotCode}-hub-qr.png`);
                        } catch {
                          toast.error('Failed to export QR PNG.');
                        }
                      }}
                      className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1 rounded-xl border border-[#D4AF37]/24 bg-[#0A1412] py-2 text-xs font-semibold text-[#F4F7F6] transition hover:border-[#10B981]/55"
                    >
                      <Download className="h-3.5 w-3.5 text-[#34D399]" /> Download QR
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleWriteNfc}
                    disabled={writingNfc}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#10B981]/35 bg-[#10B981]/14 py-2 text-xs font-bold text-[#34D399] transition hover:bg-[#10B981]/22 disabled:opacity-60"
                  >
                    <Nfc className="h-4 w-4" />
                    {writingNfc ? 'Hold NTAG213 Tag Near Phone...' : 'Write URL to NFC Tag'}
                  </button>
                </GlassCard>
              </>
            )}
          </div>
        )}

        {activeTab === 'links' && (
          <Tabs value={linksSubTab} onValueChange={setLinksSubTab} className="w-full space-y-4">
            <SegmentedTabs
              value={linksSubTab}
              onChange={setLinksSubTab}
              layoutId="owner-links-subtab"
              className="mx-auto w-full max-w-md"
              items={[
                { id: 'links', label: 'Instant Links' },
                { id: 'branding', label: 'Branding & Templates' },
              ]}
            />

            <TabsContent value="links" className="space-y-4">
              <div className="mx-auto max-w-md space-y-4">
                <GlassCard
                  as="form"
                  onSubmit={handleSave}
                  className="p-4 space-y-4"
                >
                  <div>
                    <h1 className="text-lg font-bold text-[#F4F7F6]">Instant Link Management</h1>
                    <p className="text-xs text-[#9FB0AA]">
                      Updates live on {formatDisplayTitle(form.name) || 'your stand'} immediately (priority order).
                    </p>
                  </div>

                  <div className="space-y-1">
                    <span className="flex items-center gap-1 text-xs font-medium text-[#E5C76B]">
                      <Star className="h-3.5 w-3.5" /> 1. Google Review URL (Direct Edit)
                    </span>
                    <div className="relative flex items-center">
                      <input
                        type="text"
                        value={form.google_review_url}
                        onChange={handleField('google_review_url')}
                        placeholder="https://g.page/r/..."
                        className="min-h-[44px] w-full rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] pl-3 pr-20 py-2 text-sm text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const raw = (form.google_review_url || '').trim();
                          if (/^https?:\/\//i.test(raw)) {
                            window.open(raw, '_blank', 'noopener,noreferrer');
                          } else {
                            toast.error('Enter a valid https:// Google Review URL first.');
                          }
                        }}
                        className="absolute right-2 rounded-lg border border-white/[0.14] bg-[rgba(11,24,20,0.92)] px-2.5 py-1 text-xs font-semibold text-[#C8D5D0] transition hover:border-[#D4AF37]/50 hover:text-[#F4F7F6]"
                      >
                        Verify
                      </button>
                    </div>
                  </div>

                  <label className="block space-y-1">
                    <span className="flex items-center gap-1 text-xs font-medium text-cyan-300">
                      <Globe className="h-3.5 w-3.5" /> 2. Website URL
                    </span>
                    <input
                      type="text"
                      value={form.website_url}
                      onChange={handleField('website_url')}
                      placeholder="https://yourbusiness.com"
                      className="min-h-[44px] w-full rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-3 py-2 text-sm text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="flex items-center gap-1 text-xs font-medium text-emerald-400">
                      <MessageCircle className="h-3.5 w-3.5" /> 3. WhatsApp Business Number
                    </span>
                    <input
                      type="text"
                      value={form.whatsapp_number}
                      onChange={handleField('whatsapp_number')}
                      placeholder="919876543210"
                      className="min-h-[44px] w-full rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-3 py-2 text-sm text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="flex items-center gap-1 text-xs font-medium text-sky-400">
                      <Wallet className="h-3.5 w-3.5" /> 4. Optional Shop UPI ID (Customer-to-Shop)
                    </span>
                    <input
                      type="text"
                      value={form.upi_link}
                      onChange={handleField('upi_link')}
                      placeholder="shopname@okaxis (direct Parms bank settlement via checkout)"
                      className="min-h-[44px] w-full rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-3 py-2 text-sm text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="flex items-center gap-1 text-xs font-medium text-pink-400">
                      <Camera className="h-3.5 w-3.5" /> 5. Instagram Profile
                    </span>
                    <input
                      type="text"
                      value={form.instagram_url}
                      onChange={handleField('instagram_url')}
                      placeholder="https://instagram.com/yourshop"
                      className="min-h-[44px] w-full rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-3 py-2 text-sm text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="flex items-center gap-1 text-xs font-medium text-blue-400">
                      <Share2 className="h-3.5 w-3.5" /> 6. LinkedIn Profile
                    </span>
                    <input
                      type="text"
                      value={form.linkedin_url}
                      onChange={handleField('linkedin_url')}
                      placeholder="https://linkedin.com/company/yourshop"
                      className="min-h-[44px] w-full rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-3 py-2 text-sm text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="flex items-center gap-1 text-xs font-medium text-red-400">
                      <Video className="h-3.5 w-3.5" /> 7. YouTube Channel
                    </span>
                    <input
                      type="text"
                      value={form.youtube_url}
                      onChange={handleField('youtube_url')}
                      placeholder="https://youtube.com/@yourshop"
                      className="min-h-[44px] w-full rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-3 py-2 text-sm text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="flex items-center gap-1 text-xs font-medium text-indigo-300">
                      <Globe className="h-3.5 w-3.5" /> 8. Facebook Page
                    </span>
                    <input
                      type="text"
                      value={form.facebook_url}
                      onChange={handleField('facebook_url')}
                      placeholder="https://facebook.com/yourshop"
                      className="min-h-[44px] w-full rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-3 py-2 text-sm text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="flex items-center gap-1 text-xs font-medium text-slate-300">
                      <ExternalLink className="h-3.5 w-3.5" /> 9. X (Twitter) Profile
                    </span>
                    <input
                      type="text"
                      value={form.x_url}
                      onChange={handleField('x_url')}
                      placeholder="https://x.com/yourshop"
                      className="min-h-[44px] w-full rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-3 py-2 text-sm text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="flex items-center gap-1 text-xs font-medium text-rose-400">
                      <MapPin className="h-3.5 w-3.5" /> 10. Google Maps Location
                    </span>
                    <input
                      type="text"
                      value={form.maps_url}
                      onChange={handleField('maps_url')}
                      placeholder="https://maps.app.goo.gl/..."
                      className="min-h-[44px] w-full rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-3 py-2 text-sm text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
                    />
                  </label>

                  <button
                    type="submit"
                    disabled={saving}
                    style={{
                      background: 'linear-gradient(135deg, #E5C76B 0%, #D4AF37 55%, #9C791B 100%)',
                    }}
                    className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-extrabold text-[#06100D] shadow-[0_10px_24px_-10px_rgba(212,175,55,0.65)] transition hover:brightness-105 disabled:opacity-60"
                  >
                    <Zap className="h-4 w-4" />
                    {saving ? 'Saving...' : 'Save & Publish Links'}
                  </button>
                </GlassCard>

                {ownerRequests.length > 0 && (
                  <GlassCard className="p-4 space-y-2">
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-[#9FB0AA]">
                      Change Request Status
                    </h2>
                    {ownerRequests.map((req) => (
                      <div
                        key={req.id}
                        className="rounded-xl border border-[#9FB0AA]/20 bg-[#0A1412] p-3 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[#F4F7F6]">Review URL Request #{req.id}</span>
                          <span className="rounded bg-[#10B981]/14 px-2 py-0.5 text-xs uppercase text-[#34D399]">
                            {req.status}
                          </span>
                        </div>
                        <p className="text-[#C8D5D0] break-all">{req.requested_value}</p>
                      </div>
                    ))}
                  </GlassCard>
                )}
              </div>
            </TabsContent>

            <TabsContent value="branding">
              <BrandingEditor shop={activeShopPayload} onSaved={handleBrandingSaved} />
            </TabsContent>
          </Tabs>
        )}

        {activeTab === 'analytics' && (
          <Tabs value={analyticsSubTab} onValueChange={setAnalyticsSubTab} className="w-full space-y-4">
            <SegmentedTabs
              value={analyticsSubTab}
              onChange={setAnalyticsSubTab}
              layoutId="owner-analytics-subtab"
              className="mx-auto w-full max-w-md"
              items={[
                { id: 'stats', label: 'Insights' },
                { id: 'feedback', label: `Feedback${openFeedbackCount > 0 ? ` (${openFeedbackCount})` : ''}` },
                { id: 'followups', label: '30-Day Follow-Ups' },
              ]}
            />

            <TabsContent value="stats" className="space-y-4">
              <div className="mx-auto max-w-md space-y-4">
                <GlassCard className="min-w-0 overflow-hidden p-4 space-y-4">
                  <div>
                    <h1 className="text-lg font-bold text-[#F4F7F6]">Insights &amp; Engagement</h1>
                    <p className="text-xs text-[#9FB0AA]">Real-time hub taps &amp; review redirects</p>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div className="rounded-xl border border-white/[0.08] bg-[#0A1412] p-3 text-left">
                      <div className="flex items-center justify-between gap-1 text-xs text-[#9FB0AA]">
                        <span>Taps</span>
                        <MousePointerClick className="h-3.5 w-3.5 text-[#9FB0AA]" />
                      </div>
                      <div className="mt-1 text-2xl font-extrabold text-[#F4F7F6] tabular-nums">{totalHubViews}</div>
                      <div className="mt-0.5 text-[11px] text-[#9FB0AA]">Total taps</div>
                    </div>
                    <div className="rounded-xl border border-[#D4AF37]/24 bg-[#0A1412] p-3 text-left">
                      <div className="flex items-center justify-between gap-1 text-xs text-[#9FB0AA]">
                        <span>Reviews</span>
                        <span
                          aria-hidden="true"
                          className="flex h-4 w-4 items-center justify-center rounded-full border border-[#D4AF37]/45 bg-[#D4AF37]/15 text-[10px] font-extrabold text-[#E5C76B]"
                        >
                          G
                        </span>
                      </div>
                      <div className="mt-1 text-2xl font-extrabold text-[#E5C76B] tabular-nums">{totalReviewClicks}</div>
                      <div className="mt-0.5 text-[11px] text-[#9FB0AA]">Redirects</div>
                    </div>
                    <div className="rounded-xl border border-[#10B981]/25 bg-[#0A1412] p-3 text-left">
                      <div className="flex items-center justify-between gap-1 text-xs text-[#9FB0AA]">
                        <span>CTR</span>
                        <TrendingUp className="h-3.5 w-3.5 text-[#34D399]" />
                      </div>
                      <div className="mt-1 text-2xl font-extrabold text-[#34D399] tabular-nums">
                        {conversionRate}%
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#9FB0AA]">Click-through</div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-white/[0.08] bg-[#0A1412] p-4">
                    <div className="mb-3 flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#F4F7F6]">Weekly Activity</span>
                      <span className="inline-flex items-center gap-1 text-[#9FB0AA]">
                        <MapPin className="h-3 w-3 text-[#34D399]" /> Slot: {slotCode}
                      </span>
                    </div>
                    <div className="relative h-36 pt-2">
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 top-2 bottom-6 flex flex-col justify-between"
                      >
                        {[0, 1, 2, 3].map((line) => (
                          <div key={line} className="h-px w-full bg-white/[0.06]" />
                        ))}
                      </div>
                      <div className="relative z-10 flex h-full items-end justify-between gap-2">
                        {weeklyBars.map((b) => (
                          <div key={b.day} className="flex flex-1 flex-col items-center gap-1.5">
                            <div className="flex h-28 w-full items-end justify-center gap-1">
                              <div
                                style={{ height: `${Math.max(12, (b.taps / maxBar) * 100)}%` }}
                                className="w-2.5 rounded-t-md bg-gradient-to-t from-[#059669] to-[#34D399] shadow-[0_0_10px_rgba(52,211,153,0.3)]"
                              />
                              <div
                                style={{ height: `${Math.max(8, (b.clicks / maxBar) * 100)}%` }}
                                className="w-2 rounded-t-md bg-gradient-to-t from-[#9C791B] to-[#E5C76B] shadow-[0_0_10px_rgba(212,175,55,0.28)]"
                              />
                            </div>
                            <span className="text-[11px] text-[#9FB0AA]">{b.day}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </GlassCard>
              </div>
            </TabsContent>

            <TabsContent value="feedback" className="space-y-4">
              <div className="mx-auto max-w-md space-y-3">
                <GlassCard className="p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="flex items-center gap-1 text-base font-bold text-[#F4F7F6]">
                        <MessageSquareWarning className="h-4 w-4 text-amber-400" /> Private Feedback Inbox
                      </h2>
                      <p className="text-xs text-[#9FB0AA]">
                        1–3★ customer issues resolved privately before Google.
                      </p>
                    </div>
                    {hasAssignedSlot && (
                      <button
                        type="button"
                        onClick={() => loadFeedbackInbox(rawSlotCode, shop?.id)}
                        className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-[#D4AF37]/24 bg-[#0A1412] px-2.5 py-1 text-xs font-semibold text-[#F4F7F6] transition hover:border-[#D4AF37]/55"
                      >
                        <RefreshCw className="h-3.5 w-3.5 text-[#E5C76B]" />
                        Refresh
                      </button>
                    )}
                  </div>

                  {!hasAssignedSlot ? (
                    <div className="rounded-xl border border-white/[0.08] bg-[#0A1412] p-4 text-center text-xs text-[#9FB0AA]">
                      Slot assign hone ke baad feedback inbox active hoga.
                    </div>
                  ) : loadingFeedback ? (
                    <ListSkeleton rows={3} rowClassName="h-16" />
                  ) : feedbackList.length === 0 ? (
                    <EmptyState
                      icon={MessageSquareWarning}
                      title="No private feedback yet"
                      description="Low-rating customer messages sent from your Review Helper will appear here."
                      actionLabel="Preview Review Page"
                      onAction={() => reviewHelperUrl && window.open(reviewHelperUrl, '_blank', 'noopener,noreferrer')}
                    />
                  ) : (
                    <div className="space-y-2">
                      {feedbackList.map((fb) => (
                        <div
                          key={fb.id}
                          className={`rounded-xl border p-3 text-xs space-y-2 ${
                            fb.is_resolved
                              ? 'border-white/[0.08] bg-[#0A1412]/80 opacity-85'
                              : 'border-[#D4AF37]/35 bg-[#0A1412]'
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
                              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                                fb.is_resolved
                                  ? 'border-[#10B981]/35 bg-[#10B981]/14 text-[#34D399]'
                                  : 'border-rose-400/35 bg-rose-500/14 text-rose-300'
                              }`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                  fb.is_resolved ? 'bg-[#10B981]' : 'bg-rose-400'
                                }`}
                              />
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
                                className="inline-flex items-center gap-1 text-xs text-emerald-300 hover:underline"
                              >
                                <Phone className="h-3 w-3" /> {fb.contact_phone}
                              </a>
                            ) : (
                              <span className="text-xs text-slate-500">No phone shared</span>
                            )}

                            <ElasticReaction
                              active={Boolean(fb.is_resolved)}
                              disabled={resolvingId === fb.id}
                              onClick={() => handleToggleResolveFeedback(fb)}
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#D4AF37]/24 bg-[#0B1814] px-2.5 py-1 text-xs font-semibold text-[#F4F7F6] transition hover:border-[#10B981]/50 disabled:opacity-60"
                            >
                              {fb.is_resolved ? (
                                <RefreshCw className="h-3 w-3 text-[#E5C76B]" />
                              ) : (
                                <CheckCircle2 className="h-3 w-3 text-[#34D399]" />
                              )}
                              {resolvingId === fb.id
                                ? 'Updating...'
                                : fb.is_resolved
                                ? 'Reopen'
                                : 'Mark Resolved'}
                            </ElasticReaction>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </GlassCard>
              </div>
            </TabsContent>

            <TabsContent value="followups">
              <FollowupDueList shop={activeShopPayload} />
            </TabsContent>
          </Tabs>
        )}

        {activeTab === 'settings' && (
          <div className="mx-auto max-w-md space-y-4">
            <GlassCard
              as="form"
              onSubmit={handleClaimStandByToken}
              className="p-4 space-y-2"
            >
              <div className="flex items-center gap-2 text-sm font-bold text-[#E5C76B]">
                <KeyRound className="h-4 w-4" /> Link Another Stand (Access Token)
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={accessTokenInput}
                  onChange={(e) => setAccessTokenInput(e.target.value.toUpperCase())}
                  placeholder="e.g. PT06-4A9C-7E"
                  className="min-h-[44px] flex-1 rounded-xl border border-[#D4AF37]/30 bg-[#0A1412] px-3 py-2 text-xs font-mono uppercase text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
                />
                <HoldToConfirmButton
                  disabled={claimingToken || !accessTokenInput.trim()}
                  holdingLabel="Hold..."
                  onConfirm={() => handleClaimStandByToken()}
                  className="min-h-[44px] rounded-xl bg-gradient-to-r from-[#E5C76B] via-[#D4AF37] to-[#9C791B] px-4 py-2 text-xs font-extrabold text-[#06100D] disabled:opacity-60"
                >
                  {claimingToken ? 'Linking...' : 'Hold to Link'}
                </HoldToConfirmButton>
              </div>
            </GlassCard>

            <GlassCard
              as="form"
              onSubmit={handleSave}
              className="p-4 space-y-4"
            >
              <div>
                <h1 className="text-lg font-bold text-[#F4F7F6]">Shop &amp; Plan Settings</h1>
                <div className="mt-1.5 h-[2px] w-14 rounded-full bg-gradient-to-r from-[#E5C76B] to-transparent" />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="flex items-center gap-1 text-xs text-[#9FB0AA]">
                    <User className="h-3 w-3" /> Login Username
                  </span>
                  <input
                    type="text"
                    value={form.username}
                    disabled
                    className="min-h-[44px] w-full rounded-xl border border-white/[0.08] bg-[#0A1412]/70 px-3 py-2 text-sm text-[#9FB0AA]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="flex items-center gap-1 text-xs text-[#9FB0AA]">
                    <Mail className="h-3 w-3" /> Recovery Email
                  </span>
                  <input
                    type="email"
                    value={form.account_email}
                    onChange={handleField('account_email')}
                    placeholder="owner@shop.com"
                    className="min-h-[44px] w-full rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-3 py-2 text-sm text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
                  />
                </label>
              </div>
              <p className="text-xs text-[#9FB0AA] -mt-1.5">
                Forgot Password reset link isi email par bheja jayega.
              </p>

              <label className="block space-y-1">
                <span className="flex items-center gap-1 text-xs text-[#9FB0AA]">
                  <Building2 className="h-3 w-3" /> Shop Name
                </span>
                <input
                  type="text"
                  value={form.name}
                  onChange={handleField('name')}
                  className="min-h-[44px] w-full rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-3 py-2 text-sm text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs text-[#9FB0AA]">Category</span>
                  <select
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-3 py-2 text-sm text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
                  >
                    {CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="flex items-center gap-1 text-xs text-[#9FB0AA]">
                    <MapPin className="h-3 w-3" /> City
                  </span>
                  <input
                    type="text"
                    value={form.city}
                    onChange={handleField('city')}
                    className="min-h-[44px] w-full rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-3 py-2 text-sm text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
                  />
                </label>
              </div>

              {selectedCategory === 'other' && (
                <label className="block space-y-1">
                  <span className="flex items-center gap-1 text-xs text-[#34D399]">
                    <Tag className="h-3 w-3" /> Custom Category
                  </span>
                  <input
                    type="text"
                    required
                    value={customCategory}
                    onChange={(e) => setCustomCategory(e.target.value)}
                    placeholder="Apni category likhein (e.g. Kirana Store, Dental)"
                    className="min-h-[44px] w-full rounded-xl border border-[#10B981]/40 bg-[#0A1412] px-3 py-2 text-sm text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
                  />
                </label>
              )}

              <label className="block space-y-1">
                <span className="flex items-center gap-1 text-xs text-[#E5C76B]">
                  <Star className="h-3 w-3" /> Plan Tier
                </span>
                <select
                  value={form.plan_tier}
                  onChange={handleField('plan_tier')}
                  className="min-h-[44px] w-full rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-3 py-2 text-sm text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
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
                    className="min-h-[44px] w-full rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-3 py-2 text-sm text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
                  />
                </label>
              )}

              <label className="flex min-h-[44px] items-center justify-between rounded-xl border border-white/[0.08] bg-[#0A1412] px-4 py-2 text-xs text-[#E4ECE8]">
                <span>Show Parms Group Company branding on hub</span>
                <input
                  type="checkbox"
                  checked={form.show_parms_branding}
                  onChange={handleField('show_parms_branding')}
                  className="h-4 w-4 accent-[#10B981]"
                />
              </label>

              <ProgressButton
                type="submit"
                state={saveStatus}
                disabled={saving}
                idleContent="Save Settings →"
                loadingLabel="Saving..."
                successLabel="Settings Saved"
                errorLabel="Retry Save"
                className="min-h-[44px] w-full rounded-xl bg-gradient-to-r from-[#10B981] to-[#059669] py-2 text-sm font-bold text-[#06100D] hover:brightness-105 disabled:opacity-60"
              />

              <button
                type="button"
                onClick={handleLogout}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-rose-500/35 bg-rose-950/30 py-2 text-xs font-semibold text-rose-300"
              >
                <LogOut className="h-4 w-4" /> Sign Out
              </button>
            </GlassCard>

            {hasAssignedSlot && (
              <StandSecurityCard
                slotCode={rawSlotCode}
                standStatus={shop?.stand_status || 'ACTIVE'}
                tokenVersion={shop?.token_version || 1}
                onUpdated={() => selectShopById(shop?.id)}
                onDeactivated={handleLogout}
              />
            )}

            {/* Data Rights & Nominee Card (Section 14, Rule 14(4)) */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!nominee.name.trim() || !nominee.contact.trim()) {
                  toast.error('Please enter both nominee name and contact details.');
                  return;
                }
                try {
                  localStorage.setItem(
                    'parms_owner_nominee_draft',
                    JSON.stringify({
                      name: nominee.name.trim(),
                      contact: nominee.contact.trim(),
                      relation: nominee.relation.trim(),
                      updated_at: new Date().toISOString(),
                    })
                  );
                } catch {
                  // ignore storage errors
                }
                setNomineeSavedMsg('Nominee saved locally. Account sync arrives in Phase 2.');
                toast.success('Nominee details saved locally.');
                window.setTimeout(() => setNomineeSavedMsg(''), 3500);
              }}
              className="rounded-2xl border border-[#D4AF37]/24 bg-[rgba(11,24,20,0.84)] backdrop-blur-xl p-4 space-y-3"
            >
              <div className="space-y-1">
                <h2 className="flex items-center gap-2 text-sm font-bold text-[#F4F7F6]">
                  <ShieldCheck className="h-4 w-4 text-[#34D399]" />
                  <span>Data Rights &amp; Nominee</span>
                </h2>
                <p className="text-xs leading-relaxed text-[#9CA3AF]">
                  Designate a nominee who can exercise your account data rights in case of death or
                  incapacity (Section 14, Rule 14(4)).
                </p>
              </div>

              <div className="space-y-2.5">
                <label className="block space-y-1">
                  <span className="text-xs text-[#9CA3AF]">Nominee Full Name</span>
                  <input
                    type="text"
                    value={nominee.name}
                    onChange={(e) => setNominee((prev) => ({ ...prev, name: e.target.value }))}
                    placeholder="e.g. Priya Sharma"
                    className="w-full rounded-xl border border-white/[0.08] bg-[#0B1115] px-3 py-2 text-sm text-[#F4F7F6] placeholder:text-[#9CA3AF]/60 focus:border-[#D4AF37]/60 focus:outline-none"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs text-[#9CA3AF]">Nominee Email or Phone</span>
                  <input
                    type="text"
                    value={nominee.contact}
                    onChange={(e) => setNominee((prev) => ({ ...prev, contact: e.target.value }))}
                    placeholder="nominee@example.com or +91..."
                    className="w-full rounded-xl border border-white/[0.08] bg-[#0B1115] px-3 py-2 text-sm text-[#F4F7F6] placeholder:text-[#9CA3AF]/60 focus:border-[#D4AF37]/60 focus:outline-none"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs text-[#9CA3AF]">Relationship (optional)</span>
                  <input
                    type="text"
                    value={nominee.relation}
                    onChange={(e) => setNominee((prev) => ({ ...prev, relation: e.target.value }))}
                    placeholder="e.g. Spouse, Partner, Co-founder"
                    className="w-full rounded-xl border border-white/[0.08] bg-[#0B1115] px-3 py-2 text-sm text-[#F4F7F6] placeholder:text-[#9CA3AF]/60 focus:border-[#D4AF37]/60 focus:outline-none"
                  />
                </label>
              </div>

              {nomineeSavedMsg && (
                <p className="rounded-xl border border-[#34D399]/[0.28] bg-[#34D399]/[0.12] px-3 py-2 text-xs text-[#34D399]">
                  {nomineeSavedMsg}
                </p>
              )}

              <button
                type="submit"
                className="w-full rounded-xl border border-[#34D399]/[0.28] bg-[#34D399]/[0.12] py-2.5 text-xs font-semibold text-[#34D399] transition hover:bg-[#34D399]/[0.18]"
              >
                Save Nominee Draft
              </button>

              <p className="text-[11px] text-[#9CA3AF]">
                Stored locally in this browser until Phase 2 backend sync is enabled.
              </p>

              <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-t border-white/[0.08] pt-3 text-xs text-[#9CA3AF]">
                <Link to="/privacy" className="hover:text-[#34D399] transition">Privacy Policy</Link>
                <Link to="/terms" className="hover:text-[#34D399] transition">Terms of Service</Link>
                <Link to="/grievance" className="hover:text-[#34D399] transition">Grievance Officer</Link>
                <Link to="/login?replay=1" className="text-[#E5C76B] hover:text-[#F5DE8C] transition">Replay Intro</Link>
              </div>
            </form>
          </div>
        )}
      </div>
      </StackRecedeShell>

      <AnimatePresence>
      {showReviewModal && (
        <motion.div
          key="review-request-modal"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <motion.form
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            onSubmit={handleSubmitReviewRequest}
            className="w-full max-w-sm space-y-3 rounded-2xl border border-[#D4AF37]/25 bg-[rgba(11,24,20,0.94)] p-6 backdrop-blur-xl shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#F4F7F6]">Request Google Review URL Change</h2>
              <button
                type="button"
                onClick={() => setShowReviewModal(false)}
                className="text-[#9FB0AA] hover:text-[#F4F7F6]"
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
              className="min-h-[44px] w-full rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-3 py-2 text-xs text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
            />
            <textarea
              rows={3}
              value={reviewReqReason}
              onChange={(e) => setReviewReqReason(e.target.value)}
              placeholder="Reason for change (optional)"
              className="w-full rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-3 py-2 text-xs text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
            />
            <button
              type="submit"
              disabled={submittingReq}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-1 rounded-xl bg-gradient-to-r from-[#10B981] to-[#059669] py-2 text-xs font-bold text-[#06100D] disabled:opacity-60"
            >
              <Send className="h-3.5 w-3.5" />
              {submittingReq ? 'Sending...' : 'Submit Request'}
            </button>
          </motion.form>
        </motion.div>
      )}
      </AnimatePresence>
    </div>
    </SkeletonHandoff>

    <BottomNav
      activeId={activeTab}
      onSelect={(id) => {
        setActiveTab(id);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }}
      items={[
        { id: 'home', label: 'Home', Icon: Home },
        { id: 'qr', label: 'QR Kits', Icon: QrCode },
        { id: 'links', label: 'Links', Icon: Link2 },
        { id: 'analytics', label: 'Analytics', Icon: BarChart3 },
        { id: 'settings', label: 'Settings', Icon: Settings },
      ]}
    />
    </>
  );
}