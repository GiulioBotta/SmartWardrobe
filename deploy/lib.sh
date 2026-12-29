# Shared by the scripts in this folder; source it, do not run it.
# WARDROBE_STACK=server (default) is the private server, dev is the development stack on the Mac.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STACK="${WARDROBE_STACK:-server}"
ENV_FILE="${WARDROBE_ENV_FILE:-$ROOT/.env}"

die() { echo "Errore: $*" >&2; exit 1; }

# The server has a project name of its own, so on a Mac it never shares the dev stack's volumes.
case "$STACK" in
  server) PROJECT=wardrobe-server STORAGE=/data/uploads
          FILES=(-f "$ROOT/docker-compose.prod.yml" -f "$ROOT/docker-compose.server.yml") ;;
  dev)    PROJECT=smartwardrobe STORAGE=/data/wardrobe
          FILES=(-f "$ROOT/docker-compose.yml" -f "$ROOT/docker-compose.dev.yml") ;;
  *)      die "WARDROBE_STACK deve essere server o dev" ;;
esac

dc() { docker compose -p "$PROJECT" --env-file "$ENV_FILE" "${FILES[@]}" "$@"; }

# Runs a command in the database container, with its own user and database name.
db() { dc exec -T postgres sh -c "$1"; }

wait_healthy() {
  for _ in $(seq 1 60); do
    # No stdin: docker would swallow the answer meant for a script's question.
    if dc exec -T backend curl -fs http://localhost:8000/api/v1/health </dev/null >/dev/null 2>&1; then return 0; fi
    sleep 2
  done
  die "il backend non risponde: guarda deploy/dc logs backend"
}

# The same way in as a phone, as far as this machine goes: through nginx, signed in as the owner.
wait_reachable() {
  for _ in $(seq 1 60); do
    if dc exec -T nginx sh -c 'for path in api/v1/health login; do
        curl -fs -o /dev/null -H "Tailscale-User-Login: $WARDROBE_OWNER" "http://127.0.0.1/$path" || exit 1
      done' </dev/null >/dev/null 2>&1; then return 0; fi
    sleep 2
  done
  die "l'app non risponde attraverso nginx: guarda deploy/dc logs nginx frontend"
}
