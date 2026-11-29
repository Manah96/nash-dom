// Подключается к сервис-воркеру приложения (vite.config.js → workbox.importScripts).
// Показывает push-уведомления и открывает нужную вкладку по нажатию.

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = { body: event.data ? event.data.text() : '' }
  }
  const base = self.registration.scope
  event.waitUntil(
    self.registration.showNotification(data.title || 'Наш дом', {
      body: data.body || '',
      icon: base + 'icon-192.png',
      badge: base + 'icon-192.png',
      tag: data.tag || undefined,
      data: { url: base + (data.url || '') },
    })
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || self.registration.scope
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ('focus' in client) {
          if ('navigate' in client) client.navigate(url).catch(() => {})
          return client.focus()
        }
      }
      return self.clients.openWindow(url)
    })
  )
})
