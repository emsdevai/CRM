import Link from 'next/link'
import { redirect } from 'next/navigation'
import type { CSSProperties } from 'react'
import type { Metadata } from 'next'
import QRCode from 'qrcode'
import { ArrowDown, ArrowRight, Sparkles } from 'lucide-react'
import { getRequestUser } from '@/lib/server/context'
import { HomeMotion } from '@/components/home/home-motion'
import { HeroWindow } from '@/components/home/hero-window'
import { Journey } from '@/components/home/journey'
import { FeatureGrid } from '@/components/home/feature-grid'
import './home.css'

export const metadata: Metadata = {
  title: 'Jangid Brothers — Business Suite',
  description:
    'Leads, quotations, inventory, invoices, deliveries and staff attendance for Jangid Brothers Pvt. Ltd., Udaipur.',
}

const v = (vars: Record<string, string | number>) => vars as CSSProperties

const HEADLINE = ['The', 'whole', 'showroom,', 'from', 'first', 'enquiry', 'to']
const STATEMENT =
  'An enquiry walks into the showroom. A quotation goes out on WhatsApp, the invoice is raised, the stock is counted and the delivery is tracked. One place for the whole team — and nothing is written twice.'
const MARKED = new Set(['quotation', 'WhatsApp,', 'stock', 'invoice', 'delivery'])

const BAND_A = ['Leads', 'Quotations', 'GST invoices', 'Inventory', 'QR code cards']
const BAND_B = ['Deliveries', 'Attendance', 'Analytics', 'Ask AI', 'WhatsApp']

const FIGURES = [
  { to: 1965, from: 1900, label: 'Making furniture in Udaipur since' },
  { to: 9, from: 0, label: 'Tools behind a single log-in' },
  { to: 3, from: 0, label: 'GST types handled: CGST, SGST and IGST' },
  { to: 2, from: 0, label: 'Languages the assistant understands' },
]

/** A real, scannable QR code drawn as one SVG path (no script in the browser). */
function Qr({ text }: { text: string }) {
  const { size, data } = QRCode.create(text, { errorCorrectionLevel: 'M' }).modules
  let d = ''
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (data[y * size + x]) d += `M${x} ${y}h1v1h-1z`
    }
  }
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full" shapeRendering="crispEdges" aria-hidden="true">
      <path d={d} fill="currentColor" />
    </svg>
  )
}

function Star() {
  return (
    <svg viewBox="0 0 24 24" className="hm-star" aria-hidden="true">
      <path fill="currentColor" d="M12 0c.9 6.6 4.5 10.2 12 12-7.5 1.8-11.1 5.4-12 12-.9-6.6-4.5-10.2-12-12 7.5-1.8 11.1-5.4 12-12z" />
    </svg>
  )
}

function Band({ words, reverse, speed }: { words: string[]; reverse?: boolean; speed: string }) {
  const row = (hidden: boolean) => (
    <div className="flex" aria-hidden={hidden || undefined}>
      {words.map((word, i) => (
        <span key={word} className={`hm-marquee-item ${i % 2 ? 'hm-outline' : ''}`}>
          {word}
          <Star />
        </span>
      ))}
    </div>
  )
  return (
    <div className="hm-marquee">
      <div className="hm-marquee-track" data-reverse={reverse ? '' : undefined} style={v({ '--t': speed })}>
        {row(false)}
        {row(true)}
        {row(true)}
        {row(true)}
      </div>
    </div>
  )
}

export default async function WelcomePage() {
  const { data: { user } } = await getRequestUser()
  if (user) redirect('/dashboard')

  const qr = <Qr text="https://www.jangidbrothers.co.in" />

  return (
    <div className="hm">
      <HomeMotion />
      <div className="hm-progress" aria-hidden="true" />

      {/* ── Top bar ─────────────────────────────────────────────── */}
      <header className="hm-nav flex items-center justify-between gap-3 py-2 pl-2.5 pr-2">
        <Link href="/" className="flex min-w-0 items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/jangid-logo.png" alt="Jangid — since 1965" className="h-10 w-auto flex-shrink-0 rounded-full bg-white" />
          <span className="min-w-0">
            <span className="block truncate font-display text-sm font-semibold leading-tight text-white">Jangid Brothers</span>
            <span className="block truncate text-[11px] text-[#e0bf5c]">
              <span className="hidden sm:inline">Quality furniture · </span>Since 1965
            </span>
          </span>
        </Link>
        <nav className="hidden items-center text-sm md:flex" aria-label="On this page">
          <a href="#journey" className="hm-nav-link">How it flows</a>
          <a href="#features" className="hm-nav-link">What it does</a>
          <a href="#contact" className="hm-nav-link">Contact</a>
        </nav>
        <Link href="/login" className="btn-brass flex flex-shrink-0 items-center gap-1.5 rounded-full px-5 py-2.5 text-sm font-semibold">
          Log in <ArrowRight className="hm-arrow h-4 w-4" aria-hidden="true" />
        </Link>
      </header>

      <main>
        {/* ── Hero ──────────────────────────────────────────────── */}
        <section className="hm-hero pb-14 pt-28 sm:pb-20 sm:pt-36">
          <div className="hm-rings" aria-hidden="true" />
          <div className="hm-blob hm-blob-a" aria-hidden="true" />
          <div className="hm-blob hm-blob-b" aria-hidden="true" />
          <div className="hm-grain" aria-hidden="true" />
          {[
            ['8%', '0s', '15s', '4rem', '3px'],
            ['21%', '4s', '19s', '-3rem', '4px'],
            ['37%', '9s', '16s', '2rem', '2px'],
            ['52%', '2s', '21s', '-5rem', '4px'],
            ['66%', '7s', '17s', '3rem', '3px'],
            ['79%', '11s', '20s', '-2rem', '2px'],
            ['91%', '5s', '18s', '-4rem', '4px'],
          ].map(([x, d, t, dx, s]) => (
            <span key={x} className="hm-dust" style={v({ '--x': x, '--d': d, '--t': t, '--dx': dx, '--s': s })} aria-hidden="true" />
          ))}

          <div className="hm-hero-copy mx-auto max-w-6xl px-5 text-center sm:px-8">
            <p className="hm-chip hm-fade-up" style={v({ '--d': '0.05s' })}>
              <span className="hm-chip-dot" aria-hidden="true" />
              The Jangid Brothers business suite
            </p>
            <h1 className="hm-h1 mt-6 sm:mt-8">
              {HEADLINE.map((word, i) => (
                <span key={i}>
                  <span className="hm-word">
                    <span style={v({ '--i': i })}>{word}</span>
                  </span>{' '}
                </span>
              ))}
              <span className="hm-word">
                <span className="hm-shine" style={v({ '--i': HEADLINE.length })}>delivery.</span>
              </span>
            </h1>
            <p className="hm-fade-up mx-auto mt-6 max-w-2xl text-base leading-relaxed text-orange-50/75 sm:mt-8 sm:text-xl" style={v({ '--d': '0.75s' })}>
              Leads, quotations, stock, invoices, deliveries and staff — one place for the
              Jangid Brothers team, on the phone or at the desk.
            </p>
            <div className="hm-fade-up mt-8 flex flex-wrap items-center justify-center gap-3 sm:mt-10" style={v({ '--d': '0.9s' })}>
              <Link href="/login" data-magnetic className="btn-brass flex items-center gap-2 rounded-full px-7 py-3.5 text-base font-semibold">
                Log in to continue <ArrowRight className="hm-arrow h-4 w-4" aria-hidden="true" />
              </Link>
              <a href="#journey" data-magnetic className="hm-ghost flex items-center gap-2 rounded-full px-7 py-3.5 text-base font-semibold">
                See how it flows <ArrowDown className="hm-scroll-cue h-4 w-4" aria-hidden="true" />
              </a>
            </div>
          </div>

          <HeroWindow qr={qr} />
        </section>

        {/* ── Moving band ───────────────────────────────────────── */}
        <section className="space-y-1 py-12 sm:py-16" aria-label="What is inside">
          <Band words={BAND_A} speed="44s" />
          <Band words={BAND_B} speed="52s" reverse />
        </section>

        {/* ── Statement ─────────────────────────────────────────── */}
        <section className="mx-auto max-w-5xl px-5 py-12 sm:px-8 sm:py-24">
          <p className="hm-statement">
            {STATEMENT.split(' ').map((word, i) => (
              <span key={i} style={v(MARKED.has(word) ? { '--i': i, '--word': '#9c4a1a' } : { '--i': i })}>
                {word}{' '}
              </span>
            ))}
          </p>
        </section>

        {/* ── Journey ───────────────────────────────────────────── */}
        <section id="journey" className="mx-auto max-w-6xl px-5 py-12 sm:px-8 sm:py-20">
          <div className="grid gap-10 lg:grid-cols-[20rem_1fr] lg:gap-16">
            <div className="lg:sticky lg:top-28 lg:self-start" data-reveal="left">
              <p className="text-sm font-semibold text-blue-700">How it flows</p>
              <h2 className="mt-3 font-display text-4xl font-semibold leading-[1.02] tracking-tight sm:text-5xl">
                One sale, five steps, nothing dropped.
              </h2>
              <p className="mt-4 text-base leading-relaxed text-zinc-600">
                Each step hands over to the next by itself. Follow the line.
              </p>
            </div>
            <Journey />
          </div>
        </section>

        {/* ── Features ──────────────────────────────────────────── */}
        <section id="features" className="px-3 py-10 sm:px-5 sm:py-16">
          <div className="hm-dark mx-auto max-w-[88rem] px-5 py-14 sm:px-10 sm:py-20">
            <div className="hm-grain" aria-hidden="true" />
            <div className="mx-auto max-w-6xl">
              <div className="max-w-2xl" data-reveal>
                <p className="hm-chip">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> What it does
                </p>
                <h2 className="mt-5 font-display text-4xl font-semibold leading-[1.02] tracking-tight sm:text-6xl">
                  Everything in <span className="brass-text">one place.</span>
                </h2>
                <p className="mt-4 text-base leading-relaxed text-orange-50/70 sm:text-lg">
                  Nine tools that share the same customers, products and numbers.
                </p>
              </div>
              <div className="mt-10 sm:mt-14">
                <FeatureGrid qr={qr} />
              </div>
            </div>
          </div>
        </section>

        {/* ── Figures ───────────────────────────────────────────── */}
        <section className="mx-auto max-w-6xl px-5 py-12 sm:px-8 sm:py-20" aria-label="In numbers">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-10 lg:grid-cols-4">
            {FIGURES.map((figure, i) => (
              <div key={figure.label} data-reveal style={v({ '--i': i })} className="flex flex-col-reverse justify-end border-t border-zinc-300 pt-5">
                <dt className="mt-2 text-sm leading-snug text-zinc-600">{figure.label}</dt>
                <dd className="font-display text-5xl font-semibold tracking-tight text-[var(--walnut-800)] sm:text-7xl">
                  <span className="hm-count" style={v({ '--hm-n': figure.to, '--from': figure.from })} aria-hidden="true" />
                  <span className="sr-only">{figure.to}</span>
                </dd>
              </div>
            ))}
          </dl>
        </section>

        {/* ── Closing ───────────────────────────────────────────── */}
        <section className="px-3 pb-10 sm:px-5 sm:pb-16">
          <div className="hm-cta mx-auto max-w-[88rem]" data-reveal="pop">
            <div className="hm-cta-inner px-6 py-16 text-center text-white sm:px-10 sm:py-28">
              <div className="hm-grain" aria-hidden="true" />
              <h2 className="hm-h1 mx-auto max-w-4xl">
                Open the <span className="brass-text">showroom.</span>
              </h2>
              <p className="mx-auto mt-5 max-w-xl text-base leading-relaxed text-orange-50/70 sm:text-lg">
                For the Jangid Brothers team. Log in with the account your admin gave you.
              </p>
              <div className="mt-9 flex justify-center">
                <Link href="/login" data-magnetic className="btn-brass halo flex items-center gap-2 rounded-full px-8 py-4 text-base font-semibold">
                  Log in <ArrowRight className="hm-arrow h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* ── Footer ──────────────────────────────────────────────── */}
      <footer id="contact" className="border-t border-zinc-200 bg-white/70">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-5 py-6 text-sm text-zinc-600 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <p>
            <span className="font-semibold text-zinc-900">Jangid Brothers Pvt. Ltd.</span>
            {' · '}52 Saraswati Marg, Opp. M.B. College Ground, Udaipur, Rajasthan 313001
          </p>
          <p className="flex-shrink-0">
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
