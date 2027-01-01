import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, Clock, Mail, Send, ShieldAlert } from 'lucide-react';
import LegalShell from '../components/LegalShell';

const GRIEVANCE_EMAIL = import.meta.env.VITE_GRIEVANCE_EMAIL || 'piyushsahu631@gmail.com';

const REQUEST_TYPES = [
  { value: 'access', label: 'Access Request (view my data)' },
  { value: 'correction', label: 'Correction Request (fix my details)' },
  { value: 'erasure', label: 'Erasure Request (delete my data)' },
  { value: 'grievance', label: 'Privacy Grievance / Complaint' },
  { value: 'content_report', label: 'Content Report (flag a hub / media)' },
  { value: 'nominee', label: 'Nominee Request (Section 14, Rule 14(4))' },
];

export default function Grievance() {
  const [searchParams] = useSearchParams();

  const initialType = useMemo(() => {
    const raw = (searchParams.get('type') || '').toLowerCase();
    return REQUEST_TYPES.some((t) => t.value === raw) ? raw : 'grievance';
  }, [searchParams]);

  const initialSlot = (searchParams.get('slot') || '').trim();

  const [requestType, setRequestType] = useState(initialType);
  const [fullName, setFullName] = useState('');
  const [contact, setContact] = useState('');
  const [slotRef, setSlotRef] = useState(initialSlot);
  const [details, setDetails] = useState('');
  const [error, setError] = useState('');
  const [submittedRef, setSubmittedRef] = useState('');

  const handleSubmit = (e) => {
    e.preventDefault();
    setError('');
    if (!fullName.trim()) {
      setError('Please enter your name.');
      return;
    }
    if (!contact.trim()) {
      setError('Please provide an email address or phone number so we can reply.');
      return;
    }
    if (details.trim().length < 10) {
      setError('Please include at least a short description (10+ characters).');
      return;
    }

    const refId = `PST-${Date.now().toString(36).toUpperCase()}`;
    try {
      const existing = JSON.parse(localStorage.getItem('parms_privacy_requests_draft') || '[]');
      existing.unshift({
        refId,
        requestType,
        fullName: fullName.trim(),
        contact: contact.trim(),
        slotRef: slotRef.trim(),
        details: details.trim(),
        createdAt: new Date().toISOString(),
      });
      localStorage.setItem('parms_privacy_requests_draft', JSON.stringify(existing.slice(0, 10)));
    } catch {
      // ignore storage quota errors
    }

    setSubmittedRef(refId);
  };

  const resetForm = () => {
    setSubmittedRef('');
    setDetails('');
    setError('');
  };

  const selectedLabel = REQUEST_TYPES.find((t) => t.value === requestType)?.label || 'Request';
  const mailtoHref = `mailto:${GRIEVANCE_EMAIL}?subject=${encodeURIComponent(
    `[SmartTap ${submittedRef || 'Privacy'}] ${selectedLabel}${slotRef ? ` (Slot: ${slotRef})` : ''}`
  )}&body=${encodeURIComponent(
    `Reference: ${submittedRef || 'New'}\nType: ${selectedLabel}\nName: ${fullName}\nContact: ${contact}\nSlot/Hub: ${slotRef || 'N/A'}\n\nDetails:\n${details}`
  )}`;

  return (
    <LegalShell
      title="Privacy Contact & Grievance Officer"
      subtitle="Submit a Data Principal request, privacy complaint, content report, or nominee request directly to Parms Group Company."
    >
      {/* Contact & Published SLA Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-2xl border border-[#D4AF37]/25 bg-[#0B1115] p-4 space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#E5C76B]">
            <Mail className="h-4 w-4" /> Grievance Officer
          </div>
          <p className="text-sm font-semibold text-[#F4F7F6]">Parms SmartTap Privacy Desk</p>
          <a
            href={`mailto:${GRIEVANCE_EMAIL}`}
            className="inline-block break-all text-xs font-medium text-[#34D399] underline underline-offset-4 hover:text-emerald-200"
          >
            {GRIEVANCE_EMAIL}
          </a>
        </div>

        <div className="rounded-2xl border border-[#34D399]/[0.28] bg-[#34D399]/[0.08] p-4 space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#34D399]">
            <Clock className="h-4 w-4" /> Published Response SLA
          </div>
          <p className="text-xs text-[#F4F7F6]">
            <strong>Target 24 hours</strong> acknowledgement
          </p>
          <p className="text-xs text-[#C8D5D0]">
            <strong>Target 15 days</strong> resolution — well within the 90-day statutory cap under
            Rule 14(3).
          </p>
        </div>
      </div>

      {/* Request Form */}
      <section className="space-y-4 pt-1">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-[#E5C76B]" />
          <h2 className="text-base font-semibold text-[#F4F7F6]">Submit a Request or Report</h2>
        </div>

        {submittedRef ? (
          <div className="rounded-2xl border border-[#34D399]/[0.28] bg-[#34D399]/[0.12] p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#34D399]">
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              <span>Request draft created · Ref #{submittedRef}</span>
            </div>
            <p className="text-xs leading-relaxed text-[#D7E0DD]">
              Your request details have been saved in this browser for Phase 2 backend sync. To
              ensure immediate tracking by our Grievance Officer today, please send a copy via
              email using the button below.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <a
                href={mailtoHref}
                className="ui-btn-primary h-10 px-4 text-xs"
              >
                <Mail className="h-3.5 w-3.5" />
                <span>Send to {GRIEVANCE_EMAIL}</span>
              </a>
              <button
                type="button"
                onClick={resetForm}
                className="inline-flex h-10 items-center rounded-xl border border-white/[0.12] bg-white/[0.04] px-4 text-xs font-semibold text-[#F4F7F6] hover:bg-white/[0.08]"
              >
                Submit Another
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            {error && (
              <p
                role="alert"
                className="rounded-xl border border-rose-500/35 bg-rose-950/40 px-4 py-2.5 text-xs text-rose-200"
              >
                {error}
              </p>
            )}

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#9CA3AF]">Request Type</span>
              <select
                value={requestType}
                onChange={(e) => setRequestType(e.target.value)}
                className="ui-input bg-[#0B1115]"
              >
                {REQUEST_TYPES.map((item) => (
                  <option key={item.value} value={item.value} className="bg-[#0B1115] text-[#F4F7F6]">
                    {item.label}
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[#9CA3AF]">Your Name</span>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Full name"
                  className="ui-input"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[#9CA3AF]">Email or Phone</span>
                <input
                  type="text"
                  required
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder="name@example.com or +91..."
                  className="ui-input"
                />
              </label>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#9CA3AF]">
                SmartTap Slot / Hub Code (optional)
              </span>
              <input
                type="text"
                value={slotRef}
                onChange={(e) => setSlotRef(e.target.value)}
                placeholder="e.g. pt-004"
                className="ui-input"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#9CA3AF]">Details</span>
              <textarea
                rows={4}
                required
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="Describe your access/correction/erasure request, complaint, content report, or nominee details..."
                className="w-full rounded-xl border border-white/[0.08] bg-[#0B1115]/90 px-4 py-3 text-sm text-[#F4F7F6] placeholder:text-[#9CA3AF]/70 focus:border-[#D4AF37]/65 focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/15"
              />
            </label>

            <button type="submit" className="ui-btn-primary w-full sm:w-auto px-6">
              <Send className="h-4 w-4" />
              <span>Prepare &amp; Submit Request</span>
            </button>
            <p className="text-xs text-[#9CA3AF]">
              We use the details above only to verify and respond to your request.
            </p>
          </form>
        )}
      </section>
    </LegalShell>
  );
}
