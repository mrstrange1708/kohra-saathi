import { useEffect, useRef, useState } from 'react';
import maplibregl, { type GeoJSONSource } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { visText, type Segment } from '@kohra/core';
import { LIVE, onTripChange } from '../live';
import { enablePush } from '../push';
import { api, HttpError, store } from '../api';
import { COGNITO, finishSignIn, idToken, signIn, signOut, signOutLocal } from '../auth';
import { CAT_COLOR, routeFeatures, worstSegment } from '../routeGeo';
import { NewTrip, ShareLink } from './NewTrip';

const MAP_KEY = import.meta.env.VITE_MAP_KEY as string;
const STYLE = `https://maps.geo.ap-south-1.amazonaws.com/v2/styles/Standard/descriptor?key=${MAP_KEY}&color-scheme=Light`;
const ist = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : '');

const EVENT_TEXT: Record<string, string> = {
  ALERTED: 'Fog detected ahead', DRIVER_TOLD_TO_STOP: 'Driver told to stop', OWNER_ASKED: 'Asked you for permission',
  OWNER_APPROVED: 'You allowed the stop', OWNER_SILENT: 'No answer from you; driver told to stop anyway', STOPPED: 'Truck stopped',
  ESCALATED: 'Driver had not stopped; reminded', RESUMED: 'Fog lifted, driver moving again', PASSED_STOP: 'Drove past the safe stop without stopping', CLOSED: 'Incident closed',
};
const CAT_TEXT: Record<string, string> = { CLEAR: 'Clear', SHALLOW: 'Shallow fog', MODERATE: 'Moderate fog', DENSE: 'Dense fog', VERY_DENSE: 'Very dense fog', UNKNOWN: 'No data' };

type Trip = { trip: any; channel?: string; segments: Segment[]; line?: [number, number][]; incident?: any; alerts: any[]; position?: any };

export default function Owner() {
  const [key, setKey] = useState(() => store.get('kohra.ownerKey') ?? '');
  const [token, setToken] = useState(() => idToken());
  const authed = !!(token || key);
  const refresh = useRef<() => void>(() => {});
  const [keyDraft, setKeyDraft] = useState('');
  const [trips, setTrips] = useState<any[]>([]);
  const [sel, setSel] = useState<string | null>(() => store.get('kohra.trip'));
  const [data, setData] = useState<Trip>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [newLink, setNewLink] = useState(''), [newDriver, setNewDriver] = useState(''), [creating, setCreating] = useState(false);
  const [pushOn, setPushOn] = useState<string>();
  const mapEl = useRef<HTMLDivElement>(null), map = useRef<maplibregl.Map>(), fitted = useRef<string>('');
  const [mapReady, setMapReady] = useState(false);

  // Re-check the 1 h ID token on every call; an expired or rejected one sends the owner back to sign-in instead of a frozen dashboard.
  const call = async <T,>(path: string, init: RequestInit = {}) => {
    const tok = token ? idToken() : undefined;
    if (token && !tok) { setToken(undefined); throw new Error('Signed out: please sign in again.'); }
    try { return await api<T>(path, { ...init, ownerKey: key, idToken: tok }); }
    catch (e) { if (tok && e instanceof HttpError && e.status === 401) { signOutLocal(); setToken(undefined); } throw e; }
  };

  useEffect(() => { if (COGNITO) finishSignIn(COGNITO).then(t => t && setToken(t)).catch(e => setError(e.message)); }, []);

  const loadTrips = () => call<any[]>('/trips').then(t => { setTrips(t.sort((a, b) => b.createdAt.localeCompare(a.createdAt))); setError(''); })
    .catch(e => {
      if (key && !token && e instanceof HttpError && e.status === 401) { store.set('kohra.ownerKey', ''); setKey(''); setError('That access key is not valid.'); }
      else setError(e.message);
    });
  useEffect(() => { if (authed) loadTrips(); }, [authed, newLink]);
  useEffect(() => {
    if (!authed || !sel) return;
    let live = true;
    const tick = () => call<Trip>(`/trips/${sel}`).then(d => live && setData(d)).catch(() => {});
    tick(); refresh.current = tick; const id = setInterval(tick, LIVE ? 15000 : 4000);
    return () => { live = false; clearInterval(id); };
  }, [authed, sel]);
  useEffect(() => (data?.channel ? onTripChange(data.channel, () => refresh.current()) : undefined), [data?.channel]);

  // Map: Amazon Location Maps (Standard style) with the route coloured by fog category.
  useEffect(() => {
    if (!mapEl.current || map.current || !authed) return;
    const m = new maplibregl.Map({ container: mapEl.current, style: STYLE, center: [79, 27.5], zoom: 5.4, attributionControl: { compact: true } });
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    m.on('load', () => {
      m.addSource('route', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addLayer({ id: 'route-casing', type: 'line', source: 'route', paint: { 'line-color': '#0e1822', 'line-width': 9, 'line-opacity': .25 } });
      m.addLayer({ id: 'route', type: 'line', source: 'route', paint: { 'line-color': ['get', 'color'], 'line-width': 6 }, layout: { 'line-cap': 'round' } });
      m.addSource('points', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addLayer({ id: 'stop', type: 'circle', source: 'points', filter: ['==', ['get', 'kind'], 'stop'], paint: { 'circle-radius': 17, 'circle-color': 'rgba(247,246,241,.55)', 'circle-stroke-color': '#e1251b', 'circle-stroke-width': 4 } }); // wider than the truck dot, so a parked truck sits inside the ring
      m.addLayer({ id: 'truck', type: 'circle', source: 'points', filter: ['==', ['get', 'kind'], 'truck'], paint: { 'circle-radius': 10, 'circle-color': '#0e1822', 'circle-stroke-color': '#ffb400', 'circle-stroke-width': 4 } });
      setMapReady(true);
    });
    map.current = m;
    return () => { m.remove(); map.current = undefined; setMapReady(false); };
  }, [authed]);

  useEffect(() => {
    const m = map.current; if (!m || !data || !mapReady) return;
    (m.getSource('route') as GeoJSONSource)?.setData(routeFeatures(data.segments));
    const pts: any[] = [];
    if (data.position) pts.push({ type: 'Feature', properties: { kind: 'truck' }, geometry: { type: 'Point', coordinates: [data.position.lon, data.position.lat] } });
    const st = data.incident?.stop;
    if (st && st.kind !== 'NONE' && data.incident.state !== 'CLOSED') pts.push({ type: 'Feature', properties: { kind: 'stop' }, geometry: { type: 'Point', coordinates: [st.lon, st.lat] } });
    (m.getSource('points') as GeoJSONSource)?.setData({ type: 'FeatureCollection', features: pts });
    if (fitted.current !== data.trip.tripId && data.segments.length) {
      const b = new maplibregl.LngLatBounds(); data.segments.forEach(s => b.extend([s.lon, s.lat]));
      m.fitBounds(b, { padding: 48, duration: 0 }); fitted.current = data.trip.tripId;
    }
  }, [data, mapReady]);

  function choose(tripId: string) { store.set('kohra.trip', tripId); setSel(tripId); fitted.current = ''; setNewLink(''); }
  async function startReplay() {
    setBusy(true); setError('');
    try {
      const t = await call<any>('/trips', { method: 'POST', body: JSON.stringify({ driverName: 'Sukhwinder Singh', ownerName: 'Ramesh', lang: 'pa', mode: 'replay' }) });
      await call(`/trips/${t.tripId}/replay`, { method: 'POST' });
      choose(t.tripId); setNewDriver('Sukhwinder Singh'); setNewLink(t.driverUrl);
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }
  async function createTrip(b: Record<string, unknown>) {
    setBusy(true); setError('');
    try {
      const t = await call<any>('/trips', { method: 'POST', body: JSON.stringify(b) });
      choose(t.tripId); setNewDriver(String(b.driverName)); setNewLink(t.driverUrl); setCreating(false);
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }
  async function endTrip() {
    if (!data || !confirm(`End ${data.trip.driverName}'s trip? His phone will show the trip is finished and stop sending alerts.`)) return;
    setBusy(true);
    try { await call(`/trips/${data.trip.tripId}/end`, { method: 'POST' }); setSel(null); setData(undefined); store.set('kohra.trip', ''); await loadTrips(); }
    catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }
  async function allow() {
    if (!data?.incident) return;
    setBusy(true);
    try { await call(`/incidents/${data.incident.incidentId}/approve?trip=${data.trip.tripId}`, { method: 'POST' }); refresh.current(); }
    catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }

  if (!authed) return <Gate onKey={k => { store.set('kohra.ownerKey', k); setKey(k); }} error={error} />;

  const inc = data?.incident, asking = inc?.ownerState === 'ASKED' && inc.state !== 'CLOSED';
  const worst: any = data && worstSegment(data.segments);
  const t = data?.trip, km = t?.replayKm ?? undefined;

  return (
    <main className="owner">
      <div className="map" ref={mapEl} role="img" aria-label="Route map coloured by fog" />
      <aside className="panel">
        <header className="bar">
          <h1>Kohra Saathi</h1>
          {token && COGNITO ? <button className="textBtn" onClick={() => signOut(COGNITO!)}>Sign out</button>
            : <button className="textBtn" onClick={() => { store.set('kohra.ownerKey', ''); setKey(''); }}>Lock</button>}
        </header>

        {trips.length > 0 && (
          <select aria-label="Trip" value={sel ?? ''} onChange={e => choose(e.target.value)}>
            <option value="" disabled>Choose a trip</option>
            {trips.map(x => <option key={x.tripId} value={x.tripId}>{x.driverName} · {x.from?.label} to {x.to?.label}{x.mode === 'replay' ? ' · replay' : ''}{x.status !== 'ACTIVE' ? ' · finished' : ''}</option>)}
          </select>
        )}
        <div className="row">
          <button className="primary" onClick={() => { setCreating(c => !c); setNewLink(''); }} disabled={busy}>New trip</button>
          <button className="ghost" onClick={startReplay} disabled={busy}>Replay a fog night</button>
        </div>
        {error && <p className="err" role="alert">{error}</p>}
        {creating && <NewTrip busy={busy} onCreate={createTrip} onCancel={() => setCreating(false)} />}
        {newLink && !asking && <ShareLink url={newLink} driver={newDriver} onClose={() => setNewLink('')} />}

        {!data && !creating && !newLink && trips.length === 0 && (
          <section className="empty">
            <h2>No trips yet</h2>
            <p>Create a trip for a driver and send him the link. Or press <b>Replay a fog night</b> to watch the night of 8–9 January 2026 on Delhi–Lucknow run through the live system, about 6 minutes from fog warning to "safe to go".</p>
          </section>
        )}

        {data && t && <>
          {inc && inc.state !== 'CLOSED' && (
            <section className={`incident ${asking ? 'asking' : ''}`} aria-live="polite">
              <h2>{asking ? 'Allow the stop?' : inc.state === 'STOPPED' ? 'Parked safely, waiting for the fog to lift' : 'Fog incident'}</h2>
              <p>{CAT_TEXT[inc.hazard?.fused?.category] ?? 'Fog'} {inc.hazardKm ? `at km ${inc.hazardKm}` : ''}, {inc.hazard?.fused ? visText(inc.hazard.fused, 'en') : '?'} ({({ MEASURED: `measured at ${inc.hazard?.fused?.station}`, OFFICIAL: 'official IMD warning' } as Record<string, string>)[inc.hazard?.fused?.source] ?? 'forecast estimate'}).</p>
              <p>{inc.stop?.kind !== 'NONE' && inc.stop?.name ? `Safe stop: ${inc.stop.name}, km ${inc.stop.km}.` : 'No named stop before the fog: driver told to pull fully off the road.'}</p>
              {asking && <button className="allow" onClick={allow} disabled={busy}>Haan, ruk jao · Allow the stop</button>}
            </section>
          )}

          <section className="trip">
            <h2>{t.driverName}</h2>
            <p>{t.from?.label} to {t.to?.label} · {t.routeKm} km{t.mode === 'replay' && t.simNow ? ` · night clock ${ist(t.simNow)}` : ''}</p>
            {data.position && <p className="now">{km !== undefined ? `km ${Math.round(km)} of ${t.routeKm} · ` : ''}{data.position.speedKmh == null ? 'speed unknown' : `${Math.round(data.position.speedKmh)} km/h`}</p>}
            {worst && <p className="worst"><i style={{ background: CAT_COLOR[worst.fused.category as keyof typeof CAT_COLOR] }} />Worst on route: {CAT_TEXT[worst.fused.category]}{worst.fused.visM !== undefined ? `, ${Math.round(worst.fused.visM)} m` : ''}</p>}
            {sel && (pushOn === sel ? <p className="small">Alerts for this trip will reach this device, even with the page closed.</p>
              : <button className="textBtn" onClick={async () => { if (await enablePush(sel, { ownerKey: key, idToken: token ? idToken() : undefined })) setPushOn(sel); }}>Alert me on this device</button>)}
          </section>

          {inc && (
            <section className="timeline">
              <h2>What happened</h2>
              {inc.summary && <p className="summary">{inc.summary}</p>}
              <ol>{(inc.timeline ?? []).map((e: any, i: number) => <li key={i}><time>{ist(e.at)}</time><span>{EVENT_TEXT[e.event] ?? e.event}{e.stop ? `: ${e.stop}` : ''}</span></li>)}</ol>
            </section>
          )}

          <section className="legend">
            <h2>How sure are we?</h2>
            <dl>
              <dt>Measured</dt><dd>An airport visibility sensor within 50 km, under 90 minutes old. Always wins.</dd>
              <dt>Official</dt><dd>IMD highway fog warning, at night. Only ever makes the warning stronger.</dd>
              <dt>Estimate</dt><dd>ECMWF weather model forecast. Can miss fast-forming fog.</dd>
            </dl>
            <ul className="swatches">{Object.entries(CAT_COLOR).map(([c, col]) => <li key={c}><i style={{ background: col }} />{CAT_TEXT[c]}</li>)}</ul>
          </section>
          {t.status === 'ACTIVE' && <button className="endTrip" onClick={endTrip} disabled={busy}>End this trip</button>}
        </>}
      </aside>
    </main>
  );
}

/** Not signed in: create an account or sign in (Cognito managed login). The access key is the demo/admin path, kept out of the way. */
function Gate({ onKey, error }: { onKey: (k: string) => void; error: string }) {
  const [draft, setDraft] = useState('');
  const wantsSignup = new URLSearchParams(location.search).has('signup');
  return (
    <main className="gate">
      <div className="fogLayers" aria-hidden><i /><i /><i /></div>
      <section className="gateCard">
        <a className="brand" href="/"><span lang="hi">कोहरा साथी</span> Kohra Saathi</a>
        <h1>Your trucks, through the fog.</h1>
        <p>See fog on every route, allow your drivers to stop, and know they are safe, from your phone or laptop.</p>
        {COGNITO ? <>
          <button className={wantsSignup ? 'cta' : 'cta ghostCta'} onClick={() => signIn(COGNITO!, 'signup')}>Create a fleet account</button>
          <button className={wantsSignup ? 'cta ghostCta' : 'cta'} onClick={() => signIn(COGNITO!)}>Sign in</button>
        </> : <p className="err">Sign-in is not configured on this build.</p>}
        <p className="note">Drivers don't need an account. You send each driver a link from here.</p>
        {error && <p className="err" role="alert">{error}</p>}
        <details>
          <summary>Have an access key?</summary>
          <form onSubmit={e => { e.preventDefault(); if (draft.trim()) onKey(draft.trim()); }}>
            <label htmlFor="k">Access key</label>
            <input id="k" value={draft} onChange={e => setDraft(e.target.value)} autoComplete="off" />
            <button type="submit" className="cta ghostCta">Open the dashboard</button>
          </form>
        </details>
      </section>
    </main>
  );
}
