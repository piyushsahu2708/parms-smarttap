import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { AlertTriangle, Check, Copy, Download, Nfc } from 'lucide-react';

export default function ShopQrCard({ hubUrl, cardCode, shopName }) {
  const canvasRef = useRef(null);
  const [copiedPayload, setCopiedPayload] = useState(false);
  const [qrError, setQrError] = useState('');

  const isLocalOrigin = !hubUrl || /localhost|127\.0\.0\.1/i.test(hubUrl);

  useEffect(() => {
    let active = true;
    const renderQr = async () => {
      if (!canvasRef.current || !hubUrl) return;
      setQrError('');
      try {
        await QRCode.toCanvas(canvasRef.current, hubUrl, {
          width: 220,
          margin: 2,
          color: {
            dark: '#0f172a',
            light: '#ffffff',
          },
        });
      } catch {
        if (active) setQrError('QR generate nahi ho paya.');
      }
    };
    renderQr();
    return () => {
      active = false;
    };
  }, [hubUrl]);

  const handleDownloadPng = () => {
    if (!canvasRef.current) return;
    const link = document.createElement('a');
    const safeCode = (cardCode || 'hub').toLowerCase().replace(/[^a-z0-9-_]/g, '-');
    link.download = `parms-${safeCode}-qr.png`;
    link.href = canvasRef.current.toDataURL('image/png');
    link.click();
  };

  const handleCopyUrl = async () => {
    if (!hubUrl) return;
    try {
      await navigator.clipboard.writeText(hubUrl);
      setCopiedPayload(true);
      window.setTimeout(() => setCopiedPayload(false), 2000);
    } catch {
      setQrError('Clipboard copy block hai.');
    }
  };

  return (
    <div className="rounded-2xl border border-border bg-secondary p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
            <Nfc className="h-4 w-4 text-emerald-400" />
            QR Code & NFC Write Prep
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {shopName || 'Unassigned Slot'} · Slot{' '}
            <span className="font-mono text-foreground/90">{cardCode}</span>
          </p>
        </div>
        <span className="rounded-full border border-border bg-accent px-3 py-1 text-xs text-foreground/80">
          NTAG213 Ready
        </span>
      </div>

      {isLocalOrigin && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
          <span>
            Abhi local URL active hai. Printing se pehle{' '}
            <code className="font-mono">VITE_PUBLIC_HUB_ORIGIN</code> ko live domain (e.g.{' '}
            <code className="font-mono">https://parms-smarttap.vercel.app</code>) par set karo.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-[236px_1fr] gap-5 items-center">
        <div className="flex flex-col items-center justify-center rounded-2xl bg-white p-4">
          <canvas ref={canvasRef} />
          {qrError && <p className="mt-2 text-xs text-rose-600">{qrError}</p>}
        </div>

        <div className="space-y-4">
          <div>
            <div className="text-xs font-medium text-muted-foreground">NFC / QR Hub URL</div>
            <div className="mt-1.5 rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs font-mono text-emerald-300 break-all">
              {hubUrl}
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={handleDownloadPng}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-emerald-400 transition"
            >
              <Download className="h-4 w-4" />
              Download QR PNG
            </button>
            <button
              type="button"
              onClick={handleCopyUrl}
              className="inline-flex items-center gap-2 rounded-xl border border-border bg-accent px-4 py-2 text-xs font-medium text-foreground hover:bg-slate-700 transition"
            >
              {copiedPayload ? (
                <Check className="h-4 w-4 text-emerald-400" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
              {copiedPayload ? 'Payload Copied' : 'Copy Hub URL'}
            </button>
          </div>

          <ul className="space-y-1.5 text-xs text-muted-foreground list-disc pl-4">
            <li>
              Pre-printed batch mein sirf <span className="text-foreground/90">/s/&lt;code&gt;</span>{' '}
              likho; client ka Google review link DB mein baad mein assign karo.
            </li>
            <li>
              NFC Tools mein <span className="text-foreground/90">Write -&gt; URL</span> se tag write
              karke <span className="text-foreground/90">Read</span> se confirm karo.
            </li>
            <li>Batch stock tags ko permanent lock mat karo; client handoff ke baad review lock on karo.</li>
          </ul>
        </div>
      </div>
    </div>
  );
}