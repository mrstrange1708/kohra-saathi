// End-to-end: replay the real 8-9 Jan 2026 fog night through the deployed AWS stack and assert the incident loop.
// Usage: API_URL=... OWNER_KEY=... pnpm -C scripts tsx e2e-replay.ts
const API = process.env.API_URL!, KEY = process.env.OWNER_KEY!;
const H = { 'x-owner-key': KEY, 'content-type': 'application/json' };
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const call = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(API + path, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({})); if (r.status >= 400 && r.status !== 409) throw new Error(`${method} ${path} -> ${r.status} ${JSON.stringify(j)}`); return j;
};

const trip = await call('POST', '/trips', { driverName: 'Sukhwinder', ownerName: 'Ramesh', lang: 'pa', mode: 'replay' });
console.log('trip', trip.tripId, trip.routeKm, 'km', '\ndriver:', trip.driverUrl);
console.log('replay', await call('POST', `/trips/${trip.tripId}/replay`));
const want = ['ALERTED', 'OWNER_APPROVED', 'STOPPED', 'RESUMED', 'CLOSED'];
const deadline = Date.now() + 25 * 60_000;
let last = '';
while (Date.now() < deadline) {
  await sleep(10_000);
  const t = await call('GET', `/trips/${trip.tripId}`);
  const inc = t.incident, events: string[] = (inc?.timeline ?? []).map((e: any) => e.event);
  const line = `sim ${t.trip.simNow?.slice(11, 16) ?? '--:--'}Z km ${Math.round(t.trip.replayKm)} ${t.trip.replaySpeedKmh ?? '-'}km/h | inc ${inc?.state ?? '-'} owner ${inc?.ownerState ?? '-'} stop ${inc?.stop?.name ?? '-'} @${inc?.stop?.km ?? '-'} | ${events.join('>')}`;
  if (line !== last) console.log(line), (last = line);
  if (inc?.ownerState === 'ASKED') console.log('approve ->', await call('POST', `/incidents/${inc.incidentId}/approve?trip=${trip.tripId}`));
  const idx = want.map(w => events.indexOf(w));
  if (idx.every(i => i >= 0)) {
    const ordered = idx.every((v, k) => k === 0 || v > idx[k - 1]);
    console.log(ordered ? 'PASS: incident loop complete in order' : `FAIL: out of order ${events.join('>')}`);
    process.exit(ordered ? 0 : 1);
  }
}
console.log('FAIL: timed out'); process.exit(1);
