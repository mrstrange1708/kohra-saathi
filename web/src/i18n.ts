import { UI_HI, UI_PA, type UIKey } from './i18n.base';
import generated from './i18n.generated.json';
import type { Lang } from '@kohra/core';

export const LANGS: { code: Lang; native: string; bcp47: string }[] = [
  { code: 'hi', native: 'हिन्दी', bcp47: 'hi-IN' }, { code: 'pa', native: 'ਪੰਜਾਬੀ', bcp47: 'pa-IN' }, { code: 'bn', native: 'বাংলা', bcp47: 'bn-IN' },
  { code: 'ta', native: 'தமிழ்', bcp47: 'ta-IN' }, { code: 'te', native: 'తెలుగు', bcp47: 'te-IN' }, { code: 'mr', native: 'मराठी', bcp47: 'mr-IN' },
  { code: 'gu', native: 'ગુજરાતી', bcp47: 'gu-IN' }, { code: 'kn', native: 'ಕನ್ನಡ', bcp47: 'kn-IN' }, { code: 'ml', native: 'മലയാളം', bcp47: 'ml-IN' },
  { code: 'ur', native: 'اردو', bcp47: 'ur-IN' },
];
export const UI_KEYS = Object.keys(UI_HI) as UIKey[];
export const UI: Record<Lang, Record<UIKey, string>> = { hi: UI_HI, pa: UI_PA, ...(generated as Record<string, Record<UIKey, string>>) } as never;
export const MACHINE = new Set<Lang>(['bn', 'ta', 'te', 'mr', 'gu', 'kn', 'ml', 'ur']);
export const t = (l: Lang, k: UIKey, vars: Record<string, string | number> = {}) =>
  (UI[l]?.[k] ?? UI_HI[k]).replace(/\{(\w+)\}/g, (_, v) => String(vars[v] ?? ''));
export type { UIKey };
