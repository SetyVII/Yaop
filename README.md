# YAOP — Yet Another Object PKM

A local-first, end-to-end encrypted personal knowledge manager where everything is an object
(notes, journal, tasks, habits, links, images, whiteboards, tags). Works fully offline, with an
optional self-hosted sync server that cannot read your data.

- **Android** (Kotlin/Compose) · **Desktop** (C++20/Qt Quick) · **Web** (React) · **Server** (Go) · **[pkmcore](pkmcore/)**

## 1. Download the Apps

Get the latest builds from **[GitHub Releases](https://github.com/SetyVII/Yaop/releases/latest)**:

- **Android**: install `yaop-*-android.apk` (Android 9+).
- **Linux Desktop**:
  ```bash
  chmod +x yaop-*-linux-x86_64.AppImage && ./yaop-*-linux-x86_64.AppImage
  ```
- **Browser Clipper**: install `yaop-extension-*-chromium.zip` or `yaop-extension-*-firefox.xpi` and copy the token from **Desktop → Settings → Browser Extension**.

## 2. Start Server + Web UI (optional)

### Docker (Linux, macOS & Windows)
```bash
git clone https://github.com/SetyVII/Yaop.git && cd Yaop

# Linux / macOS
./start.sh

# Windows (PowerShell)
.\start.ps1
```
This starts the sync server and the web app at **`http://localhost:8765`**, and prints a **QR code** right in your terminal to connect your phone.

- Show the QR again anytime: `./start.sh qr` (or `.\start.ps1 qr`)
- Stop the server: `./start.sh stop` (or `.\start.ps1 stop`)

### Without Docker
```bash
# Linux one-shot installer (systemd + yaopctl)
git clone https://github.com/SetyVII/Yaop.git && cd Yaop && sudo ./server/deploy/install.sh
sudo yaopctl pair

# Or prebuilt binary from Releases
tar -xzf yaop-server-*-linux-amd64.tar.gz && cd yaop-server-*
./yaop-server -data-dir ./data

# Or with Go (1.24+ and gcc)
cd Yaop/server && go run ./cmd/yaop-server -data-dir ./data
```

## 3. Connect Your Phone & Other Devices

1. **First device (phone/tablet)**: open YAOP → **Create vault** (or **Settings → Sync**) → **Connect a server** → scan the QR printed in the terminal. Save your **24-word recovery phrase**.
2. **More devices (Desktop, tablet, web)**: on your first device open **Settings → Pair a device**, scan the QR from the new device, and check that the **6-digit code** matches.

## Build from Source & Docs

```bash
cd desktop && ./run.sh                # Desktop
cd mobile && ./gradlew installDebug   # Android
./tools/check.sh                      # All tests
```

[ARCHITECTURE.md](ARCHITECTURE.md) · [server/README.md](server/README.md) · [docs/](docs/README.md) · [spec/](spec/) · [ROADMAP.md](ROADMAP.md) · [MIT License](LICENSE)
