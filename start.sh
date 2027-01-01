#!/usr/bin/env bash
# Starts YAOP (sync server + web UI) with Docker.
# Pulls the prebuilt GHCR image by default; falls back to building locally if unavailable.
#
# Usage:
#   ./start.sh              Start server + web UI (pull prebuilt image, fallback to local build)
#   ./start.sh build        Build locally from source and start
#   ./start.sh qr [URL]     Print the mobile setup QR again (optional custom URL)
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

wait_ready() {
  printf "Waiting for YAOP server..."
  for _ in $(seq 1 40); do
    if docker compose exec -T server /app/yaop-server -healthcheck >/dev/null 2>&1; then
      echo " ready!"
      return 0
    fi
    printf "."
    sleep 0.5
  done
  echo " timed out (check ./start.sh logs)" >&2
  return 1
}

print_info() {
  local url="${1:-}"
  local port="${YAOP_PORT:-8765}"
  if [ -z "$url" ]; then
    local ip
    ip="$(detect_lan_ip)"
    url="http://${ip}:${port}"
  fi
  echo ""
  echo "  Web UI:      http://localhost:${port}"
  echo "               Open it in your browser to create your single account"
  echo "               and download your 24 recovery words (.txt or .md)."
  echo "  LAN URL:     ${url}   (to connect Desktop / Android on your Wi-Fi)"
  echo ""
  echo "  Optional — scan this QR to start directly from Android instead:"
  echo ""
  docker compose exec -T server sh -c \
    '/app/yaop-server -data-dir /data/yaop -print-setup -public-url "$1" | qrencode -t ansiutf8' _ "$url" || true
}

start_stack() {
  local mode="$1"
  if [ "$mode" = "build" ]; then
    docker compose -f compose.yaml -f compose.build.yaml up -d --build
  else
    if docker compose pull >/dev/null 2>&1; then
      docker compose up -d
    elif [ -f Dockerfile ]; then
      echo "Prebuilt image not available locally yet — building from source..."
      docker compose -f compose.yaml -f compose.build.yaml up -d --build
    else
      docker compose up -d
    fi
  fi
  wait_ready
  print_info "${2:-}"
}

case "${1:-start}" in
  stop)
    docker compose down
    ;;
  logs)
    docker compose logs -f
    ;;
  qr)
    print_info "${2:-}"
    ;;
  build)
    start_stack build "${2:-}"
    ;;
  start|up)
    start_stack pull "${2:-}"
    ;;
  *)
    echo "Usage: ./start.sh [start|build|qr [URL]|stop|logs]" >&2
    exit 1
    ;;
esac
