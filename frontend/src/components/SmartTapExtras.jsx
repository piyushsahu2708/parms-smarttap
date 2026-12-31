import React, { useEffect, useState } from "react";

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

export default function SmartTapExtras({ shop }) {
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [showIosTip, setShowIosTip] = useState(false);

  useEffect(() => {
    const handler = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  if (!shop) return null;

  // 1. One-Tap Save Contact (.vcf vCard)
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
  };

  // 2. Save Card to Home Screen (PWA)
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
  const images = shop.gallery_images || [];

  return (
    <div className="space-y-4 mt-4 text-white">
      {/* Save Contact + Add to Home Screen */}
      <div className="space-y-2">
        <button
          type="button"
          onClick={handleSaveContact}
          className="w-full py-3.5 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-bold text-sm shadow-lg transition flex items-center justify-center gap-2"
        >
          <span>📇</span> Save Contact (Number + Card Links)
        </button>

        <button
          type="button"
          onClick={handleInstallCard}
          className="w-full py-2.5 px-4 rounded-xl border border-amber-400/40 bg-emerald-950/60 hover:bg-emerald-900/60 text-amber-200 text-xs font-medium transition"
        >
          📲 Save Card to Home Screen
        </button>

        {showIosTip && (
          <p className="text-[11px] text-center text-amber-200/80 bg-black/40 p-2 rounded-lg">
            iPhone / browser mein <b>Share → Add to Home Screen</b> tap karke is card ko app ki tarah save karein.
          </p>
        )}
      </div>

      {/* 3. Featured Reels & Videos (Max 3) */}
      {videos.length > 0 && (
        <div className="space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-300">
            Featured Reels &amp; Videos
          </h3>
          <div className="grid grid-cols-1 gap-3">
            {videos.map((item, idx) => {
              const url = typeof item === "string" ? item : item.url;
              const title = typeof item === "string" ? "" : item.title;
              const ytEmbed = getYouTubeEmbedUrl(url);
              const igEmbed = getInstagramEmbedUrl(url);
              const fbEmbed = getFacebookVideoEmbedUrl(url);
              const directMp4 = isDirectVideoFile(url);

              return (
                <div
                  key={idx}
                  className="rounded-xl overflow-hidden border border-amber-400/30 bg-black/50 p-2.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-amber-100 truncate">
                      {title || `Video ${idx + 1}`}
                    </p>
                    {url && (
                      <a
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="shrink-0 rounded-lg border border-amber-400/35 bg-amber-400/10 px-2 py-1 text-[10px] font-semibold text-amber-200 hover:bg-amber-400/20"
                      >
                        {igEmbed
                          ? "Open in Instagram ↗"
                          : fbEmbed
                          ? "Open on Facebook ↗"
                          : "Open ↗"}
                      </a>
                    )}
                  </div>

                  {directMp4 ? (
                    <video
                      src={url}
                      controls
                      playsInline
                      preload="metadata"
                      className="w-full max-h-[420px] rounded-lg bg-black"
                    />
                  ) : ytEmbed ? (
                    <iframe
                      src={ytEmbed}
                      title={title || `Video ${idx + 1}`}
                      className="w-full aspect-video rounded-lg"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                    />
                  ) : fbEmbed ? (
                    <iframe
                      src={fbEmbed}
                      title={title || `Facebook Video ${idx + 1}`}
                      className="w-full aspect-[9/14] max-h-[460px] rounded-lg bg-black"
                      allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share"
                      allowFullScreen
                    />
                  ) : igEmbed ? (
                    <iframe
                      src={igEmbed}
                      title={title || `Instagram Reel ${idx + 1}`}
                      className="w-full h-[440px] rounded-lg bg-white"
                      allow="autoplay; clipboard-write; encrypted-media; picture-in-picture"
                      allowFullScreen
                    />
                  ) : (
                    <a
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      className="block text-center py-3 text-xs text-amber-300 underline"
                    >
                      Open Video / Reel ↗
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 4. Photo Gallery */}
      {images.length > 0 && (
        <div className="space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-300">
            Gallery
          </h3>
          <div className="grid grid-cols-2 gap-2.5">
            {images.map((imgUrl, idx) => (
              <a
                key={idx}
                href={imgUrl}
                target="_blank"
                rel="noreferrer"
                className="block rounded-xl overflow-hidden border border-amber-400/25 bg-black/40"
              >
                <img
                  src={imgUrl}
                  alt={`${shop.name} ${idx + 1}`}
                  className="w-full h-32 object-cover hover:scale-105 transition"
                  loading="lazy"
                />
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}