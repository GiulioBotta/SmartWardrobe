#!/usr/bin/env bash
# Writes the server's settings from this Mac's .env, with new passwords and keys.
# deploy/make-env.sh <Tailscale login> <name> <https address> <output file>
source "$(dirname "$0")/lib.sh"
[ $# -eq 4 ] || die "uso: deploy/make-env.sh <email Tailscale> <nome> <https://indirizzo> <file>"
owner=$1 name=$2 url=${3%/} out=$4
[[ "$owner" == *@*.* ]] || die "l'account Tailscale deve essere un'email"
[[ "$url" == https://* ]] || die "l'indirizzo deve cominciare con https://"
[[ "$owner$name$url" != *[\"\'\$\\\`]* ]] || die "email, nome e indirizzo non possono contenere virgolette, \$ o \\"
[ ! -e "$out" ] || die "$out esiste già"
[ -f "$ENV_FILE" ] || die "manca $ENV_FILE"

umask 077
key() { openssl rand -hex 32; }
{
  echo "# Written by deploy/make-env.sh. Secret: never commit it."
  echo "WARDROBE_OWNER='$owner'"
  echo "WARDROBE_OWNER_NAME='$name'"
  echo "NEXTAUTH_URL=$url"
  echo "APP_URL=$url"
  echo "TRUSTED_PROXY_COUNT=2"
  echo "NGINX_CLIENT_MAX_BODY_SIZE=60M"
  echo "POSTGRES_USER=wardrobe"
  echo "POSTGRES_DB=wardrobe"
  echo "POSTGRES_PASSWORD=$(key)"
  echo "SECRET_KEY=$(key)"
  echo "NEXTAUTH_SECRET=$(key)"
  echo "FORWARD_AUTH_SECRET=$(key)"
  grep -E '^(AI_|AUTO_REMOVE_|SUGGESTION_|EMBEDDINGS_|BATCH_|MAX_BATCH_|WARDROBE_SECTIONS_|GARMENT_|NTFY_)[A-Z_]*=.' "$ENV_FILE"
} > "$out"
echo "Scritto $out"
