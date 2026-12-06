# Roadmap

What is not built yet. Product decisions behind each item are in [docs/product.md](docs/product.md)
(section numbers `§` point there). Platforms: **M** mobile, **D** desktop, **S** server/spec.

Rule for every item that crosses platforms: **contract first** (`spec/*.md` + a fixture), then
mobile and desktop, then a test that both pass.

## In 0.1.0

- E2EE vault: 24-word phrase, HKDF subkeys, XChaCha20 envelopes, blind ids, QR pairing (M, D, S).
- No typed tokens: pairing gives the new device its own token; the first device scans the server's setup QR (M, D, S).
- Blind sync server (`yaop-sync/1`): op log, idempotent push/pull, live stream, chunked media (S).
- Field/block merge with HLC and block anchors, identical on Go, Kotlin and C++ (fixtures).
- Local search and backlinks, journal, tasks, habits, trash with 30-day purge (M, D).
- Query engine + saved sets with gallery, table and list views (M, D).
- Encrypted `.yaop` backup that restores without a server (M, D).
- Optional app lock (PIN / biometrics), off by default (M, D).

## First run and connections ([docs/audit-2026-12.md](docs/audit-2026-12.md))

- [ ] Desktop (C++) applies `server_url_ok` (`spec/sync.md` §Server URL, fixture
      `sync/server_url.json`); Go, web and Kotlin do.
- [ ] Web app over LAN http cannot open a vault (no WebCrypto outside https/localhost): self-signed
      TLS on the server with its `tls_fp` in the setup QR, or document `tailscale serve`.
- [ ] One first screen on every client: **Start** + "I already use YAOP" + "Restore"; server
      sign-in (`spec/auth.md`) moves under "I already use YAOP". Onboarding states as a spec +
      fixture shared by the three clients.
- [ ] No "token" in the normal UI: the sync settings show the server and "scan its code".
- [ ] e2e of the trial: server + browser on `#setup=` + vault created + device enrolled.

## Verification on real devices

- [ ] End-to-end test on a real phone/tablet + desktop + local server: two devices
      converge, server sees no plaintext, both apps start without a server. Today it is only
      simulated in Go (`server/internal/sync/e2e_test.go`).
- [ ] Cross-device checks: QR pairing tablet ↔ desktop by camera; backup exported on one platform
      and restored on the other; a set created on one device shows on the other.
- [ ] `FLAG_SECURE` really blacks out screenshots when the lock option asks for it (M).

## Performance (§17)

- [ ] Search under 100 ms p95 at 50k objects. M: FTS5 table created by SQL in a Room migration
      (`unicode61 remove_diacritics 2`, `prefix='2 3'`), paged results with `bm25`, only
      id + title + snippet. D: SQLCipher built with FTS5 (today it falls back to `searchindex.cpp`).
- [ ] Cold start under 1.5 s on a mid-range tablet (today ≈3 s): open the DB off the main thread,
      do not load every object at start, Baseline Profile.
- [ ] Scale to 200k objects: projected columns for lists, Paging, incremental `backlinks` and
      `prop_index` tables, nothing calls `getAllActiveObjects()` on a hot path (M).
- [ ] Cheaper `runQuery` projection on mobile (no full `toServerJson` per object).
- [ ] Measure: open a 1k-block object (< 150 ms), typing latency (< 16 ms), desktop memory on a
      large vault. A `--bench` mode for the desktop and a script that fails when budgets regress.

## Journal and queries

- [ ] Query in a page = embed block of a saved set (`spec/query.md`), live results, list /
      gallery / table, `/query` picker: desktop done; mobile shows it as a plain embed. Missing:
      "save backlinks as query", live results on mobile.
- [ ] **Collections** (§19): desktop shows items in order, reorders (Alt+↑/↓), removes, adds by
      search and from the object menu (`pkmcore/editor/collection`, `CollectionView.qml`).
      Missing: multi-select add, add from capture, mobile, a per-key merge for `items` (today
      last writer wins on the whole list).
- [ ] Date picker for `@` (any day and time from a calendar) on desktop. The `@` date words of
      §4.5 run on all three clients with the same cases copied into each test; missing: one
      shared fixture for them.
- [ ] Short date pills (product §4.5): `13:45` for a time today, `05/12` for a day this year,
      `05/12/27` for another year, `05/12 13:45` for a time on another day; full date on hover /
      long press. Display only (the run keeps its ISO value). Contract in `spec/text.md`, fixture
      `spec/fixtures/date_label/short.json`; web done. Missing: desktop and mobile.
- [ ] Day timeline: captures, shares and edits with their time (§5).
- [ ] Editable daily template; time zone and "day starts at" setting with a shared fixture (§20).
- [ ] Base types **File** and **Table** (§4.1).
- [ ] Layout per type (§14). Saved views per type (sets with `type_view_of`, tabs on the type
      page, rename / delete, last view remembered per device): desktop done, mobile missing.
- [ ] Onboarding tutorial as real, deletable objects plus a guided tour, es/en (§21.1): mobile
      done, web and desktop missing. Design: [docs/tutorial.md](docs/tutorial.md).
- [ ] Create types and properties from the mobile UI (desktop already can).

## Object model

- [x] Mobile reads the standard types' properties from `spec/fixtures/types/standard.json`
      (copied into the APK by Gradle), checked by `StandardTypesConformanceTest`.
- [ ] Type templates (§4.3): desktop marks an object as a template (menu), lists them in a
      "Templates" tab of the type, offers "Start from" on empty objects and "Apply a template…"
      (`pkmcore` `applyTemplate`). Missing: mobile, the daily template. Editable icon per object.
- [ ] Change an object's type: contract `spec/schema.md` + fixture, done in Go and desktop; mobile
      still missing.
- [ ] Rename / reorder / change the kind of a property with preview (§16.2, extend
      `spec/schema.md`). Do not delete objects that have backlinks: show them first.
- [ ] Block references (§14): `block_id` on mention runs is in `spec/text.md` and round-trips on Go,
      C++ and Kotlin; desktop counts them (`blockReferenceCounts`). UI (copy reference, counter,
      jump to block) missing on both apps.
- [ ] Version history (§16.3): desktop keeps local snapshots (one per editing session, zstd, 30 days)
      and restores by object or block (`pkmcore/editor/history`, `workspace_history.cpp`); desktop UI
      previews a version with changed/removed blocks and restores one block or all (`VersionPreview.qml`).
      Missing: diffs with a full snapshot every 10, syncing snapshots (needs a contract), mobile.
- [ ] Object menu "…" (Ctrl+.), "Contains" panel (objects a page mentions or embeds) and text
      statistics with dates (`pkmcore/editor/textstats`): desktop done, mobile missing.
- [ ] Kanban and calendar views for sets and collections; editable table columns.
- [ ] Duplicate objects: done on desktop (`pkmcore/editor/objectops`), mobile still missing.
- [ ] Merge objects and tags (rewrites mentions to the survivor).
- [ ] Find and replace inside an object (desktop has find only).
- [ ] Property kinds `content`, `media`, `email`, `phone` (clickable).
- [ ] Multi-select of **objects** in lists (move to collection, trash, change type).
- [ ] Block mode "Move to…" (existing object or new note, `docs/product.md` §4.4): web done;
      desktop moves one block to an existing object only, mobile missing. Web block mode still
      lacks Tab/Shift+Tab, Ctrl+Shift+↑/↓ and `/` on a selection (`docs/keyboard.md` §4.4).

## Desktop

- [ ] Two-pane split and pop-out windows (§9).
- [ ] Editable whiteboard (§10, `docs/whiteboard.md`): knowledge canvas + ink (S Pen), placed
      objects count as references. Phase 1 done: contract `spec/whiteboard.md` (one `wb:<id>`
      property per element, per-key merge), legacy `canvas_data` migration and links in Go, web,
      C++ and Kotlin. Phase 2 done: the Android board reads and writes `wb:` keys (BoardModel),
      migrates old boards on first save, pan/zoom kept per device. Phase 3 done: pen draws / finger
      moves, palm rejection, S Pen eraser end and side button erase, pressure width, Drawing block.
      Phase 4 done: web and desktop open and edit the same boards (notes, objects, frames,
      labelled arrows, pen ink) and Drawing blocks share the wb: format. Next: note → object,
      frame → collection; Jetpack Ink front-buffered rendering for lower latency.
- [x] Document-level undo/redo (desktop: Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y; Android still to do).
- [ ] Translation catalogs (`.ts`, es/en).
- [ ] Trusted node (§23): thumbnails, video posters, PDF text, compaction, integrity checks;
      mobile consumes them and keeps 90 days of originals (§17.3).

## Capture and recall

- [ ] Unlinked mentions (text that names an object without linking it, no AI): data and "link it"
      on desktop (`pkmcore/editor/unlinked`); not yet in `docs/product.md`, UI and mobile missing.
- [ ] Value view: clicking a topic, category or other select value shows the objects that carry it
      and the values they share, as a radial graph, and saves it as a query. Desktop done
      (`pkmcore/editor/optionview`, `OptionView.qml`); mobile missing.
- [ ] Global and local graph (§10): data done on desktop (`pkmcore/editor/graph`, `Workspace::graphData`); UI and mobile missing.
- [ ] Verify: pasting an image in the desktop editor creates an Image object (§8.2).
- [ ] OCR to suggest image titles; reading progress for web links and PDFs.
- [x] Browser extension that hands captures to the local desktop (§22.5); web highlights.
- [ ] CalDAV / calendar in the journal (§14).

## Ecosystem

- [ ] Markdown export; import with explicit property mapping (Obsidian, Notion, Capacities).
- [ ] Android widgets and quick-settings tiles.
- [ ] MCP server for agents; public API (block contract as tokens).
- [ ] Relay embedded in the desktop (topology D, §22.3); hardened web client (§18).
- [ ] Easy self-hosting for other people: one command or image (server + web + TLS),
      first-run wizard instead of `-print-setup`, and a migration guide to another server.

## Security

- [ ] Key rotation when a device is revoked (`key_epoch`). Design in `spec/crypto.md` §Rotation;
      use a libsodium sealed box or HPKE, no home-made crypto. Needed before anyone uses YAOP
      with other people or as a service.
- [ ] External review of the crypto composition (envelope, HKDF domains, blind ids, pairing).
- [ ] Wrap the desktop's fallback key file (no keychain) with a passphrase.
- [x] Sign-in with username + password + approval on an enrolled device (product §15.3,
      `spec/auth.md`): spec + fixture, Go reference, server `/v1/auth/…`, web, Android and
      desktop (login screen, "is it you?" with the code, phrase fallback, Settings account).
- [ ] Sign-in follow-ups: Android system notification for `login_request` while the app is in
      the background (today an in-app dialog); a scripted desktop/Android end-to-end run
      against a real server (web has one in `tests/integration_server.test.ts`). Web off
      LAN/VPN is still bound by §18.
- [ ] Serve the web client from static hosting separate from the sync server (e.g. Cloudflare
      Pages built from the repo), so a compromised server cannot ship JS that steals the key.

## UI polish

- [ ] Inline math rendered on mobile (today shown as `$latex$`).
- [ ] Accessibility: semantic labels on every new control (§21.2, still open).

## Tech debt

- [ ] Big mobile files: `BlockListEditor.kt` (3.4k lines, toolbar rows now in `EditorIslandRows.kt` /
      `MentionResultsRow.kt`; `BlockRow` and the toolbar callbacks are next), `BlockItemView.kt` (1.5k),
      `DailyScreen.kt`, `EditorDialogs.kt`, `EditorToolbar.kt`, `SpacesScreen.kt`. Split a piece
      out when a feature touches it, with a test — never in a blind refactor.
- [ ] Desktop: `editormodel.cpp` (2.2k lines) and `workspace_objects.cpp` (1.8k) can be split the
      same way `workspace.cpp` was.
- [ ] Mobile treats any list of strings as a relation; read property kinds from the type instead.
- [ ] Mobile `customPropertyDefs` only travel as passthrough.
- [ ] `summary` travels as plain text (add `summary_runs` if formatting is wanted).
- [ ] The server keeps an extra AES-GCM `master.key` for its own admin records; it could go.

## Open decisions (§12)

- Customizable dashboard: yes or no (default: no).
- Multiple spaces (default: one, with `space_id` reserved).
- Windows: web client only, or the native Qt client too.
