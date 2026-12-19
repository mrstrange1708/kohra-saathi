import { test, expect } from 'vitest';
import { segmentRoute } from '@kohra/core';
import { driverView } from './view';

const segs = segmentRoute([[77.2, 28.6], [77.2, 29.05]], 60);
const fog = (i: number, category: string, visM: number) => segs.map(s => ({ ...s, fused: s.idx === i ? { category, visM, source: 'MEASURED', tags: [] } : { category: 'CLEAR', visM: 6000, source: 'ESTIMATE', tags: [] } }));

test('clear road', () => expect(driverView({ segments: fog(0, 'CLEAR', 6000) as any, km: 0 })).toMatchObject({ kind: 'CLEAR', fog: 0 }));
test('dense fog ahead -> 30 km/h, distance and measured source', () =>
  expect(driverView({ segments: fog(3, 'DENSE', 120) as any, km: 0 })).toMatchObject({ kind: 'FOG', category: 'DENSE', kmAhead: 15, visM: 120, limitKmh: 30, source: 'MEASURED' }));
test('active incident before the stop -> STOP with the stop name and distance', () =>
  expect(driverView({ segments: fog(6, 'VERY_DENSE', 40) as any, km: 2, incident: { state: 'AWAITING_STOP', stop: { name: 'Driver Dhaba', km: 26, kind: 'PLACES' }, hazard: { fused: { visM: 40 } } } }))
    .toMatchObject({ kind: 'STOP', stopName: 'Driver Dhaba', stopKm: 24 }));
test('no named stop -> STOP telling him to pull over', () =>
  expect(driverView({ segments: fog(6, 'VERY_DENSE', 40) as any, km: 2, incident: { state: 'ALERTED', stop: { name: '', km: 0, kind: 'NONE' } } })).toMatchObject({ kind: 'STOP', stopName: undefined }));
test('stopped -> WAITING, shows owner permission when given', () =>
  expect(driverView({ segments: fog(0, 'CLEAR', 6000) as any, km: 26, incident: { state: 'STOPPED', ownerState: 'APPROVED' } })).toMatchObject({ kind: 'WAITING', ownerApproved: true }));
test('recovered -> GO', () => expect(driverView({ segments: fog(0, 'CLEAR', 6000) as any, km: 26, incident: { state: 'RECOVERED' } })).toMatchObject({ kind: 'GO' }));
test('fog overlay thickens as visibility drops', () => {
  const a = driverView({ segments: fog(3, 'MODERATE', 400) as any, km: 0 }).fog, b = driverView({ segments: fog(3, 'DENSE', 60) as any, km: 0 }).fog;
  expect(b).toBeGreaterThan(a); expect(b).toBeLessThanOrEqual(1);
});
test('shallow fog ahead is never shown as "road clear"', () =>
  expect(driverView({ segments: fog(3, 'SHALLOW', 800) as any, km: 0 })).toMatchObject({ kind: 'FOG', category: 'SHALLOW', visM: 800 }));
test('route not scanned yet is not "road clear"', () =>
  expect(driverView({ segments: segs as any, km: 0 }).kind).not.toBe('CLEAR'));
test('GO stays on screen for 20 trip-minutes after the fog lifts, even once the incident is closed', () => {
  const inc = { state: 'CLOSED', timeline: [{ at: '2026-01-09T06:00:00.000Z', event: 'RESUMED' }, { at: '2026-01-09T06:00:04.000Z', event: 'CLOSED' }] };
  const at = (iso: string) => Date.parse(iso);
  expect(driverView({ segments: fog(0, 'CLEAR', 6000) as any, km: 26, incident: inc, now: at('2026-01-09T06:10:00Z') })).toMatchObject({ kind: 'GO' });
  expect(driverView({ segments: fog(0, 'CLEAR', 6000) as any, km: 26, incident: inc, now: at('2026-01-09T06:25:00Z') }).kind).toBe('CLEAR');
  // a closed incident that never resumed (workflow error) is not a GO
  expect(driverView({ segments: fog(0, 'CLEAR', 6000) as any, km: 26, incident: { state: 'CLOSED', timeline: [{ at: '2026-01-09T06:00:00Z', event: 'CLOSED' }] }, now: at('2026-01-09T06:01:00Z') }).kind).toBe('CLEAR');
});
test('STOP says how far the stop is, so the headline can say "stop ahead" until he is close', () =>
  expect(driverView({ segments: fog(6, 'DENSE', 120) as any, km: 2, incident: { state: 'ALERTED', stop: { name: 'Dhaba', km: 19, kind: 'PLACES' } } })).toMatchObject({ kind: 'STOP', stopKm: 17 }));
test('incident alerted but safe stop not chosen yet: keep showing the fog, never a premature "pull over"', () =>
  expect(driverView({ segments: fog(6, 'DENSE', 120) as any, km: 2, incident: { state: 'ALERTED' } }).kind).toBe('FOG'));
