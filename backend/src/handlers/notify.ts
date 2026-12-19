import { createHash } from 'node:crypto';
import { TEMPLATES, fill, placeholders, type TemplateKey } from '@kohra/core';

export const OWNER_TEXT = {
  askOwner: '{driver} is {km} km from very dense fog ({vis} m). Allow the stop? Delivery will be late until the fog lifts.',
  ownerSilent: 'No answer from you in time. {driver} was told to stop anyway (safety first).',
  notStopped: '{driver} has not stopped yet. Fog ahead is {vis} m.',
  stopped: '{driver} stopped safely at {stop}.',
  resumed: 'Fog lifted ({vis} m). {driver} is moving again.',
} as const;
export type OwnerKey = keyof typeof OWNER_TEXT;

export interface NotifyEvent { tripId: string; to: 'driver' | 'owner'; key: TemplateKey | OwnerKey; vars: Record<string, string | number> }
export interface NotifyDeps {
  getTrip: (id: string) => Promise<any>;
  putAlert: (tripId: string, alert: Record<string, unknown>) => Promise<unknown>;
  synth: (text: string) => Promise<Buffer>;
  audio: { exists: (key: string) => Promise<boolean>; put: (key: string, body: Buffer) => Promise<unknown> };
  translate: (text: string, target: string) => Promise<string>;
  tplCache: { get: (k: string) => Promise<string | undefined>; put: (k: string, v: string) => Promise<unknown> };
  push: (subs: any[], payload: Record<string, unknown>) => Promise<unknown>;
  apiUrl: string;
  now: () => Date;
}

const NAMES = new Map(Object.values(TEMPLATES.hi).flatMap(placeholders).map(n => [n.toUpperCase(), n]));
export const protect = (t: string) => t.replace(/\{(\w+)\}/g, (_, k: string) => `__${k.toUpperCase()}__`);
export const unprotect = (t: string) => t.replace(/__([A-Z]+)__/g, (m, k: string) => (NAMES.has(k) ? `{${NAMES.get(k)}}` : m));

async function driverTemplate(lang: string, key: TemplateKey, d: NotifyDeps): Promise<{ tpl: string; mt: boolean }> {
  if (lang === 'hi' || lang === 'pa') return { tpl: TEMPLATES[lang][key], mt: false };
  const ck = `${lang}#${key}`;
  const cached = await d.tplCache.get(ck);
  if (cached) return { tpl: cached, mt: true };
  const tpl = unprotect(await d.translate(protect(TEMPLATES.hi[key]), lang));
  await d.tplCache.put(ck, tpl);
  return { tpl, mt: true };
}

async function voice(text: string, d: NotifyDeps): Promise<string | undefined> {
  const hash = createHash('sha1').update(`kajal-neural|${text}`).digest('hex');
  const key = `audio/${hash}.mp3`;
  try {
    if (!(await d.audio.exists(key))) await d.audio.put(key, await d.synth(text));
    return `${d.apiUrl}/audio/${hash}.mp3`;
  } catch (e) { console.warn(JSON.stringify({ msg: 'polly failed; device TTS will speak', err: String(e) })); return undefined; }
}

export async function notify(e: NotifyEvent, d: NotifyDeps) {
  const trip = await d.getTrip(e.tripId);
  const at = d.now().toISOString();
  let text: string, audioUrl: string | undefined, machineTranslated = false, lang = 'en';
  if (e.to === 'owner') text = fill(OWNER_TEXT[e.key as OwnerKey], e.vars);
  else {
    lang = trip.lang;
    const { tpl, mt } = await driverTemplate(lang, e.key as TemplateKey, d);
    text = fill(tpl, e.vars); machineTranslated = mt;
    // Polly has Hindi voices only: Hindi drivers hear their text; Punjabi drivers hear the Hindi rendering (spec §4.8).
    if (lang === 'hi' || lang === 'pa') audioUrl = await voice(lang === 'hi' ? text : fill(TEMPLATES.hi[e.key as TemplateKey], e.vars), d);
  }
  const alert = { at, to: e.to, key: e.key, text, lang, machineTranslated, ...(audioUrl ? { audioUrl } : {}) };
  await d.putAlert(e.tripId, alert);
  // CloudWatch Embedded Metric Format: a metric from a log line, no PutMetricData call.
  console.log(JSON.stringify({ _aws: { Timestamp: Date.now(), CloudWatchMetrics: [{ Namespace: 'KohraSaathi', Dimensions: [['To', 'Key']], Metrics: [{ Name: 'AlertsSent', Unit: 'Count' }] }] },
    To: e.to, Key: e.key, AlertsSent: 1 }));
  const subs = e.to === 'owner' ? trip.ownerPushSubs : trip.pushSubs;
  if (subs?.length) await d.push(subs, { title: e.to === 'owner' ? 'Kohra Saathi' : 'कोहरा साथी', body: text, tripId: e.tripId, ...(e.to === 'owner' ? { url: '/owner' } : {}) }).catch(err => console.warn(JSON.stringify({ msg: 'push failed', err: String(err) })));
  return alert;
}

export async function handler(e: NotifyEvent) {
  const [{ PollyClient, SynthesizeSpeechCommand }, { S3Client, HeadObjectCommand, PutObjectCommand }, { TranslateClient, TranslateTextCommand }, db, wp] = await Promise.all([
    import('@aws-sdk/client-polly'), import('@aws-sdk/client-s3'), import('@aws-sdk/client-translate'), import('../lib/ddb.js'), import('../lib/push.js')]);
  const polly = new PollyClient({}), s3 = new S3Client({}), tr = new TranslateClient({}), Bucket = process.env.ASSETS_BUCKET!;
  return notify(e, {
    getTrip: db.getTrip,
    putAlert: (id, a) => db.putItem({ pk: `TRIP#${id}`, sk: `ALERT#${a.at}`, ...a, ttl: Math.floor(Date.now() / 1000) + 3 * 86400 }),
    synth: async text => {
      const r = await polly.send(new SynthesizeSpeechCommand({ Text: text, VoiceId: 'Kajal', Engine: 'neural', LanguageCode: 'hi-IN', OutputFormat: 'mp3' }));
      return Buffer.from(await r.AudioStream!.transformToByteArray());
    },
    audio: {
      exists: async Key => { try { await s3.send(new HeadObjectCommand({ Bucket, Key })); return true; } catch { return false; } },
      put: (Key, Body) => s3.send(new PutObjectCommand({ Bucket, Key, Body, ContentType: 'audio/mpeg' })),
    },
    translate: async (Text, target) => (await tr.send(new TranslateTextCommand({ Text, SourceLanguageCode: 'hi', TargetLanguageCode: target }))).TranslatedText!,
    tplCache: { get: async k => (await db.getItem('TPL', k))?.text, put: (k, v) => db.putItem({ pk: 'TPL', sk: k, text: v }) },
    push: wp.sendPush,
    apiUrl: process.env.API_URL!,
    now: () => new Date(),
  });
}
