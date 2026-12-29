import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { toast } from "sonner";
import {
  Star,
  Copy,
  ExternalLink,
  CheckCircle2,
  MessageSquareWarning,
  Sparkles,
  Phone,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { normalizeMediaUrl } from "@/components/owner/BrandingEditor";

const API_BASE = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");

const DEFAULT_TEMPLATES = [
  { id: "friendly", label: "Friendly", text: "Great experience and super welcoming staff. Will definitely visit again!" },
  { id: "quick", label: "Quick & Service", text: "Fast service, clean place, and value for money. Loved the experience." },
  { id: "recommend", label: "Recommend", text: "Highly recommended for anyone looking for quality service and honest pricing." },
];

const FEEDBACK_REASONS = ["Wait time", "Pricing", "Staff behavior", "Quality", "Other"];

function normalizePhone(raw) {
  const digits = (raw || "").replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

export default function ReviewHelper() {
  const { code } = useParams();
  const [shop, setShop] = useState(null);
  const [loading, setLoading] = useState(true);
  const [rating, setRating] = useState(0);
  const [selectedTemplateId, setSelectedTemplateId] = useState("friendly");
  const [reviewText, setReviewText] = useState(DEFAULT_TEMPLATES[0].text);
  const [phone, setPhone] = useState("");
  const [optIn, setOptIn] = useState(true);
  const [copied, setCopied] = useState(false);

  const [bannerBroken, setBannerBroken] = useState(false);
  const [logoBroken, setLogoBroken] = useState(false);

  const [feedbackReason, setFeedbackReason] = useState("Wait time");
  const [feedbackNote, setFeedbackNote] = useState("");
  const [feedbackSubmitted, setFeedbackSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const cacheKey = `parms_review_shop_${code}`;

  const postEvent = async (eventType, extra = {}) => {
    if (!API_BASE || !code) return;
    try {
      await fetch(`${API_BASE}/api/public/events/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code,
          surface: "review",
          event_type: eventType,
          rating: rating || null,
          contact_phone: normalizePhone(phone) || null,
          whatsapp_opt_in: Boolean(normalizePhone(phone) && optIn),
          metadata: extra,
        }),
      });
    } catch {
      // Non-blocking telemetry
    }
  };

  useEffect(() => {
    let active = true;
    setBannerBroken(false);
    setLogoBroken(false);

    const cached = localStorage.getItem(cacheKey);
    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        setShop(parsed);
        setLoading(false);
      } catch {
        // Ignore corrupt cache
      }
    }

    async function loadShop() {
      if (!API_BASE || !code) {
        setLoading(false);
        return;
      }
      try {
        const res = await fetch(`${API_BASE}/api/public/review/${encodeURIComponent(code)}/`);
        if (!res.ok) throw new Error("Shop not found");
        const data = await res.json();
        if (!active) return;
        setShop(data);
        localStorage.setItem(cacheKey, JSON.stringify(data));
        postEvent("view");
      } catch {
        if (!active) return;
        setShop((prev) =>
          prev || {
            code,
            name: "Partner Business",
            category: "Local Business",
            google_review_url: "",
            white_label_footer: false,
            branding: {
              banner_url: "",
              logo_url: "",
              promo_text: "",
              review_templates: DEFAULT_TEMPLATES,
              require_phone_on_review: false,
            },
          }
        );
      } finally {
        if (active) setLoading(false);
      }
    }

    loadShop();
    return () => {
      active = false;
    };
  }, [code]);

  const templates = useMemo(() => {
    const list = shop?.branding?.review_templates;
    return Array.isArray(list) && list.length > 0 ? list.slice(0, 4) : DEFAULT_TEMPLATES;
  }, [shop]);

  useEffect(() => {
    const match = templates.find((t) => t.id === selectedTemplateId) || templates[0];
    if (match) {
      setSelectedTemplateId(match.id);
      setReviewText(match.text);
    }
  }, [templates]);

  const handleSelectRating = (value) => {
    setRating(value);
    setCopied(false);
    setFeedbackSubmitted(false);
    postEvent("template_select", { rating_selected: value });
  };

  const handleTemplatePick = (tpl) => {
    setSelectedTemplateId(tpl.id);
    setReviewText(tpl.text);
    setCopied(false);
    postEvent("template_select", { template_id: tpl.id });
  };

  const handleCopyAndOpenGoogle = async () => {
    const requirePhone = Boolean(shop?.branding?.require_phone_on_review);
    const normalized = normalizePhone(phone);
    if (requirePhone && normalized.length < 10) {
      toast.error("Please enter a valid WhatsApp number first.");
      return;
    }

    setSubmitting(true);
    try {
      if (reviewText.trim() && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(reviewText.trim());
        setCopied(true);
      }
      await postEvent("copy_open", { template_id: selectedTemplateId });
      toast.success("Review copied! Opening Google Review...");
      if (shop?.google_review_url) {
        window.open(shop.google_review_url, "_blank", "noopener,noreferrer");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handlePrivateFeedbackSubmit = async (e) => {
    e.preventDefault();
    if (!feedbackNote.trim()) {
      toast.error("Please share a short note so the owner can fix it.");
      return;
    }
    setSubmitting(true);
    try {
      if (API_BASE) {
        await fetch(`${API_BASE}/api/public/feedback/`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            code,
            rating,
            reason: feedbackReason,
            message: feedbackNote.trim(),
            contact_phone: normalizePhone(phone) || null,
          }),
        });
      }
      await postEvent("feedback_submit", { reason: feedbackReason });
      setFeedbackSubmitted(true);
      toast.success("Feedback sent privately to the owner.");
    } catch {
      toast.error("Could not send feedback right now. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const branding = shop?.branding || {};
  const bannerSrc = normalizeMediaUrl(branding.banner_url);
  const logoSrc = normalizeMediaUrl(branding.logo_url);
  const isHighRating = rating >= 4;
  const isLowRating = rating >= 1 && rating <= 3;

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 flex flex-col items-center px-4 py-6">
      <div className="w-full max-w-md space-y-4">
        <Card className="overflow-hidden border-slate-200/90 bg-white shadow-md rounded-2xl">
          <div className="relative w-full bg-slate-950 flex items-center justify-center overflow-hidden">
            {bannerSrc && !bannerBroken ? (
              <img
                src={bannerSrc}
                alt={`${shop?.name || "Shop"} banner`}
                referrerPolicy="no-referrer"
                onError={() => setBannerBroken(true)}
                className="w-full max-h-[340px] object-contain bg-slate-950"
              />
            ) : (
              <div className="h-36 w-full bg-gradient-to-r from-slate-900 via-slate-800 to-slate-700" />
            )}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/35 to-transparent" />
          </div>

          <CardContent className="pt-0 pb-5 px-5">
            <div className="-mt-7 mb-3 flex items-end justify-between gap-3">
              <div className="relative z-10 h-16 w-16 rounded-2xl border-4 border-white bg-white shadow-md overflow-hidden flex items-center justify-center shrink-0">
                {logoSrc && !logoBroken ? (
                  <img
                    src={logoSrc}
                    alt={`${shop?.name || "Shop"} logo`}
                    referrerPolicy="no-referrer"
                    onError={() => setLogoBroken(true)}
                    className="h-full w-full object-contain p-1"
                  />
                ) : (
                  <span className="text-lg font-bold text-slate-900">
                    {(shop?.name || "P").slice(0, 1).toUpperCase()}
                  </span>
                )}
              </div>
              <Badge
                variant="secondary"
                className="mb-1 rounded-full px-3 py-0.5 text-xs font-medium capitalize bg-slate-100 text-slate-700"
              >
                {shop?.category || "Local Business"}
              </Badge>
            </div>

            <h1 className="text-xl font-bold tracking-tight text-slate-900 leading-snug">
              {loading ? "Loading..." : shop?.name || "Partner Business"}
            </h1>
            <p className="text-sm text-slate-600 mt-1 leading-relaxed">
              {branding.promo_text || "How was your experience today? Tap a star to continue."}
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200/90 bg-white shadow-sm rounded-2xl">
          <CardHeader className="pb-2">
            <CardTitle className="text-base font-semibold text-slate-900">Rate your visit</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-5 gap-2">
              {[1, 2, 3, 4, 5].map((value) => {
                const activeStar = value <= rating;
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => handleSelectRating(value)}
                    aria-label={`${value} stars`}
                    className={`h-12 rounded-xl border flex flex-col items-center justify-center transition ${
                      activeStar
                        ? "border-amber-500 bg-amber-50 text-amber-600 shadow-xs"
                        : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
                    }`}
                  >
                    <Star className={`h-5 w-5 ${activeStar ? "fill-amber-400 text-amber-500" : ""}`} />
                    <span className="text-[11px] font-semibold mt-0.5">{value}</span>
                  </button>
                );
              })}
            </div>

            {isHighRating && (
              <div className="space-y-3 pt-1">
                <div className="flex flex-wrap gap-1.5">
                  {templates.map((tpl) => (
                    <Button
                      key={tpl.id}
                      type="button"
                      size="sm"
                      variant={tpl.id === selectedTemplateId ? "default" : "outline"}
                      onClick={() => handleTemplatePick(tpl)}
                    >
                      <Sparkles className="h-3.5 w-3.5 mr-1" />
                      {tpl.label}
                    </Button>
                  ))}
                </div>

                <Textarea
                  value={reviewText}
                  onChange={(e) => setReviewText(e.target.value)}
                  rows={4}
                  placeholder="Edit your review before copying..."
                />

                <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                    <Phone className="h-3.5 w-3.5" />
                    WhatsApp number for offers / 30-day reminders (optional)
                  </label>
                  <Input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="e.g. 9876543210"
                  />
                  {phone.trim() && (
                    <label className="flex items-center gap-2 text-xs text-slate-600">
                      <input
                        type="checkbox"
                        checked={optIn}
                        onChange={(e) => setOptIn(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                      Okay to send occasional offers or visit reminders
                    </label>
                  )}
                </div>

                <Button
                  type="button"
                  className="w-full h-11 rounded-xl font-semibold"
                  disabled={submitting}
                  onClick={handleCopyAndOpenGoogle}
                >
                  {copied ? (
                    <CheckCircle2 className="h-4 w-4 mr-2" />
                  ) : (
                    <Copy className="h-4 w-4 mr-2" />
                  )}
                  {copied ? "Copied — Open Google Review" : "Copy & Open Google Review"}
                </Button>

                {shop?.google_review_url && (
                  <a
                    href={shop.google_review_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => postEvent("google_click")}
                    className="flex items-center justify-center gap-1 text-xs text-slate-500 hover:text-slate-800 pt-1"
                  >
                    Open Google directly without copying
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            )}

            {isLowRating && (
              <form onSubmit={handlePrivateFeedbackSubmit} className="space-y-3 pt-1">
                {feedbackSubmitted ? (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
                    Thank you. Your feedback has been sent privately to {shop?.name || "the owner"}.
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-1.5 text-sm font-medium text-slate-800">
                      <MessageSquareWarning className="h-4 w-4 text-amber-600" />
                      Help us improve privately
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {FEEDBACK_REASONS.map((reason) => (
                        <Button
                          key={reason}
                          type="button"
                          size="sm"
                          variant={feedbackReason === reason ? "default" : "outline"}
                          onClick={() => setFeedbackReason(reason)}
                        >
                          {reason}
                        </Button>
                      ))}
                    </div>
                    <Textarea
                      value={feedbackNote}
                      onChange={(e) => setFeedbackNote(e.target.value)}
                      rows={4}
                      placeholder="What went wrong during your visit?"
                    />
                    <Input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="WhatsApp number if you want a callback (optional)"
                    />
                    <Button type="submit" className="w-full h-11 rounded-xl font-semibold" disabled={submitting}>
                      {submitting ? "Sending..." : "Send Private Feedback"}
                    </Button>
                  </>
                )}
              </form>
            )}
          </CardContent>
        </Card>

        {!shop?.white_label_footer && (
          <footer className="text-center text-xs text-slate-400 pt-1">
            Powered by <span className="font-medium text-slate-600">Parms SmartTap</span>
          </footer>
        )}
      </div>
    </div>
  );
}