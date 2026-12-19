import { severity, type Category, type Segment } from '@kohra/core';

export const CAT_COLOR: Record<Category, string> = {
  CLEAR: '#2db56a', SHALLOW: '#9fb3c2', MODERATE: '#ffb400', DENSE: '#ff7a1a', VERY_DENSE: '#e1251b', UNKNOWN: '#8a97a3',
};
const cat = (s: Segment): Category => s.fused?.category ?? 'UNKNOWN';

/** Route as coloured pieces: each gap between two segment points takes the worse of its two ends. */
export function routeFeatures(segs: Segment[]) {
  return {
    type: 'FeatureCollection' as const,
    features: segs.slice(1).map((b, i) => {
      const a = segs[i], worse = severity(cat(a)) >= severity(cat(b)) && cat(a) !== 'UNKNOWN' ? cat(a) : cat(b);
      const c: Category = !a.fused || !b.fused ? 'UNKNOWN' : worse;
      return { type: 'Feature' as const, properties: { color: CAT_COLOR[c], category: c },
        geometry: { type: 'LineString' as const, coordinates: [[a.lon, a.lat], [b.lon, b.lat]] } };
    }),
  };
}

/** Owner's "Worst on route": no data ranks above clear (unknown means caution, never "Clear"). */
const RANK = ['CLEAR', 'UNKNOWN', 'SHALLOW', 'MODERATE', 'DENSE', 'VERY_DENSE'];
export const worstSegment = (segs: Segment[]) =>
  segs.filter(s => s.fused).reduce<Segment | undefined>((w, s) => (!w || RANK.indexOf(s.fused!.category) > RANK.indexOf(w.fused!.category) ? s : w), undefined);
