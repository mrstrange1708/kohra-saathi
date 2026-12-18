import { test, expect, vi } from 'vitest';
import { segmentRoute, type Metar } from '@kohra/core';
import { cellKey } from '../src/lib/openmeteo.js';
import { scanTrip, recordCorridors, type ScanDeps, type TripMeta } from '../src/handlers/fogScan.js';

const segs = segmentRoute([[80.0, 26.76], [80.88, 26.76]], 90); // ~88 km west->east ending at Lucknow airport
const trip: TripMeta = { tripId: 't1', mode: 'live', status: 'ACTIVE', driverName: 'Sukhwinder', ownerName: 'Ramesh', lang: 'pa' };
const now = new Date('2026-12-18T21:00:00Z');

function deps(over: Partial<ScanDeps> = {}): ScanDeps & { saved: any[] } {
  const saved: any[] = [];
  return {
    saved,
    now: () => now,
    getSegments: async () => segs,
    latestPosition: async () => undefined,
    getActiveIncident: async () => undefined,
    putScan: async (_id, at, fused) => { saved.push({ at, fused }); },
    weather: { getModel: async () => new Map(), getMetars: async () => [] },
    startIncident: vi.fn(async () => {}),
    headsUp: vi.fn(async () => {}),
    putObs: vi.fn(async () => {}),
    ...over,
  };
}

test('weather APIs down -> every segment UNKNOWN (caution), scan still completes', async () => {
  const d = deps({ weather: { getModel: async () => { throw new Error('503'); }, getMetars: async () => { throw new Error('timeout'); } } });
  await expect(scanTrip(trip, d)).resolves.toBeDefined();
  expect(d.saved[0].fused.every((s: any) => s.fused.category === 'UNKNOWN')).toBe(true);
});

test('Lucknow METAR 50 m -> segments near VILK are DENSE MEASURED and an incident starts', async () => {
  const vilk: Metar = { icao: 'VILK', lat: 26.76, lon: 80.88, visM: 50, obsTime: '2026-12-18T20:30:00Z' };
  // driver ~45 km along, so the dense band around Lucknow is inside the 40 km look-ahead
  const d = deps({ weather: { getModel: async () => new Map(), getMetars: async () => [vilk] }, latestPosition: async () => ({ lat: 26.76, lon: 80.45 }) });
  const res = await scanTrip(trip, d);
  expect(d.saved[0].fused.at(-1).fused).toMatchObject({ category: 'DENSE', source: 'MEASURED' });
  expect(res.hazard?.kind).toBe('INCIDENT');
  expect(d.startIncident).toHaveBeenCalledTimes(1);
});

test('no second incident while one is active', async () => {
  const vilk: Metar = { icao: 'VILK', lat: 26.76, lon: 80.88, visM: 30, obsTime: '2026-12-18T20:30:00Z' };
  const d = deps({ weather: { getModel: async () => new Map(), getMetars: async () => [vilk] }, getActiveIncident: async () => ({ incidentId: 'i1' }), latestPosition: async () => ({ lat: 26.76, lon: 80.45 }) });
  await scanTrip(trip, d);
  expect(d.startIncident).not.toHaveBeenCalled();
});

test('recorder writes one observation per corridor point even when APIs fail', async () => {
  const d = deps({ weather: { getModel: async () => { throw new Error('x'); }, getMetars: async () => [] } });
  const n = await recordCorridors(d);
  expect(n).toBeGreaterThan(15);
  expect(d.putObs).toHaveBeenCalledTimes(1);
});

test('IMD red warning on the highway raises a clear model to DENSE, tagged OFFICIAL', async () => {
  const model = new Map(segs.map(s => [cellKey(s.lat, s.lon), { visM: 5000 }])) as any;
  const d = deps({ weather: { getModel: async () => model, getMetars: async () => [], getImd: async () => () => 1 } });
  await scanTrip(trip, d);
  expect(d.saved[0].fused[0].fused).toMatchObject({ category: 'DENSE' });
  expect(d.saved[0].fused[0].fused.tags).toContain('OFFICIAL');
});

test('IMD down -> scan still completes without the official layer', async () => {
  const d = deps({ weather: { getModel: async () => new Map(), getMetars: async () => [], getImd: async () => { throw new Error('imd 503'); } } });
  await expect(scanTrip(trip, d)).resolves.toBeDefined();
  expect(d.saved[0].fused[0].fused.tags ?? []).not.toContain('OFFICIAL');
});
