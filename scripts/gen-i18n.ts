// Translate the Hindi driver UI into 8 more Indian languages with Amazon Translate (run once at build time).
import { writeFileSync } from 'node:fs';
import { TranslateClient, TranslateTextCommand } from '@aws-sdk/client-translate';
import { fromIni } from '@aws-sdk/credential-providers';
import { UI_HI } from '../web/src/i18n.base.ts';

const tr = new TranslateClient({ region: 'ap-south-1', credentials: fromIni({ profile: 'kohra' }) });
const out: Record<string, Record<string, string>> = {};
for (const lang of ['bn', 'ta', 'te', 'mr', 'gu', 'kn', 'ml', 'ur']) {
  out[lang] = {};
  for (const [k, v] of Object.entries(UI_HI)) {
    const r = await tr.send(new TranslateTextCommand({ Text: v.replace(/\{(\w+)\}/g, '__$1__'), SourceLanguageCode: 'hi', TargetLanguageCode: lang }));
    out[lang][k] = r.TranslatedText!.replace(/__(\w+)__/g, '{$1}');
  }
  console.log(lang, out[lang].veryDense);
}
writeFileSync(new URL('../web/src/i18n.generated.json', import.meta.url), JSON.stringify(out, null, 1));
