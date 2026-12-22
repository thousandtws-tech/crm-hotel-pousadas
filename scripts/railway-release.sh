#!/usr/bin/env bash
set -euo pipefail
: "${RAILWAY_TOKEN:?Missing GitHub environment secret RAILWAY_TOKEN}"
: "${GITHUB_SHA:?Missing commit}"
case "$SERVICE" in
  api-server-rust) url=https://api-production-19dc.up.railway.app/readyz ;;
  admin) url=https://crm.espiritodomar.com.br/login ;;
  website-institucional) url=https://espiritodomar.com.br/ ;;
  inteligencia-artificial|motor-realtime-erlang) url= ;;
  *) exit 2 ;;
esac
tag="$GITHUB_SHA-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
args=(-s "$SERVICE" -e production -p 540c1145-2aa0-41a3-83d1-3ea71e659a52)
railway up "${args[@]}" -d -y --message "$tag"
healthy=0
for attempt in {1..220}; do
  sleep 10
  deployments=$(railway deployment list "${args[@]}" --limit 5 --json)
  status=$(jq -r --arg tag "$tag" '[.[] | select(.meta.cliMessage==$tag)][0].status // "WAITING"' <<<"$deployments")
  echo "$SERVICE $status"
  case "$status" in
    FAILED|CRASHED|REMOVED|SKIPPED|CANCELED|CANCELLED) exit 1 ;;
    SUCCESS)
      jq -e --arg tag "$tag" '.[0].meta.cliMessage==$tag' <<<"$deployments" >/dev/null
      if [[ -n "$url" ]]; then curl --fail --silent --show-error --max-time 12 "$url" -o /dev/null; fi
      healthy=$((healthy+1))
      if (( healthy >= 3 )); then exit 0; fi ;;
    *) healthy=0 ;;
  esac
done
echo "::error::Timeout waiting for $SERVICE"
exit 1
