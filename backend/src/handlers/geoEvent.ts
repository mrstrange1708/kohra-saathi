import { onGeofenceEvent } from '../lib/incident.js';
import { realIncidentDeps } from '../lib/incidentDeps.js';
let deps: Awaited<ReturnType<typeof realIncidentDeps>> | undefined;
export async function handler(e: any) { deps ??= await realIncidentDeps(); return onGeofenceEvent(e, deps); }
