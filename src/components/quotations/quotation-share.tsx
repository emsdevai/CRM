'use client'

// Send the quotation to the customer on WhatsApp. The message carries a link
// the customer can open without signing in (see lib/share-link); from there
// they can read it or save it as a PDF.

import { useState } from 'react'
import { toast } from 'sonner'
import { Check, Link2, MessageCircle } from 'lucide-react'

interface Props {
  /** "/q/<id>?t=…" — made on the server. */
  sharePath: string
  /** WhatsApp number with country code, digits only; null = let the user pick the chat. */
  whatsappTo: string | null
  customerName: string | null
  quoteNo: string
  companyName: string
}

export function QuotationShare({ sharePath, whatsappTo, customerName, quoteNo, companyName }: Props) {
  const [copied, setCopied] = useState(false)

  const absoluteUrl = () => `${window.location.origin}${sharePath}`

  function openWhatsApp() {
    const greeting = customerName ? `Dear ${customerName},` : 'Hello,'
    const message = [
      greeting,
      '',
      `Please find quotation ${quoteNo} from ${companyName}:`,
      absoluteUrl(),
      '',
      'You can open it and save it as a PDF. Thank you.',
    ].join('\n')
    const link = `https://wa.me/${whatsappTo ?? ''}?text=${encodeURIComponent(message)}`
    window.open(link, '_blank', 'noopener')
    if (!whatsappTo) toast.message('No mobile number on this customer — choose the chat in WhatsApp.')
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(absoluteUrl())
      setCopied(true)
      toast.success('Link copied')
      setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error('Could not copy the link')
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={openWhatsApp}
        className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-lg text-white bg-emerald-600 hover:bg-emerald-700 transition-colors"
      >
        <MessageCircle className="w-3.5 h-3.5" />
        WhatsApp
      </button>
      <button
        type="button"
        onClick={copyLink}
        title="Copy the customer's link to this quotation"
        className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium border border-zinc-200 dark:border-zinc-700 rounded-lg hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors text-zinc-700 dark:text-zinc-300"
      >
        {copied ? <Check className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
        Copy link
      </button>
    </>
  )
}
