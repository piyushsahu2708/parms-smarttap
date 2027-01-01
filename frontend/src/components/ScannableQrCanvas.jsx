import { useEffect, useRef, useState } from 'react';
import { renderQrToCanvas } from '@/lib/qrUtils';

/**
 * Bounded high-contrast scannable QR code plate.
 * - Fixed dimensions: 220x220 mobile, 240x240 sm+ (never stretches past card borders)
 * - Pure #FFFFFF plate with 16px (p-4) quiet zone and #050C0A modules
 * - ECC-H error correction; compact centered emblem (<= 14% width) enabled by default
 */
export default function ScannableQrCanvas({
  value,
  label = 'QR Code',
  renderSize = 512,
  showCenterLogo = true,
  className = '',
}) {
  const canvasRef = useRef(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const draw = async () => {
      if (!canvasRef.current) return;
      try {
        const ok = await renderQrToCanvas(canvasRef.current, value, {
          size: renderSize,
          margin: 1,
          showCenterLogo,
        });
        if (active) setError(ok ? '' : 'Invalid QR URL');
      } catch {
        if (active) setError('Could not render QR code');
      }
    };
    draw();
    return () => {
      active = false;
    };
  }, [value, renderSize, showCenterLogo]);

  return (
    <div
      className={`relative mx-auto flex h-[220px] w-[220px] shrink-0 flex-col items-center justify-center overflow-hidden rounded-2xl border border-[#D4AF37]/25 bg-white p-2.5 shadow-inner sm:h-[240px] sm:w-[240px] sm:p-3 max-w-full ${className}`}
    >
      <canvas
        ref={canvasRef}
        width={renderSize}
        height={renderSize}
        role="img"
        aria-label={label}
        className="pointer-events-none block h-full w-full max-h-full max-w-full rounded-md bg-white object-contain"
        style={{ imageRendering: 'pixelated' }}
      />
      {error && (
        <span className="mt-1 text-center text-[11px] font-semibold text-rose-700">
          {error}
        </span>
      )}
    </div>
  );
}
