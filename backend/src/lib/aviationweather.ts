import { parseMetar, type Metar } from '@kohra/core';

/** Airports near north-Indian truck corridors. */
export const STATIONS = ['VIDP', 'VIAG', 'VILK', 'VIAR', 'VICG', 'VIJP', 'VIKA'];

export async function getMetars(icaos = STATIONS): Promise<Metar[]> {
  const res = await fetch(`https://aviationweather.gov/api/data/metar?ids=${icaos.join(',')}&format=json`, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`aviationweather ${res.status}`);
  const rows = await res.json() as any[];
  return rows.map(r => parseMetar({ icaoId: r.icaoId, lat: r.lat, lon: r.lon, visib: r.visib, rawOb: r.rawOb, obsTime: r.obsTime }));
}
