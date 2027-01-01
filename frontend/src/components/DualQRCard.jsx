import { Check, Copy, Download, Link2 } from 'lucide-react';
import { useState } from 'react';
import SmartTapHexEmblem from './SmartTapHexEmblem';

export default function DualQRCard({
  shopName = 'Parms Merchant',
  slotCode = 'pt-001',
  hubUrl = '',
  reviewUrl = '',
}) {
  const [copied, setCopied] = useState('');

  const code = String(slotCode || 'pt-001').toLowerCase();
  const safeHubUrl = hubUrl || `https://parms-smarttap.vercel.app/s/${code}`;
  const safeReviewUrl = reviewUrl || `https://parms-smarttap.onrender.com/api/hub/${code}/review/`;

  const reviewQrSrc = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&margin=10&data=${encodeURIComponent(
    safeReviewUrl
  )}`;
  const hubQrSrc = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&margin=10&data=${encodeURIComponent(
    safeHubUrl
  )}`;

  const handleCopy = async (text, key) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied(''), 1500);
    } catch {
      // ignore
    }
  };

  const cards = [
    {
      key: 'review',
      badge: 'QR 1 · Direct Google Review',
      badgeClass: 'bg-[#10B981]/14 text-[#34D399] border-[#10B981]/35',
      url: safeReviewUrl,
      src: reviewQrSrc,
      fileName: `parms-${code}-review-qr.png`,
    },
    {
      key: 'hub',
      badge: 'QR 2 · Social & Info Hub',
      badgeClass: 'bg-sky-500/14 text-sky-300 border-sky-400/35',
      url: safeHubUrl,
      src: hubQrSrc,
      fileName: `parms-${code}-hub-qr.png`,
    },
  ];

  const displayShopName = String(shopName || 'Parms Merchant')
    .trim()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase());

  return (
    <div className="w-full overflow-hidden rounded-2xl border border-[#D4AF37]/20 bg-[#0A1412]/90 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-bold text-[#F4F7F6] truncate">Dual-QR Print Kit</div>
          <div className="text-xs text-[#9FB0AA] truncate">
            {displayShopName} · Slot <span className="text-[#34D399] font-semibold">{code}</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4">
        {cards.map((item) => (
          <div
            key={item.key}
            className="flex min-w-0 flex-col justify-between rounded-2xl border border-[#D4AF37]/22 bg-[rgba(11,24,20,0.88)] p-4 space-y-3"
          >
            <div className="space-y-3">
              <span
                className={`type-caption inline-flex w-fit rounded-full border px-3 py-1 ${item.badgeClass}`}
              >
                {item.badge}
              </span>

              {/* High-contrast scannable QR tile with subtle centered gold hexagon mark */}
              <div className="relative mx-auto flex aspect-square w-full max-w-[176px] items-center justify-center overflow-hidden rounded-2xl border border-[#D4AF37]/35 bg-[#F4F7F6] p-2.5 shadow-inner">
                <img
                  src={item.src}
                  alt={item.badge}
                  width={156}
                  height={156}
                  loading="lazy"
                  decoding="async"
                  className="block h-full w-full object-contain"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute flex h-8 w-8 items-center justify-center rounded-lg border border-[#D4AF37]/60 bg-[#0A2820] shadow-md"
                >
                  <SmartTapHexEmblem size={22} showWaves={false} />
                </span>
              </div>

              <div className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#06100D] px-3 py-2 text-xs text-[#9FB0AA]">
                <Link2 className="h-3.5 w-3.5 shrink-0 text-[#9FB0AA]" />
                <span className="min-w-0 truncate">{item.url}</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleCopy(item.url, item.key)}
                className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-white/[0.12] bg-[#0A1412] text-xs font-semibold text-[#F4F7F6] transition hover:border-[#D4AF37]/45"
              >
                {copied === item.key ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#34D399]" /> Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" /> Copy URL
                  </>
                )}
              </button>

              <a
                href={item.src}
                download={item.fileName}
                className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl bg-[#10B981] text-xs font-bold text-[#06100D] transition hover:bg-[#34D399]"
              >
                <Download className="h-3.5 w-3.5" /> Download PNG
              </a>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
