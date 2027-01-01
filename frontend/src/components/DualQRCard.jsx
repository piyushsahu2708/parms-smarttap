import { Check, Copy, Download, Link2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import ScannableQrCanvas from './ScannableQrCanvas';
import { downloadScannableQrPng, normalizeQrUrl } from '@/lib/qrUtils';

export default function DualQRCard({
  shopName = 'Parms Merchant',
  slotCode = 'pt-001',
  hubUrl = '',
  reviewUrl = '',
  showCenterLogo,
  onToggleCenterLogo,
}) {
  const [copied, setCopied] = useState('');
  const [downloadingKey, setDownloadingKey] = useState('');
  const [localShowLogo, setLocalShowLogo] = useState(true);

  const isControlled = typeof showCenterLogo === 'boolean';
  const effectiveShowLogo = isControlled ? showCenterLogo : localShowLogo;
  const setLogoMode = (next) => {
    if (isControlled) onToggleCenterLogo?.(next);
    else setLocalShowLogo(next);
  };

  const code = String(slotCode || '')
    .trim()
    .toLowerCase();
  const safeCode = code && code !== 'undefined' && code !== 'null' ? code : 'pt-001';
  const configuredOrigin = (import.meta.env.VITE_PUBLIC_HUB_ORIGIN || '').replace(/\/+$/, '');
  const runtimeOrigin =
    configuredOrigin ||
    (typeof window !== 'undefined' ? window.location.origin : 'https://parms-smarttap.vercel.app');

  const safeHubUrl = normalizeQrUrl(hubUrl, `${runtimeOrigin}/s/${safeCode}`);
  const safeReviewUrl = normalizeQrUrl(
    reviewUrl,
    `https://parms-smarttap.onrender.com/api/hub/${safeCode}/review/`
  );

  const handleCopy = async (text, key) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      toast.success(key === 'hub' ? 'Social Hub URL copied.' : 'Review URL copied.');
      window.setTimeout(() => setCopied(''), 1500);
    } catch {
      toast.error('Clipboard copy blocked on this browser.');
    }
  };

  const handleDownload = async (item) => {
    if (!item.url || downloadingKey) return;
    setDownloadingKey(item.key);
    try {
      const ok = await downloadScannableQrPng(item.url, item.fileName, {
        showCenterLogo: effectiveShowLogo,
      });
      if (ok) toast.success(`Downloaded ${item.fileName}`);
      else toast.error('Could not generate PNG for this URL.');
    } catch {
      toast.error('Failed to export QR PNG.');
    } finally {
      setDownloadingKey('');
    }
  };

  const cards = [
    {
      key: 'review',
      badge: 'QR 1 · Direct Google Review',
      badgeClass: 'bg-[#10B981]/14 text-[#34D399] border-[#10B981]/35',
      url: safeReviewUrl,
      fileName: `parms-${safeCode}-review-qr.png`,
    },
    {
      key: 'hub',
      badge: 'QR 2 · Social & Info Hub',
      badgeClass: 'bg-sky-500/14 text-sky-300 border-sky-400/35',
      url: safeHubUrl,
      fileName: `parms-${safeCode}-hub-qr.png`,
    },
  ];

  const displayShopName = String(shopName || 'Parms Merchant')
    .trim()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase());

  return (
    <div className="w-full min-w-0 max-w-full overflow-hidden rounded-2xl border border-[#D4AF37]/20 bg-[#0A1412]/90 p-3.5 sm:p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-bold text-[#F4F7F6] truncate">Dual-QR Print Kit</div>
          <div className="text-xs text-[#9FB0AA] truncate">
            {displayShopName} · Slot <span className="text-[#34D399] font-semibold">{safeCode}</span>
          </div>
        </div>

        {/* Logo: Compact | Off toggle */}
        <div
          role="group"
          aria-label="QR center logo mode"
          className="inline-flex shrink-0 items-center rounded-xl border border-[#D4AF37]/22 bg-[#06100D] p-0.5 text-[11px] font-semibold"
        >
          <span className="px-2 text-[#9FB0AA] hidden min-[370px]:inline">Logo:</span>
          <button
            type="button"
            aria-pressed={effectiveShowLogo}
            onClick={() => setLogoMode(true)}
            className={`min-h-[30px] rounded-lg px-2.5 transition ${
              effectiveShowLogo
                ? 'bg-[#10B981]/18 text-[#34D399] border border-[#10B981]/35'
                : 'text-[#9FB0AA] hover:text-[#F4F7F6] border border-transparent'
            }`}
          >
            Compact
          </button>
          <button
            type="button"
            aria-pressed={!effectiveShowLogo}
            onClick={() => setLogoMode(false)}
            className={`min-h-[30px] rounded-lg px-2.5 transition ${
              !effectiveShowLogo
                ? 'bg-[#D4AF37]/18 text-[#E5C76B] border border-[#D4AF37]/35'
                : 'text-[#9FB0AA] hover:text-[#F4F7F6] border border-transparent'
            }`}
          >
            Off
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4">
        {cards.map((item) => (
          <div
            key={item.key}
            className="relative flex min-w-0 max-w-full flex-col justify-between overflow-hidden rounded-2xl border border-[#D4AF37]/22 bg-[rgba(11,24,20,0.88)] p-3.5 sm:p-4 space-y-3"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`type-caption inline-flex w-fit rounded-full border px-3 py-1 ${item.badgeClass}`}
                >
                  {item.badge}
                </span>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#9FB0AA]">
                  ECC-H
                </span>
              </div>

              {/* Bounded 220x220 / 240x240 pure white plate, >=16px quiet zone, compact logo <=14% */}
              <ScannableQrCanvas
                value={item.url}
                label={`${item.badge} for ${displayShopName}`}
                renderSize={512}
                showCenterLogo={effectiveShowLogo}
              />

              <div className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#06100D] px-3 py-2 text-xs text-[#9FB0AA]">
                <Link2 className="h-3.5 w-3.5 shrink-0 text-[#9FB0AA]" />
                <span className="min-w-0 truncate select-all">{item.url}</span>
              </div>
            </div>

            <div className="relative z-10 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleCopy(item.url, item.key)}
                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1 rounded-xl border border-white/[0.12] bg-[#0A1412] text-xs font-semibold text-[#F4F7F6] transition hover:border-[#D4AF37]/45"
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

              <button
                type="button"
                disabled={downloadingKey === item.key}
                onClick={() => handleDownload(item)}
                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1 rounded-xl bg-[#10B981] text-xs font-bold text-[#06100D] transition hover:bg-[#34D399] disabled:opacity-60"
              >
                <Download className="h-3.5 w-3.5" />
                {downloadingKey === item.key ? 'Saving...' : 'Download PNG'}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
