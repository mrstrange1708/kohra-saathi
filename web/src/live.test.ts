import { test, expect } from 'vitest';
import { authProtocol } from './live';

test('AppSync Events auth subprotocol is base64url JSON of host + api key', () => {
  const p = authProtocol('x.appsync-api.ap-south-1.amazonaws.com', 'da2-key');
  expect(p.startsWith('header-')).toBe(true);
  expect(p).not.toMatch(/[+/=]/);
  const json = atob(p.slice(7).replace(/-/g, '+').replace(/_/g, '/'));
  expect(JSON.parse(json)).toEqual({ host: 'x.appsync-api.ap-south-1.amazonaws.com', 'x-api-key': 'da2-key' });
});
