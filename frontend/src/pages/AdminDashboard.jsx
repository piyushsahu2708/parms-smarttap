import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ClipboardList,
  Copy,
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

export default function AdminDashboard() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('shops');
  const [shops, setShops] = useState([]);
  const [pendingShops, setPendingShops] = useState([]);
  const [slots, setSlots] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [requests, setRequests] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [slotInputs, setSlotInputs] = useState({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [batchBusy, setBatchBusy] = useState(false);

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

  const loadAll = async () => {
    setLoading(true);
    setErrorMsg('');
    const headers = getAuthHeaders();
    try {
      const [shopsRes, pendingRes, slotsRes, empRes, reqRes, auditRes] = await Promise.all([
        api.get(resolvePath('/admin/shops/'), { headers }),
        api.get(resolvePath('/admin/shops/pending/'), { headers }).catch(() => ({ data: [] })),
        api.get(resolvePath('/admin/slots/'), { headers }).catch(() => ({ data: [] })),
        api.get(resolvePath('/admin/employees/'), { headers }).catch(() => ({ data: [] })),
        api.get(resolvePath('/admin/requests/'), { headers }).catch(() => ({ data: [] })),
        api.get(resolvePath('/admin/audit-logs/'), { headers }).catch(() => ({ data: [] })),
      ]);

      const shopList = Array.isArray(shopsRes.data) ? shopsRes.data : [];
      const pendingList = Array.isArray(pendingRes.data) ? pendingRes.data : [];
      setShops(shopList);
      setPendingShops(pendingList);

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

      setEmployees(Array.isArray(empRes.data) ? empRes.data : []);
      setRequests(Array.isArray(reqRes.data) ? reqRes.data : []);
      setAuditLogs(Array.isArray(auditRes.data) ? auditRes.data : []);

      const prefix = normalizePrefix(batchForm.prefix);
      let maxNum = 0;
      for (const s of slotList) {
        const n = parseSlotNumber(s.code, prefix);
        if (n !== null && n > maxNum) maxNum = n;
      }
      const nextStart = maxNum + 1;
      const count = Math.max(1, Math.min(250, Number(batchForm.addCount) || 10));
      setBatchForm((prev) => ({
        ...prev,
        start: nextStart,
        end: nextStart + count - 1,
      }));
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
    if (!code) {
      setErrorMsg('Slot code daalo (jaise pt-001).');
      return;
    }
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
    setErrorMsg('');
    setStatusMsg('');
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
    setErrorMsg('');
    setStatusMsg('');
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
    setErrorMsg('');
    setStatusMsg('');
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
    const ok = window.confirm(
      `Delete "${shop.name}" aur uska owner account? Linked slot reset ho kar Unclaimed Stand ban jayega.`
    );
    if (!ok) return;
    setBusyId(shop.id);
    setErrorMsg('');
    setStatusMsg('');
    try {
      await api.delete(resolvePath(`/admin/shops/${shop.id}/?delete_owner=true`), {
        headers: getAuthHeaders(),
      });
      if (selectedQrShop?.id === shop.id) setSelectedQrShop(null);
      setStatusMsg(`"${shop.name}" deleted & slot reset to Unclaimed Stand.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Shop delete nahi ho paya.');
    } finally {
      setBusyId(null);
    }
  };

  const handleEmployeeAction = async (profileId, actionName) => {
    setBusyId(`emp-${profileId}`);
    setErrorMsg('');
    setStatusMsg('');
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
    setErrorMsg('');
    setStatusMsg('');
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
        `Batch ready (2 QRs/slot): ${res.data.created_count} created, ${res.data.skipped_count} skipped.`
      );
      await loadAll();
    } catch (err) {
      const code = err?.response?.status;
      const detail = err?.response?.data?.detail;
      if (code === 401) {
        localStorage.clear();
        sessionStorage.clear();
        navigate('/login', { replace: true });
        return;
      }
      if (!err?.response) {
        setErrorMsg(
          `Batch slots create nahi ho paye (HTTP network/CORS). Render CORS_ALLOWED_ORIGINS mein ${window.location.origin} add karo.`
        );
      } else {
        setErrorMsg(
          detail ? `${detail} (HTTP ${code})` : `Batch slots create nahi ho paye (HTTP ${code}).`
        );
      }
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
      if (onlyUnclaimedPrint && (slot.is_claimed || (slot.is_assigned && slot.status === 'active'))) {
        return false;
      }
      const num = parseSlotNumber(slot.code, prefix);
      if (num === null) return false;
      return num >= minN && num <= maxN;
    });
  }, [slots, batchForm.prefix, pdfRange.start, pdfRange.end, onlyUnclaimedPrint]);

  const handleExportRangePdf = () => {
    if (rangedSlots.length === 0) {
      setErrorMsg(`Range ${pdfRange.start}-${pdfRange.end} mein koi slot nahi mila.`);
      return;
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
        const label = slot.is_claimed ? slot.shop_name : 'Unclaimed Stand';

        return `
          <div class="card">
            <div class="head">
              <strong>${escapeHtml(String(slot.code).toUpperCase())}</strong>
              <span>${escapeHtml(label)}</span>
            </div>
            <div class="qrs">
              <div class="qr">
                <img src="${hubQrImg}" alt="Social QR ${escapeHtml(slot.code)}" />
                <div>Social / Hub QR</div>
              </div>
              <div class="qr">
                <img src="${reviewQrImg}" alt="Google Review QR ${escapeHtml(slot.code)}" />
                <div>Google Review QR</div>
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) {
      setErrorMsg('Popup block hua hai. Browser mein popup allow karke PDF export try karo.');
      return;
    }

    win.document.write(`
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>${escapeHtml(title)}</title>
          <style>
            body { font-family: Arial, sans-serif; margin: 18px; color: #0f172a; }
            h1 { font-size: 16px; margin-bottom: 14px; }
            .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
            .card { border: 1px solid #cbd5e1; border-radius: 10px; padding: 10px; break-inside: avoid; }
            .head { display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 8px; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
            .qrs { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; text-align: center; }
            .qr { border: 1px solid #e2e8f0; border-radius: 8px; padding: 6px; font-size: 10px; font-weight: 700; }
            .qr img { width: 112px; height: 112px; object-fit: contain; display: block; margin: 0 auto 4px; }
            @media print { body { margin: 8px; } }
          </style>
        </head>
        <body>
          <h1>${escapeHtml(title)} (${rangedSlots.length} slots)</h1>
          <div class="grid">${cardsHtml}</div>
          <script>window.onload = function () { setTimeout(function () { window.print(); }, 450); };</script>
        </body>
      </html>
    `);
    win.document.close();
  };

  const pendingEmployeesCount = employees.filter((e) => e.approval_status === 'pending').length;
  const pendingRequestsCount = requests.filter((r) => r.status === 'pending').length;

  return (
    <div className="min-h-screen bg-[#070D17] text-slate-100 px-4 py-6 print:bg-white print:text-black print:p-2">
      <div className="mx-auto max-w-2xl space-y-5 print:hidden">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
              <ShieldCheck className="h-4 w-4" /> Parms Group Admin
            </div>
            <h1 className="text-2xl font-extrabold text-white leading-tight">
              Parms Admin — Directory & Lock Controls
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              Shops: {shops.length} · Pending: {pendingShops.length} · Slots: {slots.length} (x2 QRs = {slots.length * 2}) ·
              Employees: {employees.length} · Requests: {pendingEmployeesCount + pendingRequestsCount}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowPrintGrid((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-[#0E1726] px-3 py-2 text-xs font-semibold text-slate-200 hover:border-emerald-400/50"
            >
              <QrCode className="h-4 w-4 text-emerald-300" /> {showPrintGrid ? 'Hide Grid' : 'QR Grid'}
            </button>
            <button
              type="button"
              onClick={handleExportRangePdf}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
            >
              <FileDown className="h-4 w-4 text-emerald-300" /> Range PDF
            </button>
            <button
              type="button"
              onClick={loadAll}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-[#0E1726] px-3 py-2 text-xs font-semibold text-white hover:border-emerald-400/50"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-950/70"
            >
              <LogOut className="h-4 w-4" /> Logout
            </button>
          </div>
        </header>

        <div className="grid grid-cols-4 gap-2 rounded-2xl border border-slate-800 bg-[#0E1726] p-1.5 text-xs">
          {[
            { id: 'shops', label: `Shops (${shops.length})` },
            { id: 'approvals', label: `Requests (${pendingRequestsCount})` },
            { id: 'employees', label: `Staff (${pendingEmployeesCount})` },
            { id: 'audit', label: 'Audit Log' },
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
                    onChange={(e) => setBatchForm({ ...batchForm, start: Number(e.target.value) || 1 })}
                    className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="text-slate-400">End</span>
                  <input
                    type="number"
                    min={1}
                    value={batchForm.end}
                    onChange={(e) => setBatchForm({ ...batchForm, end: Number(e.target.value) || 1 })}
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
                    onChange={(e) => setPdfRange((p) => ({ ...p, start: Number(e.target.value) || 1 }))}
                    className="w-full rounded-xl border border-slate-700 bg-[#070D17] px-3 py-2 text-white"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="text-slate-400">PDF End</span>
                  <input
                    type="number"
                    min={1}
                    value={pdfRange.end}
                    onChange={(e) => setPdfRange((p) => ({ ...p, end: Number(e.target.value) || 1 }))}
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
                  <span className="text-[11px] text-slate-400">Slot assign karte hi /app live hoga</span>
                </div>
                <div className="space-y-2.5">
                  {pendingShops.map((shop) => {
                    const isBusy = busyId === shop.id;
                    return (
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
                            disabled={isBusy}
                            onClick={() => handleReassignSlot(shop.id)}
                            className="rounded-xl bg-amber-400 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-60"
                          >
                            Assign Slot
                          </button>
                        </div>
                      </div>
                    );
                  })}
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
                        {shop.onboarded_by_username ? ` · By: ${shop.onboarded_by_username}` : ''}
                      </p>

                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800/90 bg-[#070D17] px-3 py-2 text-xs">
                        <div className="text-slate-300 break-all">
                          <span className="text-slate-500">User:</span>{' '}
                          <span className="font-semibold text-white">{shop.username || '—'}</span>
                          <span className="mx-2 text-slate-600">·</span>
                          <span className="text-slate-500">Email:</span>{' '}
                          {shop.account_email ? (
                            <span className="font-medium text-emerald-300">{shop.account_email}</span>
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
                          className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
                        >
                          Re-assign Slot
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleSwitchPlan(shop.id)}
                          className="rounded-xl border border-slate-700 bg-[#121E30] px-3 py-2 text-xs font-semibold text-white disabled:opacity-60"
                        >
                          Switch Plan
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleToggleLock(shop.id)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-[#121E30] px-3 py-2 text-xs font-semibold text-white disabled:opacity-60"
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
                          className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-950/30 px-3 py-2 text-xs font-semibold text-amber-200 disabled:opacity-60"
                        >
                          <Power className="h-3.5 w-3.5" />
                          {shop.status === 'active' ? 'Suspend' : 'Activate'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDeleteShop(shop)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs font-semibold text-rose-200 disabled:opacity-60"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Delete
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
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
                  className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-white">
                      #{req.id} · {req.request_type}
                    </span>
                    <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[11px] uppercase text-emerald-300">
                      {req.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400">
                    By: <strong className="text-slate-200">{req.requested_by_username}</strong>
                    {req.shop_name ? ` · Shop: ${req.shop_name}` : ''}
                  </p>
                  <div className="rounded-xl bg-[#070D17] p-3 text-xs space-y-1 break-all">
                    <div>
                      <span className="text-slate-500">Current:</span> {req.current_value || '—'}
                    </div>
                    <div>
                      <span className="text-emerald-400">Requested:</span> {req.requested_value}
                    </div>
                    {req.reason && (
                      <div>
                        <span className="text-slate-500">Reason:</span> {req.reason}
                      </div>
                    )}
                  </div>
                  {req.status === 'pending' && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busyId === `req-${req.id}`}
                        onClick={() => handleRequestDecision(req.id, 'approve')}
                        className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950"
                      >
                        <Check className="h-3.5 w-3.5" /> Approve
                      </button>
                      <button
                        type="button"
                        disabled={busyId === `req-${req.id}`}
                        onClick={() => handleRequestDecision(req.id, 'reject')}
                        className="inline-flex items-center gap-1 rounded-xl border border-rose-500/40 bg-rose-950/40 px-3.5 py-2 text-xs font-semibold text-rose-200"
                      >
                        <X className="h-3.5 w-3.5" /> Reject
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
                  className="rounded-2xl border border-slate-800 bg-[#0E1726] p-4 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-0.5 text-xs">
                    <div className="flex items-center gap-2">
                      <UserCheck className="h-4 w-4 text-emerald-400" />
                      <span className="text-sm font-bold text-white">{emp.username}</span>
                      <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[10px] uppercase text-amber-300">
                        {emp.approval_status}
                      </span>
                    </div>
                    <p className="text-slate-400">
                      {emp.email || 'No email'} · {emp.phone || 'No phone'} · {emp.city}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {emp.approval_status !== 'approved' && (
                      <button
                        type="button"
                        disabled={busyId === `emp-${emp.id}`}
                        onClick={() => handleEmployeeAction(emp.id, 'approve')}
                        className="rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950"
                      >
                        Approve
                      </button>
                    )}
                    {emp.approval_status !== 'suspended' && (
                      <button
                        type="button"
                        disabled={busyId === `emp-${emp.id}`}
                        onClick={() => handleEmployeeAction(emp.id, 'suspend')}
                        className="rounded-xl border border-amber-500/40 bg-amber-950/30 px-3 py-1.5 text-xs font-semibold text-amber-200"
                      >
                        Suspend
                      </button>
                    )}
                    {emp.approval_status === 'pending' && (
                      <button
                        type="button"
                        disabled={busyId === `emp-${emp.id}`}
                        onClick={() => handleEmployeeAction(emp.id, 'reject')}
                        className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 py-1.5 text-xs font-semibold text-rose-200"
                      >
                        Reject
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === 'audit' && (
          <div className="space-y-2.5">
            {auditLogs.length === 0 ? (
              <div className="rounded-2xl border border-slate-800 bg-[#0E1726] p-6 text-center text-xs text-slate-400">
                Audit logs abhi khali hain.
              </div>
            ) : (
              auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-xl border border-slate-800 bg-[#0E1726] px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2">
                    <ClipboardList className="h-4 w-4 text-emerald-400 shrink-0" />
                    <span className="font-semibold text-white">{log.actor_username}</span>
                    <span className="text-emerald-300">{log.action}</span>
                    <span className="text-slate-400">
                      ({log.target_type}:{log.target_id})
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500">
                    {new Date(log.created_at).toLocaleString('en-IN')}
                  </span>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {showPrintGrid && (
        <section className="mx-auto max-w-5xl mt-6 print:mt-0 print:block">
          <div className="mb-3 flex items-center justify-between text-xs text-slate-400">
            <span>
              Showing range {pdfRange.start}–{pdfRange.end} ({rangedSlots.length} slots)
            </span>
            <button
              type="button"
              onClick={handleExportRangePdf}
              className="rounded-lg bg-emerald-500 px-3 py-1.5 font-bold text-slate-950"
            >
              Download Range PDF
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {rangedSlots.map((slot) => {
              const hubUrl = slot.hub_url || `${origin}/s/${slot.code}`;
              const reviewQrUrl = slot.review_qr_url || `${apiBase}/hub/${slot.code}/review/`;
              const hubQrImg = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=8&data=${encodeURIComponent(
                hubUrl
              )}`;
              const reviewQrImg = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=8&data=${encodeURIComponent(
                reviewQrUrl
              )}`;

              return (
                <div
                  key={slot.id || slot.code}
                  className="rounded-xl border border-slate-700 bg-white p-3 text-black break-inside-avoid space-y-2"
                >
                  <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                    <span className="text-xs font-extrabold uppercase">{slot.code}</span>
                    <span className="text-[11px] text-slate-600 truncate max-w-[65%]">
                      {slot.is_claimed ? slot.shop_name : 'Unclaimed Stand'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 text-center">
                    <div className="rounded-lg border border-slate-200 p-2">
                      <img
                        src={hubQrImg}
                        alt={`Social QR ${slot.code}`}
                        className="mx-auto h-24 w-24 object-contain"
                      />
                      <div className="mt-1 text-[10px] font-bold text-slate-800">Social / Hub QR</div>
                    </div>
                    <div className="rounded-lg border border-slate-200 p-2">
                      <img
                        src={reviewQrImg}
                        alt={`Google Review QR ${slot.code}`}
                        className="mx-auto h-24 w-24 object-contain"
                      />
                      <div className="mt-1 text-[10px] font-bold text-amber-800">Google Review QR</div>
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