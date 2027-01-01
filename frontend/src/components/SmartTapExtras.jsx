import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { buildResponsiveImageProps } from "@/lib/imageVariants";
import { ElasticReaction, StackRecedeShell } from "@/components/motion";
import { hapticDetent } from "@/lib/haptics";
import {
  BookmarkPlus,
  ExternalLink,
  Film,
  Images,
  Play,
  Smartphone,
  UserPlus,
  X,
} from "lucide-react";

const getYouTubeEmbedUrl = (url = "") => {
  const match = url.match(
    /(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/
  );
  return match ? `https://www.youtube.com/embed/${match[1]}` : null;
};

const getInstagramEmbedUrl = (url = "") => {
  const match = url.match(/instagram\.com\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]+)/i);
  return match ? `https://www.instagram.com/p/${match[1]}/embed/` : null;
};

const getFacebookVideoEmbedUrl = (url = "") => {
  const clean = (url || "").trim();
  const isFb =
    /(?:facebook\.com\/(?:share\/v\/|share\/r\/|reel\/|watch\/?|.*\/videos\/)|fb\.watch\/)/i.test(
      clean
    );
  if (!isFb) return null;
  const params = new URLSearchParams({
    href: clean,
    show_text: "false",
    width: "540",
  });
  return `https://www.facebook.com/plugins/video.php?${params.toString()}`;
};

const isDirectVideoFile = (url = "") =>
  /\.(mp4|webm|ogg)(\?.*)?$/i.test((url || "").trim());

const normalizeMediaSrc = (raw = "") => {
  const val = String(raw || "").trim();
  if (!val) return "";
  if (val.startsWith("data:image/")) return val;
  const fileMatch = val.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
  const queryMatch = val.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  const driveId = fileMatch?.[1] || (val.includes("drive.google.com") ? queryMatch?.[1] : "");
  if (driveId) return `https://drive.google.com/thumbnail?id=${driveId}&sz=w1200`;
  return /^https?:\/\//i.test(val) ? val : `https://${val}`;
};

export default function SmartTapExtras({ shop }) {
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [showIosTip, setShowIosTip] = useState(false);
  const [savedToast, setSavedToast] = useState("");
  const [activeEmbedIdx, setActiveEmbedIdx] = useState({});
  const [brokenGallery, setBrokenGallery] = useState({});
  const [lightboxImg, setLightboxImg] = useState(null);

  useEffect(() => {
    const handler = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  if (!shop) return null;

  const handleSaveContact = () => {
    const cleanPhone = (shop.phone || shop.whatsapp_number || "").replace(/\s+/g, "");
    const cardUrl = window.location.href;
    const waDigits = (shop.whatsapp_number || shop.phone || "").replace(/\D/g, "");

    const vCard = [
      "BEGIN:VCARD",
      "VERSION:3.0",
      `FN:${shop.name}`,
      `ORG:${shop.name}`,
      cleanPhone ? `TEL;TYPE=CELL,VOICE:${cleanPhone}` : "",
      `URL:${cardUrl}`,
      shop.website_url ? `URL;TYPE=WORK:${shop.website_url}` : "",
      `NOTE:SmartTap Card: ${cardUrl}${waDigits ? `\\nWhatsApp: https://wa.me/${waDigits}` : ""}${shop.instagram_url ? `\\nInstagram: ${shop.instagram_url}` : ""}${shop.facebook_url ? `\\nFacebook: ${shop.facebook_url}` : ""}${shop.maps_url ? `\\nMaps: ${shop.maps_url}` : ""}`,
      "END:VCARD",
    ]
      .filter(Boolean)
      .join("\r\n");

    const blob = new Blob([vCard], { type: "text/vcard;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(shop.name || "contact").replace(/\s+/g, "_")}.vcf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    hapticDetent("success");
    setSavedToast("Contact (.vcf) downloaded.");
    window.setTimeout(() => setSavedToast(""), 2000);
  };

  const handleInstallCard = async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      setDeferredPrompt(null);
    } else {
      setShowIosTip((prev) => !prev);
    }
  };

  const videos = (shop.featured_videos || []).slice(0, 3);
  const images = (shop.gallery_images || []).slice(0, 8);

  return (
    <div className="space-y-4 pt-1 text-[#F5ECD4]">
      <StackRecedeShell active={Boolean(lightboxImg)} className="space-y-4">
      {/* Save Contact + Add to Home Screen */}
      <div className="space-y-2">
        <ElasticReaction
          active={Boolean(savedToast)}
          onClick={handleSaveContact}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-b from-[#F0CE68] to-[#C89B2B] px-4 py-3.5 text-sm font-extrabold text-[#0B1115] shadow-lg transition hover:brightness-105"
        >
          <UserPlus className="h-4 w-4 shrink-0" />
          <span>Save Contact (Number + Card Links)</span>
        </ElasticReaction>

        <button
          type="button"
          onClick={handleInstallCard}
          className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#D4A72C]/45 bg-[#10171C]/82 px-4 py-3 text-xs font-semibold text-[#EFE3C2] backdrop-blur-md transition hover:border-[#F2D16B]"
        >
          <Smartphone className="h-4 w-4 shrink-0 text-[#E5C158]" />
          <span>Save Card to Home Screen</span>
        </button>

        {savedToast && (
          <p className="rounded-xl border border-[#34D399]/[0.28] bg-[#34D399]/[0.12] px-3 py-2 text-center text-xs text-emerald-200">
            {savedToast}
          </p>
        )}

        {showIosTip && (
          <p className="flex items-center justify-center gap-1 rounded-xl border border-[#D4A72C]/35 bg-[#0B1115]/90 p-2 text-center text-xs text-[#EBD07D]">
            <BookmarkPlus className="h-3.5 w-3.5 shrink-0" />
            <span>Tap Share → Add to Home Screen to save this card as an app.</span>
          </p>
        )}
      </div>

      {/* Featured Reels & Videos (Max 3) */}
      {videos.length > 0 && (
        <section className="space-y-2 rounded-3xl border border-[#D4A72C]/40 bg-[#10171C]/82 p-4 backdrop-blur-md">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1 text-xs font-bold uppercase tracking-wider text-[#E5C158]">
              <Film className="h-3.5 w-3.5" />
              Featured Reels &amp; Videos
            </h3>
            <span className="text-xs font-medium text-[#C7D6CC]">
              {videos.length} {videos.length === 1 ? "clip" : "clips"}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3">
            {videos.map((item, idx) => {
              const url = typeof item === "string" ? item : item?.url || "";
              const title = typeof item === "string" ? "" : item?.title || "";
              const ytEmbed = getYouTubeEmbedUrl(url);
              const igEmbed = getInstagramEmbedUrl(url);
              const fbEmbed = getFacebookVideoEmbedUrl(url);
              const directMp4 = isDirectVideoFile(url);
              const embedUrl = ytEmbed || fbEmbed || igEmbed;
              const isExpanded = Boolean(activeEmbedIdx[idx]);

              return (
                <div
                  key={idx}
                  className="space-y-2 overflow-hidden rounded-2xl border border-[#D4A72C]/35 bg-[#0B1115]/85 p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-xs font-bold text-white">
                      {title || `Video ${idx + 1}`}
                    </p>
                    {url && (
                      <a
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#D4A72C]/45 bg-[#121B21] px-2 py-1 text-xs font-semibold text-[#F2D16B] hover:border-[#F2D16B]"
                      >
                        <span>
                          {igEmbed
                            ? "Open in Instagram"
                            : fbEmbed
                            ? "Open on Facebook"
                            : "Open"}
                        </span>
                        <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                    )}
                  </div>

                  {directMp4 ? (
                    <video
                      src={url}
                      controls
                      playsInline
                      preload="metadata"
                      className="max-h-[420px] w-full rounded-xl bg-black"
                    />
                  ) : embedUrl && isExpanded ? (
                    <div className="space-y-2">
                      <iframe
                        src={embedUrl}
                        title={title || `Video ${idx + 1}`}
                        className={`w-full rounded-xl ${
                          ytEmbed
                            ? "aspect-video"
                            : fbEmbed
                            ? "aspect-[9/14] max-h-[440px] bg-black"
                            : "h-[420px] bg-[#0A1412]"
                        }`}
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                        allowFullScreen
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setActiveEmbedIdx((prev) => ({ ...prev, [idx]: false }))
                        }
                        className="w-full rounded-xl border border-[#D4A72C]/30 bg-[#10171C] py-2 text-xs text-[#C7D6CC] hover:text-white"
                      >
                        Hide player
                      </button>
                    </div>
                  ) : embedUrl ? (
                    <button
                      type="button"
                      onClick={() =>
                        setActiveEmbedIdx((prev) => ({ ...prev, [idx]: true }))
                      }
                      className="flex w-full items-center justify-between gap-3 rounded-xl border border-[#D4A72C]/30 bg-gradient-to-r from-[#121B21] via-[#10171C] to-[#1A2614] px-4 py-3 text-left transition hover:border-[#F2D16B]/70"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white">
                          {ytEmbed
                            ? "Play YouTube Preview"
                            : fbEmbed
                            ? "Load Facebook Video Player"
                            : "Load Instagram Reel Player"}
                        </div>
                        <div className="text-xs text-[#9BB0A3]">
                          Tap to play here or use Open above
                        </div>
                      </div>
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#E5C158] text-[#0B1115]">
                        <Play className="h-4 w-4 fill-current ml-0.5" />
                      </span>
                    </button>
                  ) : (
                    <a
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      className="block rounded-xl border border-[#D4A72C]/30 bg-[#10171C] py-2 text-center text-xs font-semibold text-[#F2D16B] underline"
                    >
                      Open Video / Reel
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Photo Gallery */}
      {images.length > 0 && (
        <section className="space-y-2 rounded-3xl border border-[#D4A72C]/40 bg-[#10171C]/82 p-4 backdrop-blur-md">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1 text-xs font-bold uppercase tracking-wider text-[#E5C158]">
              <Images className="h-3.5 w-3.5" />
              Gallery
            </h3>
            <span className="text-xs font-medium text-[#C7D6CC]">{images.length} photos</span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {images.map((rawUrl, idx) => {
              const src = normalizeMediaSrc(rawUrl);
              if (!src || brokenGallery[idx]) return null;
              const imgProps = buildResponsiveImageProps(src, null, "(max-width: 480px) 48vw, 220px");
              return (
                <motion.button
                  key={idx}
                  layoutId={`gallery-item-${idx}`}
                  type="button"
                  onClick={() => setLightboxImg({ src, alt: `${shop.name} ${idx + 1}`, idx })}
                  className="group relative aspect-[4/3] overflow-hidden rounded-2xl border border-[#D4A72C]/35 bg-[#0B1115]"
                >
                  <img
                    src={imgProps.src}
                    srcSet={imgProps.srcSet}
                    sizes={imgProps.sizes}
                    alt={`${shop.name} ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    decoding="async"
                    onError={() =>
                      setBrokenGallery((prev) => ({ ...prev, [idx]: true }))
                    }
                    className="h-full w-full object-cover object-[50%_20%] transition duration-300 group-hover:scale-105"
                  />
                </motion.button>
              );
            })}
          </div>
        </section>
      )}

      </StackRecedeShell>

      <AnimatePresence>
        {lightboxImg && (
          <motion.div
            key="lightbox-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
            onClick={() => setLightboxImg(null)}
          >
            <motion.div
              layoutId={
                typeof lightboxImg.idx === "number"
                  ? `gallery-item-${lightboxImg.idx}`
                  : undefined
              }
              className="relative max-w-md w-full overflow-hidden rounded-3xl border border-[#D4A72C]/50 bg-[#0B1115] p-2"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setLightboxImg(null)}
                aria-label="Close gallery preview"
                className="absolute right-4 top-4 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-black/70 text-white hover:bg-black"
              >
                <X className="h-4 w-4" />
              </button>
              <img
                src={lightboxImg.src}
                alt={lightboxImg.alt}
                referrerPolicy="no-referrer"
                decoding="async"
                className="max-h-[75vh] w-full rounded-2xl object-contain"
              />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}