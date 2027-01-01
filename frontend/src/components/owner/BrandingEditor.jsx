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
  Upload,
  Video,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import api from "@/api";
import { fileToWebpVariants } from "@/lib/imageVariants";

function resolveApiPath(path) {
  const base = (api?.defaults?.baseURL || "").replace(/\/+$/, "");
  const clean = path.startsWith("/") ? path : `/${path}`;
  if (base.endsWith("/api")) return clean;
  return clean.startsWith("/api/") ? clean : `/api${clean}`;
}

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
]);
const MAX_UPLOAD_INPUT_BYTES = 10 * 1024 * 1024;

export function normalizeMediaUrl(raw) {
  const val = (raw || "").trim();
  if (!val) return "";
  const low = val.toLowerCase();
  if (
    low.startsWith("data:image/png;base64,") ||
    low.startsWith("data:image/jpeg;base64,") ||
    low.startsWith("data:image/jpg;base64,") ||
    low.startsWith("data:image/webp;base64,") ||
    low.startsWith("data:image/gif;base64,")
  ) {
    return val;
  }

  if (!/^https?:\/\//i.test(val)) return "";

  const fileMatch = val.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
  const queryMatch = val.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  const driveId = fileMatch?.[1] || (val.includes("drive.google.com") ? queryMatch?.[1] : "");
  if (driveId) {
    return `https://drive.google.com/thumbnail?id=${driveId}&sz=w1600`;
  }
  return val;
}

function normalizeVideoUrl(raw) {
  const val = (raw || "").trim();
  if (!val) return "";
  if (/^https?:\/\//i.test(val)) return val;
  return `https://${val}`;
}

export default function BrandingEditor({ shop, onSaved }) {
  const initialBranding = shop?.branding || {};
  const [form, setForm] = useState({
    name: shop?.name || "",
    category: shop?.category || shop?.business_category || "Local Business",
    banner_url: initialBranding.banner_url || shop?.banner_url || "",
    logo_url: initialBranding.logo_url || shop?.logo_url || "",
    hub_bg_url: initialBranding.hub_bg_url || shop?.hub_bg_url || "",
    promo_text: initialBranding.promo_text || shop?.offer_banner || "",
    white_label_footer: Boolean(shop?.white_label_footer),
    require_phone_on_review: Boolean(initialBranding.require_phone_on_review),
    gallery_images: Array.isArray(shop?.gallery_images)
      ? shop.gallery_images
      : Array.isArray(initialBranding.gallery_images)
      ? initialBranding.gallery_images
      : [],
    featured_videos: Array.isArray(shop?.featured_videos)
      ? shop.featured_videos.slice(0, 3)
      : Array.isArray(initialBranding.featured_videos)
      ? initialBranding.featured_videos.slice(0, 3)
      : [],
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
  const [uploadingField, setUploadingField] = useState("");
  const [previewBannerErr, setPreviewBannerErr] = useState(false);
  const [previewLogoErr, setPreviewLogoErr] = useState(false);

  const resolvedBanner = normalizeMediaUrl(form.banner_url);
  const resolvedLogo = normalizeMediaUrl(form.logo_url);
  const resolvedHubBg = normalizeMediaUrl(form.hub_bg_url) || "/hub-bg.png";

  useEffect(() => {
    setPreviewBannerErr(false);
  }, [resolvedBanner]);

  useEffect(() => {
    setPreviewLogoErr(false);
  }, [resolvedLogo]);

  const handleUploadFile = async (field, file) => {
    if (!file) return;
    if (!ALLOWED_IMAGE_MIME_TYPES.has((file.type || "").toLowerCase())) {
      toast.error("Please select a JPG, PNG, WebP, or GIF image (SVG not allowed).");
      return;
    }
    if (file.size > MAX_UPLOAD_INPUT_BYTES) {
      toast.error("Image file is too large (max 10 MB).");
      return;
    }
    setUploadingField(field);
    try {
      const isLogo = field === "logo_url";
      const result = await fileToWebpVariants(
        file,
        isLogo ? { sm: 160, md: 320, lg: 512 } : { sm: 400, md: 800, lg: 1280 },
        isLogo ? 0.85 : 0.8
      );
      setForm((prev) => ({ ...prev, [field]: result.primary }));
      const fmt = result.mime === "image/webp" ? "WebP" : "JPEG";
      toast.success(
        isLogo
          ? `Logo optimized as ${fmt} (${result.widths.sm}/${result.widths.md}/${result.widths.lg}px).`
          : field === "hub_bg_url"
          ? `Card background optimized as ${fmt}.`
          : `Banner optimized as ${fmt}.`
      );
    } catch (err) {
      toast.error(err?.message || "Image upload failed.");
    } finally {
      setUploadingField("");
    }
  };

  const handleGalleryUpload = async (file) => {
    if (!file) return;
    if (!ALLOWED_IMAGE_MIME_TYPES.has((file.type || "").toLowerCase())) {
      toast.error("Please select a JPG, PNG, WebP, or GIF image (SVG not allowed).");
      return;
    }
    if (file.size > MAX_UPLOAD_INPUT_BYTES) {
      toast.error("Image file is too large (max 10 MB).");
      return;
    }
    setUploadingField("gallery");
    try {
      const result = await fileToWebpVariants(
        file,
        { sm: 320, md: 640, lg: 1024 },
        0.8
      );
      setForm((prev) => ({
        ...prev,
        gallery_images: [...prev.gallery_images, result.primary].slice(0, 8),
      }));
      toast.success(
        `Gallery photo added (${result.mime === "image/webp" ? "WebP" : "JPEG"}).`
      );
    } catch (err) {
      toast.error(err?.message || "Photo upload failed.");
    } finally {
      setUploadingField("");
    }
  };

  const addGalleryUrl = () => {
    setForm((prev) => ({
      ...prev,
      gallery_images: [...prev.gallery_images, ""].slice(0, 8),
    }));
  };

  const updateGalleryUrl = (idx, val) => {
    setForm((prev) => {
      const next = [...prev.gallery_images];
      next[idx] = val;
      return { ...prev, gallery_images: next };
    });
  };

  const removeGalleryItem = (idx) => {
    setForm((prev) => ({
      ...prev,
      gallery_images: prev.gallery_images.filter((_, i) => i !== idx),
    }));
  };

  const addVideo = () => {
    if (form.featured_videos.length >= 3) {
      toast.error("Maximum 3 Reels / YouTube / Facebook videos allowed.");
      return;
    }
    setForm((prev) => ({
      ...prev,
      featured_videos: [...prev.featured_videos, { title: "", url: "" }],
    }));
  };

  const updateVideo = (idx, field, val) => {
    setForm((prev) => {
      const next = [...prev.featured_videos];
      const current = typeof next[idx] === "string" ? { title: "", url: next[idx] } : next[idx];
      next[idx] = { ...current, [field]: val };
      return { ...prev, featured_videos: next };
    });
  };

  const removeVideo = (idx) => {
    setForm((prev) => ({
      ...prev,
      featured_videos: prev.featured_videos.filter((_, i) => i !== idx),
    }));
  };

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
    const cleanedGallery = form.gallery_images
      .map((u) => normalizeMediaUrl(u))
      .filter(Boolean)
      .slice(0, 8);
    const cleanedVideos = form.featured_videos
      .map((v) =>
        typeof v === "string"
          ? { title: "", url: normalizeVideoUrl(v) }
          : { title: (v.title || "").trim(), url: normalizeVideoUrl(v.url) }
      )
      .filter((v) => v.url)
      .slice(0, 3);

    const payload = {
      name: form.name,
      category: form.category,
      white_label_footer: form.white_label_footer,
      gallery_images: cleanedGallery,
      featured_videos: cleanedVideos,
      branding: {
        banner_url: resolvedBanner,
        logo_url: resolvedLogo,
        hub_bg_url: normalizeMediaUrl(form.hub_bg_url),
        promo_text: form.promo_text,
        require_phone_on_review: form.require_phone_on_review,
        review_templates: form.review_templates.filter((t) => t.text.trim()),
      },
    };
    try {
      const res = await api.patch(
        resolveApiPath(`/owner/shops/${encodeURIComponent(shop?.code || "pt-003")}/branding/`),
        payload
      );
      toast.success("Branding, background, gallery & videos saved! QR/NFC URL stays unchanged.");
      if (onSaved) onSaved(res?.data || payload);
    } catch {
      try {
        localStorage.setItem(
          `parms_branding_draft_${shop?.code || "pt-003"}`,
          JSON.stringify({
            ...form,
            banner_url: resolvedBanner,
            logo_url: resolvedLogo,
            hub_bg_url: normalizeMediaUrl(form.hub_bg_url),
            gallery_images: cleanedGallery,
            featured_videos: cleanedVideos,
          })
        );
      } catch {
        // ignore quota errors
      }
      toast.success("Saved locally (draft). Backend sync pending.");
      if (onSaved) onSaved(payload);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-muted-foreground">
                    Banner (Drive link or Upload)
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium hover:bg-muted">
                    <Upload className="h-3 w-3" />
                    {uploadingField === "banner_url" ? "..." : "Upload"}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleUploadFile("banner_url", e.target.files?.[0])}
                    />
                  </label>
                </div>
                <Input
                  value={form.banner_url}
                  onChange={(e) => setForm({ ...form, banner_url: e.target.value })}
                  placeholder="Paste Google Drive link or image URL"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-muted-foreground">
                    Logo (Drive link or Upload)
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium hover:bg-muted">
                    <Upload className="h-3 w-3" />
                    {uploadingField === "logo_url" ? "..." : "Upload"}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleUploadFile("logo_url", e.target.files?.[0])}
                    />
                  </label>
                </div>
                <Input
                  value={form.logo_url}
                  onChange={(e) => setForm({ ...form, logo_url: e.target.value })}
                  placeholder="Paste Google Drive link or image URL"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-muted-foreground">
                  Card Background Image (Optional · Default: hub-bg)
                </label>
                <div className="flex items-center gap-1.5">
                  {form.hub_bg_url && (
                    <button
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, hub_bg_url: "" }))}
                      className="text-[11px] text-rose-500 hover:underline"
                    >
                      Reset Default
                    </button>
                  )}
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium hover:bg-muted">
                    <Upload className="h-3 w-3" />
                    {uploadingField === "hub_bg_url" ? "..." : "Upload"}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleUploadFile("hub_bg_url", e.target.files?.[0])}
                    />
                  </label>
                </div>
              </div>
              <Input
                value={form.hub_bg_url}
                onChange={(e) => setForm({ ...form, hub_bg_url: e.target.value })}
                placeholder="Khali chhodne par default Dr. Doom (hub-bg.png) dikhega"
              />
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
                  onCheckedChange={(v) => setForm({ ...form, require_phone_on_review: v })}
                />
                <span className="text-xs font-medium">Require WhatsApp number on ReviewHelper</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Switch
                  checked={form.white_label_footer}
                  onCheckedChange={(v) => setForm({ ...form, white_label_footer: v })}
                />
                <span className="text-xs font-medium">Hide &quot;Powered by Parms&quot; footer</span>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3 flex flex-row items-center justify-between">
            <CardTitle className="text-base flex items-center gap-2">
              <Video className="h-4 w-4" /> Featured Reels / YouTube / FB ({form.featured_videos.length}/3)
            </CardTitle>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={addVideo}
              disabled={form.featured_videos.length >= 3}
            >
              <Plus className="h-3.5 w-3.5 mr-1" /> Add Video
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            {form.featured_videos.map((vid, idx) => {
              const item = typeof vid === "string" ? { title: "", url: vid } : vid;
              return (
                <div key={idx} className="rounded-xl border p-3 space-y-2">
                  <div className="flex items-center gap-2">
                    <Input
                      value={item.title || ""}
                      onChange={(e) => updateVideo(idx, "title", e.target.value)}
                      placeholder="Title (e.g., Shop Tour / Reel)"
                      className="h-8 text-xs"
                    />
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 shrink-0 text-destructive"
                      onClick={() => removeVideo(idx)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                  <Input
                    value={item.url || ""}
                    onChange={(e) => updateVideo(idx, "url", e.target.value)}
                    placeholder="Instagram Reel, YouTube, Facebook Reel/Video, or .mp4 URL"
                    className="h-8 text-xs"
                  />
                </div>
              );
            })}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3 flex flex-row items-center justify-between">
            <CardTitle className="text-base flex items-center gap-2">
              <ImageIcon className="h-4 w-4" /> Photo Gallery ({form.gallery_images.length}/8)
            </CardTitle>
            <div className="flex items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium hover:bg-muted">
                <Upload className="h-3.5 w-3.5" />
                {uploadingField === "gallery" ? "..." : "Upload"}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleGalleryUpload(e.target.files?.[0])}
                />
              </label>
              <Button type="button" size="sm" variant="outline" onClick={addGalleryUrl}>
                <Plus className="h-3.5 w-3.5 mr-1" /> URL
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {form.gallery_images.map((img, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <Input
                  value={img}
                  onChange={(e) => updateGalleryUrl(idx, e.target.value)}
                  placeholder="Image URL or uploaded photo"
                  className="h-8 text-xs"
                />
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8 shrink-0 text-destructive"
                  onClick={() => removeGalleryItem(idx)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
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

          <div className="relative mx-auto w-full max-w-[340px] rounded-[28px] border-4 border-slate-900 bg-slate-950 overflow-hidden shadow-xl">
            <img
              src={resolvedHubBg}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-35"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-b from-slate-950/45 via-slate-950/55 to-slate-950/80"
            />

            <div className="relative z-10 w-full bg-slate-950/70 flex items-center justify-center overflow-hidden">
              {resolvedBanner && !previewBannerErr ? (
                <img
                  src={resolvedBanner}
                  alt="Banner preview"
                  referrerPolicy="no-referrer"
                  onError={() => setPreviewBannerErr(true)}
                  className="max-h-[220px] w-full object-contain bg-slate-950"
                />
              ) : (
                <div className="h-28 w-full bg-gradient-to-r from-slate-900 to-slate-700" />
              )}
            </div>

            <div className="relative z-10 p-4 pt-0 space-y-3">
              <div className="-mt-7 flex items-end justify-between gap-2">
                <div className="relative z-10 h-14 w-14 rounded-2xl border-4 border-white bg-white shadow overflow-hidden flex items-center justify-center shrink-0">
                  {resolvedLogo && !previewLogoErr ? (
                    <img
                      src={resolvedLogo}
                      alt="Logo preview"
                      referrerPolicy="no-referrer"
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
                <h3 className="font-semibold text-white leading-tight">
                  {form.name || "Your Shop Name"}
                </h3>
                <p className="text-xs text-slate-200 mt-0.5 leading-relaxed">
                  {form.promo_text || "How was your experience today? Tap a star."}
                </p>
              </div>

              <div className="grid grid-cols-5 gap-1.5">
                {[1, 2, 3, 4, 5].map((n) => (
                  <div
                    key={n}
                    className="h-9 rounded-lg border border-amber-400 bg-amber-50/95 flex items-center justify-center"
                  >
                    <Star className="h-4 w-4 fill-amber-400 text-amber-500" />
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-1">
                {form.review_templates.map((tpl, i) => (
                  <span
                    key={tpl.id || i}
                    className="rounded-full bg-slate-900/90 text-white px-2.5 py-1 text-[10px] font-medium"
                  >
                    {tpl.label || `Option ${i + 1}`}
                  </span>
                ))}
              </div>

              <div className="rounded-xl border border-white/15 bg-slate-900/80 p-2.5 text-[11px] text-slate-100 leading-relaxed">
                {form.review_templates[0]?.text || "Sample review text appears here..."}
              </div>

              <div className="rounded-xl bg-amber-400 text-slate-950 text-center py-2 text-xs font-semibold">
                Copy &amp; Open Google Review
              </div>

              {!form.white_label_footer && (
                <div className="text-center text-[10px] text-slate-300 pt-1">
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