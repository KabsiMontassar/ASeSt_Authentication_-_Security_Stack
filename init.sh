#!/bin/bash
# Run once after `docker compose up -d`. Running it again changes nothing.
set -euo pipefail
cd "$(dirname "$0")"
set -a; . ./.env; set +a

wait_for() {
  for _ in $(seq 60); do curl -sf "$1" >/dev/null && return; sleep 1; done
  echo "❌ $1 did not answer"; exit 1
}
wait_for http://localhost:4445/health/ready
wait_for http://localhost:8210/v1/sys/health

# The web interface is an OAuth 2.0 client of Hydra
if ! curl -sf http://localhost:4445/clients/ui-service >/dev/null; then
  curl -sf -o /dev/null -X POST http://localhost:4445/clients -H 'Content-Type: application/json' -d '{
    "client_id": "ui-service",
    "client_secret": "'"$OAUTH_CLIENT_SECRET"'",
    "grant_types": ["authorization_code"],
    "response_types": ["code"],
    "scope": "openid api",
    "redirect_uris": ["http://localhost:3000/oauth/callback"],
    "token_endpoint_auth_method": "client_secret_post"
  }'
fi

# A sample secret. In development mode, Vault forgets it when it restarts
SECRET=http://localhost:8210/v1/secret/data/myapp
if ! curl -sf -o /dev/null -H "X-Vault-Token: $VAULT_TOKEN" $SECRET; then
  curl -sf -o /dev/null -X POST -H "X-Vault-Token: $VAULT_TOKEN" -d '{"data": {"api_key": "sample-value"}}' $SECRET
fi

wait_for http://localhost:4433/health/ready
wait_for http://localhost:4456/health/ready
wait_for "http://localhost:${SERVICE_PORT:-8080}/health"
wait_for http://localhost:3000/health
echo "✅ Ready: http://localhost:3000"
