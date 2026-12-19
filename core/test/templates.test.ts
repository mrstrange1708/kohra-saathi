import { test, expect } from 'vitest';
import { TEMPLATES, render, SOURCE_LABEL, TEMPLATE_KEYS, placeholders } from '../src/templates.js';

const ALL = ['hi', 'pa', 'bn', 'ta', 'te', 'mr', 'gu', 'kn', 'ml', 'ur'] as const;
test('every alert is hand-written in all 10 languages with exactly the same placeholders as Hindi', () => {
  for (const l of ALL) for (const k of TEMPLATE_KEYS) {
    expect((TEMPLATES as any)[l]?.[k], `${l}.${k}`).toBeTruthy();
    expect(placeholders((TEMPLATES as any)[l][k]).sort(), `${l}.${k}`).toEqual(placeholders(TEMPLATES.hi[k]).sort());
  }
});
test('source labels and the IMD band exist in every language', async () => {
  const { visText } = await import('../src/templates.js');
  for (const l of ALL) {
    for (const s of ['MEASURED', 'OFFICIAL', 'ESTIMATE', 'NONE'] as const) expect((SOURCE_LABEL as any)[l]?.[s], `${l}.${s}`).toBeTruthy();
    expect(visText({ category: 'DENSE', source: 'OFFICIAL', tags: ['OFFICIAL'] }, l as any), l).toContain('200');
  }
});
test('asLang falls back to Hindi for anything unknown', async () => {
  const { asLang } = await import('../src/templates.js');
  expect(asLang('ta')).toBe('ta'); expect(asLang('xx')).toBe('hi'); expect(asLang('toString')).toBe('hi'); expect(asLang(undefined)).toBe('hi');
});
test('render fills every placeholder and keeps the numbers', () => {
  const t = render('hi', 'stopAhead', { km: 12, vis: 40, source: SOURCE_LABEL.hi.MEASURED, stop: 'X', stopKm: 6 });
  expect(t).not.toContain('{');
  for (const n of ['12', '40', '6']) expect(t).toContain(n);
});
test('owner permission names the owner', () => expect(render('pa', 'ownerApproved', { owner: 'Ramesh' })).toContain('Ramesh'));
test('render throws on a missing var', () => expect(() => render('hi', 'stopAhead', { km: 1 })).toThrow(/vis/));
test('driver copy has no English words outside placeholders', () => {
  for (const l of ALL) for (const k of TEMPLATE_KEYS)
    expect((TEMPLATES as any)[l][k].replace(/\{\w+\}/g, ''), `${l}.${k}`).not.toMatch(/[A-Za-z]{2,}/);
});
test('source labels exist for both languages', () => { for (const l of ['hi', 'pa'] as const) for (const s of ['MEASURED', 'ESTIMATE', 'NONE'] as const) expect(SOURCE_LABEL[l][s]).toBeTruthy(); });

test('visText: the number when we have one, the IMD band when only an official warning', async () => {
  const { visText } = await import('../src/templates.js');
  expect(visText({ category: 'DENSE', visM: 120, source: 'MEASURED', tags: [] }, 'hi')).toBe('120 मीटर');
  expect(visText({ category: 'DENSE', source: 'OFFICIAL', tags: ['OFFICIAL'] }, 'hi')).toBe('200 मीटर से कम');
  expect(visText({ category: 'MODERATE', source: 'OFFICIAL', tags: ['OFFICIAL'] }, 'pa')).toBe('500 ਮੀਟਰ ਤੋਂ ਘੱਟ');
  expect(visText({ category: 'DENSE', source: 'OFFICIAL', tags: ['OFFICIAL'] }, 'en')).toBe('under 200 m');
  expect(visText({ category: 'UNKNOWN', source: 'NONE', tags: [] }, 'hi')).toBe('?');
});

test('the unit is said once, inside the visibility phrase, in every language (QA: "500 से कम मीटर")', async () => {
  const { visText, metres, UNIT } = await import('../src/templates.js');
  for (const l of ALL) {
    const band = visText({ category: 'MODERATE', source: 'ESTIMATE', tags: [] }, l);
    for (const vis of [band, metres(120, l)]) {
      const t = render(l, 'headsUp', { km: 5, vis, source: 'x', speed: 40 });
      expect(t, l).toContain(vis);
      expect(t, `${l}: ${t}`).not.toContain(`${vis} ${UNIT[l]}`); // unit said once, inside the phrase
    }
  }
  expect(metres(13500, 'ta')).toBe('13500 மீட்டர்');
});
