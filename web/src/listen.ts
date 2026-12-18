/** Hands-free "I have stopped": Amazon Transcribe streaming (hi-IN) straight from the phone, via a 60 s presigned URL from our API. */
import { EventStreamCodec } from '@smithy/eventstream-codec';
import { fromUtf8, toUtf8 } from '@smithy/util-utf8';

const STOP = [/रुक\s*(गया|गए|गये|गई)/, /रोक\s*(दी|दिया|ली|लिया)/, /खड़ी\s*कर\s*(दी|दिया)/, /ਰੁਕ\s*(ਗਿਆ|ਗਏ|ਗਈ)/, /ਰੋਕ\s*(ਦਿੱਤੀ|ਲਈ)/,
  /\bruk\s*(gaya|gaye|gayi|gya)\b/i, /\brok\s*(di|diya|li|liya)\b/i];
const NOT = /नहीं|ਨਹੀਂ|\bnahi\b|\bnahin\b/i;
export const heardStop = (s: string) => !NOT.test(s) && STOP.some(r => r.test(s));

export function pcm16(f: Float32Array) {
  const out = new Int16Array(f.length);
  for (let i = 0; i < f.length; i++) { const x = Math.max(-1, Math.min(1, f[i])); out[i] = x < 0 ? x * 0x8000 : x * 0x7fff; }
  return out;
}

const codec = new EventStreamCodec(toUtf8, fromUtf8);
const audioEvent = (pcm: Int16Array) => codec.encode({
  headers: { ':message-type': { type: 'string', value: 'event' }, ':event-type': { type: 'string', value: 'AudioEvent' },
    ':content-type': { type: 'string', value: 'application/octet-stream' } },
  body: new Uint8Array(pcm.buffer),
});

/** Listens for up to `ms`; resolves true on a stop phrase, false on timeout or error. Calls onText with what it hears. */
export async function listenForStop(url: string, onText: (s: string) => void, ms = 15000): Promise<boolean> {
  const media = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  const ctx = new AudioContext({ sampleRate: 16000 });
  const ws = new WebSocket(url); ws.binaryType = 'arraybuffer';
  // ponytail: ScriptProcessor is deprecated but universal; AudioWorklet if Chrome drops it.
  const proc = ctx.createScriptProcessor(4096, 1, 1);
  const src = ctx.createMediaStreamSource(media);
  return new Promise<boolean>(resolve => {
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return; done = true;
      proc.disconnect(); src.disconnect(); media.getTracks().forEach(t => t.stop()); ctx.close().catch(() => {});
      if (ws.readyState === WebSocket.OPEN) ws.send(audioEvent(new Int16Array(0)));
      ws.close(); resolve(ok);
    };
    setTimeout(() => finish(false), ms);
    ws.onopen = () => { proc.onaudioprocess = e => ws.readyState === WebSocket.OPEN && ws.send(audioEvent(pcm16(e.inputBuffer.getChannelData(0)))); src.connect(proc); proc.connect(ctx.destination); };
    ws.onerror = () => finish(false);
    ws.onmessage = m => {
      const msg = codec.decode(new Uint8Array(m.data));
      if (msg.headers[':message-type']?.value !== 'event') { console.warn('transcribe', toUtf8(msg.body)); return finish(false); }
      for (const r of JSON.parse(toUtf8(msg.body)).Transcript?.Results ?? []) {
        const text = r.Alternatives?.[0]?.Transcript ?? '';
        onText(text);
        if (heardStop(text)) return finish(true);
      }
    };
  });
}
