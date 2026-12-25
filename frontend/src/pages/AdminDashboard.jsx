import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ClipboardList,
  Copy,
  Download,
  FileDown,
  Layers,
  Lock,
  LogOut,
  Power,
  Printer,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Unlock,
  UserCheck,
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
  const token = localStorage.getItem('parms_access_token');
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function parseSlotNumber(code, prefix) {
  if (!code || !prefix) return null;
  const cleanCode = String(code).trim().toLowerCase();
  const cleanPrefix = normalizePrefix(prefix);
  if (!cleanCode.startsWith(cleanPrefix)) return null;
  const rest = cleanCode.slice(cleanPrefix.length);
  if (!/^\d+$/.test(rest)) return null;
  return Number(rest);
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatInr(val) {
  const num = Number(val || 0);
  return `₹${num.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export default function AdminDashboard() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('shops');
  const [shops, setShops] = useState([]);
  const [pendingShops, setPendingShops] = useState([]);
  const [slots, setSlots] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [roles, setRoles] = useState([]);
  const [me, setMe] = useState(null);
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
  const [settleForm, setSettleForm] = useState({
    amount: '',
    payment_method: 'UPI',
    utr_ref: '',
    notes: '',
  });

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
  const [paymentForm, setPaymentForm] = useState({
    amount: '',
    method: 'UPI',
    reference_no: '',
    notes: '',
  });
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
    start: 1,
    end: 10,
    pad: 3,
    city: 'Pune',
    plan_tier: 'starter',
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
    const end = start + count - 1;
    setBatchForm((prev) => ({
      ...prev,
      prefix: nextPrefix,
      addCount: count,
      start,
      end,
    }));
  };

  const loadFinance = async (
    periodOverride = financePeriod,
    basisOverride = financeBasis,
    cityOverride = financeCity,
    dateOverride = dailyDate
  ) => {
    const headers = getAuthHeaders();
    const params = new URLSearchParams();
    params.set('period', periodOverride);
    params.set('basis', basisOverride);
    if (cityOverride) params.set('city', cityOverride);
    if (periodOverride === 'custom') {
      if (customRange.start) params.set('start', customRange.start);
      if (customRange.end) params.set('end', customRange.end);
    }

    const [
      summaryRes,
      ordersRes,
      expensesRes,
      costsRes,
      prodRes,
      invRes,
      dailyRes,
      payoutsRes,
    ] = await Promise.all([
      api
        .get(resolvePath(`/admin/finance/summary/?${params.toString()}`), { headers })
        .catch(() => ({ data: null })),
      api.get(resolvePath('/admin/orders/'), { headers }).catch(() => ({ data: [] })),
      api.get(resolvePath('/admin/expenses/'), { headers }).catch(() => ({ data: [] })),
      api.get(resolvePath('/admin/batch-costs/'), { headers }).catch(() => ({ data: [] })),
      api.get(resolvePath('/admin/products/'), { headers }).catch(() => ({ data: [] })),
      api.get(resolvePath('/admin/inventory/'), { headers }).catch(() => ({ data: [] })),
      api
        .get(resolvePath(`/admin/salesmen/daily/?date=${encodeURIComponent(dateOverride)}`), {
          headers,
        })
        .catch(() => ({ data: { salesmen: [] } })),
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
      const [meRes, shopsRes, pendingRes, slotsRes, empRes, reqRes, auditRes, rolesRes] =
        await Promise.all([
          api.get(resolvePath('/auth/me/'), { headers }).catch(() => ({ data: null })),
          api.get(resolvePath('/admin/shops/'), { headers }),
          api.get(resolvePath('/admin/shops/pending/'), { headers }).catch(() => ({ data: [] })),
          api.get(resolvePath('/admin/slots/'), { headers }).catch(() => ({ data: [] })),
          api.get(resolvePath('/admin/employees/'), { headers }).catch(() => ({ data: [] })),
          api.get(resolvePath('/admin/requests/'), { headers }).catch(() => ({ data: [] })),
          api.get(resolvePath('/admin/audit-logs/'), { headers }).catch(() => ({ data: [] })),
          api.get(resolvePath('/admin/roles/'), { headers }).catch(() => ({ data: [] })),
        ]);

      if (meRes.data) setMe(meRes.data);
      const shopList = Array.isArray(shopsRes.data) ? shopsRes.data : [];
      const pendingList = Array.isArray(pendingRes.data) ? pendingRes.data : [];
      setShops(shopList);
      setPendingShops(pendingList);
      if (shopList.length > 0 && !orderForm.shop_id) {
        setOrderForm((prev) => ({ ...prev, shop_id: String(shopList[0].id) }));
      }

      const nextInputs = {};
      shopList.forEach((s) => {
        nextInputs[s.id] = s.card_code || '';
      });
      pendingList.forEach((s) => {
        nextInputs[s.id] = s.card_code || '';
      });
      setSlotInputs(nextInputs);

      const slotList = Array.isArray(slotsRes.data) ? slotsRes.data : [];
      setSlots(slotList);

      const empList = Array.isArray(empRes.data) ? empRes.data : [];
      setEmployees(empList);
      if (empList.length > 0 && !payoutSalesmanId) {
        setPayoutSalesmanId(String(empList[0].user || empList[0].id));
      }

      setRoles(Array.isArray(rolesRes.data) ? rolesRes.data : []);
      setRequests(Array.isArray(reqRes.data) ? reqRes.data : []);
      setAuditLogs(Array.isArray(auditRes.data) ? auditRes.data : []);

      await loadFinance();

      const prefix = normalizePrefix(batchForm.prefix);
      let maxNum = 0;
      for (const s of slotList) {
        const n = parseSlotNumber(s.code, prefix);
        if (n !== null && n > maxNum) maxNum = n;
      }
      const nextStart = maxNum + 1;
      const count = Math.max(1, Math.min(250, Number(batchForm.addCount) || 10));
      setBatchForm((prev) => ({ ...prev, start: nextStart, end: nextStart + count - 1 }));
    } catch (err) {
      if (err?.response?.status === 401 || err?.response?.status === 403) {
        localStorage.clear();
        sessionStorage.clear();
        navigate('/login', { replace: true });
        return;
      }
      setErrorMsg(err?.response?.data?.detail || 'Admin data load nahi ho paya.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const canDeleteShops = Boolean(me?.is_super_admin || me?.permissions?.can_delete_shops);
  const canSettlePayouts = Boolean(me?.is_super_admin || me?.permissions?.can_settle_payouts);
  const canIssueRefunds = Boolean(me?.is_super_admin || me?.permissions?.can_issue_refunds);
  const canExportCsv = Boolean(me?.is_super_admin || me?.permissions?.can_export_csv);

  const handleAssignRole = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      await api.post(resolvePath('/admin/roles/'), roleForm, { headers: getAuthHeaders() });
      setStatusMsg(`Role assigned to ${roleForm.username}.`);
      setRoleForm((prev) => ({ ...prev, username: '' }));
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Role assign nahi ho paya.');
    }
  };

  const handleToggleRoleActive = async (assignment) => {
    try {
      await api.patch(
        resolvePath(`/admin/roles/${assignment.id}/`),
        { is_active: !assignment.is_active },
        { headers: getAuthHeaders() }
      );
      setStatusMsg(`Updated ${assignment.username} access.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Role update nahi ho paya.');
    }
  };

  const handleRevokeRole = async (assignmentId) => {
    try {
      await api.delete(resolvePath(`/admin/roles/${assignmentId}/`), {
        headers: getAuthHeaders(),
      });
      setStatusMsg('Role revoked.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Role revoke nahi ho paya.');
    }
  };

  const handleSaveProduct = async (e) => {
    e.preventDefault();
    try {
      await api.post(resolvePath('/admin/products/'), productForm, {
        headers: getAuthHeaders(),
      });
      setStatusMsg('Product saved.');
      await loadFinance();
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Product save nahi ho paya.');
    }
  };

  const handleDownloadCsv = async (exportType) => {
    setErrorMsg('');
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
      setErrorMsg(err?.response?.data?.detail || `CSV export (${exportType}) fail ho gaya.`);
    }
  };

  const replaceShopInState = (updatedShop) => {
    setShops((prev) => prev.map((item) => (item.id === updatedShop.id ? updatedShop : item)));
    setPendingShops((prev) => prev.filter((item) => item.id !== updatedShop.id));
    setSlotInputs((prev) => ({
      ...prev,
      [updatedShop.id]: updatedShop.card_code || prev[updatedShop.id] || '',
    }));
  };

  const handleReassignSlot = async (shopId) => {
    const code = (slotInputs[shopId] || '').trim().toLowerCase();
    if (!code) return setErrorMsg('Slot code daalo (jaise pt-001).');
    setBusyId(shopId);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await api.post(
        resolvePath(`/admin/shops/${shopId}/approve/`),
        { card_code: code },
        { headers: getAuthHeaders() }
      );
      replaceShopInState(res.data);
      setStatusMsg(`Slot ${code} assigned to ${res.data.name || 'shop'}.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Slot assign nahi ho paya.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSwitchPlan = async (shopId) => {
    setBusyId(shopId);
    try {
      const res = await api.post(
        resolvePath(`/admin/shops/${shopId}/switch-plan/`),
        {},
        { headers: getAuthHeaders() }
      );
      replaceShopInState(res.data);
      setStatusMsg(`Plan updated to ${res.data.plan_tier}.`);
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Plan switch nahi ho paya.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleLock = async (shopId) => {
    setBusyId(shopId);
    try {
      const res = await api.post(
        resolvePath(`/admin/shops/${shopId}/toggle-review-lock/`),
        {},
        { headers: getAuthHeaders() }
      );
      replaceShopInState(res.data);
      setStatusMsg(res.data.review_url_locked ? 'Review URL locked.' : 'Review URL unlocked.');
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Lock toggle nahi ho paya.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleShopActive = async (shopId) => {
    setBusyId(shopId);
    try {
      const res = await api.post(
        resolvePath(`/admin/shops/${shopId}/toggle-active/`),
        {},
        { headers: getAuthHeaders() }
      );
      replaceShopInState(res.data);
      setStatusMsg(`Shop status set to ${res.data.status}.`);
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Status update nahi ho paya.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteShop = async (shop) => {
    if (!window.confirm(`Delete "${shop.name}" aur uska owner account?`)) return;
    setBusyId(shop.id);
    try {
      await api.delete(resolvePath(`/admin/shops/${shop.id}/?delete_owner=true`), {
        headers: getAuthHeaders(),
      });
      if (selectedQrShop?.id === shop.id) setSelectedQrShop(null);
      setStatusMsg(`"${shop.name}" deleted.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Shop delete nahi ho paya.');
    } finally {
      setBusyId(null);
    }
  };

  const handleEmployeeAction = async (profileId, actionName) => {
    setBusyId(`emp-${profileId}`);
    try {
      const res = await api.post(
        resolvePath(`/admin/employees/${profileId}/${actionName}/`),
        {},
        { headers: getAuthHeaders() }
      );
      setEmployees((prev) => prev.map((e) => (e.id === profileId ? res.data : e)));
      setStatusMsg(`Employee ${res.data.username}: ${res.data.approval_status}.`);
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Employee action failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRequestDecision = async (reqId, decision) => {
    setBusyId(`req-${reqId}`);
    try {
      const res = await api.post(
        resolvePath(`/admin/requests/${reqId}/${decision}/`),
        {},
        { headers: getAuthHeaders() }
      );
      setRequests((prev) => prev.map((r) => (r.id === reqId ? res.data : r)));
      setStatusMsg(`Request #${reqId} ${res.data.status}.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Request review failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateOrder = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      await api.post(
        resolvePath('/admin/orders/'),
        {
          shop_id: Number(orderForm.shop_id),
          plan_code: orderForm.plan_code,
          gross_amount: orderForm.gross_amount,
          discount_amount: orderForm.discount_amount || '0',
          initial_paid_amount: orderForm.initial_paid_amount || '0',
          payment_method: orderForm.payment_method,
          reference_no: orderForm.reference_no.trim(),
          due_date: orderForm.due_date || null,
        },
        { headers: getAuthHeaders() }
      );
      setStatusMsg('Sales order created.');
      setOrderForm((prev) => ({ ...prev, reference_no: '', initial_paid_amount: '0' }));
      await loadFinance();
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Order create nahi ho paya.');
    }
  };

  const handleRecordPayment = async (e) => {
    e.preventDefault();
    if (!paymentDrawerOrder) return;
    setErrorMsg('');
    try {
      const res = await api.post(
        resolvePath(`/admin/orders/${paymentDrawerOrder.id}/payments/`),
        paymentForm,
        { headers: getAuthHeaders() }
      );
      setOrders((prev) => prev.map((o) => (o.id === res.data.id ? res.data : o)));
      setPaymentDrawerOrder(null);
      setStatusMsg(`Payment recorded on Order #${res.data.id}.`);
      await loadFinance();
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Payment record nahi ho paya.');
    }
  };

  const handleRefundOrder = async (e) => {
    e.preventDefault();
    if (!refundDrawerOrder) return;
    setErrorMsg('');
    try {
      const res = await api.post(
        resolvePath(`/admin/orders/${refundDrawerOrder.id}/refund/`),
        refundForm,
        { headers: getAuthHeaders() }
      );
      setOrders((prev) => prev.map((o) => (o.id === res.data.id ? res.data : o)));
      setRefundDrawerOrder(null);
      setRefundForm({ amount: '', reason: '' });
      setStatusMsg(`Refund issued on Order #${res.data.id}.`);
      await loadFinance();
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Refund issue nahi ho paya.');
    }
  };

  const handleToggleOrderHold = async (orderId) => {
    setErrorMsg('');
    try {
      const res = await api.post(
        resolvePath(`/admin/orders/${orderId}/toggle-hold/`),
        {},
        { headers: getAuthHeaders() }
      );
      setOrders((prev) => prev.map((o) => (o.id === res.data.id ? res.data : o)));
      setStatusMsg(res.data.payment_hold ? 'Order & shop put on hold.' : 'Order hold released.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Hold toggle nahi ho paya.');
    }
  };

  const handleCreateExpense = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      await api.post(resolvePath('/admin/expenses/'), expenseForm, { headers: getAuthHeaders() });
      setExpenseForm((prev) => ({ ...prev, amount: '', vendor: '', reference_no: '', notes: '' }));
      setStatusMsg('Expense logged.');
      await loadFinance();
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Expense save nahi ho paya.');
    }
  };

  const handleCreateBatchCost = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      await api.post(
        resolvePath('/admin/batch-costs/'),
        {
          ...batchCostForm,
          prefix: normalizePrefix(batchCostForm.prefix),
          start_num: Number(batchCostForm.start_num) || 1,
          end_num: Number(batchCostForm.end_num) || 1,
        },
        { headers: getAuthHeaders() }
      );
      setStatusMsg('Batch COGS recorded.');
      await loadFinance();
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Batch COGS save nahi ho paya.');
    }
  };

  const handleSaveInventory = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      await api.post(resolvePath('/admin/inventory/'), inventoryForm, {
        headers: getAuthHeaders(),
      });
      setStatusMsg('Inventory item saved.');
      await loadFinance();
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Inventory save nahi ho paya.');
    }
  };

  const handleAdjustInventory = async (itemId, delta) => {
    setErrorMsg('');
    try {
      const res = await api.post(
        resolvePath(`/admin/inventory/${itemId}/adjust/`),
        { delta },
        { headers: getAuthHeaders() }
      );
      setInventory((prev) => prev.map((it) => (it.id === res.data.id ? res.data : it)));
      setStatusMsg(`Stock updated: ${res.data.sku} (${res.data.qty_on_hand} ${res.data.unit}).`);
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Stock adjust nahi ho paya.');
    }
  };

  const handleGeneratePayout = async (e) => {
    e.preventDefault();
    if (!payoutSalesmanId) return;
    setErrorMsg('');
    try {
      await api.post(
        resolvePath('/admin/payouts/'),
        {
          salesman_id: Number(payoutSalesmanId),
          period_start: dailyDate,
          period_end: dailyDate,
        },
        { headers: getAuthHeaders() }
      );
      setStatusMsg('Payout ledger entry generated.');
      await loadFinance();
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Payout generate nahi ho paya.');
    }
  };

  const handleSettlePayout = async (e) => {
    e.preventDefault();
    if (!settleDrawerPayout) return;
    setErrorMsg('');
    try {
      const res = await api.post(
        resolvePath(`/admin/payouts/${settleDrawerPayout.id}/settle/`),
        settleForm,
        { headers: getAuthHeaders() }
      );
      setPayouts((prev) => prev.map((p) => (p.id === res.data.id ? res.data : p)));
      setSettleDrawerPayout(null);
      setSettleForm({ amount: '', payment_method: 'UPI', utr_ref: '', notes: '' });
      setStatusMsg(`Payout #${res.data.id} settled (${res.data.status}).`);
      await loadFinance();
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Payout settle nahi ho paya.');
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
    const payload = {
      prefix,
      start,
      end,
      pad: Number(batchForm.pad) || 3,
      city: batchForm.city.trim() || 'Pune',
      plan_tier: batchForm.plan_tier,
    };

    const postBatch = () =>
      api.post(resolvePath('/admin/slots/batch/'), payload, {
        headers: getAuthHeaders(),
        timeout: 60000,
      });

    try {
      let res;
      try {
        res = await postBatch();
      } catch (firstErr) {
        const firstCode = firstErr?.response?.status;
        if (!firstErr?.response || firstCode === 502 || firstCode === 503 || firstCode === 504) {
          await new Promise((r) => setTimeout(r, 2500));
          res = await postBatch();
        } else {
          throw firstErr;
        }
      }
      setPdfRange({ start, end });
      setStatusMsg(
        `Batch ready: ${res.data.created_count} created, ${res.data.skipped_count} skipped.`
      );
      await loadAll();
    } catch (err) {
      const code = err?.response?.status;
      if (code === 401) {
        localStorage.clear();
        sessionStorage.clear();
        navigate('/login', { replace: true });
        return;
      }
      setErrorMsg(
        err?.response?.data?.detail || `Batch slots create nahi ho paye (HTTP ${code || 'network'}).`
      );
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

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://parms-smarttap.vercel.app';
  const apiBase = (api?.defaults?.baseURL || 'http://127.0.0.1:8000/api').replace(/\/$/, '');

  const rangedSlots = useMemo(() => {
    const prefix = normalizePrefix(batchForm.prefix);
    const minN = Math.min(Number(pdfRange.start) || 1, Number(pdfRange.end) || 1);
    const maxN = Math.max(Number(pdfRange.start) || 1, Number(pdfRange.end) || 1);
    return slots.filter((slot) => {
      if (
        onlyUnclaimedPrint &&
        (slot.is_claimed || (slot.is_assigned && slot.status === 'active'))
      ) {
        return false;
      }
      const num = parseSlotNumber(slot.code, prefix);
      return num !== null && num >= minN && num <= maxN;
    });
  }, [slots, batchForm.prefix, pdfRange.start, pdfRange.end, onlyUnclaimedPrint]);

  const handleExportRangePdf = () => {
    if (rangedSlots.length === 0) {
      return setErrorMsg(`Range ${pdfRange.start}-${pdfRange.end} mein koi slot nahi mila.`);
    }
    const prefix = normalizePrefix(batchForm.prefix);
    const pad = Number(batchForm.pad) || 3;
    const title = `Parms SmartTap QRs (${prefix}${String(pdfRange.start).padStart(pad, '0')} to ${prefix}${String(pdfRange.end).padStart(pad, '0')})`;
    const cardsHtml = rangedSlots
      .map((slot) => {
        const hubUrl = slot.hub_url || `${origin}/s/${slot.code}`;
        const reviewQrUrl = slot.review_qr_url || `${apiBase}/hub/${slot.code}/review/`;
        const hubQrImg = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=8&data=${encodeURIComponent(hubUrl)}`;
        const reviewQrImg = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=8&data=${encodeURIComponent(reviewQrUrl)}`;
        return `<div class="card"><div class="head"><strong>${escapeHtml(String(slot.code).toUpperCase())}</strong><span>${escapeHtml(slot.is_claimed ? slot.shop_name : 'Unclaimed Stand')}</span></div><div class="qrs"><div class="qr"><img src="${hubQrImg}" alt="Social QR" /><div>Social / Hub QR</div></div><div class="qr"><img src="${reviewQrImg}" alt="Google Review QR" /><div>Google Review QR</div></div></div></div>`;
      })
      .join('');
    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) return setErrorMsg('Popup block hua hai.');
    win.document.write(
      `<!doctype html><html><head><meta charset="utf-8" /><title>${escapeHtml(title)}</title><style>body{font-family:Arial,sans-serif;margin:18px;color:#0f172a}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.card{border:1px solid #cbd5e1;border-radius:10px;padding:10px;break-inside:avoid}.head{display:flex;justify-content:space-between;font-size:12px;margin-bottom:8px;border-bottom:1px solid #e2e8f0;padding-bottom:4px}.qrs{display:grid;grid-template-columns:1fr 1fr;gap:8px;text-align:center}.qr{border:1px solid #e2e8f0;border-radius:8px;padding:6px;font-size:10px;font-weight:700}.qr img{width:112px;height:112px;object-fit:contain;display:block;margin:0 auto 4px}</style></head><body><h1>${escapeHtml(title)} (${rangedSlots.length} slots)</h1><div class="grid">${cardsHtml}</div><script>window.onload=function(){setTimeout(function(){window.print()},450)}</script></body></html>`
    );
    win.document.close();
  };

  const filteredOrders = useMemo(
    () => (financeFilter === 'ALL' ? orders : orders.filter((o) => o.payment_status === financeFilter)),
    [orders, financeFilter]
  );
  const lowStockCount = useMemo(() => inventory.filter((i) => i.is_low_stock).length, [inventory]);
  const pendingEmployeesCount = employees.filter((e) => e.approval_status === 'pending').length;
  const pendingRequestsCount = requests.filter((r) => r.status === 'pending').length;
  const pendingPayoutsCount = payouts.filter((p) => p.status !== 'PAID').length;
  const maxSeriesVal = useMemo(
    () =>
      Math.max(
        ...(financeSummary.series || []).map((d) => Math.max(d.revenue || 0, d.expense || 0)),
        1
      ),
    [financeSummary.series]
  );

  return (
    <div className="min-h-screen bg-[#070D17] text-slate-100 px-4 py-6 print:bg-white print:text-black print:p-2">
      <div className="mx-auto max-w-4xl space-y-5 print:hidden">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
              <ShieldCheck className="h-4 w-4" /> Parms Group Admin · {me?.admin_role || 'ADMIN'}
            </div>
            <h1 className="text-2xl font-extrabold text-white leading-tight">
              Parms Admin — Directory & Lock Controls
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              Shops: {shops.length} · Pending: {pendingShops.length} · Slots: {slots.length} (x2 QRs ={' '}
              {slots.length * 2}) · Low Stock: {lowStockCount} · Payout Due: {pendingPayoutsCount}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowPrintGrid((p) => !p)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-[#0E1726] px-3 py-2 text-xs font-semibold text-slate-200"
            >
              <QrCode className="h-4 w-4 text-emerald-300" /> {showPrintGrid ? 'Hide Grid' : 'QR Grid'}
            </button>
            <button
              type="button"
              onClick={handleExportRangePdf}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-200"
            >
              <FileDown className="h-4 w-4 text-emerald-300" /> Range PDF
            </button>
            <button
              type="button"
              onClick={loadAll}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-[#0E1726] px-3 py-2 text-xs font-semibold text-white"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs font-semibold text-rose-200"
            >
              <LogOut className="h-4 w-4" /> Logout
            </button>
          </div>
        </header>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-9 gap-1.5 rounded-2xl border border-slate-800 bg-[#0E1726] p-1.5 text-xs">
          {[
            { id: 'shops', label: `Shops (${shops.length})` },
            { id: 'approvals', label: `Req (${pendingRequestsCount})` },
            { id: 'employees', label: `Staff (${pendingEmployeesCount})` },
            { id: 'access', label: `Access (${roles.length})` },
            { id: 'finance', label: 'Finance' },
            { id: 'payouts', label: `Payouts (${pendingPayoutsCount})` },
            {
              id: 'receivables',
              label: `Due (${orders.filter((o) => o.payment_status !== 'PAID').length})`,
            },
            { id: 'expenses', label: `Stock (${lowStockCount})` },
            { id: 'audit', label: 'Audit' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-xl py-2 font-semibold transition ${
                activeTab === tab.id
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-300 hover:bg-slate-800/70'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-950/50 px-4 py-2.5 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}
        {statusMsg && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/50 px-4 py-2.5 text-xs text-emerald-200">
            {statusMsg}
          </div>
        )}

        {activeTab === 'shops' && (
          <>
            <form
              onSubmit={handleCreateBatch}
              className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                  <Layers className="h-4 w-4 text-emerald-400" /> Batch Generate Dummy Slots
                </h2>
                <span className="text-[11px] text-slate-400">
                  {normalizePrefix(batchForm.prefix)}
                  {String(batchForm.start).padStart(Number(batchForm.pad) || 3, '0')} →{' '}
                  {normalizePrefix(batchForm.prefix)}
                  {String(batchForm.end).padStart(Number(batchForm.pad) || 3, '0')}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <label className="space-y-1 text-xs">
                  <span className="text-slate-400">Prefix</span>
                  <input
                    type="text"
                    value={batchForm.prefix}
                    onChange={(e) => syncNextRangeFromCount(e.target.value, batchForm.addCount)}
                    className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="text-slate-400">Add Count</span>
                  <input
                    type="number"
                    min={1}
                    max={250}
                    value={batchForm.addCount}
                    onChange={(e) => syncNextRangeFromCount(batchForm.prefix, e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="text-slate-400">Start</span>
                  <input
                    type="number"
                    min={1}
                    value={batchForm.start}
                    onChange={(e) =>
                      setBatchForm({ ...batchForm, start: Number(e.target.value) || 1 })
                    }
                    className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="text-slate-400">End</span>
                  <input
                    type="number"
                    min={1}
                    value={batchForm.end}
                    onChange={(e) =>
                      setBatchForm({ ...batchForm, end: Number(e.target.value) || 1 })
                    }
                    className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1 border-t border-slate-800/80">
                <label className="space-y-1 text-xs">
                  <span className="text-slate-400">PDF Start</span>
                  <input
                    type="number"
                    min={1}
                    value={pdfRange.start}
                    onChange={(e) =>
                      setPdfRange((p) => ({ ...p, start: Number(e.target.value) || 1 }))
                    }
                    className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="text-slate-400">PDF End</span>
                  <input
                    type="number"
                    min={1}
                    value={pdfRange.end}
                    onChange={(e) =>
                      setPdfRange((p) => ({ ...p, end: Number(e.target.value) || 1 }))
                    }
                    className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="text-slate-400">City</span>
                  <input
                    type="text"
                    value={batchForm.city}
                    onChange={(e) => setBatchForm({ ...batchForm, city: e.target.value })}
                    className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                  />
                </label>
                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={handleExportRangePdf}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 py-2 text-xs font-semibold text-emerald-200"
                  >
                    <Printer className="h-3.5 w-3.5" /> PDF ({rangedSlots.length})
                  </button>
                </div>
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={onlyUnclaimedPrint}
                  onChange={(e) => setOnlyUnclaimedPrint(e.target.checked)}
                  className="h-3.5 w-3.5 accent-emerald-400"
                />
                PDF/grid mein sirf unclaimed/dummy slots dikhao
              </label>
              <button
                type="submit"
                disabled={batchBusy}
                className="w-full rounded-xl bg-emerald-500 py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
              >
                {batchBusy
                  ? 'Generating Batch...'
                  : `Generate ${batchForm.addCount} Slots Batch (2 QRs/Slot)`}
              </button>
            </form>

            {pendingShops.length > 0 && (
              <div className="rounded-2xl border border-amber-500/40 bg-[#0E1726] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-amber-300">
                    Pending / Unassigned Owners ({pendingShops.length})
                  </h2>
                  <span className="text-[11px] text-slate-400">
                    Slot assign karte hi /app live hoga
                  </span>
                </div>
                <div className="space-y-2.5">
                  {pendingShops.map((shop) => (
                    <div
                      key={shop.id}
                      className="rounded-xl border border-slate-800 bg-[#070D17] p-3 flex flex-wrap items-center justify-between gap-2.5"
                    >
                      <div className="text-xs space-y-0.5">
                        <div className="font-bold text-white">
                          {shop.name || 'Unnamed Shop'}{' '}
                          <span className="text-[11px] font-normal text-slate-400">
                            ({shop.username || '—'} · {shop.city || 'Pune'})
                          </span>
                        </div>
                        <div className="text-slate-400">
                          {shop.account_email || 'No email'} · Status: {shop.status || 'pending'}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={slotInputs[shop.id] ?? ''}
                          onChange={(e) =>
                            setSlotInputs((prev) => ({ ...prev, [shop.id]: e.target.value }))
                          }
                          placeholder="pt-151"
                          className="w-24 rounded-xl border border-slate-700 bg-[#0E1726] px-2.5 py-1.5 text-xs text-white"
                        />
                        <button
                          type="button"
                          disabled={busyId === shop.id}
                          onClick={() => handleReassignSlot(shop.id)}
                          className="rounded-xl bg-amber-400 px-3 py-1.5 text-xs font-bold text-slate-950"
                        >
                          Assign Slot
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {selectedQrShop && (
              <div className="rounded-2xl border border-emerald-500/40 bg-[#0E1726] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-white">
                      QR Kit — {selectedQrShop.name} ({selectedQrShop.card_code})
                    </h3>
                    <p className="text-xs text-slate-400">
                      Owner: {selectedQrShop.username || '—'} ·{' '}
                      {selectedQrShop.account_email || 'No email set'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedQrShop(null)}
                    className="rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-300"
                  >
                    Close
                  </button>
                </div>
                <DualQRCard
                  shopName={selectedQrShop.name || 'Parms Merchant'}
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
            )}

            {loading ? (
              <div className="rounded-2xl border border-slate-800 bg-[#0E1726] p-6 text-center text-sm text-slate-400">
                Loading shops...
              </div>
            ) : shops.length === 0 ? (
              <div className="rounded-2xl border border-slate-800 bg-[#0E1726] p-6 text-center text-xs text-slate-400">
                Abhi koi active claimed shop nahi hai.
              </div>
            ) : (
              <div className="space-y-3.5">
                {shops.map((shop) => {
                  const hubViews = Number(shop.hub_views_count ?? shop.hub_views ?? 0);
                  const reviewClicks = Number(shop.review_clicks_count ?? shop.review_clicks ?? 0);
                  const isBusy = busyId === shop.id;
                  return (
                    <div
                      key={shop.id}
                      className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-bold text-white mr-1">
                          {shop.name || 'Unnamed Shop'}
                        </h2>
                        <span className="rounded-md bg-emerald-500/15 border border-emerald-500/35 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                          {shop.status || 'pending'}
                        </span>
                        <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200">
                          Hub: {hubViews}
                        </span>
                        <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[11px] text-[#F2D16B]">
                          Reviews: {reviewClicks}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400">
                        {shop.business_category || 'other'} · {shop.city || 'Pune'} · Plan:{' '}
                        {shop.plan_tier || 'starter'} · Slot:{' '}
                        <span className="text-slate-200 font-medium">
                          {shop.card_code || 'unassigned'}
                        </span>
                      </p>
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800/90 bg-[#070D17] px-3 py-2 text-xs">
                        <div className="text-slate-300 break-all">
                          <span className="text-slate-500">User:</span>{' '}
                          <span className="font-semibold text-white">{shop.username || '—'}</span>
                          <span className="mx-2 text-slate-600">·</span>
                          <span className="text-slate-500">Email:</span>{' '}
                          {shop.account_email ? (
                            <span className="font-medium text-emerald-300">
                              {shop.account_email}
                            </span>
                          ) : (
                            <span className="font-medium text-amber-300">No email set</span>
                          )}
                        </div>
                        {shop.account_email && (
                          <button
                            type="button"
                            onClick={() => handleCopyEmail(shop.account_email, shop.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#121E30] px-2 py-1 text-[11px] text-slate-200"
                          >
                            {copiedId === shop.id ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-400" /> Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" /> Copy
                              </>
                            )}
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={slotInputs[shop.id] ?? ''}
                          onChange={(e) =>
                            setSlotInputs((prev) => ({ ...prev, [shop.id]: e.target.value }))
                          }
                          placeholder="pt-001"
                          className="w-28 rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-xs text-white"
                        />
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleReassignSlot(shop.id)}
                          className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950"
                        >
                          Re-assign Slot
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleSwitchPlan(shop.id)}
                          className="rounded-xl border border-slate-700 bg-[#121E30] px-3 py-2 text-xs font-semibold text-white"
                        >
                          Switch Plan
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleToggleLock(shop.id)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-[#121E30] px-3 py-2 text-xs font-semibold text-white"
                        >
                          {shop.review_url_locked ? (
                            <>
                              <Unlock className="h-3.5 w-3.5 text-amber-300" /> Unlock Review URL
                            </>
                          ) : (
                            <>
                              <Lock className="h-3.5 w-3.5 text-slate-300" /> Lock Review URL
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedQrShop(shop)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-[#121E30] px-3 py-2 text-xs font-semibold text-white"
                        >
                          <QrCode className="h-3.5 w-3.5 text-emerald-300" /> Get QRs
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleToggleShopActive(shop.id)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-950/30 px-3 py-2 text-xs font-semibold text-amber-200"
                        >
                          <Power className="h-3.5 w-3.5" />
                          {shop.status === 'active' ? 'Suspend' : 'Activate'}
                        </button>
                        {canDeleteShops && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDeleteShop(shop)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs font-semibold text-rose-200"
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Delete
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {activeTab === 'access' && (
          <div className="space-y-4">
            {me?.is_super_admin ? (
              <form
                onSubmit={handleAssignRole}
                className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-3 text-xs"
              >
                <h2 className="text-sm font-bold text-white">
                  Owner Role Assignment (Partner / Father)
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    required
                    value={roleForm.username}
                    onChange={(e) => setRoleForm({ ...roleForm, username: e.target.value })}
                    placeholder="Existing Django username"
                    className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                  />
                  <select
                    value={roleForm.role}
                    onChange={(e) => setRoleForm({ ...roleForm, role: e.target.value })}
                    className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                  >
                    <option value="FINANCE_ADMIN">FINANCE_ADMIN (Father / Finance)</option>
                    <option value="CO_ADMIN">CO_ADMIN (Business Partner)</option>
                    <option value="SUPER_ADMIN">SUPER_ADMIN (Owner)</option>
                    <option value="SALES_STAFF">SALES_STAFF</option>
                  </select>
                </div>
                <div className="flex flex-wrap gap-3 text-slate-300">
                  {[
                    ['can_view_finance', 'View Finance'],
                    ['can_manage_expenses', 'Manage Expenses'],
                    ['can_export_csv', 'Export CSV'],
                    ['can_settle_payouts', 'Settle Payouts'],
                    ['can_issue_refunds', 'Issue Refunds'],
                    ['can_delete_shops', 'Delete Shops'],
                  ].map(([k, lbl]) => (
                    <label key={k} className="inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={roleForm[k]}
                        onChange={(e) => setRoleForm({ ...roleForm, [k]: e.target.checked })}
                      />
                      {lbl}
                    </label>
                  ))}
                </div>
                <button
                  type="submit"
                  className="rounded-xl bg-emerald-500 px-4 py-2 font-bold text-slate-950"
                >
                  Save Role
                </button>
              </form>
            ) : (
              <div className="rounded-2xl border border-amber-500/40 bg-amber-950/30 p-4 text-xs text-amber-200">
                Sirf Owner (SUPER_ADMIN) roles assign ya revoke kar sakta hai.
              </div>
            )}

            <div className="space-y-2.5 text-xs">
              {roles.map((r) => (
                <div
                  key={r.id}
                  className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-bold text-white">
                      {r.username}{' '}
                      <span className="ml-2 rounded bg-slate-800 px-2 py-0.5 text-[10px] text-emerald-300">
                        {r.role}
                      </span>
                    </div>
                    <div className="text-slate-400">
                      Active: {r.is_active ? 'Yes' : 'Frozen'} · Payouts:{' '}
                      {r.can_settle_payouts ? 'Yes' : 'No'} · Delete:{' '}
                      {r.can_delete_shops ? 'Yes' : 'No'}
                    </div>
                  </div>
                  {me?.is_super_admin && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggleRoleActive(r)}
                        className="rounded-xl border border-slate-700 bg-[#121E30] px-3 py-1.5 text-white"
                      >
                        {r.is_active ? 'Freeze' : 'Unfreeze'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRevokeRole(r.id)}
                        className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 py-1.5 text-rose-200"
                      >
                        Revoke
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'finance' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-800 bg-[#0E1726] p-3 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'today', label: 'Today' },
                  { id: 'week', label: 'This Week' },
                  { id: 'month', label: 'This Month' },
                  { id: 'custom', label: 'Custom' },
                ].map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setFinancePeriod(p.id);
                      loadFinance(p.id, financeBasis, financeCity, dailyDate);
                    }}
                    className={`rounded-lg px-2.5 py-1.5 font-semibold ${
                      financePeriod === p.id
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-[#070D17] text-slate-300'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
                {financePeriod === 'custom' && (
                  <>
                    <input
                      type="date"
                      value={customRange.start}
                      onChange={(e) => setCustomRange((r) => ({ ...r, start: e.target.value }))}
                      className="rounded-lg border border-slate-700 bg-[#070D17] px-2 py-1 text-white"
                    />
                    <input
                      type="date"
                      value={customRange.end}
                      onChange={(e) => setCustomRange((r) => ({ ...r, end: e.target.value }))}
                      className="rounded-lg border border-slate-700 bg-[#070D17] px-2 py-1 text-white"
                    />
                  </>
                )}
                <input
                  type="text"
                  value={financeCity}
                  onChange={(e) => setFinanceCity(e.target.value)}
                  className="w-24 rounded-lg border border-slate-700 bg-[#070D17] px-2.5 py-1.5 text-white"
                />
                <button
                  type="button"
                  onClick={() =>
                    loadFinance(financePeriod, financeBasis, financeCity, dailyDate)
                  }
                  className="rounded-lg bg-emerald-500 px-3 py-1.5 font-bold text-slate-950"
                >
                  Apply
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {['cash', 'billed'].map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => {
                      setFinanceBasis(b);
                      loadFinance(financePeriod, b, financeCity, dailyDate);
                    }}
                    className={`rounded-lg px-2.5 py-1 font-semibold uppercase ${
                      financeBasis === b
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-[#070D17] text-slate-300'
                    }`}
                  >
                    {b}
                  </button>
                ))}
                {canExportCsv &&
                  ['orders', 'expenses', 'payouts', 'batch-profit'].map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => handleDownloadCsv(t)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#121E30] px-2.5 py-1 text-[11px] text-emerald-200"
                    >
                      <Download className="h-3 w-3" /> {t}
                    </button>
                  ))}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
              <div className="rounded-xl border border-slate-800 bg-[#0E1726] p-3">
                <div className="text-[11px] text-slate-400">Units</div>
                <div className="mt-1 text-lg font-extrabold text-white tabular-nums">
                  {financeSummary.units_sold}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#0E1726] p-3">
                <div className="text-[11px] text-slate-400">Gross</div>
                <div className="mt-1 text-lg font-extrabold text-white tabular-nums">
                  {formatInr(financeSummary.gross_revenue)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#0E1726] p-3">
                <div className="text-[11px] text-slate-400">Collected</div>
                <div className="mt-1 text-lg font-extrabold text-emerald-300 tabular-nums">
                  {formatInr(financeSummary.collected_cash)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#0E1726] p-3">
                <div className="text-[11px] text-slate-400">Refunds</div>
                <div className="mt-1 text-lg font-extrabold text-rose-300 tabular-nums">
                  {formatInr(financeSummary.refunded_amount)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#0E1726] p-3">
                <div className="text-[11px] text-slate-400">Expenses</div>
                <div className="mt-1 text-lg font-extrabold text-amber-300 tabular-nums">
                  {formatInr(financeSummary.total_expenses)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#0E1726] p-3">
                <div className="text-[11px] text-slate-400">Net Profit</div>
                <div className="mt-1 text-lg font-extrabold text-emerald-400 tabular-nums">
                  {formatInr(financeSummary.net_profit)}
                </div>
                <div className="text-[10px] text-slate-400">{financeSummary.margin_pct}%</div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="rounded-xl border border-slate-800 bg-[#0E1726] p-3">
                <div className="text-slate-400">This Week Profit (IST)</div>
                <div className="text-base font-bold text-emerald-300 tabular-nums">
                  {formatInr(financeSummary.comparison?.this_week_profit)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#0E1726] p-3">
                <div className="text-slate-400">This Month Profit (IST)</div>
                <div className="text-base font-bold text-emerald-400 tabular-nums">
                  {formatInr(financeSummary.comparison?.this_month_profit)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#0E1726] p-3">
                <div className="text-slate-400">Avg Daily Run-Rate</div>
                <div className="text-base font-bold text-white tabular-nums">
                  {formatInr(financeSummary.comparison?.avg_daily_run_rate)}
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-2.5 text-xs">
              <h2 className="font-bold text-white">Product Profit Matrix</h2>
              {(financeSummary.by_product || []).length === 0 ? (
                <div className="text-slate-400">
                  Line-item product sales abhi record nahi hue hain.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400">
                        <th className="py-2 pr-3">Product</th>
                        <th className="py-2 pr-3">Units</th>
                        <th className="py-2 pr-3">Revenue</th>
                        <th className="py-2 pr-3">COGS</th>
                        <th className="py-2 pr-3">Profit</th>
                        <th className="py-2">Margin %</th>
                      </tr>
                    </thead>
                    <tbody>
                      {financeSummary.by_product.map((row) => (
                        <tr key={row.sku} className="border-b border-slate-800/60 tabular-nums">
                          <td className="py-2 pr-3 font-semibold text-white">
                            {row.name} ({row.sku})
                          </td>
                          <td className="py-2 pr-3">{row.units}</td>
                          <td className="py-2 pr-3">{formatInr(row.revenue)}</td>
                          <td className="py-2 pr-3 text-amber-300">{formatInr(row.cogs)}</td>
                          <td className="py-2 pr-3 text-emerald-300 font-semibold">
                            {formatInr(row.profit)}
                          </td>
                          <td className="py-2">{row.margin_pct}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-white">7-Day Cash vs Expenses</h2>
                <span className="text-[11px] text-slate-400">IST</span>
              </div>
              <div className="flex h-28 items-end justify-between gap-2 pt-2">
                {(financeSummary.series || []).map((d) => (
                  <div key={d.date} className="flex flex-1 flex-col items-center gap-1">
                    <div className="flex h-20 w-full items-end justify-center gap-1">
                      <div
                        style={{ height: `${Math.max(6, (d.revenue / maxSeriesVal) * 100)}%` }}
                        className="w-2.5 rounded-t bg-emerald-400"
                      />
                      <div
                        style={{ height: `${Math.max(6, (d.expense / maxSeriesVal) * 100)}%` }}
                        className="w-2.5 rounded-t bg-amber-400"
                      />
                    </div>
                    <span className="text-[10px] text-slate-400">{d.label}</span>
                  </div>
                ))}
              </div>
            </div>

            <form
              onSubmit={handleSaveProduct}
              className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-3 text-xs"
            >
              <h2 className="font-bold text-white">Add / Update Product Item</h2>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                <input
                  type="text"
                  value={productForm.sku}
                  onChange={(e) => setProductForm({ ...productForm, sku: e.target.value })}
                  placeholder="SKU"
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                  required
                />
                <input
                  type="text"
                  value={productForm.name}
                  onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                  placeholder="Name"
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                  required
                />
                <select
                  value={productForm.kind}
                  onChange={(e) => setProductForm({ ...productForm, kind: e.target.value })}
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                >
                  <option value="STAND">STAND</option>
                  <option value="CARD">CARD</option>
                  <option value="QR_KIT">QR_KIT</option>
                  <option value="RENEWAL">RENEWAL</option>
                </select>
                <input
                  type="number"
                  step="0.01"
                  value={productForm.default_price_inr}
                  onChange={(e) =>
                    setProductForm({ ...productForm, default_price_inr: e.target.value })
                  }
                  placeholder="Price INR"
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                />
                <input
                  type="number"
                  step="0.01"
                  value={productForm.default_unit_cost_inr}
                  onChange={(e) =>
                    setProductForm({ ...productForm, default_unit_cost_inr: e.target.value })
                  }
                  placeholder="Cost INR"
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                />
              </div>
              <button
                type="submit"
                className="rounded-xl bg-emerald-500 px-4 py-2 font-bold text-slate-950"
              >
                Save Product
              </button>
            </form>

            <form
              onSubmit={handleCreateOrder}
              className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-3"
            >
              <h2 className="text-sm font-bold text-white flex items-center gap-1.5">
                <Wallet className="h-4 w-4 text-emerald-400" /> Record New Sales Order
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <select
                  value={orderForm.shop_id}
                  onChange={(e) => setOrderForm({ ...orderForm, shop_id: e.target.value })}
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                  required
                >
                  <option value="">Select Shop</option>
                  {shops.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.card_code || 'no-slot'})
                    </option>
                  ))}
                </select>
                <select
                  value={orderForm.plan_code}
                  onChange={(e) => setOrderForm({ ...orderForm, plan_code: e.target.value })}
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                >
                  <option value="starter">Starter</option>
                  <option value="growth">Growth</option>
                  <option value="renewal">Renewal</option>
                </select>
                <input
                  type="number"
                  step="0.01"
                  value={orderForm.gross_amount}
                  onChange={(e) => setOrderForm({ ...orderForm, gross_amount: e.target.value })}
                  placeholder="Gross INR"
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                  required
                />
                <input
                  type="number"
                  step="0.01"
                  value={orderForm.initial_paid_amount}
                  onChange={(e) =>
                    setOrderForm({ ...orderForm, initial_paid_amount: e.target.value })
                  }
                  placeholder="Paid Now INR"
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                />
                <select
                  value={orderForm.payment_method}
                  onChange={(e) => setOrderForm({ ...orderForm, payment_method: e.target.value })}
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                >
                  <option value="UPI">UPI</option>
                  <option value="CASH">Cash</option>
                  <option value="BANK">Bank Transfer</option>
                  <option value="CARD">Card</option>
                </select>
                <input
                  type="text"
                  value={orderForm.reference_no}
                  onChange={(e) => setOrderForm({ ...orderForm, reference_no: e.target.value })}
                  placeholder="UTR / Txn Ref"
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                />
              </div>
              <button
                type="submit"
                className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950"
              >
                Create Order
              </button>
            </form>

            {products.length > 0 && (
              <div className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 text-xs flex flex-wrap gap-2">
                {products.map((p) => (
                  <span
                    key={p.id}
                    className="rounded-lg border border-slate-700 bg-[#070D17] px-2.5 py-1"
                  >
                    {p.sku}: {formatInr(p.default_price_inr)} (COGS{' '}
                    {formatInr(p.default_unit_cost_inr)})
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'payouts' && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-white">Salesman Daily Tracker</h2>
                <div className="flex items-center gap-2">
                  <input
                    type="date"
                    value={dailyDate}
                    onChange={(e) => setDailyDate(e.target.value)}
                    className="rounded-lg border border-slate-700 bg-[#070D17] px-2.5 py-1.5 text-white"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      loadFinance(financePeriod, financeBasis, financeCity, dailyDate)
                    }
                    className="rounded-lg bg-emerald-500 px-3 py-1.5 font-bold text-slate-950"
                  >
                    Load
                  </button>
                  {canExportCsv && (
                    <button
                      type="button"
                      onClick={() => handleDownloadCsv('payouts')}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#121E30] px-2.5 py-1.5 text-emerald-200"
                    >
                      <Download className="h-3 w-3" /> CSV
                    </button>
                  )}
                </div>
              </div>
              {dailySales.length === 0 ? (
                <div className="text-slate-400">
                  Selected date ke liye koi salesman order nahi hai.
                </div>
              ) : (
                dailySales.map((row) => (
                  <div
                    key={row.salesman_id}
                    className="rounded-xl border border-slate-800 bg-[#070D17] px-3.5 py-2.5 flex justify-between"
                  >
                    <div>
                      <strong className="text-white">{row.salesman_username}</strong> · Units:{' '}
                      {row.units_sold} · Gross: {formatInr(row.gross_sales)}
                    </div>
                    <div className="text-emerald-300 font-semibold">
                      Commission: {formatInr(row.earned_commission)}
                    </div>
                  </div>
                ))
              )}
              <form
                onSubmit={handleGeneratePayout}
                className="flex flex-wrap gap-2 pt-2 border-t border-slate-800"
              >
                <select
                  value={payoutSalesmanId}
                  onChange={(e) => setPayoutSalesmanId(e.target.value)}
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                >
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.user || emp.id}>
                      {emp.username} ({emp.city})
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="rounded-xl bg-emerald-500 px-4 py-2 font-bold text-slate-950"
                >
                  Generate Payout Entry
                </button>
              </form>
            </div>
            <div className="space-y-2.5 text-xs">
              {payouts.map((p) => (
                <div
                  key={p.id}
                  className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <div className="font-bold text-white">
                      Payout #{p.id} · {p.salesman_username}{' '}
                      <span className="ml-2 rounded bg-slate-800 px-2 py-0.5 text-[10px] text-emerald-300">
                        {p.status}
                      </span>
                    </div>
                    <div className="text-slate-400 tabular-nums">
                      {p.period_start} → {p.period_end} · Earned:{' '}
                      {formatInr(p.earned_commission)} · Paid: {formatInr(p.paid_amount)}
                      {p.utr_ref ? ` · UTR: ${p.utr_ref}` : ''}
                    </div>
                  </div>
                  {p.status !== 'PAID' && canSettlePayouts && (
                    <button
                      type="button"
                      onClick={() => {
                        setSettleDrawerPayout(p);
                        setSettleForm({
                          amount: String(
                            Math.max(0, Number(p.earned_commission) - Number(p.paid_amount))
                          ),
                          payment_method: 'UPI',
                          utr_ref: '',
                          notes: '',
                        });
                      }}
                      className="rounded-xl bg-emerald-500 px-3.5 py-2 font-bold text-slate-950"
                    >
                      Settle Payout
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'receivables' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap gap-2">
                {['ALL', 'UNPAID', 'PARTIAL', 'PAID', 'REFUNDED'].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setFinanceFilter(st)}
                    className={`rounded-xl px-3 py-1.5 font-semibold ${
                      financeFilter === st
                        ? 'bg-emerald-500 text-slate-950'
                        : 'border border-slate-700 bg-[#0E1726] text-slate-300'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
              {canExportCsv && (
                <button
                  type="button"
                  onClick={() => handleDownloadCsv('orders')}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-[#121E30] px-3 py-1.5 text-emerald-200"
                >
                  <Download className="h-3.5 w-3.5" /> Export Orders CSV
                </button>
              )}
            </div>
            {filteredOrders.length === 0 ? (
              <div className="rounded-2xl border border-slate-800 bg-[#0E1726] p-6 text-center text-xs text-slate-400">
                Is filter ke liye koi order nahi mila.
              </div>
            ) : (
              filteredOrders.map((o) => (
                <div
                  key={o.id}
                  className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <div className="font-bold text-white">
                      Order #{o.id} · {o.shop_name} ({o.slot_code || 'no-slot'})
                    </div>
                    <div className="flex items-center gap-2">
                      {o.payment_hold && (
                        <span className="rounded bg-rose-950 border border-rose-500/40 px-2 py-0.5 text-[10px] text-rose-200">
                          HOLD
                        </span>
                      )}
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-emerald-300">
                        {o.payment_status}
                      </span>
                    </div>
                  </div>
                  <div className="text-slate-300 tabular-nums">
                    Net: {formatInr(o.net_amount)} · Paid: {formatInr(o.paid_amount)} · Refunded:{' '}
                    {formatInr(o.refunded_amount)} · Due:{' '}
                    <span className="text-amber-300 font-semibold">
                      {formatInr(o.balance_due)}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {Number(o.balance_due) > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setPaymentDrawerOrder(o);
                          setPaymentForm({
                            amount: String(o.balance_due),
                            method: 'UPI',
                            reference_no: '',
                            notes: '',
                          });
                        }}
                        className="rounded-xl bg-emerald-500 px-3 py-1.5 font-bold text-slate-950"
                      >
                        Record Payment
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleToggleOrderHold(o.id)}
                      className="rounded-xl border border-amber-500/40 bg-amber-950/30 px-3 py-1.5 font-semibold text-amber-200"
                    >
                      {o.payment_hold ? 'Release Hold' : 'Hold Slot'}
                    </button>
                    {canIssueRefunds && (
                      <button
                        type="button"
                        onClick={() => {
                          setRefundDrawerOrder(o);
                          setRefundForm({ amount: String(o.paid_amount || o.net_amount), reason: '' });
                        }}
                        className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 py-1.5 font-semibold text-rose-200"
                      >
                        Issue Refund
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === 'expenses' && (
          <div className="space-y-4">
            {canExportCsv && (
              <div className="flex flex-wrap gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => handleDownloadCsv('expenses')}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-[#121E30] px-3 py-1.5 text-emerald-200"
                >
                  <Download className="h-3.5 w-3.5" /> Export Expenses CSV
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadCsv('batch-profit')}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-[#121E30] px-3 py-1.5 text-emerald-200"
                >
                  <Download className="h-3.5 w-3.5" /> Export Batch COGS CSV
                </button>
              </div>
            )}

            <form
              onSubmit={handleSaveInventory}
              className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-3 text-xs"
            >
              <h2 className="text-sm font-bold text-white">Inventory & Low-Stock Items</h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  value={inventoryForm.sku}
                  onChange={(e) => setInventoryForm({ ...inventoryForm, sku: e.target.value })}
                  placeholder="SKU"
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                  required
                />
                <input
                  type="text"
                  value={inventoryForm.name}
                  onChange={(e) => setInventoryForm({ ...inventoryForm, name: e.target.value })}
                  placeholder="Name"
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                  required
                />
                <input
                  type="number"
                  value={inventoryForm.qty_on_hand}
                  onChange={(e) =>
                    setInventoryForm({ ...inventoryForm, qty_on_hand: e.target.value })
                  }
                  placeholder="Qty"
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                />
                <input
                  type="number"
                  value={inventoryForm.reorder_level}
                  onChange={(e) =>
                    setInventoryForm({ ...inventoryForm, reorder_level: e.target.value })
                  }
                  placeholder="Reorder Level"
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                />
                <input
                  type="number"
                  step="0.01"
                  value={inventoryForm.avg_unit_cost}
                  onChange={(e) =>
                    setInventoryForm({ ...inventoryForm, avg_unit_cost: e.target.value })
                  }
                  placeholder="Unit Cost INR"
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-emerald-500 px-4 py-2 font-bold text-slate-950"
                >
                  Save Stock
                </button>
              </div>
              {inventory.map((it) => (
                <div
                  key={it.id}
                  className="rounded-xl border border-slate-800 bg-[#070D17] px-3.5 py-2.5 flex justify-between"
                >
                  <div>
                    <strong>{it.sku}</strong> · {it.name} · {it.qty_on_hand} {it.unit}{' '}
                    {it.is_low_stock && (
                      <span className="ml-2 rounded bg-rose-950 border border-rose-500/40 px-2 py-0.5 text-[10px] text-rose-200">
                        LOW STOCK
                      </span>
                    )}
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleAdjustInventory(it.id, -1)}
                      className="rounded border border-slate-700 px-2 py-0.5"
                    >
                      -1
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAdjustInventory(it.id, 10)}
                      className="rounded bg-emerald-500 px-2 py-0.5 text-slate-950 font-bold"
                    >
                      +10
                    </button>
                  </div>
                </div>
              ))}
            </form>

            <form
              onSubmit={handleCreateExpense}
              className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-3 text-xs"
            >
              <h2 className="text-sm font-bold text-white">Log Expense</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <select
                  value={expenseForm.category}
                  onChange={(e) => setExpenseForm({ ...expenseForm, category: e.target.value })}
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                >
                  <option value="MATERIAL">Material / COGS</option>
                  <option value="PRINTING">Printing</option>
                  <option value="SHIPPING">Shipping</option>
                  <option value="INFRA">Infra</option>
                  <option value="TRAVEL">Travel</option>
                  <option value="MARKETING">Marketing</option>
                  <option value="PAYROLL">Payroll</option>
                  <option value="MISC">Misc</option>
                </select>
                <input
                  type="text"
                  value={expenseForm.city}
                  onChange={(e) => setExpenseForm({ ...expenseForm, city: e.target.value })}
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                />
                <input
                  type="number"
                  step="0.01"
                  required
                  value={expenseForm.amount}
                  onChange={(e) => setExpenseForm({ ...expenseForm, amount: e.target.value })}
                  placeholder="Amount INR"
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                />
                <input
                  type="date"
                  value={expenseForm.expense_date}
                  onChange={(e) => setExpenseForm({ ...expenseForm, expense_date: e.target.value })}
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                />
                <input
                  type="text"
                  value={expenseForm.vendor}
                  onChange={(e) => setExpenseForm({ ...expenseForm, vendor: e.target.value })}
                  placeholder="Vendor"
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                />
                <input
                  type="text"
                  value={expenseForm.notes}
                  onChange={(e) => setExpenseForm({ ...expenseForm, notes: e.target.value })}
                  placeholder="Notes"
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                />
              </div>
              <button
                type="submit"
                className="rounded-xl bg-emerald-500 px-4 py-2 font-bold text-slate-950"
              >
                Save Expense
              </button>
            </form>

            <form
              onSubmit={handleCreateBatchCost}
              className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-3 text-xs"
            >
              <h2 className="text-sm font-bold text-white">Batch COGS</h2>
              <div className="grid grid-cols-3 gap-2.5">
                <input
                  type="text"
                  value={batchCostForm.prefix}
                  onChange={(e) => setBatchCostForm({ ...batchCostForm, prefix: e.target.value })}
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                />
                <input
                  type="number"
                  value={batchCostForm.start_num}
                  onChange={(e) =>
                    setBatchCostForm({ ...batchCostForm, start_num: e.target.value })
                  }
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                />
                <input
                  type="number"
                  value={batchCostForm.end_num}
                  onChange={(e) =>
                    setBatchCostForm({ ...batchCostForm, end_num: e.target.value })
                  }
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                />
                <input
                  type="number"
                  step="0.01"
                  value={batchCostForm.material_cost_total}
                  onChange={(e) =>
                    setBatchCostForm({ ...batchCostForm, material_cost_total: e.target.value })
                  }
                  placeholder="Material"
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                />
                <input
                  type="number"
                  step="0.01"
                  value={batchCostForm.print_cost_total}
                  onChange={(e) =>
                    setBatchCostForm({ ...batchCostForm, print_cost_total: e.target.value })
                  }
                  placeholder="Print"
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                />
                <input
                  type="number"
                  step="0.01"
                  value={batchCostForm.shipping_cost_total}
                  onChange={(e) =>
                    setBatchCostForm({ ...batchCostForm, shipping_cost_total: e.target.value })
                  }
                  placeholder="Shipping"
                  className="rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                />
              </div>
              <button
                type="submit"
                className="rounded-xl bg-emerald-500 px-4 py-2 font-bold text-slate-950"
              >
                Save Batch COGS
              </button>
            </form>

            {expenses.map((exp) => (
              <div
                key={exp.id}
                className="rounded-xl border border-slate-800 bg-[#0E1726] px-4 py-3 text-xs flex justify-between"
              >
                <div>
                  {exp.category} · {exp.city} · {exp.expense_date}
                </div>
                <div className="text-amber-300 font-bold">{formatInr(exp.amount)}</div>
              </div>
            ))}
            {batchCosts.map((bc) => (
              <div
                key={`bc-${bc.id}`}
                className="rounded-xl border border-slate-800 bg-[#070D17] px-4 py-3 text-xs flex justify-between"
              >
                <div>
                  {bc.prefix}
                  {bc.start_num}–{bc.end_num}
                </div>
                <div className="text-emerald-300 font-bold">{formatInr(bc.total_cost)}</div>
              </div>
            ))}
          </div>
        )}

        {activeTab === 'approvals' && (
          <div className="space-y-3">
            {requests.length === 0 ? (
              <div className="rounded-2xl border border-slate-800 bg-[#0E1726] p-6 text-center text-xs text-slate-400">
                Koi change request nahi hai.
              </div>
            ) : (
              requests.map((req) => (
                <div
                  key={req.id}
                  className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-2 text-xs"
                >
                  <div className="flex justify-between">
                    <span className="font-bold text-white">
                      #{req.id} · {req.request_type}
                    </span>
                    <span className="text-emerald-300">{req.status}</span>
                  </div>
                  <div className="text-slate-300 break-all">{req.requested_value}</div>
                  {req.status === 'pending' && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busyId === `req-${req.id}`}
                        onClick={() => handleRequestDecision(req.id, 'approve')}
                        className="rounded-xl bg-emerald-500 px-3.5 py-1.5 font-bold text-slate-950"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={busyId === `req-${req.id}`}
                        onClick={() => handleRequestDecision(req.id, 'reject')}
                        className="rounded-xl border border-rose-500/40 px-3.5 py-1.5 text-rose-200"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === 'employees' && (
          <div className="space-y-3">
            {employees.length === 0 ? (
              <div className="rounded-2xl border border-slate-800 bg-[#0E1726] p-6 text-center text-xs text-slate-400">
                Koi sales employee registered nahi hai.
              </div>
            ) : (
              employees.map((emp) => (
                <div
                  key={emp.id}
                  className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <UserCheck className="inline h-4 w-4 text-emerald-400 mr-1" />
                    <strong className="text-white">{emp.username}</strong> · {emp.approval_status} ·{' '}
                    {emp.city}
                  </div>
                  <div className="flex gap-2">
                    {emp.approval_status !== 'approved' && (
                      <button
                        type="button"
                        onClick={() => handleEmployeeAction(emp.id, 'approve')}
                        className="rounded-xl bg-emerald-500 px-3 py-1.5 font-bold text-slate-950"
                      >
                        Approve
                      </button>
                    )}
                    {emp.approval_status !== 'suspended' && (
                      <button
                        type="button"
                        onClick={() => handleEmployeeAction(emp.id, 'suspend')}
                        className="rounded-xl border border-amber-500/40 px-3 py-1.5 text-amber-200"
                      >
                        Suspend
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === 'audit' && (
          <div className="space-y-2 text-xs">
            {auditLogs.length === 0 ? (
              <div className="rounded-2xl border border-slate-800 bg-[#0E1726] p-6 text-center text-slate-400">
                Audit logs abhi khali hain.
              </div>
            ) : (
              auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-xl border border-slate-800 bg-[#0E1726] px-4 py-3 flex justify-between gap-2"
                >
                  <div>
                    <ClipboardList className="inline h-4 w-4 text-emerald-400 mr-1.5" />
                    <strong className="text-white">{log.actor_username}</strong>{' '}
                    <span className="text-emerald-300">{log.action}</span> ({log.target_type}:
                    {log.target_id})
                  </div>
                  <span className="text-slate-500">
                    {new Date(log.created_at).toLocaleString('en-IN')}
                  </span>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {paymentDrawerOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <form
            onSubmit={handleRecordPayment}
            className="w-full max-w-sm space-y-3 rounded-2xl border border-slate-700 bg-[#0E1726] p-5 text-xs"
          >
            <div className="flex justify-between">
              <h2 className="font-bold text-white">Record Payment — #{paymentDrawerOrder.id}</h2>
              <button type="button" onClick={() => setPaymentDrawerOrder(null)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <input
              type="number"
              step="0.01"
              required
              value={paymentForm.amount}
              onChange={(e) => setPaymentForm({ ...paymentForm, amount: e.target.value })}
              className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
            />
            <select
              value={paymentForm.method}
              onChange={(e) => setPaymentForm({ ...paymentForm, method: e.target.value })}
              className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
            >
              <option value="UPI">UPI</option>
              <option value="CASH">Cash</option>
              <option value="BANK">Bank Transfer</option>
              <option value="CARD">Card</option>
            </select>
            <input
              type="text"
              value={paymentForm.reference_no}
              onChange={(e) => setPaymentForm({ ...paymentForm, reference_no: e.target.value })}
              placeholder="UTR / Txn Ref"
              className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
            />
            <button
              type="submit"
              className="w-full rounded-xl bg-emerald-500 py-2.5 font-bold text-slate-950"
            >
              Confirm Payment
            </button>
          </form>
        </div>
      )}

      {refundDrawerOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <form
            onSubmit={handleRefundOrder}
            className="w-full max-w-sm space-y-3 rounded-2xl border border-slate-700 bg-[#0E1726] p-5 text-xs"
          >
            <div className="flex justify-between">
              <h2 className="font-bold text-white">Issue Refund — #{refundDrawerOrder.id}</h2>
              <button type="button" onClick={() => setRefundDrawerOrder(null)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <input
              type="number"
              step="0.01"
              required
              value={refundForm.amount}
              onChange={(e) => setRefundForm({ ...refundForm, amount: e.target.value })}
              className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
            />
            <input
              type="text"
              required
              value={refundForm.reason}
              onChange={(e) => setRefundForm({ ...refundForm, reason: e.target.value })}
              placeholder="Reason"
              className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
            />
            <button
              type="submit"
              className="w-full rounded-xl bg-rose-500 py-2.5 font-bold text-white"
            >
              Confirm Refund & Clawback
            </button>
          </form>
        </div>
      )}

      {settleDrawerPayout && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <form
            onSubmit={handleSettlePayout}
            className="w-full max-w-sm space-y-3 rounded-2xl border border-slate-700 bg-[#0E1726] p-5 text-xs"
          >
            <div className="flex justify-between">
              <h2 className="font-bold text-white">Settle Payout — #{settleDrawerPayout.id}</h2>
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
            <select
              value={settleForm.payment_method}
              onChange={(e) => setSettleForm({ ...settleForm, payment_method: e.target.value })}
              className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
            >
              <option value="UPI">UPI</option>
              <option value="BANK">Bank Transfer</option>
              <option value="CASH">Cash</option>
            </select>
            <input
              type="text"
              required
              value={settleForm.utr_ref}
              onChange={(e) => setSettleForm({ ...settleForm, utr_ref: e.target.value })}
              placeholder="UTR / Reference No"
              className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
            />
            <button
              type="submit"
              className="w-full rounded-xl bg-emerald-500 py-2.5 font-bold text-slate-950"
            >
              Confirm Settlement
            </button>
          </form>
        </div>
      )}

      {showPrintGrid && (
        <section className="mx-auto max-w-5xl mt-6 print:mt-0 print:block">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {rangedSlots.map((slot) => {
              const hubUrl = slot.hub_url || `${origin}/s/${slot.code}`;
              const reviewQrUrl = slot.review_qr_url || `${apiBase}/hub/${slot.code}/review/`;
              const hubQrImg = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=8&data=${encodeURIComponent(hubUrl)}`;
              const reviewQrImg = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=8&data=${encodeURIComponent(reviewQrUrl)}`;
              return (
                <div
                  key={slot.id || slot.code}
                  className="rounded-xl border border-slate-700 bg-white p-3 text-black space-y-2"
                >
                  <div className="flex justify-between border-b pb-1.5">
                    <span className="text-xs font-extrabold uppercase">{slot.code}</span>
                    <span className="text-[11px]">
                      {slot.is_claimed ? slot.shop_name : 'Unclaimed Stand'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 text-center">
                    <div className="rounded-lg border p-2">
                      <img
                        src={hubQrImg}
                        alt="Social QR"
                        className="mx-auto h-24 w-24 object-contain"
                      />
                      <div className="mt-1 text-[10px] font-bold">Social / Hub QR</div>
                    </div>
                    <div className="rounded-lg border p-2">
                      <img
                        src={reviewQrImg}
                        alt="Google Review QR"
                        className="mx-auto h-24 w-24 object-contain"
                      />
                      <div className="mt-1 text-[10px] font-bold">Google Review QR</div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}