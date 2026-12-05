# YAOP — Yet Another Object PKM

A personal knowledge manager where **most everything is an object**: notes, journal days, tasks,
habits, people, books, images, web links, whiteboards, tags and saved sets. Native apps for Android
and Linux desktop, plus a web client and browser clipper — **local-first** and **end-to-end
encrypted**, with an optional self-hosted sync server that cannot read your data.

- **Android**: Kotlin + Jetpack Compose (Android 9+ / API 28+).
- **Desktop**: C++20 + Qt 6 Quick. No Electron, no web view.
- **Web**: TypeScript + React (vault key lives only in memory).
- **Browser Clipper**: Chromium & Firefox extension talking locally to YAOP Desktop.
- **Server**: Go (`yaop-server`). A blind relay: it orders and forwards encrypted operations, nothing else.
- **[pkmcore](pkmcore/)**: the reusable C++ core — object model, block editor, rich text,
  conflict-free merge, queries, vault crypto. Use it in your own app.

---

## 1. Download & Install the Apps

All prebuilt binaries are published on **[GitHub Releases](https://github.com/SetyVII/Yaop/releases/latest)**.
The apps work **100% offline** out of the box — you only need the sync server if you want to sync
across devices.

### Android
1. Download `yaop-<version>-android.apk` from the [latest release](https://github.com/SetyVII/Yaop/releases/latest).
2. Open the `.apk` on your phone or tablet and allow installation from your browser/file manager.
3. Choose **Create a new vault** (and write down your **24-word recovery phrase**) or pair with an
   existing device.

> **Upgrading from a local debug build?** Export a `.yaop` backup (or make sure sync is up to date),
> uninstall the debug APK, and install the signed release APK.

### Desktop (Linux x86_64)
1. Download `yaop-<version>-linux-x86_64.AppImage` from the [latest release](https://github.com/SetyVII/Yaop/releases/latest).
2. Make it executable and run it:
   ```bash
   chmod +x yaop-*-linux-x86_64.AppImage
   ./yaop-*-linux-x86_64.AppImage
   ```

### Web Client & Browser Extension (optional)
- **Web client**: download `yaop-web-<version>.tar.gz`, extract it, and either host it statically or
  pass `-serve-web /path/to/yaop-web` to `yaop-server` (LAN/VPN).
- **Browser extension**: download `yaop-extension-<version>-chromium.zip` (extract and load via
  `chrome://extensions` → Developer mode → *Load unpacked*) or `yaop-extension-<version>-firefox.xpi`.
  Then open **YAOP Desktop → Settings → Browser Extension → Copy Token** and paste it into the
  extension settings. See [extension/README.md](extension/README.md) for Firefox signing options.

### Verify Release Signatures
Every release includes `SHA256SUMS.txt`, its detached GPG signature (`SHA256SUMS.txt.asc`), and the
public key (`yaop-release-key.asc`):

```bash
gpg --import yaop-release-key.asc
gpg --verify SHA256SUMS.txt.asc SHA256SUMS.txt
sha256sum -c --ignore-missing SHA256SUMS.txt
```

- **GPG fingerprint**: `97D0D1D972D5C8C920962FC4ED6D88DEF6F34DEC`
- **Android APK signing certificate (SHA-256)**: `80112d92111d054fb65c04b8a2424a83f25b447cfc11d6571e09f701bcb909b9`

---

## 2. Run the Sync Server (optional, self-hosted)

The server only stores encrypted blobs and opaque IDs. Pick whichever method fits your machine:

### Option A — Docker Compose (recommended for servers / homelabs)
```bash
git clone https://github.com/SetyVII/Yaop.git
cd Yaop/server
docker compose up -d --build
```
- By default `compose.yaml` binds `127.0.0.1:8765` (intended for a reverse proxy with HTTPS such as
  [server/deploy/Caddyfile](server/deploy/Caddyfile)).
- On a **trusted LAN / Tailscale** without a reverse proxy, edit the `ports:` line in
  [server/compose.yaml](server/compose.yaml) from `"127.0.0.1:8765:8765"` to `"8765:8765"` and run
  `docker compose up -d`.
- Check health: `curl http://127.0.0.1:8765/health`

### Option B — Prebuilt binary from GitHub Releases (no Go or Docker needed)
Download `yaop-server-<version>-linux-amd64.tar.gz` (or `linux-arm64.tar.gz` for Raspberry Pi / ARM
servers) from the [latest release](https://github.com/SetyVII/Yaop/releases/latest):

```bash
tar -xzf yaop-server-*-linux-amd64.tar.gz
cd yaop-server-*-linux-amd64
./yaop-server -listen 0.0.0.0:8765 -data-dir ./data
```
*(Optional: add `-serve-web /path/to/yaop-web` to serve the web client on a LAN/VPN.)*

### Option C — One-shot Linux installer (`systemd` + optional Caddy HTTPS + `yaopctl`)
Works on Ubuntu, Debian, Fedora, RHEL, Arch and openSUSE:
```bash
git clone https://github.com/SetyVII/Yaop.git
cd Yaop

# Home PC / LAN (port 8765 + mDNS)
sudo ./server/deploy/install.sh

# Or VPS with automatic HTTPS via Caddy (custom domain or auto <ip>.sslip.io)
sudo ./server/deploy/install.sh --domain sync.example.com
sudo ./server/deploy/install.sh --vps --domain auto --with-web
```
Manage the service afterwards with `yaopctl` (`yaopctl status`, `sudo yaopctl pair`,
`sudo yaopctl devices list`, `sudo yaopctl backup backup.tar.gz`, `yaopctl logs -f`).

### Option D — Run directly from source with Go
Requires **Go 1.24+** and `gcc` (CGO is used for SQLite):
```bash
git clone https://github.com/SetyVII/Yaop.git
cd Yaop/server
go run ./cmd/yaop-server -listen 0.0.0.0:8765 -data-dir ./data
```

---

## 3. Connect & Pair Your Devices

### First device (setup QR)
Print a one-time setup QR on the server (install `qrencode` if needed):

```bash
# If running the binary or Go:
./yaop-server -data-dir ./data -print-setup -public-url https://sync.example.com | qrencode -t ansiutf8

# If running with Docker Compose:
docker compose exec server /app/yaop-server -data-dir /data/yaop -print-setup -public-url https://sync.example.com | qrencode -t ansiutf8

# If installed with install.sh:
sudo yaopctl pair
```
*(For a local network test without HTTPS, replace `https://sync.example.com` with `http://<your-lan-ip>:8765`.)*

1. Open YAOP on your phone/tablet → **Create vault** (or **Settings → Sync**) → **Connect a server** → scan the QR.
2. The device automatically exchanges the setup secret for its own per-device token and starts syncing.
3. **Save your 24-word recovery phrase** in a safe place — the server cannot recover your vault.

### Additional devices (Desktop, second phone/tablet, Web)
- **QR pairing**: on an already enrolled device, open **Settings → Pair a device** to show a pairing
  QR. Scan it on the new device, verify that both screens show the same **6-digit code**, and
  confirm. The vault key transfers end-to-end encrypted; the server only relays opaque bytes.
- **Username & password sign-in**: configure an account under **Settings → Account** on an enrolled
  device, then sign in on another device (including the web client) and approve the login prompt on
  your enrolled device.
- **Offline backups**: you can export and restore encrypted `.yaop` backup files at any time without a
  sync server.

---

## Build from Source & Tests

```bash
# Desktop — Qt 6.5+, CMake, Ninja, libsodium, SQLCipher, zstd, QtKeychain
cd desktop && ./run.sh

# Android — open mobile/ in Android Studio, or:
cd mobile && ./gradlew installDebug

# Web client — Node 22+ and pnpm
cd web && pnpm install && pnpm dev

# Run all test suites against the shared spec/fixtures contracts
./tools/check.sh
# Or individually: ./tools/check.sh server core desktop mobile extension web
```

---

## Documentation

| Read | For |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | How it fits together, key functions, how to extend. |
| [server/README.md](server/README.md) | Blind sync server (`yaop-server`): flags, APIs, deploy, `yaopctl`. |
| [desktop/README.md](desktop/README.md) | Desktop client flags, shortcuts, QA tooling. |
| [extension/README.md](extension/README.md) | Browser clipper setup (Chromium & Firefox signing). |
| [docs/](docs/README.md) | Documentation hub (backend, UI customization map, C++ core, desktop, mobile). |
| [pkmcore/README.md](pkmcore/README.md) | Using the C++ core on its own. |
| [spec/](spec/) | Wire contracts and fixtures shared by all platforms. |
| [docs/product.md](docs/product.md) | Product decisions and why. |
| [ROADMAP.md](ROADMAP.md) | What is not built yet. |
| [CREDITS.md](CREDITS.md) | Inspirations and third-party code. |

## Status

**0.1.0** — first public version (sync protocol `yaop-sync/1`, document format `yaop-doc/1`).
Usable daily on Android and Linux desktop. Not audited: read the security notes in
[ROADMAP.md](ROADMAP.md) before trusting it with anything critical.

## License

[MIT](LICENSE).
