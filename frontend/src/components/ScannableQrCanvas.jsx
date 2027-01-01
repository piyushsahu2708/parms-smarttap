import { useEffect, useRef, useState } from 'react';
import { renderQrToCanvas } from '@/lib/qrUtils';

/**
 * High-contrast scannable QR code plate (pure #FFFFFF quiet zone, #050C0A modules, ECC H).
 */
export default function ScannableQrCanvas({
  value,
  label = 'QR Code',
  size = 220,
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
          margin: 4,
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
      className={`relative mx-auto flex aspect-square w-full flex-col items-center justify-center rounded-2xl border border-[#D4AF37]/30 bg-[#FFFFFF] p-3 shadow-inner ${className}`}
      style={{ maxWidth: size + 24 }}
    >
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={label}
        className="block h-full w-full rounded-lg bg-[#FFFFFF] object-contain"
        style={{ imageRendering: 'pixelated' }}
      />
      {error && (
        <span className="mt-1.5 text-center text-[11px] font-semibold text-rose-700">
          {error}
        </span>
      )}
    </div>
  );
}
