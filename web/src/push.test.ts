import { test, expect } from 'vitest';
import { vapidKey } from './push';

test('VAPID public key (base64url) decodes to the 65-byte uncompressed P-256 point', () => {
  const k = vapidKey('BEb6Dusd6FylnQe2a2FdxCQc1uMOJyocJBBDVEcdR201icfr0A4GyG9LpJt-YK0890h5xTAmA-Kv2TTQqCxomNs');
  expect(k).toHaveLength(65);
  expect(k[0]).toBe(4);
});
