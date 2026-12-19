import { test, expect, vi } from 'vitest';
import { notify, type NotifyDeps } from '../src/handlers/notify.js';

function deps(lang: string, over: Partial<NotifyDeps> = {}) {
  const s3 = new Map<string, Buffer>(); const alerts: any[] = [];
  const d: NotifyDeps & { s3: Map<string, Buffer>; alerts: any[] } = {
    s3, alerts,
    getTrip: async () => ({ tripId: 't1', lang, driverName: 'Sukhwinder', ownerName: 'Ramesh', pushSubs: [] }),
    putAlert: async (_id, a) => { alerts.push(a); },
    synth: vi.fn(async (text: string) => Buffer.from(`mp3:${text}`)),
    audio: { exists: async k => s3.has(k), put: async (k, b) => { s3.set(k, b); } },
    push: vi.fn(async () => {}),
    apiUrl: 'https://api.example',
    now: () => new Date('2026-12-19T00:00:00Z'),
    ...over,
  };
  return d;
}
const vars = { km: 12, vis: 40, source: 'X', stop: 'Dhaba', stopKm: 6 };

test('Hindi alert gets Polly audio served via the API audio route', async () => {
  const d = deps('hi');
  const r = await notify({ tripId: 't1', to: 'driver', key: 'stopAhead', vars }, d);
  expect(r.audioUrl).toMatch(/^https:\/\/api\.example\/audio\/[a-f0-9]{40}\.mp3$/);
  expect(d.alerts[0]).toMatchObject({ to: 'driver', key: 'stopAhead', text: r.text });
});
test('same text twice -> Polly called once (S3 cache)', async () => {
  const d = deps('hi');
  await notify({ tripId: 't1', to: 'driver', key: 'stopAhead', vars }, d);
  await notify({ tripId: 't1', to: 'driver', key: 'stopAhead', vars }, d);
  expect(d.synth).toHaveBeenCalledTimes(1);
});
test('Punjabi text is hand-written Gurmukhi, voice is the Hindi rendering', async () => {
  const d = deps('pa');
  const r = await notify({ tripId: 't1', to: 'driver', key: 'ownerApproved', vars: { owner: 'Ramesh' } }, d);
  expect(r.text).toMatch(/[਀-੿]/);
  expect((d.synth as any).mock.calls[0][0]).toMatch(/[ऀ-ॿ]/);
});
test('Tamil -> the hand-written Tamil copy with every value kept, no Polly (device voice)', async () => {
  const d = deps('ta');
  const r = await notify({ tripId: 't1', to: 'driver', key: 'stopAhead', vars }, d);
  expect(r.text).toMatch(/^முன்னால் 12 /);
  for (const v of ['12', '40', 'Dhaba', '6']) expect(r.text).toContain(v);
  expect(r.text).not.toMatch(/__|\{/);
  expect(r.audioUrl).toBeUndefined();
  expect(d.synth).not.toHaveBeenCalled();
});
test('an unknown language hears Hindi, never a broken template', async () => {
  const r = await notify({ tripId: 't1', to: 'driver', key: 'resume', vars: { vis: 400, speed: 40 } }, deps('xx'));
  expect(r.text).toMatch(/^कोहरा कम/);
});
test('Polly failure still delivers text (device speaks it)', async () => {
  const d = deps('hi', { synth: vi.fn(async () => { throw new Error('throttled'); }) });
  const r = await notify({ tripId: 't1', to: 'driver', key: 'stopAhead', vars }, d);
  expect(r.text).toContain('12');
  expect(r.audioUrl).toBeUndefined();
});
test('owner messages are plain text for the dashboard', async () => {
  const d = deps('pa');
  const r = await notify({ tripId: 't1', to: 'owner', key: 'askOwner', vars: { driver: 'Sukhwinder', km: 12, vis: 40, hours: 3 } }, d);
  expect(r.text).toContain('Sukhwinder');
  expect(d.synth).not.toHaveBeenCalled();
});

test('every alert emits one CloudWatch EMF AlertsSent metric by recipient and kind', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  await notify({ tripId: 't1', to: 'driver', key: 'stopAhead', vars }, deps('hi'));
  const emf = log.mock.calls.map(c => String(c[0])).filter(s => s.includes('_aws')).map(s => JSON.parse(s));
  log.mockRestore();
  expect(emf).toHaveLength(1);
  expect(emf[0]).toMatchObject({ AlertsSent: 1, To: 'driver', Key: 'stopAhead',
    _aws: { CloudWatchMetrics: [{ Namespace: 'KohraSaathi', Dimensions: [['To', 'Key']], Metrics: [{ Name: 'AlertsSent', Unit: 'Count' }] }] } });
});
