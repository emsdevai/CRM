import { redirect } from 'next/navigation'
import type { Metadata } from 'next'
import { requireTab } from '@/lib/server/access'
import { getCurrentUserProfile } from '@/lib/server/context'
import { QrCardSheet, type QrCardProduct } from '@/components/inventory/qr-card-sheet'

// Product QR cards, visiting-card size, eight to an A4 sheet (2 × 4).
// Opened in its own tab from Inventory; it has no sidebar so it prints clean.

export const metadata: Metadata = { title: 'Product QR cards', robots: { index: false } }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_PRODUCTS = 200

interface PageProps {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}

export default async function QrCardsPage({ searchParams }: PageProps) {
  const params = await searchParams
  const { supabase, user } = await getCurrentUserProfile()
  if (!user) redirect('/login')
  await requireTab('inventory')

  const raw = typeof params.ids === 'string' ? params.ids : ''
  const ids = [...new Set(raw.split(',').map((id) => id.trim()).filter((id) => UUID.test(id)))].slice(0, MAX_PRODUCTS)

  let products: QrCardProduct[] = []
  if (ids.length > 0) {
    const { data } = await supabase
      .from('products')
      .select('id, name, description, sku, barcode, image_url')
      .in('id', ids)
    const byId = new Map(((data ?? []) as QrCardProduct[]).map((product) => [product.id, product]))
    // Keep the order the products were ticked in.
    products = ids.map((id) => byId.get(id)).filter((product): product is QrCardProduct => Boolean(product))
  }

  const copies = Math.min(8, Math.max(1, Number(params.copies) || 1))

  return <QrCardSheet products={products} initialCopies={copies} autoPrint={params.print === '1'} />
}
