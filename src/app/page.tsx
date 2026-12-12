import Link from 'next/link'
import { redirect } from 'next/navigation'
import type { Metadata } from 'next'
import {
  BarChart3,
  Boxes,
  CalendarCheck,
  FileText,
  MessageSquareText,
  QrCode,
  Receipt,
  Truck,
  Users,
} from 'lucide-react'
import { getRequestUser } from '@/lib/server/context'

export const metadata: Metadata = {
  title: 'Jangid Brothers — Business Suite',
  description:
    'Leads, quotations, inventory, invoices, deliveries and staff attendance for Jangid Brothers Pvt. Ltd., Udaipur.',
}

const FEATURES = [
  {
    icon: Users,
    title: 'Leads and customers',
    text: 'Every enquiry in one place, with follow-ups, owner and the full history of each customer.',
  },
  {
    icon: FileText,
    title: 'Quotations',
    text: 'Branded quotations with photos, GST (CGST, SGST or IGST), extra charges and your own terms — sent on WhatsApp.',
  },
  {
    icon: Receipt,
    title: 'Invoices and payments',
    text: 'Turn an accepted quotation into a GST invoice in one step and track what has been paid.',
  },
  {
    icon: Boxes,
    title: 'Inventory',
    text: 'Stock, prices and photos for every product, with low-stock alerts.',
  },
  {
    icon: QrCode,
    title: 'QR code cards',
    text: 'Print a card for each product and scan it in the showroom to add it straight to a quotation.',
  },
  {
    icon: Truck,
    title: 'Deliveries',
    text: 'What is due today, this week and what is running late, with reminders on the dashboard.',
  },
  {
    icon: CalendarCheck,
    title: 'Attendance and HR',
    text: 'Staff check in from the showroom, with leave and payroll records alongside.',
  },
  {
    icon: BarChart3,
    title: 'Analytics',
    text: 'Sales, conversion and team performance, updated as the day goes on.',
  },
  {
    icon: MessageSquareText,
    title: 'Ask AI',
    text: 'Ask about your own data in English or Hindi — “which deliveries are due this week?”',
  },
]

export default async function WelcomePage() {
  const { data: { user } } = await getRequestUser()
  if (user) redirect('/dashboard')

  return (
    <div className="app-canvas min-h-screen text-zinc-900">
      {/* ── Top bar ─────────────────────────────────────────────── */}
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
        <div className="flex items-center gap-3 min-w-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/jangid-logo.png" alt="Jangid — since 1965" className="h-11 w-auto flex-shrink-0 rounded-xl bg-white shadow-[var(--shadow-slab)]" />
          <div className="min-w-0">
            <p className="truncate font-display text-sm font-semibold leading-tight tracking-tight sm:text-base">Jangid Brothers Pvt. Ltd.</p>
            <p className="truncate text-xs text-zinc-500">A Symbol of Quality Furniture · Since 1965</p>
          </div>
        </div>
        <Link
          href="/login"
          className="flex-shrink-0 rounded-full bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2"
        >
          Log in
        </Link>
      </header>

      {/* ── Hero ────────────────────────────────────────────────── */}
      <section className="mx-auto max-w-6xl px-5 pb-10 pt-8 sm:px-8 sm:pt-14">
        <div className="walnut settle-in overflow-hidden rounded-3xl px-6 py-12 shadow-[var(--shadow-float)] sm:px-14 sm:py-20">
          <h1 className="max-w-3xl text-4xl font-semibold leading-[1.02] tracking-tight text-white sm:text-6xl lg:text-7xl">
            The whole showroom, from first enquiry to delivery.
          </h1>
          <p className="mt-6 max-w-xl text-base leading-relaxed text-orange-50/75 sm:text-lg">
            Leads, quotations, stock, invoices, deliveries and staff — one place for the
            Jangid Brothers team, on the phone or at the desk.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href="/login"
              className="btn-brass rounded-full px-6 py-3 text-sm font-semibold"
            >
              Log in to continue
            </Link>
            <a
              href="#features"
              className="rounded-full border border-white/20 bg-white/[0.08] px-6 py-3 text-sm font-semibold text-white hover:bg-white/[0.16] transition-colors"
            >
              See what it does
            </a>
          </div>
        </div>
      </section>

      {/* ── Features ────────────────────────────────────────────── */}
      <section id="features" className="mx-auto max-w-6xl px-5 pb-16 sm:px-8">
        <h2 className="text-2xl font-semibold tracking-tight sm:text-4xl">Everything in one place</h2>
        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <div key={title} className="slab-lift rounded-2xl border border-zinc-200 bg-white p-6">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-blue-100 to-blue-50 text-blue-700 ring-1 ring-blue-700/10">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="mt-4 font-display text-lg font-semibold tracking-tight">{title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-zinc-600">{text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── Footer ──────────────────────────────────────────────── */}
      <footer className="border-t border-zinc-200 bg-white/70">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-5 py-6 text-sm text-zinc-600 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <p>52 Saraswati Marg, Opp. M.B. College Ground, Udaipur, Rajasthan 313001</p>
          <p>
            <a href="tel:+919785640409" className="hover:text-blue-700">9785640409</a>
            {' · '}
            <a href="https://www.jangidbrothers.co.in" target="_blank" rel="noopener noreferrer" className="hover:text-blue-700">
              www.jangidbrothers.co.in
            </a>
          </p>
        </div>
      </footer>
    </div>
  )
}
