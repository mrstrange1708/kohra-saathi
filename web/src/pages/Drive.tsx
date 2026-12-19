import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { SOURCE_LABEL, positionKm, type Lang, type Segment, type Source } from '@kohra/core';
import { LIVE, onTripChange } from '../live';
import { api, HttpError, store } from '../api';
import { listenForStop } from '../listen';
import { enablePush } from '../push';

/** Transcribe listens in hi-IN; "ruk gaya" is the same spoken phrase in Hindi, Punjabi and Urdu. Others use the button. */
const VOICE_LANGS: string[] = ['hi', 'pa', 'ur'];
import { LANGS, dir, t } from '../i18n';
import { announce, keepScreenOn, unlockAudio } from '../audio';
import { driverView } from '../view';

type TripResp = { trip: any; channel?: string; segments: Segment[]; incident?: any; alerts: any[]; position?: any };

export default function Drive() {
  const { tripId = '', token = '' } = useParams();
  const [lang, setLang] = useState<Lang | null>(() => (store.get('kohra.lang') as Lang) || null);
  const [started, setStarted] = useState(false);
  const [data, setData] = useState<TripResp>();
  const [err, setErr] = useState<'invalid' | 'offline' | null>(null);
  const heard = useRef<string>(store.get(`kohra.heard.${tripId}`) ?? '');
  const q = `?t=${encodeURIComponent(token)}`;
  const [heardText, setHeardText] = useState<string>();
  const refresh = useRef<() => void>(() => {});

  async function sayStopped() {
    setHeardText(t(lang!, 'listening'));
    try {
      const { url } = await api<{ url: string }>(`/trips/${tripId}/listen${q}`);
      if (await listenForStop(url, s => s && setHeardText(s))) await api(`/trips/${tripId}/stopped${q}`, { method: 'POST', body: JSON.stringify({ how: 'voice' }) });
    } catch (e) { console.warn('voice', e); }
    setHeardText(undefined);
  }

  // Refetch on every AppSync Events ping; poll as the safety net (spec §4.7).
  useEffect(() => {
    let live = true;
    const tick = () => api<TripResp>(`/trips/${tripId}${q}`).then(d => { if (live) { setData(d); setErr(null); } })
      .catch(e => live && setErr(e instanceof HttpError && (e.status === 403 || e.status === 404) ? 'invalid' : 'offline'));
    tick(); refresh.current = tick; const id = setInterval(tick, LIVE ? 15000 : 5000);
    return () => { live = false; clearInterval(id); };
  }, [tripId, q]);
  useEffect(() => (data?.channel ? onTripChange(data.channel, () => refresh.current()) : undefined), [data?.channel]);

  // The language he picked is the language he hears: alerts are written server-side in the trip's language.
  const tripLang = data?.trip.lang, active = data?.trip.status === 'ACTIVE';
  useEffect(() => {
    if (lang && active && tripLang && tripLang !== lang)
      api(`/trips/${tripId}/lang${q}`, { method: 'POST', body: JSON.stringify({ lang }) }).then(() => refresh.current()).catch(() => {});
  }, [lang, tripLang, active, tripId, q]);

  // Speak every new driver alert once it arrives (after the first tap unlocked audio).
  useEffect(() => {
    if (!started || !lang || !data) return;
    const fresh = data.alerts.filter(a => a.to === 'driver' && a.at > heard.current).sort((a, b) => a.at.localeCompare(b.at)).at(-1);
    if (!fresh) return;
    heard.current = fresh.at; store.set(`kohra.heard.${tripId}`, fresh.at);
    announce(fresh, LANGS.find(l => l.code === lang)!.bcp47);
  }, [data, started, lang, tripId]);

  // Live trips send GPS every 15 s; replay trips are driven by the server.
  useEffect(() => {
    if (!started || !data || data.trip.mode !== 'live' || !('geolocation' in navigator)) return;
    let last = 0;
    const id = navigator.geolocation.watchPosition(p => {
      if (Date.now() - last < 15_000) return; last = Date.now();
      // No speed from the phone is sent as null (unknown); the server derives it. Never 0, which would read as "stopped".
      const speedKmh = p.coords.speed != null && p.coords.speed >= 0 ? Math.min(200, p.coords.speed * 3.6) : null;
      api(`/trips/${tripId}/position${q}`, { method: 'POST', body: JSON.stringify({ lat: p.coords.latitude, lon: p.coords.longitude, speedKmh }) }).catch(() => {});
    }, () => {}, { enableHighAccuracy: true, maximumAge: 5000 });
    return () => navigator.geolocation.clearWatch(id);
  }, [started, data?.trip.mode, tripId, q]);

  const km = data ? (data.trip.mode === 'replay' ? data.trip.replayKm ?? 0 : data.position ? positionKm(data.segments, data.position) : 0) : 0;
  const now = data?.trip.mode === 'replay' && data.trip.simNow ? Date.parse(data.trip.simNow) : Date.now();
  const view = useMemo(() => (data ? driverView({ segments: data.segments, km, incident: data.incident, now }) : undefined), [data, km, now]);
  const speed: number | null | undefined = data?.position?.speedKmh;
  const parked = speed != null && speed < 3;

  if (!lang) return (
    <main className="drive pick">
      <h1>{t('hi', 'pickLang')} · {t('pa', 'pickLang')}</h1>
      <div className="langs">{LANGS.map(l => <button key={l.code} lang={l.code} dir={dir(l.code)} onClick={() => { store.set('kohra.lang', l.code); setLang(l.code); }}>{l.native}</button>)}</div>
    </main>
  );
  if (err === 'invalid') return <main className="drive msg" lang={lang} dir={dir(lang)}><p>{t(lang, 'linkInvalid')}</p></main>;
  if (data && !active) return <main className="drive msg" lang={lang} dir={dir(lang)}><p>{t(lang, 'tripDone')}</p></main>;

  const latest = data?.alerts.filter(a => a.to === 'driver')[0];
  const sourceLabel = (s?: Source) => SOURCE_LABEL[lang][s ?? 'ESTIMATE'];

  return (
    <main className={`drive state-${view?.kind ?? 'CLEAR'} cat-${view?.kind === 'FOG' ? view.category : ''}`} lang={lang} dir={dir(lang)} style={{ ['--fog' as string]: view?.fog ?? 0 }}>
      {!started && (
        <button className="start" onClick={() => { unlockAudio(); keepScreenOn(); setStarted(true); enablePush(tripId, { q }); }}>
          <strong>{t(lang, 'tapToStart')}</strong><span>{t(lang, 'tapHint')}</span>
        </button>
      )}
      <div className="fogLayers" aria-hidden><i /><i /><i /></div>
      {view?.kind === 'STOP' && <div className="tape" aria-hidden />}

      <section className="status" aria-live="assertive">
        {view?.kind === 'CLEAR' && <h1>{t(lang, 'clear')}</h1>}
        {view?.kind === 'FOG' && <>
          <h1>{t(lang, ({ SHALLOW: 'shallow', MODERATE: 'moderate', DENSE: 'dense', VERY_DENSE: 'veryDense', UNKNOWN: 'unknown', CLEAR: 'clear' } as const)[view.category])}</h1>
          <p className="where">{view.kmAhead > 0 ? t(lang, 'kmAhead', { km: view.kmAhead }) : t(lang, 'here')}</p>
          {view.visM !== undefined && <p className="vis">{t(lang, 'visibility', { vis: Math.round(view.visM) })} <em>{sourceLabel(view.source)}</em></p>}
        </>}
        {view?.kind === 'STOP' && <>
          <h1>{t(lang, (view.stopKm ?? 0) > 1 ? 'stopSoon' : 'stopNow')}</h1>
          {view.stopName ? <p className="where">{view.stopName} · {t(lang, 'kmAhead', { km: view.stopKm ?? 0 })}</p> : <p className="where">{t(lang, 'pullOver')}</p>}
        </>}
        {view?.kind === 'WAITING' && <><h1>{t(lang, 'waiting')}</h1>{view.ownerApproved && <p className="where">{t(lang, 'ownerOk')}</p>}</>}
        {view?.kind === 'GO' && <h1>{t(lang, 'goNow')}</h1>}
      </section>

      <section className="limit">
        {view?.kind === 'FOG' && view.limitKmh && <><b>{view.limitKmh}</b><span>{t(lang, 'kmh')}</span></>}
        {view?.kind === 'FOG' && !view.limitKmh && <span className="lights">{t(lang, 'fogLights')}</span>}
        {view?.kind === 'GO' && <><b>40</b><span>{t(lang, 'kmh')}</span></>}
      </section>

      {latest && <p className="said">{latest.text}</p>}

      {view?.kind === 'STOP' && parked && data?.trip.mode === 'live' && (
        <div className="ack">
          <button className="stopped" onClick={() => api(`/trips/${tripId}/stopped${q}`, { method: 'POST' }).catch(() => {})}>{t(lang, 'stoppedBtn')}</button>
          {VOICE_LANGS.includes(lang) && <button className="voice" disabled={!!heardText} onClick={sayStopped}>{heardText ?? t(lang, 'sayStop')}</button>}
        </div>
      )}
      <footer>
        {data?.trip.mode === 'replay' && <span>{t(lang, 'replay')} · {data.trip.simNow ? new Date(data.trip.simNow).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : ''}</span>}
        {err === 'offline' && <span>{t(lang, 'offline')}</span>}
        <button className="lang" onClick={() => { store.set('kohra.lang', ''); setLang(null); }}>{LANGS.find(l => l.code === lang)?.native}</button>
      </footer>
    </main>
  );
}
