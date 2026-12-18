export interface TripClock { mode: 'live' | 'replay'; replayStart?: string; replayStartedAt?: string; speed?: number }

/** Every Lambda reads "now" from here so a recorded night can replay through the live AWS path. */
export function tripNow(t: TripClock, realNow: Date): Date {
  if (t.mode !== 'replay' || !t.replayStart || !t.replayStartedAt) return realNow;
  const elapsed = realNow.getTime() - Date.parse(t.replayStartedAt);
  return new Date(Date.parse(t.replayStart) + elapsed * (t.speed ?? 1));
}
