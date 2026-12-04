# Whiteboard contract — `yaop-whiteboard/1`

Product: `docs/product.md` §10 and `docs/whiteboard.md`. A whiteboard is an object of type
`whiteboard`. Fixtures: `fixtures/whiteboard/board.json`, `fixtures/links/derive_whiteboard.json`.

## Elements are property keys

Each element of the board is one property, `wb:<id>`, whose value is a JSON object with a string
`kind`. Being separate keys, they merge one by one with the per-key rule of `spec/merge.md`
(`p:<key>`): two devices editing different elements never clash, the same element is resolved by
HLC, and deleting an element is removing its key. The board keeps no list of its elements.

| `kind` | Fields |
|---|---|
| `object` | `x, y, w, h, z`, `object_id`, `view`: `card` \| `compact` |
| `note` | `x, y, w, h, z`, `runs` (run format of `spec/text.md`), `color` |
| `text` | `x, y, w, h, z`, `runs`, `size` (points), `color` |
| `frame` | `x, y, w, h, z`, `title`, `color` |
| `edge` | `from`, `to` (element ids), `label`, `style`: `solid` \| `dashed`, `directed`, `color` |
| `ink` | `x, y, z`, `tool`: `pen` \| `highlighter`, `color`, `width`, `points` |

- Coordinates are board units, rounded to 0.1 (`floor(v × 10 + 0.5) / 10`).
- `ink.points` is a flat list `[x0, y0, p0, x1, y1, p1, …]` relative to the element's `x, y`
  (the smallest point), with pressure `p` in 0–1; one element is one stroke.
- Colours are palette names (`fixtures/types/standard.json`), read like tag colours
  (`spec/object.md` §Tag colours) so each theme draws its shade.
- **Order on screen**: every element except edges by `z`, then id; edges after them. An edge
  whose ends are missing is not drawn but stays in the data.
- **Unknown kinds and fields** are kept and sent back as they arrived. A `wb:` value that is not an
  object with a string `kind` is not an element (and is kept too).
- The viewport (pan, zoom) is local to each device and never synced.

## Drawing blocks

A `canvas` block (the **Drawing** block of a note) holds the same elements in its `canvas_data`:
an object whose `wb:<id>` keys follow the table above. The whole block merges as one value (one
person's quick sketch). An older `canvas_data` in one of the shapes below is read the same way.

## Links

A board's `links` (`spec/object.md`) also add the `object_id` of each `object` element and the
mentions, tags and dates in the `runs` of `note` and `text` elements. Edges and ink add nothing.

## Old boards

Before this contract the board lived in a `canvas` block's `canvas_data`, in two shapes. A client
that opens such a board writes its elements as `wb:` keys once (`fixtures/whiteboard/board.json`
`legacy`), in this order and with `z` counting from 0:

- **Android** (`{sections, nodes, strokes, connectors}`): sections → `frame`; nodes in order
  (`object_card` → `object`, `COMPACT` → `compact`; `sticky` → `note`, default yellow; `text` →
  `text` with `size` = `fontSize`); strokes with points → `ink` (`isHighlighter` → `highlighter`);
  connectors → `edge` (no `z`; `DASHED` → `dashed`). Hex colours become names by the tag colour
  rule; missing colours are gray.
- **Web** (`{nodes, edges}`): nodes in order (`object` with `objectId`, `frame` with its `text` as
  title, otherwise `note`); colours `amber, blue, green, purple, rose` → `yellow, blue, green,
  purple, pink`, other notes yellow, other frames gray; edges → solid directed gray `edge`.
- Text becomes one plain run (`[]` when empty).
