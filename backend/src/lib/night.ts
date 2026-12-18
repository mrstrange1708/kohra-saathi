import night from '../../../data/nights/2026-01-08_delhi-lucknow.json' with { type: 'json' };
import type { RecordedNight } from '@kohra/core';

export const NIGHT = night as unknown as RecordedNight;
/** Replay starts at km 60 (past Ghaziabad) at 22:45 IST on 8 Jan 2026: clear road, and dense fog forms ahead
 *  from ~23:30 IST (ECMWF) between km 115 and 440, lifting only around 11:30 IST. */
export const REPLAY_SIM_START = '2026-01-08T17:15:00Z';
export const REPLAY_SPEED = 30, REPLAY_FAST_FORWARD = 240, REPLAY_TICK_SEC = 15, REPLAY_START_KM = 60;
