#!/bin/bash
# Follows a new person from sign-up to the service, the way a browser would. Stops at the first surprise.
set -euo pipefail
cd "$(dirname "$0")"
set -a; . ./.env; set +a
SERVICE="http://localhost:${SERVICE_PORT:-8080}"
GATEWAY=http://localhost:4455
JAR=$(mktemp); trap 'rm -f "$JAR"' EXIT
EMAIL="test-$(date +%s)@example.com"

expect() { # name, expected, actual
  if [[ "$3" == "$2" ]]; then echo "✅ $1"; else echo "❌ $1: expected $2, got $3"; exit 1; fi
}
status() { curl -s -o /dev/null -w '%{http_code}' "$@"; }

expect "The gateway refuses a request without a token" 401 "$(status $GATEWAY/api/user)"
expect "The gateway refuses a false token" 401 "$(status -H 'Authorization: Bearer not-a-token' $GATEWAY/api/user)"
expect "The service refuses it too, without the gateway" 401 "$(status -H 'Authorization: Bearer not-a-token' "$SERVICE/api/user")"

FLOW=$(curl -sf -b "$JAR" -c "$JAR" -H 'Accept: application/json' http://localhost:4433/self-service/registration/browser)
ID=$(sed -E 's/^\{"id":"([^"]+)".*/\1/' <<<"$FLOW")
CSRF=$(sed -E 's/.*"name":"csrf_token","type":"hidden","value":"([^"]+)".*/\1/' <<<"$FLOW")
expect "Kratos creates the account" 200 "$(status -b "$JAR" -c "$JAR" -H 'Accept: application/json' \
  --data-urlencode "csrf_token=$CSRF" --data-urlencode "traits.email=$EMAIL" \
  --data-urlencode "password=$(head -c 18 /dev/urandom | base64)" -d method=password \
  "http://localhost:4433/self-service/registration?flow=$ID")"

expect "Hydra issues a token, and the browser is back on the dashboard" "200 http://localhost:3000/dashboard" \
  "$(curl -sL -o /dev/null -w '%{http_code} %{url_effective}' -b "$JAR" -c "$JAR" http://localhost:3000/oauth/start)"
TOKEN=$(awk '$6 == "access_token" {print $7}' "$JAR")
AUTH="Authorization: Bearer $TOKEN"

expect "A user can read their own profile" 200 "$(status -H "$AUTH" $GATEWAY/api/user)"
expect "A user cannot read the finance page" 403 "$(status -H "$AUTH" $GATEWAY/api/finance)"
expect "A user cannot read the secret" 403 "$(status -H "$AUTH" $GATEWAY/api/secret)"
expect "A changed token is refused" 401 "$(status -H "${AUTH%?????}AAAAA" $GATEWAY/api/user)"

./grant.sh "$EMAIL" admin >/dev/null 2>&1
for _ in $(seq 30); do curl -sf "$SERVICE/health" >/dev/null && break; sleep 1; done
expect "Once an admin, the same person can read it" 200 "$(status -H "$AUTH" $GATEWAY/api/secret)"

expect "Signing out works" 200 "$(status -b "$JAR" -c "$JAR" -X POST http://localhost:3000/api/logout)"
echo "All good."
