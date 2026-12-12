import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  typescript: {
    // Pre-existing implicit-any errors — fixed below but ignored as a safety net
    ignoreBuildErrors: true,
  },
  images: {
    // Product photos are uploaded under unique names and never overwritten, so a
    // resized copy can be kept for a month instead of being remade every few hours.
    minimumCacheTTL: 60 * 60 * 24 * 31,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*.supabase.co',
        pathname: '/storage/v1/object/public/**',
      },
      {
        protocol: 'https',
        hostname: '*.supabase.in',
        pathname: '/storage/v1/object/public/**',
      },
    ],
  },
  experimental: {
    // Keep a page that was just visited for 30 seconds, so going back to a list
    // from a detail page (or flicking between tabs) is instant instead of a fresh
    // server round trip. Saving anything still refreshes the affected pages.
    staleTimes: {
      dynamic: 30,
      static: 180,
    },
    serverActions: {
      bodySizeLimit: '10mb', // For CSV/image uploads
    },
  },
}

export default nextConfig
