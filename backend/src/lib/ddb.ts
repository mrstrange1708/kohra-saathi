import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { Segment } from '@kohra/core';

export const doc = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } });
const T = () => process.env.TABLE!;
const ttlDays = (d: number) => Math.floor(Date.now() / 1000) + d * 86400;

export const getItem = async <X = any>(pk: string, sk: string) => (await doc.send(new GetCommand({ TableName: T(), Key: { pk, sk } }))).Item as X | undefined;
export const putItem = (item: Record<string, unknown>) => doc.send(new PutCommand({ TableName: T(), Item: item }));
export const update = (pk: string, sk: string, set: Record<string, unknown>) => {
  const keys = Object.keys(set);
  return doc.send(new UpdateCommand({ TableName: T(), Key: { pk, sk },
    UpdateExpression: 'SET ' + keys.map((k, i) => `#k${i} = :v${i}`).join(', '),
    ExpressionAttributeNames: Object.fromEntries(keys.map((k, i) => [`#k${i}`, k])),
    ExpressionAttributeValues: Object.fromEntries(keys.map((k, i) => [`:v${i}`, set[k]])) }));
};
const query = async (pk: string, prefix: string, limit?: number, newestFirst = false) => (await doc.send(new QueryCommand({
  TableName: T(), KeyConditionExpression: 'pk = :p AND begins_with(sk, :s)', ExpressionAttributeValues: { ':p': pk, ':s': prefix },
  Limit: limit, ScanIndexForward: !newestFirst }))).Items ?? [];

export const getTrip = (id: string) => getItem(`TRIP#${id}`, 'META');
export const listActiveTrips = async () => (await doc.send(new QueryCommand({ TableName: T(), IndexName: 'gsi1',
  KeyConditionExpression: 'gsi1pk = :a', ExpressionAttributeValues: { ':a': 'TRIP#ACTIVE' } }))).Items ?? [];
export const getSegments = async (id: string) => ((await getItem(`TRIP#${id}`, 'ROUTE'))?.segs ?? []) as Segment[];
export const latestPosition = async (id: string) => (await query(`TRIP#${id}`, 'POS#', 1, true))[0] as { lat: number; lon: number; speedKmh: number; at: string } | undefined;
/** Ending a trip drops it from the active-trips index (REMOVE the GSI key; SET to null would be rejected). */
export const endTrip = (id: string, why: string) => doc.send(new UpdateCommand({ TableName: T(), Key: { pk: `TRIP#${id}`, sk: 'META' },
  UpdateExpression: 'SET #s = :s, endedWhy = :w, endedAt = :t REMOVE gsi1pk', ExpressionAttributeNames: { '#s': 'status' },
  ExpressionAttributeValues: { ':s': 'ENDED', ':w': why, ':t': new Date().toISOString() } }));
export const recentPositions = (id: string, n: number) => query(`TRIP#${id}`, 'POS#', n, true);
/** Truthy while an incident is starting or running, so two scans can't start two workflows. */
export const getActiveIncident = async (id: string) => {
  const t = await getTrip(id); if (!t?.activeIncidentId) return undefined;
  return (await getItem(`TRIP#${id}`, `INC#${t.activeIncidentId}`)) ?? { incidentId: t.activeIncidentId };
};
export const putScan = (id: string, at: string, segs: Segment[]) => putItem({ pk: `TRIP#${id}`, sk: `SCAN#${at}`, at, ttl: ttlDays(2),
  segs: segs.map(s => ({ idx: s.idx, km: s.km, fused: s.fused })) });
export const recentScans = async (id: string, n = 2) => (await query(`TRIP#${id}`, 'SCAN#', n, true)).map(i => i.segs as Segment[]).reverse();
export const recentAlerts = (id: string, n = 10) => query(`TRIP#${id}`, 'ALERT#', n, true);
export const putObs = (at: string, points: unknown[]) => putItem({ pk: 'OBS#corridors', sk: at, points, ttl: ttlDays(14) });
