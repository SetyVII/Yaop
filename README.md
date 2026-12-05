# YAOP — Yet Another Object PKM

A local-first, end-to-end encrypted personal knowledge manager where everything is an object
(notes, journal, tasks, habits, links, images, whiteboards, tags). Optional self-hosted sync
server that cannot read your data.

- **Android** (Kotlin/Compose) · **Desktop** (C++20/Qt Quick) · **Web** (React) · **Server** (Go) · **[pkmcore](pkmcore/)** (reusable C++ core)

## 1. Download

Grab the latest builds from **[GitHub Releases](https://github.com/SetyVII/Yaop/releases/latest)** (works 100% offline without a server):

- **Android**: install `yaop-*-android.apk` (Android 9+).
- **Linux Desktop**:
  ```bash
  chmod +x yaop-*-linux-x86_64.AppImage && ./yaop-*-linux-x86_64.AppImage
  ```
- **Browser Clipper**: load `yaop-extension-*-chromium.zip` or `yaop-extension-*-firefox.xpi` and copy the token from **Desktop → Settings → Browser Extension**.

## 2. Sync Server (optional)

Pick one:

```bash
# Docker (server + web UI at http://localhost:8765)
git clone https://github.com/SetyVII/Yaop.git && cd Yaop
docker compose up -d --build          # set YAOP_SERVE_WEB="" to disable web UI

# Or Linux installer (systemd + optional web/HTTPS + yaopctl CLI)
git clone https://github.com/SetyVII/Yaop.git && cd Yaop
sudo ./server/deploy/install.sh       # local LAN; add --with-web or --domain your.domain if wanted

# Or prebuilt binary (linux amd64 / arm64 from Releases)
tar -xzf yaop-server-*-linux-amd64.tar.gz && cd yaop-server-*
./yaop-server -listen 0.0.0.0:8765 -data-dir ./data   # add -serve-web ./yaop-web-* to open web UI at http://localhost:8765

# Or from source (Go 1.24+ and gcc)
cd Yaop/server && go run ./cmd/yaop-server -data-dir ./data
```

## 3. Connect Your Devices

1. **First device**: print the setup QR on the server and scan it in YAOP (**Create vault / Settings → Sync → Connect a server**):
   ```bash
   # Binary / Go
   ./yaop-server -data-dir ./data -print-setup -public-url http://<lan-ip>:8765 | qrencode -t ansiutf8

   # Docker
   docker compose exec server /app/yaop-server -data-dir /data/yaop -print-setup -public-url http://<lan-ip>:8765 | qrencode -t ansiutf8

   # Linux installer (yaopctl)
   sudo yaopctl pair
   ```
   *(Replace `http://<lan-ip>:8765` with your `https://…` URL if exposed publicly. Save your 24-word recovery phrase — the server cannot recover your vault.)*
2. **Other devices** (Desktop, tablet, web): open **Settings → Pair a device** on the first device, scan the QR on the new one, and confirm the 6-digit code.

## Build from Source

```bash
cd desktop && ./run.sh                # Desktop (Qt 6.5+, CMake, Ninja, libsodium, SQLCipher, zstd, QtKeychain)
cd mobile && ./gradlew installDebug   # Android (or open mobile/ in Android Studio)
./tools/check.sh                      # Run all test suites
```

## Documentation

| Read | For |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | How it fits together and how to extend. |
| [server/README.md](server/README.md) | Sync server flags, APIs, Linux installer (`install.sh` / `yaopctl`). |
| [docs/](docs/README.md) | Docs hub (backend, theming, desktop, mobile, product decisions). |
| [spec/](spec/) | Shared wire contracts and fixtures. |
| [ROADMAP.md](ROADMAP.md) | Open work and security status. |

## License

[MIT](LICENSE).
