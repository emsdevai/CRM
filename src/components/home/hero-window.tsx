import type { CSSProperties } from 'react'
import {
  BarChart3,
  Bell,
  Boxes,
  CheckCheck,
  FileText,
  LayoutDashboard,
  Lock,
  MessageCircle,
  Receipt,
  Search,
  Truck,
  Users,
} from 'lucide-react'

const v = (vars: Record<string, string | number>) => vars as CSSProperties

const MENU = [
  { icon: LayoutDashboard, label: 'Dashboard', on: true },
  { icon: Users, label: 'Leads' },
  { icon: FileText, label: 'Quotations' },
  { icon: Receipt, label: 'Invoices' },
  { icon: Truck, label: 'Deliveries' },
  { icon: Boxes, label: 'Inventory' },
  { icon: BarChart3, label: 'Analytics' },
]

// Sample figures: this is a picture of the product, not anyone's real numbers.
const KPIS = [
  { label: 'Revenue this month', value: '₹8,42,500', note: '▲ 12% on last month' },
  { label: 'Open leads', value: '48', note: '6 need a follow-up' },
  { label: 'Quotations sent', value: '23', note: '9 waiting for a reply' },
  { label: 'Deliveries due', value: '5', note: '2 are today' },
]
const BARS = [38, 52, 44, 61, 48, 72, 58, 80, 66, 74, 92, 84]
const PIPELINE = [
  { stage: 'New', share: 92 },
  { stage: 'Contacted', share: 70 },
  { stage: 'Quotation sent', share: 48 },
  { stage: 'Won', share: 30 },
]

/**
 * The picture of the app in the hero: drawn in HTML so it stays sharp at any
 * size, leans back in 3D and straightens as the page is scrolled (home.css).
 */
export function HeroWindow({ qr }: { qr: React.ReactNode }) {
  return (
    <div className="hm-stage mx-auto mt-12 max-w-6xl px-4 sm:mt-16 sm:px-8" data-pointer aria-hidden="true">
      <div className="hm-stage-glow" />

      {/* Cards floating around the window */}
      <div className="hm-sat left-0 top-[14%] hidden md:block lg:-left-4" style={v({ '--depth': 22, '--d': '1.7s' })}>
        <div className="flex items-center gap-3 px-4 py-3" style={v({ '--r': '-2deg', '--t': '5.5s' })}>
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500 text-white">
            <MessageCircle className="h-4 w-4" />
          </span>
          <span>
            <span className="block text-sm font-semibold leading-tight">Quotation sent</span>
            <span className="flex items-center gap-1 text-xs text-zinc-500">
              on WhatsApp <CheckCheck className="h-3.5 w-3.5 text-sky-500" />
            </span>
          </span>
        </div>
      </div>
      <div className="hm-sat right-0 top-[34%] hidden md:block lg:-right-6" style={v({ '--depth': -26, '--d': '1.9s' })}>
        <div className="flex items-center gap-3 px-4 py-3" style={v({ '--r': '2deg', '--t': '6.5s', '--fd': '-2s' })}>
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-amber-100 text-amber-700">
            <Lock className="h-4 w-4" />
          </span>
          <span>
            <span className="block text-sm font-semibold leading-tight">Stock updated</span>
            <span className="block text-xs text-zinc-500">1 sofa sold on this invoice</span>
          </span>
        </div>
      </div>
      <div className="hm-sat bottom-[10%] left-2 hidden lg:block lg:-left-10" style={v({ '--depth': 34, '--d': '2.1s' })}>
        <div className="p-3" style={v({ '--r': '3deg', '--t': '7s', '--fd': '-1s' })}>
          <div className="h-20 w-20 text-zinc-900">{qr}</div>
          <span className="mt-1.5 block text-center font-mono text-[10px] text-zinc-500">JB-SF-001</span>
        </div>
      </div>
      <div className="hm-sat bottom-[18%] right-2 hidden md:block lg:-right-12" style={v({ '--depth': -18, '--d': '2.3s' })}>
        <div className="flex items-center gap-3 px-4 py-3" style={v({ '--r': '-3deg', '--t': '6s', '--fd': '-3s' })}>
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-100 text-blue-700">
            <Truck className="h-4 w-4" />
          </span>
          <span>
            <span className="block text-sm font-semibold leading-tight">Out for delivery</span>
            <span className="block text-xs text-zinc-500">Reaching by 4 pm today</span>
          </span>
        </div>
      </div>

      <div className="hm-window-lean">
        <div className="hm-window-tilt">
          <div className="hm-window">
            <div className="flex">
              {/* Side menu */}
              <div className="hidden w-48 flex-none flex-col gap-1 bg-[linear-gradient(170deg,var(--walnut-600),var(--walnut-800)_45%,var(--walnut-900))] p-4 md:flex">
                <div className="mb-4 flex items-center gap-2.5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/brand/jangid-logo.png" alt="" className="h-9 w-auto rounded-lg bg-white" />
                  <span className="text-xs font-semibold leading-tight text-white">
                    Jangid Brothers
                    <span className="block font-normal text-[#e0bf5c]">Since 1965</span>
                  </span>
                </div>
                {MENU.map(({ icon: Icon, label, on }) => (
                  <span
                    key={label}
                    className={
                      on
                        ? 'flex items-center gap-2.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-medium text-white shadow-[inset_2px_0_0_#e0bf5c]'
                        : 'flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs text-orange-50/60'
                    }
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {label}
                  </span>
                ))}
              </div>

              {/* Screen */}
              <div className="min-w-0 flex-1 p-3 sm:p-5">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 flex-1 items-center gap-2 rounded-full border border-zinc-200 bg-white px-3.5 text-xs text-zinc-400">
                    <Search className="h-3.5 w-3.5" /> Search or jump to…
                  </span>
                  <span className="flex h-9 w-9 flex-none items-center justify-center rounded-full border border-zinc-200 bg-white text-zinc-500">
                    <Bell className="h-4 w-4" />
                  </span>
                  <span className="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-blue-700 text-xs font-semibold text-white">
                    JB
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2.5 sm:mt-4 sm:gap-3 lg:grid-cols-4">
                  {KPIS.map((kpi, i) => (
                    <div key={kpi.label} className="hm-kpi rounded-2xl border border-zinc-200 bg-white p-3 sm:p-4" style={v({ '--i': i })}>
                      <p className="truncate text-[11px] text-zinc-500">{kpi.label}</p>
                      <p className="mt-1 font-display text-lg font-semibold tracking-tight sm:text-2xl">{kpi.value}</p>
                      <p className="mt-0.5 truncate text-[10px] text-blue-700 sm:text-[11px]">{kpi.note}</p>
                    </div>
                  ))}
                </div>

                <div className="mt-2.5 grid gap-2.5 sm:mt-3 sm:gap-3 lg:grid-cols-5">
                  <div className="rounded-2xl border border-zinc-200 bg-white p-3 sm:p-4 lg:col-span-3">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold">Revenue</p>
                      <p className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] text-zinc-500">Last 12 weeks</p>
                    </div>
                    <div className="mt-3 flex h-24 items-end gap-1.5 sm:h-32 sm:gap-2">
                      {BARS.map((h, i) => (
                        <span
                          key={i}
                          className="hm-bar flex-1 rounded-t-md bg-gradient-to-t from-blue-700 to-[#e0bf5c]"
                          style={v({ '--i': i, height: `${h}%`, opacity: 0.55 + (h / 100) * 0.45 })}
                        />
                      ))}
                    </div>
                  </div>
                  <div className="hidden rounded-2xl border border-zinc-200 bg-white p-4 sm:block lg:col-span-2">
                    <p className="text-xs font-semibold">Pipeline</p>
                    <div className="mt-3 space-y-2.5">
                      {PIPELINE.map((row, i) => (
                        <div key={row.stage}>
                          <p className="mb-1 text-[11px] text-zinc-500">{row.stage}</p>
                          <div className="h-2 overflow-hidden rounded-full bg-zinc-100">
                            <div
                              className="hm-fill h-full rounded-full bg-gradient-to-r from-blue-700 to-[#e0bf5c]"
                              style={v({ '--i': i, width: `${row.share}%` })}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <p className="mt-4 text-center text-[11px] text-orange-50/35">A picture of the dashboard, with sample figures.</p>
    </div>
  )
}
