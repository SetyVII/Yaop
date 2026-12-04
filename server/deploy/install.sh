#!/usr/bin/env bash
# YAOP blind sync server — one-shot Linux installer (Ubuntu, Debian, Fedora, RHEL, Arch, openSUSE).
#
# Sets up dependencies (C compiler for CGO/sqlite3, Go >= 1.24, qrencode, optional Caddy + web build),
# builds and installs /usr/local/bin/yaop-server, creates the unprivileged `yaop` systemd service,
# configures LAN or VPS (HTTPS via Caddy), verifies /health, and prints the first-device setup QR.
#
# Usage (from a cloned repo):
#   sudo ./server/deploy/install.sh                         # local PC / LAN mode (0.0.0.0:8765 + mDNS)
#   sudo ./server/deploy/install.sh --domain yaop.my.tld    # VPS mode (127.0.0.1:8765 + Caddy HTTPS)
#   sudo ./server/deploy/install.sh --vps --domain auto     # VPS mode with automatic <ip>.sslip.io HTTPS
#   sudo ./server/deploy/install.sh --with-web              # also build & serve the web client (/opt/yaop-web)
#   sudo ./server/deploy/install.sh --uninstall             # stop & remove service/binary (keeps data)
#
# Re-running upgrades the binary (and web bundle if --with-web) without touching /var/lib/yaop-server.

set -euo pipefail

# ---------------------------------------------------------------------------
# Defaults & CLI parsing
# ---------------------------------------------------------------------------
MODE="lan"                 # lan | vps
DOMAIN=""                  # e.g. yaop.example.com or "auto" (<ip>.sslip.io)
PORT="8765"
DATA_DIR="/var/lib/yaop-server"
WEB_DIR="/opt/yaop-web"
BIN_PATH="/usr/local/bin/yaop-server"
SERVICE_NAME="yaop-server"
SERVICE_USER="yaop"
WITH_WEB=0
PRINT_QR=1
UNINSTALL=0
GO_MIN_MINOR=24
GO_DL_VERSION="1.24.3"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

usage() {
  cat <<'EOF'
Usage: sudo ./server/deploy/install.sh [options]

Modes:
  --lan                Local computer / LAN mode (default): listens on 0.0.0.0:<port> with mDNS.
  --vps                VPS / internet mode: listens on 127.0.0.1:<port>, mDNS off, Caddy HTTPS in front.
  --domain <host|auto> Implies --vps. Domain for automatic Let's Encrypt HTTPS ("auto" uses <ip>.sslip.io).

Options:
  --port <port>        Listen port (default: 8765).
  --data-dir <path>    Data & secrets directory (default: /var/lib/yaop-server).
  --with-web           Also build the web client (web/) and serve it at /opt/yaop-web.
  --no-qr              Do not print the first-device setup QR at the end.
  --uninstall          Stop/remove systemd service and binary (preserves data directory).
  -h, --help           Show this help.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --lan)        MODE="lan"; shift ;;
    --vps)        MODE="vps"; shift ;;
    --domain)     MODE="vps"; DOMAIN="${2:?--domain requires a value}"; shift 2 ;;
    --port)       PORT="${2:?--port requires a value}"; shift 2 ;;
    --data-dir)   DATA_DIR="${2:?--data-dir requires a value}"; shift 2 ;;
    --with-web)   WITH_WEB=1; shift ;;
    --no-qr)      PRINT_QR=0; shift ;;
    --uninstall)  UNINSTALL=1; shift ;;
    -h|--help)    usage; exit 0 ;;
    *)            echo "Unknown option: $1" >&2; usage >&2; exit 1 ;;
  esac
done

log()  { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33mWARN:\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31mERROR:\033[0m %s\n' "$*" >&2; exit 1; }

if [[ $EUID -ne 0 ]]; then
  die "Run this script as root (e.g. sudo $0 $*)"
fi

if [[ "$UNINSTALL" -eq 1 ]]; then
  log "Removing $SERVICE_NAME service and binary (preserving $DATA_DIR)"
  systemctl disable --now "$SERVICE_NAME" 2>/dev/null || true
  rm -f "/etc/systemd/system/${SERVICE_NAME}.service"
  rm -rf "/etc/systemd/system/${SERVICE_NAME}.service.d"
  rm -f "$BIN_PATH" /usr/local/bin/yaopctl /etc/yaop-server.env
  rm -f /etc/caddy/conf.d/yaop.caddy
  systemctl daemon-reload 2>/dev/null || true
  systemctl reload caddy 2>/dev/null || true
  log "Uninstalled. Data directory kept at $DATA_DIR (remove manually if desired)."
  exit 0
fi

[[ -f "$REPO_ROOT/server/go.mod" ]] || die "Expected repository root at $REPO_ROOT (server/go.mod not found)"
[[ "$PORT" =~ ^[0-9]+$ ]] && (( PORT >= 1 && PORT <= 65535 )) || die "Invalid port: $PORT"
command -v systemctl >/dev/null 2>&1 || die "systemd is required (systemctl not found)"

# ---------------------------------------------------------------------------
# Detect package manager / distribution
# ---------------------------------------------------------------------------
PKG=""
if command -v apt-get >/dev/null 2>&1; then
  PKG="apt"
elif command -v dnf >/dev/null 2>&1; then
  PKG="dnf"
elif command -v yum >/dev/null 2>&1; then
  PKG="yum"
elif command -v pacman >/dev/null 2>&1; then
  PKG="pacman"
elif command -v zypper >/dev/null 2>&1; then
  PKG="zypper"
else
  die "Unsupported Linux distribution (need apt-get, dnf, yum, pacman, or zypper)"
fi

ARCH="$(uname -m)"
case "$ARCH" in
  x86_64|amd64)  GO_ARCH="amd64" ;;
  aarch64|arm64) GO_ARCH="arm64" ;;
  *)             die "Unsupported CPU architecture: $ARCH" ;;
esac

log "Detected package manager: $PKG ($ARCH), mode: $MODE"

# ---------------------------------------------------------------------------
# 1. Install base system dependencies (C compiler for sqlite3 CGO, curl, qrencode)
# ---------------------------------------------------------------------------
install_base_deps() {
  log "Installing base dependencies (C compiler, curl, ca-certificates, qrencode)"
  case "$PKG" in
    apt)
      export DEBIAN_FRONTEND=noninteractive
      apt-get update -qq
      apt-get install -y -qq build-essential curl ca-certificates git tar qrencode
      ;;
    dnf)
      dnf install -y -q gcc gcc-c++ make curl ca-certificates git tar qrencode
      ;;
    yum)
      yum install -y -q gcc gcc-c++ make curl ca-certificates git tar qrencode
      ;;
    pacman)
      pacman -Sy --noconfirm --needed base-devel curl ca-certificates git tar qrencode
      ;;
    zypper)
      zypper --non-interactive install -y gcc make curl ca-certificates git tar qrencode
      ;;
  esac
}

# ---------------------------------------------------------------------------
# 2. Ensure Go >= 1.24 is available
# ---------------------------------------------------------------------------
ensure_go() {
  export PATH="/usr/local/go/bin:$PATH"
  if command -v go >/dev/null 2>&1; then
    local ver major minor
    ver="$(go env GOVERSION 2>/dev/null || go version | awk '{print $3}')"
    ver="${ver#go}"
    major="${ver%%.*}"
    minor="${ver#*.}"; minor="${minor%%.*}"
    if [[ "$major" =~ ^[0-9]+$ && "$minor" =~ ^[0-9]+$ ]]; then
      if (( major > 1 || (major == 1 && minor >= GO_MIN_MINOR) )); then
        log "Using existing Go $ver ($(command -v go))"
        return 0
      fi
      log "Found Go $ver (< 1.${GO_MIN_MINOR}); installing Go ${GO_DL_VERSION}"
    fi
  else
    log "Go not found; installing Go ${GO_DL_VERSION} (${GO_ARCH})"
  fi

  local tarball="/tmp/go${GO_DL_VERSION}.linux-${GO_ARCH}.tar.gz"
  curl -fsSL "https://go.dev/dl/go${GO_DL_VERSION}.linux-${GO_ARCH}.tar.gz" -o "$tarball"
  rm -rf /usr/local/go
  tar -C /usr/local -xzf "$tarball"
  rm -f "$tarball"
  export PATH="/usr/local/go/bin:$PATH"
  log "Installed $(go version)"
}

# ---------------------------------------------------------------------------
# 3. Optional: build web client (--with-web)
# ---------------------------------------------------------------------------
ensure_node_and_build_web() {
  log "Building web client for $WEB_DIR"
  if ! command -v node >/dev/null 2>&1; then
    case "$PKG" in
      apt)    apt-get install -y -qq nodejs npm ;;
      dnf)    dnf install -y -q nodejs npm ;;
      yum)    yum install -y -q nodejs npm ;;
      pacman) pacman -S --noconfirm --needed nodejs npm ;;
      zypper) zypper --non-interactive install -y nodejs npm ;;
    esac
  fi
  if ! command -v pnpm >/dev/null 2>&1; then
    if command -v corepack >/dev/null 2>&1; then
      corepack enable || npm install -g pnpm
    else
      npm install -g pnpm
    fi
  fi

  (
    cd "$REPO_ROOT/web"
    pnpm install --frozen-lockfile || pnpm install
    pnpm run build
  )

  local ts
  ts="$(date -u +%Y%m%d-%H%M%S)"
  rm -rf "${WEB_DIR}.new"
  mkdir -p "${WEB_DIR}.new"
  cp -a "$REPO_ROOT/web/dist/." "${WEB_DIR}.new/"
  chmod -R a+rX "${WEB_DIR}.new"
  if [[ -d "$WEB_DIR" ]]; then
    mv "$WEB_DIR" "${WEB_DIR}.bak-${ts}"
  fi
  mv "${WEB_DIR}.new" "$WEB_DIR"
  log "Web client installed to $WEB_DIR"
}

# ---------------------------------------------------------------------------
# 4. Build and install yaop-server binary
# ---------------------------------------------------------------------------
build_and_install_server() {
  log "Building yaop-server (CGO_ENABLED=1)"
  local tmpbin="/tmp/yaop-server.new.$$"
  (
    cd "$REPO_ROOT/server"
    CGO_ENABLED=1 go build -trimpath -ldflags="-s -w" -o "$tmpbin" ./cmd/yaop-server
  )
  install -m 0755 "$tmpbin" "${BIN_PATH}.new"
  rm -f "$tmpbin"
  mv -f "${BIN_PATH}.new" "$BIN_PATH"
  log "Installed binary at $BIN_PATH"
}

# ---------------------------------------------------------------------------
# 5. Create unprivileged system user, data dir, and systemd unit
# ---------------------------------------------------------------------------
setup_systemd() {
  if ! id -u "$SERVICE_USER" >/dev/null 2>&1; then
    log "Creating system user '$SERVICE_USER'"
    useradd --system --home-dir "$DATA_DIR" --shell /usr/sbin/nologin "$SERVICE_USER" 2>/dev/null \
      || useradd --system --home-dir "$DATA_DIR" --shell /sbin/nologin "$SERVICE_USER"
  fi

  mkdir -p "$DATA_DIR"
  chown -R "${SERVICE_USER}:${SERVICE_USER}" "$DATA_DIR"
  chmod 0700 "$DATA_DIR"

  local listen_addr mdns_flag exec_args
  if [[ "$MODE" == "vps" ]]; then
    listen_addr="127.0.0.1:${PORT}"
    mdns_flag="-mdns=false"
  else
    listen_addr="0.0.0.0:${PORT}"
    mdns_flag="-mdns=true"
  fi

  exec_args="-listen ${listen_addr} -data-dir ${DATA_DIR} ${mdns_flag}"
  if [[ "$WITH_WEB" -eq 1 ]]; then
    exec_args="${exec_args} -serve-web ${WEB_DIR}"
  fi

  log "Writing /etc/systemd/system/${SERVICE_NAME}.service"
  cat > "/etc/systemd/system/${SERVICE_NAME}.service" <<EOF
[Unit]
Description=YAOP blind sync server
Wants=network-online.target
After=network-online.target

[Service]
Type=simple
User=${SERVICE_USER}
Group=${SERVICE_USER}
ExecStart=${BIN_PATH} ${exec_args}
KillSignal=SIGTERM
TimeoutStopSec=30
Restart=on-failure
RestartSec=2
UMask=0077
MemoryHigh=50%
MemoryMax=65%
# Outbound DNS + HTTPS is required for POST /v1/link-preview (SSRF-guarded in safeDialContext).

NoNewPrivileges=yes
ProtectSystem=strict
ReadWritePaths=${DATA_DIR}
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectKernelLogs=yes
ProtectControlGroups=yes
ProtectClock=yes
ProtectHostname=yes
ProtectProc=invisible
ProcSubset=pid
CapabilityBoundingSet=
AmbientCapabilities=
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
RestrictNamespaces=yes
RestrictRealtime=yes
RestrictSUIDSGID=yes
LockPersonality=yes
MemoryDenyWriteExecute=yes
RemoveIPC=yes
SystemCallArchitectures=native
SystemCallFilter=@system-service
SystemCallErrorNumber=EPERM

[Install]
WantedBy=multi-user.target
EOF

  # Ensure secrets exist before first start (idempotent: never overwrites existing secrets).
  if [[ ! -f "${DATA_DIR}/master.key" || ! -f "${DATA_DIR}/bearer.token" ]]; then
    log "Initializing server secrets in $DATA_DIR"
    su -s /bin/sh "$SERVICE_USER" -c "${BIN_PATH} -data-dir '${DATA_DIR}' -init-secrets"
  fi

  systemctl daemon-reload
  systemctl enable --now "$SERVICE_NAME"
  systemctl restart "$SERVICE_NAME"

  # Wait up to 10s for /health to answer.
  local ok=0
  for _ in $(seq 1 20); do
    if curl -fsS "http://127.0.0.1:${PORT}/health" >/dev/null 2>&1; then
      ok=1
      break
    fi
    sleep 0.5
  done
  [[ "$ok" -eq 1 ]] || {
    journalctl -u "$SERVICE_NAME" -n 30 --no-pager >&2 || true
    die "$SERVICE_NAME did not become healthy on http://127.0.0.1:${PORT}/health"
  }
  log "$SERVICE_NAME is running and healthy on ${listen_addr}"
}

# ---------------------------------------------------------------------------
# 6. Optional: Caddy HTTPS reverse proxy for VPS mode
# ---------------------------------------------------------------------------
install_caddy() {
  if command -v caddy >/dev/null 2>&1; then
    log "Caddy already installed ($(caddy version))"
    return 0
  fi
  log "Installing Caddy for automatic HTTPS"
  case "$PKG" in
    apt)
      apt-get install -y -qq debian-keyring debian-archive-keyring apt-transport-https gpg
      curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
        | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
      curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
        > /etc/apt/sources.list.d/caddy-stable.list
      apt-get update -qq
      apt-get install -y -qq caddy
      ;;
    dnf)
      dnf install -y -q caddy
      ;;
    yum)
      yum install -y -q epel-release || true
      yum install -y -q caddy
      ;;
    pacman)
      pacman -S --noconfirm --needed caddy
      ;;
    zypper)
      zypper --non-interactive install -y caddy
      ;;
  esac
}

resolve_vps_domain() {
  if [[ -n "$DOMAIN" && "$DOMAIN" != "auto" ]]; then
    printf '%s' "$DOMAIN"
    return 0
  fi
  local pub_ip
  pub_ip="$(curl -4 -fsS --max-time 5 https://api.ipify.org 2>/dev/null \
    || curl -4 -fsS --max-time 5 https://ifconfig.me 2>/dev/null \
    || true)"
  [[ -n "$pub_ip" ]] || die "Could not detect public IP for --domain auto; pass --domain <your-domain>"
  printf 'yaop.%s.sslip.io' "${pub_ip//./-}"
}

setup_caddy() {
  install_caddy
  local host
  host="$(resolve_vps_domain)"
  DOMAIN="$host"

  mkdir -p /etc/caddy/conf.d /var/log/caddy
  chown caddy:caddy /var/log/caddy 2>/dev/null || true

  cat > /etc/caddy/conf.d/yaop.caddy <<EOF
${host} {
	encode zstd gzip
	request_body {
		max_size 60MB
	}
	reverse_proxy 127.0.0.1:${PORT} {
		flush_interval -1
	}
	header {
		Strict-Transport-Security "max-age=31536000"
		X-Content-Type-Options nosniff
		-Server
	}
}
EOF

  if [[ ! -f /etc/caddy/Caddyfile ]]; then
    echo "import /etc/caddy/conf.d/*.caddy" > /etc/caddy/Caddyfile
  elif ! grep -q 'import /etc/caddy/conf.d/\*\.caddy' /etc/caddy/Caddyfile; then
    printf '\nimport /etc/caddy/conf.d/*.caddy\n' >> /etc/caddy/Caddyfile
  fi

  caddy validate --config /etc/caddy/Caddyfile >/dev/null
  systemctl enable --now caddy
  systemctl reload caddy
  log "Caddy configured for https://${host}"
}

# ---------------------------------------------------------------------------
# 7. Firewall helper (ufw or firewalld if active)
# ---------------------------------------------------------------------------
configure_firewall() {
  if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -qi "Status: active"; then
    if [[ "$MODE" == "vps" ]]; then
      log "Opening ports 80/tcp and 443/tcp in ufw"
      ufw allow 80/tcp >/dev/null
      ufw allow 443/tcp >/dev/null
    else
      log "Opening port ${PORT}/tcp and mDNS 5353/udp in ufw"
      ufw allow "${PORT}/tcp" >/dev/null
      ufw allow 5353/udp >/dev/null
    fi
  elif command -v firewall-cmd >/dev/null 2>&1 && firewall-cmd --state >/dev/null 2>&1; then
    if [[ "$MODE" == "vps" ]]; then
      log "Opening http/https in firewalld"
      firewall-cmd --permanent --add-service=http >/dev/null
      firewall-cmd --permanent --add-service=https >/dev/null
    else
      log "Opening port ${PORT}/tcp and mdns in firewalld"
      firewall-cmd --permanent --add-port="${PORT}/tcp" >/dev/null
      firewall-cmd --permanent --add-service=mdns >/dev/null || true
    fi
    firewall-cmd --reload >/dev/null
  fi
}

# ---------------------------------------------------------------------------
# 8. Detect reachable URL & print summary + first-device setup QR
# ---------------------------------------------------------------------------
detect_lan_ip() {
  ip -4 route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="src") {print $(i+1); exit}}' \
    || hostname -I 2>/dev/null | awk '{print $1}' \
    || echo "127.0.0.1"
}

print_summary() {
  local public_url
  if [[ "$MODE" == "vps" ]]; then
    public_url="https://${DOMAIN}"
  else
    public_url="http://$(detect_lan_ip):${PORT}"
  fi

  install -m 0755 "$SCRIPT_DIR/yaopctl" /usr/local/bin/yaopctl
  cat > /etc/yaop-server.env <<EOF
YAOP_BIN="${BIN_PATH}"
YAOP_SERVICE="${SERVICE_NAME}"
YAOP_USER="${SERVICE_USER}"
YAOP_DATA_DIR="${DATA_DIR}"
YAOP_PORT="${PORT}"
YAOP_MODE="${MODE}"
YAOP_PUBLIC_URL="${public_url}"
YAOP_WEB_DIR="${WEB_DIR}"
EOF
  chmod 0644 /etc/yaop-server.env

  echo ""
  log "YAOP server is ready!"
  echo "  Mode:       ${MODE}"
  echo "  URL:        ${public_url}"
  echo "  Health:     http://127.0.0.1:${PORT}/health"
  echo "  Data dir:   ${DATA_DIR}"
  echo "  CLI:        yaopctl help  (status, pair, devices, account, backup, logs, wipe)"
  echo "  Service:    systemctl status ${SERVICE_NAME}"
  echo "  Logs:       journalctl -u ${SERVICE_NAME} -f"
  if [[ "$WITH_WEB" -eq 1 ]]; then
    echo "  Web client: ${public_url}/ (served from ${WEB_DIR})"
  fi

  if [[ "$PRINT_QR" -eq 1 ]]; then
    echo ""
    log "First-device setup QR (scan from YAOP onboarding -> Connect a server):"
    echo "  (Keep this private — it carries the master enrollment token.)"
    echo ""
    local payload
    payload="$(su -s /bin/sh "$SERVICE_USER" -c "${BIN_PATH} -data-dir '${DATA_DIR}' -print-setup -public-url '${public_url}'" 2>/dev/null || true)"
    if [[ -n "$payload" ]]; then
      if command -v qrencode >/dev/null 2>&1; then
        printf '%s' "$payload" | qrencode -t ansiutf8
      else
        echo "  $payload"
      fi
    else
      warn "Could not generate setup QR right now. Run manually:"
      echo "  sudo -u ${SERVICE_USER} ${BIN_PATH} -data-dir ${DATA_DIR} -print-setup -public-url ${public_url} | qrencode -t ansiutf8"
    fi
  fi
}

# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
install_base_deps
ensure_go
if [[ "$WITH_WEB" -eq 1 ]]; then
  ensure_node_and_build_web
fi
build_and_install_server
setup_systemd
if [[ "$MODE" == "vps" ]]; then
  setup_caddy
fi
configure_firewall
print_summary
