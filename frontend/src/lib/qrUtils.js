import QRCode from 'qrcode';

const BRAND_LOGO_SOURCES = ['/icon-512.png?v=4', '/icon-192.png?v=4'];

let cachedLogoPromise = null;

/**
 * Load and decode the real Parms SmartTap brand logo asset once per session.
 * Uses same-origin assets so canvas.toDataURL() / PNG export never taints.
 * Returns null only if every candidate asset fails to load (never renders a fake glyph).
 */
export function loadBrandLogoImage() {
  if (typeof window === 'undefined' || typeof Image === 'undefined') {
    return Promise.resolve(null);
  }
  if (cachedLogoPromise) return cachedLogoPromise;

  const tryLoad = (src) =>
    new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';

      const finish = async (ok) => {
        if (!ok) {
          resolve(null);
          return;
        }
        try {
          if (typeof img.decode === 'function') {
            await img.decode();
          }
        } catch {
          // Image already loaded via onload; safe to proceed if decode() throws on old WebKit
        }
        resolve(img.naturalWidth > 0 ? img : null);
      };

      img.onload = () => finish(true);
      img.onerror = () => finish(false);
      img.src = src;

      if (img.complete && img.naturalWidth > 0) {
        finish(true);
      }
    });

  cachedLogoPromise = (async () => {
    for (const src of BRAND_LOGO_SOURCES) {
      const loaded = await tryLoad(src);
      if (loaded) return loaded;
    }
    // Reset so future retries can succeed if network recovers
    cachedLogoPromise = null;
    return null;
  })();

  return cachedLogoPromise;
}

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
 * Draw the REAL Parms SmartTap logo centered inside a clean rounded-square
 * white backing plate capped strictly at 14% of QR width (<= 15% cap).
 * If the real logo asset isn't available, leaves the QR clean (no fallback placeholder glyph).
 */
function drawRealBrandLogo(ctx, canvasSize, logoImg) {
  if (!logoImg) return;

  const outerPlateSize = Math.round(canvasSize * 0.14);
  const platePad = Math.max(3, Math.round(outerPlateSize * 0.1));
  const innerSize = outerPlateSize - platePad * 2;
  const cx = canvasSize / 2;
  const cy = canvasSize / 2;
  const halfPlate = outerPlateSize / 2;
  const halfInner = innerSize / 2;
  const plateRadius = Math.round(outerPlateSize * 0.24);
  const imgRadius = Math.round(innerSize * 0.2);

  const traceRoundedRect = (x, y, w, h, r) => {
    ctx.beginPath();
    if (ctx.roundRect) {
      ctx.roundRect(x, y, w, h, r);
    } else {
      ctx.rect(x, y, w, h);
    }
  };

  ctx.save();
  // Pure white backing plate with subtle dark hairline rim so modules never collide
  traceRoundedRect(cx - halfPlate, cy - halfPlate, outerPlateSize, outerPlateSize, plateRadius);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = Math.max(1, Math.round(canvasSize * 0.0025));
  ctx.strokeStyle = 'rgba(5, 12, 10, 0.14)';
  ctx.stroke();

  // Clip and draw the real high-resolution Parms SmartTap icon squircle
  traceRoundedRect(cx - halfInner, cy - halfInner, innerSize, innerSize, imgRadius);
  ctx.clip();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(logoImg, cx - halfInner, cy - halfInner, innerSize, innerSize);
  ctx.restore();
}

/**
 * Render a high-contrast ECC-H QR code directly onto a canvas element,
 * awaiting the real Parms SmartTap logo image before compositing when enabled.
 */
export async function renderQrToCanvas(
  canvas,
  url,
  { size = 512, margin = 1, showCenterLogo = true } = {}
) {
  if (!canvas) return false;
  const normalized = normalizeQrUrl(url);
  if (!normalized) return false;

  const [, logoImg] = await Promise.all([
    QRCode.toCanvas(canvas, normalized, {
      width: size,
      margin,
      errorCorrectionLevel: 'H',
      color: {
        dark: '#050C0A',
        light: '#FFFFFF',
      },
    }),
    showCenterLogo ? loadBrandLogoImage() : Promise.resolve(null),
  ]);

  if (showCenterLogo && logoImg) {
    const ctx = canvas.getContext('2d');
    if (ctx) {
      drawRealBrandLogo(ctx, size, logoImg);
    }
  }
  return true;
}

/**
 * Render a high-res pure-white-padded PNG canvas (single source of truth
 * for both Download PNG and printable Admin QR sheets).
 */
export async function renderQrToPngCanvas(
  url,
  { exportSize = 1024, outerPad = 20, margin = 1, showCenterLogo = true } = {}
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
  { exportSize = 640, outerPad = 10, margin = 1, showCenterLogo = true } = {}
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
 * containing the exact same encoded URL and real Parms logo plate as the live card.
 */
export async function downloadScannableQrPng(
  url,
  fileName = 'parms-smarttap-qr.png',
  { showCenterLogo = true } = {}
) {
  const outCanvas = await renderQrToPngCanvas(url, {
    exportSize: 1024,
    outerPad: 20,
    margin: 1,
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
