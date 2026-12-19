# Limits

Kohra Saathi is **not a certified safety system**. When it is unsure, it advises caution and never says "all clear".

## Fog data
- **Forecast fog is unreliable.** Weather models often miss fog that forms fast. That is why a measured airport reading always overrides the model.
- **Airports are sparse.** There are 7 METAR stations on our corridors. Segments far from an airport are labelled *Estimate*, and the driver hears that label.
- **The IMD highway fog geojson is undocumented.** Two things are our inference, not a published specification:
  - the meaning of its colour codes (1 red, 2 orange, 3 yellow, 4 green);
  - that `day1` means today.

  We match it to the route by distance (2 km) because our segments don't carry NH or district names. IMD has no archive, so replayed nights don't have the Official layer.
- **A recovery needs ≥200 m on two scans in a row within 25 km.** Fog that lifts and returns between scans can still catch a driver.

## Phone and network
- **PWA GPS stops when the screen locks.** We hold a Screen Wake Lock, but the OS can still suspend the app. A native app with background location is future work.
- **No SMS, WhatsApp or phone calls yet.**
  - India SMS needs DLT registration.
  - WhatsApp needs Meta business verification.
  - Voice calls to India weren't possible to set up in the time we had.
- **Realtime is a nudge, not a guarantee.** AppSync Events pings make screens refresh at once. Polling every 15 s is the fallback if the WebSocket drops.

## Languages and voice
- **Polly speaks Hindi only** (Kajal, hi-IN). Punjabi drivers get Gurmukhi text with the Hindi voice. Other languages use the phone's own text-to-speech, where it has one.
- **All 10 languages are written by hand, not machine-translated at runtime.** The first version used Amazon Translate for 8 of them. Testing found it turned "stop" into "wait", "you can go" into "walk", and dropped the visibility number from Tamil alerts. Safety text can't depend on that, so every alert and screen word is now fixed copy, with a test that every language keeps every number. The 8 newer languages have not yet been reviewed by native-speaking drivers.
- **"Ruk gaya" voice acknowledgement works for Hindi, Punjabi and Urdu speakers.** It uses Transcribe streaming in hi-IN. Other languages use the button.

## Advice, not control
- **Speed limits shown are advisory** fog values: 40 km/h moderate, 30 km/h dense. Real limits vary by authority and season. Posted signs and the law always win over the app.
- **The AI never decides a safety action.** Rules decide. Bedrock only rewrites the owner's summary, and a number check plus a Guardrail fall back to a fixed template.
- **The stop chosen is the best place Amazon Location Places knows about.** It may be closed at 2 am. If no named place exists before the fog, the driver is told to pull fully off the road.

## Deployment on a new AWS account
- **CloudFront** needs account verification on brand-new accounts, so the PWA is on **Amplify Hosting** and audio is served via presigned S3 links.
- **Bedrock model access** was still being verified on our account during the build. Until it clears, owner summaries come from the template (`summaryBy: "template"`). The Guardrail is deployed and was verified with `ApplyGuardrail`.
- **One fleet.** Any signed-in owner in the Cognito pool sees every trip. Per-owner trip scoping is future work.
