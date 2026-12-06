# YAOP — Yet Another Object PKM

A local-first, end-to-end encrypted personal knowledge manager where everything is an object
(notes, journal, tasks, habits, links, images, whiteboards, tags).

Run YAOP on your PC (Web or native Linux Desktop), install the Android APK on your phone, and take
your notes offline anywhere — when you come back to your Wi-Fi, your phone and PC sync
automatically. Want sync away from home too? Run the same server on a home server or VPS.

- **Android** (Kotlin/Compose) · **Desktop** (C++20/Qt Quick) · **Web** (React) · **Server** (Go) · **[pkmcore](pkmcore/)**

## 1. Start on Your PC (Server + Web UI)

### Docker (Windows, Linux & macOS)
```bash
git clone https://github.com/SetyVII/Yaop.git && cd Yaop

# Linux / macOS
./start.sh

# Windows (PowerShell; the flag lets this one script run)
powershell -ExecutionPolicy Bypass -File .\start.ps1
```
Open the **`http://localhost:8765/#setup=…`** link printed in your terminal: it opens the Web app
already connected to your server (no account, no password, just your 24 words). The terminal also
shows a **QR code** to connect your phone on the same Wi-Fi.

Liked it and want it always on (Tailscale, a Linux box at home or a VPS with https)? Follow
**[docs/self-hosting.md](docs/self-hosting.md)**.

- Show the link & QR again: `./start.sh qr` (Windows: `powershell -ExecutionPolicy Bypass -File .\start.ps1 qr`)
- Stop: `./start.sh stop` (Windows: same with `stop`)
- Phone cannot connect? Same Wi-Fi, and allow port 8765 in the PC's firewall
  (`sudo ufw allow 8765/tcp` on Ubuntu, `sudo firewall-cmd --add-port=8765/tcp` on Fedora).

### Without Docker
```bash
# Linux one-shot installer (systemd + yaopctl)
git clone https://github.com/SetyVII/Yaop.git && cd Yaop && sudo ./server/deploy/install.sh
sudo yaopctl pair

# Or prebuilt binary from Releases (sync server only, no web app)
tar -xzf yaop-server-*-linux-amd64.tar.gz && cd yaop-server-*
./yaop-server -data-dir ./data &
# QR for your phone (needs the qrencode package)
./yaop-server -data-dir ./data -print-setup -public-url "http://$(hostname -I | awk '{print $1}'):8765" | qrencode -t ansiutf8

# Or with Go (1.24+ and gcc)
cd Yaop/server && go run ./cmd/yaop-server -data-dir ./data
```

## 2. Download the Apps

Get the latest builds from **[GitHub Releases](https://github.com/SetyVII/Yaop/releases/latest)** (Android and Desktop also work 100% offline with no server):

- **Android**: install `yaop-*-android.apk` (Android 9+).
- **Linux Desktop**:
  ```bash
  chmod +x yaop-*-linux-x86_64.AppImage && ./yaop-*-linux-x86_64.AppImage
  ```
- **Browser Clipper**: install `yaop-extension-*-chromium.zip` or `yaop-extension-*-firefox.xpi` and copy the token from **Desktop → Settings → Browser Extension**.

## 3. Sync Your Phone & Other Devices

1. **Connect your first device**:
   - **From your phone**: open YAOP → **Create a new vault** → **With a server** → scan the QR shown by `./start.sh` / `.\start.ps1` (or `sudo yaopctl pair`).
   - **Or from the Web app**: open the `#setup=` link from the terminal and create your vault.
   - Save your **24-word recovery phrase**.
2. **Pair any other device** (phone ↔ PC, Desktop, tablet, web): on the first device open
   **Settings → Pair a device**, scan the QR from the second device, and confirm the **6-digit code**.
   After that, edits made offline on your phone sync automatically whenever both devices reach the server.

## Build from Source & Docs

```bash
cd desktop && ./run.sh                # Desktop
cd mobile && ./gradlew installDebug   # Android
./tools/check.sh                      # All tests
```

[ARCHITECTURE.md](ARCHITECTURE.md) · [server/README.md](server/README.md) · [docs/](docs/README.md) · [spec/](spec/) · [ROADMAP.md](ROADMAP.md) · [MIT License](LICENSE)
