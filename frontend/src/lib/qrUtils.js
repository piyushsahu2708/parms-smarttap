import QRCode from 'qrcode';

/**
 * Normalize a QR target URL: trims whitespace, collapses accidental double slashes
 * outside the protocol scheme, and prevents undefined/null path segments.
 */
export function normalizeQrUrl(raw, fallback = '') {
  const candidate = String(raw || '').trim() || String(fallback || '').trim();
  if (!candidate) return '';

  // Reject broken placeholder segments like /s/undefined or /hub/null/
  if (/\/(undefined|null)(\/|\?|#|$)/i.test(candidate)) {
    const fb = String(fallback || '').trim();
    if (!fb || /\/(undefined|null)(\/|\?|#|$)/i.test(fb)) return '';
    return normalizeQrUrl(fb, '');
  }

  // Collapse duplicate slashes outside the scheme (https:// stays intact)
  const cleaned = candidate.replace(/([^:]\/)\/+/g, '$1');
  if (!/^https?:\/\//i.test(cleaned)) {
    return fallback ? normalizeQrUrl(fallback, '') : cleaned;
  }

  try {
    const parsed = new URL(cleaned);
    parsed.pathname = parsed.pathname.replace(/\/{2,}/g, '/');
    return parsed.toString();
  } catch {
    return fallback ? normalizeQrUrl(fallback, '') : cleaned;
  }
}

/**
 * Draw a compact rounded-hexagon Parms SmartTap emblem centered on a QR canvas.
 * Only rendered when explicitly requested (default: false).
 * Entire emblem + white cutout is strictly <= 12% of QR width so ECC "H"
 * (30% error recovery) decodes instantaneously on all phone cameras.
 */
function drawCenterHexEmblem(ctx, canvasSize, showCenterLogo = false) {
  if (!showCenterLogo) return;

  const badgeSize = Math.round(canvasSize * 0.09);
  const cx = canvasSize / 2;
  const cy = canvasSize / 2;
  const pad = Math.round(badgeSize * 0.16);

  const traceHex = (radius) => {
    ctx.beginPath();
    for (let i = 0; i < 6; i += 1) {
      const angle = (Math.PI / 3) * i - Math.PI / 2;
      const x = cx + radius * Math.cos(angle);
      const y = cy + radius * Math.sin(angle);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  };

  ctx.save();
  // Pure white quiet-zone cutout behind emblem
  const outerPad = badgeSize / 2 + pad;
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  if (ctx.roundRect) {
    ctx.roundRect(cx - outerPad, cy - outerPad, outerPad * 2, outerPad * 2, Math.round(badgeSize * 0.28));
  } else {
    ctx.rect(cx - outerPad, cy - outerPad, outerPad * 2, outerPad * 2);
  }
  ctx.fill();

  // Deep obsidian-emerald rounded hexagon body
  const r = badgeSize / 2;
  const hexGrad = ctx.createLinearGradient(cx, cy - r, cx, cy + r);
  hexGrad.addColorStop(0, '#0E241E');
  hexGrad.addColorStop(1, '#050C0A');
  traceHex(r);
  ctx.fillStyle = hexGrad;
  ctx.fill();

  // Champagne-gold rim stroke
  const goldGrad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  goldGrad.addColorStop(0, '#F5DE8C');
  goldGrad.addColorStop(0.5, '#D4AF37');
  goldGrad.addColorStop(1, '#A9821E');
  ctx.lineWidth = Math.max(2, badgeSize * 0.085);
  ctx.strokeStyle = goldGrad;
  ctx.stroke();

  // Crisp gold geometric "P" glyph centered inside the hexagon
  ctx.fillStyle = '#E5C76B';
  ctx.font = `700 ${Math.round(badgeSize * 0.56)}px Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('P', cx, cy + badgeSize * 0.04);
  ctx.restore();
}

/**
 * Render a high-contrast ECC-H QR code directly onto a canvas element.
 */
export async function renderQrToCanvas(
  canvas,
  url,
  { size = 512, margin = 4, showCenterLogo = false } = {}
) {
  if (!canvas) return false;
  const normalized = normalizeQrUrl(url);
  if (!normalized) return false;

  await QRCode.toCanvas(canvas, normalized, {
    width: size,
    margin,
    errorCorrectionLevel: 'H',
    color: {
      dark: '#050C0A',
      light: '#FFFFFF',
    },
  });

  const ctx = canvas.getContext('2d');
  if (ctx) {
    drawCenterHexEmblem(ctx, size, showCenterLogo);
  }
  return true;
}

/**
 * Export a guaranteed-scannable 1024x1024 pure-white-padded PNG directly from canvas
 * (no cross-origin <a download> issues, works offline, crisp for thermal/inkjet print).
 */
export async function downloadScannableQrPng(
  url,
  fileName = 'parms-smarttap-qr.png',
  { showCenterLogo = false } = {}
) {
  const normalized = normalizeQrUrl(url);
  if (!normalized) return false;

  const exportSize = 1024;
  const outerPad = 48;
  const innerSize = exportSize - outerPad * 2;

  const qrCanvas = document.createElement('canvas');
  await renderQrToCanvas(qrCanvas, normalized, {
    size: innerSize,
    margin: 4,
    showCenterLogo,
  });

  const outCanvas = document.createElement('canvas');
  outCanvas.width = exportSize;
  outCanvas.height = exportSize;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) return false;

  // Solid pure white plate for reliable camera scanning & printing
  outCtx.fillStyle = '#FFFFFF';
  outCtx.fillRect(0, 0, exportSize, exportSize);
  outCtx.drawImage(qrCanvas, outerPad, outerPad, innerSize, innerSize);

  const safeName = String(fileName || 'parms-smarttap-qr.png')
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '-');

  const blob = await new Promise((resolve) => outCanvas.toBlob(resolve, 'image/png'));
  if (blob) {
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = safeName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    return true;
  }

  const link = document.createElement('a');
  link.href = outCanvas.toDataURL('image/png');
  link.download = safeName;
  link.click();
  return true;
}
