/// <reference lib="webworker" />
import { matchPrecache, precacheAndRoute } from 'workbox-precaching';
declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: any };
precacheAndRoute(self.__WB_MANIFEST);

// Driver link opened with no signal (tunnel, dead zone): serve the cached app shell; it shows the last known state.
self.addEventListener('fetch', (e: FetchEvent) => {
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(async () => (await matchPrecache('/index.html')) ?? Response.error()));
});

self.addEventListener('push', (e: PushEvent) => {
  const d = e.data?.json() ?? {};
  e.waitUntil(self.registration.showNotification(d.title ?? 'Kohra Saathi', { body: d.body, icon: '/icon.svg', tag: d.tripId, requireInteraction: true, data: { url: d.url } } as NotificationOptions));
});
self.addEventListener('notificationclick', (e: NotificationEvent) => {
  e.notification.close();
  const url = (e.notification.data as any)?.url ?? '/';
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(cs => (cs[0] ? cs[0].focus() : self.clients.openWindow(url))));
});
