# Object contract — `yaop-doc/1`

Everything essential about an object travels between platforms without loss: the title (with
formatting and mentions), the type, all properties, its appearance and its references. Editor
content is defined in `spec/text.md`, and merging between devices in `spec/merge.md`.

Tests: `spec/fixtures/object/` (full object round trip) and `spec/fixtures/links/`. They pass in
Go, Kotlin and C++ (`tools/check.sh`).

**`schema_version`**: optional integer at the object root. `1` = this contract (`yaop-doc/1` +
`block_anchor`, `spec/merge.md`). Rules:

- Every client writes it on every object it saves.
- A client must **explicitly reject** (not "best effort") an object whose `schema_version` is
  higher than the one it knows: silent corruption is forbidden (product §16.4).
- The merge takes the **maximum** (associative and commutative, `spec/merge.md` §Merge 6).
- Bump it only for a real wire break; compatible additions do not touch it.

## Fields

| Field | Rule |
|---|---|
| `title` | plain text, derived from `title_runs` with the same rule as a block's `text` |
| `title_runs` | runs of the title (bold, mentions, …). **Only emitted when the title has more than plain text.** If a client that does not edit rich titles changes the plain title, it drops the old runs. The merge treats `title` and `title_runs` as one field (`field_hlc.title`). |
| `type_id` | canonical type |
| `schema_version` | see above |
| `properties` | see below |
| `trashed_at` | ISO-8601 UTC time the object went to the trash; **absent** = alive. It is the object's tombstone (there is no delete action). Restoring = removing the field. Merged by stamp (`field_hlc.trashed_at`, `spec/merge.md`), so a later restore beats an earlier trash and vice versa. Retention (product §3.4): each client deletes the object **locally** when `trashed_at + 30 days <= now` and its tombstone has already travelled (`sync_status = synced`, no queued op); it emits no op. When a remote state merges into an expired result, it is not stored (and the local copy is deleted if it has no pending changes). Empty or unreadable dates never expire. |
| `links` | **derived** from content; never edited by hand nor unioned between devices |
| `property_links` | targets of properties (relations, tags, dates) still present in `properties` |
| `id` | stable object id (`daily-YYYY-MM-DD`, `tag_<key>`, `media_<asset>` or a random id) |
| `created_at`, `updated_at` | ISO-8601 UTC. `created_at` merges to the smallest; `updated_at` is presentation (`spec/merge.md` §6) |
| `hlc`, `field_hlc`, `block_hlc`, `deleted_blocks`, `block_anchor` | merge metadata (`spec/merge.md`) |

**Local state never travels**: `revision`, `sync_status`, `sync_error` and `incarnation` describe
one device's copy (its save counter, its push state, its last push error). Writers never put them
in the wire JSON; a reader that finds them in an older op ignores them and keeps its own values.
So a push error on one device never shows up on another.

The fields above are the whole object root: data a platform adds goes in `properties`, where
every client keeps it as passthrough. A root field outside this table is not guaranteed to
survive another client's save.

`content` (markdown per object) **is not part of the contract**: search is local and built from
the blocks. If it arrives, it is kept as passthrough and nothing else.

## Properties

- **Special keys** with their own mapping in each client:
  - `icon`: `{emoji?, icon_name?, color_hex?}`;
  - `cover`: `{asset_id, crop_offset_y?, fit?}`;
  - `aliases`: `[string]`;
  - `summary`: string;
  - `pinned` and `is_template`: `true` or absent;
  - `blocks`: see `spec/text.md`.
- **Passthrough**: any value a client does not model, or has not changed, is sent back
  **exactly** as it arrived. Only what the user edited on that device is re-encoded. So a date
  with an end (`{start,end}`), a nested custom field or a new property from another platform
  is never lost.
- **Object tags**: `properties.tags` = `[name]`. The tag object's key is `tagKey(name)`.

## Tag colours

A tag object's colour travels as `icon.color_hex` (`#RRGGBB`), one of the canonical values of the
10 palette names (`spec/fixtures/types/standard.json` `palette`):

| name | hex | | name | hex |
|---|---|---|---|---|
| blue | `#1D4ED8` | | orange | `#C2410C` |
| purple | `#6D28D9` | | teal | `#0F766E` |
| red | `#B91C1C` | | pink | `#BE185D` |
| green | `#15803D` | | ice | `#0E7490` |
| yellow | `#A16207` | | gray | `#57534E` |

Writing: a client picks a palette **name** and stores its canonical hex. Reading: every client
turns the stored value into a name and draws it with its own theme (light and dark differ), so
the same tag looks the same family of colour everywhere:

1. a palette name (any case) is that name (older web objects kept it in `properties.color`);
2. anything that is not `#RRGGBB` has no colour (step 4);
3. a hex is converted to HSL: saturation < 0.18, lightness > 0.97 or < 0.05 is `gray`; otherwise
   the name whose canonical hue is nearest on the circle (ties: palette order), gray excluded;
4. no colour: `palette[(sum of the UTF-8 bytes of tagKey(name)) mod 9]` (gray never by default).

Fixture: `fixtures/tags/colors.json`.

## Vault settings and the journal day (product §20)

Preferences shared by every device of a vault live in one hidden object, synced and encrypted like
any other: `id` `yaop-vault-settings`, `type_id` `settings`, `properties.is_template: true`.
Clients never list, search, count or link it, and never trash it.

| Key | Wire value |
|---|---|
| `day_starts_at` | hour 0–6 when a new journal day starts. A number is truncated and clamped to 0–6; anything else (absent, text) is 0 |

**Journal date** of an instant: the local calendar date of `local time − day_starts_at hours`. So
with `4`, 01:30 on the 3rd belongs to the 2nd and 04:00 to the 3rd. Every place that means "today"
for the journal (the daily note, quick capture, habits, "today" in calendars) uses it.

Fixture: `fixtures/journal/day_start.json`.

## Habits (`type_id: "habit"`, product §24)

Plain properties; **there are no computed fields** (streak, rate and calendar are computed when
displayed).

| Key | Wire value |
|---|---|
| `habit_kind` | `"check"` \| `"count"` \| `"time"` (default `check`) |
| `habit_goal` | number, goal per period (default 1) |
| `habit_unit` | free text |
| `habit_freq` | `"daily"` \| `"weekdays"` \| `"per_week"` \| `"per_month"` (default `daily`) |
| `habit_days` | `["mon",…,"sun"]` (only with `weekdays`) |
| `habit_times` | number N (with `per_week` / `per_month`, default 3) |
| `habit_slot` | `"morning"` \| `"afternoon"` \| `"evening"` \| `"any"` |
| `habit_start` | date `YYYY-MM-DD` of the first day that counts |
| `habit_state` | `"active"` \| `"paused"` \| `"archived"` |
| `d:YYYY-MM-DD` | **one day's record** (local date, product §20): `true` = done, number ≥ 0 = amount or minutes, `"skip"` = rest day (does not break the streak nor count in the rate). Missing key = not done; unchecking = removing the key |

Each record is a separate key, so the per-key merge (`p:<key>`, `spec/merge.md`) never clashes
between different days, and the same day is resolved by HLC. Records are not stored in the
journal. Fixtures: `fixtures/object/habit.json`, `fixtures/merge/props_habit_days.json`.
Due, streak, best streak, 30-day rate and total: `spec/habits.md` (`fixtures/habits/`).

## `tagKey(name)`

`"tag_"` + the name without a leading `#`, trimmed, lowercase, spaces turned into `_`, keeping
only letters, digits and `_` (Unicode). E.g. `"My Topic"` → `tag_my_topic`,
`"C++ / Rust!"` → `tag_c__rust`.

## `links` (references coming from content)

Ordered set without duplicates, without the object's own id, of:
- each run of `title_runs` and of the blocks (including group `children`):
  - a mention adds its `object_id`;
  - a tag adds its `tag_id`, or `tagKey(tag_name)` if missing;
  - a date adds `daily-<yyyy-mm-dd>`;
- `embed.object_id` and `bookmark.object_id`;
- `image`, `audio` and `pdf` add `media_<asset_id>`.
- on a whiteboard, the `object_id` of each `wb:` `object` element and the runs of its `note` and
  `text` elements (`spec/whiteboard.md`).

## `property_links`

Every client writes them on save from `properties` alone, with the same rule (no type
definitions, no look-up of which objects exist), so they never depend on the device:

- `blocks`, `aliases`, `summary`, `icon`, `cover`, `pinned` and `is_template` add nothing;
- `tags`: each non-blank name adds `tagKey(name)` (a value already starting with `tag_` is kept);
- any other key holding a **list**: each non-empty string adds `daily-<first 10 chars>` when it
  starts with `YYYY-MM-DD`, otherwise the string itself (a relation id);
- any other key holding a **string**: it adds `daily-<first 10 chars>` when it starts with
  `YYYY-MM-DD`, otherwise nothing;
- objects, numbers and booleans add nothing;
- the object's own id is left out; the result is sorted (code points) without duplicates.

Fixture: `fixtures/property_links/derive.json`.

The merge and the server keep only the ids still present in `properties`, comparing by value,
by `tagKey(value)` and by `daily-<value>`.

Known limitation: without the type's schema, mobile treats any list of strings as a relation.
