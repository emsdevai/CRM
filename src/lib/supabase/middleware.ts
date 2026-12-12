import { createServerClient } from '@supabase/ssr'
import { type NextRequest, NextResponse } from 'next/server'

export async function updateSession(request: NextRequest) {
  // Start with a plain pass-through response; we'll mutate cookies onto it.
  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          // Write cookies both into the outgoing request (for downstream
          // Server Components) and into the response (for the browser).
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          )
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  // Refresh the session – MUST be called before any other Supabase work.
  //
  // getClaims() reads the session cookie, refreshes the token if it is about to
  // expire, then verifies the JWT signature and expiry against the project's public
  // signing keys (cached in memory). That makes this a local check on almost every
  // request instead of a call to the Auth server on every navigation and prefetch.
  // Never trust getSession().user here — only verified claims or getUser().
  let userId: string | null = null
  try {
    const { data, error } = await supabase.auth.getClaims()
    const sub = data?.claims?.sub
    if (!error && typeof sub === 'string' && sub.length > 0) userId = sub
  } catch {
    // fall through to the Auth server
  }

  if (!userId) {
    // No session (returns at once, no network), or local verification was not
    // possible — ask the Auth server, exactly as before.
    const {
      data: { user },
    } = await supabase.auth.getUser()
    userId = user?.id ?? null
  }

  return { supabaseResponse, user: userId ? { id: userId } : null }
}
