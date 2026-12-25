#!/bin/bash
# Gives a role to someone who already has an account: ./grant.sh someone@example.com admin
set -euo pipefail
cd "$(dirname "$0")"
[[ "${1:-}" == *@* && "${2:-}" =~ ^(user|finance|admin)$ ]] || { echo "Usage: ./grant.sh <email> <user|finance|admin>"; exit 1; }
set -a; . ./.env; set +a
sql() { docker compose exec -T postgres psql -U "$POSTGRES_USER" -v ON_ERROR_STOP=1 -v email="$1" -v id="${ID:-}" -v role="${ROLE:-}" -qtA -d "$2"; }

ID=$(echo "SELECT id FROM identities WHERE lower(traits->>'email') = lower(:'email');" | sql "$1" kratos)
[[ -n "$ID" ]] || { echo "❌ No account for $1"; exit 1; }
ROLE=$2
echo "DELETE FROM casbin WHERE ptype = 'g' AND rule->>0 = :'id'; INSERT INTO casbin (ptype, rule) VALUES ('g', jsonb_build_array(:'id', :'role'));" | sql "$1" "$POSTGRES_DB"
docker compose restart sample-service # It reads the rules when it starts
echo "✅ $1 is now: $2"
