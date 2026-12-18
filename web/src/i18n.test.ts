import { test, expect } from 'vitest';
import { UI, LANGS, UI_KEYS, t } from './i18n';

test('every UI key exists for every driver language', () => {
  for (const l of LANGS) for (const k of UI_KEYS) expect(UI[l.code]?.[k], `${l.code}.${k}`).toBeTruthy();
});
test('hand-written Hindi and Punjabi have no English-only strings', () => {
  for (const l of ['hi', 'pa'] as const) for (const k of UI_KEYS) expect(UI[l][k], `${l}.${k}`).not.toMatch(/^[A-Za-z0-9 .,!?'’()\-:/{}]+$/);
});
test('language picker shows each language in its own script', () => {
  expect(LANGS.map(l => l.native)).toEqual(['हिन्दी', 'ਪੰਜਾਬੀ', 'বাংলা', 'தமிழ்', 'తెలుగు', 'मराठी', 'ગુજરાતી', 'ಕನ್ನಡ', 'മലയാളം', 'اردو']);
});
test('t() fills placeholders', () => expect(t('hi', 'kmAhead', { km: 12 })).toContain('12'));
