'use client'

import { useState, useTransition } from 'react'
import { ALERTS_SHOWN_KEY } from '@/lib/orders'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Eye, EyeOff, Loader2 } from 'lucide-react'
import { login } from './action'
import { cn } from '@/lib/utils'

const loginSchema = z.object({
  email: z
    .string()
    .min(1, 'Email is required')
    .email('Please enter a valid email address'),
  password: z
    .string()
    .min(6, 'Password must be at least 6 characters'),
})

type LoginFormValues = z.infer<typeof loginSchema>

export default function LoginPage() {
  const [showPassword, setShowPassword] = useState(false)
  const [serverError, setServerError]   = useState<string | null>(null)
  const [isPending, startTransition]    = useTransition()

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  })

  function onSubmit(values: LoginFormValues) {
    setServerError(null)
    // Signing in again shows the order notifications again.
    try {
      Object.keys(sessionStorage).filter((key) => key.startsWith(ALERTS_SHOWN_KEY)).forEach((key) => sessionStorage.removeItem(key))
    } catch { /* storage is off */ }

    startTransition(async () => {
      const formData = new FormData()
      formData.set('email',    values.email)
      formData.set('password', values.password)

      const result = await login(formData)
      if (result?.error) {
        setServerError(result.error)
      }
    })
  }

  return (
    <div className="app-canvas min-h-screen flex">
      {/* ── Brand panel (left): dark polished wood ─────────────── */}
      <div className="walnut hidden lg:flex lg:w-[480px] xl:w-[540px] flex-col justify-between p-12 m-3 rounded-3xl shadow-[var(--shadow-float)] overflow-hidden">
        <div className="flex items-center gap-3">
          <div className="h-14 w-[84px] bg-white rounded-2xl px-2 py-1 flex items-center justify-center shadow-[0_10px_24px_-10px_rgb(0_0_0/0.7)]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/jangid-logo.png" alt="Jangid — since 1965" className="h-full w-full object-contain" />
          </div>
          <div>
            <p className="font-display text-white font-semibold text-lg leading-tight tracking-tight">
              Jangid Brothers Pvt. Ltd.
            </p>
            <p className="brass-text text-sm font-medium">A Symbol of Quality Furniture</p>
          </div>
        </div>

        <div>
          <h1 className="text-white text-[2.75rem] xl:text-[3.5rem] font-semibold leading-[1.02] tracking-tight">
            The whole showroom, from first enquiry to delivery.
          </h1>
          <p className="mt-5 text-orange-50/70 text-lg leading-relaxed max-w-sm">
            Leads, quotations, stock, invoices and deliveries for the Jangid Brothers team.
          </p>
        </div>

        <p className="text-orange-50/45 text-sm">
          Udaipur, since 1965
        </p>
      </div>

      {/* ── Login form (right) ─────────────────────────────────── */}
      <div className="flex-1 flex items-center justify-center px-5 py-12">
        <div className="w-full max-w-md">
          {/* Mobile logo */}
          <div className="flex items-center gap-3 mb-8 lg:hidden">
            <div className="h-11 w-[66px] bg-white border border-zinc-200 rounded-lg px-1.5 py-1 flex items-center justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/jangid-logo.png" alt="Jangid — since 1965" className="h-full w-full object-contain" />
            </div>
            <div>
              <p className="font-semibold text-zinc-900 text-base leading-tight">
                Jangid Brothers CRM
              </p>
              <p className="text-zinc-500 text-xs">A Symbol of Quality Furniture · Since 1965</p>
            </div>
          </div>

          <div className="bg-white rounded-3xl border border-zinc-200 px-6 py-9 sm:px-9 sm:py-11 shadow-[var(--shadow-slab-hover)]">
            <h2 className="text-3xl font-semibold tracking-tight text-zinc-900 mb-1.5">
              Sign in
            </h2>
            <p className="text-zinc-500 text-sm mb-8">
              Use your Jangid Brothers account.
            </p>

            <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
              {/* Server-level error */}
              {serverError && (
                <div className="flex items-start gap-3 p-3 rounded-lg bg-red-50 border border-red-200">
                  <div className="w-2 h-2 rounded-full bg-red-500 mt-1.5 flex-shrink-0" />
                  <p className="text-red-700 text-sm">{serverError}</p>
                </div>
              )}

              {/* Email */}
              <div>
                <label
                  htmlFor="email"
                  className="block text-sm font-medium text-zinc-700 mb-1.5"
                >
                  Email address
                </label>
                <input
                  id="email"
                  type="email"
                  autoComplete="email"
                  autoFocus
                  placeholder="you@jangirbrothers.com"
                  {...register('email')}
                  className={cn(
                    'w-full px-3.5 py-3 rounded-xl border text-sm text-zinc-900',
                    'placeholder:text-zinc-400 bg-white outline-none transition-shadow',
                    'focus:ring-2 focus:ring-blue-700/30 focus:border-blue-700',
                    errors.email
                      ? 'border-red-400 focus:ring-red-400/30 focus:border-red-500'
                      : 'border-zinc-300',
                  )}
                />
                {errors.email && (
                  <p className="mt-1 text-xs text-red-600">
                    {errors.email.message}
                  </p>
                )}
              </div>

              {/* Password */}
              <div>
                <label
                  htmlFor="password"
                  className="block text-sm font-medium text-zinc-700 mb-1.5"
                >
                  Password
                </label>
                <div className="relative">
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="••••••••"
                    {...register('password')}
                    className={cn(
                      'w-full px-3.5 py-3 pr-10 rounded-xl border text-sm text-zinc-900',
                      'placeholder:text-zinc-400 bg-white outline-none transition-shadow',
                      'focus:ring-2 focus:ring-blue-700/30 focus:border-blue-700',
                      errors.password
                        ? 'border-red-400 focus:ring-red-400/30 focus:border-red-500'
                        : 'border-zinc-300',
                    )}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 transition-colors"
                    tabIndex={-1}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
                {errors.password && (
                  <p className="mt-1 text-xs text-red-600">
                    {errors.password.message}
                  </p>
                )}
              </div>

              {/* Submit */}
              <button
                type="submit"
                disabled={isPending}
                className={cn(
                  'w-full flex items-center justify-center gap-2',
                  'py-3 px-4 rounded-xl text-sm font-semibold text-white',
                  'bg-blue-700 hover:bg-blue-800 active:bg-blue-900',
                  'transition-colors focus-visible:outline-none',
                  'focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2',
                  'disabled:opacity-60 disabled:cursor-not-allowed',
                )}
              >
                {isPending && (
                  <Loader2 className="w-4 h-4 animate-spin" />
                )}
                {isPending ? 'Signing in…' : 'Sign in'}
              </button>
            </form>
          </div>

          <p className="mt-6 text-center text-xs text-zinc-400">
            For Jangid Brothers staff only
          </p>
        </div>
      </div>
    </div>
  )
}
