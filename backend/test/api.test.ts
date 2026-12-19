import { test, expect, vi } from 'vitest';
import { route, type ApiDeps } from '../src/handlers/api.js';

function fake(over: Partial<ApiDeps> = {}) {
  const items = new Map<string, any>();
  const positions: any[] = [];
  let clock = Date.parse('2026-12-19T00:00:00Z');
  const d: ApiDeps & { items: Map<string, any>; positions: any[]; tick: (s: number) => void } = {
    items, positions, tick: (sec: number) => { clock += sec * 1000; },
    ownerKey: async () => 'owner-secret',
    now: () => new Date(clock),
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

test('position updates the AWS tracker; 3 min stopped (server clock) with a pending stop token -> exactly one SendTaskSuccess', async () => {
  const { d, id, token } = await created();
  await d.db.update(`TRIP#${id}`, 'META', { activeIncidentId: 'i1' });
  await d.db.putItem({ pk: `TRIP#${id}`, sk: 'INC#i1', state: 'AWAITING_STOP', stopToken: 'tok-stop', timeline: [] });
  const post = (speedKmh: number) => route(req('POST', `/trips/${id}/position`, { lat: 28.7, lon: 77.2, speedKmh }, {}, { t: token }), d);
  await post(0); d.tick(100);
  await post(1);
  expect(d.sfn.success).not.toHaveBeenCalled();
  d.tick(100); await post(0);
  d.tick(20); await post(0);
  expect(d.sfn.success).toHaveBeenCalledTimes(1);
  expect(d.tracker.update).toHaveBeenCalledTimes(4);
});

test('a client-supplied timestamp cannot fake a long stop', async () => {
  const { d, id, token } = await created();
  await d.db.update(`TRIP#${id}`, 'META', { activeIncidentId: 'i1' });
  await d.db.putItem({ pk: `TRIP#${id}`, sk: 'INC#i1', state: 'AWAITING_STOP', stopToken: 'tok-stop', timeline: [] });
  await route(req('POST', `/trips/${id}/position`, { lat: 28.7, lon: 77.2, speedKmh: 0, at: '2020-01-01T00:00:00Z' }, {}, { t: token }), d);
  await route(req('POST', `/trips/${id}/position`, { lat: 28.7, lon: 77.2, speedKmh: 0, at: '2030-01-01T00:00:00Z' }, {}, { t: token }), d);
  expect(d.sfn.success).not.toHaveBeenCalled();
});

test('invalid speed is rejected', async () => {
  const { d, id, token } = await created();
  for (const speedKmh of [-5, 'fast', 1e6]) expect((await route(req('POST', `/trips/${id}/position`, { lat: 28.7, lon: 77.2, speedKmh }, {}, { t: token }), d)).statusCode).toBe(400);
});

test('push subscription: only https endpoints on known push services, stored as {endpoint, keys}', async () => {
  const { d, id, token } = await created();
  const bad = await route(req('POST', `/trips/${id}/push`, { endpoint: 'http://169.254.169.254/latest', keys: { p256dh: 'x', auth: 'y' } }, {}, { t: token }), d);
  expect(bad.statusCode).toBe(400);
  const good = await route(req('POST', `/trips/${id}/push`, { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'BPk_x-1', auth: 'aZ_9' }, evil: 1 }, {}, { t: token }), d);
  expect(good.statusCode).toBe(200);
  expect(d.items.get(`TRIP#${id}|META`).pushSubs).toEqual([{ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'BPk_x-1', auth: 'aZ_9' } }]);
});

test('ended trip: the driver can still see it is finished, but can no longer write anything', async () => {
  const { d, id, token } = await created();
  await d.db.update(`TRIP#${id}`, 'META', { status: 'ENDED' });
  const r = await route(req('GET', `/trips/${id}`, undefined, {}, { t: token }), d);
  expect(r.statusCode).toBe(200);
  expect(JSON.parse(r.body!).trip.status).toBe('ENDED');
  expect((await route(req('POST', `/trips/${id}/position`, { lat: 28.7, lon: 77.2, speedKmh: 0 }, {}, { t: token }), d)).statusCode).toBe(403);
  expect((await route(req('POST', `/trips/${id}/stopped`, {}, {}, { t: token }), d)).statusCode).toBe(403);
  expect((await route(req('GET', `/trips/${id}`, undefined, {}, { t: 'wrong' }), d)).statusCode).toBe(403);
});
test('driver can change the trip language to any of the 10, nothing else', async () => {
  const { d, id, token } = await created();
  expect((await route(req('POST', `/trips/${id}/lang`, { lang: 'ta' }, {}, { t: token }), d)).statusCode).toBe(200);
  expect(d.items.get(`TRIP#${id}|META`).lang).toBe('ta');
  expect((await route(req('POST', `/trips/${id}/lang`, { lang: 'xx' }, {}, { t: token }), d)).statusCode).toBe(400);
  expect((await route(req('POST', `/trips/${id}/lang`, { lang: 'hi' }), d)).statusCode).toBe(403);
});

test('moving truck never triggers a stop', async () => {
  const { d, id, token } = await created();
  await d.db.update(`TRIP#${id}`, 'META', { activeIncidentId: 'i1' });
  await d.db.putItem({ pk: `TRIP#${id}`, sk: 'INC#i1', state: 'AWAITING_STOP', stopToken: 'tok-stop', timeline: [] });
  for (let i = 0; i < 3; i++) { await route(req('POST', `/trips/${id}/position`, { lat: 28.7, lon: 77.2, speedKmh: 40 }, {}, { t: token }), d); d.tick(120); }
  expect(d.sfn.success).not.toHaveBeenCalled();
});

test('unknown route -> 404', async () => expect((await route(req('GET', '/nope'), fake())).statusCode).toBe(404));

test('GET /audio/{sha1}.mp3 -> 302 to a fresh signed S3 URL; bad names -> 404', async () => {
  const d = fake({ presignAudio: async (k: string) => `https://s3.example/${k}?sig=1` });
  const h = 'a'.repeat(40);
  const r = await route(req('GET', `/audio/${h}.mp3`), d);
  expect(r.statusCode).toBe(302);
  expect(r.headers?.location).toBe(`https://s3.example/audio/${h}.mp3?sig=1`);
  expect((await route(req('GET', '/audio/../../secret.mp3'), d)).statusCode).toBe(404);
});

test('POST /trips/{id}/stopped: refused while moving, accepted once the truck is still', async () => {
  const { d, id, token } = await created();
  await d.db.update(`TRIP#${id}`, 'META', { activeIncidentId: 'i1' });
  await d.db.putItem({ pk: `TRIP#${id}`, sk: 'INC#i1', state: 'AWAITING_STOP', stopToken: 'tok-stop', timeline: [] });
  await route(req('POST', `/trips/${id}/position`, { lat: 28.7, lon: 77.2, speedKmh: 30 }, {}, { t: token }), d);
  expect((await route(req('POST', `/trips/${id}/stopped`, {}, {}, { t: token }), d)).statusCode).toBe(409);
  d.tick(5); await route(req('POST', `/trips/${id}/position`, { lat: 28.7, lon: 77.2, speedKmh: 0 }, {}, { t: token }), d);
  expect((await route(req('POST', `/trips/${id}/stopped`, {}, {}, { t: token }), d)).statusCode).toBe(200);
  expect(d.sfn.success).toHaveBeenCalledWith('tok-stop', expect.objectContaining({ how: 'button' }));
  expect(d.items.get(`TRIP#${id}|INC#i1`).state).toBe('STOPPED');
});

test('POST /trips mode=replay uses the recorded night route (no from/to needed)', async () => {
  const d = fake({ nightRoute: async () => ({ line: [[77.2, 28.6], [77.2, 29.05]], minutes: 60, from: { lat: 28.6, lon: 77.2, label: 'Delhi' }, to: { lat: 29.05, lon: 77.2, label: 'X' } }) });
  const r = await route(req('POST', '/trips', { driverName: 'S', lang: 'hi', mode: 'replay' }, { 'x-owner-key': 'owner-secret' }), d);
  expect(r.statusCode).toBe(201);
  const b = JSON.parse(r.body!);
  expect(d.items.get(`TRIP#${b.tripId}|META`)).toMatchObject({ mode: 'replay', from: { label: 'Delhi' } });
});

test('CORS preflight (OPTIONS) is always 204, even on owner-only paths', async () => {
  expect((await route(req('OPTIONS', '/trips'), fake())).statusCode).toBe(204);
  expect((await route(req('OPTIONS', '/incidents/x/approve'), fake())).statusCode).toBe(204);
});

test('a valid Cognito owner token works in place of the owner key; a bad one is 401', async () => {
  const d = fake({ verifyOwnerToken: async t => (t === 'good.jwt' ? 'user-a' : undefined) });
  expect((await route(req('GET', '/trips', undefined, { authorization: 'Bearer good.jwt' }), d)).statusCode).toBe(200);
  expect((await route(req('GET', '/trips', undefined, { authorization: 'Bearer forged.jwt' }), d)).statusCode).toBe(401);
  expect((await route(req('GET', '/trips', undefined, { authorization: 'good.jwt' }), d)).statusCode).toBe(401); // no Bearer scheme
});
test('verifier throwing (expired / wrong pool) is 401, not 500', async () => {
  const d = fake({ verifyOwnerToken: async () => { throw new Error('Token expired'); } });
  expect((await route(req('GET', '/trips', undefined, { authorization: 'Bearer x' }), d)).statusCode).toBe(401);
});

test('GET /trips/{id}/listen: driver gets a short-lived Transcribe URL; others 403', async () => {
  const { d, id, token } = await created();
  d.presignTranscribe = vi.fn(async (lang: string) => `wss://transcribestreaming.example/?language-code=${lang}`);
  expect((await route(req('GET', `/trips/${id}/listen`, undefined, {}, { t: 'nope' }), d)).statusCode).toBe(403);
  const r = await route(req('GET', `/trips/${id}/listen`, undefined, {}, { t: token }), d);
  expect(r.statusCode).toBe(200);
  expect(JSON.parse(r.body!).url).toContain('language-code=hi-IN');
});

test('POST stopped with how=voice is recorded as a voice acknowledgement', async () => {
  const { d, id, token } = await created();
  await d.db.update(`TRIP#${id}`, 'META', { activeIncidentId: 'i1' });
  await d.db.putItem({ pk: `TRIP#${id}`, sk: 'INC#i1', state: 'AWAITING_STOP', stopToken: 'tok-stop', timeline: [] });
  await route(req('POST', `/trips/${id}/position`, { lat: 28.7, lon: 77.2, speedKmh: 0 }, {}, { t: token }), d);
  expect((await route(req('POST', `/trips/${id}/stopped`, { how: 'voice' }, {}, { t: token }), d)).statusCode).toBe(200);
  expect(d.items.get(`TRIP#${id}|INC#i1`)).toMatchObject({ stoppedHow: 'voice' });
  expect(d.sfn.success).toHaveBeenCalledWith('tok-stop', expect.objectContaining({ how: 'voice' }));
});

test('GET /trips/{id} gives authorized viewers the realtime channel, derived from the token hash', async () => {
  const { d, id, token } = await created();
  const b = JSON.parse((await route(req('GET', `/trips/${id}`, undefined, {}, { t: token }), d)).body!);
  expect(b.channel).toMatch(/^[a-f0-9]{32}$/);
  expect(b.channel).not.toContain(id);
});

test('no GPS speed from the phone: speed is derived from distance, a moving truck is never marked stopped', async () => {
  const { d, id, token } = await created();
  await d.db.update(`TRIP#${id}`, 'META', { activeIncidentId: 'i1' });
  await d.db.putItem({ pk: `TRIP#${id}`, sk: 'INC#i1', state: 'AWAITING_STOP', stopToken: 'tok-stop', timeline: [] });
  const post = (lat: number) => route(req('POST', `/trips/${id}/position`, { lat, lon: 77.2, speedKmh: null }, {}, { t: token }), d);
  let lat = 28.7;
  for (let k = 0; k < 16; k++) { await post(lat); d.tick(15); lat += 0.0027; } // ~300 m per 15 s = ~72 km/h, 4 min
  expect(d.sfn.success).not.toHaveBeenCalled();
  expect(d.positions.at(-1).speedKmh).toBeGreaterThan(50);
});
test('first position with no speed and no history is unknown, not 0', async () => {
  const { d, id, token } = await created();
  await route(req('POST', `/trips/${id}/position`, { lat: 28.7, lon: 77.2 }, {}, { t: token }), d);
  expect(d.positions.at(-1).speedKmh).toBeNull();
});
test('no GPS speed but parked in one place for 3+ min still counts as stopped', async () => {
  const { d, id, token } = await created();
  await d.db.update(`TRIP#${id}`, 'META', { activeIncidentId: 'i1' });
  await d.db.putItem({ pk: `TRIP#${id}`, sk: 'INC#i1', state: 'AWAITING_STOP', stopToken: 'tok-stop', timeline: [] });
  for (let k = 0; k < 15; k++) { await route(req('POST', `/trips/${id}/position`, { lat: 28.7, lon: 77.2 }, {}, { t: token }), d); d.tick(15); }
  expect(d.sfn.success).toHaveBeenCalledTimes(1);
});

test('self sign-up is safe: each Cognito owner sees and controls only their own trips; the owner key sees all', async () => {
  const d = fake({ verifyOwnerToken: async t => ({ 'jwt-a': 'user-a', 'jwt-b': 'user-b' } as Record<string, string>)[t] });
  const as = (who: string) => ({ authorization: `Bearer jwt-${who}` });
  const created = JSON.parse((await route(req('POST', '/trips', tripBody, as('a')), d)).body!);
  const id = created.tripId;
  const list = async (h: Record<string, string>) => JSON.parse((await route(req('GET', '/trips', undefined, h), d)).body!).map((t: any) => t.tripId);
  expect(await list(as('a'))).toContain(id);
  expect(await list(as('b'))).not.toContain(id);
  expect(await list({ 'x-owner-key': 'owner-secret' })).toContain(id);
  expect((await route(req('GET', `/trips/${id}`, undefined, as('b')), d)).statusCode).toBe(403);
  expect((await route(req('POST', `/trips/${id}/replay`, {}, as('b')), d)).statusCode).toBe(403);
  expect((await route(req('GET', `/trips/${id}`, undefined, as('a')), d)).statusCode).toBe(200);
  d.onApprove = vi.fn(async () => ({ statusCode: 200, body: '{}' })) as any;
  expect((await route(req('POST', '/incidents/i1/approve', {}, as('b'), { trip: id }), d)).statusCode).toBe(403);
  expect(d.onApprove).not.toHaveBeenCalled();
  expect((await route(req('POST', '/incidents/i1/approve', {}, as('a'), { trip: id }), d)).statusCode).toBe(200);
});

test('sign-up abuse limits: a Cognito owner gets at most 3 active trips and one running replay; the owner key is uncapped', async () => {
  const d = fake({ verifyOwnerToken: async () => 'user-a' });
  d.onReplay = vi.fn(async () => ({ ok: true }));
  const a = { authorization: 'Bearer jwt-a' };
  const mk = async (h: Record<string, string>) => route(req('POST', '/trips', tripBody, h), d);
  for (let k = 0; k < 3; k++) expect((await mk(a)).statusCode).toBe(201);
  const fourth = await mk(a);
  expect(fourth.statusCode).toBe(429);
  expect(JSON.parse(fourth.body!).error).toMatch(/3 active trips/);
  expect((await mk({ 'x-owner-key': 'owner-secret' })).statusCode).toBe(201);
  const ids = [...d.items.values()].filter(i => i.sk === 'META' && i.ownerId === 'user-a').map(i => i.tripId);
  expect((await route(req('POST', `/trips/${ids[0]}/replay`, {}, a), d)).statusCode).toBe(202);
  await d.db.update(`TRIP#${ids[0]}`, 'META', { mode: 'replay', replayRun: 'r1', replayStartedAt: d.now().toISOString() });
  expect((await route(req('POST', `/trips/${ids[1]}/replay`, {}, a), d)).statusCode).toBe(429);
});

test('owner can end their own trip (frees a slot, driver link stops working); others cannot', async () => {
  const d = fake({ verifyOwnerToken: async t => ({ 'jwt-a': 'user-a', 'jwt-b': 'user-b' } as Record<string, string>)[t] });
  d.db.endTrip = vi.fn(async (id: string) => { await d.db.update(`TRIP#${id}`, 'META', { status: 'ENDED' }); });
  const { tripId } = JSON.parse((await route(req('POST', '/trips', tripBody, { authorization: 'Bearer jwt-a' }), d)).body!);
  expect((await route(req('POST', `/trips/${tripId}/end`, {}, { authorization: 'Bearer jwt-b' }), d)).statusCode).toBe(403);
  expect((await route(req('POST', `/trips/${tripId}/end`, {}, { authorization: 'Bearer jwt-a' }), d)).statusCode).toBe(200);
  expect(d.db.endTrip).toHaveBeenCalledWith(tripId, 'owner');
});

test('an ended (or finished) trip cannot be replayed back to life; a running replay blocks another regardless of time', async () => {
  const d = fake({ verifyOwnerToken: async () => 'user-a' });
  d.onReplay = vi.fn(async () => ({ ok: true }));
  d.db.endTrip = vi.fn(async (id: string) => { await d.db.update(`TRIP#${id}`, 'META', { status: 'ENDED' }); });
  const a = { authorization: 'Bearer jwt-a' };
  const id1 = JSON.parse((await route(req('POST', '/trips', tripBody, a), d)).body!).tripId;
  await route(req('POST', `/trips/${id1}/end`, {}, a), d);
  expect((await route(req('POST', `/trips/${id1}/replay`, {}, a), d)).statusCode).toBe(409);
  const id2 = JSON.parse((await route(req('POST', '/trips', tripBody, a), d)).body!).tripId;
  const id3 = JSON.parse((await route(req('POST', '/trips', tripBody, a), d)).body!).tripId;
  await d.db.update(`TRIP#${id2}`, 'META', { mode: 'replay', replayRun: 'r1', replayStartedAt: '2026-01-01T00:00:00Z' }); // old timestamp, still running
  expect((await route(req('POST', `/trips/${id3}/replay`, {}, a), d)).statusCode).toBe(429);
});
