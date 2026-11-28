# YAOP Web

The browser client of YAOP: local-first, end-to-end encrypted, and blind to any server. It reads
and writes the same contracts as the desktop and Android clients (`spec/`), so a note edited here
looks identical on them.

```
web/
  index.html            shell; no script from anywhere but this bundle
  src/core/             pure TypeScript, no DOM, tested against ../spec/fixtures
    crypto/             BIP39, HKDF, XChaCha20-Poly1305, envelopes, pairing, setup QR
    model/              wire JSON, object, blocks, runs, type definitions
    merge/              HLC, stamp, merge, links, tagKey, changeType
    query/              filters, operators, sort, groups
    search/             in-memory FTS (title, blocks, tags, backlinks)
    storage/            encrypted IndexedDB
    sync/               HTTP/SSE client and one sync round
  src/state/            workspace (the app's brain) and session/UI state
  src/editor/           block editor, menus, selection toolbar
  src/views/            shell, onboarding, calendar, galleries, tags, graph, settings
  src/i18n/             es + en, no literal string in a component
  src/styles/           tokens.css (light + dark), reset, motion
  tests/                fixtures + storage/sync/workspace + an opt-in real-server suite
```

UI: React 19, icons from `lucide-react` (the set ElevenLabs UI uses; every view asks
`src/components/Icon.tsx` for a semantic name) and `motion` for the sliding tab/nav/segmented
highlights and the kanban reflow. Both are bundled; nothing is fetched at runtime (product §18).
Spacing and type follow `docs/design/yaop-elevenlabs.figcraft`, screen 29 (sidebar 236, tab bar
42, Explorar 400, content column 700).

## Develop

```bash
cd web
pnpm install
pnpm dev          # http://localhost:5173
pnpm test         # vitest, includes every spec/fixtures vector it can reach
pnpm typecheck    # tsc --noEmit
pnpm build        # dist/, deterministic (two runs give identical sha256)
pnpm e2e          # Playwright smoke against a running dev/preview server
```

`pnpm e2e` creates a vault through the UI, writes a note, checks that IndexedDB holds no
plaintext, reloads, unlocks with the 24 words and confirms the content is back, then walks every
view at 1440 px and 800 px. It needs `pnpm dev --port 5180` (or `pnpm preview --port 5180`) and a
`node e2e/smoke.mjs http://localhost:5180/` invocation; screenshots land in `/tmp`.

`pnpm` is the package manager used here; `npm` works too (`npm install`, `npm test`) because the
scripts are plain.

## Serve it from `yaop-server`

Static hosting is **opt-in and off by default** (product §18):

```bash
cd web && pnpm build
cd ../server
go run ./cmd/yaop-server -data-dir ~/.yaop -listen 0.0.0.0:8765 -serve-web ../web/dist
```

The server then answers `/` with the bundle and keeps `/v1/*` and `/health` as they were, adding:

- `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'`
- `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`,
  `Cross-Origin-Opener-Policy: same-origin`, `Permissions-Policy` without camera/mic/geo.
- `no-cache` for `index.html`, immutable caching for `/assets/*` (content-hashed names).
- SPA fallback: a path without an extension gets the shell; everything else 404s.

Because the bundle is public but the vault is not, serving it on a LAN or a VPN is fine: every
byte of content stays sealed with a key that only the browser holds. Do not expose it on the open
internet without TLS.

## Verification (what has been run)

- `pnpm test`: 376 tests (crypto, hlc, stamp, merge, merge_assoc, query, doc, links, schema,
  backup, storage, sync, workspace) — all green.
- `pnpm typecheck` and `pnpm build`: green; the initial chunk is ~150 kB gzip and the views
  (Settings, Graph, Library, Calendar, …) load in their own chunks.
- `pnpm e2e` against the production bundle served by `yaop-server -serve-web`: onboarding,
  editing, encrypted persistence across a reload, every view, 800 px layout, settings, ⌘K, zero
  console errors with the strict CSP in force. Three consecutive runs, no flakes.
- Cross-platform: a note created and pushed by this client was pulled and opened by the Go
  reference (`simclient.OpenEnvelope`), which printed the same title and block text.
- 1.000-block note: ~4 ms per keystroke at the top and ~14 ms mid-document in Chromium; the list
  is windowed with `content-visibility` instead of rendering every block.

## Reproducible build

The build has no timestamps and no network access at build time; dependencies are pinned by
`pnpm-lock.yaml`. To compare two builds:

```bash
pnpm install --frozen-lockfile
pnpm build
find dist -type f -print0 | sort -z | xargs -0 sha256sum > dist.sha256
```

The fonts (`Geist`, `Inter`, `Geist Mono`) are bundled from `@fontsource-variable/*`, so the page
makes **zero requests to third parties**.

## Security model in the browser

- The **Vault Key lives only in memory**, in `Workspace.session`. It is never written to
  `localStorage`, `sessionStorage` or IndexedDB; locking or closing the tab zeroes it
  (`closeVault` fills the buffers).
- IndexedDB stores **envelopes only**, keyed by blind `wire_id`: no title, no block text, no tag,
  no file name. A copy of the database without the phrase reveals nothing.
- Every read and write goes through the pure crypto of `src/core/crypto` (the same vectors as Go,
  Kotlin and C++). The sync token is sealed with the `ops` subkey before it is stored.
- There is no analytics, no CDN, no remote font and no third-party script.

## Tests

```bash
pnpm test        # fixtures (crypto, hlc, stamp, merge, merge_assoc, query, doc, links, schema, types)
                 # + storage (no plaintext in IndexedDB), sync (fake blind server), workspace
```

Against a real server (the Phase 2/5 gate):

```bash
cd server && go run ./cmd/yaop-server -data-dir /tmp/yaop -listen 127.0.0.1:8799 -mdns=false &
cd web
YAOP_TEST_SERVER_URL=http://127.0.0.1:8799 \
YAOP_TEST_SERVER_TOKEN=$(cat /tmp/yaop/bearer.token) \
pnpm vitest run tests/integration_server.test.ts
```

The suite enrolls a device, pushes a sealed object, pulls it on a second workspace and merges to
the same content. `tools/check.sh web` runs the typecheck and the fixture suite.

## What is not implemented yet

- Asset upload/download (4 MiB encrypted chunks) and the image/PDF/audio viewers are cards: the
  contracts exist (`/v1/assets`, `spec/sync.md`), the blob pipeline in the browser does not.
- The trusted-node artifacts (`derived/`, OCR, thumbnails) and key rotation are proposals in
  `spec/crypto.md` (see `ROADMAP.md`); the client reads what it can and ignores the rest.
- Pairing covers the joining side; the QR-creating side needs the desktop/mobile peer.
