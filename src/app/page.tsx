import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getRequestUser } from '@/lib/server/context'

export default async function RootPage() {
  const supabase = await createClient()
  const { data: { user } } = await getRequestUser()

  if (user) {
    redirect('/dashboard')
  } else {
    redirect('/login')
  }
}
