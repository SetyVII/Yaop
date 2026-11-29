#!/usr/bin/env bash
# Signs the Firefox build through AMO as "unlisted" (self-distributed, not public).
# Needs AMO API keys: https://addons.mozilla.org/developers/addon/api/key/
#   WEB_EXT_API_KEY=user:123:456 WEB_EXT_API_SECRET=... ./extension/sign-firefox.sh
# Each signed upload needs a new "version" in manifest.firefox.json.
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
: "${WEB_EXT_API_KEY:?set WEB_EXT_API_KEY (JWT issuer from AMO)}"
: "${WEB_EXT_API_SECRET:?set WEB_EXT_API_SECRET (JWT secret from AMO)}"

"$DIR/build.sh"
RUNNER=(npx --yes)
command -v npx >/dev/null 2>&1 || RUNNER=(bunx --bun)
"${RUNNER[@]}" web-ext@8 lint -s "$DIR/dist/firefox"
"${RUNNER[@]}" web-ext@8 sign -s "$DIR/dist/firefox" -a "$DIR/dist/signed" \
  --channel=unlisted --api-key="$WEB_EXT_API_KEY" --api-secret="$WEB_EXT_API_SECRET"
echo "Signed .xpi in $DIR/dist/signed/"
