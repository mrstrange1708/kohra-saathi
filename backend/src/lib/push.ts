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
  const wp = (await import('web-push')).default;
  wp.setVapidDetails('mailto:noreply@kohra-saathi.app', pub, await privateKey());
  await Promise.allSettled(subs.map(s => wp.sendNotification(s, JSON.stringify(payload), { TTL: 600, urgency: 'high' })));
}
