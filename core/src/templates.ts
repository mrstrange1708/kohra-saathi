import type { Fused } from './types.js';
import type { Source } from './types.js';

export const TEMPLATE_KEYS = ['headsUp', 'stopAhead', 'ownerApproved', 'notStopped', 'resume', 'noStop', 'dataMissing'] as const;
export type TemplateKey = (typeof TEMPLATE_KEYS)[number];
type Book = Record<TemplateKey, string>;

/** Hand-written driver copy (spec §4.5, §4.8). Other languages are machine-translated from `hi`. */
export const TEMPLATES: Record<'hi' | 'pa', Book> = {
  hi: {
    headsUp: 'आगे {km} किलोमीटर पर कोहरा है, {vis} मीटर ({source})। रफ़्तार {speed} किलोमीटर प्रति घंटा रखिए, फ़ॉग लाइट जलाइए।',
    stopAhead: 'आगे {km} किलोमीटर पर बहुत घना कोहरा है, {vis} मीटर ({source})। {stop} पर रुक जाइए, {stopKm} किलोमीटर।',
    ownerApproved: '{owner} जी ने कहा है, रुक जाओ, देरी की चिंता मत करो।',
    notStopped: 'कृपया रुक जाइए। आगे बहुत घना कोहरा है। {stop} {stopKm} किलोमीटर पर है।',
    resume: 'कोहरा कम हो गया है ({vis} मीटर)। अब चल सकते हो, {speed} किलोमीटर प्रति घंटा तक।',
    noStop: 'अगले ले-बाय में पूरी तरह साइड में रुकिए, हैज़र्ड लाइट जलाइए, हाईवे पर मत रुकिए।',
    dataMissing: 'आगे {km} किलोमीटर पर कोहरे की जानकारी नहीं मिल रही। सावधानी से, {speed} किलोमीटर प्रति घंटा तक चलिए।',
  },
  pa: {
    headsUp: "ਅੱਗੇ {km} ਕਿਲੋਮੀਟਰ 'ਤੇ ਧੁੰਦ ਹੈ, {vis} ਮੀਟਰ ({source})। ਰਫ਼ਤਾਰ {speed} ਕਿਲੋਮੀਟਰ ਪ੍ਰਤੀ ਘੰਟਾ ਰੱਖੋ, ਫੌਗ ਲਾਈਟ ਜਗਾਓ।",
    stopAhead: "ਅੱਗੇ {km} ਕਿਲੋਮੀਟਰ 'ਤੇ ਬਹੁਤ ਸੰਘਣੀ ਧੁੰਦ ਹੈ, {vis} ਮੀਟਰ ({source})। {stop} 'ਤੇ ਰੁਕ ਜਾਓ, {stopKm} ਕਿਲੋਮੀਟਰ।",
    ownerApproved: '{owner} ਜੀ ਨੇ ਕਿਹਾ ਹੈ, ਰੁਕ ਜਾਓ, ਦੇਰੀ ਦੀ ਚਿੰਤਾ ਨਾ ਕਰੋ।',
    notStopped: "ਕਿਰਪਾ ਕਰਕੇ ਰੁਕ ਜਾਓ। ਅੱਗੇ ਬਹੁਤ ਸੰਘਣੀ ਧੁੰਦ ਹੈ। {stop} {stopKm} ਕਿਲੋਮੀਟਰ 'ਤੇ ਹੈ।",
    resume: 'ਧੁੰਦ ਘੱਟ ਹੋ ਗਈ ਹੈ ({vis} ਮੀਟਰ)। ਹੁਣ ਚੱਲ ਸਕਦੇ ਹੋ, {speed} ਕਿਲੋਮੀਟਰ ਪ੍ਰਤੀ ਘੰਟਾ ਤੱਕ।',
    noStop: "ਅਗਲੇ ਲੇ-ਬਾਏ ਵਿੱਚ ਪੂਰੀ ਤਰ੍ਹਾਂ ਸਾਈਡ 'ਤੇ ਰੁਕੋ, ਹੈਜ਼ਰਡ ਲਾਈਟ ਜਗਾਓ, ਹਾਈਵੇ 'ਤੇ ਨਾ ਰੁਕੋ।",
    dataMissing: "ਅੱਗੇ {km} ਕਿਲੋਮੀਟਰ 'ਤੇ ਧੁੰਦ ਦੀ ਜਾਣਕਾਰੀ ਨਹੀਂ ਮਿਲ ਰਹੀ। ਸਾਵਧਾਨੀ ਨਾਲ, {speed} ਕਿਲੋਮੀਟਰ ਪ੍ਰਤੀ ਘੰਟਾ ਤੱਕ ਚੱਲੋ।",
  },
};

export const SOURCE_LABEL: Record<'hi' | 'pa', Record<Source, string>> = {
  hi: { MEASURED: 'हवाई अड्डे पर मापा गया', OFFICIAL: 'सरकारी चेतावनी', ESTIMATE: 'अनुमान', NONE: 'जानकारी नहीं' },
  pa: { MEASURED: "ਹਵਾਈ ਅੱਡੇ 'ਤੇ ਮਾਪਿਆ", OFFICIAL: 'ਸਰਕਾਰੀ ਚੇਤਾਵਨੀ', ESTIMATE: 'ਅੰਦਾਜ਼ਾ', NONE: 'ਜਾਣਕਾਰੀ ਨਹੀਂ' },
};

export const placeholders = (t: string) => [...t.matchAll(/\{(\w+)\}/g)].map(m => m[1]);

export function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => {
    if (vars[k] === undefined) throw new Error(`missing template var: ${k}`);
    return String(vars[k]);
  });
}

export const render = (lang: 'hi' | 'pa', key: TemplateKey, vars: Record<string, string | number>) => fill(TEMPLATES[lang][key], vars);

/** Visibility words for a template: the number if we have one, else IMD's band for an official warning ("under 200 m"), else "?". */
const BAND_MAX: Partial<Record<Fused['category'], number>> = { VERY_DENSE: 50, DENSE: 200, MODERATE: 500, SHALLOW: 1000 };
const UNDER = { hi: (n: number) => `${n} से कम`, pa: (n: number) => `${n} ਤੋਂ ਘੱਟ`, en: (n: number) => `under ${n}` };
export function visText(f: Fused, lang: 'hi' | 'pa' | 'en'): string {
  if (f.visM !== undefined) return String(Math.round(f.visM));
  const n = BAND_MAX[f.category];
  return n ? UNDER[lang](n) : '?';
}
