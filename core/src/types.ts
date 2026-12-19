export type Category = 'CLEAR' | 'SHALLOW' | 'MODERATE' | 'DENSE' | 'VERY_DENSE' | 'UNKNOWN';
export type Source = 'MEASURED' | 'OFFICIAL' | 'ESTIMATE' | 'NONE';
export type Lang = 'hi' | 'pa' | 'bn' | 'ta' | 'te' | 'mr' | 'gu' | 'kn' | 'ml' | 'ur';
export interface Metar { icao: string; lat: number; lon: number; visM: number; obsTime: string; rvrM?: number }
export interface FuseInput {
  now: string;
  metar?: Metar & { distKm: number };
  modelVisM?: number;
  imdColor?: 1 | 2 | 3 | 4;
  physics?: { rh: number; tC: number; tdC: number; windKmh: number; isNight: boolean };
  /** IST night (18:00-09:00). IMD warnings only apply at night; undefined means unknown, so they apply. */
  isNight?: boolean;
}
export interface Fused {
  category: Category; visM?: number; source: Source; tags: ('OFFICIAL' | 'RISK')[];
  observedAt?: string; station?: string;
}
export interface Segment {
  idx: number; lat: number; lon: number; km: number; etaOffsetMin: number;
  nh?: string; district?: string; fused?: Fused;
}
export interface Hazard { kind: 'INCIDENT' | 'HEADS_UP'; segIdx: number; kmAhead: number; fused: Fused }
export interface Stop { name: string; lat: number; lon: number; km: number; kind: 'PLACES' | 'CURATED' | 'NONE' }
