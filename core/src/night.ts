import type { Metar } from './types.js';
import type { WeatherLookup } from './scan.js';
import { parseMetar } from './metar.js';

export interface RecordedNight {
  id: string; route: [number, number][]; routeMinutes: number; startUtc: string; endUtc: string;
  grid: Record<string, { lat: number; lon: number; hourly: { time: string[]; visibility: number[]; rh: number[]; t: number[]; td: number[]; wind: number[] } }>;
  metars: Record<string, { lat: number; lon: number; obs: { time: string; rawOb: string }[] }>;
}

/** What the world looked like at `nowIso` during a recorded night: nearest-hour model values + latest METAR per station. */
export function nightSource(night: RecordedNight, nowIso: string): { weatherAt: WeatherLookup; metars: Metar[] } {
  const now = Date.parse(nowIso);
  const hourKey = new Date(Math.round(now / 3600_000) * 3600_000).toISOString().slice(0, 13) + ':00';
  const weatherAt: WeatherLookup = (lat, lon) => {
    const c = night.grid[`${lat.toFixed(1)},${lon.toFixed(1)}`]; if (!c) return undefined;
    const i = c.hourly.time.indexOf(hourKey); if (i < 0) return undefined;
    return { visM: c.hourly.visibility[i] ?? undefined, rh: c.hourly.rh[i], tC: c.hourly.t[i], tdC: c.hourly.td[i], windKmh: c.hourly.wind[i] };
  };
  const metars = Object.entries(night.metars).flatMap(([icao, st]) => {
    const seen = st.obs.filter(o => Date.parse(o.time) <= now).at(-1);
    return seen ? [parseMetar({ icaoId: icao, lat: st.lat, lon: st.lon, rawOb: seen.rawOb, obsTime: seen.time })] : [];
  });
  return { weatherAt, metars };
}
