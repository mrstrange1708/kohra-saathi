// One-off: capture a real recorded fog night so the demo never depends on the network.
// Usage: pnpm -C scripts tsx fetch-night.ts
import { writeFileSync } from 'node:fs';
import { GeoRoutesClient, CalculateRoutesCommand } from '@aws-sdk/client-geo-routes';
import { fromIni } from '@aws-sdk/credential-providers';
import { segmentRoute } from '@kohra/core';

const FROM = { lat: 28.6139, lon: 77.2090, label: 'Delhi' }, TO = { lat: 26.8467, lon: 80.9462, label: 'Lucknow' };
const DAY1 = '2026-01-08', DAY2 = '2026-01-09';
const STATIONS = ['VIDP', 'VIAG', 'VILK'];
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

const geo = new GeoRoutesClient({ region: 'ap-south-1', credentials: fromIni({ profile: 'kohra' }) });
const r = await geo.send(new CalculateRoutesCommand({
  Origin: [FROM.lon, FROM.lat], Destination: [TO.lon, TO.lat], TravelMode: 'Truck', LegGeometryFormat: 'Simple',
}));
const raw = (r.Routes![0].Legs![0].Geometry!.LineString ?? []) as [number, number][];
const route = raw.filter((_, i) => i % 10 === 0 || i === raw.length - 1); // thin 3.9k points -> ~400, plenty for 5 km segments
const routeMinutes = Math.round(r.Routes![0].Summary!.Duration! / 60);
const segs = segmentRoute(route, routeMinutes);

const cellKey = (lat: number, lon: number) => `${lat.toFixed(1)},${lon.toFixed(1)}`;
const cells = [...new Map(segs.map(s => [cellKey(s.lat, s.lon), { lat: +s.lat.toFixed(1), lon: +s.lon.toFixed(1) }])).entries()];
const grid: Record<string, unknown> = {};
for (let i = 0; i < cells.length; i += 40) {
  const batch = cells.slice(i, i + 40);
  const u = new URL('https://historical-forecast-api.open-meteo.com/v1/forecast');
  u.search = new URLSearchParams({
    latitude: batch.map(([, c]) => c.lat).join(','), longitude: batch.map(([, c]) => c.lon).join(','),
    start_date: DAY1, end_date: DAY2, models: 'ecmwf_ifs', timezone: 'GMT',
    hourly: 'visibility,relative_humidity_2m,temperature_2m,dew_point_2m,wind_speed_10m',
  }).toString();
  const res = await fetch(u); if (!res.ok) throw new Error(`open-meteo ${res.status} ${await res.text()}`);
  const body = await res.json(); const arr = Array.isArray(body) ? body : [body];
  arr.forEach((b: any, j: number) => {
    const [key, c] = batch[j];
    grid[key] = { ...c, hourly: { time: b.hourly.time, visibility: b.hourly.visibility, rh: b.hourly.relative_humidity_2m,
      t: b.hourly.temperature_2m, td: b.hourly.dew_point_2m, wind: b.hourly.wind_speed_10m } };
  });
  await sleep(300);
}

const metars: Record<string, { lat: number; lon: number; obs: { time: string; rawOb: string }[] }> = {};
for (const st of STATIONS) {
  const u = `https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?station=${st}&data=metar&year1=2026&month1=1&day1=8&year2=2026&month2=1&day2=10&tz=Etc/UTC&format=onlycomma&latlon=yes`;
  const txt = await (await fetch(u)).text();
  const [head, ...rows] = txt.trim().split('\n');
  const h = head.split(',');
  const iv = h.indexOf('valid'), ilat = h.indexOf('lat'), ilon = h.indexOf('lon'), im = h.indexOf('metar');
  const obs = rows.map(l => l.split(',')).map(c => ({ time: new Date(c[iv].replace(' ', 'T') + 'Z').toISOString(), rawOb: c.slice(im).join(',') }));
  const first = rows[0]?.split(',');
  metars[st] = { lat: Number(first?.[ilat]), lon: Number(first?.[ilon]), obs };
  await sleep(500);
}

const out = { id: '2026-01-08_delhi-lucknow', from: FROM, to: TO, startUtc: `${DAY1}T12:00:00Z`, endUtc: `${DAY2}T06:00:00Z`,
  route, routeMinutes, grid, metars, credits: 'Weather: Open-Meteo.com (CC BY 4.0), ECMWF IFS. METAR: Iowa Environmental Mesonet. Route: Amazon Location Service.' };
writeFileSync(new URL('../data/nights/2026-01-08_delhi-lucknow.json', import.meta.url), JSON.stringify(out));
console.log({ routePts: route.length, routeMinutes, segs: segs.length, cells: cells.length, metars: Object.fromEntries(Object.entries(metars).map(([k, v]) => [k, v.obs.length])) });
