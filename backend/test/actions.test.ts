import { test, expect, vi } from 'vitest';
import { claimAndStart } from '../src/lib/actions.js';

test('start failure releases the claim (fog alerts must never be silently disabled)', async () => {
  const release = vi.fn(async () => {});
  await expect(claimAndStart(async () => true, async () => { throw new Error('throttled'); }, release)).rejects.toThrow('throttled');
  expect(release).toHaveBeenCalledTimes(1);
});
test('claim lost (another scan already started one) -> no second workflow', async () => {
  const start = vi.fn(async () => {});
  expect(await claimAndStart(async () => false, start, async () => {})).toBe(false);
  expect(start).not.toHaveBeenCalled();
});
test('happy path starts once and keeps the claim', async () => {
  const start = vi.fn(async () => {}), release = vi.fn(async () => {});
  expect(await claimAndStart(async () => true, start, release)).toBe(true);
  expect(start).toHaveBeenCalledTimes(1); expect(release).not.toHaveBeenCalled();
});
