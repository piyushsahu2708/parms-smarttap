/**
 * Client-side WebP conversion with responsive small / medium / large variants
 * and Google Drive thumbnail srcSet helpers.
 */

function canvasToWebpOrJpeg(canvas, quality = 0.8) {
  const webp = canvas.toDataURL('image/webp', quality);
  if (webp.startsWith('data:image/webp;base64,')) {
    return { dataUrl: webp, mime: 'image/webp' };
  }
  return { dataUrl: canvas.toDataURL('image/jpeg', quality), mime: 'image/jpeg' };
}

function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('File read failed'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => resolve(img);
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

function resizeToVariant(img, maxWidth, quality) {
  const naturalW = img.width || maxWidth;
  const naturalH = img.height || maxWidth;
  const scale = Math.min(1, maxWidth / naturalW);
  const width = Math.max(1, Math.round(naturalW * scale));
  const height = Math.max(1, Math.round(naturalH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.drawImage(img, 0, 0, width, height);
  const { dataUrl, mime } = canvasToWebpOrJpeg(canvas, quality);
  return { dataUrl, mime, width, height };
}

/**
 * Generates WebP variants (sm / md / lg) for an uploaded image file.
 * Returns { primary, variants: { sm, md, lg }, mime }.
 */
export async function fileToWebpVariants(
  file,
  widths = { sm: 400, md: 800, lg: 1280 },
  quality = 0.8
) {
  const img = await loadImageFromFile(file);
  const sm = resizeToVariant(img, widths.sm, Math.min(0.76, quality));
  const md = resizeToVariant(img, widths.md, quality);
  const lg = resizeToVariant(img, widths.lg, quality);
  return {
    primary: lg.dataUrl,
    mime: lg.mime,
    variants: { sm: sm.dataUrl, md: md.dataUrl, lg: lg.dataUrl },
    widths: { sm: sm.width, md: md.width, lg: lg.width },
  };
}

/**
 * Build responsive srcSet for Google Drive thumbnail URLs or explicit variant maps.
 */
export function buildResponsiveImageProps(src, variants = null, defaultSizes = '(max-width: 640px) 100vw, 480px') {
  const clean = String(src || '').trim();
  if (!clean) return { src: '', srcSet: undefined, sizes: undefined };

  if (variants && variants.sm && variants.md && variants.lg) {
    return {
      src: variants.lg,
      srcSet: `${variants.sm} 400w, ${variants.md} 800w, ${variants.lg} 1280w`,
      sizes: defaultSizes,
    };
  }

  const driveMatch = clean.match(/drive\.google\.com\/thumbnail\?id=([a-zA-Z0-9_-]+)/);
  if (driveMatch) {
    const id = driveMatch[1];
    return {
      src: `https://drive.google.com/thumbnail?id=${id}&sz=w800`,
      srcSet: [
        `https://drive.google.com/thumbnail?id=${id}&sz=w400 400w`,
        `https://drive.google.com/thumbnail?id=${id}&sz=w800 800w`,
        `https://drive.google.com/thumbnail?id=${id}&sz=w1600 1600w`,
      ].join(', '),
      sizes: defaultSizes,
    };
  }

  return { src: clean, srcSet: undefined, sizes: undefined };
}
