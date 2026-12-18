# Kohra Saathi Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A fog co-driver for truck drivers. It fuses measured, official and forecast visibility along a route, runs an AWS Step Functions incident loop (alert → owner permission → geofenced safe stop → recovery), and speaks to the driver in his language.

**Architecture:**
- `core/` is pure TypeScript with no AWS: fog rules, fusion, look-ahead, templates, clock and route segmenting. It is fully unit-tested.
- `backend/` holds Lambda handlers that wrap `core` with AWS SDK v3 calls, plus a Step Functions definition.
- `infra/` is a single CDK stack in ap-south-1.
- `web/` is one React + Vite PWA with `/drive/:token` (driver) and `/owner` (dashboard).
- Replay mode drives the *real* Tracker, Geofence, EventBridge and Step Functions path from a recorded fog night.

**Tech Stack:** Node 22, TypeScript 5, pnpm workspaces, Vitest, AWS CDK v2 (TS), AWS SDK v3 (`@aws-sdk/client-*`), React 18 + Vite + vite-plugin-pwa, MapLibre GL, `web-push`, esbuild (via CDK `NodejsFunction`).

**Spec:** `docs/specs/2026-12-18-kohra-saathi-design.md`. Read it first; section numbers below (§) refer to it.

## Global Constraints

**Account and deployment**
- Region `ap-south-1`. AWS CLI profile `kohra`, so every CLI or CDK command uses `--profile kohra` / `AWS_PROFILE=kohra`.
- One CDK stack named `KohraSaathi`. Every resource is tagged `project=kohra-saathi`. Never touch other resources in the account; it already has another project.
- Resource names and descriptions use hyphens, never em dashes.

**Repo**
- Fresh public repo `mrstrange1708/kohra-saathi`. Commit often; history must stay inside 17–20 Dec 2026. No FuseOS code.
- Do not add Claude/AI mentions to README.md until the final writeup task. The AI-tool disclosure goes there, as the rules require.

**Fog bands (IMD, §4.2), exact**

| Category | Visibility |
|---|---|
| CLEAR | ≥ 1000 |
| SHALLOW | 500–999 |
| MODERATE | 200–499 |
| DENSE | 50–199 |
| VERY_DENSE | < 50 |
| UNKNOWN | no fresh data; treated as severity 2 |

**Fusion and look-ahead**
- METAR counts only if it is within 50 km and no more than 90 min old. **Measured always wins.** IMD and physics can only escalate. Physics risk means RH ≥ 97, T−Td < 1.5 °C, wind < 8 km/h, and local night.
- Look-ahead window: 40 km or 45 min ETA. Recovery: every segment within 25 km is ≥ 200 m on 2 consecutive checks. Segment length: 5 km.

**Timers**
- Live: `ownerTimeoutSec`=180, `stopTimeoutSec`=1800, `stopDwellSec`=180, `recoveryWaitSec`=600.
- Replay: 30, 120, 10, 20.
- Replay speed: 20×, with a tick every 15 s real.

**Driver experience**
- The driver never sees English. Hindi and Punjabi templates are hand-written. Other languages come from Amazon Translate and are labelled "machine-translated."
- Polly voice: Kajal, neural, `hi-IN`, ap-south-1. Other languages use the browser's `speechSynthesis`.
- Safety default: the driver is told to stop **before** owner approval; owner silence never blocks it. Unknown data means caution, never "all clear."

**Data credits**
- Open-Meteo is called only server-side, CC-BY credit in README. Use model `ecmwf_ifs` only, never GFS or CMA.
- aviationweather.gov: ≤ 100 req/min. Its `visib` field is in statute miles; convert with ×1609.34.

## Review Focus

1. **METAR with `9999`, `CAVOK` or a missing `visib`.** Expect ≥ 10000 m measured, not UNKNOWN or 0. Pinned in Task 2.
2. **Driver hasn't sent GPS yet.** Look-ahead must use the planned departure and route km 0. It must not crash or treat the driver as "no hazard." Pinned in Task 3.
3. **Duplicate geofence ENTER, or ENTER before the stop token exists.** Expect exactly one `SendTaskSuccess`, and `stoppedAt` recorded. Pinned in Task 10.
4. **Owner taps Approve after the incident closed, or twice.** Expect HTTP 409 with a message, no Lambda error, and the timeline unchanged. Pinned in Task 10.
5. **Open-Meteo or aviationweather times out or returns 5xx.** Expect UNKNOWN (caution) for those segments, the scan finishes, and other trips aren't affected. Pinned in Task 7.

---

## File Structure

```
package.json, pnpm-workspace.yaml, tsconfig.base.json, vitest.workspace.ts
core/src/types.ts      shared types (below)        core/src/fog.ts      classify()
core/src/fuse.ts       fuse()                      core/src/metar.ts    parseMetar()
core/src/ahead.ts      hazardAhead(), leaveAfter(), recovered()
core/src/route.ts      segmentRoute(), positionKm()
core/src/clock.ts      tripNow()                   core/src/templates.ts render(), TEMPLATES
core/src/index.ts      re-exports                  core/test/*.test.ts
backend/src/lib/{ddb,openmeteo,aviationweather,imd,location,polly,translate,push}.ts  AWS + HTTP adapters
backend/src/handlers/{api,fogScan,geoEvent,notify,incidentSteps,replay}.ts
backend/statemachine/incident.asl.json
infra/bin/app.ts, infra/lib/kohra-stack.ts
web/src/{main.tsx,api.ts,i18n.ts,audio.ts}, web/src/pages/{Drive,Owner,Pick}.tsx
data/nights/2026-01-08_delhi-lucknow.json, data/stops.json, scripts/fetch-night.ts, scripts/e2e-replay.ts
docs/LIMITS.md, README.md
```

### Shared types: `core/src/types.ts` (created in Task 1; every task uses these names)

```ts
export type Category = 'CLEAR'|'SHALLOW'|'MODERATE'|'DENSE'|'VERY_DENSE'|'UNKNOWN';
export type Source = 'MEASURED'|'ESTIMATE'|'NONE';
export type Lang = 'hi'|'pa'|'bn'|'ta'|'te'|'mr'|'gu'|'kn'|'ml'|'ur';
export interface Metar { icao: string; lat: number; lon: number; visM: number; obsTime: string; rvrM?: number }
export interface FuseInput { now: string; metar?: Metar & { distKm: number }; modelVisM?: number;
  imdColor?: 1|2|3|4; physics?: { rh: number; tC: number; tdC: number; windKmh: number; isNight: boolean } }
export interface Fused { category: Category; visM?: number; source: Source; tags: ('OFFICIAL'|'RISK')[];
  observedAt?: string; station?: string }
export interface Segment { idx: number; lat: number; lon: number; km: number; etaOffsetMin: number;
  nh?: string; district?: string; fused?: Fused }
export interface Hazard { kind: 'INCIDENT'|'HEADS_UP'; segIdx: number; kmAhead: number; fused: Fused }
export interface Stop { name: string; lat: number; lon: number; km: number; kind: 'PLACES'|'CURATED'|'NONE' }
```

---

### Task 1: Workspace + fog classification

**Files:**
- Create: root `package.json` (workspaces, scripts `test`, `build`), `pnpm-workspace.yaml` (`core`, `backend`, `infra`, `web`, `scripts`), `tsconfig.base.json` (strict, ES2022, NodeNext), `core/package.json` (`@kohra/core`), `core/src/types.ts`, `core/src/fog.ts`, `core/src/index.ts`
- Test: `core/test/fog.test.ts`

**Interfaces:**
- Produces: `classify(visM: number | undefined): Category`, `severity(c: Category): 0|1|2|3|4` (UNKNOWN → 2), and the types above.

- [ ] **Step 1: Write the failing test**

```ts
test.each([[1000,'CLEAR'],[999,'SHALLOW'],[500,'SHALLOW'],[499,'MODERATE'],[200,'MODERATE'],
  [199,'DENSE'],[50,'DENSE'],[49,'VERY_DENSE'],[0,'VERY_DENSE']])('%i m -> %s', (v,c)=>expect(classify(v)).toBe(c));
test('undefined -> UNKNOWN', ()=>expect(classify(undefined)).toBe('UNKNOWN'));
test('UNKNOWN severity is caution', ()=>expect(severity('UNKNOWN')).toBe(2));
```

- [ ] **Step 2:** Run `pnpm -C core vitest run`. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement `classify` and `severity` in `core/src/fog.ts`.
- [ ] **Step 4:** Run `pnpm -C core vitest run`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(core): workspace and IMD fog classification`.

### Task 2: METAR parsing + fusion

**Files:** Create `core/src/metar.ts`, `core/src/fuse.ts`. Test `core/test/metar.test.ts`, `core/test/fuse.test.ts`.

**Interfaces:**
- Consumes: `classify`, `severity` (Task 1).
- Produces:
  - `parseMetar(api: { icaoId: string; lat: number; lon: number; visib?: number|string; rawOb: string; obsTime: number|string }): Metar`
  - `fuse(i: FuseInput): Fused`
  - `haversineKm(a:{lat:number;lon:number}, b:{lat:number;lon:number}): number`, exported from `metar.ts`

- [ ] **Step 1: Write the failing tests**

```ts
// metar
expect(parseMetar({icaoId:'VILK',lat:26.76,lon:80.88,visib:0.16,obsTime:'2026-12-18T03:00:00Z',
  rawOb:'METAR VILK 180300Z VRB02KT 0250 R27/0700 FG VV/// 09/09 Q1018'}).visM).toBe(250); // raw metres win over rounded visib
expect(parseMetar({...base, rawOb:'METAR VIDP 180300Z 00000KT 9999 NSC 12/05 Q1020', visib:'6+'}).visM).toBe(10000);
expect(parseMetar({...base, rawOb:'METAR VIDP 180300Z 00000KT CAVOK 12/05 Q1020', visib:undefined}).visM).toBe(10000);
expect(parseMetar({...base, rawOb:'METAR VILK 180300Z VRB02KT 0250 R27/0700 FG'}).rvrM).toBe(700);
// fuse
const now='2026-12-18T03:30:00Z', m=(visM:number,obs='2026-12-18T03:00:00Z',distKm=10)=>({icao:'VILK',lat:0,lon:0,visM,obsTime:obs,distKm});
expect(fuse({now, metar:m(50), modelVisM:5400})).toMatchObject({category:'VERY_DENSE',source:'MEASURED',visM:50}); // the 18-Dec miss
expect(fuse({now, metar:m(50,'2026-12-18T01:30:00Z'), modelVisM:5400}).source).toBe('ESTIMATE');       // >90 min stale
expect(fuse({now, metar:m(50,undefined,60), modelVisM:5400}).source).toBe('ESTIMATE');                  // >50 km
expect(fuse({now, modelVisM:3000, imdColor:1})).toMatchObject({category:'DENSE',tags:['OFFICIAL']});    // red escalates to >= DENSE
expect(fuse({now, modelVisM:3000, imdColor:2}).category).toBe('MODERATE');                              // orange to >= MODERATE
expect(fuse({now, modelVisM:30, imdColor:3}).category).toBe('VERY_DENSE');                              // never de-escalates
expect(fuse({now, modelVisM:3000, physics:{rh:98,tC:8,tdC:7.2,windKmh:4,isNight:true}})).toMatchObject({category:'MODERATE',tags:['RISK']});
expect(fuse({now})).toMatchObject({category:'UNKNOWN',source:'NONE'});
```

- [ ] **Step 2:** Run `pnpm -C core vitest run`. Expected: FAIL.
- [ ] **Step 3:** Implement.
  - `parseMetar`: the first 4-digit group after the wind group is metres. `9999` or `CAVOK` gives 10000. `R\d\d[LRC]?/P?(\d{4})` gives `rvrM`. If there's no raw visibility, fall back to `Number(visib)*1609.34` (`'6+'` → 10000).
  - `fuse`: follows §4.3 rules 1–4 in order.
- [ ] **Step 4:** Run `pnpm -C core vitest run`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(core): METAR parsing and measured-first fusion`.

### Task 3: Route segmenting, clock, look-ahead, recovery

**Files:** Create `core/src/route.ts`, `core/src/clock.ts`, `core/src/ahead.ts`. Test `core/test/route.test.ts`, `core/test/ahead.test.ts`.

**Interfaces:**
- Consumes: `Segment`, `Fused`, `Hazard`, `severity`, `haversineKm`.
- Produces:
  - `segmentRoute(line: [number,number][] /*[lon,lat]*/, totalMin: number, stepKm = 5): Segment[]`. ETA is proportional to distance.
  - `positionKm(segs: Segment[], p: {lat:number;lon:number}): number`. Returns the km of the nearest segment.
  - `tripNow(t: { mode:'live'|'replay'; replayStart?: string; replayStartedAt?: string; speed?: number }, realNow: Date): Date`
  - `hazardAhead(segs: Segment[], driverKm: number, minutesSinceDepart: number): Hazard | null`
  - `leaveAfter(segsByHour: (h:number)=>Segment[], departIso: string): string | null`
  - `recovered(history: Segment[][], driverKm: number): boolean`. `history` holds the last 2 scans.

- [ ] **Step 1: Write the failing tests**

```ts
const line:[number,number][]=[[77.2,28.6],[77.2,29.05]];                  // ~50 km due north
const segs=segmentRoute(line, 60);
expect(segs.length).toBe(11); expect(segs[10].km).toBeCloseTo(50,0); expect(segs[5].etaOffsetMin).toBeCloseTo(30,0);
expect(positionKm(segs,{lat:28.78,lon:77.2})).toBeCloseTo(20,0);
expect(tripNow({mode:'replay',replayStart:'2026-01-08T18:00:00Z',replayStartedAt:'2026-12-19T10:00:00Z',speed:20},
  new Date('2026-12-19T10:01:00Z')).toISOString()).toBe('2026-01-08T18:20:00.000Z');
const f=(c:Category,visM?:number)=>({category:c,visM,source:'ESTIMATE' as const,tags:[]});
const withFog=(i:number,c:Category)=>segs.map(s=>({...s,fused:s.idx===i?f(c,40):f('CLEAR',5000)}));
expect(hazardAhead(withFog(6,'VERY_DENSE'),0,0)).toMatchObject({kind:'INCIDENT',segIdx:6,kmAhead:30});
expect(hazardAhead(withFog(10,'VERY_DENSE'),0,0)).toBeNull();                                            // 50 km / 60 min: outside 40 km AND 45 min
const dense3=segs.map(s=>({...s,fused:[3,4,5].includes(s.idx)?f('DENSE',120):f('CLEAR',5000)}));
expect(hazardAhead(dense3,0,0)).toMatchObject({kind:'INCIDENT',segIdx:3});                               // DENSE x3 consecutive
expect(hazardAhead(withFog(4,'DENSE'),0,0)).toMatchObject({kind:'HEADS_UP'});
expect(hazardAhead(withFog(2,'VERY_DENSE'),20,0)).toBeNull();                                            // behind the driver
expect(hazardAhead(withFog(3,'VERY_DENSE'),0,0)).not.toBeNull();                                         // no GPS yet => km 0
```

  `recovered`: true only when every segment within 25 km ahead is ≥ 200 m in both scans. Add one true case and one false case (one scan still at 150 m).

- [ ] **Step 2:** Run `pnpm -C core vitest run`. Expected: FAIL.
- [ ] **Step 3:** Implement.
  - `segmentRoute` walks the polyline, accumulating `haversineKm`, and emits a point every `stepKm` plus the end point.
  - `leaveAfter` tries departures every 30 min for up to 8 h and returns the first one where no segment the truck reaches is above MODERATE.
- [ ] **Step 4:** Run `pnpm -C core vitest run`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(core): route segments, replay clock, hazard look-ahead, recovery`.

### Task 4: Driver message templates

**Files:** Create `core/src/templates.ts`. Test `core/test/templates.test.ts`.

**Interfaces:**
- Produces:
  - `type TemplateKey = 'headsUp'|'stopAhead'|'ownerApproved'|'notStopped'|'resume'|'noStop'|'dataMissing'`
  - `TEMPLATES: Record<'hi'|'pa', Record<TemplateKey,string>>`, with `{km}` `{vis}` `{source}` `{stop}` `{stopKm}` `{speed}` `{owner}` placeholders.
  - `render(lang: 'hi'|'pa', key: TemplateKey, vars: Record<string,string|number>): string`
  - `SOURCE_LABEL: Record<'hi'|'pa', Record<Source,string>>`

- [ ] **Step 1: Write the failing tests.**
  - Every key exists in `hi` and `pa`.
  - `render` leaves no `{` behind when all vars are given.
  - `render('hi','stopAhead',{km:12,vis:40,source:'…',stop:'X',stopKm:6})` contains `'12'`, `'40'` and `'6'`.
  - `render` throws on a missing var.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Hindi copy is from §4.5, for example `stopAhead`:

  > "आगे {km} किलोमीटर पर बहुत घना कोहरा है, {vis} मीटर ({source})। {stop} पर रुक जाइए, {stopKm} किलोमीटर।"

  `ownerApproved`:

  > "{owner} जी ने कहा है, रुक जाओ, देरी की चिंता मत करो।"

  `resume`:

  > "कोहरा कम हो गया है ({vis} मीटर)। अब चल सकते हो, {speed} किलोमीटर प्रति घंटा तक।"

  `noStop` (§4.5 rule 3, NHAI):

  > "अगले ले-बाय में पूरी तरह साइड में रुकिए, हैज़र्ड लाइट जलाइए, हाईवे पर मत रुकिए।"

  Write the Punjabi in Gurmukhi with the same meaning.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(core): Hindi and Punjabi driver templates`.

### Task 5: Recorded fog night (data, network once, then offline)

**Files:** Create `scripts/fetch-night.ts`, `data/nights/2026-01-08_delhi-lucknow.json`, `data/stops.json`.

**Interfaces:**
- Produces a JSON file with this shape:

  ```
  { id, from:'Delhi', to:'Lucknow', startUtc:'2026-01-08T16:30:00Z', endUtc:'2026-01-09T04:30:00Z',
    grid: { [cellKey:string]: { lat, lon, hourly: { time:string[]; visibility:number[]; rh:number[]; t:number[]; td:number[]; wind:number[] } } },
    metars: { [icao:string]: { lat, lon, obs: { time:string; rawOb:string }[] } },
    route: [number,number][], routeMinutes:number }
  ```

  `cellKey = `${lat.toFixed(1)},${lon.toFixed(1)}``. That's 22:00–10:00 IST.

- [ ] **Step 1:** Write the script (run with `pnpm tsx scripts/fetch-night.ts`).
  - Route: Amazon Location `geo-routes` `CalculateRoutes` (Delhi 28.6139,77.2090 → Lucknow 26.8467,80.9462, `TravelMode: 'Truck'`, `LegGeometryFormat: 'Simple'`), using profile `kohra`.
  - Segment it with `segmentRoute`.
  - For each unique 0.1° cell, call Open-Meteo `https://historical-forecast-api.open-meteo.com/v1/forecast?latitude=..&longitude=..&start_date=2026-01-08&end_date=2026-01-09&hourly=visibility,relative_humidity_2m,temperature_2m,dew_point_2m,wind_speed_10m&models=ecmwf_ifs&timezone=GMT`, with 200 ms between calls.
  - METARs for VIDP, VIAG and VILK come from IEM: `https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?station=VIDP&data=metar&year1=2026&month1=1&day1=8&year2=2026&month2=1&day2=9&tz=Etc/UTC&format=onlycomma&latlon=yes`.
- [ ] **Step 2:** Run it. Expected: the file is written; `jq '.metars.VILK.obs | length'` > 10; at least one VILK `rawOb` between 19:00Z and 22:00Z on 8 Jan contains `0050`.
- [ ] **Step 3:** Write `data/stops.json` by hand: ≥ 6 curated wayside amenities or toll plazas on the Yamuna and Agra–Lucknow Expressways, each `{name, lat, lon}` with its source URL in a `src` field. **Do not invent any**; if you can't verify one, leave it out.
- [ ] **Step 4:** Add `core/test/night.test.ts`. Load the file, fuse every segment at 2026-01-08T21:00Z using the METAR + model from the file, and assert some segment near Lucknow is `VERY_DENSE` with `source:'MEASURED'`. Run it. Expected: PASS.
- [ ] **Step 5:** Commit: `data: recorded fog night 8-9 Jan 2026 Delhi to Lucknow`.

### Task 6: CDK stack skeleton + deploy

**Files:** Create `infra/package.json`, `infra/cdk.json`, `infra/bin/app.ts`, `infra/lib/kohra-stack.ts`, `backend/package.json`, `backend/src/handlers/api.ts` (health route only).

**Interfaces:**
- Produces these resources, and passes their names to every Lambda as env vars:
  - DynamoDB `kohra` (PK `pk`, SK `sk`, TTL `ttl`, GSI1 `gsi1pk`/`gsi1sk`, on-demand) → `TABLE`
  - S3 `kohra-assets-{account}` (audio, imd cache, nights; CloudFront OAC) → `ASSETS_BUCKET`
  - S3 web bucket + CloudFront distribution serving `/` from the web bucket and `/audio/*` from assets
  - Location Tracker `kohra-trucks` linked to Geofence Collection `kohra-stops` → `TRACKER`, `GEOFENCES`
  - HTTP API with `ANY /{proxy+}` → `api` Lambda, `OWNER_KEY` env from an SSM SecureString `/kohra/owner-key`
  - CfnOutputs: `ApiUrl`, `WebUrl`

- [ ] **Step 1:** Write the stack. Use `NodejsFunction` with Node 22 and arm64, Powertools Logger, tag `project=kohra-saathi`, and `Tags.of(app).add('project','kohra-saathi')`.
- [ ] **Step 2:** Run `pnpm -C infra cdk bootstrap aws://501608988662/ap-south-1 --profile kohra`. Expected: success, or "already bootstrapped". First run `aws cloudformation describe-stacks --stack-name CDKToolkit --profile kohra`; if a bootstrap stack exists, keep it.
- [ ] **Step 3:** Run `pnpm -C infra cdk deploy --profile kohra --require-approval never`. Expected: outputs `ApiUrl` and `WebUrl`.
- [ ] **Step 4:** Run `curl $ApiUrl/health`. Expected: `{"ok":true}`.
- [ ] **Step 5:** Commit: `infra: CDK stack with table, buckets, CloudFront, Location tracker and geofences, API`.

### Task 7: Live fog recorder + `fogScan`

**Files:** Create `backend/src/lib/openmeteo.ts`, `backend/src/lib/aviationweather.ts`, `backend/src/lib/ddb.ts`, `backend/src/handlers/fogScan.ts`, `backend/test/fogScan.test.ts`. Modify `infra/lib/kohra-stack.ts` to add the EventBridge Scheduler `rate(10 minutes)` → `fogScan`.

**Interfaces:**
- Consumes: `fuse`, `parseMetar`, `haversineKm`, `hazardAhead`, `tripNow`.
- Produces:
  - `getModel(cells: {lat:number;lon:number}[], hourIso: string): Promise<Map<string, {visM?:number; rh?:number; tC?:number; tdC?:number; windKmh?:number}>>` (from `openmeteo.ts`)
  - `getMetars(icaos: string[]): Promise<Metar[]>` (from `aviationweather.ts`)
  - DDB helpers `putItem`, `getTrip(id)`, `listActiveTrips()`, `putSegments(tripId, segs)`, `getActiveIncident(tripId)`
  - Handler `fogScan(event: { tripId?: string; source?: 'replay' })`. With no `tripId`, it scans every active trip **and** records `OBS#` for the 3 recorder corridors (§4.11).
  - When `hazardAhead` returns `INCIDENT` and there's no active incident, it calls `StartExecution` with `{tripId, hazard, timers}`. For `HEADS_UP`, it calls `notify` once per segment.

- [ ] **Step 1: Write the failing test.** Use a mocked fetch: Open-Meteo returns 503 and METAR returns `[]`. Assert every segment is `fused.category==='UNKNOWN'` and the handler resolves, with no throw (Review Focus 5). Also: when Open-Meteo works and VILK METAR is `0050`, the segments near VILK are `VERY_DENSE MEASURED`.
- [ ] **Step 2:** Run `pnpm -C backend vitest run`. Expected: FAIL.
- [ ] **Step 3:** Implement.
  - Batch Open-Meteo with multi-location (comma-separated lat/lon lists, ≤ 50 per call). Each fetch has a 5 s timeout via `AbortSignal.timeout(5000)`.
  - Corridor waypoints are hard-coded in `fogScan.ts`. Delhi–Lucknow: Noida, Mathura, Agra, Etawah, Kannauj, Unnao, Lucknow. Delhi–Amritsar: Sonipat, Panipat, Karnal, Ambala, Ludhiana, Jalandhar, Amritsar. Delhi–Jaipur: Gurugram, Rewari, Behror, Shahpura, Jaipur. Store lat/lon for each.
- [ ] **Step 4:** Run tests, then deploy and run `aws lambda invoke --function-name <fogScan> --profile kohra /dev/stdout`. Expected: `OBS#` items appear in DDB. **This starts tonight's recording.**
- [ ] **Step 5:** Commit: `feat: fog scan with measured-first fusion and live corridor recorder`.

### Task 8: Trips API (Routes, Tracker, positions, stop detection)

**Files:** Create `backend/src/lib/location.ts`. Modify `backend/src/handlers/api.ts`. Test `backend/test/api.test.ts`.

**Interfaces:**
- Produces these routes (§4.7):

  | Method | Path | Notes |
  |---|---|---|
  | POST | `/trips` | Body `{driverName, ownerName, lang, from:{lat,lon,label}, to:{lat,lon,label}, departAt, mode}`. Returns `{tripId, driverUrl}` |
  | GET | `/trips/{id}` | Returns `{trip, segments, incident?}` |
  | POST | `/trips/{id}/position` | Body `{lat, lon, speedKmh, at}` |
  | POST | `/trips/{id}/push` | |

- **Auth:** owner routes need header `x-owner-key`. Driver routes accept `?t=<token>`; the server stores `sha256(token)` and compares in constant time.
- **Location helpers:**
  - `calcRoute(from,to): Promise<{line:[number,number][]; minutes:number}>` uses `GeoRoutesClient.CalculateRoutesCommand`, Truck mode.
  - `updatePosition(deviceId, p)` uses `BatchUpdateDevicePosition`.
- **Stop detection:** on each position, if `speedKmh < 3` has lasted `stopDwellSec` and an incident has a `stopToken`, call `SendTaskSuccess`.

- [ ] **Step 1: Write the failing tests.** Use mocked SDK clients (`aws-sdk-client-mock`):
  - POST /trips without the owner key returns 401.
  - A good request returns 201 with `driverUrl` matching `/drive/[A-Za-z0-9_-]{32,}`.
  - GET with a wrong `t` returns 403.
  - Positions of 0 km/h spanning 200 s with an active incident trigger exactly one `SendTaskSuccess`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run tests, deploy, then `curl -XPOST $ApiUrl/trips -H "x-owner-key: …" -d '{…Delhi→Lucknow…}'`. Expected: 201, and GET shows ~100+ segments.
- [ ] **Step 5:** Commit: `feat: trips API with Amazon Location routes and tracker`.

### Task 9: Notify (Polly + S3 cache + Translate + Web Push)

**Files:** Create `backend/src/lib/polly.ts`, `backend/src/lib/translate.ts`, `backend/src/lib/push.ts`, `backend/src/handlers/notify.ts`. Test `backend/test/notify.test.ts`.

**Interfaces:**
- Produces `notify(e: { tripId: string; to: 'driver'|'owner'; key: TemplateKey; vars: Record<string,string|number>; repeat?: boolean }): Promise<{ text: string; audioUrl?: string; lang: Lang; machineTranslated: boolean }>`.
  - Writes `{at, to, key, text, audioUrl}` onto the trip's `ALERT#{iso}` item, which the UI polls.
  - Sends web push when subscriptions exist.
- **Polly:** `synth(text): Promise<string /*CloudFront /audio/{sha1}.mp3*/>`. It checks S3 `HeadObject` first and only synthesizes on a miss. Engine `neural`, voice `Kajal`, `LanguageCode 'hi-IN'`.
- **Translate:** `translateTemplate(lang, key): Promise<string>`. It translates the `hi` template with Translate, protecting placeholders by swapping `{km}` → `__KM__` and back, then caches in `TPL#{lang}`.

- [ ] **Step 1: Write the failing tests:**
  - A second `synth` of the same text calls `HeadObject` but not `SynthesizeSpeech`.
  - `lang:'ta'` returns `machineTranslated:true`, with every placeholder value present in `text`.
  - A Polly error still returns `text`, with no `audioUrl` (the device uses TTS).
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. `hi` and `pa` both get Polly audio; `pa` audio uses the Hindi rendering, per §4.8.
- [ ] **Step 4:** Run tests, then deploy. Invoke notify for a test trip; `curl -I` on the `audioUrl` returns 200 `audio/mpeg`.
- [ ] **Step 5:** Commit: `feat: voice alerts with Polly, Translate cache and web push`.

### Task 10: Incident state machine (the core loop)

**Files:** Create `backend/statemachine/incident.asl.json`, `backend/src/handlers/incidentSteps.ts`, `backend/src/handlers/geoEvent.ts`. Modify `api.ts` to add `POST /incidents/{id}/approve` and `POST /incidents/{id}/stopped`. Modify `infra` to add the state machine (Standard), the EventBridge rule `source: aws.geo, detail-type: "Location Geofence Event", detail.EventType: ENTER` → `geoEvent`, and IAM. Test `backend/test/incident.test.ts`.

**Interfaces:**
- `incidentSteps` is one Lambda switched on `step`:
  - `create` → `{incidentId}`
  - `findStop` → `Stop`: Places within (driverKm+2, hazardKm−2), then `data/stops.json`, then `{kind:'NONE'}`
  - `makeGeofence` → `PutGeofence` id `{incidentId}`, circle 300 m
  - `saveToken {kind:'owner'|'stop', token}` → if `kind==='stop'` and `stoppedAt` is already set, call `SendTaskSuccess` immediately
  - `checkRecovery` → `{recovered:boolean}`
  - `close`, `escalate`
- **ASL:** follows §4.5 exactly. The Parallel branch has the owner branch (`.waitForTaskToken`, `TimeoutSeconds.$ = $.timers.ownerTimeoutSec`) and the stop branch (`.waitForTaskToken` with `stopTimeoutSec`, Catch timeout → escalate → wait again once). Then the recovery loop (`Wait SecondsPath $.timers.recoveryWaitSec` → `checkRecovery` → Choice).
- **`geoEvent`:** dedupes on the event `id` with a DDB conditional put (`EVT#{id}`, TTL 1 d). Finds the incident by `GeofenceId`. Sets `stoppedAt`. If there's a `stopToken`, calls `SendTaskSuccess`.
- **API:**
  - `approve` → `SendTaskSuccess(ownerToken)` then `notify ownerApproved`. If the incident is closed or the token was already used, return 409 `{error:'incident not awaiting approval'}`.
  - `stopped` → only when the last position speed < 3, else 409.

- [ ] **Step 1: Write the failing tests:**
  - Two identical geofence events produce exactly one `SendTaskSuccess` (Review Focus 3).
  - ENTER before `saveToken stop` records `stoppedAt`, and the later `saveToken stop` calls `SendTaskSuccess` immediately.
  - Approve twice: the first returns 200, the second returns 409, and the timeline length doesn't change (Review Focus 4).
  - Approve on a closed incident returns 409.
  - `findStop` with no Places results inside the window returns a curated stop when one is in the window, else `kind:'NONE'`. It never returns a stop at or beyond hazard km.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Validate the ASL with `aws stepfunctions validate-state-machine-definition --definition file://backend/statemachine/incident.asl.json --profile kohra`. Expected: `"result": "OK"`.
- [ ] **Step 4:** Run tests, then deploy.
- [ ] **Step 5:** Commit: `feat: Step Functions incident loop with owner permission and geofenced auto-stop`.

### Task 11: Replay mode + end-to-end run

**Files:** Create `backend/src/handlers/replay.ts`, `scripts/e2e-replay.ts`. Modify `api.ts` to add `POST /trips/{id}/replay`. Modify `infra` so the replay Lambda has a 15-min timeout and the night JSON is uploaded to S3 by `BucketDeployment`.

**Interfaces:**
- `POST /trips/{id}/replay` sets `mode:'replay'`, `replayStart`, `replayStartedAt=now` and `speed=20`, then starts the `replay` Lambda asynchronously.
- `replay(e:{tripId})` loops every 15 s real, up to 14 min, then re-invokes itself until the trip arrives. Each tick it:
  1. computes `tripNow`;
  2. moves the truck along the route at the recorded truck pace, slowing to 20 km/h on approach and halting inside the stop geofence while an incident is awaiting a stop;
  3. calls the real `BatchUpdateDevicePosition`;
  4. writes `POS#`;
  5. calls `fogScan({tripId, source:'replay'})`, which reads the model and METAR **from the night JSON in S3** instead of the network.
- `fogScan` reads replay data when `trip.mode==='replay'`; add an adapter interface in `openmeteo.ts` and `aviationweather.ts`.
- `scripts/e2e-replay.ts` creates a trip, starts a replay, polls GET every 10 s, and auto-approves via the API when an incident is awaiting approval. It asserts the incident timeline contains, in order, `ALERTED`, `OWNER_APPROVED`, `STOPPED`, `RESUMED` and `CLOSED`, within 25 min.

- [ ] **Step 1:** Write `e2e-replay.ts` with the assertions above.
- [ ] **Step 2:** Run it against the deployed stack. Expected: FAIL, since there's no replay yet.
- [ ] **Step 3:** Implement the replay and replay adapters.
- [ ] **Step 4:** Run `pnpm tsx scripts/e2e-replay.ts`. Expected: PASS. The Step Functions console shows a green execution.
- [ ] **Step 5:** Commit: `feat: replay a real recorded fog night through the live AWS loop`.

### Task 12: Driver PWA

**Files:** Create `web/` (Vite React TS, `vite-plugin-pwa`), `web/src/pages/Pick.tsx`, `web/src/pages/Drive.tsx`, `web/src/api.ts`, `web/src/i18n.ts`, `web/src/audio.ts`. Modify `infra` so `BucketDeployment` deploys `web/dist`, with `VITE_API_URL` baked in.

**Interfaces:**
- Consumes: `GET /trips/{id}?t=`, `POST /position`, `POST /push`, `POST /incidents/{id}/stopped`, and the `ALERT#` items in the GET response.
- **Pick screen:** language buttons in their own scripts (§4.8 list), saved to `localStorage` inside try/catch.
- **Drive screen** (layout §4.9):
  - Full-width category colour, distance ahead, visibility + source label, a giant speed number, and the next stop.
  - The "रुक गया ✓" button renders only when the last speed < 3.
  - Auto-plays new alert audio once and repeats once. With no `audioUrl`, it uses `speechSynthesis` with `lang` = BCP-47 (`pa-IN` …).
  - Screen Wake Lock, re-acquired on `visibilitychange`.
  - `watchPosition` → POST every 15 s. A "tap to start" overlay unlocks audio, since browsers block autoplay until a gesture.
- **Driver UI shows zero English strings.** `i18n.ts` has `hi` and `pa` hand-written; other languages get their UI strings from Translate once at build time, via a script that writes `web/src/i18n.generated.json`.

- [ ] **Step 1:** Add `web/src/i18n.test.ts`: every UI key exists for every `Lang`, and no `hi`/`pa` value matches `/^[A-Za-z ]+$/`. Run `pnpm -C web vitest run`. Expected: FAIL.
- [ ] **Step 2:** Implement the screens.
- [ ] **Step 3:** Run `pnpm -C web vitest run && pnpm -C web build`. Expected: PASS, and the build emits `manifest.webmanifest` and `sw.js`.
- [ ] **Step 4:** Deploy, open `WebUrl/drive/<token>` on a phone, and start a replay. The phone speaks Hindi when the incident starts, and the colour turns red.
- [ ] **Step 5:** Commit: `feat(web): language-first driver screen with voice and wake lock`.

### Task 13: Owner dashboard

**Files:** Create `web/src/pages/Owner.tsx`. Modify `infra` to add an Amazon Location Maps API key (`CfnAPIKey`, allow `geo-maps:GetTile` and `geo-maps:GetStaticMap`, referer `WebUrl`), output `MapStyleUrl`.

**Interfaces:**
- Consumes: `GET /trips/{id}`, `POST /trips`, `POST /trips/{id}/replay`, `POST /incidents/{id}/approve`.
- **Map:** MapLibre with the Amazon Location `Standard` style. The route polyline is coloured per segment category (CLEAR green → VERY_DENSE red, UNKNOWN grey dashed), and the truck marker comes from the last `POS#`.
- **Incident card:** shows a big "Haan, ruk jao ✓ Allow stop" button while the state is `AWAITING_OWNER`.
- **Other UI:**
  - Timeline list.
  - "Start replay: 8–9 Jan 2026" button.
  - Owner key entry stored in `localStorage` (try/catch).
  - Legend explaining Measured / Official / Estimate.

- [ ] **Step 1:** Implement, then run `pnpm -C web build`. Expected: PASS.
- [ ] **Step 2:** Deploy, then run a full replay from the dashboard. The approve button resumes the driver phone ("…जी ने कहा है…"), and the timeline fills in.
- [ ] **Step 3:** Commit: `feat(web): owner dashboard with fog-coloured route, approval and timeline`.

### Task 14: P1 AWS extras (each independent; do in this order, skip any that blocks > 45 min)

Each item gets one test or check, then a commit.

- **14a. Bedrock owner summary.**
  - First run `aws bedrock-runtime converse … apac.amazon.nova-lite-v1:0 --profile kohra`. If it still says "being verified", skip.
  - `incidentSteps step=summary` calls Converse with a Guardrail (`CfnGuardrail`, denied topics: medical/legal claims; the APAC guardrail profile) and passes the timeline JSON.
  - The guard extracts every number in the output and requires each one to appear in the timeline, else it uses the template summary.
  - Test: an output with an invented number falls back.
- **14b. IMD official layer.**
  - Fetch `https://dss.imd.gov.in/dwr_img/GIS/fogwarningportal/highway_line_fog_warning.geojson` once per scan into S3 and match segment `nh` + `district`, setting `imdColor = day1_color`.
  - Test with a 3-feature fixture.
- **14c. Cognito.** A user pool and hosted UI for the owner. The API accepts either a Cognito JWT (HTTP API JWT authorizer) or `x-owner-key`.
- **14d. AppSync Events.** API `kohra-live` with a channel namespace `trips`. `notify`, `geoEvent` and `replay` publish to `trips/{id}`, and the web subscribes, keeping 5 s polling as the fallback.
- **14e. Transcribe streaming voice ack.** On the Drive screen, when speed < 3, a mic button streams to Transcribe (`hi-IN`/`pa-IN`). The phrases "haan"/"ruk gaya"/"ਹਾਂ" call `/stopped`.
- **14f. X-Ray + CloudWatch dashboard.**
  - Enable active tracing on Lambdas and the state machine.
  - Build a dashboard `kohra-saathi` with three widgets:
    1. alerts sent (EMF metric `AlertsSent`)
    2. incidents by state
    3. fogScan duration

### Task 15: README, LIMITS, architecture diagram, submission

**Files:** Modify `README.md`. Create `docs/LIMITS.md`, `docs/architecture.png` (exported from a diagram of §3).

- [ ] **Step 1:** README contents, from §4.13:
  - problem stats with source
  - persona
  - architecture diagram
  - AWS table
  - Measured/Official/Estimate table
  - how to run (`pnpm i && pnpm test && pnpm -C infra cdk deploy --profile kohra`)
  - live URL
  - video link
  - data credits
  - **"AI tools used" line (required by the hackathon rules)**
- [ ] **Step 2:** Write LIMITS.md from §9, word for word in meaning.
- [ ] **Step 3:** Run `pnpm test`. Expected: every package passes. Run e2e replay once more. Expected: PASS.
- [ ] **Step 4:** Commit and push: `docs: README, limits, architecture`.
