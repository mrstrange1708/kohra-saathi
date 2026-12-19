import { test, expect } from 'vitest';
import { UI, LANGS, UI_KEYS, t } from './i18n';

test('every UI key exists for every driver language', () => {
  for (const l of LANGS) for (const k of UI_KEYS) expect(UI[l.code]?.[k], `${l.code}.${k}`).toBeTruthy();
});
test('every language is hand-written: no English-only strings, no mangled placeholders, same placeholders as Hindi', () => {
  const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
  for (const l of LANGS) for (const k of UI_KEYS) {
    const s = UI[l.code][k];
    expect(s, `${l.code}.${k}`).not.toMatch(/^[A-Za-z0-9 .,!?'’()\-:/{}]+$/);
    expect(s, `${l.code}.${k}`).not.toMatch(/__/);
    expect(ph(s), `${l.code}.${k}`).toEqual(ph(UI.hi[k]));
  }
});
test('safety words are the hand-checked ones (QA: machine translation said "wait" for stop, "walk" for go)', () => {
  expect(UI.ta.stopNow).toBe('நிறுத்துங்கள்');
  expect(UI.ta.goNow).toBe('இப்போது ஓட்டலாம்');
  expect(UI.ta.kmAhead).toBe('{km} கிமீ முன்னால்');
  expect(UI.bn.stopNow).toBe('থামুন');
  expect(UI.ur.goNow).toBe('اب چل سکتے ہو');
});
test('language picker shows each language in its own script', () => {
  expect(LANGS.map(l => l.native)).toEqual(['हिन्दी', 'ਪੰਜਾਬੀ', 'বাংলা', 'தமிழ்', 'తెలుగు', 'मराठी', 'ગુજરાતી', 'ಕನ್ನಡ', 'മലയാളം', 'اردو']);
});
test('t() fills placeholders', () => expect(t('hi', 'kmAhead', { km: 12 })).toContain('12'));
