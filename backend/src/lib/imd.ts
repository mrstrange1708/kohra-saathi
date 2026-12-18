/** IMD highway fog warnings (Official layer). day1_color: 1 red (warning), 2 orange (alert), 3 yellow, 4 green. Only 1 and 2 escalate. */
const URL = 'https://dss.imd.gov.in/dwr_img/GIS/fogwarningportal/highway_line_fog_warning.geojson';
const NEAR_KM = 2;
type Color = 1 | 2;
type Line = { color: Color; pts: [number, number][] };

/** Distance in km from p to segment ab, on a local flat projection (fine at 2 km). */
function segKm(p: [number, number], a: [number, number], b: [number, number]) {
  const k = Math.cos((p[1] * Math.PI) / 180) * 111.32;
  const [px, py, ax, ay, bx, by] = [p[0] * k, p[1] * 110.57, a[0] * k, a[1] * 110.57, b[0] * k, b[1] * 110.57];
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

export function imdLookup(fc: { type?: string; features: any[] }) {
  const lines: Line[] = fc.features
    .filter(f => (f.properties?.day1_color === 1 || f.properties?.day1_color === 2) && /LineString/.test(f.geometry?.type))
    .flatMap(f => (f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates).map((pts: [number, number][]) => ({ color: f.properties.day1_color, pts })));
  return (s: { lat: number; lon: number }): Color | undefined => {
    let best: Color | undefined;
    const p: [number, number] = [s.lon, s.lat];
    for (const l of lines) {
      if (best === 1 || (best && l.color >= best)) continue;
      for (let i = 1; i < l.pts.length; i++) if (segKm(p, l.pts[i - 1], l.pts[i]) <= NEAR_KM) { best = l.color; break; }
    }
    return best;
  };
}

// ponytail: per-container cache, 1 h. IMD issues once a day; a cold start refetches 10 MB.
let cache: { at: number; fn: ReturnType<typeof imdLookup> } | undefined;
export async function getImd(now = Date.now()) {
  if (cache && now - cache.at < 36e5) return cache.fn;
  const r = await fetch(URL, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`imd ${r.status}`);
  cache = { at: now, fn: imdLookup(await r.json()) };
  return cache.fn;
}
