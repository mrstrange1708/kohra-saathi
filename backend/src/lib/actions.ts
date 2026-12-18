import type { Hazard } from '@kohra/core';
import { SOURCE_LABEL } from '@kohra/core';
import type { TripMeta } from '../handlers/fogScan.js';
import { update } from './ddb.js';

const SPEED: Record<string, number> = { MODERATE: 40, DENSE: 30, UNKNOWN: 40 };

/** Start the Step Functions incident loop (spec §4.5). */
export async function startIncident(trip: TripMeta & { timers?: Record<string, number> }, hazard: Hazard, driverKm: number, nowIso: string) {
  const { SFNClient, StartExecutionCommand } = await import('@aws-sdk/client-sfn');
  await update(`TRIP#${trip.tripId}`, 'META', { activeIncidentId: 'starting' });
  await new SFNClient({}).send(new StartExecutionCommand({ stateMachineArn: process.env.STATE_MACHINE_ARN!, name: `${trip.tripId}-${Date.now()}`,
    input: JSON.stringify({ tripId: trip.tripId, hazard, driverKm, nowIso, timers: trip.timers }) }));
}

/** One-time spoken heads-up for moderate/dense/unknown fog ahead (no workflow). */
export async function headsUp(trip: TripMeta, hazard: Hazard) {
  const { LambdaClient, InvokeCommand } = await import('@aws-sdk/client-lambda');
  const f = hazard.fused, label = SOURCE_LABEL[trip.lang === 'pa' ? 'pa' : 'hi'];
  const key = f.category === 'UNKNOWN' ? 'dataMissing' : 'headsUp';
  await update(`TRIP#${trip.tripId}`, 'META', { headsUpSegs: [...(trip.headsUpSegs ?? []), hazard.segIdx] });
  await new LambdaClient({}).send(new InvokeCommand({ FunctionName: process.env.NOTIFY_FN!, InvocationType: 'Event', Payload: Buffer.from(JSON.stringify({
    tripId: trip.tripId, to: 'driver', key, vars: { km: Math.max(1, hazard.kmAhead), vis: f.visM ?? '?', source: label[f.source], speed: SPEED[f.category] ?? 40 } })) }));
}
