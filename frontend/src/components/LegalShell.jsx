import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import SmartTapHexEmblem from './SmartTapHexEmblem';

const LEGAL_TABS = [
  { to: '/privacy', label: 'Privacy Policy' },
  { to: '/terms', label: 'Terms of Service' },
  { to: '/grievance', label: 'Grievance & Requests' },
];

export default function LegalShell({ title, subtitle, lastUpdated = 'January 1, 2027', children }) {
  const { pathname } = useLocation();

  return (
    <div className="glass-canvas min-h-screen text-[#F4F7F6] px-4 py-6 sm:py-10">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="glass-elevated flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3">
          <Link to="/login" className="inline-flex items-center gap-2.5 group">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/25 bg-[#0B1115]">
              <SmartTapHexEmblem size={26} showWaves={false} />
            </span>
            <span className="min-w-0">
              <span className="block font-serif text-xs font-bold tracking-[0.18em] text-[#E5C76B] leading-none">
                PARMS
              </span>
              <span className="mt-0.5 block text-[11px] font-bold uppercase tracking-[0.18em] text-[#F4F7F6] leading-none">
                SMARTTAP
              </span>
            </span>
          </Link>

          <Link
            to="/login"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 text-xs font-medium text-[#9CA3AF] transition hover:border-[#34D399]/[0.28] hover:text-[#F4F7F6]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to App</span>
          </Link>
        </header>

        <nav aria-label="Legal navigation" className="flex flex-wrap gap-2">
          {LEGAL_TABS.map((tab) => {
            const active = pathname === tab.to;
            return (
              <Link
                key={tab.to}
                to={tab.to}
                className={`inline-flex min-h-[40px] items-center rounded-xl border px-3.5 text-xs font-semibold transition ${
                  active
                    ? 'border-[#34D399]/[0.28] bg-[#34D399]/[0.12] text-[#34D399]'
                    : 'border-white/[0.08] bg-[#10171C]/82 text-[#9CA3AF] hover:border-white/20 hover:text-[#F4F7F6]'
                }`}
              >
                {tab.label}
              </Link>
            );
          })}
        </nav>

        <article className="glass-surface rounded-3xl border border-[#D4AF37]/20 p-5 sm:p-8 space-y-6">
          <div className="space-y-2 border-b border-white/[0.08] pb-5">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[#34D399]/[0.28] bg-[#34D399]/[0.12] px-2.5 py-1 text-[11px] font-semibold text-[#34D399]">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Parms Group Company · Compliance</span>
            </div>
            <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-[#F4F7F6]">
              {title}
            </h1>
            {subtitle && (
              <p className="text-sm leading-relaxed text-[#9CA3AF]">{subtitle}</p>
            )}
            <p className="text-xs text-[#9FB0AA]">Last updated: {lastUpdated}</p>
          </div>

          <div className="space-y-6 text-sm leading-relaxed text-[#D7E0DD]">
            {children}
          </div>
        </article>

        <footer className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[#9CA3AF]">
          <span>Parms Group Company · Pune Operations</span>
          <div className="flex flex-wrap items-center gap-4">
            <Link to="/privacy" className="hover:text-[#34D399]">Privacy</Link>
            <Link to="/terms" className="hover:text-[#34D399]">Terms</Link>
            <Link to="/grievance" className="hover:text-[#34D399]">Grievance</Link>
          </div>
        </footer>
      </div>
    </div>
  );
}
