/** Owner sign-in with Cognito managed login: authorization code + PKCE, public client, no secret. */
type Cfg = { domain: string; clientId: string; redirect: string };
export const COGNITO: Cfg | undefined = import.meta.env.VITE_AUTH_DOMAIN
  ? { domain: import.meta.env.VITE_AUTH_DOMAIN, clientId: import.meta.env.VITE_AUTH_CLIENT, redirect: `${location.origin}/owner` }
  : undefined;

const b64url = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
export const challenge = async (verifier: string) => b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));

export async function loginUrl(c: Cfg, verifier: string, state: string, page: 'login' | 'signup' = 'login') {
  const q = new URLSearchParams({ response_type: 'code', client_id: c.clientId, redirect_uri: c.redirect, scope: 'openid email',
    state, code_challenge_method: 'S256', code_challenge: await challenge(verifier) });
  return page === 'signup' ? `${c.domain}/signup?${q}` : `${c.domain}/oauth2/authorize?${q}`;
}

// ponytail: ID token in sessionStorage, no refresh token kept; the owner signs in again after an hour.
const ss = { get: (k: string) => { try { return sessionStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { sessionStorage.setItem(k, v); } catch { /* fine */ } },
  del: (k: string) => { try { sessionStorage.removeItem(k); } catch { /* fine */ } } };

export async function signIn(c: Cfg, page: 'login' | 'signup' = 'login') {
  const verifier = random(), state = random();
  ss.set('kohra.pkce', JSON.stringify({ verifier, state }));
  location.assign(await loginUrl(c, verifier, state, page));
}

/** On return from managed login: swap ?code for tokens. Returns the ID token, or undefined if this isn't a callback. */
export async function finishSignIn(c: Cfg): Promise<string | undefined> {
  const q = new URLSearchParams(location.search), code = q.get('code');
  if (!code) return undefined;
  const saved = JSON.parse(ss.get('kohra.pkce') ?? '{}'); ss.del('kohra.pkce');
  history.replaceState(null, '', location.pathname);
  if (!saved.verifier || saved.state !== q.get('state')) throw new Error('Sign-in expired. Try again.');
  const r = await fetch(`${c.domain}/oauth2/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', client_id: c.clientId, code, redirect_uri: c.redirect, code_verifier: saved.verifier }) });
  if (!r.ok) throw new Error('Sign-in failed. Try again.');
  const { id_token } = await r.json();
  ss.set('kohra.idToken', id_token);
  return id_token;
}

export const idToken = () => {
  const t = ss.get('kohra.idToken');
  if (!t) return undefined;
  try { if (JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp * 1000 > Date.now() + 60e3) return t; } catch { /* bad token */ }
  ss.del('kohra.idToken'); return undefined;
};
export const signOutLocal = () => ss.del('kohra.idToken');
export const signOut = (c: Cfg) => { ss.del('kohra.idToken'); location.assign(`${c.domain}/logout?client_id=${c.clientId}&logout_uri=${encodeURIComponent(c.redirect)}`); };
