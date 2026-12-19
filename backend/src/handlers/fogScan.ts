import { fuseSegments, hazardAhead, positionKm, tripNow, type Hazard, type Metar, type Segment, type WeatherAt } from '@kohra/core';
import { cellKey, getModel } from '../lib/openmeteo.js';
import { getMetars } from '../lib/aviationweather.js';
import { getImd } from '../lib/imd.js';

export interface TripMeta { tripId: string; mode: 'live' | 'replay'; status: string; driverName: string; ownerName: string; lang: string;
  replayStart?: string; replayStartedAt?: string; speed?: number; headsUpSegs?: number[]; activeIncidentId?: string;
  departAt?: string; createdAt?: string; routeMinutes?: number }

export interface ScanDeps {
  now: () => Date;
  getSegments: (tripId: string) => Promise<Segment[]>;
  latestPosition: (tripId: string) => Promise<{ lat: number; lon: number } | undefined>;
  getActiveIncident: (tripId: string) => Promise<unknown | undefined>;
  putScan: (tripId: string, at: string, segs: Segment[]) => Promise<unknown>;
  weather: { getModel: (cells: { lat: number; lon: number }[], hourIso: string) => Promise<Map<string, WeatherAt>>; getMetars: () => Promise<Metar[]>;
    /** IMD highway fog warning colour at a point (live only: no archive for past nights). */
    getImd?: () => Promise<(s: { lat: number; lon: number }) => 1 | 2 | undefined> };
  /** Replay mode reads the recorded night instead of the network. */
  replaySource?: (trip: TripMeta, nowIso: string) => Promise<{ weatherAt: (lat: number, lon: number) => WeatherAt | undefined; metars: Metar[] }>;
  startIncident: (trip: TripMeta, hazard: Hazard, driverKm: number, nowIso: string) => Promise<unknown>;
  headsUp: (trip: TripMeta, hazard: Hazard) => Promise<unknown>;
  putObs: (at: string, points: unknown[]) => Promise<unknown>;
  /** Stop scanning a live trip: it arrived, or is long overdue. */
  endTrip?: (tripId: string, why: 'arrived' | 'expired') => Promise<unknown>;
}

const settle = async <X>(p: Promise<X>, fallback: X, what: string) => {
  try { return await p; } catch (e) { console.warn(JSON.stringify({ msg: 'source failed', what, err: String(e) })); return fallback; }
};

const ARRIVED_KM = 2, EXPIRE_AFTER_MS = 24 * 3600e3;

export async function scanTrip(trip: TripMeta, d: ScanDeps) {
  const nowIso = tripNow(trip, d.now()).toISOString();
  if (trip.mode === 'live' && trip.createdAt && d.endTrip
    && Date.parse(nowIso) > Date.parse(trip.createdAt) + (trip.routeMinutes ?? 0) * 60e3 + EXPIRE_AFTER_MS) {
    await d.endTrip(trip.tripId, 'expired'); return { nowIso, ended: 'expired' as const };
  }
  const segs = await d.getSegments(trip.tripId);
  let src, imd;
  if (trip.mode === 'replay' && d.replaySource) src = await d.replaySource(trip, nowIso);
  else {
    const [model, metars, imdAt] = await liveSources(segs, nowIso, d);
    src = { weatherAt: (lat: number, lon: number) => model.get(cellKey(lat, lon)), metars }; imd = imdAt;
  }
  const fused = fuseSegments(segs, nowIso, src.weatherAt, src.metars, imd);
  await d.putScan(trip.tripId, nowIso, fused);
  const pos = await d.latestPosition(trip.tripId);
  const driverKm = pos ? positionKm(fused, pos) : 0;
  // Not left yet (no GPS, before the planned departure): show the owner the forecast, but don't alert anyone at the depot.
  if (!pos && trip.departAt && Date.parse(trip.departAt) > Date.parse(nowIso)) return { nowIso, driverKm, hazard: undefined };
  if (trip.mode === 'live' && pos && d.endTrip && !trip.activeIncidentId && driverKm >= (fused.at(-1)?.km ?? Infinity) - ARRIVED_KM) {
    await d.endTrip(trip.tripId, 'arrived'); return { nowIso, driverKm, hazard: undefined, ended: 'arrived' as const };
  }
  const hazard = hazardAhead(fused, driverKm);
  if (hazard?.kind === 'INCIDENT' && !(await d.getActiveIncident(trip.tripId))) await d.startIncident(trip, hazard, driverKm, nowIso);
  else if (hazard?.kind === 'HEADS_UP' && !trip.headsUpSegs?.includes(hazard.segIdx)) await d.headsUp(trip, hazard);
  return { nowIso, driverKm, hazard };
}

const liveSources = (pts: { lat: number; lon: number }[], nowIso: string, d: ScanDeps) => Promise.all([
  settle(d.weather.getModel(pts, nowIso), new Map<string, WeatherAt>(), 'open-meteo'), settle(d.weather.getMetars(), [], 'metar'),
  d.weather.getImd ? settle(d.weather.getImd(), undefined, 'imd') : undefined]);

/** Live recorder (spec §4.11): every 10 min, three corridors, so tonight becomes a second replayable night. */
export const CORRIDORS: Record<string, [string, number, number][]> = {
  'delhi-lucknow': [['Delhi', 28.614, 77.209], ['Noida', 28.535, 77.391], ['Mathura', 27.492, 77.674], ['Agra', 27.176, 78.008],
    ['Etawah', 26.776, 79.023], ['Kannauj', 27.055, 79.918], ['Unnao', 26.547, 80.488], ['Lucknow', 26.847, 80.946]],
  'delhi-amritsar': [['Sonipat', 28.993, 77.016], ['Panipat', 29.391, 76.963], ['Karnal', 29.686, 76.99], ['Ambala', 30.378, 76.776],
    ['Ludhiana', 30.901, 75.857], ['Jalandhar', 31.326, 75.576], ['Amritsar', 31.634, 74.872]],
  'delhi-jaipur': [['Gurugram', 28.459, 77.027], ['Rewari', 28.197, 76.619], ['Behror', 27.889, 76.287], ['Shahpura', 27.389, 75.959], ['Jaipur', 26.912, 75.787]],
};

export async function recordCorridors(d: ScanDeps) {
  const nowIso = d.now().toISOString();
  const pts = Object.entries(CORRIDORS).flatMap(([corridor, list]) => list.map(([name, lat, lon], idx) => ({ corridor, name, idx, lat, lon, km: 0, etaOffsetMin: 0 })));
  const [model, metars, imd] = await liveSources(pts, nowIso, d);
  const fused = fuseSegments(pts, nowIso, (lat, lon) => model.get(cellKey(lat, lon)), metars, imd);
  await d.putObs(nowIso, fused.map((s, i) => ({ corridor: pts[i].corridor, name: pts[i].name, lat: s.lat, lon: s.lon, model: model.get(cellKey(s.lat, s.lon)), fused: s.fused })));
  return pts.length;
}

export async function handler(e: { tripId?: string } = {}) {
  const db = await import('../lib/ddb.js');
  const { startIncident, headsUp } = await import('../lib/actions.js');
  const deps: ScanDeps = {
    now: () => new Date(), getSegments: db.getSegments, latestPosition: db.latestPosition, getActiveIncident: db.getActiveIncident,
    putScan: db.putScan, putObs: db.putObs, weather: { getModel, getMetars: () => getMetars(), getImd }, startIncident, headsUp,
    endTrip: db.endTrip,
  };
  if (e.tripId) { const t = await db.getTrip(e.tripId); return t ? scanTrip(t as TripMeta, deps) : { error: 'no trip' }; }
  const trips = await db.listActiveTrips();
  const results = await Promise.allSettled(trips.filter(t => t.mode === 'live').map(t => scanTrip(t as TripMeta, deps)));
  const recorded = await recordCorridors(deps);
  return { trips: results.length, failed: results.filter(r => r.status === 'rejected').length, recorded };
}
