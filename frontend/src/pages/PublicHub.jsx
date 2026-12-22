import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  Camera,
  ExternalLink,
  Globe,
  MapPin,
  MessageCircle,
  Sparkles,
  Star,
  Wallet,
} from 'lucide-react';
import api from '../api';

export default function PublicHub() {
  const { code } = useParams();
  const [shop, setShop] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const loadHub = async () => {
      setLoading(true);
      setError('');
      try {
        const res = await api.get(`/hub/${code}/`);
        if (active) setShop(res.data);
      } catch (err) {
        if (active) {
          setError(
            err.response?.data?.detail ||
              'Yeh Parms SmartTap card abhi kisi shop ko assign nahi hua hai.'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    loadHub();
    return () => {
      active = false;
    };
  }, [code]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-6 text-slate-300">
        Loading hub...
      </div>
    );
  }

  if (error || !shop) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 text-center space-y-2">
          <span className="inline-block rounded-full border border-amber-500/40 bg-amber-500/10 px-3 py-0.5 text-xs text-amber-300">
            Slot: {code}
          </span>
          <h1 className="text-lg font-bold text-white">Ready to Assign</h1>
          <p className="text-sm text-slate-400">
            {error || 'Yeh slot abhi unassigned hai. Owner setup ke baad live hoga.'}
          </p>
        </div>
      </div>
    );
  }

  const mapsLink = shop.maps_url ?? shop.google_maps_url ?? '';
  const baseURL = api.defaults.baseURL || 'http://127.0.0.1:8000/api';
  const reviewRedirectUrl = `${baseURL.replace(/\/$/, '')}/hub/${code}/review/`;

  const whatsappDigits = (shop.whatsapp_number || '').replace(/\D/g, '');
  const whatsappUrl = whatsappDigits ? `https://wa.me/${whatsappDigits}` : '';

  const hasAnyLink =
    shop.google_review_url ||
    whatsappUrl ||
    shop.instagram_url ||
    shop.facebook_url ||
    mapsLink ||
    shop.upi_link;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-between p-5">
      <div className="w-full max-w-md space-y-4 pt-6">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-6 text-center shadow-xl">
          <span className="inline-block rounded-full border border-slate-700 bg-slate-800/80 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-300">
            {shop.business_category || 'Business'} · {shop.city || 'India'}
          </span>
          <h1 className="mt-3 text-2xl font-bold text-white">{shop.name}</h1>
          <p className="mt-1 text-xs text-slate-400">Slot: {shop.card_code || code}</p>
        </div>

        {shop.plan_tier === 'growth' && shop.offer_banner && (
          <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 flex items-start gap-3">
            <Sparkles className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
            <p className="text-sm font-medium text-amber-200">{shop.offer_banner}</p>
          </div>
        )}

        <div className="space-y-3">
          {shop.google_review_url && (
            <a
              href={reviewRedirectUrl}
              target="_blank"
              rel="noreferrer"
              className="flex w-full items-center justify-between rounded-2xl bg-emerald-500 px-5 py-4 text-slate-950 font-semibold shadow-lg hover:bg-emerald-400 transition"
            >
              <span className="flex items-center gap-3">
                <Star className="h-5 w-5 fill-slate-950" />
                Rate Us on Google
              </span>
              <ExternalLink className="h-4 w-4 opacity-80" />
            </a>
          )}

          {whatsappUrl && (
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noreferrer"
              className="flex w-full items-center justify-between rounded-2xl border border-slate-800 bg-slate-900 px-5 py-3.5 text-white font-medium hover:bg-slate-800 transition"
            >
              <span className="flex items-center gap-3">
                <MessageCircle className="h-5 w-5 text-emerald-400" />
                Chat on WhatsApp
              </span>
              <ExternalLink className="h-4 w-4 text-slate-500" />
            </a>
          )}

          {mapsLink && (
            <a
              href={mapsLink}
              target="_blank"
              rel="noreferrer"
              className="flex w-full items-center justify-between rounded-2xl border border-slate-800 bg-slate-900 px-5 py-3.5 text-white font-medium hover:bg-slate-800 transition"
            >
              <span className="flex items-center gap-3">
                <MapPin className="h-5 w-5 text-rose-400" />
                Open in Google Maps
              </span>
              <ExternalLink className="h-4 w-4 text-slate-500" />
            </a>
          )}

          {shop.upi_link && (
            <a
              href={shop.upi_link}
              className="flex w-full items-center justify-between rounded-2xl border border-slate-800 bg-slate-900 px-5 py-3.5 text-white font-medium hover:bg-slate-800 transition"
            >
              <span className="flex items-center gap-3">
                <Wallet className="h-5 w-5 text-sky-400" />
                Pay via UPI
              </span>
              <ExternalLink className="h-4 w-4 text-slate-500" />
            </a>
          )}

          {shop.instagram_url && (
            <a
              href={shop.instagram_url}
              target="_blank"
              rel="noreferrer"
              className="flex w-full items-center justify-between rounded-2xl border border-slate-800 bg-slate-900 px-5 py-3.5 text-white font-medium hover:bg-slate-800 transition"
            >
              <span className="flex items-center gap-3">
                <Camera className="h-5 w-5 text-pink-400" />
                Follow on Instagram
              </span>
              <ExternalLink className="h-4 w-4 text-slate-500" />
            </a>
          )}

          {shop.facebook_url && (
            <a
              href={shop.facebook_url}
              target="_blank"
              rel="noreferrer"
              className="flex w-full items-center justify-between rounded-2xl border border-slate-800 bg-slate-900 px-5 py-3.5 text-white font-medium hover:bg-slate-800 transition"
            >
              <span className="flex items-center gap-3">
                <Globe className="h-5 w-5 text-blue-400" />
                Visit on Facebook
              </span>
              <ExternalLink className="h-4 w-4 text-slate-500" />
            </a>
          )}

          {!hasAnyLink && (
            <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/50 p-5 text-center text-sm text-slate-400">
              Links will appear here once the shop owner updates them.
            </div>
          )}
        </div>
      </div>

      {shop.show_parms_branding !== false && (
        <footer className="py-6 text-center">
          <a
            href="/login"
            className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-300 transition"
          >
            Powered by Parms Group <ExternalLink className="h-3 w-3" />
          </a>
        </footer>
      )}
    </div>
  );
}