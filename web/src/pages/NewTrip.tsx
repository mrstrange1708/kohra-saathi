import { useState } from 'react';
import { LANGS } from '../i18n';

/** Fog-belt freight hubs. ponytail: a fixed list instead of a place search; Amazon Location Places autocomplete if owners need any address. */
export const CITIES: { label: string; lat: number; lon: number }[] = [
  { label: 'Delhi', lat: 28.6139, lon: 77.209 }, { label: 'Agra', lat: 27.1767, lon: 78.0081 }, { label: 'Lucknow', lat: 26.8467, lon: 80.9462 },
  { label: 'Kanpur', lat: 26.4499, lon: 80.3319 }, { label: 'Mathura', lat: 27.4924, lon: 77.6737 }, { label: 'Meerut', lat: 28.9845, lon: 77.7064 },
  { label: 'Bareilly', lat: 28.367, lon: 79.4304 }, { label: 'Prayagraj', lat: 25.4358, lon: 81.8463 }, { label: 'Varanasi', lat: 25.3176, lon: 82.9739 },
  { label: 'Gorakhpur', lat: 26.7606, lon: 83.3732 }, { label: 'Panipat', lat: 29.3909, lon: 76.9635 }, { label: 'Chandigarh', lat: 30.7333, lon: 76.7794 },
  { label: 'Ludhiana', lat: 30.901, lon: 75.8573 }, { label: 'Amritsar', lat: 31.634, lon: 74.8723 }, { label: 'Jaipur', lat: 26.9124, lon: 75.7873 },
];

type Props = { onCreate: (b: Record<string, unknown>) => Promise<void>; onCancel: () => void; busy: boolean };

export function NewTrip({ onCreate, onCancel, busy }: Props) {
  const [driverName, setDriverName] = useState(''), [lang, setLang] = useState('hi'), [from, setFrom] = useState('Delhi'), [to, setTo] = useState('Lucknow');
  const city = (l: string) => CITIES.find(c => c.label === l)!;
  return (
    <form className="newTrip" onSubmit={e => { e.preventDefault(); onCreate({ driverName: driverName.trim(), lang, from: city(from), to: city(to), mode: 'live' }); }}>
      <h2>New trip</h2>
      <label>Driver's name<input value={driverName} onChange={e => setDriverName(e.target.value)} required maxLength={40} autoComplete="off" placeholder="Sukhwinder Singh" /></label>
      <label>Driver's language
        <select value={lang} onChange={e => setLang(e.target.value)}>{LANGS.map(l => <option key={l.code} value={l.code} lang={l.code}>{l.native}</option>)}</select>
      </label>
      <div className="pair">
        <label>From<select value={from} onChange={e => setFrom(e.target.value)}>{CITIES.map(c => <option key={c.label}>{c.label}</option>)}</select></label>
        <label>To<select value={to} onChange={e => setTo(e.target.value)}>{CITIES.map(c => <option key={c.label}>{c.label}</option>)}</select></label>
      </div>
      {from === to && <p className="err">From and To must be different.</p>}
      <div className="row">
        <button className="primary" type="submit" disabled={busy || from === to || !driverName.trim()}>{busy ? 'Planning the route…' : 'Create trip'}</button>
        <button className="ghost" type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

/** The one thing the owner must do after creating a trip: get the link onto the driver's phone. */
export function ShareLink({ url, driver, onClose }: { url: string; driver: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const text = `Kohra Saathi: open this on your phone before you drive. It will warn you about fog. ${url}`;
  return (
    <section className="share" aria-live="polite">
      <h2>Send {driver} this link</h2>
      <p>He opens it once on his phone, picks his language and taps start. No app, no sign-up.</p>
      <div className="row">
        <a className="primary" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">Share on WhatsApp</a>
        <button className="ghost" onClick={async () => { try { await navigator.clipboard.writeText(url); setCopied(true); } catch { /* fall back to the visible link */ } }}>{copied ? 'Copied' : 'Copy link'}</button>
      </div>
      <p className="small"><a href={url} target="_blank" rel="noreferrer">Open the driver screen here</a> · <button className="textBtn" onClick={onClose}>Done</button></p>
    </section>
  );
}
