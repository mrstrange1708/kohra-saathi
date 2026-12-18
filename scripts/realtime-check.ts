// Live check: subscribe to /trips/<id> on AppSync Events, touch the trip in DynamoDB, expect a ping within 90 s. Usage: pnpm tsx realtime-check.ts <tripId>
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const o = JSON.parse(readFileSync(new URL('../.local/outputs.json', import.meta.url), 'utf8')).KohraSaathi;
const tripId = process.argv[2];
const proto = 'header-' + Buffer.from(JSON.stringify({ host: o.EventsHttp, 'x-api-key': o.EventsKey })).toString('base64url');
const ws = new WebSocket(`wss://${o.EventsRealtime}/event/realtime`, ['aws-appsync-event-ws', proto]);
const t0 = Date.now();
const fail = setTimeout(() => { console.log('FAIL: no ping in 90 s'); process.exit(1); }, 90000);
ws.onopen = () => ws.send(JSON.stringify({ type: 'connection_init' }));
ws.onmessage = m => {
  const msg = JSON.parse(String(m.data));
  if (msg.type === 'connection_ack') ws.send(JSON.stringify({ type: 'subscribe', id: crypto.randomUUID(), channel: `/trips/${tripId}`, authorization: { host: o.EventsHttp, 'x-api-key': o.EventsKey } }));
  else if (msg.type === 'subscribe_success') {
    execFileSync('aws', ['dynamodb', 'update-item', '--profile', 'kohra', '--region', 'ap-south-1', '--table-name', 'kohra', '--key', JSON.stringify({ pk: { S: `TRIP#${tripId}` }, sk: { S: 'META' } }),
      '--update-expression', 'SET rtCheckAt = :t', '--expression-attribute-values', JSON.stringify({ ':t': { S: new Date().toISOString() } })]);
    console.log('subscribed; touched trip');
  } else if (msg.type === 'data') { console.log('PASS: ping', msg.event, 'after', Date.now() - t0, 'ms'); clearTimeout(fail); ws.close(); }
  else if (msg.type.endsWith('error')) { console.log('ERR', JSON.stringify(msg)); }
};
