// Web Push (VAPID) from Lambda. There is no AWS-native browser push, so this uses the `web-push` library.
let priv: string | undefined;
async function privateKey() {
  if (priv) return priv;
  const { SSMClient, GetParameterCommand } = await import('@aws-sdk/client-ssm');
  priv = (await new SSMClient({}).send(new GetParameterCommand({ Name: '/kohra/vapid-private', WithDecryption: true }))).Parameter!.Value!;
  return priv;
}
export async function sendPush(subs: any[], payload: Record<string, unknown>) {
  const pub = process.env.VAPID_PUBLIC; if (!pub) return;
  // web-push is CommonJS: in the ESM Lambda bundle the exports may arrive as the namespace itself, not `.default`.
  const m: any = await import('web-push'), wp = m.default?.setVapidDetails ? m.default : m;
  wp.setVapidDetails('mailto:noreply@kohra-saathi.app', pub, await privateKey());
  const res = await Promise.allSettled(subs.map(s => wp.sendNotification(s, JSON.stringify(payload), { TTL: 600, urgency: 'high' })));
  res.forEach(r => r.status === 'rejected' && console.warn(JSON.stringify({ msg: 'push send failed', err: String(r.reason?.statusCode ?? r.reason) })));
  return res.filter(r => r.status === 'fulfilled').length;
}
