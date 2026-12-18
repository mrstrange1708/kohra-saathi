import { test, expect } from 'vitest';
import { segmentRoute } from '../src/route.js';
import { hazardAhead, recovered, leaveAfter } from '../src/ahead.js';
import type { Category, Segment } from '../src/types.js';

const segs = segmentRoute([[77.2, 28.6], [77.2, 29.05]], 60);
const f = (c: Category, visM?: number) => ({ category: c, visM, source: 'ESTIMATE' as const, tags: [] });
const withFog = (i: number, c: Category, v = 40): Segment[] => segs.map(s => ({ ...s, fused: s.idx === i ? f(c, v) : f('CLEAR', 5000) }));

test('very dense 30 km ahead starts an incident', () =>
  expect(hazardAhead(withFog(6, 'VERY_DENSE'), 0)).toMatchObject({ kind: 'INCIDENT', segIdx: 6, kmAhead: 30 }));
test('outside both 40 km and 45 min -> nothing', () => expect(hazardAhead(withFog(10, 'VERY_DENSE'), 0)).toBeNull());
test('single dense -> heads-up only', () => expect(hazardAhead(withFog(4, 'DENSE', 120), 0)).toMatchObject({ kind: 'HEADS_UP', segIdx: 4 }));
test('dense on 3 consecutive segments -> incident at the first', () => {
  const d = segs.map(s => ({ ...s, fused: [3, 4, 5].includes(s.idx) ? f('DENSE', 120) : f('CLEAR', 5000) }));
  expect(hazardAhead(d, 0)).toMatchObject({ kind: 'INCIDENT', segIdx: 3 });
});
test('fog behind the driver is ignored', () => expect(hazardAhead(withFog(2, 'VERY_DENSE'), 20)).toBeNull());
test('no GPS yet (km 0) still sees fog ahead', () => expect(hazardAhead(withFog(3, 'VERY_DENSE'), 0)).not.toBeNull());
test('missing data ahead is a caution heads-up, never silence', () =>
  expect(hazardAhead(segs.map(s => ({ ...s, fused: s.idx === 2 ? f('UNKNOWN') : f('CLEAR', 5000) })), 0)).toMatchObject({ kind: 'HEADS_UP', segIdx: 2 }));
test('incident beats an earlier heads-up', () => {
  const d = segs.map(s => ({ ...s, fused: s.idx === 1 ? f('MODERATE', 300) : s.idx === 5 ? f('VERY_DENSE', 30) : f('CLEAR', 5000) }));
  expect(hazardAhead(d, 0)).toMatchObject({ kind: 'INCIDENT', segIdx: 5 });
});

const scan = (v: number) => segs.map(s => ({ ...s, fused: f(v >= 200 ? 'MODERATE' : 'DENSE', v) }));
test('recovered after two clear-enough scans', () => expect(recovered([scan(300), scan(250)], 0)).toBe(true));
test('not recovered if one scan still dense', () => expect(recovered([scan(150), scan(250)], 0)).toBe(false));
test('not recovered with only one scan', () => expect(recovered([scan(500)], 0)).toBe(false));
test('fog beyond 25 km does not block recovery', () =>
  expect(recovered([withFog(8, 'VERY_DENSE', 30), withFog(8, 'VERY_DENSE', 30)].map(s => s.map(x => x.idx === 8 ? x : { ...x, fused: f('CLEAR', 5000) })), 0)).toBe(true));

test('leaveAfter: now if the road is clear', () => expect(leaveAfter(() => withFog(0, 'CLEAR', 5000), '2026-01-08T18:00:00.000Z')).toBe('2026-01-08T18:00:00.000Z'));
test('leaveAfter: first 30-min slot that avoids the fog', () => {
  const byHour = (h: number) => h < 3 ? withFog(5, 'VERY_DENSE') : withFog(5, 'CLEAR', 5000); // seg 5 reached 30 min after leaving
  expect(leaveAfter(byHour, '2026-01-08T18:00:00.000Z')).toBe('2026-01-08T20:30:00.000Z');
});
test('leaveAfter: null when fog lasts beyond 8 h', () => expect(leaveAfter(() => withFog(5, 'VERY_DENSE'), '2026-01-08T18:00:00.000Z')).toBeNull());
