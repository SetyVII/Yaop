#!/usr/bin/env bash
# Builds a self-contained x86_64 AppImage for YAOP Desktop (Qt6 Quick + pkmcore).
# Usage: tools/build-appimage.sh [VERSION] [OUT_DIR]
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="${1:-0.1.0}"
OUT_DIR="${2:-$ROOT/release-dist}"
BUILD_DIR="$ROOT/desktop/build-release"
APPDIR="$BUILD_DIR/AppDir"
TOOLS_CACHE="${XDG_CACHE_HOME:-$HOME/.cache}/yaop-release-tools"

mkdir -p "$OUT_DIR" "$TOOLS_CACHE"

# Locate qmake6 for linuxdeploy-plugin-qt
if [ -z "${QMAKE:-}" ]; then
  for candidate in qmake6 qmake-qt6 qmake; do
    if command -v "$candidate" >/dev/null 2>&1; then
      QMAKE="$(command -v "$candidate")"
      break
    fi
  done
fi
: "${QMAKE:?qmake6 not found; set QMAKE=/path/to/qmake6}"
export QMAKE
echo "Using QMAKE=$QMAKE"

# Configure and build Release
cmake -S "$ROOT/desktop" -B "$BUILD_DIR" -G Ninja \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_INSTALL_PREFIX=/usr
cmake --build "$BUILD_DIR"

# Run self-test before packaging
QT_QPA_PLATFORM=offscreen "$BUILD_DIR/yaop" --selftest

# Install into clean AppDir
rm -rf "$APPDIR"
DESTDIR="$APPDIR" cmake --install "$BUILD_DIR"

# Strip binary with the host toolchain (avoids bundled linuxdeploy strip issues on newer ELF)
if command -v strip >/dev/null 2>&1; then
  strip --strip-unneeded "$APPDIR/usr/bin/yaop" || true
fi

# Fetch linuxdeploy + Qt plugin if not cached
download_tool() {
  local name="$1" url="$2" dest="$TOOLS_CACHE/$1"
  if [ ! -x "$dest" ]; then
    echo "Downloading $name..."
    curl -fsSL "$url" -o "$dest.tmp"
    chmod +x "$dest.tmp"
    mv "$dest.tmp" "$dest"
  fi
}

download_tool "linuxdeploy-x86_64.AppImage" \
  "https://github.com/linuxdeploy/linuxdeploy/releases/download/continuous/linuxdeploy-x86_64.AppImage"
download_tool "linuxdeploy-plugin-qt-x86_64.AppImage" \
  "https://github.com/linuxdeploy/linuxdeploy-plugin-qt/releases/download/continuous/linuxdeploy-plugin-qt-x86_64.AppImage"

# Ensure plugins live on PATH for linuxdeploy
export PATH="$TOOLS_CACHE:$PATH"
export APPIMAGE_EXTRACT_AND_RUN=1
export NO_STRIP=true
export QML_SOURCES_PATHS="$ROOT/desktop/qml"

QT_PLUGINS_DIR="$("$QMAKE" -query QT_INSTALL_PLUGINS)"

# Auto-detect existing Qt plugin directories/platform plugins across Qt 6.x versions
qt_plugins=()
for d in svg imageformats tls networkinformation iconengines \
         wayland-shell-integration wayland-decoration-client \
         wayland-graphics-integration-client xcbglintegrations platformthemes; do
  [ -d "$QT_PLUGINS_DIR/$d" ] && qt_plugins+=("$d")
done
export EXTRA_QT_PLUGINS="$(IFS=,; echo "${qt_plugins[*]}")"

platform_plugins=()
for p in libqwayland.so libqwayland-generic.so libqwayland-egl.so libqxcb.so libqoffscreen.so; do
  [ -f "$QT_PLUGINS_DIR/platforms/$p" ] && platform_plugins+=("$p")
done
export EXTRA_PLATFORM_PLUGINS="$(IFS=';'; echo "${platform_plugins[*]}")"

export LDAI_OUTPUT="$OUT_DIR/yaop-${VERSION}-linux-x86_64.AppImage"

# Also copy a standard 256x256 PNG or keep SVG icon; linuxdeploy supports SVG icons directly.
"$TOOLS_CACHE/linuxdeploy-x86_64.AppImage" \
  --appdir "$APPDIR" \
  --executable "$APPDIR/usr/bin/yaop" \
  --desktop-file "$APPDIR/usr/share/applications/yaop.desktop" \
  --icon-file "$APPDIR/usr/share/icons/hicolor/scalable/apps/yaop.svg" \
  --plugin qt \
  --output appimage

chmod +x "$LDAI_OUTPUT"

# Smoke-test the produced AppImage in headless mode
echo "Smoke-testing $LDAI_OUTPUT..."
APPIMAGE_EXTRACT_AND_RUN=1 QT_QPA_PLATFORM=offscreen "$LDAI_OUTPUT" --selftest

echo "Built AppImage: $LDAI_OUTPUT"
