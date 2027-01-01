/**
 * Zero-dependency client-side multi-page A4 PDF builder for Parms SmartTap QR Print Sheets.
 * Renders each A4 page at 200 DPI (1654 x 2339 px) on an offscreen canvas so Unicode shop
 * names, dashed token badges, and ECC-H real-logo QR codes render identically everywhere,
 * then wraps the page JPEGs in a standards-compliant PDF 1.4 document (/DCTDecode).
 */

const A4_PT_W = 595.28;
const A4_PT_H = 841.89;
const PAGE_W = 1654; // ~200 DPI A4 width
const PAGE_H = 2339; // ~200 DPI A4 height

function loadDataUrlImage(dataUrl) {
  return new Promise((resolve) => {
    if (!dataUrl) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) {
    ctx.roundRect(x, y, w, h, r);
  } else {
    ctx.rect(x, y, w, h);
  }
}

function truncateText(ctx, text, maxWidth) {
  const raw = String(text || '');
  if (ctx.measureText(raw).width <= maxWidth) return raw;
  let out = raw;
  while (out.length > 1 && ctx.measureText(`${out}...`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}...`;
}

function canvasToJpegBytes(canvas, quality = 0.92) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      async (blob) => {
        if (!blob) {
          reject(new Error('Failed to encode PDF page image.'));
          return;
        }
        const buffer = await blob.arrayBuffer();
        resolve(new Uint8Array(buffer));
      },
      'image/jpeg',
      quality
    );
  });
}

/**
 * Assemble a valid PDF 1.4 binary from an array of full-page JPEG Uint8Arrays.
 */
function buildPdfFromJpegs(jpegPages) {
  const encoder = new TextEncoder();
  const chunks = [];
  const offsets = [0]; // object 0 is the free entry
  let cursor = 0;

  const pushBytes = (bytes) => {
    chunks.push(bytes);
    cursor += bytes.byteLength;
  };
  const pushStr = (str) => pushBytes(encoder.encode(str));

  const startObj = (id) => {
    offsets[id] = cursor;
    pushStr(`${id} 0 obj\n`);
  };
  const endObj = () => pushStr('\nendobj\n');

  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  // Object 1: Catalog, Object 2: Pages
  const pageIds = jpegPages.map((_, i) => 3 + i * 3);

  startObj(1);
  pushStr('<< /Type /Catalog /Pages 2 0 R >>');
  endObj();

  startObj(2);
  pushStr(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`);
  endObj();

  jpegPages.forEach((jpegBytes, idx) => {
    const pageId = 3 + idx * 3;
    const imgId = pageId + 1;
    const contentId = pageId + 2;

    const streamCmd = `q ${A4_PT_W} 0 0 ${A4_PT_H} 0 0 cm /Im${idx} Do Q`;
    const streamBytes = encoder.encode(streamCmd);

    // Page object
    startObj(pageId);
    pushStr(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_PT_W} ${A4_PT_H}] ` +
        `/Resources << /XObject << /Im${idx} ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    endObj();

    // Embedded JPEG Image XObject
    startObj(imgId);
    pushStr(
      `<< /Type /XObject /Subtype /Image /Width ${PAGE_W} /Height ${PAGE_H} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.byteLength} >>\nstream\n`
    );
    pushBytes(jpegBytes);
    pushStr('\nendstream');
    endObj();

    // Page content stream
    startObj(contentId);
    pushStr(`<< /Length ${streamBytes.byteLength} >>\nstream\n`);
    pushBytes(streamBytes);
    pushStr('\nendstream');
    endObj();
  });

  const xrefOffset = cursor;
  const totalObjs = 2 + jpegPages.length * 3;
  pushStr(`xref\n0 ${totalObjs + 1}\n`);
  pushStr('0000000000 65535 f \n');
  for (let id = 1; id <= totalObjs; id += 1) {
    const off = String(offsets[id] || 0).padStart(10, '0');
    pushStr(`${off} 00000 n \n`);
  }
  pushStr(
    `trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`
  );

  return new Blob(chunks, { type: 'application/pdf' });
}

/**
 * Sanitize a PDF filename from the preview title.
 */
export function buildPdfFileName(title = 'parms-smarttap-qrs') {
  const slug = String(title || 'parms-smarttap-qrs')
    .toLowerCase()
    .replace(/[()]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  return `${slug || 'parms-smarttap-qrs'}.pdf`;
}

/**
 * Render and trigger a direct download of a multi-slot A4 QR Print Sheet PDF.
 */
export async function downloadSlotsRangePdf({ title = 'Parms SmartTap QRs', cards = [] }) {
  if (!Array.isArray(cards) || cards.length === 0) {
    throw new Error('No slot cards available for PDF export.');
  }

  const cols = 2;
  const rows = 3;
  const perPage = cols * rows;
  const pageCount = Math.ceil(cards.length / perPage);

  const marginX = 76;
  const headerTop = 76;
  const gridTop = 180;
  const marginBottom = 76;
  const gapX = 36;
  const gapY = 34;

  const cardW = (PAGE_W - marginX * 2 - gapX * (cols - 1)) / cols;
  const cardH = (PAGE_H - gridTop - marginBottom - gapY * (rows - 1)) / rows;

  // Preload every QR image before drawing
  const loadedCards = await Promise.all(
    cards.map(async (card) => ({
      ...card,
      hubImg: await loadDataUrlImage(card.hubQrImg),
      reviewImg: await loadDataUrlImage(card.reviewQrImg),
    }))
  );

  const jpegPages = [];
  const pageCanvas = document.createElement('canvas');
  pageCanvas.width = PAGE_W;
  pageCanvas.height = PAGE_H;
  const ctx = pageCanvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  for (let p = 0; p < pageCount; p += 1) {
    // Crisp pure #FFFFFF page background
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);

    // Header
    ctx.fillStyle = '#050C0A';
    ctx.font = '700 42px Arial, Helvetica, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(truncateText(ctx, `${title} (${cards.length} slots)`, PAGE_W - marginX * 2 - 220), marginX, headerTop);

    ctx.fillStyle = '#64748B';
    ctx.font = '600 24px Arial, Helvetica, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`Page ${p + 1} of ${pageCount}`, PAGE_W - marginX, headerTop + 12);

    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(marginX, gridTop - 28);
    ctx.lineTo(PAGE_W - marginX, gridTop - 28);
    ctx.stroke();

    const slice = loadedCards.slice(p * perPage, (p + 1) * perPage);
    slice.forEach((card, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = marginX + col * (cardW + gapX);
      const y = gridTop + row * (cardH + gapY);

      // Outer slot card border
      drawRoundedRect(ctx, x, y, cardW, cardH, 24);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 3;
      ctx.stroke();

      const pad = 28;
      // Card top header: slot code & status/shop
      ctx.fillStyle = '#050C0A';
      ctx.font = '700 32px Arial, Helvetica, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(String(card.code || '').toUpperCase(), x + pad, y + pad);

      ctx.fillStyle = '#475569';
      ctx.font = '600 22px Arial, Helvetica, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(
        truncateText(ctx, card.label || 'Unclaimed Stand', cardW - pad * 2 - 180),
        x + cardW - pad,
        y + pad + 6
      );

      // Divider
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + pad, y + pad + 52);
      ctx.lineTo(x + cardW - pad, y + pad + 52);
      ctx.stroke();

      // Dashed Access Token strip
      const tokY = y + pad + 72;
      const tokH = 56;
      ctx.save();
      drawRoundedRect(ctx, x + pad, tokY, cardW - pad * 2, tokH, 14);
      ctx.fillStyle = '#F0FDFA';
      ctx.fill();
      ctx.strokeStyle = '#14B8A6';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([10, 8]);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = '#0F766E';
      ctx.font = '700 24px "Courier New", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        truncateText(ctx, card.tokenLabel || 'Token: Pending', cardW - pad * 2 - 24),
        x + cardW / 2,
        tokY + tokH / 2
      );

      // Two QR sub-cards side by side
      const qrTop = tokY + tokH + 26;
      const qrGap = 24;
      const subW = (cardW - pad * 2 - qrGap) / 2;
      const subH = y + cardH - pad - qrTop;
      const qrBoxSize = Math.min(subW - 28, subH - 68);

      const qrItems = [
        { img: card.hubImg, label: 'Social / Hub QR', sx: x + pad },
        { img: card.reviewImg, label: 'Google Review QR', sx: x + pad + subW + qrGap },
      ];

      qrItems.forEach(({ img, label, sx }) => {
        drawRoundedRect(ctx, sx, qrTop, subW, subH, 18);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.strokeStyle = '#CBD5E1';
        ctx.lineWidth = 2;
        ctx.stroke();

        const ix = sx + (subW - qrBoxSize) / 2;
        const iy = qrTop + 16;
        if (img) {
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(img, ix, iy, qrBoxSize, qrBoxSize);
          ctx.imageSmoothingEnabled = true;
        }

        ctx.fillStyle = '#050C0A';
        ctx.font = '700 20px Arial, Helvetica, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(label, sx + subW / 2, qrTop + subH - 16);
      });
    });

    jpegPages.push(await canvasToJpegBytes(pageCanvas, 0.92));
  }

  const pdfBlob = buildPdfFromJpegs(jpegPages);
  const fileName = buildPdfFileName(title);
  const objectUrl = URL.createObjectURL(pdfBlob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 2500);
  return fileName;
}
