import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRightLeft,
  Check,
  KeyRound,
  PauseCircle,
  Recycle,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Unlink,
  UserPlus,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '@/api';
import { EmptyState, ListSkeleton } from '@/components/PageSkeletons';

function resolvePath(path) {
  const base = (api?.defaults?.baseURL || '').replace(/\/+$/, '');
  if (base.endsWith('/api')) return path;
  return path.startsWith('/api/') ? path : `/api${path.startsWith('/') ? '' : '/'}${path}`;
}

const BUCKET_TABS = [
  { id: 'active', label: 'Active' },
  { id: 'unclaimed', label: 'Unclaimed' },
  { id: 'previously_assigned', label: 'Previously Assigned' },
  { id: 'transfer_pending', label: 'Transfer Pending' },
  { id: 'transfers', label: 'Transfer Requests' },
  { id: 'retired', label: 'Retired' },
  { id: 'deleted', label: 'Deleted / Re-issue' },
];

export default function StandLifecyclePanel({ isSuperAdmin = false, onMutated, refreshKey = 0, initialBucket = 'active' }) {
  const [bucket, setBucket] = useState(initialBucket || 'active');
  const [stands, setStands] = useState([]);
  const [counts, setCounts] = useState({
    active: 0,
    unclaimed: 0,
    previously_assigned: 0,
    transfer_pending: 0,
    hold: 0,
    retired: 0,
  });
  const [transfers, setTransfers] = useState([]);
  const [deletedStands, setDeletedStands] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyCode, setBusyCode] = useState('');
  const [recycledPinInfo, setRecycledPinInfo] = useState(null);

  // Modals
  const [reassignStand, setReassignStand] = useState(null);
  const [reassignEmail, setReassignEmail] = useState('');
  const [reassignShopName, setReassignShopName] = useState('');
  const [unlinkStand, setUnlinkStand] = useState(null);
  const [unlinkReason, setUnlinkReason] = useState('Stand returned by merchant');
  const [deleteStand, setDeleteStand] = useState(null);
  const [confirmCodeInput, setConfirmCodeInput] = useState('');
  const [reissueTarget, setReissueTarget] = useState(null);
  const [reissueEmail, setReissueEmail] = useState('');
  const [reissueShopName, setReissueShopName] = useState('');

  const authHeaders = () => {
    const token = localStorage.getItem('parms_access_token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  const loadData = useCallback(async (targetBucket = bucket) => {
    setLoading(true);
    try {
      const headers = authHeaders();
      const apiBucket = targetBucket === 'transfers' || targetBucket === 'deleted' ? 'active' : targetBucket;
      const [standsRes, transfersRes, deletedRes] = await Promise.all([
        api.get(resolvePath(`/admin/stands/?bucket=${encodeURIComponent(apiBucket)}`), { headers }),
        api.get(resolvePath('/admin/transfers/'), { headers }),
        api.get(resolvePath('/admin/stands/deleted-history/'), { headers }).catch(() => ({ data: { deleted_stands: [] } })),
      ]);
      setStands(standsRes?.data?.stands || []);
      if (standsRes?.data?.counts) setCounts(standsRes.data.counts);
      setTransfers(transfersRes?.data?.transfers || []);
      setDeletedStands(deletedRes?.data?.deleted_stands || []);
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to load stand lifecycle data.');
    } finally {
      setLoading(false);
    }
  }, [bucket]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadData(bucket);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [bucket, refreshKey, loadData]);

  const pendingTransfersCount = transfers.filter((t) => t.status === 'PENDING').length;

  const runStandAction = async (slotCode, endpoint, payload = {}, successLabel = 'Updated') => {
    setBusyCode(slotCode);
    try {
      const res = await api.post(resolvePath(`/admin/stands/${encodeURIComponent(slotCode)}/${endpoint}/`), payload, {
        headers: authHeaders(),
      });
      if (endpoint === 'recycle' && res?.data?.claim_pin) {
        setRecycledPinInfo({
          slot_code: res.data.slot_code,
          claim_pin: res.data.claim_pin,
          access_token: res.data.access_token,
          token_version: res.data.token_version,
        });
      }
      toast.success(successLabel);
      await loadData(bucket);
      onMutated?.();
      return true;
    } catch (err) {
      toast.error(err?.response?.data?.detail || `Action failed for ${slotCode}`);
      return false;
    } finally {
      setBusyCode('');
    }
  };

  const handleApproveTransfer = async (tr) => {
    setBusyCode(`tr-${tr.id}`);
    try {
      if (tr.request_type === 'UNLINK') {
        await api.post(
          resolvePath(`/admin/stands/${encodeURIComponent(tr.slot_code)}/unlink/`),
          { reason: (tr.reason || 'Approved unlink request').replace(/^\[UNLINK\]\s*/i, '') },
          { headers: authHeaders() }
        );
        toast.success(`${tr.slot_code} unlinked to Previously Assigned Pool`);
      } else {
        await api.post(resolvePath(`/admin/transfers/${tr.id}/approve/`), {}, { headers: authHeaders() });
        toast.success(`Transfer approved for ${tr.slot_code}`);
      }
      await loadData(bucket);
      onMutated?.();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Approve failed.');
    } finally {
      setBusyCode('');
    }
  };

  const handleRejectTransfer = async (tr) => {
    setBusyCode(`tr-${tr.id}`);
    try {
      await api.post(resolvePath(`/admin/transfers/${tr.id}/reject/`), {}, { headers: authHeaders() });
      toast.success(`Request rejected for ${tr.slot_code}`);
      await loadData(bucket);
      onMutated?.();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Reject failed.');
    } finally {
      setBusyCode('');
    }
  };

  const handleConfirmUnlink = async (e) => {
    e.preventDefault();
    if (!unlinkStand) return;
    const ok = await runStandAction(
      unlinkStand.slot_code,
      'unlink',
      { reason: unlinkReason.trim() || 'Unlinked by Admin' },
      `${unlinkStand.slot_code} moved to Previously Assigned Pool`
    );
    if (ok) {
      setUnlinkStand(null);
      setUnlinkReason('Stand returned by merchant');
    }
  };

  const handleConfirmReassign = async (e) => {
    e.preventDefault();
    if (!reassignStand || !reassignEmail.trim()) return;
    const ok = await runStandAction(
      reassignStand.slot_code,
      'reassign',
      { to_owner_email: reassignEmail.trim(), shop_name: reassignShopName.trim() },
      `${reassignStand.slot_code} reassigned to ${reassignEmail.trim()}`
    );
    if (ok) {
      setReassignStand(null);
      setReassignEmail('');
      setReassignShopName('');
    }
  };

  const handlePermanentDelete = async (e) => {
    e.preventDefault();
    if (!deleteStand) return;
    setBusyCode(deleteStand.slot_code);
    try {
      await api.delete(
        resolvePath(`/admin/stands/${encodeURIComponent(deleteStand.slot_code)}/permanent-delete/`),
        {
          headers: authHeaders(),
          data: { confirm_slot_code: confirmCodeInput.trim() },
        }
      );
      toast.success(`Permanently deleted ${deleteStand.slot_code} (audit snapshot saved).`);
      setDeleteStand(null);
      setConfirmCodeInput('');
      await loadData(bucket);
      onMutated?.();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Permanent delete failed.');
    } finally {
      setBusyCode('');
    }
  };

  const handleReissueSubmit = async (assignToOwner) => {
    if (!reissueTarget) return;
    if (assignToOwner && !reissueEmail.trim()) {
      toast.error('Enter target owner email or username to reassign.');
      return;
    }
    setBusyCode(reissueTarget.slot_code);
    try {
      const payload = assignToOwner
        ? { to_owner_email: reissueEmail.trim(), shop_name: reissueShopName.trim() }
        : {};
      const res = await api.post(
        resolvePath(`/admin/stands/${encodeURIComponent(reissueTarget.slot_code)}/reissue/`),
        payload,
        { headers: authHeaders() }
      );
      if (res?.data?.claim_pin) {
        setRecycledPinInfo({
          slot_code: res.data.slot_code,
          claim_pin: res.data.claim_pin,
          access_token: res.data.access_token,
          token_version: res.data.token_version,
        });
      }
      toast.success(
        assignToOwner
          ? `Re-issued & assigned ${res.data.slot_code} to ${reissueEmail.trim()} (ACTIVE)`
          : `Re-issued ${res.data.slot_code} as UNCLAIMED with fresh token v${res.data.token_version}`
      );
      setReissueTarget(null);
      setReissueEmail('');
      setReissueShopName('');
      await loadData(bucket);
      onMutated?.();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Re-issue failed.');
    } finally {
      setBusyCode('');
    }
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Header & Bucket Tabs */}
      <div className="rounded-2xl border border-[#D4AF37]/22 bg-[rgba(11,24,20,0.88)] p-4 space-y-3 backdrop-blur-xl">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[#F4F7F6]">Stand Lifecycle &amp; Pool Manager</h2>
            <p className="text-xs text-[#9FB0AA]">
              Atomic token rotation, transfer approvals, recycled pool, and guarded Super-Admin cleanup &amp; re-issue.
            </p>
          </div>
          <button
            type="button"
            onClick={() => loadData(bucket)}
            disabled={loading}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#D4AF37]/25 bg-[#0A1412] px-3 text-xs font-semibold text-[#F4F7F6] transition hover:border-[#D4AF37]/55 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
          {BUCKET_TABS.map((t) => {
            const active = bucket === t.id;
            const badge =
              t.id === 'transfers'
                ? pendingTransfersCount
                : t.id === 'deleted'
                ? deletedStands.length
                : counts[t.id] ?? 0;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setBucket(t.id)}
                className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border px-3 font-semibold transition ${
                  active
                    ? 'border-[#10B981]/40 bg-[#10B981]/16 text-[#34D399]'
                    : 'border-white/[0.10] bg-[#0A1412] text-[#9FB0AA] hover:text-[#F4F7F6]'
                }`}
              >
                <span>{t.label}</span>
                <span className="rounded-md bg-black/30 px-1.5 py-0.5 text-[11px] tabular-nums">
                  {badge}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* One-time Recycle / Re-issue PIN banner */}
      {recycledPinInfo && (
        <div className="rounded-2xl border border-[#10B981]/40 bg-[#10B981]/12 p-4 space-y-1.5 text-xs">
          <div className="flex items-center justify-between">
            <strong className="text-[#34D399]">
              Issued {recycledPinInfo.slot_code} (Token v{recycledPinInfo.token_version}) — Save One-Time PIN
            </strong>
            <button type="button" onClick={() => setRecycledPinInfo(null)} className="text-[#9FB0AA] hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="font-mono text-[#F4F7F6]">
            Claim PIN: <strong className="text-[#E5C76B]">{recycledPinInfo.claim_pin}</strong> · Access Token:{' '}
            <strong className="text-[#34D399]">{recycledPinInfo.access_token}</strong>
          </div>
        </div>
      )}

      {/* Bucket Content */}
      {loading ? (
        <ListSkeleton rows={4} rowClassName="h-20" />
      ) : bucket === 'deleted' ? (
        deletedStands.length === 0 ? (
          <EmptyState
            title="No permanently deleted slots awaiting re-issue"
            description="HARD_DELETED stand snapshots appear here so Super Admin can safely re-issue them with fresh tokens."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {deletedStands.map((ds) => {
              const snap = ds.last_owner_snapshot || {};
              return (
                <div
                  key={ds.audit_id || ds.slot_code}
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-rose-500/25 bg-[#0B1814]/88 p-4"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <strong className="text-sm uppercase text-[#F4F7F6]">{ds.slot_code}</strong>
                        <span className="rounded-md border border-white/[0.10] bg-[#0A1412] px-1.5 py-0.5 font-mono text-[10px] text-[#E5C76B]">
                          Last v{ds.final_token_version}
                        </span>
                      </div>
                      <span className="rounded-full border border-rose-500/35 bg-rose-500/12 px-2 py-0.5 text-[10px] font-bold text-rose-300">
                        HARD_DELETED
                      </span>
                    </div>
                    <div className="text-[#9FB0AA]">
                      Previous Owner:{' '}
                      <strong className="text-[#F4F7F6]">
                        {snap.shop_name || snap.username || snap.email || 'Unknown'}
                      </strong>
                      {snap.email ? ` (${snap.email})` : ''}
                    </div>
                    <div className="text-[#9FB0AA]">
                      Deleted: {ds.deleted_at ? new Date(ds.deleted_at).toLocaleString('en-IN') : '—'}
                      {ds.deleted_by ? ` · by ${ds.deleted_by}` : ''}
                    </div>
                  </div>

                  {isSuperAdmin ? (
                    <div className="border-t border-white/[0.08] pt-2.5">
                      <button
                        type="button"
                        disabled={busyCode === ds.slot_code}
                        onClick={() => {
                          setReissueTarget(ds);
                          setReissueEmail(snap.email || snap.username || '');
                          setReissueShopName(snap.shop_name || '');
                        }}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#E5C76B] via-[#D4AF37] to-[#9C791B] px-3.5 text-xs font-bold text-[#06100D] disabled:opacity-60"
                      >
                        <RotateCcw className="h-3.5 w-3.5" /> Re-issue / Restore Slot
                      </button>
                    </div>
                  ) : (
                    <div className="border-t border-white/[0.08] pt-2 text-[11px] text-[#9FB0AA]">
                      Super Admin access required to re-issue deleted slots.
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : bucket === 'transfers' ? (
        transfers.length === 0 ? (
          <EmptyState title="No transfer or unlink requests" description="Owner handover and single-stand unlink requests will appear here for review." />
        ) : (
          <div className="space-y-2.5">
            {transfers.map((tr) => {
              const isUnlink = tr.request_type === 'UNLINK';
              return (
                <div
                  key={tr.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#D4AF37]/20 bg-[#0B1814]/88 p-4"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {isUnlink ? (
                        <Unlink className="h-4 w-4 text-amber-300" />
                      ) : (
                        <ArrowRightLeft className="h-4 w-4 text-[#E5C76B]" />
                      )}
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold border ${
                          isUnlink
                            ? 'border-amber-400/35 bg-amber-500/12 text-amber-200'
                            : 'border-[#D4AF37]/35 bg-[#D4AF37]/12 text-[#E5C76B]'
                        }`}
                      >
                        {isUnlink ? 'UNLINK' : 'TRANSFER'}
                      </span>
                      <strong className="uppercase text-[#F4F7F6]">{tr.slot_code}</strong>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          tr.status === 'PENDING'
                            ? 'bg-amber-500/15 text-amber-300 border border-amber-400/35'
                            : tr.status === 'APPROVED'
                            ? 'bg-[#10B981]/15 text-[#34D399] border border-[#10B981]/35'
                            : 'bg-rose-500/15 text-rose-300 border border-rose-400/35'
                        }`}
                      >
                        {tr.status}
                      </span>
                    </div>
                    <div className="text-[#C8D5D0]">
                      {isUnlink ? (
                        <>
                          Owner <strong>{tr.from_owner_username}</strong> requested unlinking <strong>{tr.slot_code}</strong> only (account stays active)
                        </>
                      ) : (
                        <>
                          From <strong>{tr.from_owner_username}</strong> →{' '}
                          <strong>{tr.to_owner_email || tr.to_owner_phone || '—'}</strong>
                        </>
                      )}
                    </div>
                    {tr.reason && <div className="text-[#9FB0AA]">Reason: {tr.reason}</div>}
                  </div>

                  {tr.status === 'PENDING' && (
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        disabled={busyCode === `tr-${tr.id}`}
                        onClick={() => handleApproveTransfer(tr)}
                        className={`inline-flex min-h-[40px] items-center gap-1 rounded-xl px-3 font-bold text-[#06100D] disabled:opacity-60 ${
                          isUnlink ? 'bg-amber-400 hover:bg-amber-300' : 'bg-[#10B981] hover:bg-[#34D399]'
                        }`}
                      >
                        <Check className="h-3.5 w-3.5" /> {isUnlink ? 'Approve Unlink' : 'Approve'}
                      </button>
                      <button
                        type="button"
                        disabled={busyCode === `tr-${tr.id}`}
                        onClick={() => handleRejectTransfer(tr)}
                        className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 font-semibold text-rose-200 hover:bg-rose-900/50 disabled:opacity-60"
                      >
                        <X className="h-3.5 w-3.5" /> Reject
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : stands.length === 0 ? (
        <EmptyState title={`No stands in ${bucket.replace('_', ' ')}`} description="Stands move here automatically as lifecycle actions occur." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {stands.map((st) => {
            const snap = st.last_owner_snapshot || {};
            const isBusy = busyCode === st.slot_code;
            return (
              <div
                key={st.slot_code}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-[#D4AF37]/20 bg-[#0B1814]/88 p-4"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <strong className="text-sm uppercase text-[#F4F7F6]">{st.slot_code}</strong>
                      <span className="rounded-md border border-white/[0.10] bg-[#0A1412] px-1.5 py-0.5 font-mono text-[10px] text-[#E5C76B]">
                        v{st.token_version}
                      </span>
                    </div>
                    <span className="rounded-full border border-[#10B981]/30 bg-[#10B981]/12 px-2 py-0.5 text-[10px] font-bold text-[#34D399]">
                      {st.status}
                    </span>
                  </div>

                  {bucket === 'previously_assigned' || st.status === 'UNLINKED' || st.status === 'HOLD' ? (
                    <div className="space-y-1 text-[#9FB0AA]">
                      <div>
                        Previous Owner:{' '}
                        <strong className="text-[#F4F7F6]">
                          {snap.shop_name || snap.username || snap.email || 'Unknown'}
                        </strong>
                        {snap.email ? ` (${snap.email})` : ''}
                      </div>
                      <div>
                        Unlinked: <span className="text-[#C8D5D0]">{st.unlinked_at ? new Date(st.unlinked_at).toLocaleDateString() : '—'}</span>
                        {' · '}Reason: <span className="text-amber-300">{st.unlink_reason || '—'}</span>
                      </div>
                    </div>
                  ) : st.shop_name || st.owner_username ? (
                    <div className="text-[#9FB0AA]">
                      Owner: <strong className="text-[#F4F7F6]">{st.shop_name || st.owner_username}</strong>
                      {st.owner_email ? ` · ${st.owner_email}` : ''}
                    </div>
                  ) : (
                    <div className="text-[#9FB0AA]">
                      Fresh unclaimed stand · Access Token: <span className="font-mono text-[#34D399]">{st.access_token || '—'}</span>
                    </div>
                  )}

                  {st.pending_transfer && (
                    <div className="rounded-lg border border-amber-400/35 bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-200">
                      Transfer pending → {st.pending_transfer.to_owner_email || st.pending_transfer.to_owner_phone}
                    </div>
                  )}
                </div>

                {/* Actions by bucket */}
                <div className="flex flex-wrap gap-1.5 border-t border-white/[0.08] pt-2.5">
                  {(bucket === 'active' || bucket === 'transfer_pending') && (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setUnlinkStand(st)}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-amber-400/35 bg-amber-500/12 px-2.5 font-semibold text-amber-200 hover:bg-amber-500/20 disabled:opacity-50"
                      >
                        <Unlink className="h-3.5 w-3.5" /> Unlink to Pool
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => runStandAction(st.slot_code, 'retire', {}, `${st.slot_code} retired`)}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-white/[0.12] bg-[#0A1412] px-2.5 text-[#9FB0AA] hover:text-white disabled:opacity-50"
                      >
                        Retire
                      </button>
                    </>
                  )}

                  {bucket === 'previously_assigned' && (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setReassignStand(st)}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#10B981]/35 bg-[#10B981]/14 px-2.5 font-semibold text-[#34D399] hover:bg-[#10B981]/22 disabled:opacity-50"
                      >
                        <UserPlus className="h-3.5 w-3.5" /> Reassign
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => runStandAction(st.slot_code, 'recycle', {}, `${st.slot_code} recycled to Fresh Stock`)}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#D4AF37]/35 bg-[#D4AF37]/14 px-2.5 font-semibold text-[#E5C76B] hover:bg-[#D4AF37]/22 disabled:opacity-50"
                      >
                        <Recycle className="h-3.5 w-3.5" /> Recycle
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => runStandAction(st.slot_code, 'hold', { reason: 'Admin hold' }, `${st.slot_code} moved to Hold`)}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-white/[0.12] bg-[#0A1412] px-2.5 text-[#C8D5D0] hover:border-[#D4AF37]/40 disabled:opacity-50"
                      >
                        <PauseCircle className="h-3.5 w-3.5" /> Hold
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => runStandAction(st.slot_code, 'retire', {}, `${st.slot_code} retired`)}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-white/[0.12] bg-[#0A1412] px-2.5 text-[#9FB0AA] hover:text-white disabled:opacity-50"
                      >
                        Retire
                      </button>
                      {isSuperAdmin && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setDeleteStand(st);
                            setConfirmCodeInput('');
                          }}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-950/45 px-2.5 font-semibold text-rose-200 hover:bg-rose-900/60 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Permanent Delete
                        </button>
                      )}
                    </>
                  )}

                  {bucket === 'retired' && isSuperAdmin && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setDeleteStand(st);
                        setConfirmCodeInput('');
                      }}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-950/45 px-2.5 font-semibold text-rose-200 hover:bg-rose-900/60 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Permanent Delete
                    </button>
                  )}

                  {bucket === 'unclaimed' && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-[#9FB0AA]">
                      <KeyRound className="h-3 w-3 text-[#E5C76B]" />
                      {st.has_claim_pin ? 'PIN Protected' : 'Token Ready'}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Unlink Modal */}
      {unlinkStand && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleConfirmUnlink}
            className="w-full max-w-sm space-y-3 rounded-2xl border border-[#D4AF37]/25 bg-[rgba(11,24,20,0.96)] p-5"
          >
            <h3 className="text-sm font-bold text-[#F4F7F6]">Unlink {unlinkStand.slot_code} to Pool</h3>
            <p className="text-xs text-[#9FB0AA]">
              Moves stand to Previously Assigned Pool, saves owner snapshot, and rotates token version immediately.
            </p>
            <input
              type="text"
              value={unlinkReason}
              onChange={(e) => setUnlinkReason(e.target.value)}
              placeholder="Reason for unlinking"
              className="min-h-[44px] w-full rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-3 text-xs text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setUnlinkStand(null)} className="min-h-[40px] rounded-xl border border-white/[0.12] px-3 text-[#9FB0AA]">
                Cancel
              </button>
              <button type="submit" className="min-h-[40px] rounded-xl bg-amber-500 px-4 font-bold text-[#06100D]">
                Confirm Unlink
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reassign Modal */}
      {reassignStand && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleConfirmReassign}
            className="w-full max-w-sm space-y-3 rounded-2xl border border-[#D4AF37]/25 bg-[rgba(11,24,20,0.96)] p-5"
          >
            <h3 className="text-sm font-bold text-[#F4F7F6]">Reassign {reassignStand.slot_code}</h3>
            <input
              type="text"
              required
              value={reassignEmail}
              onChange={(e) => setReassignEmail(e.target.value)}
              placeholder="Target owner email or username"
              className="min-h-[44px] w-full rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-3 text-xs text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
            />
            <input
              type="text"
              value={reassignShopName}
              onChange={(e) => setReassignShopName(e.target.value)}
              placeholder="Shop name (optional)"
              className="min-h-[44px] w-full rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-3 text-xs text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReassignStand(null)} className="min-h-[40px] rounded-xl border border-white/[0.12] px-3 text-[#9FB0AA]">
                Cancel
              </button>
              <button type="submit" className="min-h-[40px] rounded-xl bg-[#10B981] px-4 font-bold text-[#06100D]">
                Reassign Stand
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Super-Admin Guarded Permanent Delete Modal */}
      {deleteStand && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <form
            onSubmit={handlePermanentDelete}
            className="w-full max-w-sm space-y-3 rounded-2xl border border-rose-500/45 bg-[rgba(11,24,20,0.97)] p-5"
          >
            <div className="flex items-center gap-2 text-rose-300">
              <ShieldAlert className="h-5 w-5" />
              <h3 className="text-sm font-bold">Permanent Delete — Super Admin Only</h3>
            </div>
            <p className="text-xs leading-relaxed text-[#C8D5D0]">
              This saves a final <code className="text-[#E5C76B]">HARD_DELETED</code> snapshot in{' '}
              <code>StandAuditLog</code> and removes <strong>{deleteStand.slot_code}</strong> permanently.
              Type <strong className="text-rose-300">{deleteStand.slot_code}</strong> to confirm:
            </p>
            <input
              type="text"
              required
              value={confirmCodeInput}
              onChange={(e) => setConfirmCodeInput(e.target.value)}
              placeholder={deleteStand.slot_code}
              className="min-h-[44px] w-full rounded-xl border border-rose-500/40 bg-[#0A1412] px-3 font-mono text-xs text-[#F4F7F6] focus:border-rose-400 focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeleteStand(null)} className="min-h-[40px] rounded-xl border border-white/[0.12] px-3 text-[#9FB0AA]">
                Cancel
              </button>
              <button
                type="submit"
                disabled={confirmCodeInput.trim().toUpperCase() !== deleteStand.slot_code.toUpperCase() || busyCode === deleteStand.slot_code}
                className="min-h-[40px] rounded-xl bg-rose-600 px-4 font-bold text-white disabled:opacity-45"
              >
                Permanently Delete
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Super-Admin Re-issue / Restore Slot Modal */}
      {reissueTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm space-y-3 rounded-2xl border border-[#D4AF37]/30 bg-[rgba(11,24,20,0.97)] p-5">
            <div className="flex items-center gap-2 text-[#E5C76B]">
              <RotateCcw className="h-5 w-5" />
              <h3 className="text-sm font-bold text-[#F4F7F6]">Re-issue Slot {reissueTarget.slot_code}</h3>
            </div>
            <p className="text-xs leading-relaxed text-[#C8D5D0]">
              Mints a fresh <code className="text-[#E5C76B]">token_version &gt; v{reissueTarget.final_token_version}</code>{' '}
              and brand-new Claim PIN (old tokens are never reused). Restore as unclaimed stock or assign directly back to an owner.
            </p>
            <input
              type="text"
              value={reissueEmail}
              onChange={(e) => setReissueEmail(e.target.value)}
              placeholder="Target owner email or username (optional)"
              className="min-h-[44px] w-full rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-3 text-xs text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
            />
            <input
              type="text"
              value={reissueShopName}
              onChange={(e) => setReissueShopName(e.target.value)}
              placeholder="Shop name (optional)"
              className="min-h-[44px] w-full rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-3 text-xs text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
            />
            <div className="space-y-2 pt-1">
              <button
                type="button"
                disabled={busyCode === reissueTarget.slot_code || !reissueEmail.trim()}
                onClick={() => handleReissueSubmit(true)}
                className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#E5C76B] via-[#D4AF37] to-[#9C791B] px-4 text-xs font-bold text-[#06100D] disabled:opacity-45"
              >
                <UserPlus className="h-4 w-4" /> Re-issue &amp; Reassign to Owner
              </button>
              <button
                type="button"
                disabled={busyCode === reissueTarget.slot_code}
                onClick={() => handleReissueSubmit(false)}
                className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#10B981]/35 bg-[#10B981]/14 px-4 text-xs font-semibold text-[#34D399] hover:bg-[#10B981]/22 disabled:opacity-50"
              >
                <Recycle className="h-4 w-4" /> Re-issue as Unclaimed Stock
              </button>
              <button
                type="button"
                onClick={() => setReissueTarget(null)}
                className="flex min-h-[40px] w-full items-center justify-center rounded-xl border border-white/[0.12] px-3 text-xs text-[#9FB0AA]"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
