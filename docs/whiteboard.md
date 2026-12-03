# Whiteboards — design proposal (product §10)

Status: **proposal**, to be confirmed before it becomes `spec/whiteboard.md` and code.

## What exists today

- Android: an editable prototype (`ui/whiteboard/*`, `core/model/whiteboard/*`) with object cards,
  stickies, text, connectors, sections and pressure strokes, saved in a `canvas` block's
  `canvas_data` (`{nodes[{content:{type:object_card|sticky|text}}], connectors, sections, strokes}`).
- Web: `editor/WhiteboardCanvas.tsx` with another shape (`{nodes[{kind:note|object|frame}], edges}`).
- Desktop: `WhiteboardPage.qml` draws fixed sample nodes; nothing is saved.
- No contract: a board drawn on one device does not open the same on another. Because the whole
  canvas sits in one block field, two devices editing the same board lose one side's work.

## Two uses, one board

1. **Knowledge canvas.** Place objects (Mechanics, Electronics), write notes beside them ("their
   fusion is electromechanics"), connect them with labelled arrows, group them in frames, and let
   new knowledge grow out of it.
2. **Ink.** Sketches, quick notes, maths and equations, written with the S Pen or a finger.

Both live on the same board; there is no mode switch:

- **The pen draws, the finger moves.** A stylus (`TOOL_TYPE_STYLUS`) always inks; fingers pan,
  zoom and select. Palm touches while the pen is near are ignored. The S Pen side button (or its
  eraser end, `TOOL_TYPE_ERASER`) erases. Without a stylus, a "Draw" toggle lets the finger ink.
- Ink can sit anywhere: around cards, inside frames, on a blank area used as a sketch sheet.

## Making knowledge grow out of the board

- **Place an object:** drag from search, or type `@` on the board. Each placed object counts as a
  reference of the board (graph, backlinks, "referenced today"), as product §10 says.
- **Relate two cards:** select both → "Relate" draws an arrow and opens its label
  ("is part of", "fuses into"). The arrow stays internal to the board (presentation).
- **A note becomes an object:** a board note → "Turn into note" creates a real Note with the same
  text, mentioning the cards it is connected to, and replaces the sticky with that object's card.
  So "electromechanics" becomes an object linked to Mechanics and Electronics, and shows in their
  backlinks and in the graph.
- **A frame becomes a collection:** "Save as collection" keeps the frame's objects in order.
- **Ink stays ink:** it is never sent anywhere. Handwriting-to-text / maths-to-LaTeX would be a later,
  on-device option (ROADMAP), never a cloud service.

## Quick sketches inside notes

A **Drawing** block in any note (`/drawing`) opens the same ink surface at the block's size: for an
equation or a diagram in the middle of a text. It keeps its data in the block (`canvas_data`),
which is fine for one person's quick sketch.

## Data contract (to become `spec/whiteboard.md`)

The board is an object of type `whiteboard`. **Each element is its own property key**, so the
existing per-key merge (`p:<key>`, `spec/merge.md`, the same trick as habit days `d:YYYY-MM-DD`)
merges two devices without losing anything: edits to different elements never clash, the same
element is resolved by HLC, deleting = removing the key.

| Key | Value |
|---|---|
| `wb:<id>` | one element (below) |

```json
{ "kind": "object", "x": 120, "y": 80, "w": 240, "h": 150, "z": 3, "object_id": "obj_…", "view": "card" }
{ "kind": "note",   "x": 400, "y": 80, "w": 190, "h": 190, "z": 4, "runs": [ … ], "color": "yellow" }
{ "kind": "text",   "x": 120, "y": 20, "w": 300, "h": 40,  "z": 1, "runs": [ … ], "size": 24 }
{ "kind": "frame",  "x": 100, "y": 0,  "w": 700, "h": 420, "z": 0, "title": "Electromechanics", "color": "gray" }
{ "kind": "edge",   "from": "<id>", "to": "<id>", "label": "fuses into", "style": "solid", "directed": true }
{ "kind": "ink",    "x": 0, "y": 0, "z": 5, "tool": "pen", "color": "blue", "width": 2.5,
  "points": [x0, y0, p0, x1, y1, p1, …] }
```

- Coordinates are board units; `points` are relative to `x, y` and rounded to 0.1; pressure 0–1.
  One `ink` element is one stroke (a gesture), so erasing a stroke removes one key.
- Colours are palette names (`spec/text.md`), drawn by each theme.
- Rich text in notes uses the run format of `spec/text.md` (mentions and tags included).
- `object` elements add their `object_id` to the board's `links` (references).
- The viewport (pan, zoom) is local to each device and never synced.
- Old `canvas_data` (Android and web shapes) is read once and written back as `wb:` keys.

## Platforms

- **Android:** Jetpack Ink (`androidx.ink`, stable 1.0) for low-latency pen strokes, pressure-aware
  brushes and the stroke eraser; Compose for cards, notes and arrows.
- **Web:** Pointer Events (`pointerType === "pen"`, `pressure`) on a canvas layer.
- **Desktop:** Qt Quick `PointerHandler`/tablet events for pen and pressure.

## Phases

1. Contract + fixture (`spec/whiteboard.md`, `fixtures/whiteboard/`), read/write in Go, Kotlin,
   C++ and web; migrate the old `canvas_data`.
2. Android knowledge canvas on the new data: place, move, relate, notes, frames.
3. Android ink with Jetpack Ink (pen draws / finger moves, S Pen button erases), Drawing block.
4. Web and desktop open and edit the same boards (cards, notes, arrows, ink).
5. Knowledge actions: note → object, frame → collection.
