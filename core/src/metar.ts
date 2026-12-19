import type { Metar } from './types.js';

export function haversineKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6371, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export interface MetarApi { icaoId: string; lat: number; lon: number; visib?: number | string; rawOb: string; obsTime: number | string }

/** Indian METARs report visibility in metres in the raw text; aviationweather's `visib` is statute miles. */
export function parseMetar(api: MetarApi): Metar {
  // Only the observation part: a trend group (BECMG / TEMPO / NOSIG) is a forecast and must never overwrite what was measured.
  const all = api.rawOb.trim().split(/\s+/), cut = all.findIndex(t => /^(BECMG|TEMPO|NOSIG)$/.test(t));
  const tokens = cut >= 0 ? all.slice(0, cut) : all;
  const windIdx = tokens.findIndex(t => /^(\d{3}|VRB)\d{2,3}(G\d{2,3})?KT$/.test(t));
  let visM: number | undefined;
  if (tokens.includes('CAVOK')) visM = 10000;
  else if (windIdx >= 0) {
    const after = tokens.slice(windIdx + 1).find(t => /^\d{4}(NDV)?$/.test(t));
    if (after) { const n = Number(after.slice(0, 4)); visM = n === 9999 ? 10000 : n; }
  }
  if (visM === undefined && api.visib !== undefined) {
    const s = String(api.visib);
    visM = s.endsWith('+') ? 10000 : Math.round(Number(s) * 1609.34);
  }
  const rvr = api.rawOb.match(/\bR\d{2}[LRC]?\/[PM]?(\d{4})/);
  const obsTime = typeof api.obsTime === 'number' ? new Date(api.obsTime * 1000).toISOString() : new Date(api.obsTime).toISOString();
  return { icao: api.icaoId, lat: api.lat, lon: api.lon, visM: visM ?? NaN, obsTime, ...(rvr ? { rvrM: Number(rvr[1]) } : {}) };
}
