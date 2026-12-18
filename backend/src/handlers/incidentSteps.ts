import { steps, type StepInput } from '../lib/incident.js';
import { realIncidentDeps } from '../lib/incidentDeps.js';
let deps: Awaited<ReturnType<typeof realIncidentDeps>> | undefined;
export async function handler(e: StepInput) { deps ??= await realIncidentDeps(); return steps(e, deps); }
