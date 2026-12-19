import { test, expect } from 'vitest';
import { segmentRoute } from '@kohra/core';
import { routeFeatures, CAT_COLOR } from './routeGeo';

const segs = segmentRoute([[77.2, 28.6], [77.2, 29.05]], 60).map((s, i) => ({ ...s, fused: { category: i === 3 ? 'VERY_DENSE' : 'CLEAR', source: 'ESTIMATE', tags: [] } })) as any;
test('one coloured line piece per segment gap, coloured by the worse end', () => {
  const fc = routeFeatures(segs);
  expect(fc.features).toHaveLength(segs.length - 1);
  expect(fc.features[2].properties.color).toBe(CAT_COLOR.VERY_DENSE);
  expect(fc.features[3].properties.color).toBe(CAT_COLOR.VERY_DENSE);
  expect(fc.features[0].properties.color).toBe(CAT_COLOR.CLEAR);
});
test('unscanned segments are grey, not "clear"', () => {
  const fc = routeFeatures(segmentRoute([[77.2, 28.6], [77.2, 28.7]], 10) as any);
  expect(fc.features[0].properties.color).toBe(CAT_COLOR.UNKNOWN);
});

test('worst on route counts "no data" above clear, so a mostly unknown route never reads "Clear"', async () => {
  const { worstSegment } = await import('./routeGeo');
  const s = (category: string) => ({ idx: 0, lat: 0, lon: 0, km: 0, etaOffsetMin: 0, fused: { category, source: 'NONE', tags: [] } }) as any;
  expect(worstSegment([s('CLEAR'), s('UNKNOWN'), s('CLEAR')])?.fused?.category).toBe('UNKNOWN');
  expect(worstSegment([s('UNKNOWN'), s('DENSE')])?.fused?.category).toBe('DENSE');
  expect(worstSegment([])).toBeUndefined();
});
