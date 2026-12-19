/** Web Push: alerts reach the phone or the owner's laptop even when the page is in the background or closed. */
import { api } from './api';

const VAPID = import.meta.env.VITE_VAPID_PUBLIC as string | undefined;

export const vapidKey = (b64url: string) => Uint8Array.from(atob(b64url.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

/** Call from a tap (browsers only ask for notification permission after a user gesture). Fails quietly: polling and realtime still work. */
export async function enablePush(tripId: string, auth: { q?: string; ownerKey?: string; idToken?: string }) {
  try {
    if (!VAPID || !('serviceWorker' in navigator) || !('PushManager' in window)) return false;
    if ((await Notification.requestPermission()) !== 'granted') return false;
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapidKey(VAPID) }));
    await api(`/trips/${tripId}/push${auth.q ?? ''}`, { method: 'POST', body: JSON.stringify(sub.toJSON()), ownerKey: auth.ownerKey, idToken: auth.idToken });
    return true;
  } catch (e) { console.warn('push', e); return false; }
}
