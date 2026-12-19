import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { rtChannel } from '../lib/channel.js';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { asLang, haversineKm, segmentRoute, type Segment } from '@kohra/core';

export const LIVE_TIMERS = { ownerTimeoutSec: 180, stopTimeoutSec: 1800, stopDwellSec: 180, recoveryWaitSec: 600 };
export const REPLAY_TIMERS = { ownerTimeoutSec: 30, stopTimeoutSec: 120, stopDwellSec: 10, recoveryWaitSec: 20 };
const STOP_KMH = 3;

export interface Req { method: string; path: string; body?: string; headers: Record<string, string | undefined>; query: Record<string, string | undefined> }
type Res = { statusCode: number; headers?: Record<string, string>; body?: string };
type LatLon = { lat: number; lon: number; label?: string };

export interface ApiDeps {
  ownerKey: () => Promise<string>;
  /** Cognito owner sign-in: the user's `sub` for a valid ID token from the fleet user pool, else undefined. */
  verifyOwnerToken?: (jwt: string) => Promise<string | undefined>;
  now: () => Date;
  webUrl: string;
  calcRoute: (from: LatLon, to: LatLon) => Promise<{ line: [number, number][]; minutes: number }>;
  /** Replay trips drive the recorded night's own route. */
  nightRoute?: () => Promise<{ line: [number, number][]; minutes: number; from: LatLon; to: LatLon }>;
  db: {
    putItem: (it: Record<string, unknown>) => Promise<unknown>;
    getItem: (pk: string, sk: string) => Promise<any>;
    update: (pk: string, sk: string, set: Record<string, unknown>) => Promise<unknown>;
    listActiveTrips: () => Promise<any[]>;
    recentScans: (id: string, n?: number) => Promise<Segment[][]>;
    recentAlerts: (id: string, n?: number) => Promise<any[]>;
    recentPositions: (id: string, n: number) => Promise<any[]>;
    putPosition: (id: string, p: { lat: number; lon: number; speedKmh: number | null; at: string }) => Promise<unknown>;
    endTrip?: (id: string, why: string) => Promise<unknown>;
  };
  tracker: { update: (deviceId: string, p: { lat: number; lon: number; at: string }) => Promise<unknown> };
  sfn: { success: (token: string, output: unknown) => Promise<unknown> };
  /** Optional hooks wired by later tasks. */
  onApprove?: (tripId: string, incidentId: string) => Promise<Res>;
  onReplay?: (tripId: string) => Promise<unknown>;
  presignAudio?: (key: string) => Promise<string>;
  /** Presigned Transcribe streaming WebSocket URL (driver says "ruk gaya" instead of tapping). */
  presignTranscribe?: (lang: string) => Promise<string>;
}

export const json = (statusCode: number, body: unknown): Res => ({ statusCode, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const sha = (s: string) => createHash('sha256').update(s).digest();
const same = (a: string, b: string) => timingSafeEqual(sha(a), sha(b));

/** Who is calling as an owner: a Cognito user (sees only their own trips) or the owner-key admin (sees all). */
type Owner = { id: string; admin: boolean };
async function ownerOf(r: Req, d: ApiDeps): Promise<Owner | undefined> {
  const bearer = /^Bearer (\S+)$/.exec(r.headers['authorization'] ?? '')?.[1];
  if (bearer) { const sub = d.verifyOwnerToken && await d.verifyOwnerToken(bearer).catch(() => undefined); return sub ? { id: sub, admin: false } : undefined; }
  const k = r.headers['x-owner-key']; return k && same(k, await d.ownerKey()) ? { id: 'admin', admin: true } : undefined;
}
// ponytail: caps are read-then-write, so a burst of parallel requests can exceed them by one or two (stage throttle bounds it); a per-owner conditional counter if that matters.
const MAX_ACTIVE_TRIPS = 3;
const owns = (o: Owner | undefined, trip: any) => !!o && (o.admin || trip?.ownerId === o.id);
const isDriver = (r: Req, trip: any) => !!r.query.t && !!trip.tokenHash && same(sha(r.query.t).toString('hex'), trip.tokenHash);
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/, /^web\.push\.apple\.com$/];
const B64URL = /^[A-Za-z0-9_-]{1,200}$/;
function cleanSub(b: any): { endpoint: string; keys: { p256dh: string; auth: string } } | undefined {
  try {
    const u = new URL(String(b?.endpoint));
    if (u.protocol !== 'https:' || !PUSH_HOSTS.some(h => h.test(u.hostname))) return undefined;
    if (!B64URL.test(b?.keys?.p256dh) || !B64URL.test(b?.keys?.auth)) return undefined;
    return { endpoint: u.toString(), keys: { p256dh: b.keys.p256dh, auth: b.keys.auth } };
  } catch { return undefined; }
}
const publicTrip = ({ tokenHash, pushSubs, ownerPushSubs, pk, sk, gsi1pk, gsi1sk, ...t }: any) => t;

export async function route(r: Req, d: ApiDeps): Promise<Res> {
  const p = r.path.replace(/\/+$/, '').split('/').filter(Boolean);
  const body = () => (r.body ? JSON.parse(r.body) : {});
  const m = r.method.toUpperCase();

  if (m === 'OPTIONS') return { statusCode: 204 }; // CORS preflight: API Gateway adds the CORS headers
  if (m === 'GET' && p[0] === 'health') return json(200, { ok: true });
  if (m === 'GET' && p[0] === 'audio' && p.length === 2 && /^[a-f0-9]{40}\.mp3$/.test(p[1]) && d.presignAudio)
    return { statusCode: 302, headers: { location: await d.presignAudio(`audio/${p[1]}`), 'cache-control': 'no-store' } };

  if (p[0] === 'trips' && p.length === 1) {
    const o = await ownerOf(r, d);
    if (!o) return json(401, { error: 'sign in required' });
    if (m === 'GET') return json(200, (await d.db.listActiveTrips()).filter(t => owns(o, t)).map(publicTrip));
    if (m !== 'POST') return json(405, { error: 'method not allowed' });
    // Open sign-up on a paid account: cap what one self-registered owner can start (the owner key is the uncapped admin path).
    if (!o.admin && (await d.db.listActiveTrips()).filter(t => t.ownerId === o.id && t.status === 'ACTIVE').length >= MAX_ACTIVE_TRIPS)
      return json(429, { error: `You can have ${MAX_ACTIVE_TRIPS} active trips at a time. End one first.` });
    const b = body();
    const mode = b.mode === 'replay' && d.nightRoute ? 'replay' : 'live';
    const night = mode === 'replay' ? await d.nightRoute!() : undefined;
    if (night) { b.from = night.from; b.to = night.to; }
    if (!b.from || !b.to || !b.driverName || !b.lang) return json(400, { error: 'from, to, driverName, lang required' });
    if (asLang(b.lang) !== b.lang) return json(400, { error: 'unsupported language' });
    const { line, minutes } = night ?? await d.calcRoute(b.from, b.to);
    const segs = segmentRoute(line, minutes);
    const tripId = randomUUID().slice(0, 8), token = randomBytes(24).toString('base64url');
    await d.db.putItem({ pk: `TRIP#${tripId}`, sk: 'ROUTE', line, minutes, segs });
    await d.db.putItem({ pk: `TRIP#${tripId}`, sk: 'META', gsi1pk: 'TRIP#ACTIVE', gsi1sk: d.now().toISOString(), tripId, ownerId: o.id, status: 'ACTIVE', mode,
      driverName: b.driverName, ownerName: b.ownerName ?? 'Malik', lang: b.lang, from: b.from, to: b.to, departAt: b.departAt ?? d.now().toISOString(),
      routeMinutes: minutes, routeKm: Math.round(segs.at(-1)!.km), timers: mode === 'replay' ? REPLAY_TIMERS : LIVE_TIMERS,
      tokenHash: sha(token).toString('hex'), createdAt: d.now().toISOString() });
    return json(201, { tripId, driverUrl: `${d.webUrl}/drive/${tripId}/${token}`, routeKm: Math.round(segs.at(-1)!.km), minutes });
  }

  if (p[0] === 'trips' && p[1]) {
    const id = p[1], pk = `TRIP#${id}`;
    const trip = await d.db.getItem(pk, 'META');
    if (!trip) return json(404, { error: 'trip not found' });
    // A finished trip stays readable by its driver ("trip finished"); every driver write needs a live trip.
    const read = m === 'GET' && p.length === 2;
    const owner = owns(await ownerOf(r, d), trip), driver = isDriver(r, trip) && (read || trip.status === 'ACTIVE');
    if (!owner && !driver) return json(403, { error: 'forbidden' });

    if (m === 'GET' && p.length === 2) {
      const [routeItem, scans, alerts, pos] = await Promise.all([d.db.getItem(pk, 'ROUTE'), d.db.recentScans(id, 1), d.db.recentAlerts(id, 10), d.db.recentPositions(id, 1)]);
      const latest = scans.at(-1) ?? [];
      const segments = (routeItem?.segs ?? []).map((s: Segment) => ({ ...s, fused: latest.find(x => x.idx === s.idx)?.fused }));
      const incident = trip.activeIncidentId ? await d.db.getItem(pk, `INC#${trip.activeIncidentId}`) : trip.lastIncidentId ? await d.db.getItem(pk, `INC#${trip.lastIncidentId}`) : undefined;
      const { stopToken, ownerToken, ...inc } = incident ?? {};
      return json(200, { trip: publicTrip(trip), channel: rtChannel(trip.tokenHash), segments, line: owner ? routeItem?.line : undefined, incident: incident ? inc : undefined, alerts: alerts.map(({ pk, sk, ttl, ...a }: any) => a), position: pos[0] && (({ pk, sk, ttl, ...q }: any) => q)(pos[0]) });
    }

    if (m === 'POST' && p[2] === 'position') {
      const b = body();
      if (typeof b.lat !== 'number' || typeof b.lon !== 'number' || Math.abs(b.lat) > 90 || Math.abs(b.lon) > 180) return json(400, { error: 'lat, lon required' });
      const given = b.speedKmh == null ? null : Number(b.speedKmh);
      if (given !== null && (!Number.isFinite(given) || given < 0 || given > 200)) return json(400, { error: 'speedKmh must be 0-200' });
      // Server time only: a safety decision (driver has stopped) must not trust the phone's clock.
      const now = d.now().toISOString();
      // Many phones report no speed: derive it from the last fix (<= 5 min old). Unknown stays null and never counts as stopped.
      let speed = given;
      if (speed === null) {
        const [prev] = await d.db.recentPositions(id, 1), dt = prev ? (Date.parse(now) - Date.parse(prev.at)) / 3600e3 : 0;
        if (prev && dt > 0 && dt <= 5 / 60) speed = Math.min(200, haversineKm(prev, b) / dt);
      }
      const pos = { lat: b.lat, lon: b.lon, speedKmh: speed, at: now };
      await Promise.all([d.tracker.update(id, pos), d.db.putPosition(id, pos)]);
      const stopped = await detectStop(id, trip, pos, d);
      return json(200, { ok: true, stopped });
    }

    if (m === 'POST' && p[2] === 'push') {
      const sub = cleanSub(body()); if (!sub) return json(400, { error: 'invalid push subscription' });
      const field = owner && !driver ? 'ownerPushSubs' : 'pushSubs';
      const subs = [...(trip[field] ?? []).filter((s: any) => s.endpoint !== sub.endpoint), sub].slice(-3);
      await d.db.update(pk, 'META', { [field]: subs });
      return json(200, { ok: true });
    }

    if (m === 'GET' && p[2] === 'listen' && d.presignTranscribe) {
      if (!driver) return json(403, { error: 'driver only' });
      // ponytail: hi-IN for every driver; the stop phrases are the same in Hindustani and Punjabi speech.
      return json(200, { url: await d.presignTranscribe('hi-IN') });
    }

    if (m === 'POST' && p[2] === 'stopped') {
      if (!driver) return json(403, { error: 'driver only' });
      const how = body().how === 'voice' ? 'voice' : 'button';
      const [last] = await d.db.recentPositions(id, 1);
      const inc = trip.activeIncidentId ? await d.db.getItem(pk, `INC#${trip.activeIncidentId}`) : undefined;
      if (!last || !still(last.speedKmh)) return json(409, { error: 'truck is still moving' });
      if (!inc || inc.state !== 'AWAITING_STOP' || !inc.stopToken) return json(409, { error: 'no stop pending' });
      const now = d.now().toISOString();
      await d.db.update(pk, `INC#${trip.activeIncidentId}`, { state: 'STOPPED', stopToken: null, stoppedAt: now, stoppedHow: how,
        timeline: [...(inc.timeline ?? []), { at: now, event: 'STOPPED', how }] });
      await d.sfn.success(inc.stopToken, { stoppedAt: now, how });
      return json(200, { ok: true });
    }

    if (m === 'POST' && p[2] === 'lang') {
      if (!driver) return json(403, { error: 'driver only' });
      const lang = body().lang;
      if (asLang(lang) !== lang) return json(400, { error: 'unsupported language' });
      await d.db.update(pk, 'META', { lang });
      return json(200, { ok: true });
    }

    if (m === 'POST' && p[2] === 'end') {
      if (!owner) return json(403, { error: 'not your trip' });
      if (!d.db.endTrip) return json(501, { error: 'not available' });
      await d.db.endTrip(id, 'owner');
      return json(200, { ok: true });
    }

    if (m === 'POST' && p[2] === 'replay') {
      if (!owner) return json(403, { error: 'not your trip' });
      if (!d.onReplay) return json(501, { error: 'replay not available' });
      // Only a fresh trip can be replayed: an ended or finished one must not come back to life outside the trip cap.
      if (trip.status !== 'ACTIVE' || trip.replayRun) return json(409, { error: 'This trip already ran. Start a new replay.' });
      const o = (await ownerOf(r, d))!;
      if (!o.admin && (await d.db.listActiveTrips()).some(t => t.ownerId === o.id && t.mode === 'replay' && t.status === 'ACTIVE' && t.replayRun))
        return json(429, { error: 'One replay at a time. Wait for the current one to finish, or end it.' });
      return json(202, await d.onReplay(id));
    }
  }

  if (m === 'POST' && p[0] === 'incidents' && p[2] === 'approve' && d.onApprove) {
    const o = await ownerOf(r, d), tripId = String(r.query.trip ?? '');
    if (!o) return json(401, { error: 'sign in required' });
    if (!owns(o, await d.db.getItem(`TRIP#${tripId}`, 'META'))) return json(403, { error: 'not your trip' });
    return d.onApprove(tripId, p[1]);
  }

  return json(404, { error: 'not found' });
}

/** Stopped = every position in the last `stopDwellSec` (and at least that long a streak) is below 3 km/h. */
const still = (kmh: number | null | undefined) => kmh != null && kmh < STOP_KMH;
async function detectStop(id: string, trip: any, pos: { speedKmh: number | null; at: string }, d: ApiDeps) {
  if (!still(pos.speedKmh) || !trip.activeIncidentId) return false;
  const inc = await d.db.getItem(`TRIP#${id}`, `INC#${trip.activeIncidentId}`);
  if (!inc || inc.state !== 'AWAITING_STOP' || !inc.stopToken) return false;
  const recent = await d.db.recentPositions(id, 30); // newest first
  let streakStart = pos.at;
  for (const q of recent) { if (!still(q.speedKmh)) break; streakStart = q.at; }
  if ((Date.parse(pos.at) - Date.parse(streakStart)) / 1000 < (trip.timers?.stopDwellSec ?? LIVE_TIMERS.stopDwellSec)) return false;
  await d.db.update(`TRIP#${id}`, `INC#${trip.activeIncidentId}`, { state: 'STOPPED', stopToken: null, stoppedAt: pos.at,
    timeline: [...(inc.timeline ?? []), { at: pos.at, event: 'STOPPED', how: 'speed' }] });
  await d.sfn.success(inc.stopToken, { stoppedAt: pos.at, how: 'speed' });
  return true;
}

let deps: ApiDeps | undefined;
async function realDeps(): Promise<ApiDeps> {
  const [{ SSMClient, GetParameterCommand }, { GeoRoutesClient, CalculateRoutesCommand }, { LocationClient, BatchUpdateDevicePositionCommand }, { SFNClient, SendTaskSuccessCommand }, db] =
    await Promise.all([import('@aws-sdk/client-ssm'), import('@aws-sdk/client-geo-routes'), import('@aws-sdk/client-location'), import('@aws-sdk/client-sfn'), import('../lib/ddb.js')]);
  const [{ S3Client, GetObjectCommand }, { getSignedUrl }] = await Promise.all([import('@aws-sdk/client-s3'), import('@aws-sdk/s3-request-presigner')]);
  const s3 = new S3Client({});
  const ssm = new SSMClient({}), geo = new GeoRoutesClient({}), loc = new LocationClient({}), sfn = new SFNClient({});
  let key: string | undefined, verifier: any;
  return {
    ownerKey: async () => key ??= (await ssm.send(new GetParameterCommand({ Name: process.env.OWNER_KEY_PARAM!, WithDecryption: true }))).Parameter!.Value!,
    verifyOwnerToken: async jwt => {
      const { CognitoJwtVerifier } = await import('aws-jwt-verify');
      verifier ??= CognitoJwtVerifier.create({ userPoolId: process.env.USER_POOL_ID!, clientId: process.env.USER_POOL_CLIENT!, tokenUse: 'id' });
      return String((await verifier.verify(jwt)).sub);
    },
    now: () => new Date(),
    webUrl: process.env.WEB_URL!,
    calcRoute: async (from, to) => {
      const r = await geo.send(new CalculateRoutesCommand({ Origin: [from.lon, from.lat], Destination: [to.lon, to.lat], TravelMode: 'Truck', LegGeometryFormat: 'Simple' }));
      const raw = (r.Routes![0].Legs ?? []).flatMap(l => (l.Geometry?.LineString ?? []) as [number, number][]);
      return { line: raw.filter((_, i) => i % 10 === 0 || i === raw.length - 1), minutes: Math.round(r.Routes![0].Summary!.Duration! / 60) };
    },
    db: { putItem: db.putItem, getItem: db.getItem, update: db.update, listActiveTrips: db.listActiveTrips, recentScans: db.recentScans, endTrip: db.endTrip,
      recentAlerts: db.recentAlerts, recentPositions: db.recentPositions,
      putPosition: (id, p) => db.putItem({ pk: `TRIP#${id}`, sk: `POS#${p.at}`, ...p, ttl: Math.floor(Date.now() / 1000) + 3 * 86400 }) },
    tracker: { update: (id, p) => loc.send(new BatchUpdateDevicePositionCommand({ TrackerName: process.env.TRACKER!, Updates: [{ DeviceId: id, Position: [p.lon, p.lat], SampleTime: new Date(p.at) }] })) },
    sfn: { success: (token, output) => sfn.send(new SendTaskSuccessCommand({ taskToken: token, output: JSON.stringify(output) })) },
    nightRoute: async () => { const { NIGHT } = await import('../lib/night.js'); const n = NIGHT as any; return { line: n.route, minutes: n.routeMinutes, from: n.from, to: n.to }; },
    onReplay: async tripId => (await import('./replay.js')).startReplay(tripId),
    onApprove: async (tripId, incidentId) => {
      const [{ approve }, { realIncidentDeps }] = await Promise.all([import('../lib/incident.js'), import('../lib/incidentDeps.js')]);
      return approve(tripId, incidentId, await realIncidentDeps());
    },
    presignTranscribe: async lang => {
      const [{ SignatureV4 }, { Sha256 }, { defaultProvider }] = await Promise.all([import('@smithy/signature-v4'), import('@aws-crypto/sha256-js'), import('@aws-sdk/credential-provider-node')]);
      const region = process.env.AWS_REGION!, hostname = `transcribestreaming.${region}.amazonaws.com:8443`;
      const signed = await new SignatureV4({ service: 'transcribe', region, credentials: defaultProvider(), sha256: Sha256 }).presign(
        { method: 'GET', protocol: 'wss:', hostname, path: '/stream-transcription-websocket', headers: { host: hostname },
          query: { 'language-code': lang, 'media-encoding': 'pcm', 'sample-rate': '16000' } }, { expiresIn: 60 });
      return `wss://${hostname}${signed.path}?${new URLSearchParams(signed.query as Record<string, string>)}`;
    },
    presignAudio: key => getSignedUrl(s3, new GetObjectCommand({ Bucket: process.env.ASSETS_BUCKET!, Key: key }), { expiresIn: 300 }),
  };
}

export async function handler(e: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  deps ??= await realDeps();
  const body = e.body && e.isBase64Encoded ? Buffer.from(e.body, 'base64').toString() : e.body;
  try {
    return await route({ method: e.requestContext.http.method, path: e.rawPath, body, headers: e.headers ?? {}, query: e.queryStringParameters ?? {} }, deps);
  } catch (err) {
    console.error(JSON.stringify({ msg: 'api error', path: e.rawPath, err: String(err), stack: (err as Error).stack }));
    return json(500, { error: 'internal error' });
  }
}
