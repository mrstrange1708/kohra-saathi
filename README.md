# Kohra Saathi 🌫️🚛

**A fog co-driver for truck drivers on north Indian highways.**

Kohra Saathi warns a driver *before* he drives into dense fog — for his route, at the time he'll reach each stretch, by voice, in his own language. It asks the fleet owner for permission to stop, guides the driver to a real safe stop ahead, and tells him when it's safe to drive again. The driver never touches the phone while the truck is moving.

> Built for **AWS Winter Hacks 2026** (WeMakeDevs × AWS Builder Center), 17–20 Dec 2026.

## Why
Fog and mist crashes killed **15,115 people in India in 2024** (MoRTH, *Road Accidents in India 2024*, Table 3.8) and are ~29% deadlier per crash than clear-weather crashes. There is no route-level, time-aware, local-language fog warning for drivers today.

## Status
🚧 In active build. Full README, architecture diagram, demo video and limits coming before submission.

- Design: [`docs/specs/2026-12-18-kohra-saathi-design.md`](docs/specs/2026-12-18-kohra-saathi-design.md)

## Built on AWS
Amazon Location Service · AWS Step Functions · Amazon EventBridge · AWS Lambda · Amazon DynamoDB · Amazon Polly · Amazon Translate · Amazon Bedrock · Amazon S3 · Amazon CloudFront · Amazon CloudWatch · AWS CDK

## Data credits
Weather data by [Open-Meteo.com](https://open-meteo.com/) (CC BY 4.0) · METAR via [aviationweather.gov](https://aviationweather.gov/) · historical METAR via [Iowa Environmental Mesonet](https://mesonet.agron.iastate.edu/) · fog warnings via [IMD](https://mausam.imd.gov.in/).

## AI tools used
Claude Code (Anthropic) for research, design and coding assistance.
