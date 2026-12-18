/** DynamoDB stream -> AppSync Events: one small "this trip changed" ping per trip, so dashboards refetch at once instead of waiting for the poll. */
import { rtChannel } from '../lib/channel.js';

type Rec = { dynamodb?: { Keys?: Record<string, { S?: string }> } };
type Publish = (channel: string, event: unknown) => Promise<unknown>;

export async function fanOut(records: Rec[], publish: Publish, channelFor: (tripId: string) => Promise<string | undefined>) {
  const byTrip = new Map<string, Set<string>>();
  for (const r of records) {
    const pk = r.dynamodb?.Keys?.pk?.S ?? '', sk = r.dynamodb?.Keys?.sk?.S ?? '';
    if (!pk.startsWith('TRIP#')) continue;
    const kinds = byTrip.get(pk.slice(5)) ?? new Set();
    kinds.add(sk.split('#')[0]); byTrip.set(pk.slice(5), kinds);
  }
  const res = await Promise.allSettled([...byTrip].map(async ([id, k]) => {
    const ch = await channelFor(id);
    if (ch) await publish(`/trips/${ch}`, { changed: [...k] });
  }));
  res.forEach(r => r.status === 'rejected' && console.error(JSON.stringify({ msg: 'publish failed', err: String(r.reason) })));
  return res.filter(r => r.status === 'fulfilled').length;
}

let publish: Publish | undefined;
async function iamPublish(): Promise<Publish> {
  const [{ SignatureV4 }, { Sha256 }, { defaultProvider }] = await Promise.all([import('@smithy/signature-v4'), import('@aws-crypto/sha256-js'), import('@aws-sdk/credential-provider-node')]);
  const signer = new SignatureV4({ service: 'appsync', region: process.env.AWS_REGION!, credentials: defaultProvider(), sha256: Sha256 });
  const host = process.env.EVENTS_HTTP_HOST!;
  return async (channel, event) => {
    const body = JSON.stringify({ channel, events: [JSON.stringify(event)] });
    const req = await signer.sign({ method: 'POST', protocol: 'https:', hostname: host, path: '/event', headers: { host, 'content-type': 'application/json' }, body });
    const r = await fetch(`https://${host}/event`, { method: 'POST', headers: req.headers as Record<string, string>, body });
    if (!r.ok) throw new Error(`publish ${r.status} ${await r.text()}`);
  };
}

export async function handler(e: { Records: Rec[] }) {
  publish ??= await iamPublish();
  const { getItem } = await import('../lib/ddb.js');
  return { published: await fanOut(e.Records, publish, async id => rtChannel((await getItem(`TRIP#${id}`, 'META'))?.tokenHash)) };
}
