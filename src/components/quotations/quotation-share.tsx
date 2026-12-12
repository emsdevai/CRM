'use client'

// Send the quotation to the customer.
//
// The customer gets the quotation as a PDF file, made here in the browser, so
// they need no link and no sign-in. On a phone "Share PDF" opens the share sheet
// (WhatsApp, e-mail, …) with the file attached. On a computer, where a web page
// cannot attach a file to WhatsApp, the PDF is downloaded and the chat opened so
// it can be dropped in. A link is kept as a second option.

import { useEffect, useRef, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { toast } from 'sonner'
import { Check, Download, FileText, Link2, Loader2, MessageCircle, Send, Share2, X } from 'lucide-react'
import { buildDocumentPdf } from '@/lib/client/document-pdf'
import { pdfFileName } from '@/lib/pdf-pages'

interface Props {
  quotationId: string
  /** "/q/<id>?t=…" — the customer's link, made on the server. Null when links are off. */
  sharePath: string | null
  /** WhatsApp number with country code, digits only; null = pick the chat in WhatsApp. */
  whatsappTo: string | null
  customerName: string | null
  quoteNo: string
  companyName: string
}

type PdfState =
  | { status: 'idle' | 'working' }
  | { status: 'ready'; file: File }
  | { status: 'failed'; message: string }

function formatSize(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

export function QuotationShare({ quotationId, sharePath, whatsappTo, customerName, quoteNo, companyName }: Props) {
  const [open, setOpen] = useState(false)
  const [pdf, setPdf] = useState<PdfState>({ status: 'idle' })
  const [copied, setCopied] = useState(false)
  const building = useRef(false)

  const greeting = customerName ? `Dear ${customerName},` : 'Hello,'
  const message = `${greeting}\nPlease find quotation ${quoteNo} from ${companyName} attached. Thank you.`

  // The PDF is made as soon as the dialog opens, so it is ready by the time a button is tapped.
  // (Sharing must happen directly on a tap; it cannot wait for the file to be made.)
  useEffect(() => {
    if (!open || building.current || pdf.status === 'ready') return
    building.current = true
    setPdf({ status: 'working' })
    buildDocumentPdf(`/api/quotations/${quotationId}/pdf`, pdfFileName('Quotation', quoteNo, customerName))
      .then((file) => setPdf({ status: 'ready', file }))
      .catch((error: unknown) =>
        setPdf({
          status: 'failed',
          message: error instanceof Error ? error.message : 'The PDF could not be made.',
        }),
      )
      .finally(() => {
        building.current = false
      })
  }, [open, pdf.status, quotationId, quoteNo, customerName])

  const file = pdf.status === 'ready' ? pdf.file : null
  const canShareFile =
    !!file && typeof navigator !== 'undefined' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })

  async function shareFile() {
    if (!file) return
    try {
      await navigator.share({ files: [file], title: `Quotation ${quoteNo}`, text: message })
    } catch (error) {
      // Closing the share sheet is not an error.
      if (error instanceof DOMException && error.name === 'AbortError') return
      toast.error('Could not open sharing. Download the PDF and attach it instead.')
    }
  }

  function downloadFile() {
    if (!file) return
    const url = URL.createObjectURL(file)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = file.name
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }

  function openChat(text: string) {
    window.open(`https://wa.me/${whatsappTo ?? ''}?text=${encodeURIComponent(text)}`, '_blank', 'noopener')
  }

  function downloadAndOpenChat() {
    downloadFile()
    openChat(message)
    toast.message('PDF downloaded — attach it in the WhatsApp chat (paperclip → Document).')
  }

  const absoluteLink = () => `${window.location.origin}${sharePath}`

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(absoluteLink())
      setCopied(true)
      toast.success('Link copied')
      setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error('Could not copy the link')
    }
  }

  const primary =
    'inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50'
  const secondary =
    'inline-flex w-full items-center justify-center gap-2 rounded-lg border border-zinc-200 bg-white px-4 py-2.5 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50'

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button
          type="button"
          className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-emerald-700"
        >
          <Send className="h-3.5 w-3.5" />
          Send to customer
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl focus:outline-none sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-full sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl">
          <div className="flex items-start justify-between gap-3">
            <div>
              <Dialog.Title className="text-base font-semibold text-zinc-900">Send quotation {quoteNo}</Dialog.Title>
              <Dialog.Description className="mt-0.5 text-sm text-zinc-500">
                {customerName ? `To ${customerName}. ` : ''}The customer receives the PDF file — no login needed.
              </Dialog.Description>
            </div>
            <Dialog.Close className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700" aria-label="Close">
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>

          {/* ── The file ─────────────────────────────────────────────── */}
          <div className="mt-4 flex items-center gap-3 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-3" role="status" aria-live="polite">
            <div className="flex h-10 w-10 flex-none items-center justify-center rounded-lg bg-white text-blue-700 ring-1 ring-zinc-200">
              {pdf.status === 'ready' ? <FileText className="h-5 w-5" /> : pdf.status === 'failed' ? <X className="h-5 w-5 text-red-600" /> : <Loader2 className="h-5 w-5 animate-spin" />}
            </div>
            <div className="min-w-0 text-sm">
              {pdf.status === 'ready' ? (
                <>
                  <p className="truncate font-medium text-zinc-900">{pdf.file.name}</p>
                  <p className="text-xs text-zinc-500">PDF ready · {formatSize(pdf.file.size)}</p>
                </>
              ) : pdf.status === 'failed' ? (
                <>
                  <p className="font-medium text-red-700">The PDF could not be made</p>
                  <p className="text-xs text-zinc-500">{pdf.message}</p>
                </>
              ) : (
                <>
                  <p className="font-medium text-zinc-900">Preparing the PDF…</p>
                  <p className="text-xs text-zinc-500">This takes a few seconds.</p>
                </>
              )}
            </div>
            {pdf.status === 'failed' && (
              <button type="button" onClick={() => setPdf({ status: 'idle' })} className="ml-auto flex-none text-sm font-medium text-blue-700 hover:underline">
                Try again
              </button>
            )}
          </div>

          {/* ── Send it ──────────────────────────────────────────────── */}
          <div className="mt-4 space-y-2">
            {canShareFile ? (
              <>
                <button type="button" onClick={shareFile} className={primary}>
                  <Share2 className="h-4 w-4" />
                  Share PDF (WhatsApp, e-mail…)
                </button>
                <p className="text-center text-xs text-zinc-500">Choose WhatsApp, then the customer&apos;s chat.</p>
              </>
            ) : (
              <>
                <button type="button" onClick={downloadAndOpenChat} disabled={!file} className={primary}>
                  <MessageCircle className="h-4 w-4" />
                  Download PDF and open WhatsApp
                </button>
                <p className="text-center text-xs text-zinc-500">
                  {whatsappTo ? 'The customer’s chat opens' : 'WhatsApp opens'} — attach the downloaded PDF there.
                </p>
              </>
            )}
            <button type="button" onClick={downloadFile} disabled={!file} className={secondary}>
              <Download className="h-4 w-4" />
              Download PDF
            </button>
          </div>

          {/* ── Or a link ────────────────────────────────────────────── */}
          {sharePath && (
            <div className="mt-5 border-t border-zinc-100 pt-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Or send a link</p>
              <p className="mt-1 text-xs text-zinc-500">
                Opens this quotation only, without any login. Anyone who has the link can open it.
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    openChat(`${greeting}\nPlease find quotation ${quoteNo} from ${companyName}:\n${absoluteLink()}\nThank you.`)
                  }
                  className={secondary}
                >
                  <MessageCircle className="h-4 w-4" />
                  WhatsApp link
                </button>
                <button type="button" onClick={copyLink} className={secondary}>
                  {copied ? <Check className="h-4 w-4" /> : <Link2 className="h-4 w-4" />}
                  Copy link
                </button>
              </div>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
