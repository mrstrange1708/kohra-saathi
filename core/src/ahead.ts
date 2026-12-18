import type { Hazard, Segment } from './types.js';
import { severity } from './fog.js';

export const AHEAD_KM = 40, AHEAD_MIN = 45, RECOVERY_KM = 25, RECOVERY_VIS_M = 200;

const etaAt = (segs: Segment[], km: number) => {
  const s = segs.reduce((a, b) => (Math.abs(b.km - km) < Math.abs(a.km - km) ? b : a), segs[0]);
  return s.etaOffsetMin;
};

/** Spec §4.4. Incident for VERY_DENSE or DENSE on >=3 consecutive segments; otherwise one heads-up for severity >= 2. */
export function hazardAhead(segs: Segment[], driverKm: number): Hazard | null {
  const driverEta = etaAt(segs, driverKm);
  const win = segs.filter(s => s.km >= driverKm && (s.km - driverKm <= AHEAD_KM || s.etaOffsetMin - driverEta <= AHEAD_MIN));
  const sev = (s: Segment) => (s.fused ? severity(s.fused.category) : 2);
  const mk = (kind: Hazard['kind'], s: Segment): Hazard => ({ kind, segIdx: s.idx, kmAhead: Math.round(s.km - driverKm), fused: s.fused ?? { category: 'UNKNOWN', source: 'NONE', tags: [] } });
  for (let i = 0; i < win.length; i++) {
    if (sev(win[i]) === 4) return mk('INCIDENT', win[i]);
    if (sev(win[i]) === 3 && win.slice(i, i + 3).length === 3 && win.slice(i, i + 3).every(s => sev(s) >= 3)) return mk('INCIDENT', win[i]);
  }
  const heads = win.find(s => sev(s) >= 2);
  return heads ? mk('HEADS_UP', heads) : null;
}

/** All segments within 25 km ahead are >= 200 m with known data, in the last two scans. */
export function recovered(history: Segment[][], driverKm: number): boolean {
  if (history.length < 2) return false;
  return history.slice(-2).every(scan => scan
    .filter(s => s.km >= driverKm && s.km - driverKm <= RECOVERY_KM)
    .every(s => s.fused && s.fused.category !== 'UNKNOWN' && (s.fused.visM ?? 0) >= RECOVERY_VIS_M));
}

/** Earliest departure (30-min steps, up to 8 h) where nothing the truck reaches is worse than MODERATE. */
export function leaveAfter(segsByHour: (h: number) => Segment[], departIso: string): string | null {
  const t0 = Date.parse(departIso);
  for (let d = 0; d <= 8; d += 0.5) {
    const ok = segsByHour(0).every(s => {
      const seg = segsByHour(Math.round(d + s.etaOffsetMin / 60))[s.idx];
      return !seg?.fused || severity(seg.fused.category) <= 2;
    });
    if (ok) return new Date(t0 + d * 3600_000).toISOString();
  }
  return null;
}
