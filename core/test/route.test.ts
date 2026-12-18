import { test, expect } from 'vitest';
import { segmentRoute, positionKm } from '../src/route.js';
import { tripNow } from '../src/clock.js';

const line: [number, number][] = [[77.2, 28.6], [77.2, 29.05]]; // ~50 km due north, [lon,lat]
const segs = segmentRoute(line, 60);

test('one segment every 5 km plus the end', () => { expect(segs.length).toBe(11); expect(segs[10].km).toBeCloseTo(50, 0); });
test('ETA proportional to distance', () => expect(segs[5].etaOffsetMin).toBeCloseTo(30, 0));
test('segments carry lat/lon along the line', () => expect(segs[2].lat).toBeCloseTo(28.69, 2));
test('positionKm snaps to nearest segment', () => expect(positionKm(segs, { lat: 28.78, lon: 77.2 })).toBeCloseTo(20, 0));
test('live clock is real time', () => expect(tripNow({ mode: 'live' }, new Date('2026-12-19T10:00:00Z')).toISOString()).toBe('2026-12-19T10:00:00.000Z'));
test('replay clock runs at speed from replayStart', () =>
  expect(tripNow({ mode: 'replay', replayStart: '2026-01-08T18:00:00Z', replayStartedAt: '2026-12-19T10:00:00Z', speed: 20 },
    new Date('2026-12-19T10:01:00Z')).toISOString()).toBe('2026-01-08T18:20:00.000Z'));
