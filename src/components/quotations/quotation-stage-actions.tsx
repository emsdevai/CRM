'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { toast } from 'sonner'
import { ArrowRight, Ban, Loader2, Send, FileText } from 'lucide-react'
import { updateQuotationStage, convertToInvoice, cancelQuotation } from '@/lib/actions/quotations'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import type { QuotationStage } from '@/lib/types/database'

interface Props {
  quotationId: string
  stage: QuotationStage
  userId: string
  createdBy: string
  /** Managers and admins may cancel anyone's quotation; a salesperson only their own. */
  canManage?: boolean
}

export function QuotationStageActions({ quotationId, stage, userId, createdBy, canManage = false }: Props) {
  const router = useRouter()
  const [loading, setLoading] = useState<string | null>(null)
  const [cancelOpen, setCancelOpen] = useState(false)

  const isOwner = userId === createdBy
  const canCancel = isOwner || canManage

  async function handleCancel() {
    setLoading('cancel')
    const { error, released } = await cancelQuotation(quotationId)
    setLoading(null)
    setCancelOpen(false)
    if (error) { toast.error(error); return }
    toast.success(
      released && released > 0
        ? `Quotation cancelled — ${released} ${released === 1 ? 'unit is' : 'units are'} back in stock`
        : 'Quotation cancelled',
    )
    router.refresh()
  }

  const cancelControl = canCancel ? (
    <>
      <button
        type="button"
        onClick={() => setCancelOpen(true)}
        disabled={loading !== null}
        className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-red-600 border border-red-200 bg-white hover:bg-red-50 rounded-lg transition-colors disabled:opacity-50"
      >
        <Ban className="w-4 h-4" />
        Cancel quotation
      </button>
      <ConfirmDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title="Cancel this quotation?"
        description={
          stage === 'Sent'
            ? 'The customer is not going ahead. The quotation is kept as closed, and the stock it is holding goes back to inventory.'
            : 'The quotation is kept as closed and can no longer be sent or converted.'
        }
        confirmLabel="Yes, cancel it"
        cancelLabel="Keep quotation"
        variant="destructive"
        loading={loading === 'cancel'}
        onConfirm={handleCancel}
      />
    </>
  ) : null

  async function handleSubmitForApproval() {
    setLoading('submit')
    const { error } = await updateQuotationStage(quotationId, 'Pending Approval')
    setLoading(null)
    if (error) { toast.error(error); return }
    toast.success('Quotation submitted for approval')
    router.refresh()
  }

  async function handleSend() {
    setLoading('send')
    const { error } = await updateQuotationStage(quotationId, 'Sent')
    setLoading(null)
    if (error) { toast.error(error); return }
    toast.success('Quotation marked as sent')
    router.refresh()
  }

  async function handleConvert() {
    setLoading('convert')
    const { data, error } = await convertToInvoice(quotationId)
    setLoading(null)
    if (error) { toast.error(error); return }
    toast.success('Converted to invoice successfully')
    router.push(`/invoices/${data!.id}`)
  }

  if (stage === 'Draft') {
    return (
      <div className="flex flex-wrap items-center gap-3 py-2">
        <button
          type="button"
          onClick={handleSubmitForApproval}
          disabled={loading !== null}
          className="flex items-center gap-2 px-4 py-2 text-sm font-medium bg-amber-600 hover:bg-amber-700 text-white rounded-lg transition-colors disabled:opacity-50"
        >
          {loading === 'submit' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          Submit for Approval
        </button>
        <button
          type="button"
          onClick={handleSend}
          disabled={loading !== null}
          className="flex items-center gap-2 px-4 py-2 text-sm font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors disabled:opacity-50"
        >
          {loading === 'send' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          Mark as Sent
        </button>
        {cancelControl}
      </div>
    )
  }

  if (stage === 'Sent') {
    return (
      <div className="flex flex-wrap items-center gap-3 py-2">
        <button
          type="button"
          onClick={handleConvert}
          disabled={loading !== null}
          className="flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg transition-colors disabled:opacity-50"
        >
          {loading === 'convert' ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <ArrowRight className="w-4 h-4" />
          )}
          Convert to Invoice
        </button>
        {cancelControl}
      </div>
    )
  }

  if (stage === 'Converted') {
    return (
      <div className="flex items-center gap-3 py-2">
        <Link
          href="/invoices"
          className="flex items-center gap-2 px-4 py-2 text-sm font-medium border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400 rounded-lg hover:bg-emerald-50 dark:hover:bg-emerald-950/30 transition-colors"
        >
          <FileText className="w-4 h-4" />
          View Invoice
        </Link>
      </div>
    )
  }

  if (stage === 'Rejected' && isOwner) {
    return (
      <div className="py-2">
        <Link
          href="/quotations/new"
          className="flex items-center gap-2 px-4 py-2 text-sm font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors w-fit"
        >
          <FileText className="w-4 h-4" />
          Create New Quotation
        </Link>
      </div>
    )
  }

  return null
}
