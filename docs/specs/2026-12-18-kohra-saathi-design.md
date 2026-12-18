# Kohra Saathi — Design (HLD + LLD)

*AWS Winter Hacks 2026 · solo build · written 2026-12-18 · deadline Sun 2026-12-20 23:59 IST (we submit by 20:00)*

> **One line:** A fog co-driver for truck drivers on north Indian highways. It speaks the driver's language, warns them before they drive into dense fog, gets the owner's permission to stop, guides them to a safe dhaba, and tells them when it's safe to go again. The driver never has to touch the phone while moving.

---

## 1. Why this exists

- **The pain is real and deadly.** MoRTH's *Road Accidents in India 2024* (Table 3.8) counts 33,955 "foggy & misty" crashes and **15,115 deaths** in 2024, which is 8.5% of all road deaths. Fog crashes kill **~29% more people per crash** than crashes in clear weather (44.5 vs 34.5 deaths per 100 crashes).
- **It's happening right now.** On 16 Dec 2025 at ~04:30, a pile-up at Yamuna Expressway milestone 127 (Mathura) killed 13. The same day, 23 people died in fog crashes across UP. IMD's press release of 15 Dec 2026 warns of very dense fog (<50 m) this week.
- **There's an official gap.** MoRTH (Dec 2024) said IMD has *no plans* for advance fog warnings on roads. Here is what exists today:
  - The IMD highway fog portal gives one colour per district per day. It has no metres, no hours and no push alerts.
  - The NHAI–Jio pilot covers only Jio users and only known zones.
  - Google Maps fog reports are user-reported, not forecast.

  **Nobody warns a specific driver about a specific stretch at the time they'll reach it, in their own language.**
- **The human insight past winners didn't have.** Truck drivers keep driving into fog because of **delivery pressure from the owner**. A warning alone doesn't change that. *Permission to stop* does. Kohra Saathi makes the owner part of the loop: one tap, and the driver hears *"Ramesh ji ne kaha hai — ruk jao, delay ki chinta mat karo."*

### Personas (used in the video)
- **Sukhwinder Singh, the driver** (protagonist). He drives Delhi → Lucknow overnight via the Yamuna and Agra–Lucknow expressways and speaks Punjabi and Hindi. His phone is mounted on the dashboard.
- **Ramesh Yadav, the fleet owner** (Delhi). He owns 6 trucks. He is the person who can say "stop, the delay is fine."

### Goals
1. Warn the driver before dense fog, for *his* route at *his* arrival time, by voice, in his language.
2. Close the loop: warning → owner permission → driver reaches a safe stop → visibility recovers → "safe to go."
3. Show every number honestly: **Measured** (airport sensor), **Official** (IMD warning) or **Estimate** (forecast model).
4. AWS visibly does the real work in the demo: geofences, Step Functions and Polly.

### Non-goals
- Not a navigation app. Turn-by-turn directions are Google Maps' job.
- No collision avoidance and no claims of exact-metre accuracy.
- No native Android app, no phone calls and no SMS. India SMS needs DLT registration and AWS can't place voice calls to India in 2 days. See §9.

### Anti-goals (it fails even if it "works")
- **The driver has to tap the phone while the truck is moving.** That's the unsafe behaviour we exist to prevent.
- **It ever says "all clear" when it doesn't know.** Unknown means caution.
- **The AI decides a safety action.** Rules decide. AI only words the owner's summary.
- **AWS services are added for show.** Every service listed below has a job.

---

## 2. Approaches considered

| | Approach | Trade-off | Verdict |
|---|---|---|---|
| A | **Installable web app (PWA) + serverless AWS.** Driver mode and owner mode share one codebase. | Works on any Android phone from a link, judges can open it, and it's buildable solo. Background GPS is weak, which we fix with Screen Wake Lock because the phone sits on the dash anyway. | **Chosen** |
| B | Native Android (Kotlin) driver app + web dashboard | Better background GPS. But it's two codebases, needs an APK install, judges can't easily try it, and costs ~1 extra day | Rejected (time) |
| C | WhatsApp bot / phone calls / SMS | Truest fit for truckers. But WhatsApp needs Meta Business verification, SMS needs DLT, and AWS can't place India voice calls | Rejected (not possible by Sunday). Noted in "future" |

On the data side:
- **Chosen:** fuse three sources: airport METAR (measured), the IMD highway warning (official) and the Open-Meteo ECMWF forecast (estimate), plus a physics backup rule.
- **Rejected:** model-only. On 18 Dec 2026 the model said 5.4 km while Lucknow airport *measured* 50 m.

---

## 3. HLD — architecture

```
                     ┌──────────────────────── AWS ap-south-1 (Mumbai) · all CDK ────────────────────────┐
                     │                                                                                     │
  Owner (browser) ───┼─► CloudFront ─► S3 (PWA)                                                          │
  Driver (phone PWA)─┼─► CloudFront ─► API Gateway HTTP API ─► Lambda `api`                              │
                     │                                   │  POST /trips ───► Location Routes (route+ETA)  │
                     │                                   │  POST /position ─► Location Tracker ──┐        │
                     │                                   │  POST /approve ──► Step Functions     │        │
                     │                                   ▼                   (SendTaskSuccess)   │        │
                     │                               DynamoDB (single table)                     │        │
                     │                                                                           ▼        │
                     │  EventBridge Scheduler (every 10 min) ─► Lambda `fogScan`        Location Geofences │
                     │        ├─ Open-Meteo ECMWF visibility (estimate)                 (safe-stop circles) │
                     │        ├─ aviationweather METAR (measured)                              │ ENTER     │
                     │        ├─ IMD highway fog geojson (official, cached in S3)              ▼           │
                     │        └─ rules → hazard ahead? ─► Step Functions `incident`  ◄── EventBridge rule  │
                     │                                      │                          Lambda `geoEvent`   │
                     │                                      ├─ Location Places (next dhaba/fuel/lay-by)    │
                     │                                      ├─ Lambda `notify` ─► Polly (hi-IN, Kajal)     │
                     │                                      │      └─ S3 audio cache · Web Push (VAPID)    │
                     │                                      ├─ Translate (pa/bn/ta/te/mr/gu/kn/ml/ur text) │
                     │                                      └─ Bedrock Nova Lite (owner trip summary only) │
                     │  CloudWatch logs + dashboard · S3 recorded-night data (replay)                      │
                     └─────────────────────────────────────────────────────────────────────────────────────┘
```

### What each AWS service does (and why it isn't decoration)

| Service | Real job | Seen in demo? |
|---|---|---|
| **Amazon Location: Routes** | Delhi→Lucknow route geometry and per-point ETA. Split into 5 km segments | Route on map |
| **Amazon Location: Places** | Finds the next safe stop ahead (dhaba / fuel station / truck lay-by), 3–25 km ahead | Stop name spoken |
| **Amazon Location: Tracker + Geofences** | Driver position feeds a tracker linked to a geofence collection. **Arriving at the dhaba geofence automatically confirms "driver stopped"**, with no tap | ⭐ Key moment |
| **Amazon Location: Maps** | Owner dashboard basemap (MapLibre) | Dashboard |
| **EventBridge Scheduler** | Fog scan every 10 min (1 min in replay) | Console cutaway |
| **EventBridge rule** | `aws.geo` geofence ENTER → `geoEvent` Lambda | Console cutaway |
| **Step Functions** | The incident: alert → wait for owner permission (task token) → wait for stop (task token) → recovery loop → "safe to go." Has timeouts and escalation | ⭐ Graph turns green live |
| **Lambda** (TypeScript) | api, fogScan, notify, geoEvent, recovery, replay | — |
| **DynamoDB** | Trips, segments, positions, observations, incidents (single table, TTL) | — |
| **Polly** (Kajal neural, hi-IN) | Spoken Hindi alerts. MP3s cached in S3 by text hash | ⭐ Voice in the cab |
| **Translate** | Templates → Punjabi, Bengali, Tamil, Telugu, Marathi, Gujarati, Kannada, Malayalam, Urdu. Translated once and cached. Labelled "machine-translated" | Language picker |
| **Bedrock** (Nova Lite, APAC profile) | Morning trip summary for the owner, written from the incident timeline. A number-check guard compares it against the record and falls back to a template | Owner screen (P1) |
| **S3 + CloudFront** | PWA hosting, audio cache, recorded-night data, IMD geojson cache | — |
| **CloudWatch** | Logs, one dashboard of alerts sent / incidents / scan latency | Optional |
| **CDK** | Everything above, one `cdk deploy` | README |

Tools that aren't AWS: React + Vite + TypeScript PWA, MapLibre GL, `web-push` (VAPID) npm lib, Vitest, pnpm. Data from Open-Meteo (CC-BY 4.0, credited), aviationweather.gov, IMD.

---

## 4. LLD

### 4.1 Repo layout (fresh public repo, first commit after this doc is approved)
```
kohra-saathi/
  core/        pure TS, no AWS: fog rules, fusion, hazard-ahead, templates, clock  (Vitest)
  backend/     Lambda handlers (import core) + Step Functions ASL
  infra/       CDK app (one stack)
  web/         React+Vite PWA: /drive/:token, /owner, /replay
  data/        recorded nights: 2026-01-08_09 Delhi→Lucknow (Open-Meteo historical + IEM METAR)
  docs/        this design, architecture diagram, LIMITS.md
```

### 4.2 Fog classification (IMD bands): `core/fog.ts`
| Category | Visibility | Truck advice (template) | Severity |
|---|---|---|---|
| CLEAR | ≥ 1000 m | — | 0 |
| SHALLOW | 500–999 m | Fog lights on, keep lane | 1 |
| MODERATE | 200–499 m | ≤ 40 km/h, fog lights, no overtaking | 2 |
| DENSE | 50–199 m | ≤ 30 km/h (NHAI advisory), blinkers, plan a stop | 3 |
| VERY_DENSE | < 50 m | **Stop at the next safe place** | 4 |
| UNKNOWN | no fresh data | Treated as MODERATE ("data missing — drive with caution") | 2 |

### 4.3 Fusion per segment: `core/fuse.ts` (pure function, the heart of the tests)
Inputs:
- `metar?`: nearest airport ≤ 50 km, age ≤ 90 min, metres. Use `visib × 1609.34`, or parse `rawOb`.
- `model?`: Open-Meteo `ecmwf_ifs` visibility at the segment's ETA hour.
- `imd?`: IMD highway colour 1–4 for that NH and district.
- `physics?`: RH, temperature, dew point, wind at the ETA hour.

Rules, in order:
1. If METAR exists, `vis = metar`, `source = MEASURED`. **Measured always wins.**
2. Otherwise, if model exists, `vis = model`, `source = ESTIMATE`.
3. **Escalate, never de-escalate.**
   - If IMD is red/orange, or physics flags fog risk (RH ≥ 97 %, T−Td < 1.5 °C, wind < 8 km/h, local night), raise the category to at least MODERATE (orange) or DENSE (red), and tag `+OFFICIAL` / `+RISK`.
   - These sources can only make the category *worse*.
4. With no inputs, return UNKNOWN.

Output: `{category, visM?, source, tags[], observedAt}`. Every number shown in the UI carries its source label.

### 4.4 Hazard-ahead: `core/ahead.ts`
- Using the driver's last position (or the planned start time if not moving), find the first segment ahead within **40 km or 45 min ETA** where the category is ≥ DENSE.
- If it's VERY_DENSE, or DENSE for ≥ 3 consecutive segments → **start an incident** (if none is active for this trip).
- If it's MODERATE/DENSE (single) → a **one-time voice heads-up** per segment, with no workflow.
- **Before departure:** if the route has VERY_DENSE between ETA now and ETA +2 h, the trip screen shows "Leave after HH:MM?", the earliest time when every segment the truck would reach is ≤ MODERATE.

### 4.5 Incident state machine: `backend/incident.asl.json` (Standard)
```
CreateIncident (DDB)  ─► FindSafeStop (see rule below)
   ─► CreateStopGeofence (circle 300 m)
   ─► NotifyDriver   "Aage {km} km par bahut ghana kohra ({vis} m, {source}). {stop} par ruk jaiye — {stopKm} km."
   ─► Parallel (both branches start at once, so a fast arrival is never lost):
        ├─ Owner branch: AskOwner (waitForTaskToken, ownerTimeoutSec)  push: "Sukhwinder {km} km se very dense fog. Stop allow karein?  ETA +~{h}h"
        │      ├─ approved ─► NotifyDriver "Ramesh ji ne kaha hai — ruk jao, delay ki chinta mat karo."
        │      └─ timeout  ─► mark owner_silent (safety default: driver was ALREADY told to stop; we never wait on the owner)
        └─ Stop branch: WaitForStop (waitForTaskToken, stopTimeoutSec)
               resumed by: geofence ENTER (geoEvent λ)  OR  speed < 3 km/h for stopDwellSec (api λ on position)  OR  driver "Ruk gaya" button (shown ONLY when speed < 3)
               timeout ─► Escalate: owner push "Driver not stopped", louder repeat to driver ─► WaitForStop (once more) ─► log
        (if the owner approves after the stop, the driver still hears the permission message — it removes the pressure to leave early)
   ─► RecoveryLoop: Wait recoveryWaitSec ─► check segments ahead 25 km
        all ≥ 200 m on 2 consecutive checks (measured preferred) ─► NotifyDriver "Kohra kam ho gaya ({vis} m). Ab chal sakte ho — 40 km/h tak." ─► Close
   ─► CloseIncident (timeline) ─► (P1) OwnerSummary via Bedrock
```
- Task tokens are stored on the incident item.
- `geoEvent` dedupes on the EventBridge event id, because events can arrive more than once. If ENTER arrives before a stopToken is stored, `geoEvent` writes `stoppedAt` on the incident, and the Stop branch checks that flag before it waits.

**Timers are parameters, not constants.** The execution input carries `ownerTimeoutSec`, `stopTimeoutSec`, `stopDwellSec` and `recoveryWaitSec`.
- Live: 180 / 1800 / 180 / 600.
- Replay: 30 / 120 / 10 / 20 real seconds.
- While a stop is pending in replay, the replay truck slows to approach speed and halts inside the geofence, the way an obeying driver would.

**FindSafeStop rule.** The stop must lie **before** the hazard: between driver position +2 km and hazard start −2 km along the route.
1. Search Places for truck stop / dhaba / fuel station near route points in that window.
2. If there's none, use a small curated `data/stops.json` of expressway amenities (toll plazas, wayside amenities, fuel), labelled "curated."
3. If there's still none, give no stop name: "Agle lay-by mein poori tarah side mein rukiye, hazard lights on — highway par mat rukiye" (NHAI: don't park on the carriageway).

The stop's name in the demo is whatever Places returns. It is never invented.

### 4.6 DynamoDB: one table `kohra`, PK/SK, TTL attr `ttl`
| PK | SK | Attributes |
|---|---|---|
| `TRIP#{id}` | `META` | ownerId, driverName, lang, origin, dest, departAt, mode `live\|replay`, clockOffset, status, driverTokenHash, pushSubs[] |
| `TRIP#{id}` | `SEG#{idx:04}` | lat, lon, km, etaOffsetMin, nh, district, last fused result |
| `TRIP#{id}` | `POS#{iso}` | lat, lon, speedKmh (TTL 3 d) |
| `TRIP#{id}` | `INC#{id}` | state, segIdx, category, vis, source, stop{name,lat,lon,km}, ownerToken, stopToken, timeline[], summary |
| `OBS#{cell 0.1°}` | `{iso}` | model/metar/imd/fused snapshot (TTL 7 d). Also the **live recorder** for building future replays |
| `TPL#{lang}` | `{templateKey}` | translated template text (cache) |

GSI1 is `status` + `departAt`, used to list active trips for `fogScan`.

### 4.7 API (HTTP API → one `api` Lambda, router inside)
| Method | Path | Auth | Does |
|---|---|---|---|
| POST | `/trips` | owner key | Location CalculateRoutes → 5 km segments → DDB. Returns driver link `/drive/{token}` + QR |
| GET | `/trips/{id}` | owner key or driver token | trip + segments fused + active incident (polled every 5 s by the UI) |
| POST | `/trips/{id}/position` | driver token | Tracker BatchUpdateDevicePosition + POS item + stop detection |
| POST | `/trips/{id}/push` | driver/owner | save Web Push subscription |
| POST | `/incidents/{id}/approve` | owner key | SendTaskSuccess(ownerToken) |
| POST | `/incidents/{id}/stopped` | driver token, only when speed < 3 | SendTaskSuccess(stopToken) |
| POST | `/trips/{id}/replay` | owner key | start replay of a recorded night at 20× speed |
| GET | `/audio/{hash}.mp3` | public, via CloudFront | Polly-cached clip |

**Auth (my call):**
- Owner: a single demo owner key header.
- Driver: an unguessable per-trip token in the link, with only its hash stored.
- Cognito is P2. LIMITS.md says so.

### 4.8 Voice and languages
- On first open, the driver picks a language. Choices are shown in their own scripts: हिन्दी · ਪੰਜਾਬੀ · বাংলা · தமிழ் · తెలుగు · मराठी · ગુજરાતી · ಕನ್ನಡ · മലയാളം · اردو. There is no English on the driver side.
- **Text:**
  - Hindi and Punjabi templates are hand-written (reviewed by us).
  - The others come from Amazon Translate once per template and are cached in `TPL#`, labelled "machine-translated."
- **Voice:**
  - Hindi → Polly Kajal (neural, ap-south-1), cached MP3.
  - Other languages → the phone's built-in `speechSynthesis` in that language, labelled. Polly has no Punjabi/Tamil/etc. voices. This is stated honestly.
  - Punjabi drivers also get the Hindi Polly voice as an option. Most north-Indian truckers understand Hindi.
- Alerts **auto-play** and repeat once.
- The screen stays on with the Screen Wake Lock API, so the phone is a dash display.

### 4.9 Driver screen (one screen, glanceable from 1 m)
```
┌─────────────────────────────┐
│ ████████ ORANGE ███████████ │  ← full-width colour = category
│      🌫️  घना कोहरा           │
│      12 km आगे · 80 m        │  ← distance · visibility
│      [Measured · Agra 01:40] │  ← source label
│                              │
│          30                  │  ← giant speed limit km/h
│         km/h                 │
│                              │
│ ⛽ {stop name} · 6 km        │  ← next safe stop (real Places result)
│ 🔊 (auto-plays)              │
│ [ रुक गया ✓ ] ← only when stopped │
└─────────────────────────────┘
```

### 4.10 Owner dashboard
- A map with the truck icon and route segments coloured by category, so the fog bands are visible.
- An incident card with a big **"Haan, ruk jao" (Allow stop)** button.
- An incident timeline: *alerted 01:52 → owner approved 01:53 → stopped at {Places result} 02:14 → resumed 06:50*.
- The P1 morning summary.
- A **Replay** button to start the recorded night.

### 4.11 Replay mode (the demo and the test harness)
- **Recorded night:** **8–9 Jan 2026, Delhi → Lucknow**. During it, Lucknow airport measured 50 m (00:30–03:30 IST) and the model said 60–100 m.
- **Sources:** Open-Meteo Historical Forecast API (ECMWF) + the IEM METAR archive (VIDP, VILK). Saved as JSON in `data/` so the demo never depends on the network.
- **Clock:** every Lambda reads time from `core/clock.ts` (`tripNow = replayStart + (realNow − replayStartedAt) × speed`). Replay speed is **20×** (1 real minute ≈ 20 sim minutes ≈ 20 km), so a 7-hour night plays in about 21 minutes. The video speeds up the quiet parts.
- **Scans in replay:** the `replay` ticker runs a fogScan for the trip on **every tick (every 15 s real ≈ 5 km)**, not via the scheduler, so the 40 km look-ahead always stays ahead of the truck.
- **Movement:** a `replay` Lambda moves the truck along the route and calls **the real Tracker API**. Geofences, EventBridge and Step Functions all fire for real, so the demo is genuinely AWS running, not a video trick.
- **Live recorder:** starts **tonight**. Every 10 min it writes `OBS#` snapshots (model + METAR + IMD) at points every 25 km on three corridors:
  - Delhi→Lucknow (Yamuna + Agra–Lucknow Expressways)
  - Delhi→Amritsar (NH44)
  - Delhi→Jaipur (NH48)

  That gives us a real 19–20 Dec 2026 night, *including IMD official warnings*, as a second replay.
- **Official (IMD) label:**
  - **Source:** the IMD highway fog portal file `highway_line_fog_warning.geojson`, from `dss.imd.gov.in/dwr_img/GIS/fogwarningportal/`. About 9.6 MB; cached in S3 once per scan cycle and matched by NH + district.
  - **Replays:** the Jan recorded night has no IMD archive, so that replay shows only Measured + Estimate. We don't make up IMD values. "Official" appears in live mode and in the recorder night.
  - **Priority:** IMD fusion is **P1**.

### 4.12 Testing (Vitest, `core/`)
- `fog.test.ts`: band edges (49/50/199/200/499/500/999/1000 m), UNKNOWN.
- `fuse.test.ts`:
  - measured beats model (the 18 Dec case: model 5400, METAR 50 → VERY_DENSE MEASURED);
  - IMD/physics only escalate;
  - stale METAR (>90 min) is ignored.
- `ahead.test.ts`: the 40 km / 45 min window, incident vs heads-up, "leave after" time.
- `templates.test.ts`: every template in every language keeps placeholders; numbers rendered match the inputs.
- One replay integration script: run the recorded night end-to-end and assert the incident timeline has every state.

### 4.13 README / writeup must include
Problem with stats, persona, architecture diagram, the AWS table (§3), the honesty table (Measured/Official/Estimate), LIMITS.md, data credits (Open-Meteo CC-BY, aviationweather.gov, IEM, IMD), and the AI tools used (Claude Code).

---

## 5. Constraints

- **Time:** solo, ~48 working hours.
- **Region:** ap-south-1. Bedrock is called via the APAC cross-region profile.
- **Fresh repo:** the commit history must be inside 17–20 Dec. No FuseOS code.
- **Platform limits:**
  - Polly has Hindi/English voices only.
  - No India SMS/voice via AWS by Sunday.
  - PWA background GPS is limited (mitigated with wake lock).
- **Bedrock risk:** new accounts can be held for "verification." Test tonight; the owner summary falls back to a template.
- **Data rate limits:**
  - Open-Meteo: free, non-commercial, credit required, call server-side only.
  - aviationweather: 100 req/min.

## 6. Priorities (cut from the bottom)

**P0 is the closed loop on the recorded night.**
- CDK stack
- Core rules + tests
- Trip creation via Location Routes
- fogScan
- Incident Step Functions with geofence auto-stop
- Owner approve
- Polly Hindi voice
- Driver screen (Hindi/Punjabi)
- Owner map + timeline
- Replay
- README + LIMITS

**P1, extra AWS (user asked for maximum AWS). Each item has a real job, not decoration:**
- **Amazon Cognito:** real owner login, replacing the demo key.
- **AWS AppSync Events:** live push of incident and position updates to the owner map and driver screen, replacing 5 s polling.
- **Amazon Transcribe (streaming, hi-IN/pa-IN/ta-IN…):** the driver says "haan, ruk gaya" hands-free instead of tapping. This is a safety win.
- **Bedrock Guardrails:** applied to the owner summary.
- **AWS X-Ray + Powertools:** traces across API → Step Functions → Lambda, shown in the video's AWS walkthrough.

**P1:**
- IMD official-warning fusion
- Translate for the other 8 languages
- Web Push
- Bedrock owner summary
- "Leave after HH:MM"
- Live mode on a real phone
- CloudWatch dashboard

**P2:** Cognito owner login · Transcribe voice "haan" ack · the second replay night from the recorder.

## 7. Build schedule

| When | What |
|---|---|
| **Fri 18 night** | Bedrock check in console · repo + CDK skeleton deployed · `core/` rules + tests · fetch and save the 8–9 Jan recorded night · Location route Delhi→Lucknow working · start the live recorder |
| **Sat 19 AM** | fogScan + DDB · incident Step Functions + Places + geofence + geoEvent |
| **Sat 19 PM** | Driver PWA (language picker, colour screen, Polly audio, wake lock) · notify Lambda |
| **Sat 19 night** | Owner dashboard (map, approve, timeline) · replay Lambda · first full end-to-end run |
| **Sun 20 AM** | Fix bugs from the run · P1 items · test on a real phone |
| **Sun 20 PM** | README, LIMITS, architecture diagram · **record video by 17:00** · edit · upload · **submit by 20:00** |

## 8. Demo video (≤ 3:00), storyboard
1. **0:00–0:20.** Fog-highway footage plus the headline: "16 Dec 2025, Mathura, 4:30 AM, 13 dead in fog." 15,115 fog deaths in 2024.
2. **0:20–0:40.** Meet Sukhwinder and Ramesh. "Warnings don't stop trucks. *Permission* does."
3. **0:40–1:50.** Replay of 8–9 Jan, split screen of the owner map and the driver phone:
   - the fog band turns red ahead;
   - the phone speaks unprompted in Hindi/Punjabi;
   - Ramesh taps Allow and the driver hears "Ramesh ji ne kaha hai — ruk jao";
   - the truck enters the dhaba geofence;
   - **cut to the Step Functions graph turning green**;
   - morning: "Ab chal sakte ho."
4. **1:50–2:30.** Architecture diagram plus the "where AWS fits" walkthrough: Location, Step Functions, Polly, EventBridge. Then the honesty labels (Measured/Official/Estimate).
5. **2:30–3:00.** Timeline: "stopped 02:14 · resumed 06:50 · 0 km driven in <50 m fog." Close with the language picker and "Kohra Saathi — har safar, saath."

## 9. Limits (goes into LIMITS.md)
- Forecast fog is unreliable, so measured readings override the model. Airports are sparse, so segments far from an airport are labelled Estimate.
- The IMD geojson format is undocumented. The meaning of its warning codes is inferred.
- Speed limits vary by authority and season. The app shows advisory values and says "follow local signage."
- PWA GPS stops if the screen locks. A native app is future work. SMS/WhatsApp/voice calls are future work (DLT / Meta verification).
- Non-Hindi voices use the phone's TTS. Non-Hindi/Punjabi text is machine-translated.
- Not a certified safety system. When in doubt, it advises caution and never "all clear."

## 10. Left to the builder
Exact Tailwind styling, segment length tuning (5 km default), Lambda memory sizes, and the CloudWatch dashboard layout.
