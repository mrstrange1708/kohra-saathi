import type { Hazard } from '@kohra/core';
import { SOURCE_LABEL, visText } from '@kohra/core';
import type { TripMeta } from '../handlers/fogScan.js';
import { doc, update } from './ddb.js';

const SPEED: Record<string, number> = { MODERATE: 40, DENSE: 30, UNKNOWN: 40 };

/** A real lock: claim the trip, start, and release the claim if starting fails (never fail open). */
export async function claimAndStart(claim: () => Promise<boolean>, start: () => Promise<unknown>, release: () => Promise<unknown>) {
  if (!(await claim())) return false;
  try { await start(); return true; } catch (e) { await release(); throw e; }
}

/** Start the Step Functions incident loop (spec §4.5). */
export async function startIncident(trip: TripMeta & { timers?: Record<string, number> }, hazard: Hazard, driverKm: number, nowIso: string) {
  const [{ SFNClient, StartExecutionCommand }, { UpdateCommand }, { ConditionalCheckFailedException }] =
    await Promise.all([import('@aws-sdk/client-sfn'), import('@aws-sdk/lib-dynamodb'), import('@aws-sdk/client-dynamodb')]);
  const Key = { pk: `TRIP#${trip.tripId}`, sk: 'META' }, TableName = process.env.TABLE!, name = `${trip.tripId}-${Date.now()}`;
  return claimAndStart(
    async () => {
      try {
        await doc.send(new UpdateCommand({ TableName, Key, UpdateExpression: 'SET activeIncidentId = :s, activeExecution = :n',
          ConditionExpression: 'attribute_not_exists(activeIncidentId) OR activeIncidentId = :null', ExpressionAttributeValues: { ':s': 'starting', ':n': name, ':null': null } }));
        return true;
      } catch (e) { if (e instanceof ConditionalCheckFailedException) return false; throw e; }
    },
    () => new SFNClient({}).send(new StartExecutionCommand({ stateMachineArn: process.env.STATE_MACHINE_ARN!, name,
      input: JSON.stringify({ tripId: trip.tripId, hazard, driverKm, nowIso, timers: trip.timers }) })),
    () => update(Key.pk, Key.sk, { activeIncidentId: null }),
  );
}

/** One-time spoken heads-up for moderate/dense/unknown fog ahead (no workflow). */
export async function headsUp(trip: TripMeta, hazard: Hazard) {
  const { LambdaClient, InvokeCommand } = await import('@aws-sdk/client-lambda');
  const f = hazard.fused, lang = trip.lang === 'pa' ? 'pa' : 'hi', label = SOURCE_LABEL[lang];
  const key = f.category === 'UNKNOWN' ? 'dataMissing' : 'headsUp';
  await update(`TRIP#${trip.tripId}`, 'META', { headsUpSegs: [...(trip.headsUpSegs ?? []), hazard.segIdx] });
  await new LambdaClient({}).send(new InvokeCommand({ FunctionName: process.env.NOTIFY_FN!, InvocationType: 'Event', Payload: Buffer.from(JSON.stringify({
    tripId: trip.tripId, to: 'driver', key, vars: { km: Math.max(1, hazard.kmAhead), vis: visText(f, lang), source: label[f.source], speed: SPEED[f.category] ?? 40 } })) }));
}
