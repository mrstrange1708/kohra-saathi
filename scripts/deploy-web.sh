#!/usr/bin/env bash
# Build the PWA and publish it to Amplify Hosting (manual deploy, no Git connection needed).
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=.local/outputs.json
APP=$(python3 -c "import json;print(json.load(open('$OUT'))['KohraSaathi']['AmplifyAppId'])")
out() { python3 -c "import json;print(json.load(open('$OUT'))['KohraSaathi'].get('$1',''))"; }
API=$(out ApiUrl)
KEY=$(aws location describe-key --profile kohra --key-name kohra-web-maps --query Key --output text)
VITE_API_URL="$API" VITE_MAP_KEY="$KEY" VITE_AUTH_DOMAIN="$(out AuthDomain)" VITE_AUTH_CLIENT="$(out UserPoolClient)" VITE_EVENTS_HTTP="$(out EventsHttp)" VITE_EVENTS_RT="$(out EventsRealtime)" VITE_EVENTS_KEY="$(out EventsKey)" VITE_VAPID_PUBLIC="$(out VapidPublic)" pnpm -C web build >/dev/null
rm -f .local/web.zip && (cd web/dist && zip -qr ../../.local/web.zip .)
read -r JOB URL < <(aws amplify create-deployment --profile kohra --app-id "$APP" --branch-name main --query '[jobId,zipUploadUrl]' --output text)
curl -sf -XPUT -H 'Content-Type: application/zip' --data-binary @.local/web.zip "$URL" >/dev/null
aws amplify start-deployment --profile kohra --app-id "$APP" --branch-name main --job-id "$JOB" --query 'jobSummary.status' --output text
until s=$(aws amplify get-job --profile kohra --app-id "$APP" --branch-name main --job-id "$JOB" --query 'job.summary.status' --output text) && [[ "$s" =~ SUCCEED|FAILED|CANCELLED ]]; do sleep 3; done
echo "deploy $s -> $(python3 -c "import json;print(json.load(open('$OUT'))['KohraSaathi']['WebUrl'])")"
