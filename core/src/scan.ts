import type { Metar, Segment } from './types.js';
import { fuse } from './fuse.js';
import { haversineKm } from './metar.js';

export interface WeatherAt { visM?: number; rh?: number; tC?: number; tdC?: number; windKmh?: number }
export type WeatherLookup = (lat: number, lon: number) => WeatherAt | undefined;

/** Fog physics only counts at night (IST 18:00-09:00). */
export const isNightIST = (iso: string) => { const h = (new Date(iso).getUTCHours() + 5.5) % 24; return h >= 18 || h < 9; };

/** Fuse every segment at instant `nowIso` from a weather lookup, the latest METARs, and optional IMD colours. */
export function fuseSegments(segs: Segment[], nowIso: string, weatherAt: WeatherLookup, metars: Metar[],
  imdAt?: (s: Segment) => 1 | 2 | 3 | 4 | undefined): Segment[] {
  const night = isNightIST(nowIso);
  return segs.map(s => {
    const w = weatherAt(s.lat, s.lon);
    let near: (Metar & { distKm: number }) | undefined;
    for (const m of metars) {
      const d = haversineKm(s, m);
      if (!Number.isNaN(m.visM) && (!near || d < near.distKm)) near = { ...m, distKm: d };
    }
    const physics = w && w.rh !== undefined && w.tC !== undefined && w.tdC !== undefined && w.windKmh !== undefined
      ? { rh: w.rh, tC: w.tC, tdC: w.tdC, windKmh: w.windKmh, isNight: night } : undefined;
    return { ...s, fused: fuse({ now: nowIso, metar: near, modelVisM: w?.visM, imdColor: imdAt?.(s), physics, isNight: night }) };
  });
}
