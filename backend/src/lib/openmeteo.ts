import type { WeatherAt } from '@kohra/core';

export const cellKey = (lat: number, lon: number) => `${lat.toFixed(1)},${lon.toFixed(1)}`;

/** Open-Meteo ECMWF IFS (CC BY 4.0). Batched multi-location, 5 s timeout. Returns cellKey -> values at the nearest hour. */
export async function getModel(cells: { lat: number; lon: number }[], hourIso: string): Promise<Map<string, WeatherAt>> {
  const uniq = [...new Map(cells.map(c => [cellKey(c.lat, c.lon), { lat: +c.lat.toFixed(1), lon: +c.lon.toFixed(1) }])).values()];
  const hourKey = new Date(Math.round(Date.parse(hourIso) / 3600_000) * 3600_000).toISOString().slice(0, 13) + ':00';
  const out = new Map<string, WeatherAt>();
  for (let i = 0; i < uniq.length; i += 50) {
    const b = uniq.slice(i, i + 50);
    const u = new URL('https://api.open-meteo.com/v1/forecast');
    u.search = new URLSearchParams({
      latitude: b.map(c => c.lat).join(','), longitude: b.map(c => c.lon).join(','),
      hourly: 'visibility,relative_humidity_2m,temperature_2m,dew_point_2m,wind_speed_10m',
      models: 'ecmwf_ifs', timezone: 'GMT', past_days: '1', forecast_days: '2',
    }).toString();
    const res = await fetch(u, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`open-meteo ${res.status}`);
    const body = await res.json(); const arr = Array.isArray(body) ? body : [body];
    arr.forEach((r: any, j: number) => {
      const k = r.hourly.time.indexOf(hourKey); if (k < 0) return;
      out.set(cellKey(b[j].lat, b[j].lon), { visM: r.hourly.visibility[k] ?? undefined, rh: r.hourly.relative_humidity_2m[k],
        tC: r.hourly.temperature_2m[k], tdC: r.hourly.dew_point_2m[k], windKmh: r.hourly.wind_speed_10m[k] });
    });
  }
  return out;
}
