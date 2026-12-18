import type { Category } from './types.js';

/** IMD fog bands. No data → UNKNOWN (treated as caution, never "clear"). */
export function classify(visM: number | undefined): Category {
  if (visM === undefined || Number.isNaN(visM)) return 'UNKNOWN';
  if (visM >= 1000) return 'CLEAR';
  if (visM >= 500) return 'SHALLOW';
  if (visM >= 200) return 'MODERATE';
  if (visM >= 50) return 'DENSE';
  return 'VERY_DENSE';
}

const SEV = { CLEAR: 0, SHALLOW: 1, MODERATE: 2, UNKNOWN: 2, DENSE: 3, VERY_DENSE: 4 } as const;
export const severity = (c: Category): 0 | 1 | 2 | 3 | 4 => SEV[c];
