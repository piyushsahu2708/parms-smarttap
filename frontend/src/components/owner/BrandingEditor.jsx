import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Image as ImageIcon,
  Save,
  Sparkles,
  Star,
  ExternalLink,
  Eye,
  Plus,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import api from "@/api";

function resolveApiPath(path) {
  const base = (api?.defaults?.baseURL || "").replace(/\/+$/, "");
  const clean = path.startsWith("/") ? path : `/${path}`;
  if (base.endsWith("/api")) return clean;
  return clean.startsWith("/api/") ? clean : `/api${clean}`;
}

export default function BrandingEditor({ shop, onSaved }) {
  const initialBranding = shop?.branding || {};
  const [form, setForm] = useState({
    name: shop?.name || "",
    category: shop?.category || shop?.business_category || "Local Business",
    google_review_url: shop?.google_review_url || "",
    banner_url: initialBranding.banner_url || shop?.banner_url || "",
    logo_url: initialBranding.logo_url || shop?.logo_url || "",
    promo_text: initialBranding.promo_text || shop?.offer_banner || "",
    white_label_footer: Boolean(shop?.white_label_footer),
    require_phone_on_review: Boolean(initialBranding.require_phone_on_review),
    review_templates:
      Array.isArray(initialBranding.review_templates) &&
      initialBranding.review_templates.length > 0
        ? initialBranding.review_templates.slice(0, 4)
        : [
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
          ],
  });
  const [saving, setSaving] = useState(false);
  const [previewBannerErr, setPreviewBannerErr] = useState(false);
  const [previewLogoErr, setPreviewLogoErr] = useState(false);

  useEffect(() => {
    setPreviewBannerErr(false);
  }, [form.banner_url]);

  useEffect(() => {
    setPreviewLogoErr(false);
  }, [form.logo_url]);

  const handleTemplateChange = (idx, field, value) => {
    setForm((prev) => {
      const next = [...prev.review_templates];
      next[idx] = { ...next[idx], [field]: value };
      return { ...prev, review_templates: next };
    });
  };

  const addTemplate = () => {
    if (form.review_templates.length >= 4) {
      toast.error("Maximum 4 review templates allowed.");
      return;
    }
    setForm((prev) => ({
      ...prev,
      review_templates: [
        ...prev.review_templates,
        {
          id: `tpl_${Date.now()}`,
          label: `Option ${prev.review_templates.length + 1}`,
          text: "",
        },
      ],
    }));
  };

  const removeTemplate = (idx) => {
    if (form.review_templates.length <= 1) {
      toast.error("At least 1 template is required.");
      return;
    }
    setForm((prev) => ({
      ...prev,
      review_templates: prev.review_templates.filter((_, i) => i !== idx),
    }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: form.name,
        category: form.category,
        google_review_url: form.google_review_url,
        white_label_footer: form.white_label_footer,
        branding: {
          banner_url: form.banner_url,
          logo_url: form.logo_url,
          promo_text: form.promo_text,
          require_phone_on_review: form.require_phone_on_review,
          review_templates: form.review_templates.filter((t) => t.text.trim()),
        },
      };

      const res = await api.patch(
        resolveApiPath(`/owner/shops/${encodeURIComponent(shop?.code || "pt-003")}/branding/`),
        payload
      );
      toast.success("Branding & review templates saved! QR/NFC URL stays unchanged.");
      if (onSaved) onSaved(res?.data || payload);
    } catch {
      localStorage.setItem(
        `parms_branding_draft_${shop?.code || "pt-003"}`,
        JSON.stringify(form)
      );
      toast.success("Saved locally (draft). Backend sync pending.");
      if (onSaved) onSaved(form);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left: Editor Form */}
      <form onSubmit={handleSave} className="lg:col-span-7 space-y-5">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <ImageIcon className="h-4 w-4" /> Shop Branding &amp; Links
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">Shop Name</label>
                <Input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Omkar Cafe"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">Category</label>
                <Input
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  placeholder="Cafe / Salon / Clinic"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">
                Google Review Direct URL
              </label>
              <Input
                type="url"
                value={form.google_review_url}
                onChange={(e) => setForm({ ...form, google_review_url: e.target.value })}
                placeholder="https://g.page/r/..."
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">
                  Banner Image URL (Full image shown)
                </label>
                <Input
                  type="url"
                  value={form.banner_url}
                  onChange={(e) => setForm({ ...form, banner_url: e.target.value })}
                  placeholder="https://..."
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">Logo Image URL</label>
                <Input
                  type="url"
                  value={form.logo_url}
                  onChange={(e) => setForm({ ...form, logo_url: e.target.value })}
                  placeholder="https://..."
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">
                Promo / Welcome Text
              </label>
              <Input
                value={form.promo_text}
                onChange={(e) => setForm({ ...form, promo_text: e.target.value })}
                placeholder="Show your review for 10% off next visit!"
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t">
              <div className="flex items-center gap-2.5">
                <Switch
                  checked={form.require_phone_on_review}
                  onCheckedChange={(v) =>
                    setForm({ ...form, require_phone_on_review: v })
                  }
                />
                <span className="text-xs font-medium">
                  Require WhatsApp number on ReviewHelper
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                <Switch
                  checked={form.white_label_footer}
                  onCheckedChange={(v) =>
                    setForm({ ...form, white_label_footer: v })
                  }
                />
                <span className="text-xs font-medium">Hide &quot;Powered by Parms&quot; footer</span>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3 flex flex-row items-center justify-between">
            <CardTitle className="text-base flex items-center gap-2">
              <Sparkles className="h-4 w-4" /> Review Templates ({form.review_templates.length}/4)
            </CardTitle>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={addTemplate}
              disabled={form.review_templates.length >= 4}
            >
              <Plus className="h-3.5 w-3.5 mr-1" /> Add
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            {form.review_templates.map((tpl, idx) => (
              <div key={tpl.id || idx} className="rounded-xl border p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <Input
                    value={tpl.label}
                    onChange={(e) => handleTemplateChange(idx, "label", e.target.value)}
                    placeholder="Chip label (e.g. Friendly)"
                    className="h-8 text-xs font-medium"
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8 shrink-0 text-destructive"
                    onClick={() => removeTemplate(idx)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
                <Textarea
                  value={tpl.text}
                  onChange={(e) => handleTemplateChange(idx, "text", e.target.value)}
                  rows={2}
                  placeholder="Write pre-filled review text..."
                  className="text-xs"
                />
              </div>
            ))}
          </CardContent>
        </Card>

        <Button type="submit" disabled={saving} className="w-full sm:w-auto">
          <Save className="h-4 w-4 mr-2" />
          {saving ? "Saving..." : "Save Branding & Templates"}
        </Button>
      </form>

      {/* Right: Live Mobile Preview */}
      <div className="lg:col-span-5">
        <div className="sticky top-4 space-y-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Eye className="h-3.5 w-3.5" /> Live /r/{shop?.code || "pt-003"} Preview
            </span>
            <a
              href={`/r/${shop?.code || "pt-003"}`}
              target="_blank"
              rel="noreferrer"
              className="text-xs text-primary hover:underline flex items-center gap-1"
            >
              Open Live <ExternalLink className="h-3 w-3" />
            </a>
          </div>

          <div className="mx-auto w-full max-w-[340px] rounded-[28px] border-4 border-slate-900 bg-slate-50 overflow-hidden shadow-xl">
            <div className="w-full bg-slate-950 flex items-center justify-center overflow-hidden">
              {form.banner_url && !previewBannerErr ? (
                <img
                  src={form.banner_url}
                  alt="Banner preview"
                  onError={() => setPreviewBannerErr(true)}
                  className="max-h-[210px] w-full object-contain bg-slate-950"
                />
              ) : (
                <div className="h-28 w-full bg-gradient-to-r from-slate-900 to-slate-700" />
              )}
            </div>

            <div className="p-4 pt-0 space-y-3">
              <div className="-mt-7 flex items-end justify-between gap-2">
                <div className="relative z-10 h-14 w-14 rounded-2xl border-4 border-white bg-white shadow overflow-hidden flex items-center justify-center shrink-0">
                  {form.logo_url && !previewLogoErr ? (
                    <img
                      src={form.logo_url}
                      alt="Logo preview"
                      onError={() => setPreviewLogoErr(true)}
                      className="h-full w-full object-contain p-1"
                    />
                  ) : (
                    <span className="font-bold text-slate-800">
                      {(form.name || "P").slice(0, 1).toUpperCase()}
                    </span>
                  )}
                </div>
                <Badge variant="secondary" className="text-[10px] capitalize">
                  {form.category}
                </Badge>
              </div>

              <div>
                <h3 className="font-semibold text-slate-900 leading-tight">
                  {form.name || "Your Shop Name"}
                </h3>
                <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                  {form.promo_text || "How was your experience today? Tap a star."}
                </p>
              </div>

              <div className="grid grid-cols-5 gap-1.5">
                {[1, 2, 3, 4, 5].map((n) => (
                  <div
                    key={n}
                    className="h-9 rounded-lg border border-amber-400 bg-amber-50 flex items-center justify-center"
                  >
                    <Star className="h-4 w-4 fill-amber-400 text-amber-500" />
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-1">
                {form.review_templates.map((tpl, i) => (
                  <span
                    key={tpl.id || i}
                    className="rounded-full bg-slate-900 text-white px-2.5 py-1 text-[10px] font-medium"
                  >
                    {tpl.label || `Option ${i + 1}`}
                  </span>
                ))}
              </div>

              <div className="rounded-xl border bg-white p-2.5 text-[11px] text-slate-700 leading-relaxed">
                {form.review_templates[0]?.text || "Sample review text appears here..."}
              </div>

              <div className="rounded-xl bg-slate-900 text-white text-center py-2 text-xs font-semibold">
                Copy &amp; Open Google Review
              </div>

              {!form.white_label_footer && (
                <div className="text-center text-[10px] text-slate-400 pt-1">
                  Powered by Parms SmartTap
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}