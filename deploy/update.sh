#!/usr/bin/env bash
# Puts the latest main on the server: backup, new code, build, migrations, health check.
source "$(dirname "$0")/lib.sh"
[ "$STACK" = server ] || die "vale solo per il server"
cd "$ROOT"
[ -z "$(git status --porcelain --untracked-files=no)" ] || die "ci sono modifiche locali al codice"
saved=$(deploy/backup.sh) || die "backup non riuscito: non ho aggiornato nulla"
echo "Backup: $saved"
git pull --ff-only
dc build
dc up -d
wait_healthy
dc exec -T backend alembic upgrade head
dc restart backend worker image-worker
wait_healthy
# nginx looks up the other containers only when it starts, and they may have new addresses now.
dc restart nginx
wait_reachable
docker image prune -f >/dev/null
echo "Aggiornato a $(git log -1 --format='%h %s')"
