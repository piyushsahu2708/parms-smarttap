import { useEffect, useState } from "react";
import { toast } from "sonner";
import { MessageCircle, CheckCircle2, Clock, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import api from "@/api";
import { EmptyState, ListSkeleton } from "@/components/PageSkeletons";

function resolveApiPath(path) {
  const base = (api?.defaults?.baseURL || "").replace(/\/+$/, "");
  const clean = path.startsWith("/") ? path : `/${path}`;
  if (base.endsWith("/api")) return clean;
  return clean.startsWith("/api/") ? clean : `/api${clean}`;
}

const DEMO_DUE = [
  {
    id: "demo-1",
    name: "Rahul Verma",
    phone_normalized: "919876543210",
    last_visit_at: "2026-11-20",
    days_since: 37,
    followup_status: "due",
  },
  {
    id: "demo-2",
    name: "Sneha Joshi",
    phone_normalized: "919812345678",
    last_visit_at: "2026-11-12",
    days_since: 45,
    followup_status: "due",
  },
];

export default function FollowupDueList({ shop }) {
  const [contacts, setContacts] = useState([]);
  const [loading, setLoading] = useState(true);

  const loadDue = async () => {
    setLoading(true);
    try {
      const res = await api.get(
        resolveApiPath(`/owner/shops/${encodeURIComponent(shop?.code || "pt-003")}/followups/due/`)
      );
      const data = res?.data;
      setContacts(Array.isArray(data) ? data : (Array.isArray(data?.results) ? data.results : []));
    } catch {
      setContacts(DEMO_DUE);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDue();
  }, [shop?.code]);

  const buildWaLink = (customer) => {
    const first = (customer.name || "there").split(" ")[0];
    const shopName = shop?.name || "our shop";
    const text = encodeURIComponent(
      `Hi ${first}! We missed you at ${shopName}. Show this message on your next visit for a special returning-customer offer!`
    );
    return `https://wa.me/${customer.phone_normalized}?text=${text}`;
  };

  const markSent = async (customer) => {
    try {
      await api.post(
        resolveApiPath(`/owner/followups/${encodeURIComponent(customer.id)}/mark-sent/`)
      );
    } catch {
      // Allow local state update while backend endpoint is pending
    }
    setContacts((prev) =>
      prev.map((c) => (c.id === customer.id ? { ...c, followup_status: "sent" } : c))
    );
    toast.success(`Marked ${customer.name || customer.phone_normalized} as Sent.`);
  };

  return (
    <section className="rounded-3xl border border-[#D4AF37]/24 bg-[rgba(11,24,20,0.84)] p-4 sm:p-5 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(229,199,107,0.12)] space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-[#F4F7F6] flex items-center gap-2">
            <Clock className="h-4 w-4 text-[#E5C76B]" /> 30-Day Due Follow-Ups
          </h2>
          <p className="text-xs text-[#9FB0AA] mt-0.5">
            Customers who haven&apos;t visited in 30+ days (1-click WhatsApp outreach)
          </p>
        </div>
        <button
          type="button"
          onClick={loadDue}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/[0.12] bg-[#0A1412] px-3 text-xs font-semibold text-[#F4F7F6] transition hover:border-[#D4AF37]/45"
        >
          <RefreshCw className={`h-3.5 w-3.5 text-[#34D399] ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      <div className="space-y-2.5">
        {loading ? (
          <ListSkeleton rows={3} rowClassName="h-14" />
        ) : contacts.length === 0 ? (
          <EmptyState
            title="No 30-day followups due today"
            description="Check back tomorrow or refresh to pull newly due customer visits."
            actionLabel="Refresh list"
            onAction={loadDue}
          />
        ) : (
          contacts.map((c) => (
            <div
              key={c.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#0A1412] p-3.5"
            >
              <div className="space-y-0.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-[#F4F7F6]">
                    {c.name || "Customer"}
                  </span>
                  <Badge
                    variant="outline"
                    className={
                      c.followup_status === "sent"
                        ? "border-white/15 bg-white/[0.06] text-[#9FB0AA]"
                        : "border-[#D4AF37]/35 bg-[#D4AF37]/14 text-[#E5C76B]"
                    }
                  >
                    {c.followup_status === "sent" ? "Sent" : `${c.days_since || 30}+ days`}
                  </Badge>
                </div>
                <p className="text-xs text-[#9FB0AA] tabular-nums">
                  +{c.phone_normalized} · Last visit: {c.last_visit_at || "N/A"}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={buildWaLink(c)}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => markSent(c)}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#10B981] px-3.5 text-xs font-bold text-[#06100D] transition hover:bg-[#34D399]"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  WhatsApp
                </a>
                {c.followup_status !== "sent" && (
                  <button
                    type="button"
                    onClick={() => markSent(c)}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-xl border border-white/[0.12] bg-white/[0.04] px-3 text-xs font-semibold text-[#F4F7F6] transition hover:border-[#10B981]/45"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#34D399]" />
                    Done
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
