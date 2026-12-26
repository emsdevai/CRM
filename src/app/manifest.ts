import type { MetadataRoute } from 'next'

/** Lets the CRM be added to a phone's home screen. iPhones show notifications only then. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Jangid Brothers CRM',
    short_name: 'Jangid CRM',
    start_url: '/dashboard',
    scope: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#ffffff',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
