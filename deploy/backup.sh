#!/usr/bin/env bash
# Saves database and photos in one file, and keeps the newest 7. deploy/backup.sh [folder]
source "$(dirname "$0")/lib.sh"
dir=${1:-$ROOT/backups}
umask 077
mkdir -p "$dir"
tmp=$(mktemp -d "$dir/.partial.XXXXXX")
trap 'rm -rf "$tmp"' EXIT

db 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > "$tmp/database.dump"
# The CLIP model is left out: the image worker downloads it again.
dc exec -T backend tar -C "$STORAGE" --exclude=./models -cf - . > "$tmp/photos.tar"

[ -s "$tmp/database.dump" ] || die "copia del database vuota"
tar -tf "$tmp/photos.tar" >/dev/null || die "copia delle foto danneggiata"
(cd "$tmp" && shasum -a 256 database.dump photos.tar > SHA256SUMS)
tar -C "$tmp" -cf "$tmp/backup.tar" SHA256SUMS database.dump photos.tar

name="wardrobe-$(date -u +%Y%m%dT%H%M%SZ).tar"
mv "$tmp/backup.tar" "$dir/$name"   # only a finished backup gets its real name
ls -1 "$dir"/wardrobe-*.tar | sort -r | tail -n +8 | while read -r old; do rm -f "$old"; done
echo "$dir/$name"
