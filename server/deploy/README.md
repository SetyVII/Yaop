# Deploying YAOP Server

Clone the repo on Ubuntu, Debian, Fedora, Arch or openSUSE and run the installer:

```bash
git clone https://github.com/SetyVII/Yaop.git
cd Yaop
```

On a home PC or local network:

```bash
sudo ./server/deploy/install.sh
```

On a VPS with automatic HTTPS (Caddy):

```bash
sudo ./server/deploy/install.sh --domain yaop.example.com
# or without a domain (uses <your-ip>.sslip.io):
sudo ./server/deploy/install.sh --vps --domain auto
```

Add `--with-web` if you also want the web client built and served. Re-running the script updates the binary without touching `/var/lib/yaop-server`.

Once installed, manage the server with `yaopctl`:

```bash
yaopctl --help
yaopctl status
sudo yaopctl pair
sudo yaopctl devices list
sudo yaopctl devices revoke <device_id>
sudo yaopctl account delete
sudo yaopctl backup
```

To remove the service and binaries (your data stays in `/var/lib/yaop-server`):

```bash
sudo ./server/deploy/install.sh --uninstall
```
