import { test, expect, vi } from 'vitest';
import { route, type ApiDeps } from '../src/handlers/api.js';

function fake(over: Partial<ApiDeps> = {}) {
  const items = new Map<string, any>();
  const positions: any[] = [];
  const d: ApiDeps & { items: Map<string, any>; positions: any[] } = {
    items, positions,
    ownerKey: async () => 'owner-secret',
    now: () => new Date('2026-12-19T00:00:00Z'),
    webUrl: 'https://web.example',
    calcRoute: async () => ({ line: [[77.2, 28.6], [77.2, 29.05]], minutes: 60 }),
    db: {
      putItem: async (it: any) => { items.set(`${it.pk}|${it.sk}`, it); },
      getItem: async (pk: string, sk: string) => items.get(`${pk}|${sk}`),
      update: async (pk: string, sk: string, set: any) => { items.set(`${pk}|${sk}`, { ...items.get(`${pk}|${sk}`), ...set }); },
      listActiveTrips: async () => [...items.values()].filter(i => i.sk === 'META'),
      recentScans: async () => [], recentAlerts: async () => [],
      recentPositions: async (_id: string, n: number) => positions.slice(-n).reverse(),
      putPosition: async (_id: string, p: any) => { positions.push(p); },
    },
    tracker: { update: vi.fn(async () => {}) },
    sfn: { success: vi.fn(async () => {}) },
    ...over,
  } as any;
  return d;
}
const req = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}, qs: Record<string, string> = {}) =>
  ({ method, path, body: body ? JSON.stringify(body) : undefined, headers, query: qs });
const tripBody = { driverName: 'Sukhwinder', ownerName: 'Ramesh', lang: 'pa', from: { lat: 28.6, lon: 77.2, label: 'Delhi' }, to: { lat: 29.05, lon: 77.2, label: 'Sonipat' }, mode: 'live' };

test('POST /trips without owner key -> 401', async () => expect((await route(req('POST', '/trips', tripBody), fake())).statusCode).toBe(401));

test('POST /trips -> 201, driver link, only a token hash is stored', async () => {
  const d = fake();
  const r = await route(req('POST', '/trips', tripBody, { 'x-owner-key': 'owner-secret' }), d);
  expect(r.statusCode).toBe(201);
  const b = JSON.parse(r.body!);
  expect(b.driverUrl).toMatch(/^https:\/\/web\.example\/drive\/[\w-]+\/[A-Za-z0-9_-]{32,}$/);
  const meta = d.items.get(`TRIP#${b.tripId}|META`);
  expect(meta.tokenHash).toMatch(/^[a-f0-9]{64}$/);
  expect(JSON.stringify(meta)).not.toContain(b.driverUrl.split('/').pop());
  expect(d.items.get(`TRIP#${b.tripId}|ROUTE`).segs.length).toBe(11);
  expect(meta.timers).toEqual({ ownerTimeoutSec: 180, stopTimeoutSec: 1800, stopDwellSec: 180, recoveryWaitSec: 600 });
});

async function created() {
  const d = fake();
  const b = JSON.parse((await route(req('POST', '/trips', tripBody, { 'x-owner-key': 'owner-secret' }), d)).body!);
  const token = b.driverUrl.split('/').pop();
  return { d, id: b.tripId as string, token: token as string };
}

test('GET /trips/{id}: wrong driver token -> 403, right token -> 200 without secrets', async () => {
  const { d, id, token } = await created();
  expect((await route(req('GET', `/trips/${id}`, undefined, {}, { t: 'nope' }), d)).statusCode).toBe(403);
  const ok = await route(req('GET', `/trips/${id}`, undefined, {}, { t: token }), d);
  expect(ok.statusCode).toBe(200);
  expect(ok.body).not.toContain('tokenHash');
});

test('position updates the AWS tracker; 3 min stopped with a pending stop token -> exactly one SendTaskSuccess', async () => {
  const { d, id, token } = await created();
  await d.db.update(`TRIP#${id}`, 'META', { activeIncidentId: 'i1' });
  await d.db.putItem({ pk: `TRIP#${id}`, sk: 'INC#i1', state: 'AWAITING_STOP', stopToken: 'tok-stop', timeline: [] });
  const post = (at: string, speedKmh: number) => route(req('POST', `/trips/${id}/position`, { lat: 28.7, lon: 77.2, speedKmh, at }, {}, { t: token }), d);
  await post('2026-12-19T00:00:00Z', 0);
  await post('2026-12-19T00:01:40Z', 1);
  expect(d.sfn.success).not.toHaveBeenCalled();
  await post('2026-12-19T00:03:20Z', 0);
  await post('2026-12-19T00:03:40Z', 0);
  expect(d.sfn.success).toHaveBeenCalledTimes(1);
  expect(d.tracker.update).toHaveBeenCalledTimes(4);
});

test('moving truck never triggers a stop', async () => {
  const { d, id, token } = await created();
  await d.db.update(`TRIP#${id}`, 'META', { activeIncidentId: 'i1' });
  await d.db.putItem({ pk: `TRIP#${id}`, sk: 'INC#i1', state: 'AWAITING_STOP', stopToken: 'tok-stop', timeline: [] });
  for (const at of ['00:00:00', '00:02:00', '00:04:00']) await route(req('POST', `/trips/${id}/position`, { lat: 28.7, lon: 77.2, speedKmh: 40, at: `2026-12-19T${at}Z` }, {}, { t: token }), d);
  expect(d.sfn.success).not.toHaveBeenCalled();
});

test('unknown route -> 404', async () => expect((await route(req('GET', '/nope'), fake())).statusCode).toBe(404));
