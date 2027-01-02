import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Check,
  ClipboardList,
  Copy,
  Download,
  FileDown,
  Inbox,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Package,
  Power,
  Printer,
  QrCode,
  RefreshCw,
  RotateCcw,
  Send,
  Settings,
  ShieldCheck,
  Store,
  Trash2,
  Unlock,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import api, { clearAuthStorage } from '../api';
import useDebouncedValue from '@/hooks/useDebouncedValue';
import { AdminDashboardSkeleton, EmptyState } from '@/components/PageSkeletons';
import {
  HoldToConfirmButton,
  NumberRoll,
  SkeletonHandoff,
  StackRecedeShell,
  TabPill,
} from '@/components/motion';
import { hapticDetent } from '@/lib/haptics';
import { toast } from 'sonner';
import AdminBroadcast from '../components/AdminBroadcast';
import StandLifecyclePanel from '../components/admin/StandLifecyclePanel';
import DualQRCard from '../components/DualQRCard';
import { renderQrToDataUrl } from '@/lib/qrUtils';
import { downloadSlotsRangePdf } from '@/lib/pdfExport';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

const BATCH_HISTORY_KEY = 'parms_slot_batch_history_v1';

const PERMISSION_FIELDS = [
  ['can_view_finance', 'View Finance'],
  ['can_settle_payouts', 'Settle Payouts'],
  ['can_manage_expenses', 'Manage Expenses'],
  ['can_issue_refunds', 'Issue Refunds'],
  ['can_delete_shops', 'Delete Shops'],
  ['can_export_csv', 'Export CSV'],
];

function resolvePath(path) {
  const base = (api?.defaults?.baseURL || '').replace(/\/+$/, '');
  if (base.endsWith('/api')) return path;
  return path.startsWith('/api/') ? path : `/api${path.startsWith('/') ? '' : '/'}${path}`;
}

function normalizePrefix(raw) {
  const p = (raw || 'pt-').trim().toLowerCase();
  if (!p) return 'pt-';
  return p.endsWith('-') ? p : `${p}-`;
}

function getAuthToken() {
  return (
    localStorage.getItem('parms_access_token') ||
    localStorage.getItem('access_token') ||
    localStorage.getItem('access') ||
    sessionStorage.getItem('parms_admin_verified_token') ||
    ''
  );
}

function getAuthHeaders() {
  const token = getAuthToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function decodeJwtClaims(token) {
  try {
    const part = token?.split('.')[1];
    if (!part) return null;
    const norm = part.replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(norm));
  } catch {
    return null;
  }
}

function parseSlotNumber(code, prefix) {
  if (!code || !prefix) return null;
  const cleanCode = String(code).trim().toLowerCase();
  const cleanPrefix = normalizePrefix(prefix);
  if (!cleanCode.startsWith(cleanPrefix)) return null;
  const rest = cleanCode.slice(cleanPrefix.length);
  return /^\d+$/.test(rest) ? Number(rest) : null;
}

function sortSlotsSequential(list) {
  return [...list].sort((a, b) => {
    const codeA = String(a?.code || '').toLowerCase();
    const codeB = String(b?.code || '').toLowerCase();
    const mA = codeA.match(/^([a-z-]+?)(\d+)$/);
    const mB = codeB.match(/^([a-z-]+?)(\d+)$/);
    if (mA && mB) {
      const pCmp = mA[1].localeCompare(mB[1]);
      if (pCmp !== 0) return pCmp;
      return Number(mA[2]) - Number(mB[2]);
    }
    return codeA.localeCompare(codeB);
  });
}

function sortBatchesSequential(list) {
  return [...list].sort((a, b) => {
    const pCmp = normalizePrefix(a.prefix).localeCompare(normalizePrefix(b.prefix));
    if (pCmp !== 0) return pCmp;
    const sCmp = (Number(a.start_num) || 0) - (Number(b.start_num) || 0);
    if (sCmp !== 0) return sCmp;
    return (Number(a.id) || 0) - (Number(b.id) || 0);
  });
}

function loadStoredBatches() {
  try {
    const raw = localStorage.getItem(BATCH_HISTORY_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveStoredBatches(list) {
  try {
    localStorage.setItem(BATCH_HISTORY_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatInr(val) {
  return `₹${Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function extractApiError(err, fallback) {
  const status = err?.response?.status;
  const data = err?.response?.data;
  let detail = '';
  if (typeof data === 'string') {
    const looksLikeHtml = /<!doctype|<html|<head|<body/i.test(data);
    detail = looksLikeHtml
      ? 'Server encountered an unexpected error. Please try again shortly.'
      : data.trim().slice(0, 180);
  } else if (data && typeof data === 'object') {
    detail = data.detail || data.message || data.error || '';
  }
  if (status && detail) return `${fallback} (HTTP ${status}): ${detail}`;
  if (status) return `${fallback} (HTTP ${status}).`;
  return `${fallback}: ${err?.message || 'Network error'}`;
}

function DonutChart({ segments, size = 88 }) {
  const total = Math.max(1, segments.reduce((s, x) => s + (Number(x.value) || 0), 0));
  const r = 34;
  const circ = 2 * Math.PI * r;
  let offset = 0;

  return (
    <svg width={size} height={size} viewBox="0 0 96 96" className="shrink-0">
      <circle cx="48" cy="48" r={r} fill="none" stroke="#1e293b" strokeWidth="10" />
      {segments.map((seg) => {
        const frac = (Number(seg.value) || 0) / total;
        const dash = frac * circ;
        const el = (
          <circle
            key={seg.label}
            cx="48"
            cy="48"
            r={r}
            fill="none"
            stroke={seg.color}
            strokeWidth="10"
            strokeDasharray={`${dash} ${circ - dash}`}
            strokeDashoffset={-offset}
            transform="rotate(-90 48 48)"
          />
        );
        offset += dash;
        return el;
      })}
    </svg>
  );
}

export default function AdminDashboard() {
  const navigate = useNavigate();
  const [activeNav, setActiveNav] = useState('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [shops, setShops] = useState([]);
  const [owners, setOwners] = useState([]);
  const [directoryTab, setDirectoryTab] = useState('shops');
  const [shopSearch, setShopSearch] = useState('');
  const debouncedShopSearch = useDebouncedValue(shopSearch, 300);
  const [groupByOwner, setGroupByOwner] = useState(true);
  const [pendingShops, setPendingShops] = useState([]);
  const [slots, setSlots] = useState([]);
  const [batchHistory, setBatchHistory] = useState(() => sortBatchesSequential(loadStoredBatches()));
  const [lastCreatedTokens, setLastCreatedTokens] = useState([]);
  const [deletingBatchId, setDeletingBatchId] = useState(null);
  const [deleteSlotsWithBatch, setDeleteSlotsWithBatch] = useState(true);
  const [purgingSlots, setPurgingSlots] = useState(false);
  const [employees, setEmployees] = useState([]);
  const [roles, setRoles] = useState([]);
  const [me, setMe] = useState(null);
  const [summary, setSummary] = useState(null);

  const [analyticsPeriod, setAnalyticsPeriod] = useState('7d');
  const [selectedShopId, setSelectedShopId] = useState(null);

  const [roleForm, setRoleForm] = useState({
    username: '',
    role: 'FINANCE_ADMIN',
    can_view_finance: true,
    can_manage_expenses: true,
    can_export_csv: true,
    can_settle_payouts: false,
    can_issue_refunds: false,
    can_delete_shops: false,
  });

  const [requests, setRequests] = useState([]);
  const [transferRequests, setTransferRequests] = useState([]);
  const [staleDeactivations, setStaleDeactivations] = useState([]);
  const [lifecycleRefreshKey, setLifecycleRefreshKey] = useState(0);
  const [lifecycleInitialBucket, setLifecycleInitialBucket] = useState('active');
  const [deleteOwnerTarget, setDeleteOwnerTarget] = useState(null);
  const [requestBusyId, setRequestBusyId] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);
  const [slotInputs, setSlotInputs] = useState({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [batchBusy, setBatchBusy] = useState(false);

  const [orders, setOrders] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [inventory, setInventory] = useState([]);
  const [payouts, setPayouts] = useState([]);
  const [settleDrawerPayout, setSettleDrawerPayout] = useState(null);
  const [settleForm, setSettleForm] = useState({ amount: '', payment_method: 'UPI', utr_ref: '', notes: '' });

  const [expenseForm, setExpenseForm] = useState({
    category: 'MATERIAL',
    city: 'Pune',
    amount: '',
    expense_date: new Date().toISOString().slice(0, 10),
    vendor: '',
    notes: '',
  });
  const [inventoryForm, setInventoryForm] = useState({
    sku: 'NTAG213',
    name: 'NTAG213 NFC Sticker',
    unit: 'pcs',
    qty_on_hand: '100',
    reorder_level: '20',
    avg_unit_cost: '18',
  });

  const [showPrintGrid, setShowPrintGrid] = useState(false);
  const [pdfPreview, setPdfPreview] = useState(null);
  const [buildingPdf, setBuildingPdf] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [onlyUnclaimedPrint, setOnlyUnclaimedPrint] = useState(true);
  const [pdfRange, setPdfRange] = useState({ start: 1, end: 10 });
  const [errorMsg, setErrorMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [selectedQrShop, setSelectedQrShop] = useState(null);
  const [copiedId, setCopiedId] = useState(null);

  const [batchForm, setBatchForm] = useState({
    prefix: 'pt-',
    addCount: 10,
    start: 1,
    end: 10,
    pad: 3,
    city: 'Pune',
    plan_tier: 'starter',
    qrs_per_slot: 2,
    unit_cogs_inr: '0',
  });

  const clearBanners = () => {
    setErrorMsg('');
    setStatusMsg('');
  };

  const handleLogout = () => {
    clearAuthStorage();
    navigate('/login', { replace: true });
  };

  const sortedSlots = useMemo(() => sortSlotsSequential(slots), [slots]);

  const filteredShops = useMemo(() => {
    const q = debouncedShopSearch.trim().toLowerCase();
    if (!q) return shops;
    return shops.filter(
      (s) =>
        String(s.name || '').toLowerCase().includes(q) ||
        String(s.card_code || '').toLowerCase().includes(q) ||
        String(s.account_email || s.owner_email || '').toLowerCase().includes(q) ||
        String(s.username || s.owner_username || '').toLowerCase().includes(q)
    );
  }, [shops, debouncedShopSearch]);

  const filteredOwners = useMemo(() => {
    const q = debouncedShopSearch.trim().toLowerCase();
    if (!q) return owners;
    return owners.filter(
      (o) =>
        String(o.username || '').toLowerCase().includes(q) ||
        String(o.email || '').toLowerCase().includes(q) ||
        String(o.phone || '').toLowerCase().includes(q) ||
        (o.shops || []).some((s) => String(s.name || '').toLowerCase().includes(q))
    );
  }, [owners, debouncedShopSearch]);

  const groupedShops = useMemo(() => {
    if (!groupByOwner) return null;
    const map = new Map();
    for (const s of filteredShops) {
      const key = (s.account_email || s.owner_email || s.username || s.owner_username || `shop-${s.id}`).toLowerCase();
      const entry = map.get(key) || {
        key,
        ownerLabel: s.account_email || s.owner_email || s.username || 'Owner',
        username: s.username || s.owner_username || '',
        shops: [],
      };
      entry.shops.push(s);
      map.set(key, entry);
    }
    return Array.from(map.values());
  }, [filteredShops, groupByOwner]);

  const syncNextRangeFromCount = (nextPrefix, nextCount, currentSlots = sortedSlots) => {
    const prefix = normalizePrefix(nextPrefix);
    let maxNum = 0;
    for (const s of currentSlots) {
      const n = parseSlotNumber(s.code, prefix);
      if (n !== null && n > maxNum) maxNum = n;
    }
    const start = maxNum + 1;
    const count = Math.max(1, Math.min(5000, Number(nextCount) || 1));
    setBatchForm((prev) => ({
      ...prev,
      prefix: nextPrefix,
      addCount: count,
      start,
      end: start + count - 1,
    }));
    setPdfRange({ start, end: start + count - 1 });
  };

  const loadSummary = async (period = analyticsPeriod) => {
    const headers = getAuthHeaders();
    const res = await api
      .get(resolvePath(`/admin/dashboard/summary/?city=Pune&period=${encodeURIComponent(period)}`), { headers })
      .catch(() => ({ data: null }));
    if (res.data) setSummary(res.data);
  };

  const loadAll = async (period = analyticsPeriod) => {
    setLoading(true);
    clearBanners();
    const rawToken = getAuthToken();
    const headers = rawToken ? { Authorization: `Bearer ${rawToken}` } : {};
    if (!headers.Authorization) {
      handleLogout();
      return;
    }

    try {
      const jwtClaims = decodeJwtClaims(rawToken);
      let meData = null;
      let meFailed = false;
      try {
        const meRes = await api.get(resolvePath('/auth/me/'), { headers });
        meData = meRes.data || null;
      } catch (meErr) {
        if (meErr?.response?.status === 401) throw meErr;
        meFailed = true;
        meData = {
          username: jwtClaims?.username || 'Admin',
          admin_role: jwtClaims?.admin_role || (jwtClaims?.is_superuser ? 'SUPER_ADMIN' : 'ADMIN'),
          role_version: jwtClaims?.role_version || 1,
          is_super_admin: Boolean(jwtClaims?.is_superuser),
          is_superuser: Boolean(jwtClaims?.is_superuser),
          permissions: {
            can_view_finance: Boolean(jwtClaims?.is_superuser),
            can_manage_expenses: Boolean(jwtClaims?.is_superuser),
            can_delete_shops: Boolean(jwtClaims?.is_superuser),
            can_settle_payouts: Boolean(jwtClaims?.is_superuser),
            can_export_csv: Boolean(jwtClaims?.is_superuser),
          },
        };
      }

      setMe(meData);
      if (meData?.role_version !== undefined && meData?.role_version !== null) {
        localStorage.setItem('parms_role_version', String(meData.role_version));
      }

      const safeGet = async (path, fallback) => {
        try {
          const r = await api.get(resolvePath(path), { headers });
          const data = r.data;
          if (Array.isArray(fallback) && !Array.isArray(data) && Array.isArray(data?.results)) {
            return data.results;
          }
          return data;
        } catch (e) {
          if (e?.response?.status === 401) throw e;
          return fallback;
        }
      };

      const [
        sumData,
        shopsData,
        ownersData,
        pendingData,
        slotsData,
        batchesData,
        empData,
        reqData,
        transfersPayload,
        auditData,
        rolesData,
        ordersData,
        expData,
        invData,
        payData,
      ] = await Promise.all([
        safeGet(`/admin/dashboard/summary/?city=Pune&period=${encodeURIComponent(period)}`, null),
        safeGet('/admin/shops/', []),
        safeGet('/admin/owners/', []),
        safeGet('/admin/shops/pending/', []),
        safeGet('/admin/slots/', []),
        safeGet('/admin/slots/batches/', null),
        safeGet('/admin/employees/', []),
        safeGet('/admin/requests/', []),
        safeGet('/admin/transfers/', { transfers: [], stale_deactivations: [] }),
        safeGet('/admin/audit-logs/', []),
        safeGet('/admin/roles/', []),
        safeGet('/admin/orders/', []),
        safeGet('/admin/expenses/', []),
        safeGet('/admin/inventory/', []),
        safeGet('/admin/payouts/', []),
      ]);

      if (sumData) setSummary(sumData);

      const shopList = Array.isArray(shopsData) ? shopsData : [];
      const ownerList = Array.isArray(ownersData) ? ownersData : [];
      const pendingList = Array.isArray(pendingData) ? pendingData : [];
      setShops(shopList);
      setOwners(ownerList);
      setPendingShops(pendingList);

      if (shopList.length > 0) {
        setSelectedShopId((prev) => (prev && shopList.some((s) => s.id === prev) ? prev : shopList[0].id));
      } else {
        setSelectedShopId(null);
      }

      const nextInputs = {};
      shopList.forEach((s) => { nextInputs[s.id] = s.card_code || ''; });
      pendingList.forEach((s) => { nextInputs[s.id] = s.card_code || ''; });
      setSlotInputs(nextInputs);

      const orderedSlots = sortSlotsSequential(Array.isArray(slotsData) ? slotsData : []);
      setSlots(orderedSlots);

      if (Array.isArray(batchesData)) {
        const orderedDb = sortBatchesSequential(batchesData);
        setBatchHistory(orderedDb);
        saveStoredBatches(orderedDb);
      } else {
        setBatchHistory(sortBatchesSequential(loadStoredBatches()));
      }

      setEmployees(Array.isArray(empData) ? empData : []);
      setRoles(Array.isArray(rolesData) ? rolesData : []);
      setRequests(Array.isArray(reqData) ? reqData : []);
      setTransferRequests(Array.isArray(transfersPayload?.transfers) ? transfersPayload.transfers : []);
      setStaleDeactivations(Array.isArray(transfersPayload?.stale_deactivations) ? transfersPayload.stale_deactivations : []);
      setAuditLogs(Array.isArray(auditData) ? auditData : []);
      setOrders(Array.isArray(ordersData) ? ordersData : []);
      setExpenses(Array.isArray(expData) ? expData : []);
      setInventory(Array.isArray(invData) ? invData : []);
      setPayouts(Array.isArray(payData) ? payData : []);

      if (meFailed && !sumData && shopList.length === 0 && orderedSlots.length === 0) {
        setErrorMsg('Backend /auth/me/ temporarily unavailable (500). Using fallback session.');
      }
    } catch (err) {
      if (err?.response?.status === 401) {
        handleLogout();
        return;
      }
      setErrorMsg(extractApiError(err, 'Admin data load nahi ho paya'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isOwnerAccess = Boolean(me?.is_super_admin || me?.is_superuser || me?.admin_role === 'SUPER_ADMIN');
  const canViewFinance = Boolean(isOwnerAccess || me?.permissions?.can_view_finance);
  const canManageExpenses = Boolean(isOwnerAccess || me?.permissions?.can_manage_expenses);
  const canDeleteShops = Boolean(isOwnerAccess || me?.permissions?.can_delete_shops);
  const canSettlePayouts = Boolean(isOwnerAccess || me?.permissions?.can_settle_payouts);
  const canExportCsv = Boolean(isOwnerAccess || me?.permissions?.can_export_csv);

  const pendingChangeRequestsCount = useMemo(
    () => requests.filter((r) => r.status === 'pending').length,
    [requests]
  );
  const pendingTransfersCount = useMemo(
    () => transferRequests.filter((t) => t.status === 'PENDING').length,
    [transferRequests]
  );
  const pendingRequestsCount =
    pendingChangeRequestsCount + pendingTransfersCount + staleDeactivations.length;

  const handleTransferDecision = async (tr, action) => {
    setRequestBusyId(`tr-${tr.id}`);
    clearBanners();
    try {
      const token = localStorage.getItem('parms_access_token');
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      if (action === 'approve') {
        await api.post(resolvePath(`/admin/transfers/${tr.id}/approve/`), {}, { headers });
        toast.success(`Transfer approved & token rotated for ${tr.slot_code}`);
      } else if (action === 'unlink') {
        await api.post(
          resolvePath(`/admin/stands/${encodeURIComponent(tr.slot_code)}/unlink/`),
          { reason: tr.reason || 'Unlinked from Requests Queue' },
          { headers }
        );
        toast.success(`${tr.slot_code} unlinked to Previously Assigned Pool`);
      } else {
        await api.post(resolvePath(`/admin/transfers/${tr.id}/reject/`), {}, { headers });
        toast.success(`Transfer rejected for ${tr.slot_code}`);
      }
      setLifecycleRefreshKey((k) => k + 1);
      await loadAll(analyticsPeriod);
    } catch (err) {
      const msg = extractApiError(err, 'Transfer action failed');
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setRequestBusyId(null);
    }
  };

  const handleUnlinkStaleStand = async (item) => {
    setRequestBusyId(`stale-${item.slot_code}`);
    clearBanners();
    try {
      const token = localStorage.getItem('parms_access_token');
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      await api.post(
        resolvePath(`/admin/stands/${encodeURIComponent(item.slot_code)}/unlink/`),
        { reason: item.audit_action || 'owner_account_deleted' },
        { headers }
      );
      toast.success(`${item.slot_code} cleaned up & moved to Previously Assigned Pool`);
      setLifecycleRefreshKey((k) => k + 1);
      await loadAll(analyticsPeriod);
    } catch (err) {
      const msg = extractApiError(err, 'Failed to unlink stale stand');
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setRequestBusyId(null);
    }
  };
  const pendingEmployeesCount = useMemo(
    () => employees.filter((e) => e.approval_status === 'pending').length,
    [employees]
  );
  const lowStockCount = useMemo(() => inventory.filter((i) => i.is_low_stock).length, [inventory]);
  const pendingPayoutsCount = payouts.filter((p) => p.status !== 'PAID').length;

  const heldShopIds = useMemo(() => {
    const ids = new Set();
    for (const o of orders) {
      if (o.payment_hold && o.shop) ids.add(Number(o.shop));
    }
    return ids;
  }, [orders]);

  const navItems = useMemo(() => {
    const items = [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, show: true },
      { id: 'requests', label: 'Requests & Approvals', icon: Inbox, count: pendingRequestsCount, show: true },
      { id: 'shops', label: 'Shops & Directory', icon: Store, count: shops.length, show: true },
      { id: 'broadcast', label: 'Broadcast', icon: Send, count: shops.length, show: true },
      { id: 'qr-grid', label: 'QR Grid & Stands', icon: QrCode, count: sortedSlots.length, show: true },
      { id: 'stands-lifecycle', label: 'Stand Lifecycle', icon: Layers, count: sortedSlots.length, show: true },
      { id: 'pdf-gen', label: 'Range PDF Generator', icon: Printer, count: batchHistory.length, show: true },
      { id: 'staff', label: 'Staff Management', icon: Users, count: pendingEmployeesCount || employees.length, show: isOwnerAccess },
      { id: 'payouts', label: 'Payouts', icon: Wallet, count: pendingPayoutsCount, show: canViewFinance || canSettlePayouts },
      { id: 'inventory', label: 'Stock & Inventory', icon: Package, count: lowStockCount, show: canManageExpenses },
      { id: 'audit', label: 'Audit Logs', icon: ClipboardList, show: isOwnerAccess },
      { id: 'settings', label: 'System Settings', icon: Settings, show: isOwnerAccess },
    ];
    return items.filter((i) => i.show);
  }, [pendingRequestsCount, shops.length, sortedSlots.length, batchHistory.length, pendingEmployeesCount, employees.length, pendingPayoutsCount, lowStockCount, isOwnerAccess, canViewFinance, canSettlePayouts, canManageExpenses]);

  useEffect(() => {
    if (navItems.length > 0 && !navItems.some((n) => n.id === activeNav)) {
      setActiveNav(navItems[0].id);
    }
  }, [navItems, activeNav]);

  const handlePurgeUnclaimedSlots = async (skipConfirm = false) => {
    if (!skipConfirm && !window.confirm('Saare unclaimed/dummy slots aur unke batches clean karein? Claimed shops safe rahenge.')) return;
    setPurgingSlots(true);
    clearBanners();
    try {
      const res = await api.post(resolvePath('/admin/slots/purge-unclaimed/'), {}, { headers: getAuthHeaders() });
      setBatchHistory([]);
      setLastCreatedTokens([]);
      saveStoredBatches([]);
      setStatusMsg(res?.data?.detail || 'Unclaimed slots purged.');
      await loadAll(analyticsPeriod);
    } catch (err) {
      if (err?.response?.status === 401) {
        handleLogout();
        return;
      }
      setErrorMsg(extractApiError(err, 'Purge unclaimed slots failed'));
    } finally {
      setPurgingSlots(false);
    }
  };

  const handleDeleteOwnerAccount = async (ownerRow) => {
    if (!ownerRow?.user_id) return;
    setBusyId(`owner-${ownerRow.user_id}`);
    clearBanners();
    try {
      const res = await api.delete(resolvePath(`/admin/owners/${ownerRow.user_id}/`), {
        headers: getAuthHeaders(),
      });
      const msg = res?.data?.detail || `Owner "${ownerRow.username}" deleted.`;
      setStatusMsg(msg);
      toast.success(msg);
      const deletedShopIds = new Set((ownerRow.shops || []).map((s) => s.id));
      if (deletedShopIds.size > 0) {
        setSelectedShopId((prev) => (prev && deletedShopIds.has(prev) ? null : prev));
      }
      setDeleteOwnerTarget(null);
      setLifecycleRefreshKey((k) => k + 1);
      await loadAll(analyticsPeriod);
    } catch (err) {
      if (err?.response?.status === 401) {
        handleLogout();
        return;
      }
      const msg = extractApiError(err, 'Owner account delete failed');
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setBusyId(null);
    }
  };

  const handleEmployeeAction = async (profileId, actionName) => {
    setBusyId(profileId);
    clearBanners();
    try {
      await api.post(
        resolvePath(`/admin/employees/${profileId}/${actionName}/`),
        {},
        { headers: getAuthHeaders() }
      );
      setStatusMsg(`Employee #${profileId} ${actionName}d.`);
      await loadAll(analyticsPeriod);
    } catch (err) {
      if (err?.response?.status === 401) {
        handleLogout();
        return;
      }
      setErrorMsg(extractApiError(err, `Employee ${actionName} failed`));
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteEmployee = async (emp) => {
    if (!window.confirm(`Delete employee "${emp.username}" aur uska account?`)) return;
    setBusyId(emp.id);
    clearBanners();
    try {
      await api.delete(resolvePath(`/admin/employees/${emp.id}/?delete_user=true`), {
        headers: getAuthHeaders(),
      });
      setStatusMsg(`Employee "${emp.username}" deleted.`);
      await loadAll(analyticsPeriod);
    } catch (err) {
      if (err?.response?.status === 401) {
        handleLogout();
        return;
      }
      setErrorMsg(extractApiError(err, 'Employee delete failed'));
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateRole = async (assignment, patch) => {
    setBusyId(assignment.id);
    clearBanners();
    try {
      await api.patch(resolvePath(`/admin/roles/${assignment.id}/`), patch, {
        headers: getAuthHeaders(),
      });
      setStatusMsg(`Updated ${assignment.username} role/permissions.`);
      await loadAll(analyticsPeriod);
    } catch (err) {
      if (err?.response?.status === 401) {
        handleLogout();
        return;
      }
      setErrorMsg(extractApiError(err, 'Role update failed'));
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokeRole = async (assignment) => {
    if (!window.confirm(`Revoke admin role for "${assignment.username}"?`)) return;
    setBusyId(assignment.id);
    clearBanners();
    try {
      await api.delete(resolvePath(`/admin/roles/${assignment.id}/`), {
        headers: getAuthHeaders(),
      });
      setStatusMsg(`Role revoked for ${assignment.username}.`);
      await loadAll(analyticsPeriod);
    } catch (err) {
      if (err?.response?.status === 401) {
        handleLogout();
        return;
      }
      setErrorMsg(extractApiError(err, 'Role revoke failed'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteBatch = async (batch) => {
    if (!batch?.id) return;
    const label = `${normalizePrefix(batch.prefix)}${batch.start_num} → ${normalizePrefix(batch.prefix)}${batch.end_num}`;
    const confirmText = deleteSlotsWithBatch
      ? `Batch #${batch.id} (${label}) aur uske unclaimed dummy slots delete karein?`
      : `Batch #${batch.id} (${label}) history se delete karein?`;
    if (!window.confirm(confirmText)) return;

    setDeletingBatchId(batch.id);
    clearBanners();
    try {
      const query = deleteSlotsWithBatch ? '?delete_slots=true' : '?delete_slots=false';
      const res = await api.delete(resolvePath(`/admin/slots/batches/${batch.id}/${query}`), {
        headers: getAuthHeaders(),
      });
      const nextHistory = sortBatchesSequential(batchHistory.filter((b) => Number(b.id) !== Number(batch.id)));
      setBatchHistory(nextHistory);
      saveStoredBatches(nextHistory);
      setStatusMsg(
        deleteSlotsWithBatch
          ? `Batch #${batch.id} deleted (${res?.data?.removed_slots ?? 0} unclaimed slots removed).`
          : `Batch #${batch.id} deleted from history.`
      );
      await loadAll(analyticsPeriod);
    } catch (err) {
      if (err?.response?.status === 401) {
        handleLogout();
        return;
      }
      const nextHistory = sortBatchesSequential(batchHistory.filter((b) => Number(b.id) !== Number(batch.id)));
      setBatchHistory(nextHistory);
      saveStoredBatches(nextHistory);
      if (err?.response?.status === 404) {
        setStatusMsg(`Batch #${batch.id} UI se hata diya gaya (backend deploy pending).`);
      } else {
        setErrorMsg(extractApiError(err, 'Server batch delete failed (local entry removed)'));
      }
    } finally {
      setDeletingBatchId(null);
    }
  };

  const handleClearLocalBatches = () => {
    if (!window.confirm('Local browser batch cache clear karein?')) return;
    setBatchHistory([]);
    setLastCreatedTokens([]);
    saveStoredBatches([]);
    setStatusMsg('Local batch cache cleared.');
  };

  const handleReviewRequest = async (reqId, decision) => {
    setRequestBusyId(reqId);
    clearBanners();
    try {
      await api.post(
        resolvePath(`/admin/requests/${reqId}/${decision}/`),
        {},
        { headers: getAuthHeaders() }
      );
      setStatusMsg(
        decision === 'approve'
          ? `Request #${reqId} approved — Google Review URL updated.`
          : `Request #${reqId} rejected.`
      );
      await loadAll(analyticsPeriod);
    } catch (err) {
      if (err?.response?.status === 401) {
        handleLogout();
        return;
      }
      setErrorMsg(extractApiError(err, 'Request review failed'));
    } finally {
      setRequestBusyId(null);
    }
  };

  const handlePeriodChange = async (nextPeriod) => {
    clearBanners();
    setAnalyticsPeriod(nextPeriod);
    await loadSummary(nextPeriod);
  };

  const handleCreateBatch = async (e) => {
    e.preventDefault();
    setBatchBusy(true);
    clearBanners();
    const prefix = normalizePrefix(batchForm.prefix);
    const start = Math.max(1, Number(batchForm.start) || 1);
    const count = Math.max(1, Math.min(5000, Number(batchForm.addCount) || 1));
    const end = Math.max(start, Number(batchForm.end) || start + count - 1);
    try {
      const res = await api.post(
        resolvePath('/admin/slots/batch/'),
        {
          prefix,
          start,
          end,
          pad: Number(batchForm.pad) || 3,
          city: batchForm.city.trim() || 'Pune',
          plan_tier: batchForm.plan_tier,
          qrs_per_slot: Number(batchForm.qrs_per_slot) || 2,
          unit_cogs_inr: batchForm.unit_cogs_inr || '0',
        },
        { headers: getAuthHeaders(), timeout: 60000 }
      );

      const rawCreated = Array.isArray(res.data.created) ? res.data.created : [];
      const normalizedTokens = rawCreated
        .map((item) =>
          typeof item === 'string'
            ? { code: item, access_token: '' }
            : { code: item?.code || '', access_token: item?.access_token || '' }
        )
        .filter((x) => x.code);
      setLastCreatedTokens(normalizedTokens);

      const createdEntry = {
        id: res.data.batch_id,
        prefix,
        start_num: start,
        end_num: end,
        pad: Number(batchForm.pad) || 3,
        city: batchForm.city.trim() || 'Pune',
        created_count: res.data.created_count,
        created_at: new Date().toISOString(),
      };
      setBatchHistory((prev) => {
        const merged = sortBatchesSequential([
          ...prev.filter((b) => Number(b.id) !== Number(createdEntry.id)),
          createdEntry,
        ]);
        saveStoredBatches(merged);
        return merged;
      });

      setPdfRange({ start, end });
      setStatusMsg(
        `Batch #${res.data.batch_id}: ${res.data.created_count} created, ${res.data.skipped_count} skipped.`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Batch slots create nahi ho paye'));
    } finally {
      setBatchBusy(false);
    }
  };

  const handleCopyText = async (text, key) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // ignore
    }
  };

  const handleDownloadCsv = async (exportType) => {
    clearBanners();
    try {
      const res = await api.get(resolvePath(`/admin/exports/${exportType}/`), {
        headers: getAuthHeaders(),
        responseType: 'blob',
      });
      const blob = new Blob([res.data], { type: 'text/csv;charset=utf-8;' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `parms-${exportType}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      setStatusMsg(`Exported parms-${exportType}.csv`);
    } catch (err) {
      setErrorMsg(extractApiError(err, `CSV export (${exportType}) fail ho gaya`));
    }
  };

  const handleShopAction = async (shopId, path, body = {}) => {
    setBusyId(shopId);
    clearBanners();
    try {
      await api.post(resolvePath(path), body, { headers: getAuthHeaders() });
      setStatusMsg('Shop updated.');
      await loadAll();
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Shop action failed'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteShop = async (shop, skipConfirm = false) => {
    if (!skipConfirm && !window.confirm(`Delete "${shop.name}" aur uska owner account (agar koi aur shop nahi hai)?`)) return;
    setBusyId(shop.id);
    clearBanners();
    try {
      await api.delete(resolvePath(`/admin/shops/${shop.id}/?delete_owner=true`), { headers: getAuthHeaders() });
      if (selectedQrShop?.id === shop.id) setSelectedQrShop(null);
      setStatusMsg(`"${shop.name}" deleted.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Shop delete nahi ho paya'));
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleOrderHold = async (orderId) => {
    clearBanners();
    if (!orderId) {
      setErrorMsg('Is shop ke liye koi order nahi mila.');
      return;
    }
    const prevOrders = orders;
    // Optimistic UI update with rollback on error
    setOrders((prev) =>
      prev.map((o) => (o.id === orderId ? { ...o, payment_hold: !o.payment_hold } : o))
    );
    try {
      const res = await api.post(resolvePath(`/admin/orders/${orderId}/toggle-hold/`), {}, { headers: getAuthHeaders() });
      setOrders((prev) => prev.map((o) => (o.id === res.data.id ? res.data : o)));
      const msg = res.data.payment_hold ? 'Order & shop put on hold.' : 'Order hold released.';
      setStatusMsg(msg);
      toast.success(msg);
      await loadAll();
    } catch (err) {
      setOrders(prevOrders);
      const errText = extractApiError(err, 'Hold toggle failed');
      setErrorMsg(errText);
      toast.error(errText);
    }
  };

  const handleAssignRole = async (e) => {
    e.preventDefault();
    clearBanners();
    const cleanUsername = (roleForm.username || '').trim();
    if (!cleanUsername) {
      setErrorMsg('Username enter karein.');
      return;
    }
    try {
      await api.post(resolvePath('/admin/roles/'), { ...roleForm, username: cleanUsername }, { headers: getAuthHeaders() });
      setStatusMsg(`Role assigned to ${cleanUsername}.`);
      setRoleForm((prev) => ({ ...prev, username: '' }));
      await loadAll();
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Role assign nahi ho paya'));
    }
  };

  const handleSettlePayout = async (e) => {
    e.preventDefault();
    if (!settleDrawerPayout) return;
    clearBanners();
    try {
      const res = await api.post(resolvePath(`/admin/payouts/${settleDrawerPayout.id}/settle/`), settleForm, { headers: getAuthHeaders() });
      setPayouts((prev) => prev.map((p) => (p.id === res.data.id ? res.data : p)));
      setSettleDrawerPayout(null);
      setSettleForm({ amount: '', payment_method: 'UPI', utr_ref: '', notes: '' });
      setStatusMsg(`Payout #${res.data.id} settled.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Payout settle nahi ho paya'));
    }
  };

  const handleSaveInventory = async (e) => {
    e.preventDefault();
    clearBanners();
    try {
      await api.post(resolvePath('/admin/inventory/'), inventoryForm, { headers: getAuthHeaders() });
      setStatusMsg('Inventory saved.');
      await loadAll();
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Inventory failed'));
    }
  };

  const handleAdjustInventory = async (itemId, delta) => {
    clearBanners();
    try {
      const res = await api.post(resolvePath(`/admin/inventory/${itemId}/adjust/`), { delta }, { headers: getAuthHeaders() });
      setInventory((prev) => prev.map((it) => (it.id === res.data.id ? res.data : it)));
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Stock adjust failed'));
    }
  };

  const handleCreateExpense = async (e) => {
    e.preventDefault();
    clearBanners();
    try {
      await api.post(resolvePath('/admin/expenses/'), expenseForm, { headers: getAuthHeaders() });
      setExpenseForm((prev) => ({ ...prev, amount: '', vendor: '', notes: '' }));
      setStatusMsg('Expense logged.');
      await loadAll();
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Expense failed'));
    }
  };

  const handleCopyEmail = async (email, shopId) => {
    if (!email) return;
    try {
      await navigator.clipboard.writeText(email);
      setCopiedId(shopId);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // ignore
    }
  };

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://parms-smarttap.vercel.app';
  const apiBase = (api?.defaults?.baseURL || 'https://parms-smarttap.onrender.com/api').replace(/\/$/, '');

  const rangedSlots = useMemo(() => {
    const prefix = normalizePrefix(batchForm.prefix);
    const minN = Math.min(Number(pdfRange.start) || 1, Number(pdfRange.end) || 1);
    const maxN = Math.max(Number(pdfRange.start) || 1, Number(pdfRange.end) || 1);
    return sortedSlots.filter((slot) => {
      if (onlyUnclaimedPrint && (slot.is_claimed || (slot.is_assigned && slot.status === 'active'))) return false;
      const num = parseSlotNumber(slot.code, prefix);
      return num !== null && num >= minN && num <= maxN;
    });
  }, [sortedSlots, batchForm.prefix, pdfRange.start, pdfRange.end, onlyUnclaimedPrint]);

  useEffect(() => {
    if (!showPrintGrid && !pdfPreview && !selectedQrShop) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (pdfPreview) setPdfPreview(null);
        else if (showPrintGrid) setShowPrintGrid(false);
        else if (selectedQrShop) setSelectedQrShop(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showPrintGrid, pdfPreview, selectedQrShop]);

  const openPdfWindowForRange = async ({ prefix, pad, startNum, endNum, labelPrefix }) => {
    clearBanners();
    const cleanPrefix = normalizePrefix(prefix || batchForm.prefix);
    const cleanPad = Number(pad || batchForm.pad) || 3;
    const minN = Math.min(Number(startNum) || 1, Number(endNum) || 1);
    const maxN = Math.max(Number(startNum) || 1, Number(endNum) || 1);

    const targetSlots = sortedSlots.filter((slot) => {
      if (onlyUnclaimedPrint && (slot.is_claimed || (slot.is_assigned && slot.status === 'active'))) return false;
      const num = parseSlotNumber(slot.code, cleanPrefix);
      return num !== null && num >= minN && num <= maxN;
    });

    if (targetSlots.length === 0) {
      return setErrorMsg(`Range ${cleanPrefix}${minN}-${maxN} mein koi slot nahi mila.`);
    }

    const title = `${labelPrefix} (${cleanPrefix}${String(minN).padStart(cleanPad, '0')} to ${cleanPrefix}${String(maxN).padStart(cleanPad, '0')})`;
    setBuildingPdf(true);
    setPdfPreview({ title, cards: [], loading: true });
    try {
      const cards = await Promise.all(
        targetSlots.map(async (slot) => {
          const hubUrl = String(slot.hub_url || `${origin}/s/${slot.code}`).trim().replace(/([^:]\/)\/+/g, '$1');
          const reviewQrUrl = String(slot.review_qr_url || `${apiBase}/hub/${slot.code}/review/`).trim().replace(/([^:]\/)\/+/g, '$1');
          const [hubQrImg, reviewQrImg] = await Promise.all([
            renderQrToDataUrl(hubUrl, { exportSize: 480, outerPad: 8, margin: 1, showCenterLogo: true }),
            renderQrToDataUrl(reviewQrUrl, { exportSize: 480, outerPad: 8, margin: 1, showCenterLogo: true }),
          ]);
          return {
            code: String(slot.code).toUpperCase(),
            label: slot.is_claimed ? slot.shop_name : 'Unclaimed Stand',
            tokenLabel: slot.access_token ? `Token: ${slot.access_token}` : 'Token: Pending Migration',
            hubQrImg,
            reviewQrImg,
          };
        })
      );
      setPdfPreview({ title, cards, loading: false });
    } catch {
      setPdfPreview(null);
      setErrorMsg('PDF preview generate karne mein error aaya.');
    } finally {
      setBuildingPdf(false);
    }
  };

  const handlePrintPreviewPdf = () => {
    if (!pdfPreview || !pdfPreview.cards?.length) return;
    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) {
      toast.error('Popup blocked — allow popups to print PDF.');
      return;
    }
    win.opener = null;
    const cardsHtml = pdfPreview.cards
      .map(
        (c) =>
          `<div class="card"><div class="head"><strong>${escapeHtml(c.code)}</strong><span>${escapeHtml(c.label)}</span></div><div class="tok">${escapeHtml(c.tokenLabel)}</div><div class="qrs"><div class="qr"><img src="${escapeHtml(c.hubQrImg)}" alt="Social QR" /><div>Social / Hub QR</div></div><div class="qr"><img src="${escapeHtml(c.reviewQrImg)}" alt="Google Review QR" /><div>Google Review QR</div></div></div></div>`
      )
      .join('');
    win.document.write(
      `<!doctype html><html><head><meta charset="utf-8" /><title>${escapeHtml(pdfPreview.title)}</title><style>@page{size:A4;margin:12mm}body{font-family:Arial,sans-serif;margin:0;padding:12px;background:#fff;color:#050C0A}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.card{border:1.5px solid #94a3b8;border-radius:10px;padding:10px;break-inside:avoid;page-break-inside:avoid;background:#fff}.head{display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px;border-bottom:1px solid #e2e8f0;padding-bottom:4px}.tok{font-family:monospace;font-size:11px;font-weight:700;color:#0f766e;background:#f0fdfa;border:1px dashed #14b8a6;border-radius:6px;padding:4px 6px;margin-bottom:8px;text-align:center}.qrs{display:grid;grid-template-columns:1fr 1fr;gap:8px;text-align:center}.qr{border:1px solid #cbd5e1;border-radius:8px;padding:6px;font-size:10px;font-weight:700;background:#fff}.qr img{width:124px;height:124px;object-fit:contain;display:block;margin:0 auto 4px}</style></head><body><h1>${escapeHtml(pdfPreview.title)} (${pdfPreview.cards.length} slots)</h1><div class="grid">${cardsHtml}</div><script>window.onload=function(){setTimeout(function(){window.print()},450)}</script></body></html>`
    );
    win.document.close();
  };

  const handleDownloadPreviewPdf = async () => {
    if (!pdfPreview || !pdfPreview.cards?.length || downloadingPdf) return;
    setDownloadingPdf(true);
    const toastId = toast.loading('Generating PDF...');
    try {
      const fileName = await downloadSlotsRangePdf({
        title: pdfPreview.title,
        cards: pdfPreview.cards,
      });
      toast.success(`Downloaded ${fileName}`, { id: toastId });
    } catch {
      toast.error('PDF generation failed — opening print view.', { id: toastId });
      handlePrintPreviewPdf();
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleExportRangePdf = () => {
    openPdfWindowForRange({
      prefix: batchForm.prefix,
      pad: batchForm.pad,
      startNum: pdfRange.start,
      endNum: pdfRange.end,
      labelPrefix: 'Parms SmartTap QRs',
    });
  };

  const handleExportBatchPdf = (batch) => {
    openPdfWindowForRange({
      prefix: batch.prefix,
      pad: batch.pad || batchForm.pad,
      startNum: batch.start_num,
      end_num: batch.end_num,
      labelPrefix: `Parms SmartTap Batch #${batch.id}`,
    });
  };

  const kpis = summary?.kpis || {
    active_shops: shops.length,
    total_slots: sortedSlots.length,
    dual_qrs: sortedSlots.length * 2,
    low_stock_items: lowStockCount,
    payouts_due_inr: '0',
  };

  const tapsSeries = summary?.taps_series || [];
  const peakPoint = useMemo(() => {
    if (!tapsSeries.length) return null;
    return tapsSeries.reduce((best, cur) =>
      (Number(cur.total_taps) || 0) > (Number(best.total_taps) || 0) ? cur : best
    );
  }, [tapsSeries]);

  const dualLineGeometry = useMemo(() => {
    const width = 560;
    const height = 168;
    const padX = 24;
    const padY = 18;
    const maxVal = Math.max(
      ...tapsSeries.map((d) => Math.max(Number(d.total_taps) || 0, Number(d.review_clicks) || 0)),
      10
    );
    const n = Math.max(1, tapsSeries.length - 1);
    const pts = tapsSeries.map((d, idx) => {
      const x = padX + (idx / n) * (width - padX * 2);
      const yTap = height - padY - ((Number(d.total_taps) || 0) / maxVal) * (height - padY * 2);
      const yRev = height - padY - ((Number(d.review_clicks) || 0) / maxVal) * (height - padY * 2);
      return { ...d, x, yTap, yRev };
    });
    const tapLine = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.yTap.toFixed(1)}`).join(' ');
    const revLine = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.yRev.toFixed(1)}`).join(' ');
    return { width, height, pts, tapLine, revLine, maxVal };
  }, [tapsSeries]);

  const planDist = summary?.plan_distribution || {
    starter: shops.filter((s) => s.plan_tier === 'starter').length,
    growth: shops.filter((s) => s.plan_tier === 'growth').length,
  };
  const slotDist = summary?.slot_distribution || {
    active: shops.length,
    reserved: 0,
    unclaimed: Math.max(0, sortedSlots.length - shops.length),
  };

  const activeShopsList = useMemo(
    () =>
      shops.filter(
        (s) =>
          s.status === 'active' &&
          s.card_code &&
          !staleDeactivations.some((st) => st.slot_code?.toLowerCase() === String(s.card_code).toLowerCase())
      ),
    [shops, staleDeactivations]
  );

  const activeShop = useMemo(
    () =>
      activeShopsList.find((s) => s.id === selectedShopId) ||
      activeShopsList[0] ||
      null,
    [activeShopsList, selectedShopId]
  );
  const recentLogs = summary?.recent_logs || auditLogs.slice(0, 6);

  const renderShopRow = (s) => {
    const linkedOrder = orders.find((o) => Number(o.shop) === Number(s.id));
    return (
      <div
        key={s.id}
        className="rounded-xl border border-slate-800 bg-[#0E1726] p-3 flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2"
      >
        <span className="min-w-0 break-words">
          <strong>{s.name}</strong> · {s.card_code || '—'} · {s.business_category || 'other'} · {s.status}
          {heldShopIds.has(Number(s.id)) && (
            <span className="ml-2 rounded bg-rose-950 px-1.5 py-0.5 text-xs text-rose-200">
              HOLD
            </span>
          )}
        </span>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => handleToggleOrderHold(linkedOrder?.id)}
            className="text-amber-300 underline"
          >
            Hold Sync
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedShopId(s.id);
              setSelectedQrShop(s);
            }}
            className="text-emerald-300 underline"
          >
            Get QRs
          </button>
        </div>
      </div>
    );
  };

  const renderSidebarContent = (onSelectNav) => (
    <>
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#34D399]/[0.28] bg-[#34D399]/[0.12] font-extrabold text-emerald-300">
              P
            </div>
            <div className="min-w-0">
              <div className="text-sm font-extrabold tracking-wide text-white truncate">PARMS GROUP</div>
              <div className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> ADMIN PORTAL · LIVE
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden rounded-lg border border-slate-700 p-1.5 text-slate-300"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="space-y-1 text-xs">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  clearBanners();
                  setActiveNav(item.id);
                  onSelectNav?.();
                }}
                className={`relative flex w-full items-center justify-between rounded-xl px-3 py-2 font-semibold transition ${
                  active ? 'text-emerald-300' : 'text-slate-300 hover:bg-slate-800/60'
                }`}
              >
                {active && (
                  <TabPill
                    layoutId={onSelectNav ? 'admin-mobile-nav-pill' : 'admin-nav-pill'}
                    className="border border-[#34D399]/[0.28] bg-[#34D399]/[0.12]"
                  />
                )}
                <span className="relative z-10 flex items-center gap-2 min-w-0 truncate">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.count === 'number' && (
                  <span
                    className={`relative z-10 ml-2 shrink-0 rounded-md px-1.5 py-0.5 text-xs tabular-nums ${
                      (item.id === 'requests' || item.id === 'staff') && item.count > 0
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-slate-800 pt-3 space-y-2 text-xs">
        <div className="flex items-center gap-2 px-2 text-slate-300">
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
          <span className="truncate">
            {me?.username || 'Admin'} · v{me?.role_version ?? 1}
          </span>
        </div>
        <button
          type="button"
          onClick={() => navigate('/login?replay=1')}
          className="flex min-h-[40px] w-full items-center gap-2 rounded-xl border border-[#D4AF37]/25 bg-[#0A1412] px-3 py-2 font-semibold text-[#E5C76B] transition hover:border-[#D4AF37]/55"
        >
          <RotateCcw className="h-4 w-4" /> Replay Intro
        </button>
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-950/30 px-3 py-2 font-semibold text-rose-200"
        >
          <LogOut className="h-4 w-4" /> Logout
        </button>
      </div>
    </>
  );

  return (
    <SkeletonHandoff loading={loading && shops.length === 0 && slots.length === 0} skeleton={<AdminDashboardSkeleton />}>
    <div className="glass-canvas min-h-screen w-full overflow-x-clip text-[#F4F7F6] flex">
      <aside className="hidden lg:flex w-60 shrink-0 flex-col justify-between border-r border-[#D4AF37]/15 bg-[#06100D]/95 p-4">
        {renderSidebarContent()}
      </aside>

      <AnimatePresence>
      {mobileMenuOpen && (
        <motion.div
          key="admin-mobile-drawer"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 lg:hidden flex"
        >
          <div className="fixed inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setMobileMenuOpen(false)} />
          <motion.aside
            initial={{ x: '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: '-100%' }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            style={{
              paddingTop: 'max(16px, env(safe-area-inset-top, 0px))',
              paddingBottom: 'max(16px, env(safe-area-inset-bottom, 0px))',
            }}
            className="relative z-10 flex w-72 max-w-[82vw] flex-col justify-between border-r border-[#D4AF37]/20 bg-[#0B1814]/98 p-4 backdrop-blur-xl"
          >
            {renderSidebarContent(() => setMobileMenuOpen(false))}
          </motion.aside>
        </motion.div>
      )}
      </AnimatePresence>

      <StackRecedeShell
        active={Boolean(mobileMenuOpen || selectedQrShop || settleDrawerPayout || showPrintGrid || pdfPreview)}
        className="flex-1 min-w-0"
      >
        <header
          style={{
            paddingTop: 'max(12px, env(safe-area-inset-top, 0px))',
          }}
          className="sticky top-0 z-30 border-b border-[#D4AF37]/20 bg-[#0B1814]/95 backdrop-blur-xl"
        >
          <div className="px-4 pb-3 pt-1 lg:px-6 space-y-3">
            {/* Primary row: Menu + Parms Admin left, Directory & Lock / status right */}
            <div className="flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(true)}
                  className="lg:hidden shrink-0 flex h-11 w-11 items-center justify-center rounded-xl border border-[#D4AF37]/22 bg-[#0A1412] text-[#F4F7F6] transition hover:border-[#D4AF37]/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#D4AF37]"
                  aria-label="Open menu"
                >
                  <Menu className="h-5 w-5" />
                </button>
                <div className="min-w-0 flex-1">
                  <h1 className="truncate text-base font-bold tracking-tight text-[#F4F7F6] sm:text-lg leading-tight">
                    Parms Admin
                  </h1>
                  <p className="mt-0.5 truncate text-[11px] font-medium text-[#9FB0AA] sm:text-xs">
                    Role v{me?.role_version ?? 1} · {me?.admin_role || 'ADMIN'} · Pune Operations
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <span className="hidden sm:inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full border border-[#D4AF37]/28 bg-[#D4AF37]/12 px-3 text-xs font-semibold text-[#E5C76B]">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                  Directory &amp; Lock
                </span>
                <span className="inline-flex sm:hidden min-h-[36px] shrink-0 items-center gap-1 rounded-full border border-[#D4AF37]/28 bg-[#D4AF37]/12 px-2.5 text-[11px] font-semibold text-[#E5C76B]">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                  Lock
                </span>
              </div>
            </div>

            {/* Secondary action / CSV export strip: sleek horizontal scroll, >=44px targets */}
            <div className="no-scrollbar -mx-4 overflow-x-auto px-4 lg:mx-0 lg:px-0">
              <div className="flex w-max items-center gap-2 pr-4 lg:w-auto lg:flex-wrap lg:pr-0">
                {pendingEmployeesCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveNav('staff')}
                    className="type-caption inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-[#10B981]/35 bg-[#10B981]/14 px-3.5 font-semibold text-[#34D399] transition hover:bg-[#10B981]/22"
                  >
                    {pendingEmployeesCount} Staff Pending
                  </button>
                )}
                {pendingRequestsCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveNav('requests')}
                    className="type-caption inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/15 px-3.5 font-semibold text-amber-200 transition hover:bg-amber-500/25"
                  >
                    {pendingRequestsCount} Pending Requests
                  </button>
                )}
                {canExportCsv &&
                  ['orders', 'expenses', 'payouts', 'batch-profit', 'qr-scans'].map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => handleDownloadCsv(t)}
                      className="type-caption inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-white/[0.10] bg-[#0A1412] px-3.5 text-[#34D399] transition hover:border-[#10B981]/45"
                    >
                      <Download className="h-4 w-4 shrink-0" /> {t}
                    </button>
                  ))}
                <button
                  type="button"
                  onClick={() => setActiveNav('broadcast')}
                  className="type-caption inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-indigo-400/40 bg-indigo-500/15 px-3.5 font-semibold text-indigo-200 transition hover:bg-indigo-500/25"
                >
                  <Send className="h-4 w-4 shrink-0 text-indigo-300" /> Broadcast
                </button>
                <button
                  type="button"
                  onClick={() => setShowPrintGrid((p) => !p)}
                  className="type-caption inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-white/[0.10] bg-[#0A1412] px-3.5 font-semibold text-[#F4F7F6] transition hover:border-[#D4AF37]/45"
                >
                  <QrCode className="h-4 w-4 shrink-0 text-[#34D399]" /> QR Grid
                </button>
                <button
                  type="button"
                  onClick={handleExportRangePdf}
                  className="type-caption inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-[#10B981]/35 bg-[#10B981]/14 px-3.5 font-semibold text-[#34D399] transition hover:bg-[#10B981]/22"
                >
                  <FileDown className="h-4 w-4 shrink-0" /> Range PDF ({rangedSlots.length})
                </button>
                {isOwnerAccess && (
                  <HoldToConfirmButton
                    disabled={purgingSlots}
                    holdingLabel="Hold to purge..."
                    onConfirm={() => handlePurgeUnclaimedSlots(true)}
                    className="type-caption inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-950/40 px-3.5 font-semibold text-rose-200 transition hover:bg-rose-900/50 disabled:opacity-60"
                  >
                    <Trash2 className="h-4 w-4 shrink-0" />
                    {purgingSlots ? 'Purging...' : 'Hold: Purge Unclaimed'}
                  </HoldToConfirmButton>
                )}
                <button
                  type="button"
                  onClick={() => loadAll(analyticsPeriod)}
                  disabled={loading}
                  className="type-caption inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-[#D4AF37]/25 bg-[#0A1412] px-3.5 font-semibold text-[#F4F7F6] transition hover:border-[#D4AF37]/55 disabled:opacity-60"
                >
                  <RefreshCw className={`h-4 w-4 shrink-0 ${loading ? 'animate-spin' : ''}`} /> Refresh
                </button>
              </div>
            </div>
          </div>
        </header>

        <div className="p-4 pt-5 lg:p-6 space-y-6 pb-[calc(24px+env(safe-area-inset-bottom))]">
        {errorMsg && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-950/50 px-4 py-2 text-xs text-rose-200 break-words">
            {errorMsg}
          </div>
        )}
        {statusMsg && (
          <div className="rounded-xl border border-[#34D399]/[0.28] bg-[#34D399]/[0.12] px-4 py-2 text-xs text-emerald-200 break-words">
            {statusMsg}
          </div>
        )}

        {lastCreatedTokens.length > 0 && (
          <section className="rounded-2xl border border-[#D4AF37]/30 bg-[rgba(11,24,20,0.88)] p-4 space-y-2 text-xs backdrop-blur-xl">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-[#F2D16B]">
                Generated Access Tokens ({lastCreatedTokens.length}) — Stand ke peeche sticker lagayein
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    handleCopyText(
                      lastCreatedTokens.map((x) => `${x.code}: ${x.access_token}`).join('\n'),
                      'batch_tokens'
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-[#34D399]/[0.28] bg-[#34D399]/[0.12] px-2 py-1 text-emerald-200"
                >
                  {copiedId === 'batch_tokens' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedId === 'batch_tokens' ? 'Copied All' : 'Copy All'}
                </button>
                <button
                  type="button"
                  onClick={() => setLastCreatedTokens([])}
                  className="text-slate-400 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 max-h-44 overflow-y-auto">
              {lastCreatedTokens.map((item) => (
                <div
                  key={item.code}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-[#070D17] px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="font-bold uppercase text-white">{item.code}</div>
                    <div className="font-mono text-xs text-emerald-300 truncate">
                      {item.access_token || 'Pending'}
                    </div>
                  </div>
                  {item.access_token && (
                    <button
                      type="button"
                      onClick={() => handleCopyText(item.access_token, `tok-${item.code}`)}
                      className="shrink-0 rounded-md border border-slate-700 px-2 py-1 text-xs text-slate-200"
                    >
                      {copiedId === `tok-${item.code}` ? 'Copied' : 'Copy'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          <div className="min-w-0 rounded-2xl border border-slate-800 bg-[#0E1726] p-4">
            <div className="text-xs text-slate-400">Total Active Shops</div>
            <div className="mt-1 text-lg sm:text-[30px] font-extrabold text-white tabular-nums">
              <NumberRoll value={activeShopsList.length} suffix=" Shops" />
            </div>
            <div className="mt-1 text-xs text-emerald-400">Pune Directory Live</div>
          </div>
          <div className="min-w-0 rounded-2xl border border-slate-800 bg-[#0E1726] p-4">
            <div className="text-xs text-slate-400">Total Slots Allocated</div>
            <div className="mt-1 text-lg sm:text-[30px] font-extrabold text-white tabular-nums">
              <NumberRoll value={kpis.total_slots} />
            </div>
            <div className="mt-1 text-xs text-slate-400">
              <NumberRoll value={kpis.dual_qrs} suffix=" Dual QRs" />
            </div>
          </div>
          <div className="min-w-0 rounded-2xl border border-slate-800 bg-[#0E1726] p-4">
            <div className="text-xs text-slate-400">Pending Requests</div>
            <div className="mt-1 text-lg sm:text-[30px] font-extrabold text-amber-300 tabular-nums">
              <NumberRoll value={pendingRequestsCount + pendingEmployeesCount} />
            </div>
            <div className="mt-1 text-xs text-slate-400">
              {pendingTransfersCount + staleDeactivations.length} Stands · {pendingChangeRequestsCount} URL · {pendingEmployeesCount} Staff
            </div>
          </div>
          <div className="min-w-0 rounded-2xl border border-slate-800 bg-[#0E1726] p-4">
            <div className="text-xs text-slate-400">Total Payouts Due</div>
            <div className="mt-1 text-lg sm:text-[30px] font-extrabold text-white tabular-nums">
              <NumberRoll value={kpis.payouts_due_inr} formatter={formatInr} />
            </div>
            <div className="mt-1 text-xs text-slate-400">Commission Ledger</div>
          </div>
        </section>

        {activeNav === 'broadcast' && (
          <AdminBroadcast apiBase={apiBase} token={getAuthToken()} />
        )}

        {activeNav === 'requests' && (
          <section className="space-y-4 text-xs">
            {/* Stale stands detected from recent owner_account_deleted / account_deactivated logs */}
            {staleDeactivations.length > 0 && (
              <div className="rounded-2xl border border-amber-400/40 bg-amber-950/35 p-4 space-y-3">
                <div>
                  <h2 className="text-sm font-bold text-amber-200">
                    Account Deactivation / Stale Stand Review ({staleDeactivations.length})
                  </h2>
                  <p className="text-xs text-amber-100/80">
                    These stands appear in recent owner deletion logs but still carry an owner or active status.
                  </p>
                </div>
                <div className="space-y-2">
                  {staleDeactivations.map((item) => (
                    <div
                      key={item.slot_code}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/25 bg-[#0B1814]/90 p-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full border border-rose-400/40 bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold text-rose-200">
                            ACCOUNT_DEACTIVATION
                          </span>
                          <strong className="uppercase text-[#F4F7F6]">{item.slot_code}</strong>
                          <span className="text-[#9FB0AA]">({item.status})</span>
                        </div>
                        <div className="text-[#C8D5D0]">
                          Owner: <strong>{item.shop_name || item.owner_username || 'Deleted owner'}</strong>
                          {item.owner_email ? ` · ${item.owner_email}` : ''}
                        </div>
                        <div className="text-[11px] text-[#9FB0AA]">
                          Event: {item.audit_action}
                          {item.detected_at ? ` · ${new Date(item.detected_at).toLocaleString()}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={requestBusyId === `stale-${item.slot_code}`}
                        onClick={() => handleUnlinkStaleStand(item)}
                        className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 font-bold text-[#06100D] hover:bg-amber-400 disabled:opacity-60"
                      >
                        Review &amp; Unlink
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Stand Transfer / Handover Queue */}
            <div className="rounded-2xl border border-[#D4AF37]/22 bg-[rgba(11,24,20,0.88)] p-4 space-y-3 backdrop-blur-xl">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-[#F4F7F6]">
                    Stand Transfers &amp; Handovers ({pendingTransfersCount} pending)
                  </h2>
                  <p className="text-xs text-[#9FB0AA]">
                    Approve reassignment (rotates token), unlink to Previously Assigned Pool, or reject.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => loadAll(analyticsPeriod)}
                  className="min-h-[38px] rounded-xl border border-[#D4AF37]/25 bg-[#0A1412] px-3 font-semibold text-[#34D399]"
                >
                  Reload
                </button>
              </div>

              {transferRequests.length === 0 ? (
                <div className="rounded-xl border border-white/[0.08] bg-[#0A1412] p-4 text-center text-[#9FB0AA]">
                  No stand transfer requests yet.
                </div>
              ) : (
                <div className="space-y-2">
                  {transferRequests.map((tr) => (
                    <div
                      key={tr.id}
                      className="flex flex-col gap-3 rounded-xl border border-[#D4AF37]/20 bg-[#0A1412] p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                              tr.request_type === 'UNLINK'
                                ? 'border-amber-400/35 bg-amber-500/12 text-amber-200'
                                : 'border-[#D4AF37]/35 bg-[#D4AF37]/12 text-[#E5C76B]'
                            }`}
                          >
                            {tr.request_type || 'TRANSFER'}
                          </span>
                          <strong className="uppercase text-[#F4F7F6]">{tr.slot_code}</strong>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                              tr.status === 'PENDING'
                                ? 'bg-amber-500/20 text-amber-300'
                                : tr.status === 'APPROVED'
                                ? 'bg-[#10B981]/20 text-[#34D399]'
                                : 'bg-rose-500/20 text-rose-300'
                            }`}
                          >
                            {tr.status}
                          </span>
                        </div>
                        <div className="text-[#C8D5D0] break-words">
                          {tr.request_type === 'UNLINK' ? (
                            <>
                              From: <strong>{tr.from_owner_username}</strong>
                              {tr.from_owner_email ? ` (${tr.from_owner_email})` : ''} · Unlink{' '}
                              <strong className="text-amber-200">{tr.slot_code}</strong> only (account stays active)
                            </>
                          ) : (
                            <>
                              From: <strong>{tr.from_owner_username}</strong>
                              {tr.from_owner_email ? ` (${tr.from_owner_email})` : ''} → To:{' '}
                              <strong className="text-[#34D399]">
                                {tr.to_owner_email || tr.to_owner_phone || '—'}
                              </strong>
                            </>
                          )}
                        </div>
                        {tr.reason && <div className="text-[#9FB0AA]">Reason: {tr.reason}</div>}
                        {tr.created_at && (
                          <div className="text-[11px] text-[#9FB0AA]">
                            Requested: {new Date(tr.created_at).toLocaleString()}
                          </div>
                        )}
                      </div>

                      {tr.status === 'PENDING' && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {tr.request_type !== 'UNLINK' && (
                            <button
                              type="button"
                              disabled={requestBusyId === `tr-${tr.id}`}
                              onClick={() => handleTransferDecision(tr, 'approve')}
                              className="min-h-[40px] rounded-xl bg-[#10B981] px-3 font-bold text-[#06100D] hover:bg-[#34D399] disabled:opacity-60"
                            >
                              Approve &amp; Transfer
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={requestBusyId === `tr-${tr.id}`}
                            onClick={() => handleTransferDecision(tr, 'unlink')}
                            className="min-h-[40px] rounded-xl border border-amber-400/40 bg-amber-500/12 px-3 font-semibold text-amber-200 hover:bg-amber-500/22 disabled:opacity-60"
                          >
                            Approve Unlink to Pool
                          </button>
                          <button
                            type="button"
                            disabled={requestBusyId === `tr-${tr.id}`}
                            onClick={() => handleTransferDecision(tr, 'reject')}
                            className="min-h-[40px] rounded-xl border border-rose-500/45 bg-rose-950/40 px-3 font-semibold text-rose-200 hover:bg-rose-900/50 disabled:opacity-60"
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Existing URL / Slot Change Requests */}
            <div className="rounded-2xl border border-[#D4AF37]/20 bg-[rgba(11,24,20,0.84)] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold text-[#F4F7F6]">Change Requests &amp; Approvals</h2>
                  <p className="text-xs text-[#9FB0AA]">
                    Approve karne par shop ka Google Review URL turant update ho jayega.
                  </p>
                </div>
              </div>

            {requests.length === 0 ? (
              <EmptyState
                title="No pending change requests"
                description="Review URL change and slot batch requests will appear here when submitted."
                actionLabel="Refresh Requests"
                onAction={() => loadAll(analyticsPeriod)}
              />
            ) : (
              <div className="space-y-2">
                {requests.map((req) => (
                  <div
                    key={req.id}
                    className="rounded-xl border border-slate-800 bg-[#070D17] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-white">
                          #{req.id} · {req.request_type}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-semibold uppercase ${
                            req.status === 'pending'
                              ? 'bg-amber-500/20 text-amber-300'
                              : req.status === 'approved'
                              ? 'bg-[#34D399]/[0.18] text-emerald-300'
                              : 'bg-rose-500/20 text-rose-300'
                          }`}
                        >
                          {req.status}
                        </span>
                        {req.shop_name && (
                          <span className="text-slate-400">Shop: {req.shop_name}</span>
                        )}
                      </div>
                      <div className="text-slate-300 break-all">
                        New URL: <span className="text-emerald-300">{req.requested_value}</span>
                      </div>
                      {req.reason && (
                        <div className="text-xs text-slate-400">Reason: {req.reason}</div>
                      )}
                    </div>

                    {req.status === 'pending' && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={requestBusyId === req.id}
                          onClick={() => handleReviewRequest(req.id, 'approve')}
                          className="rounded-lg bg-emerald-500 px-3 py-2 font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={requestBusyId === req.id}
                          onClick={() => handleReviewRequest(req.id, 'reject')}
                          className="rounded-lg border border-rose-500/45 bg-rose-950/40 px-3 py-2 font-semibold text-rose-200 hover:bg-rose-900/50 disabled:opacity-60"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
            </div>
          </section>
        )}

        {activeNav === 'dashboard' && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <form
              onSubmit={handleCreateBatch}
              className="min-w-0 xl:col-span-5 rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                  <Layers className="h-4 w-4 text-emerald-400 shrink-0" /> Batch Generate Dummy Slots
                </h2>
                <span className="rounded-md bg-amber-500/15 border border-amber-500/35 px-2 py-0.5 text-xs text-amber-300 tabular-nums">
                  {normalizePrefix(batchForm.prefix)}
                  {String(batchForm.start).padStart(batchForm.pad || 3, '0')} → {normalizePrefix(batchForm.prefix)}
                  {String(batchForm.end).padStart(batchForm.pad || 3, '0')}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <label className="min-w-0 space-y-1">
                  <span className="text-slate-400">Prefix</span>
                  <input
                    type="text"
                    value={batchForm.prefix}
                    onChange={(e) => syncNextRangeFromCount(e.target.value, batchForm.addCount)}
                    className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                  />
                </label>
                <label className="min-w-0 space-y-1">
                  <span className="text-slate-400">Add Count</span>
                  <input
                    type="number"
                    min={1}
                    max={5000}
                    value={batchForm.addCount}
                    onChange={(e) => syncNextRangeFromCount(batchForm.prefix, e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                  />
                </label>
                <label className="min-w-0 space-y-1">
                  <span className="text-slate-400">Start</span>
                  <input
                    type="number"
                    min={1}
                    value={batchForm.start}
                    onChange={(e) => {
                      const start = Math.max(1, Number(e.target.value) || 1);
                      setBatchForm((p) => ({
                        ...p,
                        start,
                        end: Math.max(start, start + (Number(p.addCount) || 1) - 1),
                      }));
                    }}
                    className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                  />
                </label>
                <label className="min-w-0 space-y-1">
                  <span className="text-slate-400">End</span>
                  <input
                    type="number"
                    min={1}
                    value={batchForm.end}
                    onChange={(e) =>
                      setBatchForm((p) => ({
                        ...p,
                        end: Math.max(p.start, Number(e.target.value) || p.start),
                      }))
                    }
                    className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                  />
                </label>
                <label className="min-w-0 space-y-1">
                  <span className="text-slate-400">City</span>
                  <input
                    type="text"
                    value={batchForm.city}
                    onChange={(e) => setBatchForm({ ...batchForm, city: e.target.value })}
                    className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                  />
                </label>
                <label className="min-w-0 space-y-1">
                  <span className="text-slate-400">Unit COGS ₹</span>
                  <input
                    type="number"
                    step="0.01"
                    value={batchForm.unit_cogs_inr}
                    onChange={(e) => setBatchForm({ ...batchForm, unit_cogs_inr: e.target.value })}
                    className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                  />
                </label>
              </div>
              <label className="flex items-start gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={onlyUnclaimedPrint}
                  onChange={(e) => setOnlyUnclaimedPrint(e.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-emerald-400"
                />
                <span>PDF/grid mein sirf unclaimed/dummy slots dikhao ({rangedSlots.length})</span>
              </label>
              <button
                type="submit"
                disabled={batchBusy}
                className="w-full rounded-xl bg-emerald-500 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
              >
                {batchBusy
                  ? 'Generating Batch...'
                  : `Generate ${batchForm.addCount} Slots Batch (${batchForm.qrs_per_slot} QRs/Slot)`}
              </button>
            </form>

            <section className="min-w-0 xl:col-span-7 rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                    <Activity className="h-4 w-4 text-emerald-400 shrink-0" /> Live Activity &amp; Tap Analytics
                  </h2>
                  <p className="text-xs text-slate-400 truncate">
                    Asia/Kolkata · Bot-filtered
                    {peakPoint ? ` · Peak: ${peakPoint.label} (${peakPoint.total_taps} taps)` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-emerald-400">● Total Taps</span>
                  <span className="text-amber-400">● Review Clicks</span>
                  <div className="flex rounded-lg border border-slate-700 bg-[#070D17] p-0.5">
                    {['today', '7d', '30d'].map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => {
                          hapticDetent('soft');
                          handlePeriodChange(p);
                        }}
                        className={`relative rounded-md px-2 py-0.5 font-semibold uppercase transition ${
                          analyticsPeriod === p ? 'text-slate-950' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {analyticsPeriod === p && (
                          <TabPill
                            layoutId="admin-analytics-period-pill"
                            className="rounded-md bg-emerald-500"
                          />
                        )}
                        <span className="relative z-10">{p}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="overflow-x-auto rounded-xl border border-slate-800/80 bg-[#070D17] p-2">
                <svg
                  viewBox={`0 0 ${dualLineGeometry.width} ${dualLineGeometry.height}`}
                  className="w-full min-w-[280px] sm:min-w-[360px] h-40 sm:h-44"
                >
                  {[0.25, 0.5, 0.75, 1].map((frac) => {
                    const y = dualLineGeometry.height - 18 - frac * (dualLineGeometry.height - 36);
                    return (
                      <line
                        key={frac}
                        x1="24"
                        y1={y}
                        x2={dualLineGeometry.width - 24}
                        y2={y}
                        stroke="#1e293b"
                        strokeDasharray="3 3"
                      />
                    );
                  })}
                  {dualLineGeometry.tapLine && (
                    <path d={dualLineGeometry.tapLine} fill="none" stroke="#10b981" strokeWidth="2.5" />
                  )}
                  {dualLineGeometry.revLine && (
                    <path d={dualLineGeometry.revLine} fill="none" stroke="#f59e0b" strokeWidth="2.5" />
                  )}
                  {dualLineGeometry.pts.map((pt) => (
                    <g key={pt.date}>
                      <circle cx={pt.x} cy={pt.yTap} r="3.5" fill="#10b981" />
                      <circle cx={pt.x} cy={pt.yRev} r="3" fill="#f59e0b" />
                      <text
                        x={pt.x}
                        y={dualLineGeometry.height - 2}
                        textAnchor="middle"
                        className="fill-slate-400 text-xs"
                      >
                        {pt.label}
                      </text>
                    </g>
                  ))}
                </svg>
              </div>
            </section>

            <section className="min-w-0 xl:col-span-5 rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-3 text-xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-white">Active Shop Inspector</h2>
                {activeShopsList.length > 1 && (
                  <select
                    value={activeShop?.id || ''}
                    onChange={(e) => setSelectedShopId(Number(e.target.value))}
                    className="w-full sm:w-auto rounded-lg border border-slate-700 bg-[#070D17] px-2 py-1 text-xs text-white"
                  >
                    {activeShopsList.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.card_code || '—'})
                      </option>
                    ))}
                  </select>
                )}
              </div>
              {activeShop ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-extrabold text-white break-words">
                      {activeShop.name}{' '}
                      <span className="text-emerald-300">({activeShop.card_code || '—'})</span>
                    </span>
                    <div className="flex flex-wrap items-center gap-1">
                      {heldShopIds.has(Number(activeShop.id)) && (
                        <span className="rounded bg-rose-950 border border-rose-500/40 px-2 py-0.5 text-xs font-bold text-rose-200">
                          PAYMENT HOLD
                        </span>
                      )}
                      <span className="rounded bg-[#34D399]/[0.12] border border-[#34D399]/[0.28] px-2 py-0.5 text-xs font-semibold text-emerald-300">
                        {activeShop.status}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-[#070D17] px-3 py-2">
                    <span className="truncate">
                      {activeShop.username} · {activeShop.account_email || 'No email'}
                    </span>
                    {activeShop.account_email && (
                      <button
                        type="button"
                        onClick={() => handleCopyEmail(activeShop.account_email, activeShop.id)}
                        className="shrink-0 inline-flex items-center gap-1 text-emerald-300"
                      >
                        {copiedId === activeShop.id ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}{' '}
                        Copy
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <input
                      type="text"
                      value={slotInputs[activeShop.id] ?? ''}
                      onChange={(e) =>
                        setSlotInputs((p) => ({ ...p, [activeShop.id]: e.target.value }))
                      }
                      className="w-24 rounded-lg border border-slate-700 bg-[#070D17] px-2 py-2 text-white"
                    />
                    <button
                      type="button"
                      disabled={busyId === activeShop.id}
                      onClick={() =>
                        handleShopAction(activeShop.id, `/admin/shops/${activeShop.id}/approve/`, {
                          card_code: slotInputs[activeShop.id],
                        })
                      }
                      className="rounded-lg bg-emerald-500 px-2 py-2 font-bold text-slate-950"
                    >
                      Re-assign Slot
                    </button>
                    <button
                      type="button"
                      disabled={busyId === activeShop.id}
                      onClick={() =>
                        handleShopAction(activeShop.id, `/admin/shops/${activeShop.id}/switch-plan/`)
                      }
                      className="rounded-lg border border-slate-700 px-2 py-2"
                    >
                      Switch Plan
                    </button>
                    <button
                      type="button"
                      disabled={busyId === activeShop.id}
                      onClick={() =>
                        handleShopAction(
                          activeShop.id,
                          `/admin/shops/${activeShop.id}/toggle-review-lock/`
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2 py-2"
                    >
                      {activeShop.review_url_locked ? (
                        <Unlock className="h-3 w-3 text-amber-300" />
                      ) : (
                        <Lock className="h-3 w-3" />
                      )}
                      {activeShop.review_url_locked ? 'Unlock Review URL' : 'Lock Review URL'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedQrShop(activeShop)}
                      className="rounded-lg border border-slate-700 px-2 py-2"
                    >
                      Get QRs
                    </button>
                    <button
                      type="button"
                      disabled={busyId === activeShop.id}
                      onClick={() =>
                        handleShopAction(
                          activeShop.id,
                          `/admin/shops/${activeShop.id}/toggle-active/`
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 px-2 py-2 text-amber-200"
                    >
                      <Power className="h-3 w-3" />{' '}
                      {activeShop.status === 'active' ? 'Suspend' : 'Activate'}
                    </button>
                    {canDeleteShops && (
                      <HoldToConfirmButton
                        disabled={busyId === activeShop.id}
                        holdingLabel="Hold..."
                        onConfirm={() => handleDeleteShop(activeShop, true)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-950/30 px-2 py-2 text-rose-200 disabled:opacity-60"
                      >
                        <Trash2 className="h-3 w-3" /> Hold to Delete
                      </HoldToConfirmButton>
                    )}
                  </div>
                </div>
              ) : (
                <p className="text-slate-400">No claimed shops yet.</p>
              )}
            </section>

            <section className="min-w-0 xl:col-span-4 rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-2 text-xs">
              <h2 className="text-sm font-bold text-white">Plan &amp; Slot Distribution</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="flex flex-col items-center gap-1 rounded-xl bg-[#070D17] p-3">
                  <DonutChart
                    segments={[
                      { label: 'Starter', value: planDist.starter, color: '#10b981' },
                      { label: 'Growth', value: planDist.growth, color: '#f59e0b' },
                    ]}
                  />
                  <span className="text-xs text-slate-300 tabular-nums text-center">
                    Starter {planDist.starter} · Growth {planDist.growth}
                  </span>
                </div>
                <div className="flex flex-col items-center gap-1 rounded-xl bg-[#070D17] p-3">
                  <DonutChart
                    segments={[
                      { label: 'Active', value: slotDist.active, color: '#10b981' },
                      { label: 'Reserved', value: slotDist.reserved, color: '#f59e0b' },
                      { label: 'Unclaimed', value: slotDist.unclaimed, color: '#475569' },
                    ]}
                  />
                  <span className="text-xs text-slate-300 tabular-nums text-center">
                    Active {slotDist.active} · Unclaimed {slotDist.unclaimed}
                  </span>
                </div>
              </div>
            </section>

            <section className="min-w-0 xl:col-span-3 rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-2 text-xs">
              <h2 className="text-sm font-bold text-white">Recent Operational Logs</h2>
              {recentLogs.map((log) => (
                <div key={log.id} className="rounded-lg bg-[#070D17] px-3 py-2">
                  <div className="font-semibold text-emerald-300 truncate">{log.action}</div>
                  <div className="text-xs text-slate-400 truncate">
                    {log.actor || log.actor_username}
                  </div>
                </div>
              ))}
            </section>
          </div>
        )}

        {activeNav === 'shops' && (
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-800 bg-[#0E1726] p-3">
              <Tabs value={directoryTab} onValueChange={setDirectoryTab}>
                <TabsList className="h-auto bg-[#070D17] border border-slate-700 p-0.5 rounded-xl">
                  <TabsTrigger value="shops" className="px-3 py-2 text-xs data-[state=active]:bg-emerald-500 data-[state=active]:text-slate-950">
                    Shops ({shops.length})
                  </TabsTrigger>
                  <TabsTrigger value="owners" className="px-3 py-2 text-xs data-[state=active]:bg-emerald-500 data-[state=active]:text-slate-950">
                    Owner Accounts ({owners.length})
                  </TabsTrigger>
                </TabsList>
              </Tabs>

              <input
                type="text"
                value={shopSearch}
                onChange={(e) => setShopSearch(e.target.value)}
                placeholder="Search shop, slot (pt-001), owner email, username..."
                className="flex-1 min-w-0 w-full sm:min-w-[200px] rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
              />
              {directoryTab === 'shops' && (
                <button
                  type="button"
                  onClick={() => setGroupByOwner((prev) => !prev)}
                  className={`rounded-xl border px-3 py-2 font-semibold ${
                    groupByOwner
                      ? 'border-[#34D399]/[0.28] bg-[#34D399]/[0.12] text-emerald-200'
                      : 'border-slate-700 bg-[#070D17] text-slate-300'
                  }`}
                >
                  {groupByOwner ? 'Grouped by Owner' : 'Flat List'}
                </button>
              )}
            </div>

            {directoryTab === 'owners' ? (
              <div className="space-y-2">
                {filteredOwners.length === 0 ? (
                  <EmptyState
                    title="No matching owner accounts"
                    description="Adjust or clear your search query to view all registered owners."
                    actionLabel="Clear search"
                    onAction={() => setShopSearch('')}
                  />
                ) : (
                  filteredOwners.map((own) => (
                    <div
                      key={own.user_id}
                      className="rounded-xl border border-slate-800 bg-[#0E1726] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-white">{own.username}</span>
                          <Badge variant="outline" className="border-[#34D399]/[0.28] text-emerald-300">
                            {own.shops_count} {own.shops_count === 1 ? 'Shop' : 'Shops'}
                          </Badge>
                          {own.is_active === false && (
                            <Badge variant="outline" className="border-rose-500/35 bg-rose-950/30 text-rose-300">
                              Inactive
                            </Badge>
                          )}
                        </div>
                        <div className="text-slate-400 break-all">
                          {own.email || 'No email'} · {own.phone || '—'} · {own.city || 'Pune'}
                        </div>
                        {own.shops?.length > 0 && (
                          <div className="text-xs text-emerald-300">
                            Shops: {own.shops.map((s) => `${s.name} (${s.card_code || '—'})`).join(', ')}
                          </div>
                        )}
                      </div>
                      {isOwnerAccess && (
                        <button
                          type="button"
                          disabled={busyId === `owner-${own.user_id}`}
                          onClick={() => setDeleteOwnerTarget(own)}
                          className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-rose-500/45 bg-rose-950/40 px-3 py-2 font-semibold text-rose-200 hover:bg-rose-900/50 disabled:opacity-60 shrink-0"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          {busyId === `owner-${own.user_id}` ? 'Processing...' : own.is_active === false ? 'Clean Up / Delete' : 'Delete Account'}
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            ) : (
              <>
                {pendingShops.map((shop) => (
                  <div
                    key={shop.id}
                    className="rounded-xl border border-amber-500/40 bg-[#0E1726] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <span className="min-w-0 break-words">
                      <strong className="text-amber-300">{shop.name}</strong> · Pending Slot
                    </span>
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        value={slotInputs[shop.id] ?? ''}
                        onChange={(e) => setSlotInputs((p) => ({ ...p, [shop.id]: e.target.value }))}
                        placeholder="pt-001"
                        className="w-24 rounded-lg border border-slate-700 bg-[#070D17] px-2 py-1 text-white"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          handleShopAction(shop.id, `/admin/shops/${shop.id}/approve/`, {
                            card_code: slotInputs[shop.id],
                          })
                        }
                        className="rounded-lg bg-amber-400 px-3 py-1 font-bold text-slate-950"
                      >
                        Assign
                      </button>
                    </div>
                  </div>
                ))}

                {groupByOwner && groupedShops ? (
                  <div className="space-y-3">
                    {groupedShops.map((grp) => (
                      <div key={grp.key} className="rounded-2xl border border-slate-800 bg-[#0B1220] p-3 space-y-2">
                        <div className="flex items-center justify-between px-1">
                          <span className="font-bold text-emerald-300 truncate">
                            {grp.ownerLabel} {grp.username ? `(${grp.username})` : ''}
                          </span>
                          <Badge variant="outline" className="border-slate-700 text-slate-300">
                            {grp.shops.length} {grp.shops.length === 1 ? 'Shop' : 'Shops'}
                          </Badge>
                        </div>
                        <div className="space-y-2">{grp.shops.map(renderShopRow)}</div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-2">{filteredShops.map(renderShopRow)}</div>
                )}
              </>
            )}
          </div>
        )}

        {activeNav === 'staff' && isOwnerAccess && (
          <div className="space-y-4 text-xs">
            <section className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold text-white">Employee Approval Requests</h2>
                  <p className="text-xs text-slate-400">
                    Pending, approved, reject, suspend aur delete actions.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => loadAll(analyticsPeriod)}
                  className="rounded-lg border border-slate-700 bg-[#070D17] px-3 py-2 text-emerald-300"
                >
                  Reload
                </button>
              </div>

              {employees.length === 0 ? (
                <EmptyState
                  title="No employee profiles yet"
                  description="Sales staff who sign up via /register/employee will appear here for approval."
                  actionLabel="Reload Employees"
                  onAction={() => loadAll(analyticsPeriod)}
                />
              ) : (
                <div className="space-y-2">
                  {employees.map((emp) => (
                    <div
                      key={emp.id}
                      className="rounded-xl border border-slate-800 bg-[#070D17] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-white">{emp.username}</span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-xs font-semibold uppercase ${
                              emp.approval_status === 'pending'
                                ? 'bg-amber-500/20 text-amber-300'
                                : emp.approval_status === 'approved'
                                ? 'bg-[#34D399]/[0.18] text-emerald-300'
                                : 'bg-rose-500/20 text-rose-300'
                            }`}
                          >
                            {emp.approval_status}
                          </span>
                          {emp.employee_code && (
                            <span className="text-slate-400">Code: {emp.employee_code}</span>
                          )}
                        </div>
                        <div className="text-slate-400 break-all">
                          {emp.email || 'No email'} · {emp.phone || '—'} · {emp.city || 'Pune'}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {emp.approval_status !== 'approved' && (
                          <button
                            type="button"
                            disabled={busyId === emp.id}
                            onClick={() => handleEmployeeAction(emp.id, 'approve')}
                            className="rounded-lg bg-emerald-500 px-3 py-2 font-bold text-slate-950 disabled:opacity-60"
                          >
                            Approve
                          </button>
                        )}
                        {emp.approval_status === 'pending' && (
                          <button
                            type="button"
                            disabled={busyId === emp.id}
                            onClick={() => handleEmployeeAction(emp.id, 'reject')}
                            className="rounded-lg border border-rose-500/45 bg-rose-950/40 px-3 py-2 font-semibold text-rose-200 disabled:opacity-60"
                          >
                            Reject
                          </button>
                        )}
                        {emp.approval_status === 'approved' && (
                          <button
                            type="button"
                            disabled={busyId === emp.id}
                            onClick={() => handleEmployeeAction(emp.id, 'suspend')}
                            className="rounded-lg border border-amber-500/45 bg-amber-950/40 px-3 py-2 font-semibold text-amber-200 disabled:opacity-60"
                          >
                            Suspend
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyId === emp.id}
                          onClick={() => handleDeleteEmployee(emp)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-500/45 bg-rose-950/40 px-3 py-2 font-semibold text-rose-200 disabled:opacity-60"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Delete
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <form
              onSubmit={handleAssignRole}
              className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-3 max-w-2xl"
            >
              <h2 className="text-sm font-bold text-white">Assign Admin Role</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  value={roleForm.username}
                  onChange={(e) => setRoleForm({ ...roleForm, username: e.target.value })}
                  placeholder="Username"
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                />
                <select
                  value={roleForm.role}
                  onChange={(e) => setRoleForm({ ...roleForm, role: e.target.value })}
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                >
                  <option value="FINANCE_ADMIN">FINANCE_ADMIN</option>
                  <option value="CO_ADMIN">CO_ADMIN</option>
                  <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                  <option value="SALES_STAFF">SALES_STAFF</option>
                </select>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {PERMISSION_FIELDS.map(([key, label]) => (
                  <label key={key} className="flex items-center gap-2 text-slate-300">
                    <input
                      type="checkbox"
                      checked={Boolean(roleForm[key])}
                      onChange={(e) => setRoleForm({ ...roleForm, [key]: e.target.checked })}
                      className="h-3.5 w-3.5 accent-emerald-400"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
              <button
                type="submit"
                className="w-full sm:w-auto rounded-xl bg-emerald-500 px-4 py-2 font-bold text-slate-950"
              >
                Save Role
              </button>

              <div className="space-y-2 pt-1">
                {roles.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-xl border border-slate-800 bg-[#070D17] p-3 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-white break-all">
                        {r.username} · {r.role} · v{r.role_version || 1}
                        {!r.is_active && (
                          <span className="ml-2 rounded bg-rose-950 px-1.5 py-0.5 text-xs text-rose-200">
                            INACTIVE
                          </span>
                        )}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busyId === r.id}
                          onClick={() => handleUpdateRole(r, { is_active: !r.is_active })}
                          className="rounded-lg border border-slate-700 px-2 py-1 text-slate-200"
                        >
                          {r.is_active ? 'Disable' : 'Enable'}
                        </button>
                        {r.username !== me?.username && (
                          <button
                            type="button"
                            disabled={busyId === r.id}
                            onClick={() => handleRevokeRole(r)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/45 bg-rose-950/40 px-2 py-1 text-rose-200"
                          >
                            <Trash2 className="h-3 w-3" /> Revoke
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1 text-xs">
                      {PERMISSION_FIELDS.map(([key, label]) => (
                        <label key={key} className="flex items-center gap-1 text-slate-300">
                          <input
                            type="checkbox"
                            disabled={busyId === r.id}
                            checked={Boolean(r[key])}
                            onChange={(e) => handleUpdateRole(r, { [key]: e.target.checked })}
                            className="h-3 w-3 accent-emerald-400"
                          />
                          <span>{label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </form>
          </div>
        )}

        {activeNav === 'payouts' && (
          <div className="space-y-2 text-xs">
            {payouts.map((p) => (
              <div
                key={p.id}
                className="rounded-xl border border-slate-800 bg-[#0E1726] p-3 flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2"
              >
                <span className="min-w-0 break-words">
                  Payout #{p.id} · {p.salesman_username} · {p.status} · UTR: {p.utr_ref || '—'}
                </span>
                {p.status !== 'PAID' && canSettlePayouts && (
                  <button
                    type="button"
                    onClick={() => {
                      setSettleDrawerPayout(p);
                      setSettleForm({
                        amount: String(Math.max(0, Number(p.earned_commission) - Number(p.paid_amount))),
                        payment_method: 'UPI',
                        utr_ref: '',
                        notes: '',
                      });
                    }}
                    className="w-fit shrink-0 rounded-lg bg-emerald-500 px-3 py-2 font-bold text-slate-950"
                  >
                    Settle
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {activeNav === 'inventory' && (
          <div className="space-y-4 text-xs">
            <form
              onSubmit={handleSaveInventory}
              className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2"
            >
              <input
                type="text"
                value={inventoryForm.sku}
                onChange={(e) => setInventoryForm({ ...inventoryForm, sku: e.target.value })}
                className="rounded-lg border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                required
              />
              <input
                type="text"
                value={inventoryForm.name}
                onChange={(e) => setInventoryForm({ ...inventoryForm, name: e.target.value })}
                className="rounded-lg border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                required
              />
              <input
                type="number"
                value={inventoryForm.qty_on_hand}
                onChange={(e) => setInventoryForm({ ...inventoryForm, qty_on_hand: e.target.value })}
                className="rounded-lg border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
              />
              <button type="submit" className="rounded-lg bg-emerald-500 py-2 font-bold text-slate-950">
                Save Stock
              </button>
            </form>
            {inventory.map((it) => (
              <div
                key={it.id}
                className="rounded-xl border border-slate-800 bg-[#0E1726] p-3 flex flex-wrap justify-between items-center gap-2"
              >
                <span>
                  {it.sku} · {it.qty_on_hand} {it.unit}
                  {it.is_low_stock && <span className="ml-2 text-rose-300">LOW</span>}
                </span>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => handleAdjustInventory(it.id, -1)}
                    className="rounded border border-slate-700 px-2 py-1"
                  >
                    -
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAdjustInventory(it.id, 10)}
                    className="rounded bg-emerald-500 text-slate-950 px-2 py-1 font-bold"
                  >
                    +10
                  </button>
                </div>
              </div>
            ))}
            <form
              onSubmit={handleCreateExpense}
              className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 flex flex-col sm:flex-row gap-2"
            >
              <input
                type="number"
                step="0.01"
                required
                value={expenseForm.amount}
                onChange={(e) => setExpenseForm({ ...expenseForm, amount: e.target.value })}
                placeholder="Expense ₹"
                className="flex-1 rounded-lg border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
              />
              <button type="submit" className="rounded-lg bg-emerald-500 px-4 py-2 font-bold text-slate-950">
                Log Expense
              </button>
            </form>
            {expenses.slice(0, 5).map((e) => (
              <div key={e.id} className="text-slate-400">
                {e.category} · {formatInr(e.amount)}
              </div>
            ))}
          </div>
        )}

        {activeNav === 'audit' && isOwnerAccess && (
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#D4AF37]/22 bg-[rgba(11,24,20,0.88)] p-4">
              <div>
                <h2 className="text-sm font-bold text-[#F4F7F6]">Audit Logs &amp; Deleted Slot Recovery</h2>
                <p className="text-[11px] text-[#9FB0AA]">
                  Need to restore or re-issue a permanently deleted stand? Open the Deleted / Re-issue pool in Stand Lifecycle.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setLifecycleInitialBucket('deleted');
                  setActiveNav('stands-lifecycle');
                }}
                className="min-h-[40px] shrink-0 rounded-xl bg-gradient-to-r from-[#E5C76B] via-[#D4AF37] to-[#9C791B] px-3.5 text-xs font-bold text-[#06100D]"
              >
                Open Deleted / Re-issue Pool
              </button>
            </div>
            <div className="space-y-2">
              {auditLogs.map((log) => {
                const isDeletedAction = /HARD_DELETED|permanent_delete|stand_deleted|owner_account_deleted/i.test(
                  String(log.action || '')
                );
                return (
                  <div
                    key={log.id}
                    className="rounded-xl border border-[#D4AF37]/15 bg-[#0B1814]/88 px-4 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                  >
                    <span className="break-all text-[#C8D5D0]">
                      <strong className="text-[#F4F7F6]">{log.actor_username}</strong> · {log.action} ({log.target_type}:{log.target_id})
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      {isDeletedAction && (
                        <button
                          type="button"
                          onClick={() => {
                            setLifecycleInitialBucket('deleted');
                            setActiveNav('stands-lifecycle');
                          }}
                          className="rounded-lg border border-[#D4AF37]/35 bg-[#D4AF37]/12 px-2.5 py-1 text-[10px] font-bold text-[#E5C76B] hover:bg-[#D4AF37]/20"
                        >
                          Re-issue Slot
                        </button>
                      )}
                      <span className="text-[#9FB0AA]">
                        {new Date(log.created_at).toLocaleString('en-IN')}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {activeNav === 'stands-lifecycle' && (
          <StandLifecyclePanel
            key={lifecycleInitialBucket}
            isSuperAdmin={Boolean(me?.admin_role === 'SUPER_ADMIN' || me?.is_superuser)}
            initialBucket={lifecycleInitialBucket}
            refreshKey={lifecycleRefreshKey}
            onMutated={() => loadAll(analyticsPeriod)}
          />
        )}

        {activeNav === 'qr-grid' && (
          <div className="space-y-3 text-xs pb-24">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#D4AF37]/20 bg-[#0B1814]/90 p-3 backdrop-blur-xl">
              <div className="flex min-w-0 items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setActiveNav('dashboard')}
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-[#D4AF37]/25 bg-[#0A1412] px-3 text-xs font-semibold text-[#F4F7F6] transition hover:border-[#D4AF37]/55 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#D4AF37]"
                >
                  <ArrowLeft className="h-4 w-4 text-[#E5C76B]" />
                  <span>Back to Admin</span>
                </button>
                <span className="truncate text-[#9FB0AA]">
                  Total: <strong className="text-[#F4F7F6]">{sortedSlots.length}</strong> · Unclaimed:{' '}
                  <strong className="text-[#E5C76B]">{slotDist.unclaimed}</strong>
                </span>
              </div>
              {isOwnerAccess && (
                <HoldToConfirmButton
                  disabled={purgingSlots}
                  holdingLabel="Hold to purge..."
                  onConfirm={() => handlePurgeUnclaimedSlots(true)}
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border border-rose-500/45 bg-rose-950/40 px-3 py-2 font-semibold text-rose-200 hover:bg-rose-900/50 disabled:opacity-60"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {purgingSlots ? 'Purging...' : 'Hold: Purge All Unclaimed'}
                </HoldToConfirmButton>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
              {sortedSlots.map((sl) => (
                <div
                  key={sl.code}
                  className="rounded-xl border border-[#D4AF37]/16 bg-[#0B1814]/88 p-3 space-y-2"
                >
                  <div className="font-bold uppercase text-[#F4F7F6] truncate">{sl.code}</div>
                  <div className="text-xs text-[#9FB0AA] truncate">
                    {sl.is_claimed ? sl.shop_name : 'Unclaimed Stand'}
                  </div>
                  <div className="flex items-center justify-between gap-1 rounded bg-[#050C0A] px-2 py-1">
                    <span className="font-mono text-xs text-[#34D399] truncate">
                      {sl.access_token || 'No token'}
                    </span>
                    {sl.access_token && (
                      <button
                        type="button"
                        onClick={() => handleCopyText(sl.access_token, `grid-${sl.code}`)}
                        className="text-xs text-[#9FB0AA] hover:text-[#F4F7F6] shrink-0"
                      >
                        {copiedId === `grid-${sl.code}` ? '✓' : 'Copy'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeNav === 'pdf-gen' && (
          <div className="space-y-4 text-xs pb-24">
            <div className="rounded-2xl border border-[#D4AF37]/20 bg-[#0B1814]/90 p-4 flex flex-wrap items-center justify-between gap-3 backdrop-blur-xl">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveNav('dashboard')}
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-[#D4AF37]/25 bg-[#0A1412] px-3 text-xs font-semibold text-[#F4F7F6] transition hover:border-[#D4AF37]/55 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#D4AF37]"
                >
                  <ArrowLeft className="h-4 w-4 text-[#E5C76B]" />
                  <span>Back</span>
                </button>
                <input
                  type="number"
                  min={1}
                  value={pdfRange.start}
                  onChange={(e) => setPdfRange((p) => ({ ...p, start: Number(e.target.value) || 1 }))}
                  className="min-h-[44px] w-24 rounded-lg border border-[#9FB0AA]/25 bg-[#0A1412] px-2.5 py-2 text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
                />
                <input
                  type="number"
                  min={1}
                  value={pdfRange.end}
                  onChange={(e) => setPdfRange((p) => ({ ...p, end: Number(e.target.value) || 1 }))}
                  className="min-h-[44px] w-24 rounded-lg border border-[#9FB0AA]/25 bg-[#0A1412] px-2.5 py-2 text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleExportRangePdf}
                  className="min-h-[44px] shrink-0 rounded-xl bg-[#10B981] px-4 py-2 font-bold text-[#06100D] transition hover:bg-[#34D399]"
                >
                  Print Custom Range
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-1 text-slate-300">
                  <input
                    type="checkbox"
                    checked={deleteSlotsWithBatch}
                    onChange={(e) => setDeleteSlotsWithBatch(e.target.checked)}
                    className="h-3.5 w-3.5 accent-rose-400"
                  />
                  <span>Delete pe unclaimed dummy slots bhi hatao</span>
                </label>
                {isOwnerAccess && (
                  <HoldToConfirmButton
                    disabled={purgingSlots}
                    holdingLabel="Hold..."
                    onConfirm={() => handlePurgeUnclaimedSlots(true)}
                    className="rounded-lg border border-rose-500/45 bg-rose-950/40 px-3 py-2 font-semibold text-rose-200 hover:bg-rose-900/50 disabled:opacity-60"
                  >
                    {purgingSlots ? 'Purging...' : 'Hold: Purge Unclaimed'}
                  </HoldToConfirmButton>
                )}
                {batchHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearLocalBatches}
                    className="rounded-lg border border-slate-700 bg-[#070D17] px-3 py-2 text-slate-300 hover:text-white"
                  >
                    Clear Cache
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <h2 className="text-sm font-bold text-white">Generated Batches (Sequence Order)</h2>
              {batchHistory.length === 0 ? (
                <EmptyState
                  title="No slot batches generated yet"
                  description="Create your first pre-printed QR/NFC stand batch above to see it here in sequence."
                  actionLabel="Refresh Slots"
                  onAction={() => loadAll(analyticsPeriod)}
                />
              ) : (
                batchHistory.map((b) => {
                  const pad = Number(b.pad || batchForm.pad) || 3;
                  const pfx = normalizePrefix(b.prefix || batchForm.prefix);
                  return (
                    <div
                      key={`${pfx}-${b.start_num}-${b.end_num}-${b.id}`}
                      className="rounded-xl border border-slate-800 bg-[#0E1726] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div>
                        <div className="font-bold text-white tabular-nums">
                          Batch #{b.id} · {pfx}
                          {String(b.start_num).padStart(pad, '0')} → {pfx}
                          {String(b.end_num).padStart(pad, '0')}
                        </div>
                        <div className="text-xs text-slate-400">
                          {b.city || 'Pune'} · {Number(b.end_num) - Number(b.start_num) + 1} slots · Access tokens PDF cards mein print honge
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleExportBatchPdf(b)}
                          className="rounded-lg bg-emerald-500 px-3 py-2 font-bold text-slate-950 hover:bg-emerald-400"
                        >
                          Download / Print PDF
                        </button>
                        <button
                          type="button"
                          disabled={deletingBatchId === b.id}
                          onClick={() => handleDeleteBatch(b)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-500/45 bg-rose-950/40 px-3 py-2 font-semibold text-rose-200 hover:bg-rose-900/50 disabled:opacity-60"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          {deletingBatchId === b.id ? 'Deleting...' : 'Delete'}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {activeNav === 'settings' && isOwnerAccess && (
          <div className="rounded-xl border border-slate-800 bg-[#0E1726] p-4 text-xs break-words space-y-3">
            <div>
              Orders: {orders.length} · Owners: {owners.length} · Staff: {employees.length} · Requests: {requests.length} · Batches: {batchHistory.length} · Timezone: Asia/Kolkata
            </div>
            <HoldToConfirmButton
              disabled={purgingSlots}
              holdingLabel="Hold to purge..."
              onConfirm={() => handlePurgeUnclaimedSlots(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/45 bg-rose-950/40 px-3 py-2 font-semibold text-rose-200 hover:bg-rose-900/50 disabled:opacity-60"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {purgingSlots ? 'Purging Unclaimed Slots...' : 'Hold: Purge All Unclaimed Slots'}
            </HoldToConfirmButton>
          </div>
        )}
        </div>
      </StackRecedeShell>

      {selectedQrShop && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg max-h-[90vh] min-w-0 overflow-y-auto overflow-x-hidden rounded-2xl border border-[#D4AF37]/25 bg-[rgba(11,24,20,0.96)] p-4 pb-6 sm:p-6 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <h3 className="min-w-0 truncate text-sm font-bold text-[#F4F7F6]">{selectedQrShop.name}</h3>
              <button
                type="button"
                aria-label="Close QR preview"
                onClick={() => setSelectedQrShop(null)}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/[0.12] bg-[#0A1412] text-[#9FB0AA] transition hover:border-[#D4AF37]/50 hover:text-[#F4F7F6]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <DualQRCard
              shopName={selectedQrShop.name}
              slotCode={(selectedQrShop.card_code || 'pt-001').toLowerCase()}
              hubUrl={
                selectedQrShop.public_hub_url ||
                `${origin}/s/${(selectedQrShop.card_code || 'pt-001').toLowerCase()}`
              }
              reviewUrl={
                selectedQrShop.review_redirect_url ||
                `${apiBase}/hub/${(selectedQrShop.card_code || 'pt-001').toLowerCase()}/review/`
              }
            />
          </div>
        </div>
      )}

      {settleDrawerPayout && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <form
            onSubmit={handleSettlePayout}
            className="w-full max-w-sm space-y-3 rounded-2xl border border-slate-700 bg-[#0E1726] p-6 text-xs"
          >
            <div className="flex justify-between">
              <h2 className="font-bold text-white">Settle Payout #{settleDrawerPayout.id}</h2>
              <button type="button" onClick={() => setSettleDrawerPayout(null)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <input
              type="number"
              step="0.01"
              required
              value={settleForm.amount}
              onChange={(e) => setSettleForm({ ...settleForm, amount: e.target.value })}
              className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
            />
            <input
              type="text"
              required
              value={settleForm.utr_ref}
              onChange={(e) => setSettleForm({ ...settleForm, utr_ref: e.target.value })}
              placeholder="Unique UTR Ref"
              className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
            />
            <button
              type="submit"
              className="w-full rounded-xl bg-emerald-500 py-2 font-bold text-slate-950"
            >
              Confirm Settlement
            </button>
          </form>
        </div>
      )}

      {showPrintGrid && (
        <div
          className="fixed inset-0 z-40 overflow-y-auto overflow-x-hidden bg-[#050C0A]/94 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowPrintGrid(false);
          }}
        >
          <div
            style={{ paddingTop: 'max(12px, env(safe-area-inset-top, 0px))' }}
            className="sticky top-0 z-10 border-b border-[#D4AF37]/20 bg-[#0B1814]/95 px-4 pb-3 backdrop-blur-xl"
          >
            <div className="mx-auto flex max-w-4xl items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowPrintGrid(false)}
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-[#D4AF37]/25 bg-[#0A1412] px-3 text-xs font-semibold text-[#F4F7F6] transition hover:border-[#D4AF37]/55 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#D4AF37]"
                >
                  <ArrowLeft className="h-4 w-4 text-[#E5C76B]" />
                  <span>Back</span>
                </button>
                <span className="truncate text-sm font-bold text-[#F4F7F6]">
                  Grid ({rangedSlots.length})
                </span>
              </div>

              <button
                type="button"
                onClick={handleExportRangePdf}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-[#10B981] px-3.5 text-xs font-bold text-[#06100D] transition hover:bg-[#34D399]"
              >
                <FileDown className="h-4 w-4 shrink-0" />
                <span>Range PDF</span>
              </button>
            </div>
          </div>

          <div
            className="mx-auto max-w-4xl p-4 sm:p-6 pb-[calc(96px+env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {rangedSlots.map((sl) => (
                <div
                  key={sl.code}
                  className="rounded-xl border border-[#D4AF37]/20 bg-white p-3 text-black text-xs font-bold uppercase truncate"
                >
                  <div>{sl.code}</div>
                  {sl.access_token && (
                    <div className="font-mono text-xs text-teal-800 mt-0.5 truncate">
                      {sl.access_token}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {pdfPreview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Range PDF Preview"
          className="fixed inset-0 z-50 overflow-y-auto overflow-x-hidden bg-[#050C0A]/94 backdrop-blur-sm print:static print:overflow-visible print:bg-white print:backdrop-blur-none"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPdfPreview(null);
          }}
        >
          <div
            style={{ paddingTop: 'max(12px, env(safe-area-inset-top, 0px))' }}
            className="print:hidden sticky top-0 z-10 border-b border-[#D4AF37]/20 bg-[#0B1814]/95 px-4 pb-3 backdrop-blur-xl"
          >
            <div className="mx-auto flex max-w-4xl items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPdfPreview(null)}
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-[#D4AF37]/25 bg-[#0A1412] px-3 text-xs font-semibold text-[#F4F7F6] transition hover:border-[#D4AF37]/55 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#D4AF37]"
                >
                  <ArrowLeft className="h-4 w-4 text-[#E5C76B]" />
                  <span>Close PDF</span>
                </button>
                <span className="hidden md:inline truncate text-sm font-bold text-[#F4F7F6]">
                  {pdfPreview.title}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  disabled={buildingPdf || downloadingPdf || !pdfPreview.cards?.length}
                  onClick={handleDownloadPreviewPdf}
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-[#10B981] px-3 text-xs font-bold text-[#06100D] transition hover:bg-[#34D399] disabled:opacity-60"
                >
                  <Download className="h-4 w-4 shrink-0" />
                  <span>{downloadingPdf ? 'Saving...' : 'Download PDF'}</span>
                </button>

                <button
                  type="button"
                  disabled={buildingPdf || !pdfPreview.cards?.length}
                  onClick={handlePrintPreviewPdf}
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#E5C76B] via-[#D4AF37] to-[#9C791B] px-3 text-xs font-extrabold text-[#06100D] transition hover:brightness-105 disabled:opacity-60"
                >
                  <Printer className="h-4 w-4 shrink-0" />
                  <span className="hidden min-[400px]:inline">Print / PDF</span>
                  <span className="min-[400px]:hidden">Print</span>
                </button>
              </div>
            </div>
          </div>

          <div
            className="mx-auto max-w-4xl space-y-4 p-4 sm:p-6 pb-[calc(96px+env(safe-area-inset-bottom))] print:max-w-none print:p-0 print:pb-0"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="md:hidden text-sm font-bold text-[#F4F7F6] break-words print:block print:text-black">
              {pdfPreview.title} ({pdfPreview.cards?.length || 0} slots)
            </div>
            {pdfPreview.loading ? (
              <div className="rounded-2xl border border-[#D4AF37]/20 bg-[#0B1814]/90 p-8 text-center text-xs text-[#9FB0AA]">
                Generating ECC-H QR sheet with real Parms logo...
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 print:grid-cols-2">
                {pdfPreview.cards.map((card) => (
                  <div
                    key={card.code}
                    className="pdf-slot-card min-w-0 overflow-hidden rounded-2xl border border-[#D4AF37]/22 bg-[#0B1814]/90 p-3.5 space-y-2.5 print:break-inside-avoid print:rounded-xl print:border-slate-400 print:bg-white print:text-black"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] pb-2 text-xs print:border-slate-300">
                      <strong className="text-[#F4F7F6] uppercase print:text-black">{card.code}</strong>
                      <span className="truncate text-[#9FB0AA] print:text-slate-700">{card.label}</span>
                    </div>
                    <div className="rounded-lg border border-[#10B981]/30 bg-[#10B981]/10 px-2.5 py-1 text-center font-mono text-[11px] font-semibold text-[#34D399] truncate print:border-teal-600 print:bg-teal-50 print:text-teal-800">
                      {card.tokenLabel}
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 text-center text-[11px] font-semibold text-[#C8D5D0] print:text-black">
                      <div className="space-y-1">
                        <div className="mx-auto flex aspect-square max-w-[156px] items-center justify-center rounded-xl bg-white p-1.5 print:border print:border-slate-300">
                          <img src={card.hubQrImg} alt={`${card.code} Social QR`} className="h-full w-full object-contain" />
                        </div>
                        <div>Social / Hub QR</div>
                      </div>
                      <div className="space-y-1">
                        <div className="mx-auto flex aspect-square max-w-[156px] items-center justify-center rounded-xl bg-white p-1.5 print:border print:border-slate-300">
                          <img src={card.reviewQrImg} alt={`${card.code} Review QR`} className="h-full w-full object-contain" />
                        </div>
                        <div>Google Review QR</div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {deleteOwnerTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-owner-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => {
            if (busyId !== `owner-${deleteOwnerTarget.user_id}`) setDeleteOwnerTarget(null);
          }}
        >
          <div
            className="w-full max-w-md space-y-4 rounded-2xl border border-rose-500/40 bg-[rgba(11,24,20,0.97)] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="delete-owner-title" className="text-sm font-bold text-rose-300">
                  {deleteOwnerTarget.is_active === false
                    ? 'Clean Up / Delete Owner Account'
                    : 'Delete Owner Account'}
                </h3>
                <p className="mt-0.5 text-xs text-[#9FB0AA] break-all">
                  {deleteOwnerTarget.username}
                  {deleteOwnerTarget.email ? ` · ${deleteOwnerTarget.email}` : ''}
                </p>
              </div>
              <Badge variant="outline" className="shrink-0 border-amber-400/40 bg-amber-500/12 text-amber-200">
                {deleteOwnerTarget.shops_count || 0}{' '}
                {(deleteOwnerTarget.shops_count || 0) === 1 ? 'Shop' : 'Shops'}
              </Badge>
            </div>

            {Array.isArray(deleteOwnerTarget.shops) && deleteOwnerTarget.shops.length > 0 && (
              <div className="max-h-32 space-y-1 overflow-y-auto rounded-xl border border-white/[0.08] bg-[#0A1412] p-3 text-xs">
                {deleteOwnerTarget.shops.map((s) => (
                  <div key={s.id} className="flex items-center justify-between gap-2 text-[#C8D5D0]">
                    <span className="truncate font-medium text-[#F4F7F6]">{s.name}</span>
                    <span className="shrink-0 font-mono text-[11px] text-[#34D399]">
                      {s.card_code || 'No slot'}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <p className="text-xs leading-relaxed text-[#C8D5D0]">
              All linked stands will be detached and moved to the{' '}
              <strong className="text-amber-200">UNLINKED / Previously Assigned Pool</strong> with{' '}
              <strong className="text-[#E5C76B]">rotated tokens</strong>, and open transfer requests
              will be cancelled. If historical orders, payouts, or transfer logs exist, this account
              will be safely deactivated (<code className="text-[#34D399]">is_active=False</code>)
              so financial history stays intact.
            </p>

            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={busyId === `owner-${deleteOwnerTarget.user_id}`}
                onClick={() => setDeleteOwnerTarget(null)}
                className="min-h-[44px] rounded-xl border border-white/[0.12] px-4 text-xs font-semibold text-[#9FB0AA] hover:text-white disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === `owner-${deleteOwnerTarget.user_id}`}
                onClick={() => handleDeleteOwnerAccount(deleteOwnerTarget)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-rose-600 px-4 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {busyId === `owner-${deleteOwnerTarget.user_id}`
                  ? 'Processing...'
                  : 'Confirm & Unlink Stands'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
    </SkeletonHandoff>
  );
}