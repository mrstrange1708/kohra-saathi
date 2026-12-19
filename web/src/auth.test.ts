import { test, expect } from 'vitest';
import { challenge, loginUrl } from './auth';

test('PKCE S256 challenge matches the RFC 7636 example', async () => {
  expect(await challenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
});
test('login URL uses the code flow with S256 and the owner callback', async () => {
  const u = new URL(await loginUrl({ domain: 'https://x.auth.ap-south-1.amazoncognito.com', clientId: 'c1', redirect: 'https://app/owner' }, 'v', 's'));
  expect(u.pathname).toBe('/oauth2/authorize');
  expect(Object.fromEntries(u.searchParams)).toMatchObject({ response_type: 'code', client_id: 'c1', redirect_uri: 'https://app/owner',
    code_challenge_method: 'S256', state: 's', scope: 'openid email' });
});

test('an expired ID token is dropped, so the dashboard falls back to the sign-in screen', async () => {
  const { idToken } = await import('./auth');
  const mem = new Map<string, string>();
  const ss = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) };
  const jwt = (exp: number) => `h.${btoa(JSON.stringify({ exp })).replace(/=+$/, '')}.s`;
  const orig = (globalThis as any).sessionStorage; (globalThis as any).sessionStorage = ss;
  try {
    mem.set('kohra.idToken', jwt(Math.floor(Date.now() / 1000) + 3600));
    expect(idToken()).toBeTruthy();
    mem.set('kohra.idToken', jwt(Math.floor(Date.now() / 1000) - 10));
    expect(idToken()).toBeUndefined();
    expect(mem.has('kohra.idToken')).toBe(false);
  } finally { (globalThis as any).sessionStorage = orig; }
});

test('sign-up goes to the managed-login /signup page with the same PKCE parameters', async () => {
  const u = new URL(await loginUrl({ domain: 'https://x.auth.ap-south-1.amazoncognito.com', clientId: 'c1', redirect: 'https://app/owner' }, 'v', 's', 'signup'));
  expect(u.pathname).toBe('/signup');
  expect(Object.fromEntries(u.searchParams)).toMatchObject({ response_type: 'code', client_id: 'c1', code_challenge_method: 'S256', state: 's' });
});
