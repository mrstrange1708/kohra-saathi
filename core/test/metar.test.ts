import { test, expect } from 'vitest';
import { parseMetar, haversineKm } from '../src/metar.js';

const base = { icaoId: 'VIDP', lat: 28.57, lon: 77.1, obsTime: '2026-12-18T03:00:00Z' };

test('raw metres beat the rounded statute-mile visib field', () =>
  expect(parseMetar({ icaoId: 'VILK', lat: 26.76, lon: 80.88, visib: 0.16, obsTime: '2026-12-18T03:00:00Z',
    rawOb: 'METAR VILK 180300Z VRB02KT 0250 R27/0700 FG VV/// 09/09 Q1018' }).visM).toBe(250));
test('9999 means >= 10 km', () =>
  expect(parseMetar({ ...base, visib: '6+', rawOb: 'METAR VIDP 180300Z 00000KT 9999 NSC 12/05 Q1020' }).visM).toBe(10000));
test('CAVOK means >= 10 km', () =>
  expect(parseMetar({ ...base, visib: undefined, rawOb: 'METAR VIDP 180300Z 00000KT CAVOK 12/05 Q1020' }).visM).toBe(10000));
test('RVR parsed from raw', () =>
  expect(parseMetar({ ...base, rawOb: 'METAR VILK 180300Z VRB02KT 0250 R27/0700 FG' }).rvrM).toBe(700));
test('falls back to visib miles when raw has no group', () =>
  expect(parseMetar({ ...base, visib: 1, rawOb: 'METAR VIDP 180300Z 00000KT' }).visM).toBe(1609));
test('epoch-seconds obsTime becomes ISO', () =>
  expect(parseMetar({ ...base, obsTime: 1797564000, rawOb: 'METAR VIDP 180300Z 00000KT 0800 BR' }).obsTime).toBe('2026-12-18T03:20:00.000Z'));
test('haversine Delhi-Agra ~180 km', () =>
  expect(haversineKm({ lat: 28.61, lon: 77.21 }, { lat: 27.18, lon: 78.02 })).toBeGreaterThan(170));

test('trend CAVOK (BECMG/TEMPO/NOSIG part) never hides fog measured now', () => {
  const m = (raw: string) => parseMetar({ icaoId: 'VILK', lat: 26.76, lon: 80.88, rawOb: raw, obsTime: '2026-01-08T19:30:00Z' }).visM;
  expect(m('METAR VILK 081930Z 00000KT 0400 FG NSC 09/09 Q1018 BECMG CAVOK')).toBe(400);
  expect(m('METAR VILK 081930Z 00000KT 0050 FG VV001 09/09 Q1018 TEMPO 9999')).toBe(50);
  expect(m('METAR VILK 081930Z 00000KT CAVOK 12/05 Q1018 NOSIG')).toBe(10000);
});
