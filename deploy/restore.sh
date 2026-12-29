#!/usr/bin/env bash
# Replaces the server's database and photos with a backup. deploy/restore.sh <file> [--yes]
source "$(dirname "$0")/lib.sh"
[ "$STACK" = server ] || die "il ripristino vale solo per il server"
file=${1:-}
[ -f "$file" ] || die "uso: deploy/restore.sh <file> [--yes]"

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
tar -C "$tmp" -xf "$file" SHA256SUMS database.dump photos.tar 2>/dev/null || die "backup danneggiato: non ho toccato nulla"
(cd "$tmp" && shasum -a 256 -c SHA256SUMS >/dev/null 2>&1) || die "backup danneggiato: non ho toccato nulla"
dc up -d postgres redis backend
wait_healthy
db 'cat > /tmp/restore.dump && pg_restore --list /tmp/restore.dump >/dev/null' < "$tmp/database.dump" ||
  die "copia del database illeggibile: non ho toccato nulla"

if [ "${2:-}" != --yes ]; then
  read -r -p "Sostituisco tutti i dati del server. Scrivi 'ripristina' per continuare: " answer
  [ "$answer" = ripristina ] || die "annullato"
fi
# Assigned first: inside another command a failure would go unnoticed, and what follows deletes the data.
has_data=$(db 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "select to_regclass(\$\$users\$\$) is not null"') ||
  die "non riesco a leggere il database attuale: non ho toccato nulla"
if [ "$has_data" = t ]; then
  saved=$("$ROOT/deploy/backup.sh" "$ROOT/backups/before-restore") ||
    die "copia dei dati attuali non riuscita: non ho toccato nulla"
  echo "Dati attuali salvati in $saved"
fi

dc stop nginx frontend worker image-worker
dc exec -T backend sh -c "find $STORAGE -mindepth 1 -maxdepth 1 ! -name models -exec rm -rf {} +"
dc exec -T backend tar -C "$STORAGE" -xf - < "$tmp/photos.tar"
dc exec -T backend sh -c "chown -R \"\${PUID:-1000}:\${PGID:-1000}\" $STORAGE"
dc stop backend
db 'dropdb --force -U "$POSTGRES_USER" "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB" &&
    pg_restore --exit-on-error --no-owner -U "$POSTGRES_USER" -d "$POSTGRES_DB" /tmp/restore.dump; code=$?; rm -f /tmp/restore.dump; exit $code'
dc exec -T redis redis-cli flushall >/dev/null
dc up -d backend
wait_healthy
dc exec -T backend alembic upgrade head
dc up -d
echo "Ripristino completato"
