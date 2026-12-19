import { test, expect, vi } from 'vitest';
import { segmentRoute } from '@kohra/core';
import { steps, onGeofenceEvent, approve, pickStop, type IncidentDeps } from '../src/lib/incident.js';

const segs = segmentRoute([[77.2, 28.6], [77.2, 29.05]], 60); // 50 km

function deps(over: Partial<IncidentDeps> = {}) {
  const items = new Map<string, any>(); const seen = new Set<string>();
  const d: IncidentDeps & { items: Map<string, any> } = {
    items,
    now: () => new Date('2026-12-19T00:00:00Z'),
    getItem: async (pk, sk) => items.get(`${pk}|${sk}`),
    putItem: async it => { items.set(`${it.pk}|${it.sk}`, it); },
    update: async (pk, sk, set) => { items.set(`${pk}|${sk}`, { ...items.get(`${pk}|${sk}`), ...set }); },
    claimEvent: async id => { if (seen.has(id)) return false; seen.add(id); return true; },
    getSegments: async () => segs,
    recentScans: async () => [],
    latestPosition: async () => undefined,
    places: async () => [],
    curatedStops: [],
    geofence: { put: vi.fn(async () => {}), remove: vi.fn(async () => {}) },
    sfn: { success: vi.fn(async () => {}) },
    notify: vi.fn(async () => ({})),
    ...over,
  };
  d.items.set('TRIP#t1|META', { tripId: 't1', status: 'ACTIVE', driverName: 'Sukhwinder', ownerName: 'Ramesh', lang: 'pa' });
  return d;
}
const base = { tripId: 't1', hazard: { kind: 'INCIDENT', segIdx: 6, kmAhead: 30, fused: { category: 'VERY_DENSE', visM: 40, source: 'MEASURED', tags: [] } }, driverKm: 0, nowIso: '2026-12-19T00:00:00Z' };

test('create -> incident is ALERTED and becomes the trip active incident', async () => {
  const d = deps();
  const { incidentId } = await steps({ step: 'create', ...base } as any, d);
  expect(d.items.get(`TRIP#t1|INC#${incidentId}`)).toMatchObject({ state: 'ALERTED', hazardKm: 30, timeline: [{ event: 'ALERTED' }] });
  expect(d.items.get('TRIP#t1|META').activeIncidentId).toBe(incidentId);
});

test('pickStop: only stops between driver+2 km and hazard-2 km, nearest to the hazard side first', () => {
  const near = { name: 'Driver Dhaba', lat: 28.69, lon: 77.2 };   // ~10 km
  const later = { name: 'Late Dhaba', lat: 28.835, lon: 77.2 };   // ~26 km
  const beyond = { name: 'In The Fog', lat: 28.88, lon: 77.2 };   // ~31 km, past hazard at 30
  const s = pickStop(segs, 0, 30, [near, later, beyond]);
  expect(s).toMatchObject({ name: 'Late Dhaba', kind: 'PLACES' });
  expect(s!.km).toBeLessThan(28);
});
test('pickStop: nothing usable -> undefined (driver gets the lay-by instruction)', () =>
  expect(pickStop(segs, 0, 30, [{ name: 'In The Fog', lat: 28.88, lon: 77.2 }])).toBeUndefined());

test('findStop falls back to NONE when Places and curated are empty', async () => {
  const d = deps();
  const { incidentId } = await steps({ step: 'create', ...base } as any, d);
  expect(await steps({ step: 'findStop', ...base, incidentId } as any, d)).toMatchObject({ kind: 'NONE' });
});

const slowing = { latestPosition: async () => ({ lat: 28.7, lon: 77.2, speedKmh: 15 }) };
test('duplicate geofence ENTER -> exactly one SendTaskSuccess', async () => {
  const d = deps(slowing);
  const { incidentId } = await steps({ step: 'create', ...base } as any, d);
  await d.update('TRIP#t1', `INC#${incidentId}`, { state: 'AWAITING_STOP', stopToken: 'tok' });
  const ev = { id: 'evt-1', detail: { EventType: 'ENTER', GeofenceId: incidentId, DeviceId: 't1', SampleTime: '2026-12-19T00:10:00Z' } };
  await onGeofenceEvent(ev, d); await onGeofenceEvent(ev, d);
  expect(d.sfn.success).toHaveBeenCalledTimes(1);
  expect(d.items.get(`TRIP#t1|INC#${incidentId}`)).toMatchObject({ state: 'STOPPED', stoppedHow: 'geofence' });
});

test('ENTER before the stop token exists -> stoppedAt recorded, saveStopToken then succeeds immediately', async () => {
  const d = deps(slowing);
  const { incidentId } = await steps({ step: 'create', ...base } as any, d);
  await onGeofenceEvent({ id: 'e2', detail: { EventType: 'ENTER', GeofenceId: incidentId, DeviceId: 't1', SampleTime: '2026-12-19T00:01:00Z' } }, d);
  expect(d.sfn.success).not.toHaveBeenCalled();
  await steps({ step: 'saveStopToken', ...base, incidentId, token: 'late-token' } as any, d);
  expect(d.sfn.success).toHaveBeenCalledWith('late-token', expect.anything());
});

test('approve twice -> 200 then 409, timeline unchanged by the second', async () => {
  const d = deps();
  const { incidentId } = await steps({ step: 'create', ...base } as any, d);
  await steps({ step: 'askOwner', ...base, incidentId, token: 'owner-tok' } as any, d);
  expect((await approve('t1', incidentId, d)).statusCode).toBe(200);
  const len = d.items.get(`TRIP#t1|INC#${incidentId}`).timeline.length;
  expect((await approve('t1', incidentId, d)).statusCode).toBe(409);
  expect(d.items.get(`TRIP#t1|INC#${incidentId}`).timeline.length).toBe(len);
  expect(d.sfn.success).toHaveBeenCalledTimes(1);
});

test('approve on a closed incident -> 409', async () => {
  const d = deps();
  const { incidentId } = await steps({ step: 'create', ...base } as any, d);
  await steps({ step: 'askOwner', ...base, incidentId, token: 'owner-tok' } as any, d);
  await steps({ step: 'close', ...base, incidentId } as any, d);
  expect((await approve('t1', incidentId, d)).statusCode).toBe(409);
});

test('close clears the active incident and removes the geofence', async () => {
  const d = deps();
  const { incidentId } = await steps({ step: 'create', ...base } as any, d);
  await steps({ step: 'close', ...base, incidentId } as any, d);
  expect(d.items.get('TRIP#t1|META')).toMatchObject({ activeIncidentId: null, lastIncidentId: incidentId });
  expect(d.geofence.remove).toHaveBeenCalledWith(incidentId);
});

test('pickStop prefers a truck-friendly stop (dhaba / fuel) over a nearer generic restaurant', () => {
  const pizza = { name: 'Roms Pizza', lat: 28.835, lon: 77.2 };                       // ~26 km
  const dhaba = { name: 'Driver Dhaba', lat: 28.75, lon: 77.2 };                      // ~17 km
  const fuel = { name: 'Indian Oil', lat: 28.70, lon: 77.2, category: 'fueling_station' }; // ~11 km
  expect(pickStop(segs, 0, 30, [pizza, dhaba, fuel])!.name).toBe('Driver Dhaba');
  expect(pickStop(segs, 0, 30, [pizza, fuel])!.name).toBe('Indian Oil');
  expect(pickStop(segs, 0, 30, [pizza])!.name).toBe('Roms Pizza');                   // still better than nothing
});

test('abort after a workflow error clears the active incident so future fog still alerts', async () => {
  const d = deps();
  const { incidentId } = await steps({ step: 'create', ...base } as any, d);
  await steps({ step: 'abort', ...base, incidentId } as any, d);
  expect(d.items.get('TRIP#t1|META').activeIncidentId).toBeNull();
  expect(d.items.get(`TRIP#t1|INC#${incidentId}`)).toMatchObject({ state: 'CLOSED' });
  await steps({ step: 'abort', ...base } as any, d); // create itself failed: no incidentId -> still clears
  expect(d.items.get('TRIP#t1|META').activeIncidentId).toBeNull();
});

test('close stores an owner summary on the incident (template when Bedrock is unavailable)', async () => {
  const d = deps({ summaryLlm: async () => { throw new Error('Operation not allowed'); } });
  const { incidentId } = await steps({ step: 'create', ...base } as any, d);
  await steps({ step: 'close', ...base, incidentId } as any, d);
  expect(d.items.get(`TRIP#t1|INC#${incidentId}`)).toMatchObject({ summaryBy: 'template', summary: expect.stringContaining('Sukhwinder') });
});

test('replay trip: timeline is stamped with the night clock, not the wall clock', async () => {
  const d = deps(); // wall clock 2026-12-19T00:00:00Z
  d.items.set('TRIP#t1|META', { ...d.items.get('TRIP#t1|META'), mode: 'replay', replayStart: '2026-01-08T17:15:00Z', replayStartedAt: '2026-12-18T23:59:00Z', speed: 30 });
  const { incidentId } = await steps({ step: 'create', ...base } as any, d);
  await steps({ step: 'askOwner', ...base, incidentId, token: 'owner-tok' } as any, d);
  await approve('t1', incidentId, d);
  const tl = d.items.get(`TRIP#t1|INC#${incidentId}`).timeline;
  expect(tl.map((e: any) => e.at)).toEqual(tl.map(() => '2026-01-08T17:45:00.000Z')); // 60 s real x 30 = 30 min of night
});
test('live trip: timeline keeps the wall clock', async () => {
  const d = deps();
  const { incidentId } = await steps({ step: 'create', ...base } as any, d);
  expect(d.items.get(`TRIP#t1|INC#${incidentId}`).timeline[0].at).toBe('2026-12-19T00:00:00.000Z');
});

test('official-only hazard: driver hears the IMD band and label, owner gets "under 200", never "?"', async () => {
  const d = deps();
  const off = { ...base, hazard: { ...base.hazard, fused: { category: 'DENSE', source: 'OFFICIAL', tags: ['OFFICIAL'] } } };
  const { incidentId } = await steps({ step: 'create', ...off } as any, d);
  await steps({ step: 'findStop', ...off, incidentId } as any, d);
  await steps({ step: 'alertDriver', ...off, incidentId } as any, d);
  await steps({ step: 'askOwner', ...off, incidentId, token: 'owner-tok' } as any, d);
  const calls = (d.notify as any).mock.calls.map((c: any) => c[0]);
  const driver = calls.find((c: any) => c.to === 'driver'), owner = calls.find((c: any) => c.to === 'owner');
  expect(driver.vars).toMatchObject({ vis: '200 ਮੀਟਰ ਤੋਂ ਘੱਟ', source: 'ਸਰਕਾਰੀ ਚੇਤਾਵਨੀ' }); // trip lang pa
  expect(owner.vars.vis).toBe('under 200 m');
});

test('a Tamil trip hears a Tamil source label and band, not Hindi', async () => {
  const d = deps();
  d.items.set('TRIP#t1|META', { ...d.items.get('TRIP#t1|META'), lang: 'ta' });
  const off = { ...base, hazard: { ...base.hazard, fused: { category: 'DENSE', source: 'OFFICIAL', tags: ['OFFICIAL'] } } };
  const { incidentId } = await steps({ step: 'create', ...off } as any, d);
  await steps({ step: 'findStop', ...off, incidentId } as any, d);
  await steps({ step: 'alertDriver', ...off, incidentId } as any, d);
  const driver = (d.notify as any).mock.calls.map((c: any) => c[0]).find((c: any) => c.to === 'driver');
  expect(driver.vars).toMatchObject({ vis: '200 மீட்டருக்கும் குறைவு', source: 'அரசு எச்சரிக்கை' });
});

test('ENTER at highway speed = drove past the stop: not STOPPED, owner can see it, no SendTaskSuccess', async () => {
  const d = deps({ latestPosition: async () => ({ lat: 28.7, lon: 77.2, speedKmh: 75 }) });
  const { incidentId } = await steps({ step: 'create', ...base } as any, d);
  await d.update('TRIP#t1', `INC#${incidentId}`, { state: 'AWAITING_STOP', stopToken: 'tok' });
  await onGeofenceEvent({ id: 'e3', detail: { EventType: 'ENTER', GeofenceId: incidentId, DeviceId: 't1' } }, d);
  const inc = d.items.get(`TRIP#t1|INC#${incidentId}`);
  expect(d.sfn.success).not.toHaveBeenCalled();
  expect(inc.state).toBe('AWAITING_STOP');
  expect(inc.timeline.at(-1)).toMatchObject({ event: 'PASSED_STOP' });
});
test('ENTER with unknown speed does not count as stopped', async () => {
  const d = deps({ latestPosition: async () => ({ lat: 28.7, lon: 77.2, speedKmh: null }) as any });
  const { incidentId } = await steps({ step: 'create', ...base } as any, d);
  await d.update('TRIP#t1', `INC#${incidentId}`, { state: 'AWAITING_STOP', stopToken: 'tok' });
  await onGeofenceEvent({ id: 'e4', detail: { EventType: 'ENTER', GeofenceId: incidentId, DeviceId: 't1' } }, d);
  expect(d.sfn.success).not.toHaveBeenCalled();
});

test('execution TIMED_OUT/ABORTED with no Catch: incident closed and alerts re-enabled for the trip', async () => {
  const { onExecutionEnded } = await import('../src/lib/incident.js');
  const d = deps();
  const { incidentId } = await steps({ step: 'create', ...base } as any, d);
  await d.update('TRIP#t1', 'META', { activeExecution: 't1-111' });
  await onExecutionEnded({ status: 'TIMED_OUT', name: 't1-111', input: JSON.stringify({ tripId: 't1' }) }, d);
  expect(d.items.get('TRIP#t1|META').activeIncidentId).toBeNull();
  expect(d.items.get(`TRIP#t1|INC#${incidentId}`).state).toBe('CLOSED');
  expect(d.geofence.remove).toHaveBeenCalledWith(incidentId);
});
test('execution SUCCEEDED, or nothing active: no-op', async () => {
  const { onExecutionEnded } = await import('../src/lib/incident.js');
  const d = deps();
  expect(await onExecutionEnded({ status: 'SUCCEEDED', input: JSON.stringify({ tripId: 't1' }) }, d)).toMatchObject({ ignored: true });
  expect(await onExecutionEnded({ status: 'ABORTED', input: JSON.stringify({ tripId: 't1' }) }, d)).toMatchObject({ ignored: true });
});

test('an ended execution that is not the trip\'s current one never aborts the new incident', async () => {
  const { onExecutionEnded } = await import('../src/lib/incident.js');
  const d = deps();
  const { incidentId } = await steps({ step: 'create', ...base } as any, d);
  await d.update('TRIP#t1', 'META', { activeExecution: 't1-222' });
  expect(await onExecutionEnded({ status: 'TIMED_OUT', name: 't1-111', input: JSON.stringify({ tripId: 't1' }) }, d)).toMatchObject({ ignored: true });
  expect(d.items.get('TRIP#t1|META').activeIncidentId).toBe(incidentId);
});
test('FAILED for the current execution also cleans up (covers an abort path that itself failed)', async () => {
  const { onExecutionEnded } = await import('../src/lib/incident.js');
  const d = deps();
  await steps({ step: 'create', ...base } as any, d);
  await d.update('TRIP#t1', 'META', { activeExecution: 't1-333' });
  await onExecutionEnded({ status: 'FAILED', name: 't1-333', input: JSON.stringify({ tripId: 't1' }) }, d);
  expect(d.items.get('TRIP#t1|META').activeIncidentId).toBeNull();
});
test('trip started before activeExecution existed: a timeout still re-enables alerts', async () => {
  const { onExecutionEnded } = await import('../src/lib/incident.js');
  const d = deps();
  await steps({ step: 'create', ...base } as any, d);
  await onExecutionEnded({ status: 'TIMED_OUT', name: 't1-old', input: JSON.stringify({ tripId: 't1' }) }, d);
  expect(d.items.get('TRIP#t1|META').activeIncidentId).toBeNull();
});
