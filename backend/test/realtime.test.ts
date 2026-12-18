import { test, expect, vi } from 'vitest';
import { fanOut } from '../src/handlers/realtime.js';
import { rtChannel } from '../src/lib/channel.js';

const rec = (pk: string, sk = 'META') => ({ dynamodb: { Keys: { pk: { S: pk }, sk: { S: sk } } } });

const channelFor = async (id: string) => (id === 'gone' ? undefined : `ch-${id}`);

test('one ping per changed trip on its secret channel, nothing for non-trip items', async () => {
  const publish = vi.fn(async () => {});
  await fanOut([rec('TRIP#a1', 'POS#1'), rec('TRIP#a1', 'INC#x'), rec('TRIP#b2', 'ALERT#1'), rec('EVT#zz', 'EVT'), rec('TPL', 'pa#x')], publish, channelFor);
  expect(publish).toHaveBeenCalledTimes(2);
  expect(publish).toHaveBeenCalledWith('/trips/ch-a1', { changed: ['POS', 'INC'] });
  expect(publish).toHaveBeenCalledWith('/trips/ch-b2', { changed: ['ALERT'] });
});
test('a trip with no channel (deleted / no token) is skipped', async () => {
  const publish = vi.fn(async () => {});
  await fanOut([rec('TRIP#gone')], publish, channelFor);
  expect(publish).not.toHaveBeenCalled();
});
test('a failed publish does not throw (polling still covers it)', async () => {
  await expect(fanOut([rec('TRIP#a1')], async () => { throw new Error('403'); }, channelFor)).resolves.toBe(0);
});
test('channel name is derived from the secret token hash, not the trip id', () => {
  const c = rtChannel('ab'.repeat(32));
  expect(c).toMatch(/^[a-f0-9]{32}$/);
  expect(c).not.toContain('abab');
  expect(rtChannel(undefined)).toBeUndefined();
});
