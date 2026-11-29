# YAOP Web Clipper (Browser Extension)

Captures web links, web highlights, quick notes, and WebP-compressed images directly into your
local **YAOP Desktop** vault over `127.0.0.1` (product §22.5). Nothing leaves your machine
unencrypted; YAOP Desktop seals and syncs everything through your vault.

## Features

- **Save to Web links**: extracts canonical URL, title, OpenGraph description, site name,
  category, and favicon from the live tab (works behind logins).
- **WebP image conversion**:
  - Web link covers are converted in the browser to **WebP (q75, max 480 px)** with live KB
    savings preview (and YAOP Desktop also converts any fallback download to WebP).
  - Right-click any image → **Save image to YAOP (WebP)** or use the popup's **Images** tab
    to convert any page image to WebP and save it as a canonical `Image` object (or set it as
    the Web link cover).
- **Web highlights**: select text on any page → right-click **Save highlight to YAOP Web link**
  (or open the popup). Reuses an existing Web link for that URL and appends a quote block.
- **Quick notes**: save selected text or thoughts as a `Note` object with optional source URL.
- **Live vault tags & duplicate detection**: suggests your real YAOP tags (never auto-tagging
  `#hashtags` from web descriptions, product §4.5) and detects if the URL is already saved.
- **Offline queue**: if YAOP Desktop is closed, captures are queued locally in the browser and
  delivered automatically once YAOP Desktop opens.
- **Shortcuts**: `Alt+Shift+Y` opens the popup; `Alt+Shift+S` quick-saves the current page.

## Setup

1. Open **YAOP Desktop** → **Settings** → **Browser Extension** → click **Copy Token**.
2. Install the extension in your browser (run `./extension/build.sh` first):
   - **Chrome / Brave / Edge / Vivaldi** (permanent, survives restarts):
     1. Copy `extension/dist/chromium/` to a folder you will not delete (the browser reads it
        from there on every start).
     2. Open `chrome://extensions` (`vivaldi://extensions`), enable **Developer mode**.
     3. **Load unpacked** → select that folder. To update: replace the files, click reload.
   - **Firefox, permanent (recommended)**: release Firefox only installs signed add-ons, and
     `xpinstall.signatures.required` is ignored there. Sign it as *unlisted* (free, private,
     automatic, not published on AMO):
     1. Create API keys at <https://addons.mozilla.org/developers/addon/api/key/>.
     2. `WEB_EXT_API_KEY=… WEB_EXT_API_SECRET=… ./extension/sign-firefox.sh`
     3. Open the `.xpi` from `extension/dist/signed/` in Firefox (or drag it onto a window).
     Bump `version` in `manifest.firefox.json` before each new signing.
   - **Firefox, unsigned (Fedora/distro builds)**: these builds accept unsigned add-ons in the
     system scope. Firefox does not overwrite that folder when it updates:
     ```bash
     sudo install -Dm644 extension/dist/yaop-clipper@yaop.local.xpi \
       "/usr/lib64/mozilla/extensions/{ec8030f7-c20a-464f-9b0e-13a3a9e97384}/yaop-clipper@yaop.local.xpi"
     ```
     Restart Firefox and enable it in `about:addons`.
   - **Firefox Developer Edition / Nightly / ESR**: `about:config` →
     `xpinstall.signatures.required = false`, then `about:addons` → ⚙ → **Install Add-on From
     File…** → `extension/dist/yaop-extension-firefox.xpi`.
   - Temporary (development only): `about:debugging#/runtime/this-firefox` → **Load Temporary
     Add-on…** → `extension/dist/firefox/manifest.json`.
3. Open the extension **Settings**, paste your **Bearer token**, click **Test connection**, and
   **Save**.

## Tests

```bash
node --test extension/test.mjs
```
