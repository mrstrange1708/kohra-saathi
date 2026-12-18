// Live check: subscribe to /trips/<id> on AppSync Events, touch the trip in DynamoDB, expect a ping within 90 s. Usage: pnpm tsx realtime-check.ts <tripId>
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const o = JSON.parse(readFileSync(new URL('../.local/outputs.json', import.meta.url), 'utf8')).KohraSaathi;
const tripId = process.argv[2];
const ownerKey = readFileSync(new URL('../.local/owner-key', import.meta.url), 'utf8').trim();
const { channel } = await (await fetch(`${o.ApiUrl}/trips/${tripId}`, { headers: { 'x-owner-key': ownerKey } })).json();
let wildcardRefused = false;
const proto = 'header-' + Buffer.from(JSON.stringify({ host: o.EventsHttp, 'x-api-key': o.EventsKey })).toString('base64url');
const ws = new WebSocket(`wss://${o.EventsRealtime}/event/realtime`, ['aws-appsync-event-ws', proto]);
const t0 = Date.now();
const fail = setTimeout(() => { console.log('FAIL: no ping in 90 s'); process.exit(1); }, 90000);
ws.onopen = () => ws.send(JSON.stringify({ type: 'connection_init' }));
ws.onmessage = m => {
  const msg = JSON.parse(String(m.data));
  const sub = (ch: string, id = crypto.randomUUID()) => ws.send(JSON.stringify({ type: 'subscribe', id, channel: ch, authorization: { host: o.EventsHttp, 'x-api-key': o.EventsKey } }));
  if (msg.type === 'connection_ack') sub('/trips/*', 'wild');
  else if (msg.type === 'subscribe_error' && msg.id === 'wild') { wildcardRefused = true; console.log('wildcard subscribe refused'); sub(`/trips/${channel}`); }
  else if (msg.type === 'subscribe_success' && msg.id === 'wild') { console.log('FAIL: wildcard subscribe allowed'); process.exit(1); }
  else if (msg.type === 'subscribe_success') {
    execFileSync('aws', ['dynamodb', 'update-item', '--profile', 'kohra', '--region', 'ap-south-1', '--table-name', 'kohra', '--key', JSON.stringify({ pk: { S: `TRIP#${tripId}` }, sk: { S: 'META' } }),
      '--update-expression', 'SET rtCheckAt = :t', '--expression-attribute-values', JSON.stringify({ ':t': { S: new Date().toISOString() } })]);
    console.log('subscribed; touched trip');
  } else if (msg.type === 'data') { console.log(wildcardRefused ? 'PASS: ping' : 'FAIL (wildcard not refused): ping', msg.event, 'after', Date.now() - t0, 'ms'); clearTimeout(fail); ws.close(); }
  else if (msg.type.endsWith('error')) { console.log('ERR', JSON.stringify(msg)); }
};
