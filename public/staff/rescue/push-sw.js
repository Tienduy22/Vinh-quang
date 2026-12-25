// Deliberately scoped to Smart Rescue. No fetch interception or asset caching.
self.addEventListener('push', event => { let data = {}; try {
    data = event.data?.json() || {};
}
catch { } const title = typeof data.title === 'string' ? data.title : 'Vinh Quang · Cứu hộ'; const body = typeof data.body === 'string' ? data.body : 'Có cập nhật cứu hộ.'; const url = data.url === '/staff/rescue-mobile' ? '/staff/rescue-mobile/' : '/staff/rescue/'; event.waitUntil(self.registration.showNotification(title, { body, data: { url }, tag: 'vq-rescue-update' })); });
self.addEventListener('notificationclick', event => { event.notification.close(); const path = event.notification.data?.url === '/staff/rescue-mobile/' ? '/staff/rescue-mobile/' : '/staff/rescue/'; const url = new URL(path, self.location.origin).href; event.waitUntil((async () => { const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true }); const existing = windows.find(w => w.url === url); if (existing)
    await existing.focus();
else
    await self.clients.openWindow(url); })()); });
