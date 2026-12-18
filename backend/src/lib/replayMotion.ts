const APPROACH_KMH = 20;
export interface MotionIn { km: number; routeKm: number; cruiseKmh: number; simSec: number;
  incident?: { state: string; stopKm?: number; stopKind?: string } }
export interface MotionOut { km: number; speedKmh: number; arrived?: boolean; done?: boolean }

/** How an obeying driver moves during one replay tick (spec §4.5 replay note). */
export function stepTruck(m: MotionIn): MotionOut {
  const inc = m.incident;
  if (inc && ['STOPPED', 'RECOVERED'].includes(inc.state)) return { km: m.km, speedKmh: 0 };
  if (inc && ['ALERTED', 'AWAITING_STOP'].includes(inc.state)) {
    if (inc.stopKind === 'NONE' || inc.stopKm === undefined || inc.stopKm <= m.km) return { km: m.km, speedKmh: 0 };
    const next = m.km + APPROACH_KMH * m.simSec / 3600;
    return next >= inc.stopKm ? { km: inc.stopKm, speedKmh: 0, arrived: true } : { km: next, speedKmh: APPROACH_KMH };
  }
  const next = m.km + m.cruiseKmh * m.simSec / 3600;
  return next >= m.routeKm ? { km: m.routeKm, speedKmh: 0, done: true } : { km: next, speedKmh: m.cruiseKmh };
}
