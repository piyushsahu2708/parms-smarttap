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
 * Draw a compact rounded-hexagon Parms SmartTap emblem inside a pure white
 * rounded-square backing plate centered on a QR canvas.
 * Total backing plate width is capped strictly at 14% of QR width (<= 15% cap)
 * so ECC-H (30% error recovery) decodes instantaneously on all phone cameras.
 */
function drawCenterHexEmblem(ctx, canvasSize, showCenterLogo = true) {
  if (!showCenterLogo) return;

  const outerPlateSize = Math.round(canvasSize * 0.14);
  const platePad = Math.max(3, Math.round(outerPlateSize * 0.11));
  const badgeSize = outerPlateSize - platePad * 2;
  const cx = canvasSize / 2;
  const cy = canvasSize / 2;
  const halfPlate = outerPlateSize / 2;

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
  // Pure #FFFFFF rounded-square backing plate (prevents module collision)
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  const cornerRadius = Math.round(outerPlateSize * 0.24);
  if (ctx.roundRect) {
    ctx.roundRect(cx - halfPlate, cy - halfPlate, outerPlateSize, outerPlateSize, cornerRadius);
  } else {
    ctx.rect(cx - halfPlate, cy - halfPlate, outerPlateSize, outerPlateSize);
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
  ctx.lineWidth = Math.max(1.8, badgeSize * 0.085);
  ctx.strokeStyle = goldGrad;
  ctx.stroke();

  // Crisp gold geometric "P" mark centered inside hexagon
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
  { size = 512, margin = 4, showCenterLogo = true } = {}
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
 * Render a high-res pure-white-padded PNG data URL (single source of truth
 * for both Download PNG and printable Admin QR sheets).
 */
export async function renderQrToPngCanvas(
  url,
  { exportSize = 1024, outerPad = 48, margin = 4, showCenterLogo = true } = {}
) {
  const normalized = normalizeQrUrl(url);
  if (!normalized) return null;

  const innerSize = exportSize - outerPad * 2;
  const qrCanvas = document.createElement('canvas');
  await renderQrToCanvas(qrCanvas, normalized, {
    size: innerSize,
    margin,
    showCenterLogo,
  });

  const outCanvas = document.createElement('canvas');
  outCanvas.width = exportSize;
  outCanvas.height = exportSize;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) return null;

  // Solid pure white plate (never dark or transparent)
  outCtx.fillStyle = '#FFFFFF';
  outCtx.fillRect(0, 0, exportSize, exportSize);
  outCtx.drawImage(qrCanvas, outerPad, outerPad, innerSize, innerSize);
  return outCanvas;
}

/**
 * Generate a printable PNG data URL matching the on-screen ECC-H QR card.
 */
export async function renderQrToDataUrl(
  url,
  { exportSize = 640, outerPad = 24, margin = 4, showCenterLogo = true } = {}
) {
  const outCanvas = await renderQrToPngCanvas(url, {
    exportSize,
    outerPad,
    margin,
    showCenterLogo,
  });
  return outCanvas ? outCanvas.toDataURL('image/png') : '';
}

/**
 * Export a guaranteed-scannable 1024x1024 pure-white-padded PNG directly from canvas
 * matching the on-screen QR matrix and compact center logo state.
 */
export async function downloadScannableQrPng(
  url,
  fileName = 'parms-smarttap-qr.png',
  { showCenterLogo = true } = {}
) {
  const outCanvas = await renderQrToPngCanvas(url, {
    exportSize: 1024,
    outerPad: 48,
    margin: 4,
    showCenterLogo,
  });
  if (!outCanvas) return false;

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
