// Alerts must be heard, not read: Polly MP3 when we have it, otherwise the phone's own voice in the driver's language.
let unlocked = false;
const el = typeof Audio !== 'undefined' ? new Audio() : undefined;

export function unlockAudio() {
  if (unlocked || !el) return;
  el.src = 'data:audio/mp3;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjU4Ljc2LjEwMAAAAAAAAAAAAAAA//tQxAADB8AhSmxhIIEVCSiJrDCQBTcu3UrAIwUdkRgQbFAZC1CQEwTJ9mjRvBA4UOLD8nKVOWfh+UlK3z/177OXrfOdKl7pyn3Xf//WreyTRUoAWgBgkOAGbZHBgG1OF6zM82DWbZaUmMBptgQhGjsyYqc9ae9XFz280948NMBWInljyzsNRFLPWdnZGWrddDsjK1unuSrVN9jJsK8KuQtQCtMBjCEtImISdNKJOopIpBFpNSMbIHCSRpRR5iakjTiyzLhchUUBwCgyKiweBv/7UsQbg8isVNoMPMjAAAA0gAAABEVFGmgqK////9bP/6XCykxBTUUzLjEwMKqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq';
  el.play().then(() => { unlocked = true; }).catch(() => {});
}

function speak(text: string, bcp47: string) {
  return new Promise<void>(res => {
    if (!('speechSynthesis' in window)) return res();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = bcp47; u.rate = 0.95;
    const v = speechSynthesis.getVoices().find(x => x.lang.toLowerCase().startsWith(bcp47.slice(0, 2)));
    if (v) u.voice = v;
    u.onend = () => res(); u.onerror = () => res();
    speechSynthesis.speak(u);
  });
}

function playUrl(url: string) {
  return new Promise<void>((res, rej) => {
    if (!el) return rej(new Error('no audio'));
    el.src = url; el.onended = () => res(); el.onerror = () => rej(new Error('audio failed'));
    el.play().catch(rej);
  });
}

/** Say it twice: a driver may miss the first one over engine noise. */
export async function announce(a: { text: string; audioUrl?: string }, bcp47: string) {
  for (let i = 0; i < 2; i++) {
    try { if (a.audioUrl) await playUrl(a.audioUrl); else await speak(a.text, bcp47); }
    catch { await speak(a.text, bcp47); }
    await new Promise(r => setTimeout(r, 900));
  }
}

let lock: any;
export async function keepScreenOn() {
  try { lock = await (navigator as any).wakeLock?.request('screen'); } catch { /* not supported: screen may dim */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && lock) keepScreenOn(); });
