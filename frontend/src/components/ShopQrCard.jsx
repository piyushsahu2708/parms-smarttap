import { useState } from 'react';
import { AlertTriangle, Check, Copy, Download, Nfc } from 'lucide-react';
import ScannableQrCanvas from './ScannableQrCanvas';
import { downloadScannableQrPng, normalizeQrUrl } from '@/lib/qrUtils';

export default function ShopQrCard({ hubUrl, cardCode, shopName }) {
  const [copiedPayload, setCopiedPayload] = useState(false);
  const [qrError, setQrError] = useState('');
  const [showCenterLogo, setShowCenterLogo] = useState(true);

  const safeHubUrl = normalizeQrUrl(hubUrl);
  const isLocalOrigin = !safeHubUrl || /localhost|127\.0\.0\.1/i.test(safeHubUrl);

  const handleDownloadPng = async () => {
    if (!safeHubUrl) return;
    setQrError('');
    try {
      const safeCode = (cardCode || 'hub').toLowerCase().replace(/[^a-z0-9-_]/g, '-');
      const ok = await downloadScannableQrPng(safeHubUrl, `parms-${safeCode}-qr.png`, {
        showCenterLogo,
      });
      if (!ok) setQrError('QR generate nahi ho paya.');
    } catch {
      setQrError('QR generate nahi ho paya.');
    }
  };

  const handleCopyUrl = async () => {
    if (!safeHubUrl) return;
    try {
      await navigator.clipboard.writeText(safeHubUrl);
      setCopiedPayload(true);
      window.setTimeout(() => setCopiedPayload(false), 2000);
    } catch {
      setQrError('Clipboard copy block hai.');
    }
  };

  return (
    <div className="glass-surface min-w-0 max-w-full overflow-hidden rounded-2xl p-4 sm:p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <Nfc className="h-4 w-4 text-emerald-400" />
            QR Code & NFC Write Prep
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            {shopName || 'Unassigned Slot'} · Slot{' '}
            <span className="font-mono text-slate-200">{cardCode}</span>
          </p>
        </div>
        <div
          role="group"
          aria-label="QR center logo mode"
          className="inline-flex shrink-0 items-center rounded-xl border border-[#D4AF37]/22 bg-[#06100D] p-0.5 text-[11px] font-semibold"
        >
          <span className="px-2 text-[#9FB0AA]">Logo:</span>
          <button
            type="button"
            aria-pressed={showCenterLogo}
            onClick={() => setShowCenterLogo(true)}
            className={`min-h-[30px] rounded-lg px-2.5 transition ${
              showCenterLogo
                ? 'bg-[#10B981]/18 text-[#34D399] border border-[#10B981]/35'
                : 'text-[#9FB0AA] hover:text-[#F4F7F6] border border-transparent'
            }`}
          >
            Compact
          </button>
          <button
            type="button"
            aria-pressed={!showCenterLogo}
            onClick={() => setShowCenterLogo(false)}
            className={`min-h-[30px] rounded-lg px-2.5 transition ${
              !showCenterLogo
                ? 'bg-[#D4AF37]/18 text-[#E5C76B] border border-[#D4AF37]/35'
                : 'text-[#9FB0AA] hover:text-[#F4F7F6] border border-transparent'
            }`}
          >
            Off
          </button>
        </div>
      </div>

      {isLocalOrigin && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
          <span>
            Abhi local URL active hai. Printing se pehle{' '}
            <code className="font-mono">VITE_PUBLIC_HUB_ORIGIN</code> ko live domain (e.g.{' '}
            <code className="font-mono">https://parms-smarttap.vercel.app</code>) par set karo.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-[248px_1fr] gap-6 items-center">
        <div className="flex min-w-0 flex-col items-center justify-center">
          <ScannableQrCanvas
            value={safeHubUrl}
            label={`QR Code for ${shopName || cardCode || 'SmartTap Hub'}`}
            renderSize={512}
            showCenterLogo={showCenterLogo}
          />
          {qrError && <p className="mt-2 text-xs text-rose-400">{qrError}</p>}
        </div>

        <div className="space-y-4">
          <div>
            <div className="text-xs font-medium text-slate-400">NFC / QR Hub URL</div>
            <div className="mt-2 rounded-xl border border-white/[0.08] bg-black/40 px-4 py-2 text-xs font-mono text-emerald-300 break-all select-all">
              {safeHubUrl}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleDownloadPng}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition"
            >
              <Download className="h-4 w-4" />
              Download QR PNG
            </button>
            <button
              type="button"
              onClick={handleCopyUrl}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-medium text-slate-100 hover:bg-slate-700 transition"
            >
              {copiedPayload ? (
                <Check className="h-4 w-4 text-emerald-400" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
              {copiedPayload ? 'Payload Copied' : 'Copy Hub URL'}
            </button>
          </div>

          <ul className="space-y-2 text-xs text-slate-400 list-disc pl-4">
            <li>
              Pre-printed batch mein sirf <span className="text-slate-200">/s/&lt;code&gt;</span>{' '}
              likho; client ka Google review link DB mein baad mein assign karo.
            </li>
            <li>
              NFC Tools mein <span className="text-slate-200">Write -&gt; URL</span> se tag write
              karke <span className="text-slate-200">Read</span> se confirm karo.
            </li>
            <li>Batch stock tags ko permanent lock mat karo; client handoff ke baad review lock on karo.</li>
          </ul>
        </div>
      </div>
    </div>
  );
}