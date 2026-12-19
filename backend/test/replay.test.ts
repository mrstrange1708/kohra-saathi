import { test, expect } from 'vitest';
import { stepTruck } from '../src/lib/replayMotion.js';

const base = { km: 100, routeKm: 490, cruiseKmh: 74, simSec: 450 }; // one 15 s tick at 30x = 7.5 sim min

test('cruises when there is no incident', () => {
  const r = stepTruck({ ...base, incident: undefined });
  expect(r.km).toBeCloseTo(100 + 74 * 450 / 3600, 1);
  expect(r.speedKmh).toBe(74);
});
test('slows to 20 km/h approaching the safe stop and halts inside it', () => {
  const far = stepTruck({ ...base, incident: { state: 'AWAITING_STOP', stopKm: 120, stopKind: 'PLACES' } });
  expect(far.km).toBeCloseTo(102.5, 1); expect(far.speedKmh).toBe(20);
  const near = stepTruck({ ...base, km: 119, incident: { state: 'AWAITING_STOP', stopKm: 120, stopKind: 'PLACES' } });
  expect(near).toEqual({ km: 120, speedKmh: 0, arrived: true });
});
test('no named stop -> pulls over now', () =>
  expect(stepTruck({ ...base, incident: { state: 'AWAITING_STOP', stopKind: 'NONE' } })).toMatchObject({ km: 100, speedKmh: 0 }));
test('holds while stopped or recovering', () => {
  for (const state of ['STOPPED', 'RECOVERED']) expect(stepTruck({ ...base, incident: { state, stopKm: 120, stopKind: 'PLACES' } })).toMatchObject({ km: 100, speedKmh: 0 });
});
test('just alerted (before AWAITING_STOP) already heads for the stop', () =>
  expect(stepTruck({ ...base, incident: { state: 'ALERTED', stopKm: 120, stopKind: 'PLACES' } }).speedKmh).toBe(20));
test('never runs past the end of the route', () => expect(stepTruck({ ...base, km: 489 })).toMatchObject({ km: 490, done: true }));

test('pointAt past the end of the route stays at the destination (no extrapolation off the map)', async () => {
  const { pointAt } = await import('../src/handlers/replay.js');
  const { segmentRoute } = await import('@kohra/core');
  const segs = segmentRoute([[77.2, 28.6], [77.2, 29.05]], 60);
  const end = segs.at(-1)!;
  expect(pointAt(segs, end.km + 0.4)).toEqual({ lat: end.lat, lon: end.lon });
  expect(pointAt(segs, -3)).toEqual({ lat: segs[0].lat, lon: segs[0].lon });
});
