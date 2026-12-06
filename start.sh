#!/usr/bin/env bash
# Starts YAOP (sync server + web UI) with Docker and prints the mobile setup QR.
# Usage:
#   ./start.sh              Start server + web UI and print setup QR
#   ./start.sh qr [URL]     Print the setup QR again (optional custom URL)
#   ./start.sh stop         Stop the server
#   ./start.sh logs         Follow server logs
set -euo pipefail

cd "$(dirname "$0")"

detect_lan_ip() {
  local ip=""
  if command -v ip >/dev/null 2>&1; then
    ip="$(ip route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="src") {print $(i+1); exit}}')"
  fi
  if [ -z "$ip" ] && command -v ipconfig >/dev/null 2>&1; then
    ip="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true)"
  fi
  if [ -z "$ip" ] && command -v hostname >/dev/null 2>&1; then
    ip="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
  fi
  echo "${ip:-127.0.0.1}"
}

print_qr() {
  local url="${1:-}"
  if [ -z "$url" ]; then
    local ip port
    ip="$(detect_lan_ip)"
    port="${YAOP_PORT:-8765}"
    url="http://${ip}:${port}"
  fi
  local token
  token="$(docker compose exec -T server cat /data/yaop/bearer.token 2>/dev/null | tr -d '[:space:]' || true)"
  echo ""
  echo "  1) On this PC, open (it connects the web app to this server, nothing to paste):"
  if [ -n "$token" ]; then
    echo "       http://localhost:${YAOP_PORT:-8765}/#setup=${token}"
  else
    echo "       http://localhost:${YAOP_PORT:-8765}"
  fi
  echo ""
  echo "  2) On your phone (same Wi-Fi): YAOP -> Create vault -> Connect a server -> scan:"
  echo "       (server URL: ${url})"
  echo ""
  docker compose exec -T server sh -c \
    '/app/yaop-server -data-dir /data/yaop -print-setup -public-url "$1" | qrencode -t ansiutf8' _ "$url"
}

case "${1:-start}" in
  stop)
    docker compose down
    ;;
  logs)
    docker compose logs -f
    ;;
  qr)
    print_qr "${2:-}"
    ;;
  start|up)
    docker compose up -d --build
    printf "Waiting for YAOP server..."
    for _ in $(seq 1 30); do
      if docker compose exec -T server /app/yaop-server -healthcheck >/dev/null 2>&1; then
        echo " ready!"
        break
      fi
      printf "."
      sleep 0.5
    done
    print_qr "${2:-}"
    ;;
  *)
    echo "Usage: ./start.sh [start|qr [URL]|stop|logs]" >&2
    exit 1
    ;;
esac
