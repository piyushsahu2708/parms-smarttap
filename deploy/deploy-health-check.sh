#!/usr/bin/env bash
# Post-deploy health & readiness verification with rollback hook.
# Usage: API_BASE_URL=https://api.parmsgroup.in ROLLBACK_CMD="aws ecs update-service ..." ./deploy/deploy-health-check.sh

set -euo pipefail

API_BASE_URL="${API_BASE_URL:-https://parms-smarttap.onrender.com}"
MAX_ATTEMPTS="${MAX_ATTEMPTS:-10}"
SLEEP_SECONDS="${SLEEP_SECONDS:-5}"
ROLLBACK_CMD="${ROLLBACK_CMD:-}"

check_endpoint() {
  local path="$1"
  local url="${API_BASE_URL%/}${path}"
  for i in $(seq 1 "$MAX_ATTEMPTS"); do
    code=$(curl -sS -o /dev/null -w "%{http_code}" --max-time 10 "$url" || true)
    if [ "$code" = "200" ]; then
      echo "[OK] $url -> HTTP $code (attempt $i)"
      return 0
    fi
    echo "[WAIT] $url -> HTTP $code (attempt $i/$MAX_ATTEMPTS)"
    sleep "$SLEEP_SECONDS"
  done
  echo "[FAIL] $url did not return HTTP 200 after $MAX_ATTEMPTS attempts"
  return 1
}

if ! check_endpoint "/api/health/" || ! check_endpoint "/api/health/ready/"; then
  if [ -n "$ROLLBACK_CMD" ]; then
    echo "[ROLLBACK] Executing rollback command..."
    eval "$ROLLBACK_CMD"
  else
    echo "[ROLLBACK] No ROLLBACK_CMD set; aborting deploy."
  fi
  exit 1
fi

echo "[PASS] Post-deploy health and readiness checks succeeded."
