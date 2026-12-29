#!/usr/bin/env bash
# Gives an account made with the development sign-in to the owner, so that the first Tailscale
# sign-in finds its wardrobe. deploy/claim-account.sh <old email>
source "$(dirname "$0")/lib.sh"
[ "$STACK" = server ] || die "vale solo per il server"
[ $# -eq 1 ] || die "uso: deploy/claim-account.sh <vecchia email>"
owner=$(dc exec -T nginx printenv WARDROBE_OWNER)
rows=$(dc exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -v old="$1" -v new="$2" -At' _ "$1" "$owner" <<'SQL'
UPDATE users SET email = lower(:'new'), email_verified = true WHERE lower(email) = lower(:'old') RETURNING 1;
SQL
)
[ "$(echo "$rows" | head -1)" = 1 ] || die "nessun account con email $1"
echo "Account assegnato al proprietario"
