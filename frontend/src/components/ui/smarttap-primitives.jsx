import { motion, useReducedMotion } from 'framer-motion';
import { Bell } from 'lucide-react';
import SmartTapHexEmblem from '@/components/SmartTapHexEmblem';
import { Badge } from '@/components/ui/badge';

/**
 * Reusable Obsidian-Emerald frosted glass card primitive.
 */
export function GlassCard({ children, className = '', goldBorder = true, as: Tag = 'section', ...props }) {
  return (
    <Tag
      className={`rounded-3xl border bg-[rgba(11,24,20,0.84)] backdrop-blur-xl shadow-[inset_0_1px_0_rgba(229,199,107,0.14),0_20px_48px_-24px_rgba(0,0,0,0.8)] ${
        goldBorder ? 'border-[#D4AF37]/24' : 'border-white/[0.08]'
      } ${className}`}
      {...props}
    >
      {children}
    </Tag>
  );
}

/**
 * Persistent solid fixed top header (no backdrop-blur on WebKit fixed header so text stays razor-sharp).
 */
export function AppHeader({
  slotCode,
  ownedShops = [],
  activeShopId = '',
  onSelectShop,
  hasUnread = false,
  avatarChar = 'P',
  onNotificationsClick,
  onAvatarClick,
}) {
  return (
    <header
      style={{
        backgroundColor: '#06100D',
        borderBottom: '1px solid rgba(212, 175, 55, 0.16)',
        paddingTop: 'calc(env(safe-area-inset-top, 0px) + 10px)',
        paddingBottom: '10px',
        transform: 'translateZ(0)',
      }}
      className="fixed top-0 inset-x-0 z-40"
    >
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4">
        <div className="flex shrink-0 items-center gap-2.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/30 bg-[#0A2820]">
            <SmartTapHexEmblem size={30} showWaves={false} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-serif text-sm font-bold tracking-[0.18em] text-[#E5C76B] leading-none">
                PARMS
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-[#10B981]/35 bg-[#10B981]/14 px-1.5 py-0.5 text-[10px] font-semibold tracking-wider text-[#34D399] leading-none">
                <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
                LIVE
              </span>
            </div>
            <div className="mt-1 text-[11px] font-bold uppercase tracking-[0.2em] text-[#F4F7F6] leading-none">
              SMARTTAP
            </div>
          </div>
        </div>

        <div className="flex min-w-0 items-center gap-2">
          {ownedShops.length > 1 && (
            <select
              value={activeShopId}
              onChange={(e) => onSelectShop?.(e.target.value)}
              aria-label="Switch business"
              className="type-caption h-11 max-w-[104px] sm:max-w-none truncate rounded-xl border border-[#10B981]/35 bg-[#0A1412] px-2 sm:px-3 text-[#34D399] focus:border-[#D4AF37] focus:outline-none"
            >
              {ownedShops.map((s) => (
                <option key={s.id} value={s.id} className="bg-[#06100D] text-[#F4F7F6]">
                  {s.name} ({s.card_code || 'pending'})
                </option>
              ))}
            </select>
          )}
          {slotCode && (
            <Badge
              variant="outline"
              className="hidden sm:inline-flex border-[#10B981]/35 bg-[#10B981]/12 text-[#34D399]"
            >
              Slot: {slotCode}
            </Badge>
          )}
          <button
            type="button"
            onClick={onNotificationsClick}
            className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/20 bg-[#0A1412] text-[#34D399] transition hover:border-[#D4AF37]/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#D4AF37]"
            aria-label="Notifications"
          >
            <Bell className="h-[18px] w-[18px]" />
            {hasUnread && (
              <span className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-amber-400 ring-2 ring-[#06100D]" />
            )}
          </button>
          <button
            type="button"
            onClick={onAvatarClick}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#D4AF37]/60 bg-gradient-to-br from-[#0A2820] via-[#0B1814] to-[#241E0E] text-sm font-bold text-[#F5DE8C] shadow-[inset_0_1px_0_rgba(229,199,107,0.3)] transition hover:border-[#E5C76B] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#D4AF37]"
            title="Account Settings"
            aria-label="Account Settings"
          >
            {avatarChar}
          </button>
        </div>
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-full h-3 bg-gradient-to-b from-[#06100D]/80 to-transparent"
      />
    </header>
  );
}

/**
 * Accessible dark-glass segmented tab bar with GPU sliding pill indicator.
 */
export function SegmentedTabs({ items = [], value, onChange, layoutId = 'segmented-tab', className = '' }) {
  const reduced = useReducedMotion();
  return (
    <div
      role="tablist"
      className={`grid rounded-2xl border border-[#D4AF37]/20 bg-[#0A1412] p-1 ${className}`}
      style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
    >
      {items.map((item) => {
        const active = value === item.id;
        return (
          <button
            key={item.id}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange?.(item.id)}
            className={`relative flex min-h-[40px] items-center justify-center rounded-xl px-2 py-2 text-xs font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#D4AF37] ${
              active ? 'text-[#34D399]' : 'text-[#9FB0AA] hover:text-[#F4F7F6]'
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                aria-hidden="true"
                transition={
                  reduced
                    ? { duration: 0.01 }
                    : { type: 'spring', stiffness: 460, damping: 36, mass: 0.7 }
                }
                className="pointer-events-none absolute inset-0 rounded-xl border border-[#10B981]/35 bg-[#10B981]/14 shadow-[inset_0_1px_0_rgba(52,211,153,0.35)]"
              />
            )}
            <span className="relative z-10 truncate">{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Persistent sticky/fixed 5-tab bottom navigation bar with iOS safe-area support.
 */
export function BottomNav({ items = [], activeId, onSelect, layoutId = 'owner-nav-pill' }) {
  const reduced = useReducedMotion();
  return (
    <nav
      aria-label="Owner dashboard navigation"
      className="fixed bottom-0 left-0 right-0 z-50 border-t border-[#D4AF37]/20 bg-[#06100D]/96 backdrop-blur-xl pb-[env(safe-area-inset-bottom)]"
    >
      <div className="mx-auto grid max-w-md grid-cols-5 gap-1 px-2 py-2">
        {items.map(({ id, label, Icon }) => {
          const active = activeId === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelect?.(id)}
              aria-current={active ? 'page' : undefined}
              className={`relative flex min-h-[48px] flex-col items-center justify-center rounded-xl py-1.5 text-xs font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#D4AF37] ${
                active ? 'text-[#34D399]' : 'text-[#9FB0AA] hover:text-[#F4F7F6]'
              }`}
            >
              {active && (
                <motion.span
                  layoutId={layoutId}
                  aria-hidden="true"
                  transition={
                    reduced
                      ? { duration: 0.01 }
                      : { type: 'spring', stiffness: 460, damping: 36, mass: 0.7 }
                  }
                  className="pointer-events-none absolute inset-0 rounded-xl border border-[#10B981]/35 bg-[#10B981]/14 shadow-[inset_0_1px_0_rgba(52,211,153,0.28)]"
                >
                  <span className="absolute -top-2 left-1/2 h-[2px] w-8 -translate-x-1/2 rounded-full bg-[#34D399] shadow-[0_0_8px_#34D399]" />
                </motion.span>
              )}
              <Icon className="relative z-10 h-4 w-4 mb-0.5" />
              <span className="relative z-10 max-w-full truncate">{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
