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
