# YAOP — Yet Another Object PKM

A local-first, end-to-end encrypted personal knowledge manager where everything is an object
(notes, journal, tasks, habits, links, images, whiteboards, tags).

Run YAOP on your PC (Web or native Linux Desktop), install the Android APK on your phone, and take
your notes offline anywhere — when you come back to your Wi-Fi, your phone and PC sync
automatically. Want sync away from home too? Run the same server on a home server or VPS.

- **Android** (Kotlin/Compose) · **Desktop** (C++20/Qt Quick) · **Web** (React) · **Server** (Go) · **[pkmcore](pkmcore/)**

## 1. Easy Local Install with Docker (Server + Web UI)

No `git clone` or local compilation required — just download and run the prebuilt image:

```bash
# Quickest: one command (Linux, macOS, Windows)
docker run -d --name yaop -p 8765:8765 -v yaop_data:/data/yaop --restart unless-stopped ghcr.io/setyvii/yaop:latest
```

Or with Docker Compose (downloads only `compose.yaml`):

```bash
curl -fsSLO https://raw.githubusercontent.com/SetyVII/Yaop/main/compose.yaml
docker compose up -d
```

Open **`http://localhost:8765`** in your browser:
1. Click **Create a new vault** and pick your **single username and password** (or generate a strong passphrase in one click).
2. **Download your 24 recovery words** as a `.txt` or `.md` file and keep it somewhere safe (password manager, encrypted USB, or paper).
3. Click **Create account & connect** — on a fresh local install, your browser enrolls automatically and configures your server account in one step (no token hunting).

> Building from a cloned repo instead? Run `./start.sh` (Linux/macOS) or `.\start.ps1` (Windows). Use `./start.sh build` to force a local source build, `./start.sh qr` to show the Android setup QR, and `./start.sh stop` to stop.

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

## 2. Download Desktop & Mobile Apps

Get the latest builds from **[GitHub Releases](https://github.com/SetyVII/Yaop/releases/latest)** (Desktop and Android also work 100% offline with no server):

- **Linux Desktop**:
  ```bash
  chmod +x yaop-*-linux-x86_64.AppImage && ./yaop-*-linux-x86_64.AppImage
  ```
- **Android**: install `yaop-*-android.apk` (Android 9+).
- **Browser Clipper**: install `yaop-extension-*-chromium.zip` or `yaop-extension-*-firefox.xpi` and copy the token from **Desktop → Settings → Browser Extension**.

## 3. Connect Desktop, Phone & Other Devices

Once your single account is created on the server:

- **With username + password (recommended)**: on Desktop, Android, or another browser choose **Sign in to my server**, enter your server URL (`http://localhost:8765` or your LAN IP), username, and password. Your already-authorized Web/device asks **"Is it you?"** with a **6-digit code** — approve it to transfer the Vault Key end-to-end encrypted.
- **Without another device at hand**: choose **Use my 24 words** and load your saved `.txt` / `.md` recovery file (or type the words).
- **Manage authorized devices**: open **Settings → Vault & account → Devices** to see active devices and revoke any device you no longer use.

## Build from Source & Docs

```bash
cd desktop && ./run.sh                # Desktop
cd mobile && ./gradlew installDebug   # Android
./tools/check.sh                      # All tests
```

[ARCHITECTURE.md](ARCHITECTURE.md) · [server/README.md](server/README.md) · [docs/](docs/README.md) · [spec/](spec/) · [ROADMAP.md](ROADMAP.md) · [MIT License](LICENSE)
