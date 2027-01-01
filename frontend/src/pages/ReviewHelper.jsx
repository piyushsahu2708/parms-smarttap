import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";
import {
  Star,
  Copy,
  ExternalLink,
  CheckCircle2,
  MessageSquareWarning,
  Sparkles,
  Phone,
  ArrowLeft,
  Share2,
  ShieldCheck,
  Shuffle,
  BadgeCheck,
  MessageCircle,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { buildResponsiveImageProps } from "@/lib/imageVariants";
import { Textarea } from "@/components/ui/textarea";
import { motion } from "framer-motion";
import { normalizeMediaUrl } from "@/components/owner/BrandingEditor";
import ParmsLogoMark from "@/components/ParmsLogoMark";
import {
  ElasticReaction,
  ProgressButton,
  TabPill,
  VelocityTiltCard,
} from "@/components/motion";
import { hapticDetent } from "@/lib/haptics";

const API_BASE = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");

const DEFAULT_TEMPLATES = [
  {
    id: "friendly",
    label: "Friendly",
    text: "Great experience and super welcoming staff. Will definitely visit again!",
  },
  {
    id: "quick",
    label: "Quick & Service",
    text: "Fast service, clean place, and value for money. Loved the experience.",
  },
  {
    id: "pickup",
    label: "On-Time Pickup",
    text: "On-time pickup and smooth coordination throughout. Very reliable service.",
  },
  {
    id: "clean",
    label: "Clean & Comfortable",
    text: "Clean, comfortable, and well-maintained. Made the whole trip stress-free.",
  },
  {
    id: "helpful",
    label: "Helpful Staff",
    text: "Helpful staff who answered every question patiently. Truly appreciated.",
  },
  {
    id: "affordable",
    label: "Affordable",
    text: "Transparent and affordable pricing with zero hassle. Highly recommended.",
  },
];

const FEEDBACK_REASONS = ["Wait time", "Pricing", "Staff behavior", "Quality", "Other"];

function normalizePhone(raw) {
  const digits = (raw || "").replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

function BannerCompassOverlay() {
  return (
    <svg
      viewBox="0 0 260 160"
      fill="none"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full opacity-30"
    >
      <defs>
        <pattern id="stGrid" width="20" height="20" patternUnits="userSpaceOnUse">
          <path d="M 20 0 L 0 0 0 20" fill="none" stroke="rgba(167,243,208,0.16)" strokeWidth="0.7" />
        </pattern>
      </defs>
      <rect width="260" height="160" fill="url(#stGrid)" />
      <g transform="translate(192, 80)">
        <circle r="54" stroke="rgba(255,255,255,0.45)" strokeWidth="1" strokeDasharray="4 4" />
        <circle r="38" stroke="rgba(255,255,255,0.35)" strokeWidth="1" />
        <line x1="-64" y1="0" x2="64" y2="0" stroke="rgba(255,255,255,0.28)" strokeWidth="0.9" />
        <line x1="0" y1="-64" x2="0" y2="64" stroke="rgba(255,255,255,0.28)" strokeWidth="0.9" />
        <polygon
          points="0,-38 14,0 0,38 -14,0"
          stroke="rgba(255,255,255,0.75)"
          strokeWidth="1.2"
          fill="rgba(212,167,44,0.12)"
        />
      </g>
    </svg>
  );
}

export default function ReviewHelper() {
  const { code } = useParams();
  const slug = (code || "pt-004").trim().toLowerCase();

  const [shop, setShop] = useState(null);
  const [loading, setLoading] = useState(true);
  const [rating, setRating] = useState(5);
  const [selectedTemplateId, setSelectedTemplateId] = useState("friendly");
  const [reviewText, setReviewText] = useState(DEFAULT_TEMPLATES[0].text);
  const [phone, setPhone] = useState("");
  const [optIn, setOptIn] = useState(false);
  const [showOptionalFeedback, setShowOptionalFeedback] = useState(false);
  const [copied, setCopied] = useState(false);

  const [bannerBroken, setBannerBroken] = useState(false);
  const [logoBroken, setLogoBroken] = useState(false);

  const [feedbackReason, setFeedbackReason] = useState("Wait time");
  const [feedbackNote, setFeedbackNote] = useState("");
  const [feedbackSubmitted, setFeedbackSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const cacheKey = `parms_review_shop_${slug}`;

  const postEvent = async (eventType, extra = {}) => {
    if (!API_BASE || !slug) return;
    try {
      await fetch(`${API_BASE}/api/public/events/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: slug,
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
      if (!API_BASE || !slug) {
        setLoading(false);
        return;
      }
      try {
        const res = await fetch(`${API_BASE}/api/public/review/${encodeURIComponent(slug)}/`);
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
            code: slug,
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
  }, [cacheKey, slug]);

  const templates = useMemo(() => {
    const list = shop?.branding?.review_templates;
    if (Array.isArray(list) && list.length > 0) {
      const custom = list.slice(0, 4);
      const extras = DEFAULT_TEMPLATES.filter(
        (d) => !custom.some((c) => (c.label || "").toLowerCase() === d.label.toLowerCase())
      );
      return [...custom, ...extras].slice(0, 6);
    }
    return DEFAULT_TEMPLATES;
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

  const handleMixTemplates = () => {
    if (!templates.length) return;
    const pool = templates.map((t) => (t.text || "").trim()).filter(Boolean);
    if (!pool.length) return;
    const shuffled = [...pool].sort(() => Math.random() - 0.5);
    const mixed = shuffled.slice(0, Math.min(2, shuffled.length)).join(" ");
    setReviewText(mixed.slice(0, 400));
    setCopied(false);
    toast.success("Templates mixed!");
    postEvent("template_mix");
  };

  const handleCopyTextOnly = async () => {
    if (!reviewText.trim()) return;
    try {
      await navigator.clipboard.writeText(reviewText.trim());
      hapticDetent("success");
      setCopied(true);
      toast.success("Review text copied!");
    } catch {
      toast.error("Could not copy text.");
    }
  };

  const handleSharePage = async () => {
    const shareUrl = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({
          title: `${shop?.name || "Parms SmartTap"} — Google Review`,
          url: shareUrl,
        });
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        toast.success("Review link copied!");
      }
    } catch {
      // User cancelled share
    }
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
        hapticDetent("success");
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
            code: slug,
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
    <div className="glass-canvas-emerald min-h-screen text-[#F5ECD4] px-4 py-4 flex flex-col items-center">
      <div className="glass-emerald ambient-glow-gold w-full max-w-md space-y-4 rounded-3xl p-4">
        {/* Top verification pill */}
        <div className="flex justify-center">
          <div className="type-caption inline-flex items-center gap-1 rounded-full border border-[#34D399]/[0.28] bg-[#121B21]/75 px-4 py-1 text-emerald-200 backdrop-blur-md">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            <span>Verified Merchant · Parms SmartTap</span>
          </div>
        </div>

        {/* Navigation row */}
        <div className="flex items-center justify-between gap-2">
          <Link
            to={`/s/${encodeURIComponent(slug)}`}
            className="type-caption inline-flex h-10 items-center gap-1 rounded-full border border-[#D4A72C]/35 bg-[#10171C]/75 px-4 text-[#EFE3C2] backdrop-blur-md hover:border-[#F2D16B] transition"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Card
          </Link>

          <div className="flex items-center gap-2">
            <div className="type-caption inline-flex h-10 items-center gap-1 rounded-full border border-[#34D399]/[0.25] bg-[#10171C]/75 px-4 font-semibold text-emerald-200 backdrop-blur-md">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              <span>4.9 ★ Google Rating</span>
            </div>
            <button
              type="button"
              onClick={handleSharePage}
              aria-label="Share review link"
              className="flex h-10 w-10 items-center justify-center rounded-full border border-[#D4A72C]/35 bg-[#10171C]/75 text-[#EBD07D] backdrop-blur-md hover:border-[#F2D16B] transition"
            >
              <Share2 className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Merchant Hero Card (Layered glass + Ambient light) */}
        <VelocityTiltCard maxTilt={4}>
        <section className="glass-emerald overflow-hidden rounded-3xl">
          <div className="relative aspect-[4/3] w-full bg-gradient-to-br from-[#10171C] via-[#0E151A] to-[#0B1115] flex items-center justify-center overflow-hidden">
            <BannerCompassOverlay />
            {bannerSrc && !bannerBroken && (() => {
              const bProps = buildResponsiveImageProps(bannerSrc, null, "(max-width: 480px) 92vw, 420px");
              return (
                <img
                  src={bProps.src}
                  srcSet={bProps.srcSet}
                  sizes={bProps.sizes}
                  alt={`${shop?.name || "Shop"} banner`}
                  referrerPolicy="no-referrer"
                  decoding="async"
                  fetchPriority="high"
                  onError={() => setBannerBroken(true)}
                  className="relative z-10 h-full w-full object-cover object-[50%_18%]"
                />
              );
            })()}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-16 bg-gradient-to-t from-[#10171C] via-[#10171C]/45 to-transparent" />
          </div>

          <div className="px-4 pb-4 pt-0">
            <div className="-mt-8 mb-3 flex items-end justify-between gap-2">
              <motion.div
                layoutId={`merchant-logo-${slug}`}
                className="relative z-20 ml-1 flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border-2 border-[#D4AF37]/65 bg-[#0A1412] p-1 shadow-[0_12px_28px_rgba(0,0,0,0.45)]"
              >
                {logoSrc && !logoBroken ? (() => {
                  const lProps = buildResponsiveImageProps(logoSrc, null, "64px");
                  return (
                    <img
                      src={lProps.src}
                      srcSet={lProps.srcSet}
                      sizes={lProps.sizes}
                      alt={`${shop?.name || "Shop"} logo`}
                      width={56}
                      height={56}
                      referrerPolicy="no-referrer"
                      decoding="async"
                      onError={() => setLogoBroken(true)}
                      className="h-full w-full object-contain"
                    />
                  );
                })() : (
                  <ParmsLogoMark className="h-12 w-12" />
                )}
              </motion.div>

              <span className="type-caption inline-flex items-center gap-1 rounded-full border border-[#D4A72C]/45 bg-[#0B1115]/85 px-4 py-1 font-semibold text-[#F2D16B] capitalize">
                <span className="h-2 w-2 rounded-full border border-[#F2D16B]" />
                {shop?.category || "Travels"}
              </span>
            </div>

            <div className="flex items-start justify-between gap-2">
              <h1 className="type-display text-white">
                {loading ? "Loading..." : shop?.name || "Partner Business"}
              </h1>
              <BadgeCheck className="mt-2 h-5 w-5 shrink-0 text-[#E5C158]" />
            </div>

            <p className="type-body mt-2 text-[#BFD1C6]">
              {branding.promo_text || "How was your experience today? Tap a star to continue."}
            </p>
          </div>
        </section>
        </VelocityTiltCard>

        {/* Rate your visit + Quick Templates + Review Box */}
        <section className="glass-emerald rounded-3xl p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="type-heading text-white">Rate your visit</h2>
            <span className="type-caption rounded-full border border-[#34D399]/[0.28] bg-[#34D399]/[0.12] px-4 py-1 font-semibold text-emerald-300">
              {rating >= 4 ? "Amazing! Thank you!" : rating > 0 ? "We're listening" : "Tap 1–5 stars"}
            </span>
          </div>

          <div className="grid grid-cols-5 gap-2">
            {[1, 2, 3, 4, 5].map((value) => {
              const activeStar = value <= rating;
              return (
                <ElasticReaction
                  key={value}
                  active={activeStar}
                  onClick={() => handleSelectRating(value)}
                  aria-label={`${value} stars`}
                  className={`flex h-16 flex-col items-center justify-center rounded-2xl border transition ${
                    activeStar
                      ? "border-[#F2D16B] bg-[#162326] text-[#F2D16B] shadow-[0_0_24px_rgba(212,167,44,0.20)]"
                      : "border-[#D4A72C]/25 bg-[#0B1115]/80 text-slate-400 hover:border-[#D4A72C]/60"
                  }`}
                >
                  <Star className={`h-5 w-5 ${activeStar ? "fill-[#F2D16B] text-[#F2D16B]" : ""}`} />
                  <span className="type-caption mt-1 font-semibold text-[#EFE3C2]">{value}</span>
                </ElasticReaction>
              );
            })}
          </div>

          {isHighRating && (
            <div className="space-y-4 pt-2">
              <div className="type-caption flex items-center justify-between uppercase tracking-wider">
                <span className="inline-flex items-center gap-1 text-[#E5C158]">
                  <Sparkles className="h-4 w-4" />
                  Quick Templates
                </span>
                <button
                  type="button"
                  onClick={handleMixTemplates}
                  className="normal-case font-medium text-[#A9BEB2] hover:text-[#F2D16B]"
                >
                  Tap to mix
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                {templates.map((tpl) => {
                  const selected = tpl.id === selectedTemplateId;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => handleTemplatePick(tpl)}
                      className={`relative rounded-full border px-4 py-2 text-xs font-semibold transition ${
                        selected
                          ? "border-[#F2D16B] text-[#F7DC88] shadow-[0_0_12px_rgba(212,167,44,0.25)]"
                          : "border-[#D4A72C]/35 bg-[#0B1115] text-[#DCE8E0] hover:border-[#F2D16B]/70"
                      }`}
                    >
                      {selected && (
                        <TabPill
                          layoutId="review-template-pill"
                          className="rounded-full bg-[#243419]"
                        />
                      )}
                      <span className="relative z-10">{tpl.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Dark glass review box */}
              <div className="relative rounded-2xl border border-[#D4AF37]/45 bg-[#0A1412] p-3 text-[#F4F7F6] shadow-inner">
                <Textarea
                  value={reviewText}
                  onChange={(e) => {
                    setReviewText(e.target.value.slice(0, 400));
                    setCopied(false);
                  }}
                  rows={4}
                  placeholder="Edit your review before copying..."
                  className="resize-none border-0 bg-transparent p-0 pr-20 text-xs font-medium text-[#F4F7F6] placeholder:text-[#9FB0AA]/70 focus-visible:ring-0"
                />
                <div className="absolute right-3 top-3 flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handleMixTemplates}
                    title="Mix templates"
                    aria-label="Mix templates"
                    className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#10171C] text-[#F2D16B] hover:bg-[#18232B] transition"
                  >
                    <Shuffle className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyTextOnly}
                    title="Copy review"
                    aria-label="Copy review"
                    className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#10171C] text-white hover:bg-[#18232B] transition"
                  >
                    {copied ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <div className="text-right text-xs text-[#9BB0A3]">{reviewText.length} / 400 chars</div>

              {/* WhatsApp optional box */}
              <div className="space-y-2 rounded-2xl border border-[#D4A72C]/35 bg-[#0B1115]/90 p-3">
                <label className="flex items-center gap-2 text-xs font-medium text-[#DCE8E0]">
                  <MessageCircle className="h-4 w-4 shrink-0 text-emerald-400" />
                  <span>WhatsApp number for offers / 30-day reminders (optional)</span>
                </label>
                <div className="flex items-center overflow-hidden rounded-xl border border-[#D4A72C]/30 bg-[#0B1115]">
                  <span className="border-r border-[#D4A72C]/25 px-3 py-2 text-xs font-semibold text-[#9BB0A3]">
                    +91
                  </span>
                  <Input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="9876543210"
                    className="border-0 bg-transparent text-xs text-white placeholder:text-slate-500 focus-visible:ring-0"
                  />
                </div>
                <label className="flex items-start gap-2 text-xs text-[#B9CCC0]">
                  <input
                    type="checkbox"
                    checked={optIn}
                    onChange={(e) => setOptIn(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-400 accent-[#34D399]"
                  />
                  <span>
                    I agree to receive updates on WhatsApp from {shop?.name || "this business"}.
                  </span>
                </label>
              </div>

              <ProgressButton
                state={submitting ? "loading" : copied ? "success" : "idle"}
                onClick={handleCopyAndOpenGoogle}
                loadingLabel="Opening Google..."
                successLabel="Copied — Open Google Review"
                idleContent={
                  <>
                    <Copy className="h-4 w-4" />
                    <span>Copy &amp; Open Google Review</span>
                  </>
                }
                className="h-12 w-full rounded-2xl bg-gradient-to-r from-[#E2BE58] via-[#F2D57E] to-[#C89B2B] text-xs font-extrabold text-[#0B1115] shadow-[0_0_24px_rgba(212,167,44,0.25)] hover:brightness-105"
              />

              {shop?.google_review_url && (
                <a
                  href={shop.google_review_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => postEvent("google_click")}
                  className="flex items-center justify-center gap-1 pt-1 text-xs font-medium text-[#A9BEB2] hover:text-white transition"
                >
                  Open Google directly without copying
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}

              <button
                type="button"
                onClick={() => setShowOptionalFeedback((prev) => !prev)}
                className="mx-auto block text-xs text-[#9CA3AF] underline underline-offset-4 hover:text-[#34D399] transition"
              >
                {showOptionalFeedback
                  ? "Hide private feedback form"
                  : "Prefer to send private feedback instead?"}
              </button>
            </div>
          )}

          {(isLowRating || showOptionalFeedback) && (
            <form onSubmit={handlePrivateFeedbackSubmit} className="space-y-3 pt-1">
              {feedbackSubmitted ? (
                <div className="rounded-2xl border border-[#34D399]/[0.28] bg-[#34D399]/[0.12] p-4 text-xs text-emerald-200">
                  Thank you. Your feedback has been sent privately to {shop?.name || "the owner"}.
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-1 text-xs font-semibold text-amber-200">
                    <MessageSquareWarning className="h-4 w-4 text-amber-400" />
                    Help us improve privately
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {FEEDBACK_REASONS.map((reason) => {
                      const activeReason = feedbackReason === reason;
                      return (
                        <button
                          key={reason}
                          type="button"
                          onClick={() => setFeedbackReason(reason)}
                          className={`relative rounded-full border px-3 py-1 text-xs font-medium transition ${
                            activeReason
                              ? "border-[#F2D16B] text-[#F7DC88]"
                              : "border-[#D4A72C]/30 bg-[#0B1115] text-[#DCE8E0]"
                          }`}
                        >
                          {activeReason && (
                            <TabPill
                              layoutId="review-reason-pill"
                              className="rounded-full bg-[#243419]"
                            />
                          )}
                          <span className="relative z-10">{reason}</span>
                        </button>
                      );
                    })}
                  </div>
                  <Textarea
                    value={feedbackNote}
                    onChange={(e) => setFeedbackNote(e.target.value)}
                    rows={4}
                    placeholder="What went wrong during your visit?"
                    className="rounded-2xl border-[#D4AF37]/30 bg-[#0A1412] text-xs text-[#F4F7F6] placeholder:text-[#9FB0AA]/70"
                  />
                  <div className="flex items-center gap-2 rounded-xl border border-[#D4A72C]/30 bg-[#0B1115] px-3">
                    <Phone className="h-4 w-4 text-[#9BB0A3]" />
                    <Input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="WhatsApp number if you want a callback (optional)"
                      className="border-0 bg-transparent text-xs text-white placeholder:text-slate-500 focus-visible:ring-0"
                    />
                  </div>
                  <label className="flex items-start gap-2 text-xs text-[#B9CCC0]">
                    <input
                      type="checkbox"
                      checked={optIn}
                      onChange={(e) => setOptIn(e.target.checked)}
                      className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-400 accent-[#34D399]"
                    />
                    <span>
                      I agree to receive updates on WhatsApp from {shop?.name || "this business"}.
                    </span>
                  </label>
                  <ProgressButton
                    type="submit"
                    state={submitting ? "loading" : feedbackSubmitted ? "success" : "idle"}
                    loadingLabel="Sending..."
                    successLabel="Feedback Sent"
                    idleContent="Send Private Feedback"
                    className="h-11 w-full rounded-2xl bg-gradient-to-r from-[#E2BE58] to-[#C89B2B] text-xs font-extrabold text-[#0B1115]"
                  />
                  {shop?.google_review_url && isLowRating && (
                    <a
                      href={shop.google_review_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => postEvent("google_click")}
                      className="flex items-center justify-center gap-1 pt-1 text-xs font-medium text-[#34D399] underline underline-offset-4 hover:text-emerald-200 transition"
                    >
                      Or leave a public review directly on Google
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </>
              )}
            </form>
          )}
        </section>

        <footer className="border-t border-[#D4A72C]/25 pt-3 text-center text-xs text-[#9BB0A3] space-y-1.5">
          {!shop?.white_label_footer && (
            <div>
              Powered by <span className="font-semibold text-[#E5C158]">Parms SmartTap</span>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] text-[#9CA3AF]">
            <Link to="/privacy" className="hover:text-[#34D399] transition">Privacy</Link>
            <span aria-hidden="true" className="text-white/20">·</span>
            <Link to="/terms" className="hover:text-[#34D399] transition">Terms</Link>
            <span aria-hidden="true" className="text-white/20">·</span>
            <Link
              to={`/grievance?type=content_report&slot=${encodeURIComponent(slug)}`}
              className="hover:text-[#E5C76B] transition"
            >
              Report Content
            </Link>
          </div>
        </footer>
      </div>
    </div>
  );
}