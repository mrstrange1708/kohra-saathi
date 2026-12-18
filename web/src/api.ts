export const API = (import.meta.env.VITE_API_URL as string) ?? '';

export class HttpError extends Error { constructor(public status: number, msg: string) { super(msg); } }

export async function api<T = any>(path: string, init: RequestInit & { ownerKey?: string; idToken?: string } = {}): Promise<T> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (init.idToken) headers.authorization = `Bearer ${init.idToken}`;
  else if (init.ownerKey) headers['x-owner-key'] = init.ownerKey;
  const r = await fetch(API + path, { ...init, headers });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new HttpError(r.status, body.error ?? r.statusText);
  return body as T;
}

export const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode: fine */ } },
};
