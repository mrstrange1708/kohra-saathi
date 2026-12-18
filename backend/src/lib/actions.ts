import type { Hazard } from '@kohra/core';
import type { TripMeta } from '../handlers/fogScan.js';

// Wired in Tasks 9-10 (notify + Step Functions). Until then they only log.
export async function startIncident(trip: TripMeta, hazard: Hazard, driverKm: number, nowIso: string) {
  console.log(JSON.stringify({ msg: 'incident (not yet wired)', tripId: trip.tripId, hazard, driverKm, nowIso }));
}
export async function headsUp(trip: TripMeta, hazard: Hazard) {
  console.log(JSON.stringify({ msg: 'heads-up (not yet wired)', tripId: trip.tripId, hazard }));
}
