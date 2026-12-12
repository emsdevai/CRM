import { notFound, redirect } from 'next/navigation'
import { getCurrentProfile } from '@/lib/actions/dashboard'
import { getProduct } from '@/lib/actions/inventory'
import { ProductDetailClient } from '@/components/inventory/product-detail-client'
import { createClient } from '@/lib/supabase/server'
import { readProductHolds } from '@/lib/server/stock'
import { quotationLabel } from '@/lib/quotation'

interface ProductDetailPageProps {
  params: Promise<{ id: string }>
}

export default async function ProductDetailPage({ params }: ProductDetailPageProps) {
  const { id } = await params

  const [{ data: profile, error: profileError }, { data: product, error: productError }] =
    await Promise.all([getCurrentProfile(), getProduct(id)])

  if (profileError || !profile) {
    redirect('/login')
  }

  if (productError || !product) {
    notFound()
  }

  // Sent quotations holding units of this product: the reason it may show less than is in the shop.
  const holds = (await readProductHolds(await createClient(), id)).map((hold) => ({
    id: hold.quotation_id,
    label: quotationLabel({ id: hold.quotation_id, quote_no: hold.quote_no }),
    units: hold.units,
    forName: hold.for_name,
    ownerName: hold.owner_name,
  }))

  const isAdmin = profile.role === 'admin'
  const isAdminOrManager = profile.role === 'admin' || profile.role === 'manager'

  return (
    <ProductDetailClient
      product={product}
      profile={profile}
      isAdmin={isAdmin}
      isAdminOrManager={isAdminOrManager}
      holds={holds}
    />
  )
}
