import type { CSSProperties, ReactNode } from 'react'
import {
  BarChart3,
  Boxes,
  CalendarCheck,
  Check,
  CheckCheck,
  FileText,
  MessageCircle,
  QrCode,
  Receipt,
  Sparkles,
  Truck,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { AskDemo } from './ask-demo'

const v = (vars: Record<string, string | number>) => vars as CSSProperties

function Tile({
  i,
  span,
  icon: Icon,
  title,
  text,
  children,
}: {
  i: number
  span: string
  icon: LucideIcon
  title: string
  text: string
  children: ReactNode
}) {
  return (
    <div data-reveal className={span} style={v({ '--i': i % 3 })}>
      <article className="hm-tile h-full">
        <div className="flex items-start gap-4">
          <span className="hm-icon">
            <Icon className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h3 className="font-display text-lg font-semibold tracking-tight text-white">{title}</h3>
            <p className="mt-1 text-sm leading-relaxed text-orange-50/65">{text}</p>
          </div>
        </div>
        <div className="mt-5 flex flex-1 flex-col justify-end" aria-hidden="true">
          {children}
        </div>
      </article>
    </div>
  )
}

const STAGES = ['New', 'Contacted', 'Quoted', 'Won']
const STOCK = [78, 56, 92, 14, 64, 40]
const WEEK = ['M', 'T', 'W', 'T', 'F', 'S']

/** Nine tools, each with a small moving picture of what it does. */
export function FeatureGrid({ qr }: { qr: ReactNode }) {
  return (
    <div className="hm-tiles grid gap-4 lg:grid-cols-12" data-spot-group>
      {/* Ask AI: the big one, with a conversation that plays itself */}
      <div data-reveal className="lg:col-span-7 lg:row-span-2">
        <article className="hm-tile h-full">
          <div className="flex items-start gap-4">
            <span className="hm-icon">
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h3 className="font-display text-xl font-semibold tracking-tight text-white sm:text-2xl">Ask AI, and it does the work</h3>
              <p className="mt-1 max-w-lg text-sm leading-relaxed text-orange-50/65">
                Ask about your own data, or tell it to add a lead, make a quotation or record a payment — in English or Hindi.
              </p>
            </div>
          </div>
          <div className="mt-5 flex flex-1 flex-col justify-end gap-3">
            <AskDemo />
            <div className="flex flex-wrap gap-2 text-xs text-orange-50/70">
              {['English', 'हिन्दी', 'Adds leads', 'Makes quotations', 'Records payments'].map((chip) => (
                <span key={chip} className="rounded-full border border-white/10 bg-white/[0.05] px-3 py-1">
                  {chip}
                </span>
              ))}
            </div>
          </div>
        </article>
      </div>

      <Tile i={1} span="lg:col-span-5" icon={FileText} title="Quotations" text="Branded, with photos, GST and your own terms — sent on WhatsApp.">
        <div className="hm-panel relative p-4">
          <div className="space-y-2">
            <div className="h-2 w-1/3 rounded-full bg-[#e0bf5c]/70" />
            <div className="h-2 w-5/6 rounded-full bg-white/15" />
            <div className="h-2 w-2/3 rounded-full bg-white/15" />
            <div className="h-2 w-1/2 rounded-full bg-white/10" />
          </div>
          <span className="hm-send absolute -top-3 right-3 flex items-center gap-1.5 rounded-full bg-emerald-500 px-3 py-1.5 text-[11px] font-semibold text-white shadow-lg">
            <MessageCircle className="h-3.5 w-3.5" /> Sent <CheckCheck className="h-3.5 w-3.5" />
          </span>
        </div>
      </Tile>

      <Tile i={2} span="lg:col-span-5" icon={Receipt} title="Invoices and payments" text="A GST invoice in one step, and a clear view of what has been paid.">
        <div className="hm-panel p-4">
          <div className="flex items-center justify-between text-xs text-orange-50/60">
            <span>Received</span>
            <span className="hm-paid rounded-full bg-emerald-400/20 px-2 py-0.5 font-semibold text-emerald-300">Paid in full</span>
          </div>
          <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-white/10">
            <div className="hm-pay h-full rounded-full bg-gradient-to-r from-[#c66f31] via-[#e0bf5c] to-emerald-400" />
          </div>
        </div>
      </Tile>

      <Tile i={0} span="lg:col-span-4" icon={Users} title="Leads and customers" text="Every enquiry, its owner, its follow-ups and the customer’s full history.">
        <div className="hm-panel p-4">
          <div className="relative h-7">
            <span className="hm-lead-token absolute left-[75%] top-0 flex h-7 w-1/4 items-center justify-center rounded-full bg-white/15 text-[11px] font-semibold text-white">
              Lead
            </span>
          </div>
          <div className="mt-2 grid grid-cols-4 text-center text-[10px] text-orange-50/50">
            {STAGES.map((stage) => (
              <span key={stage} className="border-t border-white/10 pt-1.5">
                {stage}
              </span>
            ))}
          </div>
        </div>
      </Tile>

      <Tile i={1} span="lg:col-span-4" icon={Boxes} title="Inventory" text="Stock, prices and photos for every product, with low-stock alerts.">
        <div className="hm-panel flex h-28 items-end gap-2 p-4">
          {STOCK.map((h, i) => (
            <span key={i} className="relative flex h-full flex-1 items-end">
              <span
                className={`hm-stock-bar w-full rounded-t-md ${h < 20 ? 'hm-low bg-rose-400' : 'bg-gradient-to-t from-[#c66f31] to-[#e0bf5c]'}`}
                style={v({ '--i': i, height: `${h}%` })}
              />
              {h < 20 && (
                <span className="absolute -top-1 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-rose-400/20 px-1.5 py-0.5 text-[9px] font-semibold text-rose-200">
                  Low
                </span>
              )}
            </span>
          ))}
        </div>
      </Tile>

      <Tile i={2} span="lg:col-span-4" icon={QrCode} title="QR code cards" text="Print a card for each product; scan it in the showroom to quote it.">
        <div className="hm-panel flex items-center justify-center p-4">
          <div className="relative h-24 w-24 rounded-xl bg-white p-2 text-[#1d0d06]">
            {qr}
            <span className="hm-scan absolute inset-x-1 top-[4%] h-0.5 rounded-full bg-[#c66f31] shadow-[0_0_12px_3px_rgb(224_191_92_/_0.9)]" />
          </div>
        </div>
      </Tile>

      <Tile i={0} span="lg:col-span-5" icon={Truck} title="Deliveries" text="Due today, this week and running late — with reminders on the dashboard.">
        <div className="hm-panel grid grid-cols-3 divide-x divide-white/10 py-3 text-center">
          {[
            { label: 'Today', value: 2, tone: 'text-[#f5e3a6]' },
            { label: 'This week', value: 5, tone: 'text-white' },
            { label: 'Running late', value: 1, tone: 'hm-low text-rose-300' },
          ].map((cell) => (
            <div key={cell.label}>
              <p className={`font-display text-2xl font-semibold ${cell.tone}`}>{cell.value}</p>
              <p className="text-[11px] text-orange-50/55">{cell.label}</p>
            </div>
          ))}
        </div>
      </Tile>

      <Tile i={1} span="lg:col-span-3" icon={CalendarCheck} title="Attendance and HR" text="Check-in from the showroom, with leave alongside.">
        <div className="hm-panel flex justify-between gap-1 p-3">
          {WEEK.map((day, i) => (
            <span key={i} className="flex flex-col items-center gap-1.5 text-[10px] text-orange-50/50">
              <span className="hm-day flex h-6 w-6 items-center justify-center rounded-full bg-[#e0bf5c] text-[#1d0d06]" style={v({ '--i': i })}>
                <Check className="h-3.5 w-3.5" strokeWidth={3} />
              </span>
              {day}
            </span>
          ))}
        </div>
      </Tile>

      <Tile i={2} span="lg:col-span-4" icon={BarChart3} title="Analytics" text="Sales, conversion and team performance, as the day goes on.">
        <div className="hm-panel p-3">
          <svg viewBox="0 0 240 70" className="h-auto w-full" preserveAspectRatio="none">
            <defs>
              <linearGradient id="hm-area" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#e0bf5c" stopOpacity="0.45" />
                <stop offset="1" stopColor="#e0bf5c" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path className="hm-area" d="M0 58 C 30 52, 40 30, 70 36 S 110 54, 140 30 S 190 22, 240 6 L 240 70 L 0 70 Z" fill="url(#hm-area)" />
            <path
              className="hm-draw"
              pathLength={1}
              d="M0 58 C 30 52, 40 30, 70 36 S 110 54, 140 30 S 190 22, 240 6"
              fill="none"
              stroke="#f5e3a6"
              strokeWidth="2.5"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        </div>
      </Tile>
    </div>
  )
}
