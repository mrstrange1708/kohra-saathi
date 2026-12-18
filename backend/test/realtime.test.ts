import { test, expect, vi } from 'vitest';
import { fanOut } from '../src/handlers/realtime.js';

const rec = (pk: string, sk = 'META') => ({ dynamodb: { Keys: { pk: { S: pk }, sk: { S: sk } } } });

test('one ping per changed trip, nothing for non-trip items', async () => {
  const publish = vi.fn(async () => {});
  await fanOut([rec('TRIP#a1', 'POS#1'), rec('TRIP#a1', 'INC#x'), rec('TRIP#b2', 'ALERT#1'), rec('EVT#zz', 'EVT'), rec('TPL', 'pa#x')], publish);
  expect(publish).toHaveBeenCalledTimes(2);
  expect(publish).toHaveBeenCalledWith('/trips/a1', { changed: ['POS', 'INC'] });
  expect(publish).toHaveBeenCalledWith('/trips/b2', { changed: ['ALERT'] });
});
test('a failed publish does not throw (polling still covers it)', async () => {
  await expect(fanOut([rec('TRIP#a1')], async () => { throw new Error('403'); })).resolves.toBe(0);
});
