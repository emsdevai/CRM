'use client'

// Who a quotation belongs to. Admins and managers can hand it to someone else.

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { updateQuotationOwner } from '@/lib/actions/quotations'

export function QuotationOwnerSelect({
  quotationId,
  ownerId,
  people,
}: {
  quotationId: string
  ownerId: string | null
  people: { id: string; name: string; role?: string | null }[]
}) {
  const router = useRouter()
  const [value, setValue] = useState(ownerId ?? '')
  const [pending, startTransition] = useTransition()

  function change(next: string) {
    if (!next || next === value) return
    const previous = value
    setValue(next)
    startTransition(async () => {
      const { error } = await updateQuotationOwner(quotationId, next)
      if (error) {
        setValue(previous)
        toast.error(error)
        return
      }
      toast.success('Quotation owner changed')
      router.refresh()
    })
  }

  return (
    <label className="block">
      <span className="text-xs text-zinc-500">Change owner</span>
      <select
        value={value}
        disabled={pending}
        onChange={(event) => change(event.target.value)}
        className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60"
      >
        {!people.some((person) => person.id === value) && <option value={value}>—</option>}
        {people.map((person) => (
          <option key={person.id} value={person.id}>
            {person.name}{person.role ? ` (${person.role})` : ''}
          </option>
        ))}
      </select>
    </label>
  )
}
