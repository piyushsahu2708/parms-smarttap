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
      className="min-h-screen bg-[#04120C] py-4 px-3"
    >
      <div className="mx-auto max-w-md overflow-hidden rounded-[30px] border border-[#C9A23F]/30 bg-[#061A12] p-4 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <SkeletonBlock className="h-7 w-44 rounded-full bg-emerald-950/80" />
          <SkeletonBlock className="h-7 w-20 rounded-full bg-emerald-950/80" />
        </div>
        <div className="rounded-3xl border border-[#D4A72C]/25 bg-[#082217]/60 p-4 space-y-3">
          <SkeletonBlock className="aspect-[16/9] w-full rounded-2xl bg-emerald-950/80" />
          <SkeletonBlock className="mx-auto h-24 w-24 rounded-3xl bg-emerald-950/90" />
          <SkeletonBlock className="mx-auto h-6 w-48 bg-emerald-950/80" />
          <SkeletonBlock className="mx-auto h-5 w-32 rounded-full bg-emerald-950/70" />
        </div>
        <div className="space-y-2.5">
          {[1, 2, 3, 4].map((n) => (
            <SkeletonBlock key={n} className="h-14 w-full rounded-2xl bg-emerald-950/70" />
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
      className="min-h-screen bg-[#070D17] pb-24"
    >
      <div className="mx-auto max-w-5xl px-4 pt-4 space-y-4">
        <div className="flex items-center justify-between rounded-2xl border border-slate-800 bg-[#0D1624] px-4 py-3">
          <div className="flex items-center gap-2.5">
            <SkeletonBlock className="h-9 w-9 rounded-xl" />
            <div className="space-y-1.5">
              <SkeletonBlock className="h-3.5 w-20" />
              <SkeletonBlock className="h-2.5 w-16" />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <SkeletonBlock className="h-8 w-20 rounded-xl" />
            <SkeletonBlock className="h-8 w-8 rounded-xl" />
          </div>
        </div>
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
          className="type-caption mt-4 inline-flex h-10 items-center justify-center rounded-xl bg-emerald-600 px-4 font-semibold text-white transition hover:bg-emerald-500"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
