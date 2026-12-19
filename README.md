# Kohra Saathi 🌫️🚛

**A fog co-driver for truck drivers on north Indian highways.**

Kohra Saathi warns a driver *before* he drives into dense fog. The warning is for his route, at the time he'll reach each stretch, spoken in his own language. It asks the fleet owner for permission to stop, guides the driver to a real dhaba ahead, and tells him when it's safe to drive again. The driver never has to touch the phone while the truck is moving.

> Made for **AWS Winter Hacks 2026** (WeMakeDevs × AWS).

| Owner dashboard | Driver's phone (Punjabi) |
|---|---|
| ![Owner dashboard: route coloured by fog, incident card, timeline](docs/shots/owner.png) | ![Driver screen: stop now, safe stop named](docs/shots/driver.png) |

- **Live app:** https://main.d3i8tl85zcx8l5.amplifyapp.com/owner (press *Replay the fog night of 8–9 Jan 2026*)
- **Demo video:** link added at submission

## Why
- Fog and mist crashes killed **15,115 people in India in 2024**, 8.5% of all road deaths (MoRTH, *Road Accidents in India 2024*, Table 3.8).
- A fog crash is **~29% deadlier** than a clear-weather crash: 44.5 vs 34.5 deaths per 100 crashes.
- What exists today:
  - IMD's highway fog portal gives one colour per district per day.
  - Map apps show user reports.
  - Nobody warns *this* driver about *this* stretch at the time *he* gets there, in his language.
- **Why drivers keep going:** delivery pressure from the owner. A warning alone doesn't change that, but *permission to stop* does. Kohra Saathi puts the owner in the loop. One tap, and the driver hears *"Ramesh ji ne kaha hai, ruk jao. Delay ki chinta mat karo."*

## Who
- **Sukhwinder Singh**, driver. Delhi → Lucknow overnight, speaks Punjabi and Hindi, phone on the dashboard.
- **Ramesh Yadav**, fleet owner in Delhi with 6 trucks. He is the person who can say "stop, the delay is fine."

## How it works
1. **Every 10 minutes** a scan splits each live route into 5 km segments and estimates fog at the time the truck will reach each one. It combines three sources (see the honesty table below).
2. **Dense fog within 40 km or 45 minutes ahead** starts a Step Functions incident.
3. **The incident finds a real safe stop** before the fog with Amazon Location Places (a dhaba or fuel station near the route) and draws a 300 m geofence around it.
4. **It speaks to the driver** with Polly in Hindi, with text in his language. At the same time it **asks the owner**: *"Allow the stop?"*, on his dashboard and as a push notification even when the page is closed.
5. **The truck slowing into the stop's geofence confirms the stop**, with no tap needed. Driving past at speed is logged as "drove past the safe stop", not as stopped. The driver can also say *"ruk gaya"* (Transcribe) or press one big button once parked.
6. **It checks recovery** and only says *"ab chal sakte ho"* once visibility is ≥200 m on two scans in a row. The owner gets a short summary of the night.

## Architecture
![Kohra Saathi architecture on AWS](docs/architecture.svg)

Everything is one CDK stack (`infra/`) in ap-south-1 (Mumbai).

| AWS service | Its real job here |
|---|---|
| **Amazon Location: Routes** | Truck route Delhi → Lucknow with duration, split into 5 km segments with per-segment ETA |
| **Amazon Location: Places** | Finds the safe stop: a dhaba or fuel station within 3 km of the route, before the fog |
| **Amazon Location: Tracker + Geofences** | Truck position goes to a tracker linked to a geofence collection. **Entering the stop's geofence confirms "driver stopped"** |
| **Amazon Location: Maps** | Owner dashboard basemap (MapLibre, API key) |
| **EventBridge Scheduler** | Fog scan every 10 minutes |
| **EventBridge rule** | `aws.geo` geofence ENTER → `geoEvent` Lambda → resumes the incident |
| **Step Functions** | The incident: find stop → tell driver → ask owner (task token, timeout) in parallel with wait for the stop (task token, escalation) → recovery loop → "safe to go." Any error aborts *and re-enables alerts* |
| **Lambda** (TypeScript, arm64) | api, fogScan, incidentSteps, geoEvent, notify, replay, realtime |
| **API Gateway HTTP API** | One `/{proxy+}` route into the api Lambda |
| **DynamoDB** | One table: trips, route, scans, positions, incidents, alerts. TTL on high-volume items. Stream feeds realtime |
| **AppSync Events** | Pushes a "trip changed" ping so the owner's and driver's screens refresh at once. Polling every 15 s is the fallback. Secret per-trip channels, wildcard subscribe refused |
| **Polly** (Kajal, neural, hi-IN) | Spoken alerts. MP3s cached in S3 by text hash |
| **Translate** | Driver UI and alerts in 8 more languages: Bengali, Tamil, Telugu, Marathi, Gujarati, Kannada, Malayalam, Urdu. Labelled "machine-translated" |
| **Transcribe streaming** | Hands-free "I've stopped": the driver says *"ruk gaya"*. The phone streams audio with a 60 s presigned URL |
| **Bedrock** (Nova Lite) **+ Guardrails** | Writes only the owner's after-incident summary, never a safety decision. Every number must match the record, links are rejected, and a Guardrail blocks "keep driving" advice. Otherwise a template is used |
| **Cognito** | Owner sign-in (managed login, authorization code + PKCE). The API verifies the ID token |
| **S3** | Audio cache, served through 5-minute presigned links |
| **SSM Parameter Store** | Owner key and VAPID private key (SecureString) |
| **Amplify Hosting** | The React PWA |
| **CloudWatch + X-Ray** | Dashboard `kohra-saathi` (alerts sent, incidents, Lambda errors, scan p95). EMF metric `AlertsSent`. Traces on every Lambda and the state machine |
| **CDK** | All of the above, `cdk deploy` |

## How sure are we? (shown on every warning)
| Label | Source | Rule |
|---|---|---|
| **Measured** | Airport visibility sensor (METAR, aviationweather.gov) within 50 km, under 90 minutes old | Always wins |
| **Official** | IMD highway fog warning (red / orange) on a highway line within 2 km of the route | Night only. Never overrides a measurement. Can only make the warning stronger, and then it says "under 200 m (official warning)" rather than a model number |
| **Estimate** | ECMWF IFS forecast visibility (Open-Meteo) plus a physics check (humidity, dew point, wind, night) | Used when nothing better exists |

If no source answers, the stretch is **Unknown** and treated as caution, never "all clear".

## Replay: the demo is the real system
The owner dashboard has a button that replays the real fog night of **8–9 January 2026** on Delhi → Lucknow. That night Lucknow airport reported 50 m visibility from 00:30 to 03:00 IST.
- It uses recorded Open-Meteo, METAR and route data in `data/nights/`.
- The night runs at 30× through the **same** deployed stack: the tracker, the geofences, Step Functions, Polly and push.
- The parked hours fast-forward at 240×.

`scripts/e2e-replay.ts` runs the full loop and checks the timeline:
`ALERTED → DRIVER_TOLD_TO_STOP → OWNER_ASKED → OWNER_APPROVED → STOPPED → RESUMED → CLOSED`

## Run it
```bash
pnpm i
pnpm test                                   # core, backend and web unit tests
aws ssm put-parameter --name /kohra/owner-key --type SecureString --value "<a long random string>"
# also /kohra/vapid-public (String) and /kohra/vapid-private (SecureString) from `npx web-push generate-vapid-keys`
cd infra && npx cdk deploy KohraSaathi --outputs-file ../.local/outputs.json
cd .. && bash scripts/deploy-web.sh         # build the PWA and publish it to Amplify Hosting
```

Repo layout:
- `core/`: pure fog logic, with no AWS
- `backend/`: Lambda handlers
- `infra/`: the CDK stack
- `web/`: the React PWA
- `scripts/`: data fetch, i18n generation, live checks
- `data/`: the recorded night

## Limits
Read [docs/LIMITS.md](docs/LIMITS.md). The short version: Kohra Saathi is not a certified safety system, and when it doesn't know, it says caution.

## Data credits
- Weather data by [Open-Meteo.com](https://open-meteo.com/) (CC BY 4.0), ECMWF IFS model
- METAR from [aviationweather.gov](https://aviationweather.gov/)
- Historical METAR from the [Iowa Environmental Mesonet](https://mesonet.agron.iastate.edu/)
- Highway fog warnings from the [India Meteorological Department](https://mausam.imd.gov.in/)
- Road crash statistics from MoRTH, *Road Accidents in India 2024*
