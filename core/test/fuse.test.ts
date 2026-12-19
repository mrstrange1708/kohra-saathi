import { test, expect } from 'vitest';
import { fuse } from '../src/fuse.js';

const now = '2026-12-18T03:30:00Z';
const m = (visM: number, obs = '2026-12-18T03:00:00Z', distKm = 10) =>
  ({ icao: 'VILK', lat: 0, lon: 0, visM, obsTime: obs, distKm });

test('measured wins over model (18 Dec Lucknow miss)', () =>
  expect(fuse({ now, metar: m(50), modelVisM: 5400 })).toMatchObject({ category: 'DENSE', source: 'MEASURED', visM: 50, station: 'VILK' }));
test('measured 40 m is VERY_DENSE', () =>
  expect(fuse({ now, metar: m(40), modelVisM: 5400 }).category).toBe('VERY_DENSE'));
test('stale METAR (>90 min) ignored', () =>
  expect(fuse({ now, metar: m(50, '2026-12-18T01:30:00Z'), modelVisM: 5400 }).source).toBe('ESTIMATE'));
test('far METAR (>50 km) ignored', () =>
  expect(fuse({ now, metar: m(50, undefined, 60), modelVisM: 5400 }).source).toBe('ESTIMATE'));
test('IMD red escalates to at least DENSE', () =>
  expect(fuse({ now, modelVisM: 3000, imdColor: 1 })).toMatchObject({ category: 'DENSE', tags: ['OFFICIAL'] }));
test('IMD orange escalates to at least MODERATE', () =>
  expect(fuse({ now, modelVisM: 3000, imdColor: 2 }).category).toBe('MODERATE'));
test('IMD never de-escalates', () =>
  expect(fuse({ now, modelVisM: 30, imdColor: 3 }).category).toBe('VERY_DENSE'));
test('physics fog risk escalates to MODERATE', () =>
  expect(fuse({ now, modelVisM: 3000, physics: { rh: 98, tC: 8, tdC: 7.2, windKmh: 4, isNight: true } }))
    .toMatchObject({ category: 'MODERATE', tags: ['RISK'] }));
test('physics risk that raises the category drops the clear-air number it contradicts (QA: MODERATE at 7760 m)', () => {
  const f = fuse({ now, modelVisM: 7760, physics: { rh: 98, tC: 8, tdC: 7.2, windKmh: 4, isNight: true } });
  expect(f).toMatchObject({ category: 'MODERATE', source: 'ESTIMATE', tags: ['RISK'] });
  expect(f.visM).toBeUndefined();
});
test('physics risk below an already-worse category leaves the number alone', () =>
  expect(fuse({ now, modelVisM: 120, physics: { rh: 98, tC: 8, tdC: 7.2, windKmh: 4, isNight: true } })).toMatchObject({ category: 'DENSE', visM: 120 }));
test('physics in daytime does not escalate', () =>
  expect(fuse({ now, modelVisM: 3000, physics: { rh: 98, tC: 8, tdC: 7.2, windKmh: 4, isNight: false } }).category).toBe('CLEAR'));
test('no inputs -> UNKNOWN / NONE', () =>
  expect(fuse({ now })).toMatchObject({ category: 'UNKNOWN', source: 'NONE' }));

test('IMD never overrides a measured reading', () =>
  expect(fuse({ now, metar: { icao: 'VILK', lat: 0, lon: 0, visM: 10000, obsTime: now, distKm: 5 }, imdColor: 1, isNight: true }))
    .toMatchObject({ category: 'CLEAR', source: 'MEASURED', visM: 10000 }));
test('IMD is ignored in daytime', () =>
  expect(fuse({ now, modelVisM: 5000, imdColor: 1, isNight: false })).toMatchObject({ category: 'CLEAR', source: 'ESTIMATE', visM: 5000 }));
test('IMD raising the category makes it OFFICIAL with no contradicting model number', () => {
  const f = fuse({ now, modelVisM: 5000, imdColor: 1, isNight: true });
  expect(f).toMatchObject({ category: 'DENSE', source: 'OFFICIAL' });
  expect(f.visM).toBeUndefined();
});
test('IMD that does not raise the category leaves the estimate alone', () =>
  expect(fuse({ now, modelVisM: 30, imdColor: 2, isNight: true })).toMatchObject({ category: 'VERY_DENSE', source: 'ESTIMATE', visM: 30 }));
