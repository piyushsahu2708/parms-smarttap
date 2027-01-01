import { Check, Copy, Download } from 'lucide-react';
import { useState } from 'react';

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
      badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
      btnClass: 'bg-emerald-500 text-slate-950 hover:bg-emerald-400',
      url: safeReviewUrl,
      src: reviewQrSrc,
      fileName: `parms-${code}-review-qr.png`,
    },
    {
      key: 'hub',
      badge: 'QR 2 · Social & Info Hub',
      badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/35',
      btnClass: 'bg-sky-500 text-slate-950 hover:bg-sky-400',
      url: safeHubUrl,
      src: hubQrSrc,
      fileName: `parms-${code}-hub-qr.png`,
    },
  ];

  return (
    <div className="w-full overflow-hidden rounded-2xl border border-slate-800 bg-[#070D17] p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-bold text-white truncate">Dual-QR Print Kit</div>
          <div className="text-xs text-slate-400 truncate">
            {shopName} · Slot <span className="text-emerald-300 font-semibold">{code}</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {cards.map((item) => (
          <div
            key={item.key}
            className="flex min-w-0 flex-col justify-between rounded-xl border border-slate-800 bg-[#0E1726] p-3 space-y-2.5"
          >
            <div className="space-y-2">
              <span
                className={`inline-flex w-fit rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${item.badgeClass}`}
              >
                {item.badge}
              </span>

              <div className="flex items-center justify-center rounded-xl bg-white p-2.5 overflow-hidden aspect-square max-w-[164px] mx-auto w-full">
                <img
                  src={item.src}
                  alt={item.badge}
                  width={144}
                  height={144}
                  loading="lazy"
                  decoding="async"
                  className="block h-36 w-36 max-w-full object-contain"
                />
              </div>

              <div className="truncate rounded-lg bg-[#070D17] px-2.5 py-1.5 text-[11px] text-slate-300">
                {item.url}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleCopy(item.url, item.key)}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-700 bg-[#121E30] py-2 text-[11px] font-semibold text-white hover:border-slate-500"
              >
                {copied === item.key ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" /> Copied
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
                className={`inline-flex items-center justify-center gap-1 rounded-lg py-2 text-[11px] font-bold ${item.btnClass}`}
              >
                <Download className="h-3.5 w-3.5" /> PNG
              </a>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}