import { useState } from 'react';
import { ArrowRightLeft, KeyRound, ShieldAlert, Unlink, X } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/api';
import { HoldToConfirmButton } from '@/components/motion';
import { GlassCard } from '@/components/ui/smarttap-primitives';

function resolvePath(path) {
  const base = (api?.defaults?.baseURL || '').replace(/\/+$/, '');
  if (base.endsWith('/api')) return path;
  return path.startsWith('/api/') ? path : `/api${path.startsWith('/') ? '' : '/'}${path}`;
}

export default function StandSecurityCard({ slotCode, standStatus = 'ACTIVE', tokenVersion = 1, onUpdated, onDeactivated }) {
  const [transferOpen, setTransferOpen] = useState(false);
  const [toEmail, setToEmail] = useState('');
  const [toPhone, setToPhone] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [rotatedToken, setRotatedToken] = useState('');
  const [unlinkOpen, setUnlinkOpen] = useState(false);
  const [unlinkReason, setUnlinkReason] = useState('');
  const [deactivateOpen, setDeactivateOpen] = useState(false);
  const [deactivateReason, setDeactivateReason] = useState('');
  const [confirmFullDeactivate, setConfirmFullDeactivate] = useState(false);

  const authHeaders = () => {
    const token = localStorage.getItem('parms_access_token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  const handleRequestTransfer = async (e) => {
    e.preventDefault();
    if (!toEmail.trim() && !toPhone.trim()) {
      toast.error('Enter target owner email or phone.');
      return;
    }
    setSubmitting(true);
    try {
      await api.post(
        resolvePath(`/stands/${encodeURIComponent(slotCode)}/transfer-request/`),
        {
          to_owner_email: toEmail.trim(),
          to_owner_phone: toPhone.trim(),
          reason: reason.trim(),
        },
        { headers: authHeaders() }
      );
      toast.success('Transfer request submitted for Admin approval.');
      setTransferOpen(false);
      setToEmail('');
      setToPhone('');
      setReason('');
      onUpdated?.();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Could not submit transfer request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelTransfer = async () => {
    setSubmitting(true);
    try {
      await api.post(
        resolvePath(`/stands/${encodeURIComponent(slotCode)}/transfer-cancel/`),
        {},
        { headers: authHeaders() }
      );
      toast.success('Transfer request cancelled.');
      onUpdated?.();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Could not cancel request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRotateToken = async () => {
    setSubmitting(true);
    try {
      const res = await api.post(
        resolvePath(`/stands/${encodeURIComponent(slotCode)}/rotate-token/`),
        {},
        { headers: authHeaders() }
      );
      setRotatedToken(res?.data?.access_token || res?.data?.bound_token || '');
      toast.success(`Token rotated to v${res?.data?.token_version}. Old tokens invalidated.`);
      onUpdated?.();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Token rotation failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestSingleUnlink = async () => {
    setSubmitting(true);
    try {
      await api.post(
        resolvePath(`/stands/${encodeURIComponent(slotCode)}/unlink-request/`),
        { reason: unlinkReason.trim() || 'Single stand unlink requested' },
        { headers: authHeaders() }
      );
      toast.success(`Unlink request submitted for ${slotCode}. Your account and other shops remain active.`);
      setUnlinkOpen(false);
      setUnlinkReason('');
      onUpdated?.();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Could not submit unlink request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleInstantSingleUnlink = async () => {
    setSubmitting(true);
    try {
      await api.post(
        resolvePath('/account/deactivate/'),
        {
          slot_code: slotCode,
          reason: unlinkReason.trim() || 'Single Shop Deactivated',
        },
        { headers: authHeaders() }
      );
      toast.success(`${slotCode} unlinked to pool. Your account and other shops stay active.`);
      setUnlinkOpen(false);
      setUnlinkReason('');
      onUpdated?.();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Could not unlink this stand.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeactivateAccount = async () => {
    if (!confirmFullDeactivate) {
      toast.error('Please confirm you want to deactivate your full account.');
      return;
    }
    setSubmitting(true);
    try {
      await api.post(
        resolvePath('/account/deactivate/'),
        {
          confirm_full_account: true,
          reason: deactivateReason.trim() || 'Full Account Deactivated',
        },
        { headers: authHeaders() }
      );
      toast.success('Full account deactivated. All stands moved to the Previously Assigned Pool.');
      setDeactivateOpen(false);
      setConfirmFullDeactivate(false);
      onDeactivated?.();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Deactivation failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <GlassCard className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[#F4F7F6]">Stand Security &amp; Handover</h2>
            <p className="text-[11px] text-[#9FB0AA]">
              Slot <span className="font-semibold text-[#34D399]">{slotCode}</span> · Token{' '}
              <span className="font-mono text-[#E5C76B]">v{tokenVersion}</span>
            </p>
          </div>
          <span className="rounded-full border border-[#10B981]/30 bg-[#10B981]/12 px-2.5 py-0.5 text-[10px] font-bold text-[#34D399]">
            {standStatus}
          </span>
        </div>

        <p className="text-xs leading-relaxed text-[#9FB0AA]">
          Stands cannot be deleted directly. Request an Admin-approved handover, unlink only this stand, or rotate your access token anytime.
        </p>

        {rotatedToken && (
          <div className="rounded-xl border border-[#10B981]/35 bg-[#10B981]/10 px-3 py-2 text-xs">
            <div className="text-[10px] uppercase tracking-wider text-[#34D399]">New Rotated Token (Save Now)</div>
            <div className="mt-0.5 font-mono font-bold text-[#F4F7F6] break-all select-all">{rotatedToken}</div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {standStatus === 'TRANSFER_PENDING' ? (
            <button
              type="button"
              disabled={submitting}
              onClick={handleCancelTransfer}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/12 px-3 text-xs font-semibold text-amber-200 hover:bg-amber-500/20 disabled:opacity-60"
            >
              <X className="h-4 w-4" /> Cancel Pending Request
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setTransferOpen(true)}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#D4AF37]/30 bg-[#D4AF37]/12 px-3 text-xs font-semibold text-[#E5C76B] hover:bg-[#D4AF37]/20"
            >
              <ArrowRightLeft className="h-4 w-4" /> Request Transfer
            </button>
          )}

          <HoldToConfirmButton
            disabled={submitting}
            holdingLabel="Hold to rotate..."
            onConfirm={handleRotateToken}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#10B981]/35 bg-[#10B981]/14 px-3 text-xs font-semibold text-[#34D399] hover:bg-[#10B981]/22 disabled:opacity-60"
          >
            <KeyRound className="h-4 w-4" /> Rotate Token
          </HoldToConfirmButton>
        </div>

        <button
          type="button"
          onClick={() => setUnlinkOpen(true)}
          disabled={standStatus === 'TRANSFER_PENDING'}
          className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-amber-400/35 bg-amber-500/10 text-xs font-semibold text-amber-200 hover:bg-amber-500/20 disabled:opacity-50"
        >
          <Unlink className="h-4 w-4" /> Request Unlink (This Stand Only)
        </button>

        <div className="border-t border-white/[0.08] pt-2.5">
          <button
            type="button"
            onClick={() => {
              setConfirmFullDeactivate(false);
              setDeactivateOpen(true);
            }}
            className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-950/30 text-xs font-semibold text-rose-300 hover:bg-rose-950/50"
          >
            <ShieldAlert className="h-4 w-4" /> Deactivate Full Account (All Shops)
          </button>
          <p className="mt-1 text-center text-[11px] text-[#9FB0AA]">
            Use only if you want to close your entire login across every shop.
          </p>
        </div>
      </GlassCard>

      {/* Transfer Request Modal */}
      {transferOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleRequestTransfer}
            className="w-full max-w-sm space-y-3 rounded-2xl border border-[#D4AF37]/25 bg-[rgba(11,24,20,0.96)] p-5"
          >
            <h3 className="text-sm font-bold text-[#F4F7F6]">Request Transfer / Handover</h3>
            <p className="text-xs text-[#9FB0AA]">
              Parms Admin will review and approve transferring <strong>{slotCode}</strong> to the new owner.
            </p>
            <input
              type="email"
              value={toEmail}
              onChange={(e) => setToEmail(e.target.value)}
              placeholder="New owner email"
              className="min-h-[44px] w-full rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-3 text-xs text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
            />
            <input
              type="text"
              value={toPhone}
              onChange={(e) => setToPhone(e.target.value)}
              placeholder="New owner phone (optional)"
              className="min-h-[44px] w-full rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-3 text-xs text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
            />
            <textarea
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Reason for transfer / handover"
              className="w-full rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-3 py-2 text-xs text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTransferOpen(false)}
                className="min-h-[40px] rounded-xl border border-white/[0.12] px-3 text-xs text-[#9FB0AA]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[40px] rounded-xl bg-gradient-to-r from-[#E5C76B] via-[#D4AF37] to-[#9C791B] px-4 text-xs font-bold text-[#06100D] disabled:opacity-60"
              >
                {submitting ? 'Submitting...' : 'Submit Request'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Single-Stand Unlink Modal (Account stays active!) */}
      {unlinkOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm space-y-3 rounded-2xl border border-amber-400/35 bg-[rgba(11,24,20,0.97)] p-5">
            <h3 className="flex items-center gap-2 text-sm font-bold text-amber-200">
              <Unlink className="h-4 w-4" /> Unlink {slotCode} Only
            </h3>
            <p className="text-xs leading-relaxed text-[#C8D5D0]">
              This only affects <strong>{slotCode}</strong>. Your login account and all other active shops will remain{' '}
              <strong className="text-[#34D399]">completely active</strong>.
            </p>
            <input
              type="text"
              value={unlinkReason}
              onChange={(e) => setUnlinkReason(e.target.value)}
              placeholder="Reason (optional, e.g. returning stand)"
              className="min-h-[44px] w-full rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-3 text-xs text-[#F4F7F6] focus:border-[#D4AF37] focus:outline-none"
            />
            <div className="space-y-2 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={handleRequestSingleUnlink}
                className="flex min-h-[44px] w-full items-center justify-center rounded-xl bg-gradient-to-r from-[#E5C76B] via-[#D4AF37] to-[#9C791B] px-4 text-xs font-bold text-[#06100D] disabled:opacity-60"
              >
                {submitting ? 'Submitting...' : 'Submit Unlink Request for Admin Approval'}
              </button>
              <HoldToConfirmButton
                disabled={submitting}
                holdingLabel="Hold to unlink stand..."
                onConfirm={handleInstantSingleUnlink}
                className="flex min-h-[44px] w-full items-center justify-center rounded-xl border border-amber-400/40 bg-amber-500/15 px-4 text-xs font-semibold text-amber-200 disabled:opacity-60"
              >
                Hold to Unlink {slotCode} Immediately
              </HoldToConfirmButton>
              <button
                type="button"
                onClick={() => setUnlinkOpen(false)}
                className="flex min-h-[40px] w-full items-center justify-center rounded-xl border border-white/[0.12] px-3 text-xs text-[#9FB0AA]"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full Account Deactivation Modal */}
      {deactivateOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm space-y-3 rounded-2xl border border-rose-500/40 bg-[rgba(11,24,20,0.97)] p-5">
            <h3 className="flex items-center gap-2 text-sm font-bold text-rose-300">
              <ShieldAlert className="h-4 w-4" /> Deactivate Full Account (All Shops)
            </h3>
            <p className="text-xs leading-relaxed text-[#C8D5D0]">
              Your login will be disabled immediately and <strong>every</strong> SmartTap stand linked to this account
              will move to the Previously Assigned Pool with tokens rotated.
            </p>
            <input
              type="text"
              value={deactivateReason}
              onChange={(e) => setDeactivateReason(e.target.value)}
              placeholder="Reason (optional)"
              className="min-h-[44px] w-full rounded-xl border border-[#9FB0AA]/25 bg-[#0A1412] px-3 text-xs text-[#F4F7F6]"
            />
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-rose-500/25 bg-rose-950/25 p-3 text-[11px] text-rose-200">
              <input
                type="checkbox"
                checked={confirmFullDeactivate}
                onChange={(e) => setConfirmFullDeactivate(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-rose-500"
              />
              <span>
                I understand this deactivates my entire login and unlinks ALL owned shops (not just {slotCode}).
              </span>
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeactivateOpen(false)}
                className="min-h-[40px] rounded-xl border border-white/[0.12] px-3 text-xs text-[#9FB0AA]"
              >
                Cancel
              </button>
              <HoldToConfirmButton
                disabled={submitting || !confirmFullDeactivate}
                holdingLabel="Hold to deactivate..."
                onConfirm={handleDeactivateAccount}
                className="min-h-[40px] rounded-xl bg-rose-600 px-4 text-xs font-bold text-white disabled:opacity-45"
              >
                Hold to Deactivate All
              </HoldToConfirmButton>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
