import { hazardAhead, type Category, type Segment, type Source } from '@kohra/core';

export type DriverView =
  | { kind: 'CLEAR'; fog: number }
  | { kind: 'FOG'; category: Category; kmAhead: number; visM?: number; source: Source; limitKmh?: number; fog: number }
  | { kind: 'STOP'; stopName?: string; stopKm?: number; visM?: number; fog: number }
  | { kind: 'WAITING'; ownerApproved: boolean; fog: number }
  | { kind: 'GO'; fog: number };

/** Advisory truck speeds (spec §4.2; NHAI: <= 30 km/h in dense fog). */
const LIMIT: Partial<Record<Category, number>> = { MODERATE: 40, DENSE: 30, UNKNOWN: 40 };
const fogFor = (visM?: number) => (visM === undefined ? 0.35 : Math.max(0, Math.min(1, 1 - visM / 1000)));

export function driverView(x: { segments: Segment[]; km: number; incident?: any }): DriverView {
  const inc = x.incident;
  if (inc && ['ALERTED', 'AWAITING_STOP'].includes(inc.state)) {
    const named = inc.stop?.kind && inc.stop.kind !== 'NONE';
    return { kind: 'STOP', stopName: named ? inc.stop.name : undefined, stopKm: named ? Math.max(0, Math.round(inc.stop.km - x.km)) : undefined, visM: inc.hazard?.fused?.visM, fog: 0.85 };
  }
  if (inc?.state === 'STOPPED') return { kind: 'WAITING', ownerApproved: inc.ownerState === 'APPROVED', fog: 0.7 };
  if (inc?.state === 'RECOVERED') return { kind: 'GO', fog: 0.1 };
  const h = hazardAhead(x.segments, x.km);
  if (!h) return { kind: 'CLEAR', fog: 0 };
  const f = h.fused;
  return { kind: 'FOG', category: f.category, kmAhead: h.kmAhead, visM: f.visM, source: f.source, limitKmh: LIMIT[f.category], fog: fogFor(f.visM) };
}
