import { onExecutionEnded, onGeofenceEvent } from '../lib/incident.js';
import { realIncidentDeps } from '../lib/incidentDeps.js';
let deps: Awaited<ReturnType<typeof realIncidentDeps>> | undefined;
/** EventBridge target for both geofence ENTER and incident execution TIMED_OUT/ABORTED/FAILED. */
export async function handler(e: any) {
  deps ??= await realIncidentDeps();
  return e['detail-type'] === 'Step Functions Execution Status Change' ? onExecutionEnded(e.detail, deps) : onGeofenceEvent(e, deps);
}
