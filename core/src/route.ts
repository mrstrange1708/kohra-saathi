import type { Segment } from './types.js';
import { haversineKm } from './metar.js';

/** Walk a [lon,lat] polyline and emit a point every `stepKm` (plus the end). ETA is proportional to distance. */
export function segmentRoute(line: [number, number][], totalMin: number, stepKm = 5): Segment[] {
  const pts = line.map(([lon, lat]) => ({ lat, lon }));
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + haversineKm(pts[i - 1], pts[i]));
  const total = cum[cum.length - 1];
  const at = (km: number) => {
    let i = 1;
    while (i < cum.length - 1 && cum[i] < km) i++;
    const span = cum[i] - cum[i - 1] || 1, t = (km - cum[i - 1]) / span;
    return { lat: pts[i - 1].lat + t * (pts[i].lat - pts[i - 1].lat), lon: pts[i - 1].lon + t * (pts[i].lon - pts[i - 1].lon) };
  };
  const kms: number[] = [];
  for (let k = 0; k <= total; k += stepKm) kms.push(k);
  if (total - kms[kms.length - 1] > stepKm / 2) kms.push(total);
  return kms.map((km, idx) => ({ idx, km, etaOffsetMin: total ? (km / total) * totalMin : 0, ...at(km) }));
}

export function positionKm(segs: Segment[], p: { lat: number; lon: number }): number {
  let best = segs[0];
  for (const s of segs) if (haversineKm(s, p) < haversineKm(best, p)) best = s;
  return best.km;
}
