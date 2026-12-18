// Live check of the voice ack path: Polly speaks "haan, ruk gaya" as 16 kHz PCM -> our /listen presigned URL -> Transcribe streaming -> heardStop().
// Usage: pnpm tsx voice-check.ts <tripId> <driverToken>
import { readFileSync } from 'node:fs';
import { PollyClient, SynthesizeSpeechCommand } from '@aws-sdk/client-polly';
import { fromIni } from '@aws-sdk/credential-providers';
import { EventStreamCodec } from '@smithy/eventstream-codec';
import { fromUtf8, toUtf8 } from '@smithy/util-utf8';
import { heardStop } from '../web/src/listen.ts';
const [tripId, token] = process.argv.slice(2);
const api = JSON.parse(readFileSync(new URL('../.local/outputs.json', import.meta.url), 'utf8')).KohraSaathi.ApiUrl;
const polly = new PollyClient({ region: 'ap-south-1', credentials: fromIni({ profile: 'kohra' }) });
const s = await polly.send(new SynthesizeSpeechCommand({ Text: 'हाँ, रुक गया', VoiceId: 'Kajal', Engine: 'neural', LanguageCode: 'hi-IN', OutputFormat: 'pcm', SampleRate: '16000' }));
const pcm = Buffer.concat([Buffer.from(await s.AudioStream!.transformToByteArray()), Buffer.alloc(32000 * 2)]); // + 2 s silence
const { url } = await (await fetch(`${api}/trips/${tripId}/listen?t=${token}`)).json();
const codec = new EventStreamCodec(toUtf8, fromUtf8);
const ev = (b: Uint8Array) => codec.encode({ headers: { ':message-type': { type: 'string', value: 'event' }, ':event-type': { type: 'string', value: 'AudioEvent' }, ':content-type': { type: 'string', value: 'application/octet-stream' } }, body: b });
const ws = new WebSocket(url); ws.binaryType = 'arraybuffer';
let last = '';
ws.onopen = async () => { for (let i = 0; i < pcm.length; i += 3200) { ws.send(ev(pcm.subarray(i, i + 3200))); await new Promise(r => setTimeout(r, 100)); } ws.send(ev(new Uint8Array(0))); };
ws.onmessage = m => {
  const msg = codec.decode(new Uint8Array(m.data as ArrayBuffer));
  if (msg.headers[':message-type']?.value !== 'event') { console.log('ERR', toUtf8(msg.body)); process.exit(1); }
  for (const r of JSON.parse(toUtf8(msg.body)).Transcript?.Results ?? []) if (!r.IsPartial) last = r.Alternatives[0].Transcript;
};
ws.onclose = () => { console.log(`heard "${last}" -> heardStop=${heardStop(last)}`); process.exit(heardStop(last) ? 0 : 1); };
