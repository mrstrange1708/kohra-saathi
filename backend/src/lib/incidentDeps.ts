import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import { PutCommand } from '@aws-sdk/lib-dynamodb';
import type { IncidentDeps } from './incident.js';
import * as db from './ddb.js';

/** A synchronous invoke that fails still returns 200 with FunctionError set: surface it so the state machine retries. */
export function notifyResult(r: { FunctionError?: string; Payload?: Uint8Array }) {
  const body = JSON.parse(Buffer.from(r.Payload ?? []).toString() || '{}');
  if (r.FunctionError) throw new Error(`notify failed: ${body.errorType ?? r.FunctionError}: ${body.errorMessage ?? ''}`);
  return body;
}

export async function realIncidentDeps(): Promise<IncidentDeps> {
  const [{ GeoPlacesClient, SearchNearbyCommand }, { LocationClient, PutGeofenceCommand, BatchDeleteGeofenceCommand }, { SFNClient, SendTaskSuccessCommand }, { LambdaClient, InvokeCommand }] =
    await Promise.all([import('@aws-sdk/client-geo-places'), import('@aws-sdk/client-location'), import('@aws-sdk/client-sfn'), import('@aws-sdk/client-lambda')]);
  const places = new GeoPlacesClient({}), loc = new LocationClient({}), sfn = new SFNClient({}), lambda = new LambdaClient({});
  const Collection = process.env.GEOFENCES!;
  return {
    now: () => new Date(),
    getItem: db.getItem, putItem: db.putItem, update: db.update,
    claimEvent: async id => {
      try { await db.doc.send(new PutCommand({ TableName: process.env.TABLE!, Item: { pk: `EVT#${id}`, sk: 'EVT', ttl: Math.floor(Date.now() / 1000) + 86400 }, ConditionExpression: 'attribute_not_exists(pk)' })); return true; }
      catch (e) { if (e instanceof ConditionalCheckFailedException) return false; throw e; }
    },
    getSegments: db.getSegments, recentScans: db.recentScans, latestPosition: db.latestPosition,
    places: async pts => (await Promise.all(pts.map(p => places.send(new SearchNearbyCommand({ QueryPosition: [p.lon, p.lat], QueryRadius: 3000, MaxResults: 10,
      Filter: { IncludeCategories: ['restaurant', 'fueling_station'] } }))
      .catch(err => { console.error(JSON.stringify({ msg: 'places failed', err: String(err) })); return { ResultItems: [] }; }))))
      .flatMap(r => (r.ResultItems ?? []).map(i => ({ name: i.Title!, lon: i.Position![0], lat: i.Position![1], category: i.Categories?.[0]?.Id }))),
    curatedStops: (await import('../../../data/stops.json', { with: { type: 'json' } })).default as any[],
    geofence: {
      put: (id, c) => loc.send(new PutGeofenceCommand({ CollectionName: Collection, GeofenceId: id, Geometry: { Circle: { Center: [c.lon, c.lat], Radius: c.radiusM } } })),
      remove: id => loc.send(new BatchDeleteGeofenceCommand({ CollectionName: Collection, GeofenceIds: [id] })),
    },
    sfn: { success: (token, output) => sfn.send(new SendTaskSuccessCommand({ taskToken: token, output: JSON.stringify(output) })) },
    notify: async e => {
      return notifyResult(await lambda.send(new InvokeCommand({ FunctionName: process.env.NOTIFY_FN!, Payload: Buffer.from(JSON.stringify(e)) })));
    },
    summaryLlm: async prompt => {
      const { BedrockRuntimeClient, ConverseCommand } = await import('@aws-sdk/client-bedrock-runtime');
      const r = await new BedrockRuntimeClient({}).send(new ConverseCommand({
        modelId: process.env.SUMMARY_MODEL!, messages: [{ role: 'user', content: [{ text: prompt }] }], inferenceConfig: { maxTokens: 200, temperature: 0.2 },
        guardrailConfig: { guardrailIdentifier: process.env.GUARDRAIL_ID!, guardrailVersion: 'DRAFT' },
      }));
      if (r.stopReason === 'guardrail_intervened') throw new Error('guardrail intervened');
      return r.output?.message?.content?.map(c => c.text ?? '').join('') ?? '';
    },
  };
}
