import { test, expect, vi } from 'vitest';
import { summarize, numbersBacked } from '../src/lib/summary.js';

const trip = { driverName: 'Sukhwinder', ownerName: 'Ramesh' };
const inc = {
  hazard: { fused: { visM: 120, source: 'ESTIMATE' } }, hazardKm: 115, stop: { name: 'Shri Ganga Yatri Dhaba', km: 105, kind: 'PLACES' },
  timeline: [{ at: '2026-12-18T17:33:00Z', event: 'ALERTED' }, { at: '2026-12-18T17:34:00Z', event: 'OWNER_APPROVED' },
    { at: '2026-12-18T17:40:00Z', event: 'STOPPED' }, { at: '2026-12-19T00:10:00Z', event: 'RESUMED', vis: 400 }],
};

test('numbers in an AI summary must all come from the record', () => {
  expect(numbersBacked('Stopped at 23:10, waited 6.5 h, fog 120 m.', '23:10 6.5 120')).toBe(true);
  expect(numbersBacked('Stopped at 23:10, saved 3 lives.', '23:10 6.5 120')).toBe(false);
});
test('template summary when no model is available', async () => {
  const r = await summarize(inc, trip);
  expect(r.by).toBe('template');
  expect(r.text).toContain('Shri Ganga Yatri Dhaba');
  expect(r.text).toContain('23:10'); // 17:40Z stop in IST
  expect(r.text).toContain('120 m');
});
test('Bedrock text is used when every number checks out', async () => {
  const llm = vi.fn(async () => 'Sukhwinder parked at Shri Ganga Yatri Dhaba at 23:10 because of 120 m fog and moved again at 05:40.');
  expect(await summarize(inc, trip, llm)).toMatchObject({ by: 'bedrock' });
});
test('Bedrock text with an invented number falls back to the template', async () => {
  const llm = vi.fn(async () => 'Sukhwinder avoided a crash that would have cost 4 lakh.');
  expect(await summarize(inc, trip, llm)).toMatchObject({ by: 'template' });
});
test('Bedrock error falls back to the template', async () => {
  expect(await summarize(inc, trip, async () => { throw new Error('Operation not allowed'); })).toMatchObject({ by: 'template' });
});
