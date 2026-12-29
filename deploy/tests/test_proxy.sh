#!/usr/bin/env bash
# Runs the real nginx template in front of a server that echoes the headers it receives.
set -euo pipefail
cd "$(dirname "$0")/../.."

template=deploy/nginx/default.conf.template
[ -f "$template" ] || { echo "FAIL $template is missing"; exit 1; }

id="wardrobe-proxy-test-$$"
owner="owner@example.com"
secret="test-secret-0123456789-0123456789-ab"
work=$(mktemp -d)
cleanup() {
  docker rm -f "$id-nginx" "$id-echo" "$id-other" >/dev/null 2>&1 || true
  docker network rm "$id" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

cat > "$work/echo.py" <<'PY'
from http.server import BaseHTTPRequestHandler, HTTPServer

class Echo(BaseHTTPRequestHandler):
    def do_GET(self):
        body = "".join(f"{k.lower()}={v}\n" for k, v in self.headers.items()).encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass

HTTPServer(("", 3000), Echo).serve_forever()
PY

start_echo() {
  docker run -d --name "$id-echo" --network "$id" --network-alias frontend --network-alias backend \
    -v "$work/echo.py:/echo.py:ro" python:3.11-alpine python /echo.py >/dev/null
}
docker network create "$id" >/dev/null
start_echo
docker run -d --name "$id-nginx" --network "$id" -p 127.0.0.1::80 \
  -e BACKEND_HOST=backend -e BACKEND_INTERNAL_PORT=3000 -e NGINX_AI_TIMEOUT=600 -e NGINX_CLIENT_MAX_BODY_SIZE=60M \
  -e WARDROBE_OWNER="$owner" -e WARDROBE_OWNER_NAME="Test Owner" -e FORWARD_AUTH_SECRET="$secret" \
  -v "$PWD/nginx/nginx.conf:/etc/nginx/nginx.conf:ro" \
  -v "$PWD/deploy/nginx/default.conf.template:/etc/nginx/templates/default.conf.template:ro" \
  nginx:alpine >/dev/null

base="http://$(docker port "$id-nginx" 80 | head -1)"
for _ in $(seq 1 50); do curl -s -o /dev/null "$base/" && break; sleep 0.2; done

failures=0
check() { # description, expected, actual
  if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: expected [$2], got [$3]"; failures=$((failures + 1)); fi
}
status() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
values() { grep "^$1=" "$work/seen" | cut -d= -f2- | paste -sd'|' - || true; }

check "no Tailscale login" 403 "$(status "$base/")"
check "empty Tailscale login" 403 "$(status -H 'Tailscale-User-Login;' "$base/")"
check "another account" 403 "$(status -H 'Tailscale-User-Login: other@example.com' "$base/api/v1/items")"
check "an account that contains the owner's" 403 "$(status -H "Tailscale-User-Login: x$owner" "$base/")"
check "forged proxy headers" 403 \
  "$(status -H "Remote-User: $owner" -H "X-Forward-Auth-Secret: $secret" "$base/api/v1/items")"

for path in / /api/auth/session /api/v1/items /api/v1/outfits/suggest-options; do
  curl -s -H 'Tailscale-User-Login: Owner@Example.com' -H 'Remote-User: forged' -H 'Remote-Email: forged@example.com' \
    -H 'Remote-Name: forged' -H 'X-Forward-Auth-Secret: forged' -H 'X-Forwarded-For: 100.64.0.9' "$base$path" > "$work/seen"
  check "$path user" "$owner" "$(values remote-user)"
  check "$path email" "$owner" "$(values remote-email)"
  check "$path name" "Test Owner" "$(values remote-name)"
  check "$path secret" "$secret" "$(values x-forward-auth-secret)"
  check "$path scheme" https "$(values x-forwarded-proto)"
  check "$path client address kept" 100.64.0.9 "$(values x-forwarded-for | cut -d, -f1)"
done

# What update.sh waits for at the end, against this nginx. Each call tries up to three times.
reachable() {
  if (
    source deploy/lib.sh
    dc() { shift 3; docker exec "$id-nginx" "$@"; }
    seq() { echo 1 2 3; }
    wait_reachable
  ) >/dev/null 2>&1; then echo yes; else echo no; fi
}
check "the app is reachable through nginx" yes "$(reachable)"
# An update gives the containers new addresses. Another one takes the old address here, so it is not reused.
docker rm -f "$id-echo" >/dev/null
docker run -d --name "$id-other" --network "$id" python:3.11-alpine sleep 300 >/dev/null
start_echo
check "a moved app is noticed" no "$(reachable)"
docker restart -t 1 "$id-nginx" >/dev/null
check "and found again once nginx restarts" yes "$(reachable)"

[ "$failures" -eq 0 ] || { echo "$failures failed"; exit 1; }
echo "all passed"
