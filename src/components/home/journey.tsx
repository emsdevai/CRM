import type { CSSProperties, ReactNode } from 'react'
import { CalendarClock, CheckCheck, MapPin, MessageCircle, Store } from 'lucide-react'

const v = (vars: Record<string, string | number>) => vars as CSSProperties

function Row({ i, label, value }: { i: number; label: string; value: ReactNode }) {
  return (
    <div className="hm-line-in flex items-center justify-between gap-3 text-xs" style={v({ '--i': i })}>
      <span className="text-zinc-500">{label}</span>
      <span className="font-medium text-zinc-900">{value}</span>
    </div>
  )
}

const STEPS: { title: string; text: string; mock: ReactNode }[] = [
  {
    title: 'An enquiry walks in',
    text: 'Name, phone, what they are looking for and who is looking after them. The follow-up is set, so nobody is forgotten.',
    mock: (
      <div className="hm-mock space-y-2.5 p-4">
        <div className="hm-line-in flex items-center gap-3" style={v({ '--i': 0 })}>
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-100 text-xs font-semibold text-blue-800">WC</span>
          <span className="text-sm font-semibold">Walk-in customer</span>
          <span className="ml-auto rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-medium text-emerald-700">New</span>
        </div>
        <Row i={1} label="Looking for" value="3-seater sofa" />
        <Row i={2} label="Came from" value={<span className="inline-flex items-center gap-1"><Store className="h-3 w-3" /> Showroom</span>} />
        <Row i={3} label="Follow up" value={<span className="inline-flex items-center gap-1 text-blue-700"><CalendarClock className="h-3 w-3" /> Tomorrow, 11 am</span>} />
      </div>
    ),
  },
  {
    title: 'A quotation goes out',
    text: 'Scan the product’s QR card or pick it from the catalogue. Photos, GST and your terms are filled in, and it leaves on WhatsApp.',
    mock: (
      <div className="hm-mock relative space-y-2 p-4">
        <p className="hm-line-in text-[10px] font-semibold tracking-wide text-zinc-400" style={v({ '--i': 0 })}>QUOTATION</p>
        <Row i={1} label="Velvet 3-seater sofa × 1" value="₹32,000" />
        <Row i={2} label="Marble dining set × 1" value="₹65,000" />
        <Row i={3} label="GST 18%" value="₹17,460" />
        <div className="hm-line-in flex items-center justify-between border-t border-dashed border-zinc-300 pt-2 text-sm font-semibold" style={v({ '--i': 4 })}>
          <span>Total</span>
          <span>₹1,14,460</span>
        </div>
        <span
          className="hm-pop-in absolute -right-2 -top-3 flex items-center gap-1.5 rounded-full bg-emerald-500 px-3 py-1.5 text-[11px] font-semibold text-white shadow-lg"
          style={v({ '--d': '1.1s', '--from-r': '-10deg' })}
        >
          <MessageCircle className="h-3.5 w-3.5" /> Sent <CheckCheck className="h-3.5 w-3.5" />
        </span>
      </div>
    ),
  },
  {
    title: 'The stock is held',
    text: 'The moment a quotation is sent, its pieces are kept aside, so the same sofa is not promised to two customers. Cancel it and they are free again.',
    mock: (
      <div className="hm-mock grid grid-cols-2 gap-3 p-4">
        <div>
          <p className="text-[11px] text-zinc-500">Free to sell</p>
          <p className="font-display text-2xl font-semibold">7</p>
          <div className="mt-2 flex flex-wrap gap-1">
            {Array.from({ length: 7 }, (_, i) => (
              <span key={i} className="h-4 w-4 rounded-[5px] bg-blue-700" />
            ))}
          </div>
        </div>
        <div className="rounded-xl border border-dashed border-amber-400 bg-amber-50 p-3">
          <p className="text-[11px] text-amber-800">Held for this quotation</p>
          <p className="font-display text-2xl font-semibold text-amber-900">1</p>
          <span className="hm-unit-move mt-2 block h-4 w-4 rounded-[5px] bg-amber-500" style={v({ '--from-x': '-7rem' })} />
        </div>
      </div>
    ),
  },
  {
    title: 'It becomes an invoice',
    text: 'One tap turns the accepted quotation into a GST invoice. Advance, part payments and the balance are all kept on it.',
    mock: (
      <div className="hm-mock relative space-y-2.5 p-4">
        <p className="hm-line-in text-[10px] font-semibold tracking-wide text-zinc-400" style={v({ '--i': 0 })}>TAX INVOICE</p>
        <Row i={1} label="Invoice total" value="₹1,14,460" />
        <Row i={2} label="Received" value="₹1,14,460" />
        <div className="h-2 overflow-hidden rounded-full bg-zinc-200">
          <div className="hm-grow h-full rounded-full bg-gradient-to-r from-blue-700 to-emerald-500" style={v({ '--d': '0.8s' })} />
        </div>
        <span className="hm-stamp absolute right-3 top-2.5 -rotate-6 rounded-md border-2 border-emerald-600 px-2.5 py-0.5 font-display text-sm font-bold tracking-widest text-emerald-600">
          PAID
        </span>
      </div>
    ),
  },
  {
    title: 'And it is delivered',
    text: 'Every delivery has a date. The dashboard shows what is due today, this week and what is running late.',
    mock: (
      <div className="hm-mock p-3">
        <svg viewBox="0 0 320 110" className="h-auto w-full" role="img" aria-label="A delivery van on its way to the customer">
          <path d="M 18 82 C 80 20, 150 118, 296 40" fill="none" stroke="rgb(67 33 15 / 0.14)" strokeWidth="10" strokeLinecap="round" />
          <path className="hm-road" d="M 18 82 C 80 20, 150 118, 296 40" fill="none" stroke="#c79a33" strokeWidth="2" strokeLinecap="round" />
          <circle cx="18" cy="82" r="6" fill="#9c4a1a" />
          <g className="hm-pin" style={{ transformOrigin: '296px 40px' }}>
            <circle cx="296" cy="40" r="11" fill="#10b981" opacity="0.2" />
            <circle cx="296" cy="40" r="6" fill="#10b981" />
          </g>
          <g className="hm-van" style={{ offsetPath: "path('M 18 82 C 80 20, 150 118, 296 40')" }}>
            <rect x="-13" y="-12" width="17" height="12" rx="2.5" fill="#43210f" />
            <rect x="4" y="-8" width="9" height="8" rx="2" fill="#9c4a1a" />
            <circle cx="-7" cy="1" r="3" fill="#1d0d06" />
            <circle cx="7" cy="1" r="3" fill="#1d0d06" />
          </g>
        </svg>
        <div className="mt-1 flex items-center justify-between px-1 text-[11px] text-zinc-500">
          <span>Showroom, Udaipur</span>
          <span className="inline-flex items-center gap-1 font-medium text-emerald-700"><MapPin className="h-3 w-3" /> Customer</span>
        </div>
      </div>
    ),
  },
]

/** The five steps of a sale, on a line that fills as the page is scrolled. */
export function Journey() {
  return (
    <ol className="relative space-y-6 pl-14 sm:space-y-8 sm:pl-16">
      <li className="hm-rail" aria-hidden="true">
        <div className="hm-rail-fill" />
      </li>
      {STEPS.map((step, i) => (
        <li key={step.title} className="relative">
          <span className="hm-node -ml-14 sm:-ml-16" aria-hidden="true">
            {String(i + 1).padStart(2, '0')}
          </span>
          <div data-reveal="right">
            <article className="hm-step-card grid gap-5 p-5 sm:p-6 md:grid-cols-[1fr_17rem] md:items-center">
              <div>
                <h3 className="font-display text-xl font-semibold tracking-tight sm:text-2xl">{step.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-zinc-600 sm:text-[15px]">{step.text}</p>
              </div>
              {step.mock}
            </article>
          </div>
        </li>
      ))}
    </ol>
  )
}
