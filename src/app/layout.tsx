import type { Metadata } from 'next'
import { Bricolage_Grotesque, Geist } from 'next/font/google'
import { Toaster } from 'sonner'
import { QueryProvider } from '@/components/providers/query-provider'
import './globals.css'

// Geist for reading and data; Bricolage Grotesque for headings and big figures.
// latin-ext carries the rupee sign.
const geist = Geist({
  subsets: ['latin', 'latin-ext'],
  variable: '--font-geist',
  display: 'swap',
})
const bricolage = Bricolage_Grotesque({
  subsets: ['latin', 'latin-ext'],
  variable: '--font-bricolage',
  display: 'swap',
})

export const metadata: Metadata = {
  title:       'Jangid Brothers CRM',
  description: 'Complete Furniture Retail Management System for Jangid Brothers',
  keywords:    ['CRM', 'furniture', 'retail', 'management', 'Jangid Brothers'],
  appleWebApp: { capable: true, title: 'Jangid CRM' },
}

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html
      lang="en"
      className={`${geist.variable} ${bricolage.variable} h-full`}
      suppressHydrationWarning
    >
      <body className="h-full antialiased font-sans bg-zinc-50 text-zinc-900">
        <QueryProvider>
          {children}
        </QueryProvider>
        <Toaster
          position="top-right"
          richColors
          closeButton
          toastOptions={{
            duration: 4000,
          }}
        />
      </body>
    </html>
  )
}
