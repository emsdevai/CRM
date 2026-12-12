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
    <div className="min-h-screen bg-[#fdf9f4] text-zinc-900">
      {/* ── Top bar ─────────────────────────────────────────────── */}
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
        <div className="flex items-center gap-3 min-w-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/jangid-logo.png" alt="Jangid — since 1965" className="h-11 w-auto flex-shrink-0 rounded-md bg-white" />
          <div className="min-w-0">
            <p className="truncate text-sm font-bold leading-tight sm:text-base">Jangid Brothers Pvt. Ltd.</p>
            <p className="truncate text-xs text-zinc-500">A Symbol of Quality Furniture · Since 1965</p>
          </div>
        </div>
        <Link
          href="/login"
          className="flex-shrink-0 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2"
        >
          Log in
        </Link>
      </header>

      {/* ── Hero ────────────────────────────────────────────────── */}
      <section className="mx-auto max-w-6xl px-5 pb-10 pt-8 sm:px-8 sm:pt-14">
        <div className="overflow-hidden rounded-3xl bg-gradient-to-br from-blue-800 to-blue-950 px-6 py-12 text-white sm:px-12 sm:py-16">
          <p className="text-sm font-medium uppercase tracking-widest text-gold-300">Business suite</p>
          <h1 className="mt-3 max-w-2xl text-3xl font-bold leading-tight tracking-tight sm:text-5xl">
            The whole showroom, from first enquiry to delivery.
          </h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-blue-100 sm:text-lg">
            Leads, quotations, stock, invoices, deliveries and staff — one place for the
            Jangid Brothers team, on the phone or at the desk.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href="/login"
              className="rounded-lg bg-white px-5 py-2.5 text-sm font-semibold text-blue-800 hover:bg-blue-50 transition-colors"
            >
              Log in to continue
            </Link>
            <a
              href="#features"
              className="rounded-lg border border-white/30 px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/10 transition-colors"
            >
              See what it does
            </a>
          </div>
        </div>
      </section>

      {/* ── Features ────────────────────────────────────────────── */}
      <section id="features" className="mx-auto max-w-6xl px-5 pb-16 sm:px-8">
        <h2 className="text-xl font-bold sm:text-2xl">Everything in one place</h2>
        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <div key={title} className="rounded-2xl border border-blue-100 bg-white p-5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-base font-semibold">{title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-zinc-600">{text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── Footer ──────────────────────────────────────────────── */}
      <footer className="border-t border-blue-100 bg-white">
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
