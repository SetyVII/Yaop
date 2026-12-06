#!/usr/bin/env bash
# Starts YAOP (sync server + web UI) with Docker and prints the mobile setup QR.
# Usage:
#   ./start.sh              Start server + web UI and print setup QR
#   ./start.sh qr [URL]     Print the setup QR again (optional custom URL)
#   ./start.sh stop         Stop the server
#   ./start.sh logs         Follow server logs
set -euo pipefail

cd "$(dirname "$0")"

die() { printf '\n  ✗ %s\n\n' "$*" >&2; exit 1; }

# The failures a first run actually hits, each with the command that fixes it.
preflight() {
  command -v docker >/dev/null 2>&1 \
    || die "Docker is not installed. Install Docker Desktop (Windows/macOS) or Docker Engine (Linux): https://docs.docker.com/get-docker/"
  docker compose version >/dev/null 2>&1 \
    || die "This Docker has no 'docker compose' (v2). Update Docker, or on Debian/Ubuntu: sudo apt install docker-compose-plugin"
  local info
  if ! info="$(docker info 2>&1)"; then
    case "$info" in
      *"permission denied"*)
        die "Your user cannot talk to Docker. Run: sudo usermod -aG docker \$USER  then log out and in (or run: sudo ./start.sh)" ;;
      *)
        die "Docker is not running. Start Docker Desktop, or on Linux: sudo systemctl start docker" ;;
    esac
  fi
}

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
  echo "  2) On your phone (same Wi-Fi): YAOP -> Create a new vault -> With a server ->"
  echo "     Scan the server's setup code. Server URL: ${url}"
  case "$url" in
    http://127.*|http://localhost*)
      echo "     ! Could not find this PC's Wi-Fi address. Pass it: ./start.sh qr http://<pc-ip>:${YAOP_PORT:-8765}" ;;
    http://172.*)
      if grep -qi microsoft /proc/version 2>/dev/null; then
        echo "     ! This is WSL's internal address; the phone cannot reach it. Use .\\start.ps1 qr from"
        echo "       PowerShell, or: ./start.sh qr http://<windows-wifi-ip>:${YAOP_PORT:-8765}"
      fi ;;
  esac
  echo "     If the phone cannot connect: same Wi-Fi? firewall open for port ${YAOP_PORT:-8765}?"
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
    preflight
    print_qr "${2:-}"
    ;;
  start|up)
    preflight
    # Phones cannot reach "localhost": the server hands this address out in pairing QRs.
    export YAOP_PUBLIC_URL="${YAOP_PUBLIC_URL:-${2:-http://$(detect_lan_ip):${YAOP_PORT:-8765}}}"
    if ! docker compose up -d --build; then
      die "Could not build or start (the error is above). If port ${YAOP_PORT:-8765} is in use, pick another: YAOP_PORT=8766 ./start.sh"
    fi
    printf "Waiting for YAOP server..."
    ready=""
    for _ in $(seq 1 60); do
      if docker compose exec -T server /app/yaop-server -healthcheck >/dev/null 2>&1; then
        ready=1
        echo " ready!"
        break
      fi
      printf "."
      sleep 0.5
    done
    [ -n "$ready" ] || die "The server did not answer in 30 s. See why with: ./start.sh logs"
    print_qr "${2:-}"
    ;;
  *)
    echo "Usage: ./start.sh [start|qr [URL]|stop|logs]" >&2
    exit 1
    ;;
esac
