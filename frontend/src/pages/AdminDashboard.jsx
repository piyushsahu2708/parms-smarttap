import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Check,
  ClipboardList,
  Copy,
  Download,
  FileDown,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  Package,
  Power,
  Printer,
  QrCode,
  RefreshCw,
  Settings,
  ShieldCheck,
  Store,
  Trash2,
  Unlock,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import api from '../api';
import DualQRCard from '../components/DualQRCard';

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

function getAuthHeaders() {
  const token =
    localStorage.getItem('parms_access_token') ||
    localStorage.getItem('access_token') ||
    localStorage.getItem('access') ||
    '';
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function parseSlotNumber(code, prefix) {
  if (!code || !prefix) return null;
  const cleanCode = String(code).trim().toLowerCase();
  const cleanPrefix = normalizePrefix(prefix);
  if (!cleanCode.startsWith(cleanPrefix)) return null;
  const rest = cleanCode.slice(cleanPrefix.length);
  return /^\d+$/.test(rest) ? Number(rest) : null;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatInr(val) {
  return `₹${Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function extractApiError(err, fallback) {
  const status = err?.response?.status;
  const data = err?.response?.data;
  const detail =
    typeof data === 'string'
      ? data.slice(0, 140)
      : data?.detail || data?.message || data?.error || '';
  if (status && detail) return `${fallback} (HTTP ${status}): ${detail}`;
  if (status) return `${fallback} (HTTP ${status}).`;
  return `${fallback}: ${err?.message || 'Network error'}`;
}

function DonutChart({ segments, size = 96 }) {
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
  const [shops, setShops] = useState([]);
  const [pendingShops, setPendingShops] = useState([]);
  const [slots, setSlots] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [roles, setRoles] = useState([]);
  const [me, setMe] = useState(null);
  const [summary, setSummary] = useState(null);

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
  const [auditLogs, setAuditLogs] = useState([]);
  const [slotInputs, setSlotInputs] = useState({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [batchBusy, setBatchBusy] = useState(false);

  const [products, setProducts] = useState([]);
  const [productForm, setProductForm] = useState({
    sku: 'STAND-PT',
    name: 'SmartTap NFC Stand',
    kind: 'STAND',
    default_price_inr: '2000',
    default_unit_cost_inr: '350',
  });

  const [orders, setOrders] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [batchCosts, setBatchCosts] = useState([]);
  const [inventory, setInventory] = useState([]);
  const [dailySales, setDailySales] = useState([]);
  const [dailyDate, setDailyDate] = useState(new Date().toISOString().slice(0, 10));
  const [payouts, setPayouts] = useState([]);
  const [payoutSalesmanId, setPayoutSalesmanId] = useState('');
  const [settleDrawerPayout, setSettleDrawerPayout] = useState(null);
  const [settleForm, setSettleForm] = useState({ amount: '', payment_method: 'UPI', utr_ref: '', notes: '' });

  const [qrScans, setQrScans] = useState({
    scans_today: 0,
    scans_week: 0,
    scans_month: 0,
    active_slots_count: 0,
    zero_scan_slots_count: 0,
    top_shops: [],
    zero_scan_slots: [],
  });
  const [qrZeroOnly, setQrZeroOnly] = useState(false);

  const [agingBucket, setAgingBucket] = useState('ALL');
  const [financePeriod, setFinancePeriod] = useState('month');
  const [customRange, setCustomRange] = useState({ start: '', end: '' });
  const [financeBasis, setFinanceBasis] = useState('cash');
  const [financeCity, setFinanceCity] = useState('Pune');
  const [financeFilter, setFinanceFilter] = useState('ALL');
  const [financeSummary, setFinanceSummary] = useState({
    units_sold: 0,
    gross_revenue: '0',
    collected_cash: '0',
    refunded_amount: '0',
    settled_payouts: '0',
    receivables_due: '0',
    total_expenses: '0',
    batch_cogs: '0',
    net_profit: '0',
    margin_pct: 0,
    comparison: { this_week_profit: '0', this_month_profit: '0', avg_daily_run_rate: '0' },
    by_product: [],
    series: [],
  });

  const [orderForm, setOrderForm] = useState({
    shop_id: '',
    plan_code: 'starter',
    gross_amount: '2000',
    discount_amount: '0',
    initial_paid_amount: '0',
    payment_method: 'UPI',
    reference_no: '',
    due_date: '',
  });
  const [paymentDrawerOrder, setPaymentDrawerOrder] = useState(null);
  const [paymentForm, setPaymentForm] = useState({ amount: '', method: 'UPI', reference_no: '', notes: '' });
  const [refundDrawerOrder, setRefundDrawerOrder] = useState(null);
  const [refundForm, setRefundForm] = useState({ amount: '', reason: '' });

  const [expenseForm, setExpenseForm] = useState({
    category: 'MATERIAL',
    city: 'Pune',
    amount: '',
    expense_date: new Date().toISOString().slice(0, 10),
    vendor: '',
    reference_no: '',
    notes: '',
  });
  const [batchCostForm, setBatchCostForm] = useState({
    prefix: 'pt-',
    start_num: 151,
    end_num: 160,
    city: 'Pune',
    material_cost_total: '',
    print_cost_total: '',
    shipping_cost_total: '',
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
  const [onlyUnclaimedPrint, setOnlyUnclaimedPrint] = useState(false);
  const [pdfRange, setPdfRange] = useState({ start: 1, end: 10 });
  const [errorMsg, setErrorMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [selectedQrShop, setSelectedQrShop] = useState(null);
  const [copiedId, setCopiedId] = useState(null);

  const [batchForm, setBatchForm] = useState({
    prefix: 'pt-',
    addCount: 10,
    start: 161,
    end: 170,
    pad: 3,
    city: 'Pune',
    plan_tier: 'starter',
    unit_cogs_inr: '0',
  });

  const nextStartNumber = useMemo(() => {
    const prefix = normalizePrefix(batchForm.prefix);
    let maxNum = 0;
    for (const s of slots) {
      const n = parseSlotNumber(s.code, prefix);
      if (n !== null && n > maxNum) maxNum = n;
    }
    return maxNum + 1;
  }, [slots, batchForm.prefix]);

  const syncNextRangeFromCount = (nextPrefix, nextCount, currentSlots = slots) => {
    const prefix = normalizePrefix(nextPrefix);
    let maxNum = 0;
    for (const s of currentSlots) {
      const n = parseSlotNumber(s.code, prefix);
      if (n !== null && n > maxNum) maxNum = n;
    }
    const start = maxNum + 1;
    const count = Math.max(1, Math.min(250, Number(nextCount) || 1));
    setBatchForm((prev) => ({
      ...prev,
      prefix: nextPrefix,
      addCount: count,
      start,
      end: start + count - 1,
    }));
  };

  const loadQrScans = async (zeroOnly = qrZeroOnly) => {
    const headers = getAuthHeaders();
    const res = await api
      .get(resolvePath(`/admin/qr-scans/?zero_only=${zeroOnly ? 'true' : 'false'}`), { headers })
      .catch(() => ({ data: null }));
    if (res.data) setQrScans(res.data);
  };

  const loadFinance = async (
    periodOverride = financePeriod,
    basisOverride = financeBasis,
    cityOverride = financeCity,
    dateOverride = dailyDate
  ) => {
    const headers = getAuthHeaders();
    const params = new URLSearchParams({ period: periodOverride, basis: basisOverride });
    if (cityOverride) params.set('city', cityOverride);
    if (periodOverride === 'custom') {
      if (customRange.start) params.set('start', customRange.start);
      if (customRange.end) params.set('end', customRange.end);
    }
    const [summaryRes, ordersRes, expensesRes, costsRes, prodRes, invRes, dailyRes, payoutsRes] =
      await Promise.all([
        api.get(resolvePath(`/admin/finance/summary/?${params.toString()}`), { headers }).catch(() => ({ data: null })),
        api.get(resolvePath('/admin/orders/'), { headers }).catch(() => ({ data: [] })),
        api.get(resolvePath('/admin/expenses/'), { headers }).catch(() => ({ data: [] })),
        api.get(resolvePath('/admin/batch-costs/'), { headers }).catch(() => ({ data: [] })),
        api.get(resolvePath('/admin/products/'), { headers }).catch(() => ({ data: [] })),
        api.get(resolvePath('/admin/inventory/'), { headers }).catch(() => ({ data: [] })),
        api.get(resolvePath(`/admin/salesmen/daily/?date=${encodeURIComponent(dateOverride)}`), { headers }).catch(() => ({ data: { salesmen: [] } })),
        api.get(resolvePath('/admin/payouts/'), { headers }).catch(() => ({ data: [] })),
      ]);
    if (summaryRes.data) setFinanceSummary(summaryRes.data);
    setOrders(Array.isArray(ordersRes.data) ? ordersRes.data : []);
    setExpenses(Array.isArray(expensesRes.data) ? expensesRes.data : []);
    setBatchCosts(Array.isArray(costsRes.data) ? costsRes.data : []);
    setProducts(Array.isArray(prodRes.data) ? prodRes.data : []);
    setInventory(Array.isArray(invRes.data) ? invRes.data : []);
    setDailySales(Array.isArray(dailyRes.data?.salesmen) ? dailyRes.data.salesmen : []);
    setPayouts(Array.isArray(payoutsRes.data) ? payoutsRes.data : []);
  };

  const loadAll = async () => {
    setLoading(true);
    setErrorMsg('');
    const headers = getAuthHeaders();
    try {
      const [meRes, sumRes, shopsRes, pendingRes, slotsRes, empRes, reqRes, auditRes, rolesRes] =
        await Promise.all([
          api.get(resolvePath('/auth/me/'), { headers }).catch(() => ({ data: null })),
          api.get(resolvePath(`/admin/dashboard/summary/?city=${encodeURIComponent(financeCity || 'Pune')}`), { headers }).catch(() => ({ data: null })),
          api.get(resolvePath('/admin/shops/'), { headers }),
          api.get(resolvePath('/admin/shops/pending/'), { headers }).catch(() => ({ data: [] })),
          api.get(resolvePath('/admin/slots/'), { headers }).catch(() => ({ data: [] })),
          api.get(resolvePath('/admin/employees/'), { headers }).catch(() => ({ data: [] })),
          api.get(resolvePath('/admin/requests/'), { headers }).catch(() => ({ data: [] })),
          api.get(resolvePath('/admin/audit-logs/'), { headers }).catch(() => ({ data: [] })),
          api.get(resolvePath('/admin/roles/'), { headers }).catch(() => ({ data: [] })),
        ]);

      if (meRes.data) setMe(meRes.data);
      if (sumRes.data) setSummary(sumRes.data);

      const shopList = Array.isArray(shopsRes.data) ? shopsRes.data : [];
      const pendingList = Array.isArray(pendingRes.data) ? pendingRes.data : [];
      setShops(shopList);
      setPendingShops(pendingList);
      if (shopList.length > 0 && !orderForm.shop_id) {
        setOrderForm((prev) => ({ ...prev, shop_id: String(shopList[0].id) }));
      }
      const nextInputs = {};
      shopList.forEach((s) => { nextInputs[s.id] = s.card_code || ''; });
      pendingList.forEach((s) => { nextInputs[s.id] = s.card_code || ''; });
      setSlotInputs(nextInputs);

      const slotList = Array.isArray(slotsRes.data) ? slotsRes.data : [];
      setSlots(slotList);
      const empList = Array.isArray(empRes.data) ? empRes.data : [];
      setEmployees(empList);
      if (empList.length > 0 && !payoutSalesmanId) setPayoutSalesmanId(String(empList[0].user || empList[0].id));
      setRoles(Array.isArray(rolesRes.data) ? rolesRes.data : []);
      setRequests(Array.isArray(reqRes.data) ? reqRes.data : []);
      setAuditLogs(Array.isArray(auditRes.data) ? auditRes.data : []);

      await Promise.all([loadFinance(), loadQrScans()]);
    } catch (err) {
      if (err?.response?.status === 401) {
        localStorage.clear();
        sessionStorage.clear();
        navigate('/login', { replace: true });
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
  const canIssueRefunds = Boolean(isOwnerAccess || me?.permissions?.can_issue_refunds);
  const canExportCsv = Boolean(isOwnerAccess || me?.permissions?.can_export_csv);

  const lowStockCount = useMemo(() => inventory.filter((i) => i.is_low_stock).length, [inventory]);
  const pendingRequestsCount = requests.filter((r) => r.status === 'pending').length;
  const pendingPayoutsCount = payouts.filter((p) => p.status !== 'PAID').length;

  const navItems = useMemo(() => {
    const items = [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, show: true },
      { id: 'shops', label: 'Shops & Directory', icon: Store, count: shops.length, show: true },
      { id: 'qr-grid', label: 'QR Grid & Stands', icon: QrCode, show: true },
      { id: 'pdf-gen', label: 'Range PDF Generator', icon: Printer, show: true },
      { id: 'staff', label: 'Staff Management', icon: Users, count: employees.length, show: isOwnerAccess },
      { id: 'finance', label: 'Finance', icon: Activity, show: canViewFinance },
      { id: 'payouts', label: 'Payouts', icon: Wallet, count: pendingPayoutsCount, show: canViewFinance || canSettlePayouts },
      { id: 'receivables', label: 'Receivables', icon: Lock, count: orders.filter((o) => o.payment_status !== 'PAID').length, show: canViewFinance },
      { id: 'inventory', label: 'Stock & Inventory', icon: Package, count: lowStockCount, show: canManageExpenses },
      { id: 'approvals', label: 'Requests', icon: UserCheck, count: pendingRequestsCount, show: true },
      { id: 'audit', label: 'Audit Logs', icon: ClipboardList, show: isOwnerAccess },
      { id: 'settings', label: 'System Settings', icon: Settings, show: isOwnerAccess },
    ];
    return items.filter((i) => i.show);
  }, [
    shops.length,
    employees.length,
    pendingPayoutsCount,
    orders,
    lowStockCount,
    pendingRequestsCount,
    isOwnerAccess,
    canViewFinance,
    canSettlePayouts,
    canManageExpenses,
  ]);

  useEffect(() => {
    if (navItems.length > 0 && !navItems.some((n) => n.id === activeNav)) {
      setActiveNav(navItems[0].id);
    }
  }, [navItems, activeNav]);

  const handleAssignRole = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    try {
      await api.post(resolvePath('/admin/roles/'), roleForm, { headers: getAuthHeaders() });
      setStatusMsg(`Role assigned to ${roleForm.username}.`);
      setRoleForm((prev) => ({ ...prev, username: '' }));
      await loadAll();
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Role assign nahi ho paya'));
    }
  };

  const handleToggleRoleActive = async (assignment) => {
    setErrorMsg('');
    try {
      await api.patch(resolvePath(`/admin/roles/${assignment.id}/`), { is_active: !assignment.is_active }, { headers: getAuthHeaders() });
      setStatusMsg(`Updated ${assignment.username} access.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Role update nahi ho paya'));
    }
  };

  const handleRevokeRole = async (assignmentId) => {
    setErrorMsg('');
    try {
      await api.delete(resolvePath(`/admin/roles/${assignmentId}/`), { headers: getAuthHeaders() });
      setStatusMsg('Role revoked.');
      await loadAll();
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Role revoke nahi ho paya'));
    }
  };

  const handleSaveProduct = async (e) => {
    e.preventDefault();
    try {
      await api.post(resolvePath('/admin/products/'), productForm, { headers: getAuthHeaders() });
      setStatusMsg('Product saved.');
      await loadFinance();
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Product save nahi ho paya'));
    }
  };

  const handleDownloadCsv = async (exportType) => {
    setErrorMsg('');
    try {
      const params = new URLSearchParams();
      if (financePeriod === 'custom') {
        if (customRange.start) params.set('start', customRange.start);
        if (customRange.end) params.set('end', customRange.end);
      }
      const q = params.toString() ? `?${params.toString()}` : '';
      const res = await api.get(resolvePath(`/admin/exports/${exportType}/${q}`), { headers: getAuthHeaders(), responseType: 'blob' });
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

  const replaceShopInState = (updatedShop) => {
    setShops((prev) => prev.map((item) => (item.id === updatedShop.id ? updatedShop : item)));
    setPendingShops((prev) => prev.filter((item) => item.id !== updatedShop.id));
    setSlotInputs((prev) => ({ ...prev, [updatedShop.id]: updatedShop.card_code || prev[updatedShop.id] || '' }));
  };

  const handleReassignSlot = async (shopId) => {
    const code = (slotInputs[shopId] || '').trim().toLowerCase();
    if (!code) return setErrorMsg('Slot code daalo (jaise pt-001).');
    setBusyId(shopId);
    try {
      const res = await api.post(resolvePath(`/admin/shops/${shopId}/approve/`), { card_code: code }, { headers: getAuthHeaders() });
      replaceShopInState(res.data);
      setStatusMsg(`Slot ${code} assigned.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Slot assign nahi ho paya'));
    } finally {
      setBusyId(null);
    }
  };

  const handleSwitchPlan = async (shopId) => {
    setBusyId(shopId);
    try {
      const res = await api.post(resolvePath(`/admin/shops/${shopId}/switch-plan/`), {}, { headers: getAuthHeaders() });
      replaceShopInState(res.data);
      setStatusMsg(`Plan updated to ${res.data.plan_tier}.`);
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Plan switch nahi ho paya'));
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleLock = async (shopId) => {
    setBusyId(shopId);
    try {
      const res = await api.post(resolvePath(`/admin/shops/${shopId}/toggle-review-lock/`), {}, { headers: getAuthHeaders() });
      replaceShopInState(res.data);
      setStatusMsg(res.data.review_url_locked ? 'Review URL locked.' : 'Review URL unlocked.');
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Lock toggle nahi ho paya'));
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleShopActive = async (shopId) => {
    setBusyId(shopId);
    try {
      const res = await api.post(resolvePath(`/admin/shops/${shopId}/toggle-active/`), {}, { headers: getAuthHeaders() });
      replaceShopInState(res.data);
      setStatusMsg(`Shop status set to ${res.data.status}.`);
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Status update nahi ho paya'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteShop = async (shop) => {
    if (!window.confirm(`Delete "${shop.name}" aur uska owner account?`)) return;
    setBusyId(shop.id);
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

  const handleEmployeeAction = async (profileId, actionName) => {
    setBusyId(`emp-${profileId}`);
    try {
      const res = await api.post(resolvePath(`/admin/employees/${profileId}/${actionName}/`), {}, { headers: getAuthHeaders() });
      setEmployees((prev) => prev.map((e) => (e.id === profileId ? res.data : e)));
      setStatusMsg(`Employee ${res.data.username}: ${res.data.approval_status}.`);
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Employee action failed'));
    } finally {
      setBusyId(null);
    }
  };

  const handleRequestDecision = async (reqId, decision) => {
    setBusyId(`req-${reqId}`);
    try {
      const res = await api.post(resolvePath(`/admin/requests/${reqId}/${decision}/`), {}, { headers: getAuthHeaders() });
      setRequests((prev) => prev.map((r) => (r.id === reqId ? res.data : r)));
      setStatusMsg(`Request #${reqId} ${res.data.status}.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Request review failed'));
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateOrder = async (e) => {
    e.preventDefault();
    try {
      await api.post(resolvePath('/admin/orders/'), {
        shop_id: Number(orderForm.shop_id),
        plan_code: orderForm.plan_code,
        gross_amount: orderForm.gross_amount,
        discount_amount: orderForm.discount_amount || '0',
        initial_paid_amount: orderForm.initial_paid_amount || '0',
        payment_method: orderForm.payment_method,
        reference_no: orderForm.reference_no.trim(),
        due_date: orderForm.due_date || null,
      }, { headers: getAuthHeaders() });
      setStatusMsg('Sales order created.');
      setOrderForm((prev) => ({ ...prev, reference_no: '', initial_paid_amount: '0' }));
      await loadFinance();
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Order create nahi ho paya'));
    }
  };

  const handleRecordPayment = async (e) => {
    e.preventDefault();
    if (!paymentDrawerOrder) return;
    try {
      const res = await api.post(resolvePath(`/admin/orders/${paymentDrawerOrder.id}/payments/`), paymentForm, { headers: getAuthHeaders() });
      setOrders((prev) => prev.map((o) => (o.id === res.data.id ? res.data : o)));
      setPaymentDrawerOrder(null);
      setStatusMsg(`Payment recorded on Order #${res.data.id}.`);
      await loadFinance();
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Payment record nahi ho paya'));
    }
  };

  const handleRefundOrder = async (e) => {
    e.preventDefault();
    if (!refundDrawerOrder) return;
    try {
      const res = await api.post(resolvePath(`/admin/orders/${refundDrawerOrder.id}/refund/`), refundForm, { headers: getAuthHeaders() });
      setOrders((prev) => prev.map((o) => (o.id === res.data.id ? res.data : o)));
      setRefundDrawerOrder(null);
      setRefundForm({ amount: '', reason: '' });
      setStatusMsg(`Refund issued on Order #${res.data.id}.`);
      await loadFinance();
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Refund issue nahi ho paya'));
    }
  };

  const handleToggleOrderHold = async (orderId) => {
    try {
      const res = await api.post(resolvePath(`/admin/orders/${orderId}/toggle-hold/`), {}, { headers: getAuthHeaders() });
      setOrders((prev) => prev.map((o) => (o.id === res.data.id ? res.data : o)));
      setStatusMsg(res.data.payment_hold ? 'Order & shop put on hold.' : 'Order hold released.');
      await loadAll();
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Hold toggle nahi ho paya'));
    }
  };

  const handleCreateExpense = async (e) => {
    e.preventDefault();
    try {
      await api.post(resolvePath('/admin/expenses/'), expenseForm, { headers: getAuthHeaders() });
      setExpenseForm((prev) => ({ ...prev, amount: '', vendor: '', reference_no: '', notes: '' }));
      setStatusMsg('Expense logged.');
      await loadFinance();
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Expense save nahi ho paya'));
    }
  };

  const handleCreateBatchCost = async (e) => {
    e.preventDefault();
    try {
      await api.post(resolvePath('/admin/batch-costs/'), {
        ...batchCostForm,
        prefix: normalizePrefix(batchCostForm.prefix),
        start_num: Number(batchCostForm.start_num) || 1,
        end_num: Number(batchCostForm.end_num) || 1,
      }, { headers: getAuthHeaders() });
      setStatusMsg('Batch COGS recorded.');
      await loadFinance();
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Batch COGS save nahi ho paya'));
    }
  };

  const handleSaveInventory = async (e) => {
    e.preventDefault();
    try {
      await api.post(resolvePath('/admin/inventory/'), inventoryForm, { headers: getAuthHeaders() });
      setStatusMsg('Inventory item saved.');
      await loadFinance();
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Inventory save nahi ho paya'));
    }
  };

  const handleAdjustInventory = async (itemId, delta) => {
    try {
      const res = await api.post(resolvePath(`/admin/inventory/${itemId}/adjust/`), { delta }, { headers: getAuthHeaders() });
      setInventory((prev) => prev.map((it) => (it.id === res.data.id ? res.data : it)));
      setStatusMsg(`Stock updated: ${res.data.sku}.`);
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Stock adjust nahi ho paya'));
    }
  };

  const handleGeneratePayout = async (e) => {
    e.preventDefault();
    if (!payoutSalesmanId) return;
    try {
      await api.post(resolvePath('/admin/payouts/'), { salesman_id: Number(payoutSalesmanId), period_start: dailyDate, period_end: dailyDate }, { headers: getAuthHeaders() });
      setStatusMsg('Payout ledger entry generated.');
      await loadFinance();
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Payout generate nahi ho paya'));
    }
  };

  const handleSettlePayout = async (e) => {
    e.preventDefault();
    if (!settleDrawerPayout) return;
    try {
      const res = await api.post(resolvePath(`/admin/payouts/${settleDrawerPayout.id}/settle/`), settleForm, { headers: getAuthHeaders() });
      setPayouts((prev) => prev.map((p) => (p.id === res.data.id ? res.data : p)));
      setSettleDrawerPayout(null);
      setSettleForm({ amount: '', payment_method: 'UPI', utr_ref: '', notes: '' });
      setStatusMsg(`Payout #${res.data.id} settled.`);
      await loadFinance();
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Payout settle nahi ho paya'));
    }
  };

  const handleCreateBatch = async (e) => {
    e.preventDefault();
    setBatchBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    const prefix = normalizePrefix(batchForm.prefix);
    const start = Number(batchForm.start) || nextStartNumber;
    const count = Math.max(1, Math.min(250, Number(batchForm.addCount) || 1));
    const end = Number(batchForm.end) || start + count - 1;
    try {
      const res = await api.post(resolvePath('/admin/slots/batch/'), {
        prefix,
        start,
        end,
        pad: Number(batchForm.pad) || 3,
        city: batchForm.city.trim() || 'Pune',
        plan_tier: batchForm.plan_tier,
        unit_cogs_inr: batchForm.unit_cogs_inr || '0',
      }, { headers: getAuthHeaders(), timeout: 60000 });
      setPdfRange({ start, end });
      setStatusMsg(`Batch ready: ${res.data.created_count} created, ${res.data.skipped_count} skipped.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(extractApiError(err, 'Batch slots create nahi ho paye'));
    } finally {
      setBatchBusy(false);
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

  const handleLogout = () => {
    localStorage.clear();
    sessionStorage.clear();
    navigate('/login', { replace: true });
  };

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://parms-smarttap.vercel.app';
  const apiBase = (api?.defaults?.baseURL || 'http://127.0.0.1:8000/api').replace(/\/$/, '');

  const rangedSlots = useMemo(() => {
    const prefix = normalizePrefix(batchForm.prefix);
    const minN = Math.min(Number(pdfRange.start) || 1, Number(pdfRange.end) || 1);
    const maxN = Math.max(Number(pdfRange.start) || 1, Number(pdfRange.end) || 1);
    return slots.filter((slot) => {
      if (onlyUnclaimedPrint && (slot.is_claimed || (slot.is_assigned && slot.status === 'active'))) return false;
      const num = parseSlotNumber(slot.code, prefix);
      return num !== null && num >= minN && num <= maxN;
    });
  }, [slots, batchForm.prefix, pdfRange.start, pdfRange.end, onlyUnclaimedPrint]);

  const handleExportRangePdf = () => {
    if (rangedSlots.length === 0) return setErrorMsg(`Range ${pdfRange.start}-${pdfRange.end} mein koi slot nahi mila.`);
    const prefix = normalizePrefix(batchForm.prefix);
    const pad = Number(batchForm.pad) || 3;
    const title = `Parms SmartTap QRs (${prefix}${String(pdfRange.start).padStart(pad, '0')} to ${prefix}${String(pdfRange.end).padStart(pad, '0')})`;
    const cardsHtml = rangedSlots.map((slot) => {
      const hubUrl = slot.hub_url || `${origin}/s/${slot.code}`;
      const reviewQrUrl = slot.review_qr_url || `${apiBase}/hub/${slot.code}/review/`;
      const hubQrImg = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=8&data=${encodeURIComponent(hubUrl)}`;
      const reviewQrImg = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=8&data=${encodeURIComponent(reviewQrUrl)}`;
      return `<div class="card"><div class="head"><strong>${escapeHtml(String(slot.code).toUpperCase())}</strong><span>${escapeHtml(slot.is_claimed ? slot.shop_name : 'Unclaimed Stand')}</span></div><div class="qrs"><div class="qr"><img src="${hubQrImg}" alt="Social QR" /><div>Social / Hub QR</div></div><div class="qr"><img src="${reviewQrImg}" alt="Google Review QR" /><div>Google Review QR</div></div></div></div>`;
    }).join('');
    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) return setErrorMsg('Popup block hua hai.');
    win.document.write(
      `<!doctype html><html><head><meta charset="utf-8" /><title>${escapeHtml(title)}</title><style>body{font-family:Arial,sans-serif;margin:18px;color:#0f172a}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.card{border:1px solid #cbd5e1;border-radius:10px;padding:10px;break-inside:avoid}.head{display:flex;justify-content:space-between;font-size:12px;margin-bottom:8px;border-bottom:1px solid #e2e8f0;padding-bottom:4px}.qrs{display:grid;grid-template-columns:1fr 1fr;gap:8px;text-align:center}.qr{border:1px solid #e2e8f0;border-radius:8px;padding:6px;font-size:10px;font-weight:700}.qr img{width:112px;height:112px;object-fit:contain;display:block;margin:0 auto 4px}</style></head><body><h1>${escapeHtml(title)} (${rangedSlots.length} slots)</h1><div class="grid">${cardsHtml}</div><script>window.onload=function(){setTimeout(function(){window.print()},450)}</script></body></html>`
    );
    win.document.close();
  };

  const filteredOrders = useMemo(
    () => orders.filter((o) => (financeFilter === 'ALL' || o.payment_status === financeFilter) && (agingBucket === 'ALL' || o.aging_bucket === agingBucket)),
    [orders, financeFilter, agingBucket]
  );

  const kpis = summary?.kpis || {
    active_shops: shops.length,
    total_slots: slots.length,
    dual_qrs: slots.length * 2,
    low_stock_items: lowStockCount,
    payouts_due_inr: '0',
  };
  const tapsSeries = summary?.taps_series || [];
  const maxTap = Math.max(...tapsSeries.map((d) => Math.max(d.total_taps || 0, d.review_clicks || 0)), 10);
  const planDist = summary?.plan_distribution || {
    starter: shops.filter((s) => s.plan_tier === 'starter').length,
    growth: shops.filter((s) => s.plan_tier === 'growth').length,
  };
  const slotDist = summary?.slot_distribution || {
    active: shops.length,
    reserved: 0,
    unclaimed: Math.max(0, slots.length - shops.length),
  };
  const primaryShop = shops[0] || null;
  const recentLogs = summary?.recent_logs || auditLogs.slice(0, 6);
  const maxSeriesVal = Math.max(...(financeSummary.series || []).map((d) => Math.max(d.revenue || 0, d.expense || 0)), 1);

  return (
    <div className="min-h-screen bg-[#070D17] text-slate-100 flex print:bg-white print:text-black">
      <aside className="hidden lg:flex w-60 shrink-0 flex-col justify-between border-r border-slate-800 bg-[#0B1220] p-4 print:hidden">
        <div className="space-y-5">
          <div className="flex items-center gap-2.5 px-1">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/10 font-extrabold text-emerald-300">P</div>
            <div>
              <div className="text-sm font-extrabold tracking-wide text-white">PARMS GROUP</div>
              <div className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-emerald-400">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> ADMIN PORTAL · LIVE
              </div>
            </div>
          </div>
          <nav className="space-y-1 text-xs">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveNav(item.id)}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 font-semibold transition ${
                    active ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35' : 'text-slate-300 hover:bg-slate-800/60'
                  }`}
                >
                  <span className="flex items-center gap-2.5"><Icon className="h-4 w-4" />{item.label}</span>
                  {typeof item.count === 'number' && <span className="rounded-md bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300 tabular-nums">{item.count}</span>}
                </button>
              );
            })}
          </nav>
        </div>
        <div className="border-t border-slate-800 pt-3 space-y-2 text-xs">
          <div className="flex items-center gap-2 px-2 text-slate-300"><ShieldCheck className="h-4 w-4 text-emerald-400" /><span className="truncate">{me?.username || 'Admin'} · {me?.admin_role || 'SUPER_ADMIN'}</span></div>
          <button type="button" onClick={handleLogout} className="flex w-full items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-950/30 px-3 py-2 font-semibold text-rose-200"><LogOut className="h-4 w-4" /> Logout</button>
        </div>
      </aside>

      <div className="flex-1 min-w-0 p-4 lg:p-6 space-y-5 print:hidden">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl lg:text-2xl font-extrabold text-white">Parms Admin — Directory & Lock Controls</h1>
            <p className="text-xs text-slate-400 mt-0.5">Manage shops, generate dynamic QR slots, and monitor hardware stands in Pune</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setShowPrintGrid((p) => !p)} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-[#0E1726] px-3 py-2 text-xs font-semibold text-slate-200"><QrCode className="h-4 w-4 text-emerald-300" /> QR Grid</button>
            <button type="button" onClick={handleExportRangePdf} className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-200"><FileDown className="h-4 w-4" /> Range PDF</button>
            <button type="button" onClick={loadAll} disabled={loading} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-[#0E1726] px-3 py-2 text-xs font-semibold text-white"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh</button>
          </div>
        </header>

        <div className="flex lg:hidden gap-1.5 overflow-x-auto pb-1 text-xs">
          {navItems.map((item) => (
            <button key={item.id} type="button" onClick={() => setActiveNav(item.id)} className={`shrink-0 rounded-xl px-3 py-2 font-semibold ${activeNav === item.id ? 'bg-emerald-500 text-slate-950' : 'border border-slate-800 bg-[#0E1726] text-slate-300'}`}>{item.label}</button>
          ))}
        </div>

        {errorMsg && <div className="rounded-xl border border-rose-500/40 bg-rose-950/50 px-4 py-2.5 text-xs text-rose-200">{errorMsg}</div>}
        {statusMsg && <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/50 px-4 py-2.5 text-xs text-emerald-200">{statusMsg}</div>}

        <section className="grid grid-cols-2 xl:grid-cols-4 gap-3">
          <div className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4"><div className="text-[11px] text-slate-400">Total Active Shops</div><div className="mt-1 text-2xl font-extrabold text-white tabular-nums">{kpis.active_shops} Shops</div><div className="mt-1 text-[11px] text-emerald-400">Pune Directory Live</div></div>
          <div className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4"><div className="text-[11px] text-slate-400">Total Slots Allocated</div><div className="mt-1 text-2xl font-extrabold text-white tabular-nums">{kpis.total_slots}</div><div className="mt-1 text-[11px] text-slate-400">{kpis.dual_qrs} Dual QRs</div></div>
          <div className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4"><div className="text-[11px] text-slate-400">Low Stock Alerts</div><div className="mt-1 text-2xl font-extrabold text-white tabular-nums">{kpis.low_stock_items} Items</div><div className="mt-1 text-[11px] text-emerald-400">{kpis.low_stock_items === 0 ? 'Healthy' : 'Reorder Needed'}</div></div>
          <div className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4"><div className="text-[11px] text-slate-400">Total Payouts Due</div><div className="mt-1 text-2xl font-extrabold text-white tabular-nums">{formatInr(kpis.payouts_due_inr)}</div><div className="mt-1 text-[11px] text-slate-400">Commission Ledger</div></div>
        </section>

        {activeNav === 'dashboard' && (
          <>
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
              <form onSubmit={handleCreateBatch} className="xl:col-span-5 rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="flex items-center gap-2 text-sm font-bold text-white"><Layers className="h-4 w-4 text-emerald-400" /> Batch Generate Dummy Slots</h2>
                  <span className="rounded-md bg-amber-500/15 border border-amber-500/35 px-2 py-0.5 text-[11px] text-amber-300 tabular-nums">{normalizePrefix(batchForm.prefix)}{String(batchForm.start).padStart(Number(batchForm.pad) || 3, '0')} → {normalizePrefix(batchForm.prefix)}{String(batchForm.end).padStart(Number(batchForm.pad) || 3, '0')}</span>
                </div>
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <label className="space-y-1"><span className="text-slate-400">Prefix</span><input type="text" value={batchForm.prefix} onChange={(e) => syncNextRangeFromCount(e.target.value, batchForm.addCount)} className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" /></label>
                  <label className="space-y-1"><span className="text-slate-400">Add Count</span><input type="number" min={1} max={250} value={batchForm.addCount} onChange={(e) => syncNextRangeFromCount(batchForm.prefix, e.target.value)} className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" /></label>
                  <label className="space-y-1"><span className="text-slate-400">Start</span><input type="number" min={1} value={batchForm.start} onChange={(e) => setBatchForm({ ...batchForm, start: Number(e.target.value) || 1 })} className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" /></label>
                  <label className="space-y-1"><span className="text-slate-400">End</span><input type="number" min={1} value={batchForm.end} onChange={(e) => setBatchForm({ ...batchForm, end: Number(e.target.value) || 1 })} className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" /></label>
                  <label className="space-y-1"><span className="text-slate-400">PDF Start</span><input type="number" min={1} value={pdfRange.start} onChange={(e) => setPdfRange((p) => ({ ...p, start: Number(e.target.value) || 1 }))} className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" /></label>
                  <label className="space-y-1"><span className="text-slate-400">PDF End</span><input type="number" min={1} value={pdfRange.end} onChange={(e) => setPdfRange((p) => ({ ...p, end: Number(e.target.value) || 1 }))} className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" /></label>
                  <label className="space-y-1"><span className="text-slate-400">City</span><input type="text" value={batchForm.city} onChange={(e) => setBatchForm({ ...batchForm, city: e.target.value })} className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" /></label>
                  <label className="space-y-1"><span className="text-slate-400">Unit COGS ₹</span><input type="number" step="0.01" value={batchForm.unit_cogs_inr} onChange={(e) => setBatchForm({ ...batchForm, unit_cogs_inr: e.target.value })} className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" /></label>
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={onlyUnclaimedPrint} onChange={(e) => setOnlyUnclaimedPrint(e.target.checked)} className="h-3.5 w-3.5 accent-emerald-400" />PDF/grid mein sirf unclaimed/dummy slots dikhao</label>
                <button type="submit" disabled={batchBusy} className="w-full rounded-xl bg-emerald-500 py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60">{batchBusy ? 'Generating Batch...' : `Generate ${batchForm.addCount} Slots Batch (2 QRs/Slot)`}</button>
              </form>

              <section className="xl:col-span-7 rounded-2xl border border-slate-800 bg-[#0E1726] p-4 flex flex-col justify-between space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="flex items-center gap-2 text-sm font-bold text-white"><Activity className="h-4 w-4 text-emerald-400" /> Live Activity & Tap Analytics</h2>
                    <p className="text-[11px] text-slate-400">Scan & Tap Activity (IST · Bot-filtered)</p>
                  </div>
                  <div className="flex items-center gap-3 text-[11px]"><span className="text-emerald-400">● Total Taps</span><span className="text-amber-400">● Review Clicks</span></div>
                </div>
                <div className="grid grid-cols-7 gap-2 items-end h-44 pt-4 border-b border-slate-800/80 pb-2">
                  {tapsSeries.map((pt) => (
                    <div key={pt.date} className="flex flex-col items-center gap-1 h-full justify-end">
                      <div className="flex items-end gap-1 w-full justify-center h-32">
                        <div style={{ height: `${Math.max(6, (pt.total_taps / maxTap) * 100)}%` }} className="w-2.5 rounded-t bg-emerald-400" title={`Total Taps: ${pt.total_taps}`} />
                        <div style={{ height: `${Math.max(6, (pt.review_clicks / maxTap) * 100)}%` }} className="w-2.5 rounded-t bg-amber-400" title={`Review Clicks: ${pt.review_clicks}`} />
                      </div>
                      <span className="text-[10px] text-slate-400 tabular-nums">{pt.label}</span>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                  <span>Scans Today: <strong className="text-emerald-300">{qrScans.scans_today}</strong></span>
                  <span>Active Slots: <strong className="text-white">{qrScans.active_slots_count}</strong></span>
                  <span>Zero-Scan: <strong className="text-amber-300">{qrScans.zero_scan_slots_count}</strong></span>
                </div>
              </section>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
              <section className="xl:col-span-5 rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-3">
                <h2 className="text-sm font-bold text-white">Active Shop Details</h2>
                {primaryShop ? (
                  <div className="space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-extrabold text-white">{primaryShop.name}</span>
                      <span className="rounded-md bg-emerald-500/15 border border-emerald-500/35 px-2 py-0.5 text-[10px] text-emerald-300">{primaryShop.status}</span>
                      <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[10px] text-slate-200">Slot: {primaryShop.card_code || '—'}</span>
                    </div>
                    <div className="rounded-xl border border-slate-800 bg-[#070D17] px-3 py-2 flex items-center justify-between gap-2">
                      <span className="truncate text-slate-300">{primaryShop.username} · {primaryShop.account_email || 'No email'}</span>
                      {primaryShop.account_email && <button type="button" onClick={() => handleCopyEmail(primaryShop.account_email, primaryShop.id)} className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#121E30] px-2 py-1 text-[10px]">{copiedId === primaryShop.id ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />} Copy</button>}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <input type="text" value={slotInputs[primaryShop.id] ?? ''} onChange={(e) => setSlotInputs((p) => ({ ...p, [primaryShop.id]: e.target.value }))} className="w-24 rounded-xl border border-slate-700 bg-[#070D17] px-2.5 py-1.5 text-white" />
                      <button type="button" disabled={busyId === primaryShop.id} onClick={() => handleReassignSlot(primaryShop.id)} className="rounded-xl bg-emerald-500 px-3 py-1.5 font-bold text-slate-950">Re-assign Slot</button>
                      <button type="button" disabled={busyId === primaryShop.id} onClick={() => handleSwitchPlan(primaryShop.id)} className="rounded-xl border border-slate-700 bg-[#121E30] px-2.5 py-1.5">Switch Plan</button>
                      <button type="button" disabled={busyId === primaryShop.id} onClick={() => handleToggleLock(primaryShop.id)} className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-[#121E30] px-2.5 py-1.5">{primaryShop.review_url_locked ? <Unlock className="h-3.5 w-3.5 text-amber-300" /> : <Lock className="h-3.5 w-3.5" />} Lock</button>
                      <button type="button" onClick={() => setSelectedQrShop(primaryShop)} className="rounded-xl border border-slate-700 bg-[#121E30] px-2.5 py-1.5">Get QRs</button>
                      <button type="button" disabled={busyId === primaryShop.id} onClick={() => handleToggleShopActive(primaryShop.id)} className="inline-flex items-center gap-1 rounded-xl border border-amber-500/40 bg-amber-950/30 px-2.5 py-1.5 text-amber-200"><Power className="h-3.5 w-3.5" /> {primaryShop.status === 'active' ? 'Suspend' : 'Activate'}</button>
                      {canDeleteShops && <button type="button" disabled={busyId === primaryShop.id} onClick={() => handleDeleteShop(primaryShop)} className="inline-flex items-center gap-1 rounded-xl border border-rose-500/40 bg-rose-950/40 px-2.5 py-1.5 text-rose-200"><Trash2 className="h-3.5 w-3.5" /> Delete</button>}
                    </div>
                  </div>
                ) : <p className="text-xs text-slate-400">No claimed shops yet.</p>}
              </section>

              <section className="xl:col-span-4 rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-3 text-xs">
                <h2 className="text-sm font-bold text-white">Plan & Slot Distribution</h2>
                <div className="grid grid-cols-2 gap-3 items-center">
                  <div className="flex flex-col items-center gap-1.5"><DonutChart segments={[{ label: 'Starter', value: planDist.starter, color: '#10b981' }, { label: 'Growth', value: planDist.growth, color: '#f59e0b' }]} /><span className="text-[11px] text-slate-300">Starter {planDist.starter} · Growth {planDist.growth}</span></div>
                  <div className="flex flex-col items-center gap-1.5"><DonutChart segments={[{ label: 'Active', value: slotDist.active, color: '#10b981' }, { label: 'Reserved', value: slotDist.reserved, color: '#f59e0b' }, { label: 'Unclaimed', value: slotDist.unclaimed, color: '#475569' }]} /><span className="text-[11px] text-slate-300">Active {slotDist.active} · Unclaimed {slotDist.unclaimed}</span></div>
                </div>
              </section>

              <section className="xl:col-span-3 rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-2.5 text-xs">
                <h2 className="text-sm font-bold text-white">Recent Operational Logs</h2>
                {recentLogs.length === 0 ? <p className="text-slate-400">No logs yet.</p> : recentLogs.map((log) => (
                  <div key={log.id} className="rounded-lg bg-[#070D17] px-3 py-2">
                    <div className="font-semibold text-emerald-300 truncate">{log.action}</div>
                    <div className="text-[10px] text-slate-400">{log.actor || log.actor_username} · {log.target || `${log.target_type}:${log.target_id}`}</div>
                  </div>
                ))}
              </section>
            </div>
          </>
        )}

        {activeNav === 'shops' && (
          <div className="space-y-3 text-xs">
            {pendingShops.map((shop) => (
              <div key={shop.id} className="rounded-2xl border border-amber-500/40 bg-[#0E1726] p-4 flex flex-wrap items-center justify-between gap-2">
                <div><strong className="text-amber-300">{shop.name}</strong> ({shop.username}) · Pending Slot</div>
                <div className="flex gap-2">
                  <input type="text" value={slotInputs[shop.id] ?? ''} onChange={(e) => setSlotInputs((p) => ({ ...p, [shop.id]: e.target.value }))} placeholder="pt-161" className="w-24 rounded-xl border border-slate-700 bg-[#070D17] px-2.5 py-1.5 text-white" />
                  <button type="button" onClick={() => handleReassignSlot(shop.id)} className="rounded-xl bg-amber-400 px-3 py-1.5 font-bold text-slate-950">Assign</button>
                </div>
              </div>
            ))}
            {shops.map((shop) => (
              <div key={shop.id} className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 flex flex-wrap items-center justify-between gap-3">
                <div><div className="font-bold text-white">{shop.name} <span className="text-emerald-300">({shop.card_code || 'unassigned'})</span></div><div className="text-slate-400">{shop.city} · {shop.plan_tier} · {shop.status}</div></div>
                <button type="button" onClick={() => setSelectedQrShop(shop)} className="rounded-xl border border-slate-700 bg-[#121E30] px-3 py-1.5 text-white">Get QRs</button>
              </div>
            ))}
          </div>
        )}

        {activeNav === 'qr-grid' && (
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="button" onClick={() => { const next = !qrZeroOnly; setQrZeroOnly(next); loadQrScans(next); }} className={`rounded-xl px-3 py-1.5 font-semibold ${qrZeroOnly ? 'bg-amber-400 text-slate-950' : 'border border-slate-700 bg-[#0E1726]'}`}>Zero-Scan Slots ({qrScans.zero_scan_slots_count})</button>
              {canExportCsv && <button type="button" onClick={() => handleDownloadCsv('qr-scans')} className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-[#121E30] px-3 py-1.5 text-emerald-200"><Download className="h-3.5 w-3.5" /> Export QR Scans CSV</button>}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {(qrZeroOnly ? qrScans.zero_scan_slots : slots.slice(0, 30)).map((slot) => (
                <div key={slot.id || slot.code} className="rounded-xl border border-slate-800 bg-[#0E1726] p-3 flex items-center justify-between">
                  <div><div className="font-extrabold uppercase text-emerald-300">{slot.code}</div><div className="text-slate-400 truncate">{slot.shop_name || 'Unclaimed Stand'}</div></div>
                  <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px]">{slot.status || 'zero-scan'}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeNav === 'pdf-gen' && (
          <div className="rounded-2xl border border-slate-800 bg-[#0E1726] p-5 space-y-3 text-xs max-w-lg">
            <h2 className="text-sm font-bold text-white">Range PDF Generator</h2>
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1"><span className="text-slate-400">Start</span><input type="number" value={pdfRange.start} onChange={(e) => setPdfRange((p) => ({ ...p, start: Number(e.target.value) || 1 }))} className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" /></label>
              <label className="space-y-1"><span className="text-slate-400">End</span><input type="number" value={pdfRange.end} onChange={(e) => setPdfRange((p) => ({ ...p, end: Number(e.target.value) || 1 }))} className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" /></label>
            </div>
            <button type="button" onClick={handleExportRangePdf} className="rounded-xl bg-emerald-500 px-4 py-2 font-bold text-slate-950">Export Range PDF ({rangedSlots.length} slots)</button>
          </div>
        )}

        {activeNav === 'staff' && isOwnerAccess && (
          <div className="space-y-4 text-xs">
            <form onSubmit={handleAssignRole} className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-3">
              <h2 className="text-sm font-bold text-white">Owner Role Assignment</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input type="text" required value={roleForm.username} onChange={(e) => setRoleForm({ ...roleForm, username: e.target.value })} placeholder="Existing Django username" className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" />
                <select value={roleForm.role} onChange={(e) => setRoleForm({ ...roleForm, role: e.target.value })} className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white">
                  <option value="FINANCE_ADMIN">FINANCE_ADMIN</option><option value="CO_ADMIN">CO_ADMIN</option><option value="SUPER_ADMIN">SUPER_ADMIN</option><option value="SALES_STAFF">SALES_STAFF</option>
                </select>
              </div>
              <button type="submit" className="rounded-xl bg-emerald-500 px-4 py-2 font-bold text-slate-950">Save Role</button>
            </form>
            {roles.map((r) => (
              <div key={r.id} className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 flex flex-wrap items-center justify-between gap-2">
                <div><strong>{r.username}</strong> · {r.role} · v{r.role_version || 1}</div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => handleToggleRoleActive(r)} className="rounded-xl border border-slate-700 bg-[#121E30] px-3 py-1.5">{r.is_active ? 'Freeze' : 'Unfreeze'}</button>
                  <button type="button" onClick={() => handleRevokeRole(r.id)} className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 py-1.5 text-rose-200">Revoke</button>
                </div>
              </div>
            ))}
            {employees.map((emp) => (
              <div key={emp.id} className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 flex flex-wrap items-center justify-between gap-2">
                <div><strong>{emp.username}</strong> · {emp.approval_status} · {emp.city}</div>
                {emp.approval_status !== 'approved' && <button type="button" onClick={() => handleEmployeeAction(emp.id, 'approve')} className="rounded-xl bg-emerald-500 px-3 py-1.5 font-bold text-slate-950">Approve</button>}
              </div>
            ))}
          </div>
        )}

        {activeNav === 'finance' && canViewFinance && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-800 bg-[#0E1726] p-3">
              <div className="flex flex-wrap gap-1.5">
                {['today', 'week', 'month', 'custom'].map((p) => (
                  <button key={p} type="button" onClick={() => { setFinancePeriod(p); loadFinance(p, financeBasis, financeCity, dailyDate); }} className={`rounded-lg px-2.5 py-1.5 font-semibold uppercase ${financePeriod === p ? 'bg-emerald-500 text-slate-950' : 'bg-[#070D17]'}`}>{p}</button>
                ))}
                {financePeriod === 'custom' && (
                  <>
                    <input type="date" value={customRange.start} onChange={(e) => setCustomRange((r) => ({ ...r, start: e.target.value }))} className="rounded-lg border border-slate-700 bg-[#070D17] px-2 py-1 text-white" />
                    <input type="date" value={customRange.end} onChange={(e) => setCustomRange((r) => ({ ...r, end: e.target.value }))} className="rounded-lg border border-slate-700 bg-[#070D17] px-2 py-1 text-white" />
                  </>
                )}
                <input type="text" value={financeCity} onChange={(e) => setFinanceCity(e.target.value)} className="w-24 rounded-lg border border-slate-700 bg-[#070D17] px-2.5 py-1.5 text-white" />
                <button type="button" onClick={() => loadFinance(financePeriod, financeBasis, financeCity, dailyDate)} className="rounded-lg bg-emerald-500 px-3 py-1.5 font-bold text-slate-950">Apply</button>
              </div>
              <div className="flex gap-1.5">
                {['cash', 'billed'].map((b) => <button key={b} type="button" onClick={() => { setFinanceBasis(b); loadFinance(financePeriod, b, financeCity, dailyDate); }} className={`rounded-lg px-2.5 py-1 font-semibold uppercase ${financeBasis === b ? 'bg-emerald-500 text-slate-950' : 'bg-[#070D17]'}`}>{b}</button>)}
                {canExportCsv && ['orders', 'expenses', 'payouts', 'batch-profit'].map((t) => <button key={t} type="button" onClick={() => handleDownloadCsv(t)} className="rounded-lg border border-slate-700 bg-[#121E30] px-2.5 py-1 text-emerald-200">{t}</button>)}
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <div className="rounded-xl border border-slate-800 bg-[#0E1726] p-3"><div className="text-slate-400">Gross</div><div className="text-lg font-extrabold tabular-nums">{formatInr(financeSummary.gross_revenue)}</div></div>
              <div className="rounded-xl border border-slate-800 bg-[#0E1726] p-3"><div className="text-slate-400">Collected</div><div className="text-lg font-extrabold text-emerald-300 tabular-nums">{formatInr(financeSummary.collected_cash)}</div></div>
              <div className="rounded-xl border border-slate-800 bg-[#0E1726] p-3"><div className="text-slate-400">Refunds</div><div className="text-lg font-extrabold text-rose-300 tabular-nums">{formatInr(financeSummary.refunded_amount)}</div></div>
              <div className="rounded-xl border border-slate-800 bg-[#0E1726] p-3"><div className="text-slate-400">Expenses</div><div className="text-lg font-extrabold text-amber-300 tabular-nums">{formatInr(financeSummary.total_expenses)}</div></div>
              <div className="rounded-xl border border-slate-800 bg-[#0E1726] p-3"><div className="text-slate-400">Net Profit</div><div className="text-lg font-extrabold text-emerald-400 tabular-nums">{formatInr(financeSummary.net_profit)}</div></div>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 flex h-28 items-end justify-between gap-2">
              {(financeSummary.series || []).map((d) => (
                <div key={d.date} className="flex flex-1 flex-col items-center gap-1">
                  <div className="flex h-20 w-full items-end justify-center gap-1">
                    <div style={{ height: `${Math.max(6, (d.revenue / maxSeriesVal) * 100)}%` }} className="w-2.5 rounded-t bg-emerald-400" />
                    <div style={{ height: `${Math.max(6, (d.expense / maxSeriesVal) * 100)}%` }} className="w-2.5 rounded-t bg-amber-400" />
                  </div>
                  <span className="text-[10px] text-slate-400">{d.label}</span>
                </div>
              ))}
            </div>
            <form onSubmit={handleSaveProduct} className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 grid grid-cols-2 sm:grid-cols-6 gap-2">
              <input type="text" value={productForm.sku} onChange={(e) => setProductForm({ ...productForm, sku: e.target.value })} className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" required />
              <input type="text" value={productForm.name} onChange={(e) => setProductForm({ ...productForm, name: e.target.value })} className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" required />
              <select value={productForm.kind} onChange={(e) => setProductForm({ ...productForm, kind: e.target.value })} className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"><option value="STAND">STAND</option><option value="CARD">CARD</option><option value="QR_KIT">QR_KIT</option><option value="RENEWAL">RENEWAL</option></select>
              <input type="number" step="0.01" value={productForm.default_price_inr} onChange={(e) => setProductForm({ ...productForm, default_price_inr: e.target.value })} className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" />
              <input type="number" step="0.01" value={productForm.default_unit_cost_inr} onChange={(e) => setProductForm({ ...productForm, default_unit_cost_inr: e.target.value })} className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" />
              <button type="submit" className="rounded-xl bg-emerald-500 font-bold text-slate-950">Save SKU</button>
            </form>
            <form onSubmit={handleCreateOrder} className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <select value={orderForm.shop_id} onChange={(e) => setOrderForm({ ...orderForm, shop_id: e.target.value })} className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" required><option value="">Select Shop</option>{shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
              <input type="number" step="0.01" value={orderForm.gross_amount} onChange={(e) => setOrderForm({ ...orderForm, gross_amount: e.target.value })} placeholder="Gross INR" className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" required />
              <input type="number" step="0.01" value={orderForm.initial_paid_amount} onChange={(e) => setOrderForm({ ...orderForm, initial_paid_amount: e.target.value })} placeholder="Paid Now INR" className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" />
              <button type="submit" className="rounded-xl bg-emerald-500 py-2 font-bold text-slate-950 sm:col-span-3">Create Order</button>
            </form>
            {products.length > 0 && <div className="text-slate-400">SKUs: {products.map((p) => p.sku).join(', ')} · Batches: {batchCosts.length}</div>}
          </div>
        )}

        {activeNav === 'payouts' && (
          <div className="space-y-4 text-xs">
            <div className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <input type="date" value={dailyDate} onChange={(e) => setDailyDate(e.target.value)} className="rounded-lg border border-slate-700 bg-[#070D17] px-2.5 py-1.5 text-white" />
                <button type="button" onClick={() => loadFinance(financePeriod, financeBasis, financeCity, dailyDate)} className="rounded-lg bg-emerald-500 px-3 py-1.5 font-bold text-slate-950">Load</button>
              </div>
              <form onSubmit={handleGeneratePayout} className="flex gap-2">
                <select value={payoutSalesmanId} onChange={(e) => setPayoutSalesmanId(e.target.value)} className="rounded-lg border border-slate-700 bg-[#070D17] px-2.5 py-1.5 text-white">{employees.map((emp) => <option key={emp.id} value={emp.user || emp.id}>{emp.username}</option>)}</select>
                <button type="submit" className="rounded-lg bg-emerald-500 px-3 py-1.5 font-bold text-slate-950">Generate</button>
              </form>
            </div>
            {dailySales.map((row) => <div key={row.salesman_id} className="rounded-xl border border-slate-800 bg-[#070D17] px-4 py-2.5 flex justify-between"><span>{row.salesman_username} · {row.units_sold} units</span><span className="text-emerald-300">{formatInr(row.earned_commission)}</span></div>)}
            {payouts.map((p) => (
              <div key={p.id} className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 flex flex-wrap items-center justify-between gap-3">
                <div><strong>Payout #{p.id} · {p.salesman_username}</strong> ({p.status}) · Earned: {formatInr(p.earned_commission)} · Paid: {formatInr(p.paid_amount)}</div>
                {p.status !== 'PAID' && canSettlePayouts && <button type="button" onClick={() => { setSettleDrawerPayout(p); setSettleForm({ amount: String(Math.max(0, Number(p.earned_commission) - Number(p.paid_amount))), payment_method: 'UPI', utr_ref: '', notes: '' }); }} className="rounded-xl bg-emerald-500 px-3.5 py-2 font-bold text-slate-950">Settle Payout</button>}
              </div>
            ))}
          </div>
        )}

        {activeNav === 'receivables' && (
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap gap-2">
              {['ALL', 'UNPAID', 'PARTIAL', 'PAID', 'REFUNDED'].map((st) => <button key={st} type="button" onClick={() => setFinanceFilter(st)} className={`rounded-xl px-3 py-1.5 font-semibold ${financeFilter === st ? 'bg-emerald-500 text-slate-950' : 'border border-slate-700 bg-[#0E1726]'}`}>{st}</button>)}
              {['ALL', '0-7d', '8-15d', '16-30d', '30+d'].map((b) => <button key={b} type="button" onClick={() => setAgingBucket(b)} className={`rounded-xl px-3 py-1.5 font-semibold ${agingBucket === b ? 'bg-amber-400 text-slate-950' : 'border border-slate-700 bg-[#070D17]'}`}>{b}</button>)}
            </div>
            {filteredOrders.map((o) => (
              <div key={o.id} className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-2">
                <div className="flex justify-between"><strong>Order #{o.id} · {o.shop_name}</strong><span>{o.aging_bucket} · {o.payment_status}</span></div>
                <div className="tabular-nums">Net: {formatInr(o.net_amount)} · Paid: {formatInr(o.paid_amount)} · Due: {formatInr(o.balance_due)}</div>
                <div className="flex flex-wrap gap-2">
                  {Number(o.balance_due) > 0 && <button type="button" onClick={() => { setPaymentDrawerOrder(o); setPaymentForm({ amount: String(o.balance_due), method: 'UPI', reference_no: '', notes: '' }); }} className="rounded-xl bg-emerald-500 px-3 py-1.5 font-bold text-slate-950">Record Payment</button>}
                  <button type="button" onClick={() => handleToggleOrderHold(o.id)} className="rounded-xl border border-amber-500/40 bg-amber-950/30 px-3 py-1.5 text-amber-200">{o.payment_hold ? 'Release Hold' : 'Hold Slot'}</button>
                  {canIssueRefunds && <button type="button" onClick={() => { setRefundDrawerOrder(o); setRefundForm({ amount: String(o.paid_amount || o.net_amount), reason: '' }); }} className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 py-1.5 text-rose-200">Issue Refund</button>}
                </div>
              </div>
            ))}
          </div>
        )}

        {activeNav === 'inventory' && (
          <div className="space-y-4 text-xs">
            <form onSubmit={handleSaveInventory} className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <input type="text" value={inventoryForm.sku} onChange={(e) => setInventoryForm({ ...inventoryForm, sku: e.target.value })} className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" required />
              <input type="text" value={inventoryForm.name} onChange={(e) => setInventoryForm({ ...inventoryForm, name: e.target.value })} className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" required />
              <input type="number" value={inventoryForm.qty_on_hand} onChange={(e) => setInventoryForm({ ...inventoryForm, qty_on_hand: e.target.value })} className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" />
              <button type="submit" className="rounded-xl bg-emerald-500 py-2 font-bold text-slate-950 sm:col-span-3">Save Stock</button>
            </form>
            {inventory.map((it) => (
              <div key={it.id} className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 flex justify-between">
                <span><strong>{it.sku}</strong> · {it.name} · {it.qty_on_hand} {it.unit}</span>
                <div className="flex gap-1.5"><button type="button" onClick={() => handleAdjustInventory(it.id, -1)} className="rounded border border-slate-700 px-2 py-0.5">-1</button><button type="button" onClick={() => handleAdjustInventory(it.id, 10)} className="rounded bg-emerald-500 px-2 py-0.5 text-slate-950 font-bold">+10</button></div>
              </div>
            ))}
            <form onSubmit={handleCreateExpense} className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <select value={expenseForm.category} onChange={(e) => setExpenseForm({ ...expenseForm, category: e.target.value })} className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"><option value="MATERIAL">Material</option><option value="PRINTING">Printing</option><option value="TRAVEL">Travel</option><option value="MISC">Misc</option></select>
              <input type="number" step="0.01" required value={expenseForm.amount} onChange={(e) => setExpenseForm({ ...expenseForm, amount: e.target.value })} placeholder="Amount INR" className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" />
              <button type="submit" className="rounded-xl bg-emerald-500 py-2 font-bold text-slate-950">Log Expense</button>
            </form>
            <form onSubmit={handleCreateBatchCost} className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 grid grid-cols-3 gap-2.5">
              <input type="number" value={batchCostForm.start_num} onChange={(e) => setBatchCostForm({ ...batchCostForm, start_num: e.target.value })} className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" />
              <input type="number" value={batchCostForm.end_num} onChange={(e) => setBatchCostForm({ ...batchCostForm, end_num: e.target.value })} className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" />
              <input type="number" step="0.01" value={batchCostForm.material_cost_total} onChange={(e) => setBatchCostForm({ ...batchCostForm, material_cost_total: e.target.value })} placeholder="Material INR" className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" />
              <button type="submit" className="rounded-xl bg-emerald-500 py-2 font-bold text-slate-950 col-span-3">Save Batch COGS</button>
            </form>
            {expenses.slice(0, 10).map((exp) => <div key={exp.id} className="rounded-xl border border-slate-800 bg-[#070D17] px-4 py-2.5 flex justify-between"><span>{exp.category} · {exp.expense_date}</span><span className="text-amber-300">{formatInr(exp.amount)}</span></div>)}
          </div>
        )}

        {activeNav === 'approvals' && (
          <div className="space-y-3 text-xs">
            {requests.map((req) => (
              <div key={req.id} className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-2">
                <div className="flex justify-between"><strong>#{req.id} · {req.request_type}</strong><span>{req.status}</span></div>
                {req.status === 'pending' && <div className="flex gap-2"><button type="button" disabled={busyId === `req-${req.id}`} onClick={() => handleRequestDecision(req.id, 'approve')} className="rounded-xl bg-emerald-500 px-3 py-1.5 font-bold text-slate-950">Approve</button><button type="button" disabled={busyId === `req-${req.id}`} onClick={() => handleRequestDecision(req.id, 'reject')} className="rounded-xl border border-rose-500/40 px-3 py-1.5 text-rose-200">Reject</button></div>}
              </div>
            ))}
          </div>
        )}

        {activeNav === 'audit' && isOwnerAccess && (
          <div className="space-y-2 text-xs">
            {auditLogs.map((log) => (
              <div key={log.id} className="rounded-xl border border-slate-800 bg-[#0E1726] px-4 py-3 flex justify-between">
                <span><strong>{log.actor_username}</strong> · {log.action} ({log.target_type}:{log.target_id})</span>
                <span className="text-slate-500">{new Date(log.created_at).toLocaleString('en-IN')}</span>
              </div>
            ))}
          </div>
        )}

        {activeNav === 'settings' && isOwnerAccess && (
          <div className="rounded-2xl border border-slate-800 bg-[#0E1726] p-5 space-y-2 text-xs">
            <h2 className="text-sm font-bold text-white">System Settings</h2>
            <p className="text-slate-400">Timezone: Asia/Kolkata · CSV Export: {canExportCsv ? 'Enabled' : 'Disabled'}</p>
            {canExportCsv && <button type="button" onClick={() => handleDownloadCsv('orders')} className="rounded-xl border border-slate-700 bg-[#121E30] px-3 py-2 text-emerald-200">Export Orders CSV</button>}
          </div>
        )}
      </div>

      {selectedQrShop && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-emerald-500/40 bg-[#0E1726] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">QR Kit — {selectedQrShop.name} ({selectedQrShop.card_code})</h3>
              <button type="button" onClick={() => setSelectedQrShop(null)} className="rounded-lg border border-slate-700 p-1.5"><X className="h-4 w-4" /></button>
            </div>
            <DualQRCard shopName={selectedQrShop.name || 'Parms Merchant'} slotCode={(selectedQrShop.card_code || 'pt-001').toLowerCase()} hubUrl={selectedQrShop.public_hub_url || `${origin}/s/${(selectedQrShop.card_code || 'pt-001').toLowerCase()}`} reviewUrl={selectedQrShop.review_redirect_url || `${apiBase}/hub/${(selectedQrShop.card_code || 'pt-001').toLowerCase()}/review/`} />
          </div>
        </div>
      )}

      {paymentDrawerOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <form onSubmit={handleRecordPayment} className="w-full max-w-sm space-y-3 rounded-2xl border border-slate-700 bg-[#0E1726] p-5 text-xs">
            <div className="flex justify-between"><h2 className="font-bold text-white">Record Payment #{paymentDrawerOrder.id}</h2><button type="button" onClick={() => setPaymentDrawerOrder(null)}><X className="h-4 w-4" /></button></div>
            <input type="number" step="0.01" required value={paymentForm.amount} onChange={(e) => setPaymentForm({ ...paymentForm, amount: e.target.value })} className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" />
            <input type="text" value={paymentForm.reference_no} onChange={(e) => setPaymentForm({ ...paymentForm, reference_no: e.target.value })} placeholder="UTR / Txn Ref" className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" />
            <button type="submit" className="w-full rounded-xl bg-emerald-500 py-2.5 font-bold text-slate-950">Confirm Payment</button>
          </form>
        </div>
      )}

      {refundDrawerOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <form onSubmit={handleRefundOrder} className="w-full max-w-sm space-y-3 rounded-2xl border border-slate-700 bg-[#0E1726] p-5 text-xs">
            <div className="flex justify-between"><h2 className="font-bold text-white">Issue Refund #{refundDrawerOrder.id}</h2><button type="button" onClick={() => setRefundDrawerOrder(null)}><X className="h-4 w-4" /></button></div>
            <input type="number" step="0.01" required value={refundForm.amount} onChange={(e) => setRefundForm({ ...refundForm, amount: e.target.value })} className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" />
            <input type="text" required value={refundForm.reason} onChange={(e) => setRefundForm({ ...refundForm, reason: e.target.value })} placeholder="Reason" className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" />
            <button type="submit" className="w-full rounded-xl bg-rose-500 py-2.5 font-bold text-white">Confirm Refund</button>
          </form>
        </div>
      )}

      {settleDrawerPayout && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <form onSubmit={handleSettlePayout} className="w-full max-w-sm space-y-3 rounded-2xl border border-slate-700 bg-[#0E1726] p-5 text-xs">
            <div className="flex justify-between"><h2 className="font-bold text-white">Settle Payout #{settleDrawerPayout.id}</h2><button type="button" onClick={() => setSettleDrawerPayout(null)}><X className="h-4 w-4" /></button></div>
            <input type="number" step="0.01" required value={settleForm.amount} onChange={(e) => setSettleForm({ ...settleForm, amount: e.target.value })} className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" />
            <input type="text" required value={settleForm.utr_ref} onChange={(e) => setSettleForm({ ...settleForm, utr_ref: e.target.value })} placeholder="UTR / Reference No" className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white" />
            <button type="submit" className="w-full rounded-xl bg-emerald-500 py-2.5 font-bold text-slate-950">Confirm Settlement</button>
          </form>
        </div>
      )}

      {showPrintGrid && (
        <section className="fixed inset-0 z-40 overflow-auto bg-[#070D17]/95 p-6">
          <div className="mx-auto max-w-5xl space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-white">QR Grid ({rangedSlots.length} slots)</span>
              <button type="button" onClick={() => setShowPrintGrid(false)} className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs">Close</button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {rangedSlots.map((slot) => (
                <div key={slot.id || slot.code} className="rounded-xl border border-slate-700 bg-white p-3 text-black">
                  <div className="text-xs font-extrabold uppercase">{slot.code} · {slot.is_claimed ? slot.shop_name : 'Unclaimed Stand'}</div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}