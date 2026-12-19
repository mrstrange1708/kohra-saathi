import type { Category, Fused, FuseInput } from './types.js';
import { classify, severity } from './fog.js';

const MAX_METAR_KM = 50, MAX_METAR_AGE_MIN = 90;

/** Spec §4.3: measured wins; model is an estimate; IMD/physics only ever escalate. */
export function fuse(i: FuseInput): Fused {
  const nowMs = Date.parse(i.now);
  const m = i.metar;
  const metarOk = m && !Number.isNaN(m.visM) && m.distKm <= MAX_METAR_KM
    && (nowMs - Date.parse(m.obsTime)) / 60000 <= MAX_METAR_AGE_MIN;

  let out: Fused;
  if (metarOk) out = { category: classify(m.visM), visM: m.visM, source: 'MEASURED', tags: [], observedAt: m.obsTime, station: m.icao };
  else if (i.modelVisM !== undefined) out = { category: classify(i.modelVisM), visM: i.modelVisM, source: 'ESTIMATE', tags: [] };
  else out = { category: 'UNKNOWN', source: 'NONE', tags: [] };

  // IMD: one colour per district per day. It never overrides a measurement and is ignored in daylight (fog is a night/morning hazard).
  if ((i.imdColor === 1 || i.imdColor === 2) && out.source !== 'MEASURED' && i.isNight !== false) {
    const c: Category = i.imdColor === 1 ? 'DENSE' : 'MODERATE';
    out.tags.push('OFFICIAL');
    if (severity(out.category) < severity(c)) out = { category: c, source: 'OFFICIAL', tags: out.tags }; // drop the model number it contradicts
  }
  const p = i.physics;
  if (p && p.isNight && p.rh >= 97 && p.tC - p.tdC < 1.5 && p.windKmh < 8) {
    out.tags.push('RISK');
    // Fog is forming: a clear-air number from before it formed would contradict the warning, so drop it (it becomes an estimate).
    if (severity(out.category) < severity('MODERATE')) out = { category: 'MODERATE', source: 'ESTIMATE', tags: out.tags };
  }
  return out;
}
