import { useRef, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';

const FRONTEND_BASE = 'https://parms-smarttap.vercel.app';
const BACKEND_BASE = 'https://parms-smarttap.onrender.com';

export default function DualQRCard({ slotCode, shopName = 'Shop' }) {
  const reviewWrapRef = useRef(null);
  const hubWrapRef = useRef(null);
  const [copied, setCopied] = useState('');

  if (!slotCode) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-sm text-slate-400">
        No card slot assigned yet.
      </div>
    );
  }

  const code = slotCode.toLowerCase();
  const reviewUrl = `${BACKEND_BASE}/api/hub/${code}/review/`;
  const hubUrl = `${FRONTEND_BASE}/s/${code}`;

  const copyText = async (label, value) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      setTimeout(() => setCopied(''), 1800);
    } catch {
      setCopied('');
    }
  };

  const downloadCanvasPng = (wrapRef, filename) => {
    const canvas = wrapRef.current?.querySelector('canvas');
    if (!canvas) return;
    const pngUrl = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = pngUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-white">Dual-QR Print Kit</h3>
          <p className="text-xs text-slate-400">
            {shopName} · Slot <span className="font-mono text-emerald-400">{code}</span>
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {/* QR 1: Direct Google Review */}
        <div className="flex flex-col items-center rounded-xl border border-slate-800 bg-slate-950 p-4">
          <span className="mb-2 rounded-full bg-emerald-500/15 px-3 py-0.5 text-xs font-medium text-emerald-400">
            QR 1 · Direct Google Review
          </span>
          <div ref={reviewWrapRef} className="rounded-xl bg-white p-3">
            <QRCodeCanvas value={reviewUrl} size={180} level="H" includeMargin />
          </div>
          <p className="mt-2 w-full truncate text-center font-mono text-[11px] text-slate-400">
            {reviewUrl}
          </p>
          <div className="mt-3 flex w-full gap-2">
            <button
              type="button"
              onClick={() => copyText('review', reviewUrl)}
              className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              {copied === 'review' ? 'Copied!' : 'Copy URL'}
            </button>
            <button
              type="button"
              onClick={() => downloadCanvasPng(reviewWrapRef, `${code}-google-review-qr.png`)}
              className="flex-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
            >
              Download PNG
            </button>
          </div>
        </div>

        {/* QR 2: Social & Info Hub */}
        <div className="flex flex-col items-center rounded-xl border border-slate-800 bg-slate-950 p-4">
          <span className="mb-2 rounded-full bg-sky-500/15 px-3 py-0.5 text-xs font-medium text-sky-400">
            QR 2 · Social & Info Hub
          </span>
          <div ref={hubWrapRef} className="rounded-xl bg-white p-3">
            <QRCodeCanvas value={hubUrl} size={180} level="H" includeMargin />
          </div>
          <p className="mt-2 w-full truncate text-center font-mono text-[11px] text-slate-400">
            {hubUrl}
          </p>
          <div className="mt-3 flex w-full gap-2">
            <button
              type="button"
              onClick={() => copyText('hub', hubUrl)}
              className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              {copied === 'hub' ? 'Copied!' : 'Copy URL'}
            </button>
            <button
              type="button"
              onClick={() => downloadCanvasPng(hubWrapRef, `${code}-social-hub-qr.png`)}
              className="flex-1 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
            >
              Download PNG
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}