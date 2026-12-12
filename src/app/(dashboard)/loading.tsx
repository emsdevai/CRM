/**
 * Shown the moment a page in the dashboard is opened, while its data loads.
 * The sidebar and top bar stay in place; only this content area is a placeholder,
 * so a click is acknowledged at once instead of the old page sitting frozen.
 */
export default function DashboardLoading() {
  return (
    <div className="animate-pulse" role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">Loading…</span>

      {/* Page header */}
      <div className="flex items-center justify-between gap-4 mb-6">
        <div className="space-y-2">
          <div className="h-6 w-44 rounded-md bg-zinc-200" />
          <div className="h-4 w-64 max-w-[60vw] rounded-md bg-zinc-100" />
        </div>
        <div className="h-9 w-28 rounded-lg bg-zinc-200" />
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="rounded-xl border border-zinc-200 bg-white p-4 space-y-3">
            <div className="h-3.5 w-20 rounded bg-zinc-100" />
            <div className="h-7 w-24 rounded bg-zinc-200" />
          </div>
        ))}
      </div>

      {/* Table / list */}
      <div className="rounded-xl border border-zinc-200 bg-white">
        <div className="px-5 py-4 border-b border-zinc-100">
          <div className="h-4 w-40 rounded bg-zinc-200" />
        </div>
        <div className="divide-y divide-zinc-100">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <div key={i} className="flex items-center gap-4 px-5 py-3.5">
              <div className="h-4 w-1/4 rounded bg-zinc-100" />
              <div className="h-4 w-1/5 rounded bg-zinc-100" />
              <div className="hidden sm:block h-4 w-1/6 rounded bg-zinc-100" />
              <div className="ml-auto h-4 w-16 rounded bg-zinc-100" />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
