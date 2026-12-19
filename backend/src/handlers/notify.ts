import { createHash } from 'node:crypto';
import { TEMPLATES, asLang, fill, type TemplateKey } from '@kohra/core';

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
  push: (subs: any[], payload: Record<string, unknown>) => Promise<unknown>;
  apiUrl: string;
  now: () => Date;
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
  let text: string, audioUrl: string | undefined, lang: string = 'en';
  if (e.to === 'owner') text = fill(OWNER_TEXT[e.key as OwnerKey], e.vars);
  else {
    const l = asLang(trip.lang); lang = l;
    // Every driver alert is hand-written in all 10 languages: safety text is never machine-translated.
    text = fill(TEMPLATES[l][e.key as TemplateKey], e.vars);
    // Polly has Hindi voices only: Hindi drivers hear their text; Punjabi drivers hear the Hindi rendering (spec §4.8).
    if (l === 'hi' || l === 'pa') audioUrl = await voice(l === 'hi' ? text : fill(TEMPLATES.hi[e.key as TemplateKey], e.vars), d);
  }
  const alert = { at, to: e.to, key: e.key, text, lang, ...(audioUrl ? { audioUrl } : {}) };
  await d.putAlert(e.tripId, alert);
  // CloudWatch Embedded Metric Format: a metric from a log line, no PutMetricData call.
  console.log(JSON.stringify({ _aws: { Timestamp: Date.now(), CloudWatchMetrics: [{ Namespace: 'KohraSaathi', Dimensions: [['To', 'Key']], Metrics: [{ Name: 'AlertsSent', Unit: 'Count' }] }] },
    To: e.to, Key: e.key, AlertsSent: 1 }));
  const subs = e.to === 'owner' ? trip.ownerPushSubs : trip.pushSubs;
  if (subs?.length) await d.push(subs, { title: lang === 'hi' ? 'कोहरा साथी' : 'Kohra Saathi', body: text, tripId: e.tripId, ...(e.to === 'owner' ? { url: '/owner' } : {}) }).catch(err => console.warn(JSON.stringify({ msg: 'push failed', err: String(err) })));
  return alert;
}

export async function handler(e: NotifyEvent) {
  const [{ PollyClient, SynthesizeSpeechCommand }, { S3Client, HeadObjectCommand, PutObjectCommand }, db, wp] = await Promise.all([
    import('@aws-sdk/client-polly'), import('@aws-sdk/client-s3'), import('../lib/ddb.js'), import('../lib/push.js')]);
  const polly = new PollyClient({}), s3 = new S3Client({}), Bucket = process.env.ASSETS_BUCKET!;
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
    push: wp.sendPush,
    apiUrl: process.env.API_URL!,
    now: () => new Date(),
  });
}
