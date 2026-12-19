/// <reference lib="webworker" />
import { precacheAndRoute } from 'workbox-precaching';
declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: any };
precacheAndRoute(self.__WB_MANIFEST);

self.addEventListener('push', (e: PushEvent) => {
  const d = e.data?.json() ?? {};
  e.waitUntil(self.registration.showNotification(d.title ?? 'Kohra Saathi', { body: d.body, icon: '/icon.svg', tag: d.tripId, requireInteraction: true, data: { url: d.url } } as NotificationOptions));
});
self.addEventListener('notificationclick', (e: NotificationEvent) => {
  e.notification.close();
  const url = (e.notification.data as any)?.url ?? '/';
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(cs => (cs[0] ? cs[0].focus() : self.clients.openWindow(url))));
});
