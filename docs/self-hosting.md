# From trying YAOP to running your own server

YAOP has **no accounts**. There is no username, no password and no sign-up. The only secret you
ever handle is your **24-word recovery phrase**: it *is* your vault key. Lose every device and the
phrase, and nobody (not even the server) can get your notes back.

The server is optional. It is a blind relay: it passes encrypted packages between your devices
and cannot read them. You can start without one, then add one, then move it somewhere else, and
nothing is lost, because every device keeps a full copy.

```
 phone ──┐                         ┌── PC (web or desktop)
         │   encrypted packages    │
         └──────►  yaop-server  ◄──┘     (optional, can be swapped any time)
```

## Stage 0 — Only the phone (no server)

1. Install the APK, open YAOP → **Create a new vault**.
2. Write down the 24 words and confirm the ones it asks for.
3. Choose **Without a server**. Done: it works offline forever.

You can connect a server later from the sync settings (tap the sync status).

## Stage 1 — Try it on your PC with Docker (same Wi-Fi as the phone)

Needs Docker Desktop (Windows/macOS) or Docker Engine (Linux).

```bash
git clone https://github.com/SetyVII/Yaop.git && cd Yaop
./start.sh
# Windows (PowerShell): powershell -ExecutionPolicy Bypass -File .\start.ps1
```

The terminal prints two things:

1. **A link for this PC**: `http://localhost:8765/#setup=…`. Open it and click **Create vault**.
   The link already carries the server key, so there is nothing to paste. Write down the 24
   words. You land in the app, connected.
2. **A QR for the phone**. Use it for the *first* device of a vault: **Create a new vault** →
   after the words → **With a server** → **Scan the server's setup code**.

Every other device joins that same vault instead of creating a new one: on the new device choose
**Add this device from another one**; on a device that already has the vault open **Settings →
Devices → Add device**, scan its code, and check that both show the same 6 digits. (If you
created the vault in the PC's web app, add the phone this way.)

The phone and the PC sync whenever both can reach the PC (same Wi-Fi). Away from home the phone
keeps working and shows "N pending changes". Those changes upload when you are back.

Commands: `./start.sh qr` shows the link and QR again, `./start.sh stop` stops the server,
`./start.sh logs` shows its logs.

Already made a vault in the browser without a server? Open the link from `./start.sh qr`: it
connects that vault.

### When it does not work

| You see | Do |
|---|---|
| `Docker is not running` | Start Docker Desktop, or `sudo systemctl start docker` |
| `Your user cannot talk to Docker` | `sudo usermod -aG docker $USER`, log out and in |
| `running scripts is disabled` (Windows) | use the `powershell -ExecutionPolicy Bypass -File …` line above |
| port already in use | `YAOP_PORT=8766 ./start.sh` |
| `bash\r: No such file` (WSL) | `git config --global core.autocrlf input`, clone again |
| the phone cannot connect | same Wi-Fi; open the port: `sudo ufw allow 8765/tcp` (Ubuntu), `sudo firewall-cmd --add-port=8765/tcp` (Fedora), or allow Docker in the Windows firewall |
| the server URL under the QR is `127.0.0.1` or a `172.x` (WSL) | `./start.sh qr http://<your-pc-ip>:8765`, then restart with `./start.sh stop && ./start.sh start http://<your-pc-ip>:8765` |

### Why `http://` is fine here and nowhere else

On your own network (`192.168.x.x`, `10.x.x.x`, `*.local`, Tailscale `100.x.x.x`) the apps accept
plain `http://`. Your notes are end-to-end encrypted anyway. Over `http`, the network can see the
device's access token and the traffic metadata, but no content. A server reachable from the
internet must use `https://`, and the apps refuse anything else (`spec/sync.md` §Server URL).

The **web app** has one extra limit: browsers only allow its encryption on `https://` or on
`localhost`. Open it on the PC that runs Docker (`localhost`). To use the web app from another
computer, use a server with https (Stage 2).

## Stage 2 — Your own always-on server

Pick one. All three use the same server program, so the apps do not care which one you choose.

| Option | You need | Syncs | Effort |
|---|---|---|---|
| **A. Tailscale (recommended to start)** | the Docker setup above + Tailscale on PC and phone | whenever the PC is on, from anywhere | 5 min, no domain, no open ports |
| **B. Linux box at home** (old PC, Raspberry Pi, NAS) | any Linux with systemd | always, at home (anywhere with Tailscale) | 10 min |
| **C. VPS with a domain** | a small VPS + a domain (or none, see below) | always, from anywhere, web app included | 15 min |

### A. Tailscale: reach the PC from anywhere

1. Install Tailscale on the PC that runs Docker and on the phone, and log both into the same
   tailnet.
2. On the PC: `./start.sh qr http://<pc-tailscale-ip>:8765` (the `100.x.y.z` address that
   `tailscale ip -4` prints).
3. On the phone, in the sync settings, scan the new code. Done.

### B. A Linux machine at home (systemd, no Docker)

```bash
git clone https://github.com/SetyVII/Yaop.git && cd Yaop
sudo ./server/deploy/install.sh            # add --with-web to also serve the web app
sudo yaopctl pair                          # prints the QR to scan
```

`yaopctl` is the server's command line: `yaopctl status`, `sudo yaopctl devices list`,
`sudo yaopctl devices revoke <id>`, `sudo yaopctl backup`, `yaopctl --help`.

### C. A VPS with https

Point a DNS name at the VPS (or skip the domain: `--vps --domain auto` uses `<ip>.sslip.io`).
Then:

```bash
git clone https://github.com/SetyVII/Yaop.git && cd Yaop
sudo ./server/deploy/install.sh --domain yaop.example.com --with-web
sudo yaopctl pair
```

The installer puts Caddy in front for an automatic Let's Encrypt certificate. Keep only ports 443
(and 22) open. The web app is then at `https://yaop.example.com` from any browser.

## Moving from the trial server to the new one

Nothing has to be exported. Every device has the whole vault and the server only relays.

1. Start the new server (A, B or C above) and get its QR (`yaopctl pair` or `./start.sh qr`).
2. On **one** device, in the sync settings, scan the new server's setup code. It notices the
   server is empty and uploads everything.
3. On each other device: do the same with the new QR, or pair it again from the first one.
4. Stop the trial server: `./start.sh stop`. To delete its data as well: `docker compose down -v`.

If you prefer to carry the server's data instead (same device list, no re-upload):

```bash
# on the PC
docker run --rm -v yaop_yaop_data:/d -v "$PWD":/b debian tar czf /b/yaop-data.tgz -C /d .
# on the new Linux server, after install.sh, as root
systemctl stop yaop-server
tar xzf yaop-data.tgz -C /var/lib/yaop-server && chown -R yaop: /var/lib/yaop-server
systemctl start yaop-server
```

Then change the server URL on each device in the sync settings. Its token keeps working.

## Backups

- Your **24 words** restore the vault on any device, even with no server.
- The app's backup option writes an encrypted `.yaop` file that restores with the phrase.
- The server's data is only useful to your devices: `sudo yaopctl backup` (Linux) or the
  `docker run … tar` line above.
