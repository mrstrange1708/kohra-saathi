import { test, expect } from 'vitest';
import { TEMPLATES, render, SOURCE_LABEL, TEMPLATE_KEYS, placeholders } from '../src/templates.js';

test('every key exists in hi and pa with the same placeholders', () => {
  for (const k of TEMPLATE_KEYS) {
    expect(TEMPLATES.hi[k], `hi.${k}`).toBeTruthy();
    expect(TEMPLATES.pa[k], `pa.${k}`).toBeTruthy();
    expect(placeholders(TEMPLATES.pa[k]).sort()).toEqual(placeholders(TEMPLATES.hi[k]).sort());
  }
});
test('render fills every placeholder and keeps the numbers', () => {
  const t = render('hi', 'stopAhead', { km: 12, vis: 40, source: SOURCE_LABEL.hi.MEASURED, stop: 'X', stopKm: 6 });
  expect(t).not.toContain('{');
  for (const n of ['12', '40', '6']) expect(t).toContain(n);
});
test('owner permission names the owner', () => expect(render('pa', 'ownerApproved', { owner: 'Ramesh' })).toContain('Ramesh'));
test('render throws on a missing var', () => expect(() => render('hi', 'stopAhead', { km: 1 })).toThrow(/vis/));
test('driver copy has no English words outside placeholders', () => {
  for (const l of ['hi', 'pa'] as const) for (const k of TEMPLATE_KEYS)
    expect(TEMPLATES[l][k].replace(/\{\w+\}/g, ''), `${l}.${k}`).not.toMatch(/[A-Za-z]{2,}/);
});
test('source labels exist for both languages', () => { for (const l of ['hi', 'pa'] as const) for (const s of ['MEASURED', 'ESTIMATE', 'NONE'] as const) expect(SOURCE_LABEL[l][s]).toBeTruthy(); });

test('visText: the number when we have one, the IMD band when only an official warning', async () => {
  const { visText } = await import('../src/templates.js');
  expect(visText({ category: 'DENSE', visM: 120, source: 'MEASURED', tags: [] }, 'hi')).toBe('120');
  expect(visText({ category: 'DENSE', source: 'OFFICIAL', tags: ['OFFICIAL'] }, 'hi')).toBe('200 से कम');
  expect(visText({ category: 'MODERATE', source: 'OFFICIAL', tags: ['OFFICIAL'] }, 'pa')).toBe('500 ਤੋਂ ਘੱਟ');
  expect(visText({ category: 'DENSE', source: 'OFFICIAL', tags: ['OFFICIAL'] }, 'en')).toBe('under 200');
  expect(visText({ category: 'UNKNOWN', source: 'NONE', tags: [] }, 'hi')).toBe('?');
});
