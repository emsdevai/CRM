'use client'

// The quotation as the customer will get it, shown over the quotation page. The
// GST type is shared with the drop-down on the page: changing it here changes it
// there, so what was previewed is what is downloaded and sent.

import { useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { Eye, Loader2, X } from 'lucide-react'
import { GST_VIEWS, withGstView, type GstView } from '@/lib/gst-view'

interface Props {
  quotationId: string
  number: string
  view: GstView
  onViewChange: (view: GstView) => void
}

export function QuotationPreview({ quotationId, number, view, onViewChange }: Props) {
  const [open, setOpen] = useState(false)
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null)
  const url = withGstView(`/api/quotations/${quotationId}/pdf?preview=1`, view)

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setLoadedUrl(null)
      }}
    >
      <Dialog.Trigger asChild>
        <button
          type="button"
          className="flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-50"
        >
          <Eye className="h-3.5 w-3.5" />
          Preview
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 bottom-0 z-50 flex h-[94dvh] flex-col overflow-hidden rounded-t-2xl bg-white shadow-xl focus:outline-none sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-[min(56rem,calc(100vw-2rem))] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl"
        >
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-zinc-200 px-4 py-3">
            <Dialog.Title className="text-base font-semibold text-zinc-900">Preview · {number}</Dialog.Title>
            <Dialog.Close className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 sm:order-last" aria-label="Close preview">
              <X className="h-4 w-4" />
            </Dialog.Close>
            <div role="group" aria-label="GST type" className="flex w-full gap-1 rounded-lg bg-zinc-100 p-1 sm:w-auto">
              {GST_VIEWS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={option.value === view}
                  onClick={() => onViewChange(option.value)}
                  className={`flex-1 whitespace-nowrap rounded-md px-2 py-1.5 text-xs font-medium transition-colors sm:px-3 sm:text-sm ${
                    option.value === view ? 'bg-white text-zinc-900 shadow-sm' : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  {option.short}
                </button>
              ))}
            </div>
          </div>
          <div className="relative min-h-0 flex-1 bg-zinc-200">
            {loadedUrl !== url && (
              <div role="status" className="absolute inset-0 z-10 flex items-center justify-center gap-2 bg-zinc-100 text-sm text-zinc-600">
                <Loader2 className="h-5 w-5 animate-spin text-blue-700" aria-hidden="true" />
                Opening the preview…
              </div>
            )}
            {/* A new frame for each type, so the browser's Back button is not filled with them. */}
            <iframe key={url} src={url} title={`Quotation ${number}`} onLoad={() => setLoadedUrl(url)} className="h-full w-full border-0" />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
