'use client'

// Send a quotation or an invoice to the customer on WhatsApp.
//
// Two ways, both opening the customer's own chat (the number is taken from the
// document, and can be corrected here) with the message already typed:
//
//   Link  — one tap. The message carries a short link; the customer taps it to
//           view the document and download the PDF, without any sign-in.
//   PDF   — the PDF is made here in the browser. On a phone it is handed to the
//           share sheet, so it arrives in WhatsApp already attached; the
//           salesperson picks the customer's chat there (WhatsApp does not let
//           a web page choose the chat and attach a file at the same time).
//           On a computer, which has no share sheet, the PDF is downloaded and
//           the customer's chat opened, and the file is dropped in.

import { useEffect, useRef, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { toast } from 'sonner'
import { Check, Download, FileText, Link2, Loader2, TriangleAlert, X } from 'lucide-react'
import { buildDocumentPdf } from '@/lib/client/document-pdf'
import { pdfFileName } from '@/lib/pdf-pages'
import {
  displayWhatsappNumber,
  documentFileMessage,
  documentLinkMessage,
  isAppleTouchDevice,
  pdfShareData,
  whatsappChatUrl,
  whatsappNumber,
  type SharedDocumentKind,
} from '@/lib/whatsapp'
import { WhatsAppIcon } from '@/components/shared/whatsapp-icon'

interface Props {
  kind: SharedDocumentKind
  /** The staff's printable page of the document; the PDF is made from it. */
  documentUrl: string
  /** "/q/<code>" or "/i/<code>" — the customer's link, made on the server. Null when links are off. */
  sharePath: string | null
  /** The customer's WhatsApp number with country code, digits only; null when none is on record. */
  whatsappTo: string | null
  customerName: string | null
  /** The quotation or invoice number as printed on it. */
  number: string
  companyName: string
  /** Which version of the document goes out, shown in the dialog ("GST inclusive"). */
  viewLabel?: string
}

type PdfState =
  | { status: 'idle' | 'working' }
  | { status: 'ready'; file: File }
  | { status: 'failed'; message: string }

function formatSize(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

export function DocumentShare({ kind, documentUrl, sharePath, whatsappTo, customerName, number: documentNo, companyName, viewLabel }: Props) {
  const word = kind // "quotation" / "invoice", as written in the texts below
  const Word = kind === 'invoice' ? 'Invoice' : 'Quotation'
  const [open, setOpen] = useState(false)
  const [pdf, setPdf] = useState<PdfState>({ status: 'idle' })
  const [copied, setCopied] = useState(false)
  // Filled in from the document; the salesperson only touches it to correct it.
  const [phone, setPhone] = useState(() => displayWhatsappNumber(whatsappTo))
  const building = useRef(false)

  const number = whatsappNumber(phone)
  const details = { kind, customerName, number: documentNo, companyName }

  // The PDF is made as soon as the dialog opens, so it is ready by the time a button is tapped.
  // (Sharing must happen directly on a tap; it cannot wait for the file to be made.)
  useEffect(() => {
    if (!open || building.current || pdf.status === 'ready') return
    building.current = true
    setPdf({ status: 'working' })
    buildDocumentPdf(documentUrl, pdfFileName(Word, documentNo, customerName))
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
  }, [open, pdf.status, documentUrl, Word, documentNo, customerName])

  const file = pdf.status === 'ready' ? pdf.file : null
  const canShareFile =
    !!file && typeof navigator !== 'undefined' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })

  const absoluteLink = () => `${window.location.origin}${sharePath}`

  function openChat(text: string) {
    window.open(whatsappChatUrl(number, text), '_blank', 'noopener')
  }

  function sendLink() {
    openChat(documentLinkMessage({ ...details, link: absoluteLink() }))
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

  /** Computer: no share sheet, so the file is saved and the chat opened for it to be dropped in. */
  function downloadAndOpenChat() {
    downloadFile()
    openChat(documentFileMessage(details))
    toast.message('PDF downloaded — drag it into the WhatsApp chat (or paperclip → Document), then send.')
  }

  /** Phone: the share sheet carries the PDF itself into WhatsApp. */
  async function sendFile() {
    if (!file) return
    if (!canShareFile) return downloadAndOpenChat()
    try {
      await navigator.share(
        pdfShareData(file, documentFileMessage(details), isAppleTouchDevice(navigator.userAgent, navigator.maxTouchPoints)),
      )
    } catch (error) {
      // Closing the share sheet is not an error.
      if (error instanceof DOMException && error.name === 'AbortError') return
      toast.error('Could not open sharing. Download the PDF and attach it in WhatsApp instead.')
    }
  }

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

  const whatsapp =
    'inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50'
  const secondary =
    'inline-flex w-full items-center justify-center gap-2 rounded-lg border border-zinc-200 bg-white px-4 py-2.5 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50'
  const sectionTitle = 'text-xs font-semibold uppercase tracking-wide text-zinc-500'

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button
          type="button"
          className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-emerald-700"
        >
          <WhatsAppIcon className="h-4 w-4" />
          Send on WhatsApp
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl focus:outline-none sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-full sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl">
          <div className="flex items-start justify-between gap-3">
            <div>
              <Dialog.Title className="text-base font-semibold text-zinc-900">Send {word} {documentNo}</Dialog.Title>
              <Dialog.Description className="mt-0.5 text-sm text-zinc-500">
                {customerName ? `To ${customerName}. ` : ''}The customer needs no login.
                {viewLabel && (
                  <>
                    {' '}Sending: <strong className="font-semibold text-zinc-700">{viewLabel}</strong>.
                  </>
                )}
              </Dialog.Description>
            </div>
            <Dialog.Close className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700" aria-label="Close">
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>

          {/* ── Who it goes to ───────────────────────────────────────── */}
          <div className="mt-4">
            <label htmlFor="share-whatsapp-number" className="text-xs font-medium text-zinc-600">
              Customer&apos;s WhatsApp number
            </label>
            <div className="mt-1 flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-3 focus-within:border-emerald-600 focus-within:ring-1 focus-within:ring-emerald-600">
              <WhatsAppIcon className="h-4 w-4 flex-none text-[#25D366]" />
              <input
                id="share-whatsapp-number"
                type="tel"
                inputMode="tel"
                autoComplete="off"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                placeholder="10-digit mobile number"
                className="min-w-0 flex-1 border-0 bg-transparent py-2.5 text-sm text-zinc-900 outline-none placeholder:text-zinc-400"
              />
              {number && <Check className="h-4 w-4 flex-none text-emerald-600" aria-hidden="true" />}
            </div>
            {number ? (
              <p className="mt-1 text-xs text-zinc-500">
                {whatsappTo && number === whatsappTo ? `Taken from the ${word}. ` : ''}
                The chat with {displayWhatsappNumber(number)} opens with the message typed in.
              </p>
            ) : (
              <p className="mt-1 flex items-start gap-1.5 text-xs text-amber-700">
                <TriangleAlert className="mt-0.5 h-3.5 w-3.5 flex-none" aria-hidden="true" />
                {phone.trim()
                  ? 'This is not a complete mobile number. WhatsApp will ask you to choose the chat.'
                  : 'No mobile number is saved for this customer. Type it here, or WhatsApp will ask you to choose the chat.'}
              </p>
            )}
          </div>

          {/* ── A link ───────────────────────────────────────────────── */}
          {sharePath && (
            <div className="mt-5 border-t border-zinc-100 pt-4">
              <p className={sectionTitle}>Send a link · quickest</p>
              <button type="button" onClick={sendLink} className={`${whatsapp} mt-2`}>
                <WhatsAppIcon className="h-4 w-4" />
                Send link on WhatsApp
              </button>
              <p className="mt-2 text-xs text-zinc-500">
                Just press Send in WhatsApp. The customer taps the link to view the {word} and download the PDF.
              </p>
              <button type="button" onClick={copyLink} className={`${secondary} mt-2`}>
                {copied ? <Check className="h-4 w-4" /> : <Link2 className="h-4 w-4" />}
                Copy link
              </button>
            </div>
          )}

          {/* ── The PDF file ─────────────────────────────────────────── */}
          <div className="mt-5 border-t border-zinc-100 pt-4">
            <p className={sectionTitle}>Send the PDF file</p>
            <div className="mt-2 flex items-center gap-3 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2.5" role="status" aria-live="polite">
              <div className="flex h-9 w-9 flex-none items-center justify-center rounded-lg bg-white text-blue-700 ring-1 ring-zinc-200">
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

            <button type="button" onClick={sendFile} disabled={!file} className={`${whatsapp} mt-2`}>
              <WhatsAppIcon className="h-4 w-4" />
              Send PDF on WhatsApp
            </button>
            {canShareFile ? (
              <p className="mt-2 text-xs text-zinc-500">
                The PDF is attached for you. Choose <strong className="font-semibold text-zinc-700">WhatsApp</strong>,
                then {customerName ? <strong className="font-semibold text-zinc-700">{customerName}</strong> : 'the customer'} and
                press Send. If you sent the link first, their chat is at the top of the list. (WhatsApp does not let a
                website pick the chat when a file is attached.)
              </p>
            ) : (
              <p className="mt-2 text-xs text-zinc-500">
                The PDF is downloaded and the customer&apos;s chat opens. Drag the file into the chat (or paperclip →
                Document) and send — WhatsApp does not let a website attach it for you.
              </p>
            )}

            <button type="button" onClick={downloadFile} disabled={!file} className={`${secondary} mt-2`}>
              <Download className="h-4 w-4" />
              Download PDF
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
