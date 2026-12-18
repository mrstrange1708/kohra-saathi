import { test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { segmentRoute } from '../src/route.js';
import { fuseSegments, isNightIST } from '../src/scan.js';
import { nightSource } from '../src/night.js';
import { hazardAhead } from '../src/ahead.js';

const night = JSON.parse(readFileSync(new URL('../../data/nights/2026-01-08_delhi-lucknow.json', import.meta.url), 'utf8'));
const segs = segmentRoute(night.route, night.routeMinutes);

test('isNightIST: 21:00Z is 02:30 IST (night), 06:00Z is 11:30 IST (day)', () => {
  expect(isNightIST('2026-01-08T21:00:00Z')).toBe(true);
  expect(isNightIST('2026-01-09T06:00:00Z')).toBe(false);
});
test('recorded night: Lucknow measured 50 m at 21:00Z -> DENSE MEASURED near Lucknow', () => {
  const src = nightSource(night, '2026-01-08T21:00:00Z');
  const fused = fuseSegments(segs, '2026-01-08T21:00:00Z', src.weatherAt, src.metars);
  const last = fused[fused.length - 1].fused!;
  expect(last).toMatchObject({ category: 'DENSE', source: 'MEASURED', visM: 50, station: 'VILK' });
  expect(hazardAhead(fused, fused[fused.length - 1].km - 40)).toMatchObject({ kind: 'INCIDENT' });
});
test('nightSource only uses METARs already observed at that instant', () => {
  const src = nightSource(night, '2026-01-08T18:45:00Z');
  expect(src.metars.find(m => m.icao === 'VILK')!.visM).toBe(1000); // 18:30Z report, not the 19:00Z fog
});
test('every segment gets a fused value (no undefined)', () => {
  const src = nightSource(night, '2026-01-08T21:00:00Z');
  expect(fuseSegments(segs, '2026-01-08T21:00:00Z', src.weatherAt, src.metars).every(s => s.fused)).toBe(true);
});
