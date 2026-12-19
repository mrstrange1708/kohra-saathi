import { randomUUID } from 'node:crypto';
import { summarize, type Llm } from './summary.js';
import { SOURCE_LABEL, asLang, metres, haversineKm, positionKm, recovered, tripNow, visText, type Hazard, type Segment, type Stop } from '@kohra/core';

type Place = { name: string; lat: number; lon: number; category?: string };
/** Trucks need parking: dhabas and fuel stations first, then a dhaba-like name, then any restaurant. */
const truckFriendly = (p: Place) => (p.category === 'fueling_station' || /dhaba|ढाबा|petrol|fuel|pump|oil|filling|truck/i.test(p.name) ? 1 : 0);
export interface IncidentDeps {
  now: () => Date;
  getItem: (pk: string, sk: string) => Promise<any>;
  putItem: (it: Record<string, unknown>) => Promise<unknown>;
  update: (pk: string, sk: string, set: Record<string, unknown>) => Promise<unknown>;
  /** Idempotency for at-least-once EventBridge delivery: true only the first time an id is seen. */
  claimEvent: (id: string) => Promise<boolean>;
  getSegments: (tripId: string) => Promise<Segment[]>;
  recentScans: (tripId: string, n?: number) => Promise<Segment[][]>;
  latestPosition: (tripId: string) => Promise<{ lat: number; lon: number; speedKmh?: number | null } | undefined>;
  places: (points: { lat: number; lon: number }[]) => Promise<Place[]>;
  curatedStops: Place[];
  geofence: { put: (id: string, c: { lat: number; lon: number; radiusM: number }) => Promise<unknown>; remove: (id: string) => Promise<unknown> };
  sfn: { success: (token: string, output: unknown) => Promise<unknown> };
  notify: (e: { tripId: string; to: 'driver' | 'owner'; key: string; vars: Record<string, string | number> }) => Promise<unknown>;
  /** Bedrock (with Guardrail) rewrite of the owner summary; absent or failing means the template is used. */
  summaryLlm?: Llm;
}

export interface StepInput { step: string; tripId: string; incidentId?: string; hazard: Hazard; driverKm: number; nowIso: string; token?: string }

const STOP_MARGIN_KM = 2, MAX_OFF_ROUTE_KM = 3, GEOFENCE_M = 300, RESUME_KMH = 40;

/** Safe stop must lie before the fog: (driver+2 km, hazard-2 km). Prefer the one closest to the fog (least delay). */
export function pickStop(segs: Segment[], driverKm: number, hazardKm: number, places: Place[], kind: Stop['kind'] = 'PLACES'): Stop | undefined {
  const ok = places
    .filter(p => segs.some(s => haversineKm(s, p) <= MAX_OFF_ROUTE_KM))
    .map(p => ({ ...p, km: positionKm(segs, p) }))
    .filter(p => p.km > driverKm + STOP_MARGIN_KM && p.km < hazardKm - STOP_MARGIN_KM)
    .sort((a, b) => truckFriendly(b) - truckFriendly(a) || b.km - a.km);
  return ok[0] && { name: ok[0].name, lat: ok[0].lat, lon: ok[0].lon, km: ok[0].km, kind };
}

/** Timeline clock: wall time for live trips, the recorded night's clock for replays (so a 6 h wait reads as 6 h). */
const ENTER_MAX_KMH = 30;
const at = (d: IncidentDeps, trip?: any) => (trip ? tripNow(trip, d.now()) : d.now()).toISOString();
const key = (i: { tripId: string; incidentId?: string }) => [`TRIP#${i.tripId}`, `INC#${i.incidentId}`] as const;
async function event(d: IncidentDeps, i: { tripId: string; incidentId?: string }, ev: Record<string, unknown>, set: Record<string, unknown> = {}) {
  const [inc, trip] = await Promise.all([d.getItem(...key(i)), d.getItem(`TRIP#${i.tripId}`, 'META')]);
  await d.update(...key(i), { ...set, timeline: [...(inc?.timeline ?? []), { at: at(d, trip), ...ev }] });
  return inc;
}

export async function steps(i: StepInput, d: IncidentDeps): Promise<any> {
  const trip = await d.getItem(`TRIP#${i.tripId}`, 'META');
  const lang = asLang(trip?.lang), label = SOURCE_LABEL[lang];
  const inc = i.incidentId ? await d.getItem(...key(i)) : undefined;
  switch (i.step) {
    case 'create': {
      const incidentId = randomUUID().slice(0, 8), hazardKm = Math.round(i.driverKm + i.hazard.kmAhead);
      await d.putItem({ pk: `TRIP#${i.tripId}`, sk: `INC#${incidentId}`, incidentId, tripId: i.tripId, state: 'ALERTED', hazard: i.hazard, hazardKm,
        driverKmAtStart: i.driverKm, createdAt: at(d, trip), timeline: [{ at: at(d, trip), event: 'ALERTED', km: hazardKm, vis: i.hazard.fused.visM, source: i.hazard.fused.source }] });
      await d.update(`TRIP#${i.tripId}`, 'META', { activeIncidentId: incidentId });
      return { incidentId, hazardKm };
    }
    case 'findStop': {
      const segs = await d.getSegments(i.tripId), hazardKm = inc.hazardKm as number;
      const window = segs.filter(s => s.km > i.driverKm + STOP_MARGIN_KM && s.km < hazardKm - STOP_MARGIN_KM);
      const probe = window.filter((_, k) => k % Math.max(1, Math.ceil(window.length / 4)) === 0);
      const found = probe.length ? await d.places(probe).catch(() => []) : [];
      const stop: Stop = pickStop(segs, i.driverKm, hazardKm, found) ?? pickStop(segs, i.driverKm, hazardKm, d.curatedStops, 'CURATED') ?? { name: '', lat: 0, lon: 0, km: 0, kind: 'NONE' };
      await d.update(...key(i), { stop });
      if (stop.kind !== 'NONE') await d.geofence.put(i.incidentId!, { lat: stop.lat, lon: stop.lon, radiusM: GEOFENCE_M });
      return stop;
    }
    case 'alertDriver': {
      const stop: Stop = inc.stop, f: Hazard['fused'] = inc.hazard.fused;
      const vars = { km: Math.max(1, Math.round(inc.hazardKm - i.driverKm)), vis: visText(f, lang), source: label[f.source], stop: stop.name, stopKm: Math.max(1, Math.round(stop.km - i.driverKm)) };
      await d.notify({ tripId: i.tripId, to: 'driver', key: stop.kind === 'NONE' ? 'noStop' : 'stopAhead', vars });
      await event(d, i, { event: 'DRIVER_TOLD_TO_STOP', stop: stop.name || null });
      return {};
    }
    case 'askOwner': {
      await event(d, i, { event: 'OWNER_ASKED' }, { ownerState: 'ASKED', ownerToken: i.token });
      await d.notify({ tripId: i.tripId, to: 'owner', key: 'askOwner', vars: { driver: trip.driverName, km: Math.round(inc.hazardKm - i.driverKm), vis: visText(inc.hazard.fused, 'en') } });
      return {};
    }
    case 'ownerApproved':
      await d.notify({ tripId: i.tripId, to: 'driver', key: 'ownerApproved', vars: { owner: trip.ownerName } });
      return {};
    case 'ownerSilent':
      await event(d, i, { event: 'OWNER_SILENT' }, { ownerState: 'SILENT', ownerToken: null });
      await d.notify({ tripId: i.tripId, to: 'owner', key: 'ownerSilent', vars: { driver: trip.driverName } });
      return {};
    case 'saveStopToken':
      if (inc.stoppedAt) { await d.sfn.success(i.token!, { stoppedAt: inc.stoppedAt, how: inc.stoppedHow }); return {}; }
      await d.update(...key(i), { state: 'AWAITING_STOP', stopToken: i.token });
      return {};
    case 'escalate':
      await event(d, i, { event: 'ESCALATED' });
      await d.notify({ tripId: i.tripId, to: 'driver', key: 'notStopped', vars: { stop: inc.stop?.name || '—', stopKm: Math.max(1, Math.round((inc.stop?.km ?? i.driverKm) - i.driverKm)) } });
      await d.notify({ tripId: i.tripId, to: 'owner', key: 'notStopped', vars: { driver: trip.driverName, vis: visText(inc.hazard.fused, 'en') } });
      return {};
    case 'checkRecovery': {
      const [scans, pos, segs] = await Promise.all([d.recentScans(i.tripId, 2), d.latestPosition(i.tripId), d.getSegments(i.tripId)]);
      const km = pos ? positionKm(segs, pos) : i.driverKm;
      const ahead = (scans.at(-1) ?? []).filter(s => s.km >= km && s.km - km <= 25 && s.fused?.visM !== undefined);
      return { recovered: recovered(scans, km), vis: ahead.length ? Math.min(...ahead.map(s => s.fused!.visM!)) : null };
    }
    case 'resume': {
      const vis = (i as any).recovery?.vis ?? 200;
      await event(d, i, { event: 'RESUMED', vis }, { state: 'RECOVERED' });
      await d.notify({ tripId: i.tripId, to: 'driver', key: 'resume', vars: { vis: metres(vis, asLang(trip?.lang)), speed: RESUME_KMH } });
      await d.notify({ tripId: i.tripId, to: 'owner', key: 'resumed', vars: { driver: trip.driverName, vis: metres(vis, 'en') } });
      return {};
    }
    case 'abort': // a workflow error must never leave fog alerts switched off for this trip
      if (i.incidentId) await event(d, i, { event: 'CLOSED', reason: 'workflow error' }, { state: 'CLOSED', ownerToken: null, stopToken: null });
      await d.update(`TRIP#${i.tripId}`, 'META', { activeIncidentId: null, ...(i.incidentId ? { lastIncidentId: i.incidentId } : {}) });
      if (i.incidentId) await d.geofence.remove(i.incidentId).catch(() => {});
      return {};
    case 'close':
      await event(d, i, { event: 'CLOSED' }, { state: 'CLOSED', ownerToken: null, stopToken: null });
      await d.update(`TRIP#${i.tripId}`, 'META', { activeIncidentId: null, lastIncidentId: i.incidentId, headsUpSegs: [] });
      {
        const [trip, inc] = await Promise.all([d.getItem(`TRIP#${i.tripId}`, 'META'), d.getItem(...key(i))]);
        const s = await summarize(inc, trip, d.summaryLlm);
        await d.update(...key(i), { summary: s.text, summaryBy: s.by });
      }
      await d.geofence.remove(i.incidentId!).catch(() => {});
      return {};
  }
  throw new Error(`unknown step ${i.step}`);
}

/** EventBridge `aws.geo` Location Geofence Event (ENTER): the truck physically reached the safe stop. */
export async function onGeofenceEvent(ev: { id: string; detail: { EventType: string; GeofenceId: string; DeviceId: string; SampleTime?: string } }, d: IncidentDeps) {
  if (ev.detail.EventType !== 'ENTER' || !(await d.claimEvent(ev.id))) return { ignored: true };
  const k = { tripId: ev.detail.DeviceId, incidentId: ev.detail.GeofenceId };
  const inc = await d.getItem(...key(k));
  if (!inc || inc.state === 'CLOSED' || inc.stoppedAt) return { ignored: true };
  // A truck turning into the dhaba is slowing down; one entering the 300 m circle at highway speed is driving past it.
  // ponytail: speed threshold heuristic; a true "parked inside the fence" check would need a dwell timer here.
  const pos = await d.latestPosition(k.tripId);
  if (pos?.speedKmh == null || pos.speedKmh >= ENTER_MAX_KMH) {
    await event(d, k, { event: 'PASSED_STOP', stop: inc.stop?.name, speedKmh: pos?.speedKmh ?? null });
    return { passed: true };
  }
  const stoppedAt = ev.detail.SampleTime ?? at(d);
  await event(d, k, { event: 'STOPPED', how: 'geofence', stop: inc.stop?.name }, { state: 'STOPPED', stoppedAt, stoppedHow: 'geofence', stopToken: null });
  if (inc.stopToken) await d.sfn.success(inc.stopToken, { stoppedAt, how: 'geofence' });
  return { stopped: true };
}

export async function approve(tripId: string, incidentId: string, d: IncidentDeps) {
  const k = { tripId, incidentId };
  const inc = await d.getItem(...key(k));
  const json = (statusCode: number, body: unknown) => ({ statusCode, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!inc || inc.state === 'CLOSED' || inc.ownerState !== 'ASKED' || !inc.ownerToken) return json(409, { error: 'incident not awaiting approval' });
  await d.sfn.success(inc.ownerToken, { approved: true });
  await event(d, k, { event: 'OWNER_APPROVED' }, { ownerState: 'APPROVED', ownerToken: null });
  return json(200, { ok: true });
}

/** EventBridge "Step Functions Execution Status Change": a timeout/abort skips the state machine's Catch, so re-run `abort` here. Idempotent. */
export async function onExecutionEnded(detail: { status: string; name?: string; input?: string }, d: IncidentDeps) {
  // FAILED too: normally Catch already aborted (then nothing is active and this no-ops), but it also covers an abort step that itself failed.
  if (!['TIMED_OUT', 'ABORTED', 'FAILED'].includes(detail.status)) return { ignored: true };
  const tripId = JSON.parse(detail.input ?? '{}').tripId as string | undefined;
  const trip = tripId ? await d.getItem(`TRIP#${tripId}`, 'META') : undefined;
  // Only the trip's current execution: a late event for an older one must never abort a newer incident.
  // Trips started before activeExecution was recorded have none: treat that as a match so their timeouts still re-enable alerts.
  if (!tripId || !trip?.activeIncidentId || (trip.activeExecution && trip.activeExecution !== detail.name)) return { ignored: true };
  const incidentId = trip.activeIncidentId === 'starting' ? undefined : trip.activeIncidentId;
  await steps({ step: 'abort', tripId, incidentId } as StepInput, d);
  return { aborted: incidentId ?? 'starting' };
}
