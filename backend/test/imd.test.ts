import { test, expect } from 'vitest';
import { imdLookup } from '../src/lib/imd.js';

const line = (c: number | null, coords: [number, number][], nh = 'NH19') =>
  ({ type: 'Feature', properties: { NH_NAME: nh, district: 'X', day1_color: c }, geometry: { type: 'LineString', coordinates: coords } });
const fc = { type: 'FeatureCollection', features: [
  line(1, [[77.0, 28.0], [77.2, 28.0]]),          // red along lat 28.0
  line(4, [[78.0, 27.0], [78.2, 27.0]]),          // green: no warning
  line(2, [[79.0, 26.0], [79.0, 26.2]], 'NH27'),  // orange along lon 79.0
] };
const at = (lat: number, lon: number) => ({ idx: 0, lat, lon, km: 0, etaOffsetMin: 0 });

test('a route point on a red IMD highway line gets colour 1', () => {
  expect(imdLookup(fc)(at(28.0, 77.1))).toBe(1);            // mid-segment, not a vertex
});
test('within 2 km counts, 5 km away does not', () => {
  expect(imdLookup(fc)(at(26.1, 79.015))).toBe(2);          // ~1.5 km east of the orange line
  expect(imdLookup(fc)(at(26.1, 79.05))).toBeUndefined();   // ~5 km east
});
test('green and missing colours never produce a warning', () => {
  expect(imdLookup(fc)(at(27.0, 78.1))).toBeUndefined();
  expect(imdLookup({ type: 'FeatureCollection', features: [line(null, [[77, 28], [77.2, 28]])] })(at(28, 77.1))).toBeUndefined();
});
