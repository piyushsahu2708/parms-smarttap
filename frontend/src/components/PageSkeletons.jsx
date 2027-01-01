export function SkeletonBlock({ className = '' }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-xl bg-slate-800/70 ${className}`}
    />
  );
}

export function PublicHubSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading business hub"
      className="min-h-screen bg-[#080D11] py-4 px-3"
    >
      <div className="mx-auto max-w-md overflow-hidden rounded-[30px] border border-[#D4AF37]/22 bg-[#10171C]/82 p-4 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <SkeletonBlock className="h-7 w-44 rounded-full bg-white/[0.06]" />
          <SkeletonBlock className="h-7 w-20 rounded-full bg-white/[0.06]" />
        </div>
        <div className="rounded-3xl border border-[#D4AF37]/20 bg-white/[0.03] p-4 space-y-3">
          <SkeletonBlock className="aspect-[16/9] w-full rounded-2xl bg-white/[0.06]" />
          <SkeletonBlock className="mx-auto h-24 w-24 rounded-3xl bg-white/[0.06]" />
          <SkeletonBlock className="mx-auto h-6 w-48 bg-white/[0.06]" />
          <SkeletonBlock className="mx-auto h-5 w-32 rounded-full bg-[#34D399]/[0.12]" />
        </div>
        <div className="space-y-2.5">
          {[1, 2, 3, 4].map((n) => (
            <SkeletonBlock key={n} className="h-14 w-full rounded-2xl bg-white/[0.04]" />
          ))}
        </div>
      </div>
    </div>
  );
}

export function OwnerDashboardSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading owner studio"
      className="min-h-screen bg-[#070D17]"
    >
      <div className="mx-auto max-w-5xl px-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((n) => (
            <SkeletonBlock key={n} className="h-24 rounded-2xl" />
          ))}
        </div>
        <SkeletonBlock className="h-64 w-full rounded-2xl" />
      </div>
    </div>
  );
}

export function ListSkeleton({ rows = 3, rowClassName = 'h-14' }) {
  return (
    <div role="status" aria-label="Loading list" className="space-y-2">
      {Array.from({ length: rows }).map((_, i) => (
        <SkeletonBlock key={i} className={`w-full rounded-xl ${rowClassName}`} />
      ))}
    </div>
  );
}

export function AdminDashboardSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading admin console"
      className="glass-canvas min-h-screen w-full flex"
    >
      <div className="hidden lg:block w-60 shrink-0 border-r border-white/[0.08] p-4 space-y-4">
        <SkeletonBlock className="h-10 w-36 rounded-xl" />
        <div className="space-y-2">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <SkeletonBlock key={n} className="h-10 w-full rounded-xl" />
          ))}
        </div>
      </div>
      <div className="flex-1 p-4 lg:p-6 space-y-6">
        <SkeletonBlock className="h-24 w-full rounded-2xl" />
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <SkeletonBlock key={n} className="h-24 rounded-2xl" />
          ))}
        </div>
        <SkeletonBlock className="h-64 w-full rounded-2xl" />
      </div>
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
  className = '',
}) {
  return (
    <div
      className={`glass-surface flex flex-col items-center justify-center rounded-2xl border-dashed border-white/[0.14] px-4 py-8 text-center ${className}`}
    >
      {Icon && (
        <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.10] bg-white/[0.04] text-emerald-300">
          <Icon className="h-5 w-5" />
        </div>
      )}
      <p className="type-body font-semibold text-slate-100">{title}</p>
      {description && (
        <p className="type-caption mt-2 max-w-sm text-slate-400">{description}</p>
      )}
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="type-caption mt-4 inline-flex h-10 items-center justify-center rounded-xl bg-[#34D399]/[0.16] px-4 font-semibold text-white transition hover:bg-[#34D399]/[0.22]"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
