'use client'

// The customer's "Download PDF" page: makes the PDF from their view of the
// quotation or invoice, starts the download, and leaves a button in case the
// browser did not save it by itself.

import { useEffect, useRef, useState } from 'react'
import { Download, FileText, Loader2, TriangleAlert } from 'lucide-react'
import { buildDocumentPdf } from '@/lib/client/document-pdf'
import { pdfFileName } from '@/lib/pdf-pages'

type State =
  | { status: 'working' }
  | { status: 'ready'; name: string; url: string }
  | { status: 'failed'; message: string }

export function CustomerPdf({
  documentPath,
  kind = 'quotation',
}: {
  documentPath: string
  kind?: 'quotation' | 'invoice'
}) {
  const [state, setState] = useState<State>({ status: 'working' })
  const started = useRef(false)
  const downloadLink = useRef<HTMLAnchorElement>(null)

  useEffect(() => {
    if (started.current) return
    started.current = true
    buildDocumentPdf(documentPath, (title) => pdfFileName(title || (kind === 'invoice' ? 'Invoice' : 'Quotation'), ''))
      .then((file) => setState({ status: 'ready', name: file.name, url: URL.createObjectURL(file) }))
      .catch((error: unknown) =>
        setState({
          status: 'failed',
          message: error instanceof Error ? error.message : 'The PDF could not be made.',
        }),
      )
  }, [documentPath])

  // Start the download once the file exists.
  useEffect(() => {
    if (state.status === 'ready') downloadLink.current?.click()
  }, [state.status])

  return (
    <main className="flex min-h-dvh items-center justify-center bg-zinc-100 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-sm ring-1 ring-zinc-200">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/jangid-logo.png" alt="Jangid Brothers" width={116} height={77} className="mx-auto h-16 w-auto" />

        {state.status === 'working' && (
          <div role="status" aria-live="polite">
            <Loader2 className="mx-auto mt-6 h-8 w-8 animate-spin text-blue-700" aria-hidden="true" />
            <h1 className="mt-4 text-base font-semibold text-zinc-900">Preparing your {kind}…</h1>
            <p className="mt-1 text-sm text-zinc-500">This takes a few seconds.</p>
          </div>
        )}

        {state.status === 'ready' && (
          <div role="status" aria-live="polite">
            <FileText className="mx-auto mt-6 h-8 w-8 text-blue-700" aria-hidden="true" />
            <h1 className="mt-4 text-base font-semibold text-zinc-900">Your {kind} is ready</h1>
            <p className="mt-1 break-words text-sm text-zinc-500">{state.name}</p>
            <a
              ref={downloadLink}
              href={state.url}
              download={state.name}
              className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-800"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Download PDF
            </a>
          </div>
        )}

        {state.status === 'failed' && (
          <div role="alert">
            <TriangleAlert className="mx-auto mt-6 h-8 w-8 text-amber-600" aria-hidden="true" />
            <h1 className="mt-4 text-base font-semibold text-zinc-900">The PDF could not be made</h1>
            <p className="mt-1 text-sm text-zinc-500">{state.message}</p>
            <p className="mt-1 text-sm text-zinc-500">
              Open the {kind} and use Print → Save as PDF instead.
            </p>
          </div>
        )}

        <a href={documentPath} className="mt-4 inline-block text-sm font-medium text-blue-700 hover:underline">
          View the {kind}
        </a>
      </div>
    </main>
  )
}
