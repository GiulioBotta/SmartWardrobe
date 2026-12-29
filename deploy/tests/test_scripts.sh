#!/usr/bin/env bash
# Runs restore.sh and update.sh from a copy of this folder, with docker and git replaced by stubs that
# write down what they are asked. Nothing real is touched.
set -euo pipefail
here=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/app" "$work/bin" "$work/photos"
cp -R "$here" "$work/app/deploy"
echo "X=1" > "$work/app/.env"
echo photo > "$work/photos/a.jpg"
export CALLS="$work/calls" PHOTOS="$work/photos"

cat > "$work/bin/docker" <<'STUB'
#!/usr/bin/env bash
# Drops "compose -p name --env-file file -f a -f b", so that a call reads like a deploy/dc one.
[ "$1" = compose ] || exit 0
shift
while [ $# -gt 0 ]; do case "$1" in -p|--env-file|-f) shift 2 ;; *) break ;; esac; done
echo "$*" >> "$CALLS"
case "$*" in
  *pg_dump*) [ -z "${BACKUP_FAILS:-}" ] || exit 1; echo dump ;;
  *to_regclass*) [ -z "${QUERY_FAILS:-}" ] || exit 1; echo t ;;
  *"-cf -"*) tar -C "$PHOTOS" -cf - . ;;
  *"cat > /tmp/restore.dump"*|*"-xf -"*) cat >/dev/null ;;
  "exec -T nginx"*) [ -z "${PROXY_FAILS:-}" ] || exit 22 ;;
esac
STUB
cat > "$work/bin/git" <<'STUB'
#!/usr/bin/env bash
[ "$1" = status ] || echo "git $*" >> "$CALLS"
STUB
printf '#!/bin/sh\n' > "$work/bin/sleep"
chmod +x "$work/bin/"*
export PATH="$work/bin:$PATH"

failures=0
check() { # description, command that must succeed
  local what=$1; shift
  if "$@"; then echo "ok   $what"; else echo "FAIL $what"; failures=$((failures + 1)); fi
}
run() { : > "$CALLS"; code=0; "$@" > "$work/out" 2>&1 || code=$?; }
called() { grep -q -- "$1" "$CALLS"; }
not_called() { ! called "$1"; }
stopped() { [ "$code" -ne 0 ]; }
finished() { [ "$code" -eq 0 ]; }
line() { grep -n -- "$1" "$CALLS" | tail -1 | cut -d: -f1; }
after() { [ "$(line "$1")" -gt "$(line "$2")" ]; }

cd "$work/app"
run deploy/backup.sh "$work/saved"
check "a backup is made" finished
backup=$(ls "$work"/saved/wardrobe-*.tar)

run deploy/restore.sh "$backup" --yes
check "restore: finishes" finished
check "restore: replaces the database" called dropdb
check "restore: says where the current data went" grep -q "before-restore/wardrobe-" "$work/out"

BACKUP_FAILS=1 run deploy/restore.sh "$backup" --yes
check "restore: stops when the safety backup fails" stopped
check "restore: leaves the photos alone then" not_called "rm -rf"
check "restore: leaves the database alone then" not_called dropdb

QUERY_FAILS=1 run deploy/restore.sh "$backup" --yes
check "restore: stops when it cannot tell whether there is data" stopped
check "restore: leaves the database alone then too" not_called dropdb

run deploy/update.sh
check "update: finishes" finished
check "update: migrates" called "alembic upgrade head"
check "update: restarts nginx" called "restart nginx"
check "update: after the other containers" after "restart nginx" "restart backend"
check "update: then looks at the app through nginx" after "exec -T nginx" "restart nginx"

BACKUP_FAILS=1 run deploy/update.sh
check "update: stops when the backup fails" stopped
check "update: does not take the new code then" not_called "git pull"
check "update: does not migrate then" not_called alembic

PROXY_FAILS=1 run deploy/update.sh
check "update: fails when the app does not answer through nginx" stopped

[ "$failures" -eq 0 ] || { echo "$failures failed"; exit 1; }
echo "all passed"
