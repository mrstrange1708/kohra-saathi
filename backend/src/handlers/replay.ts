import { randomUUID } from 'node:crypto';
import { nightSource, tripNow, type Segment } from '@kohra/core';
import { stepTruck } from '../lib/replayMotion.js';
import { NIGHT, REPLAY_FAST_FORWARD, REPLAY_SIM_START, REPLAY_SPEED, REPLAY_START_KM, REPLAY_TICK_SEC } from '../lib/night.js';
import { scanTrip, type ScanDeps, type TripMeta } from './fogScan.js';
import * as db from '../lib/ddb.js';
import { startIncident, headsUp } from '../lib/actions.js';

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Point on the route polyline at `km` (segments are 5 km apart; interpolate between them). */
export function pointAt(segs: Segment[], km: number) {
  // Clamp to the route: the truck's km can round past the last segment at the destination.
  const last = segs.at(-1)!;
  if (km >= last.km) return { lat: last.lat, lon: last.lon };
  if (km <= segs[0].km) return { lat: segs[0].lat, lon: segs[0].lon };
  const i = Math.max(1, segs.findIndex(s => s.km >= km));
  const a = segs[i - 1], b = segs[i] ?? a, t = b.km === a.km ? 0 : (km - a.km) / (b.km - a.km);
  return { lat: a.lat + t * (b.lat - a.lat), lon: a.lon + t * (b.lon - a.lon) };
}

/** Owner pressed "Start replay": rewind the trip to km 300 on the recorded night and start the ticker. */
export async function startReplay(tripId: string) {
  const trip = await db.getTrip(tripId);
  if (!trip || trip.mode !== 'replay') return { error: 'not a replay trip' };
  const runId = randomUUID().slice(0, 8), replayStart = REPLAY_SIM_START;
  await db.update(`TRIP#${tripId}`, 'META', { status: 'ACTIVE', replayRun: runId, replayKm: REPLAY_START_KM, replayStart, replayStartedAt: new Date().toISOString(),
    speed: REPLAY_SPEED, activeIncidentId: null, lastIncidentId: null, headsUpSegs: [] });
  const { LambdaClient, InvokeCommand } = await import('@aws-sdk/client-lambda');
  await new LambdaClient({}).send(new InvokeCommand({ FunctionName: process.env.REPLAY_FN!, InvocationType: 'Event', Payload: Buffer.from(JSON.stringify({ tripId, runId })) }));
  return { runId, replayStart, startKm: REPLAY_START_KM, speed: REPLAY_SPEED };
}

export async function handler(e: { tripId: string; runId: string }) {
  const [{ LocationClient, BatchUpdateDevicePositionCommand }, { SFNClient, SendTaskSuccessCommand }, { LambdaClient, InvokeCommand }] =
    await Promise.all([import('@aws-sdk/client-location'), import('@aws-sdk/client-sfn'), import('@aws-sdk/client-lambda')]);
  const loc = new LocationClient({}), sfn = new SFNClient({}), deadline = Date.now() + 13 * 60_000;
  const deps: ScanDeps = {
    now: () => new Date(), getSegments: db.getSegments, latestPosition: db.latestPosition, getActiveIncident: db.getActiveIncident,
    putScan: db.putScan, putObs: async () => {}, startIncident, headsUp,
    weather: { getModel: async () => new Map(), getMetars: async () => [] },
    replaySource: async (_t, nowIso) => nightSource(NIGHT, nowIso),
  };
  const segs = await db.getSegments(e.tripId);
  while (Date.now() < deadline) {
    const t0 = Date.now();
    let trip = await db.getTrip(e.tripId) as any;
    if (!trip || trip.replayRun !== e.runId || trip.status !== 'ACTIVE') return { stopped: 'superseded or ended' };
    const realNow = new Date(), simNow = tripNow(trip, realNow);
    const inc = trip.activeIncidentId ? await db.getItem(`TRIP#${e.tripId}`, `INC#${trip.activeIncidentId}`) : undefined;
    const parkedNow = inc && ['STOPPED', 'RECOVERED'].includes(inc.state);
    // Fast-forward only ever skips parked time: once moving, a tick is normal speed even before the clock is rebased.
    const move = stepTruck({ km: trip.replayKm, routeKm: trip.routeKm, cruiseKmh: trip.routeKm / (trip.routeMinutes / 60), simSec: REPLAY_TICK_SEC * (parkedNow ? trip.speed : REPLAY_SPEED),
      incident: inc ? { state: inc.state, stopKm: inc.stop?.km, stopKind: inc.stop?.kind } : trip.activeIncidentId ? { state: 'ALERTED', stopKind: 'PENDING' } : undefined });
    // On arrival put the truck exactly at the stop so the real Amazon Location geofence fires.
    const p = move.arrived && inc?.stop?.lat ? { lat: inc.stop.lat, lon: inc.stop.lon } : pointAt(segs, move.km);
    const at = realNow.toISOString();
    await Promise.all([
      loc.send(new BatchUpdateDevicePositionCommand({ TrackerName: process.env.TRACKER!, Updates: [{ DeviceId: e.tripId, Position: [p.lon, p.lat], SampleTime: realNow }] })),
      db.putItem({ pk: `TRIP#${e.tripId}`, sk: `POS#${at}`, ...p, speedKmh: move.speedKmh, at, simAt: simNow.toISOString(), km: move.km, ttl: Math.floor(Date.now() / 1000) + 86400 }),
    ]);
    // No named stop: the driver pulled over on the spot; treat as stopped (same as the 3-minute speed rule live).
    if (inc?.state === 'AWAITING_STOP' && inc.stop?.kind === 'NONE' && inc.stopToken && move.speedKmh === 0) {
      // Timeline uses the night clock, like every other incident event in a replay.
      await db.update(`TRIP#${e.tripId}`, `INC#${inc.incidentId}`, { state: 'STOPPED', stopToken: null, stoppedAt: at, stoppedHow: 'speed',
        timeline: [...(inc.timeline ?? []), { at: simNow.toISOString(), event: 'STOPPED', how: 'speed' }] });
      await sfn.send(new SendTaskSuccessCommand({ taskToken: inc.stopToken, output: JSON.stringify({ how: 'speed' }) }));
    }
    // Fast-forward the night while parked waiting for the fog to lift; normal speed otherwise.
    const want = parkedNow ? REPLAY_FAST_FORWARD : REPLAY_SPEED;
    const set: Record<string, unknown> = { replayKm: move.km, replaySpeedKmh: move.speedKmh, simNow: simNow.toISOString() };
    if (trip.speed !== want) Object.assign(set, { speed: want, replayStart: simNow.toISOString(), replayStartedAt: at });
    if (move.done) set.status = 'DONE';
    await db.update(`TRIP#${e.tripId}`, 'META', set);
    trip = { ...trip, ...set };
    if (move.done) return { done: true };
    await scanTrip(trip as TripMeta, deps);
    await sleep(Math.max(0, REPLAY_TICK_SEC * 1000 - (Date.now() - t0)));
  }
  await new LambdaClient({}).send(new InvokeCommand({ FunctionName: process.env.AWS_LAMBDA_FUNCTION_NAME!, InvocationType: 'Event', Payload: Buffer.from(JSON.stringify(e)) }));
  return { continued: true };
}
