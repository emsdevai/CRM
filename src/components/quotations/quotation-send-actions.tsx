'use client'

// Preview, download and WhatsApp for a quotation, with the choice of how GST is written on
// it. Whatever is chosen here is what is previewed, downloaded and sent.

import { useState } from 'react'
import { ChevronDown, Download } from 'lucide-react'
import { DocumentShare } from '@/components/shared/document-share'
import { QuotationPreview } from '@/components/quotations/quotation-preview'
import { GST_VIEWS, parseGstView, withGstView, type GstView } from '@/lib/gst-view'

interface Props {
  quotationId: string
  defaultView: GstView
  /** "/q/<code>"; null when customer links are off. */
  sharePath: string | null
  whatsappTo: string | null
  customerName: string | null
  number: string
  companyName: string
}

export function QuotationSendActions({ quotationId, defaultView, sharePath, ...share }: Props) {
  const [view, setView] = useState<GstView>(defaultView)
  const chosen = GST_VIEWS.find((option) => option.value === view)!
  const documentUrl = withGstView(`/api/quotations/${quotationId}/pdf`, view)

  return (
    <>
      <div className="relative">
        <select
          aria-label="How GST is shown on the quotation"
          title={chosen.hint}
          value={view}
          onChange={(event) => setView(parseGstView(event.target.value) ?? defaultView)}
          className="appearance-none rounded-lg border border-zinc-200 bg-white py-1.5 pl-3 pr-8 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          {GST_VIEWS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" aria-hidden="true" />
      </div>
      <QuotationPreview quotationId={quotationId} number={share.number} view={view} onViewChange={setView} />
      <a
        href={documentUrl}
        target="_blank"
        rel="noopener"
        className="flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-50"
      >
        <Download className="h-3.5 w-3.5" />
        Download PDF
      </a>
      {/* A new view needs a new PDF, so the dialog starts afresh with it. */}
      <DocumentShare
        key={view}
        kind="quotation"
        documentUrl={documentUrl}
        sharePath={sharePath && withGstView(sharePath, view)}
        viewLabel={chosen.label}
        {...share}
      />
    </>
  )
}
