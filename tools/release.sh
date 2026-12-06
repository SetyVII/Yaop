#!/usr/bin/env bash
# Builds YAOP release artifacts locally, generates SHA256SUMS.txt and optional GPG signature.
# Usage: tools/release.sh [--version X.Y.Z] [--out DIR] [android|desktop|server|web|extension|checksums]...
# Default targets when none given: android server web extension checksums
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="0.1.0"
OUT_DIR="$ROOT/release-dist"
TARGETS=()

while [ $# -gt 0 ]; do
  case "$1" in
    --version) VERSION="$2"; shift 2 ;;
    --out)     OUT_DIR="$2"; shift 2 ;;
    -h|--help)
      sed -n '2,4p' "$0"
      exit 0
      ;;
    *) TARGETS+=("$1"); shift ;;
  esac
done

[ ${#TARGETS[@]} -eq 0 ] && TARGETS=(android server web extension checksums)
mkdir -p "$OUT_DIR"

build_android() {
  echo "── Building signed Android APK ($VERSION)..."
  (
    cd "$ROOT/mobile"
    YAOP_REQUIRE_RELEASE_SIGNING=true ./gradlew assembleRelease --no-daemon \
      -PyaopVersionName="$VERSION"
  )
  local apk="$ROOT/mobile/app/build/outputs/apk/release/app-release.apk"
  cp "$apk" "$OUT_DIR/yaop-${VERSION}-android.apk"

  local apksigner
  apksigner="$(find "${ANDROID_HOME:-$HOME/Android/Sdk}/build-tools" -name apksigner 2>/dev/null | sort -V | tail -n1 || true)"
  if [ -n "$apksigner" ]; then
    "$apksigner" verify --verbose --print-certs "$OUT_DIR/yaop-${VERSION}-android.apk"
  fi
  echo "   ✓ $OUT_DIR/yaop-${VERSION}-android.apk"
}

build_desktop() {
  echo "── Building Desktop AppImage ($VERSION)..."
  "$ROOT/tools/build-appimage.sh" "$VERSION" "$OUT_DIR"
}

package_server() {
  local arch="$1" cc="${2:-}"
  local stage="$OUT_DIR/.stage-server-$arch"
  rm -rf "$stage"
  mkdir -p "$stage/yaop-server-${VERSION}-linux-${arch}"
  (
    cd "$ROOT/server"
    if [ -n "$cc" ]; then
      CGO_ENABLED=1 GOOS=linux GOARCH="$arch" CC="$cc" \
        go build -trimpath -ldflags="-s -w" -o "$stage/yaop-server-${VERSION}-linux-${arch}/yaop-server" ./cmd/yaop-server
    else
      CGO_ENABLED=1 GOOS=linux GOARCH="$arch" \
        go build -trimpath -ldflags="-s -w" -o "$stage/yaop-server-${VERSION}-linux-${arch}/yaop-server" ./cmd/yaop-server
    fi
  )
  # Only what runs without the source tree (server/Dockerfile builds from source: use the repo).
  cp "$ROOT/server/README.md" "$ROOT/LICENSE" \
    "$stage/yaop-server-${VERSION}-linux-${arch}/"
  tar -C "$stage" -czf "$OUT_DIR/yaop-server-${VERSION}-linux-${arch}.tar.gz" "yaop-server-${VERSION}-linux-${arch}"
  rm -rf "$stage"
  echo "   ✓ $OUT_DIR/yaop-server-${VERSION}-linux-${arch}.tar.gz"
}

build_server() {
  echo "── Building Server Go binaries ($VERSION)..."
  (cd "$ROOT/server" && go vet ./... && go test ./...)
  package_server amd64
  if command -v aarch64-linux-gnu-gcc >/dev/null 2>&1; then
    package_server arm64 aarch64-linux-gnu-gcc
  else
    echo "   ! Skipping linux-arm64 (aarch64-linux-gnu-gcc not installed)"
  fi
}

build_web() {
  echo "── Building Web client ($VERSION)..."
  (cd "$ROOT/web" && pnpm verify)
  local stage="$OUT_DIR/.stage-web"
  rm -rf "$stage"
  mkdir -p "$stage/yaop-web-${VERSION}"
  cp -r "$ROOT/web/dist/." "$stage/yaop-web-${VERSION}/"
  cp "$ROOT/LICENSE" "$stage/yaop-web-${VERSION}/"
  tar -C "$stage" -czf "$OUT_DIR/yaop-web-${VERSION}.tar.gz" "yaop-web-${VERSION}"
  rm -rf "$stage"
  echo "   ✓ $OUT_DIR/yaop-web-${VERSION}.tar.gz"
}

build_extension() {
  echo "── Building Browser Extension ($VERSION)..."
  node --test "$ROOT/extension/test.mjs"
  "$ROOT/extension/build.sh"
  cp "$ROOT/extension/dist/yaop-extension-chromium.zip" "$OUT_DIR/yaop-extension-${VERSION}-chromium.zip"
  cp "$ROOT/extension/dist/yaop-extension-firefox.xpi"  "$OUT_DIR/yaop-extension-${VERSION}-firefox.xpi"
  echo "   ✓ $OUT_DIR/yaop-extension-${VERSION}-chromium.zip"
  echo "   ✓ $OUT_DIR/yaop-extension-${VERSION}-firefox.xpi"
}

build_checksums() {
  echo "── Generating SHA256SUMS.txt..."
  (
    cd "$OUT_DIR"
    rm -f SHA256SUMS.txt SHA256SUMS.txt.asc
    shopt -s nullglob
    files=(yaop-*.apk yaop-*.AppImage yaop-*.tar.gz yaop-*.zip yaop-*.xpi)
    if [ ${#files[@]} -eq 0 ]; then
      echo "No release artifacts found in $OUT_DIR" >&2
      exit 1
    fi
    LC_ALL=C sha256sum "${files[@]}" | sort -k2 > SHA256SUMS.txt
    if [ -n "${GPG_KEY_ID:-}" ] || gpg --list-secret-keys --with-colons 2>/dev/null | grep -q '^sec:'; then
      local key_args=()
      [ -n "${GPG_KEY_ID:-}" ] && key_args=(--local-user "$GPG_KEY_ID")
      gpg --yes --armor --detach-sign "${key_args[@]}" SHA256SUMS.txt
      gpg --verify SHA256SUMS.txt.asc SHA256SUMS.txt
      echo "   ✓ Signed SHA256SUMS.txt.asc"
    else
      echo "   ! No GPG secret key found; skipping SHA256SUMS.txt.asc"
    fi
  )
}

for t in "${TARGETS[@]}"; do
  case "$t" in
    android)   build_android ;;
    desktop)   build_desktop ;;
    server)    build_server ;;
    web)       build_web ;;
    extension) build_extension ;;
    checksums) build_checksums ;;
    *) echo "Unknown target: $t" >&2; exit 1 ;;
  esac
done

echo "Done. Artifacts in $OUT_DIR:"
ls -lh "$OUT_DIR"
