import { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';

export default function InstallBanner() {
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [showBanner, setShowBanner] = useState(false);

  useEffect(() => {
    // Agar app pehle se installed hai toh banner mat dikhao
    const isInstalled =
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true;
    if (isInstalled) return;

    // Agar user ne abhi-abhi dismiss kiya hai toh dobara mat dikhao
    if (sessionStorage.getItem('pwa_banner_dismissed') === '1') return;

    const handleBeforeInstallPrompt = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
      setShowBanner(true);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setShowBanner(false);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const handleInstallClick = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setShowBanner(false);
    }
    setDeferredPrompt(null);
  };

  const handleDismiss = () => {
    sessionStorage.setItem('pwa_banner_dismissed', '1');
    setShowBanner(false);
  };

  if (!showBanner || !deferredPrompt) return null;

  return (
    <div className="glass-elevated fixed bottom-4 left-4 right-4 z-50 mx-auto max-w-md rounded-2xl p-4 border border-emerald-400/30">
      <div className="flex items-center gap-4">
        <div className="type-heading flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">
          P
        </div>
        <div className="min-w-0 flex-1">
          <p className="type-body font-semibold text-white truncate">Parms SmartTap App</p>
          <p className="type-caption text-slate-400 truncate">
            Fast access ke liye phone mein install karein
          </p>
        </div>
        <button
          type="button"
          onClick={handleInstallClick}
          className="type-caption shrink-0 inline-flex h-10 items-center gap-1 rounded-xl bg-emerald-500 px-4 font-semibold text-slate-950 hover:bg-emerald-400 transition"
        >
          <Download className="h-4 w-4" /> Install
        </button>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss"
          className="shrink-0 flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-white/[0.06] hover:text-white transition"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}