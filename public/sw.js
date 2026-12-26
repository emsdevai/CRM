// Shows order notifications as a banner, also when the CRM is closed.
// It keeps no pages or data on the device.

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let message = {}
  try {
    message = event.data ? event.data.json() : {}
  } catch {
    // Not readable: the banner below still says that something happened.
  }
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(message.title || 'Jangid Brothers CRM', {
        body: message.body || 'There is something new on an order.',
        icon: '/icons/icon-192.png',
        badge: '/icons/badge-96.png',
        tag: message.tag,
        data: { url: message.url || '/orders' },
      }),
      // Pages that are open fetch the new list at once.
      self.clients.matchAll({ type: 'window' }).then((pages) => pages.forEach((page) => page.postMessage('order-update'))),
    ]),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(event.notification.data?.url || '/orders', self.location.origin).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((pages) => {
      // A page showing something else is left alone: a half-filled form may be open in it.
      const open = pages.find((page) => page.url === url)
      return open ? open.focus() : self.clients.openWindow(url)
    }),
  )
})
