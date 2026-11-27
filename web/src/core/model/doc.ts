// Block codec of `yaop-doc/1` (`spec/text.md`).
//
// `normalizeBlocks` is the only entry point of a document: it flattens nested groups, derives the
// `text` shadow from the runs, drops editor artifacts and re-emits the canonical wire blocks. It
// is idempotent, so every fixture in `spec/fixtures/doc/` round trips byte for byte.
//
// Pure: no DOM, no React, no storage.

import {
  asNumber,
  asString,
  isJsonObject,
  normalizeJson,
  type Json,
  type JsonObject,
} from "./wire";
import { MATH_GLYPH, normalizeRuns, runsToText, type Run } from "./spans";

/** A table cell (`spec/text.md`: `rows` is `[[{text}]]`). */
export type TableCell = JsonObject;

/**
 * One canonical wire block (`spec/text.md` §Block). Every block has `id`, `type`, `text` and
 * `runs`; indent, color, group membership and the per-type fields appear only when the contract
 * emits them for that type.
 */
export type Block = JsonObject;

/** Block types of the contract (`spec/text.md` §Block). Anything else imports as a paragraph. */
const BLOCK_TYPES = new Set([
  "paragraph",
  "heading",
  "bullet_list",
  "numbered_list",
  "alphabetic_list",
  "roman_list",
  "todo",
  "toggle",
  "quote",
  "callout",
  "code",
  "math",
  "divider",
  "table",
  "embed",
  "image",
  "audio",
  "pdf",
  "bookmark",
  "canvas",
  "group",
]);

/**
 * Every block key this codec understands; anything else travels untouched (`spec/text.md`
 * §Unknown fields).
 */
const KNOWN_BLOCK_KEYS = new Set([
  "id",
  "type",
  "indent",
  "block_color",
  "group_id",
  "text",
  "runs",
  "children",
  "level",
  "number",
  "checked",
  "expanded",
  "callout_type",
  "emoji",
  "language",
  "latex",
  "display",
  "align",
  "rows",
  "object_id",
  "view_mode",
  "asset_id",
  "width_percent",
  "duration_seconds",
  "page_count",
  "last_read_page",
  "file_name",
  "url",
  "title",
  "description",
  "domain",
  "thumbnail_url",
  "favicon_url",
  "canvas_data",
]);

/** Blocks a deeper block can never belong to: their `indent` is dropped on import. */
const INDENTLESS_TYPES = new Set([
  "code",
  "math",
  "divider",
  "table",
  "embed",
  "image",
  "audio",
  "pdf",
  "bookmark",
]);

/** Legacy markers a `text` shadow may carry when there are no runs (`spec/text.md` §Block). */
const TEXT_MARKERS = ["\u25CB ", "\u2714 ", "\u25B6 ", "\u25BC "];

const CALLOUT_TYPES = new Set(["NOTE", "INFO", "IDEA", "WARNING"]);
const DEFAULT_EMOJI = "\u{1F4A1}";
const DEFAULT_LANGUAGE = "kotlin";
const DEFAULT_PDF_NAME = "document.pdf";
const CANVAS_TEXT = "Whiteboard Canvas";

/**
 * Canonical wire blocks (`spec/text.md`).
 *
 * - a nested `{type:"group", children:[…]}` is flattened into members carrying `group_id`;
 * - `indent` is 1-based and omitted at level 0;
 * - `text` is re-derived from `runs`, never trusted from the input;
 * - unknown block fields are kept as-is (looked up by `id` in `received`), so a field one
 *   platform does not understand survives an edit on another.
 *
 * `received` is the last set of raw blocks pulled from the server; pass it when normalizing an
 * edited draft so its unknown fields come back. It defaults to `raw`.
 */
export function normalizeBlocks(
  raw: readonly Json[] | undefined,
  received?: readonly Json[],
): Block[] {
  const known = indexBlocks(received ?? raw ?? []);
  const out: Block[] = [];
  flatten(raw ?? [], undefined, known, out);
  return out;
}

/** A new empty block of `type`, in canonical shape; unknown types become a paragraph. */
export function emptyBlock(type: string): Block {
  return normalizeBlock({ id: newBlockId(), type }, undefined, new Map<string, JsonObject>());
}

/**
 * The `text` shadow derived from runs (`spec/text.md` §Normalization 1): the runs concatenated,
 * with a mention as `@label`, a tag as `#name`, a date as its iso date and a formula as `￼`.
 *
 * Blocks whose shadow is a constant are handled here too (math and divider are `￼`, a table is
 * empty, a canvas is its label); `code`, `embed`, `bookmark` and `pdf` keep their shadow in a
 * field of their own, which the editor owns.
 */
export function blockTextFromRuns(type: string, runs: readonly Run[]): string {
  switch (type) {
    case "math":
    case "divider":
      return MATH_GLYPH;
    case "table":
      return "";
    case "canvas":
      return CANVAS_TEXT;
    default:
      return runsToText(runs);
  }
}

// ---------------------------------------------------------------------------
// Flattening
// ---------------------------------------------------------------------------

function flatten(
  items: readonly Json[],
  forcedGroupId: string | undefined,
  known: Map<string, JsonObject>,
  out: Block[],
): void {
  for (const item of items) {
    if (!isJsonObject(item)) continue;
    if (asString(item.type) === "group") {
      const groupId = asString(item.id) || newBlockId();
      const children = Array.isArray(item.children) ? item.children : [];
      if (children.length > 0) {
        flatten(children, groupId, known, out);
        continue;
      }
      // A bare group renders as a paragraph of that group (desktop and mobile parity).
      out.push(normalizeBlock(item, groupId, known, "paragraph"));
      continue;
    }
    const groupId =
      forcedGroupId !== undefined ? forcedGroupId : asString(item.group_id) || undefined;
    out.push(normalizeBlock(item, groupId, known));
  }
}

/** `id` → raw block, including the children of nested groups (for unknown-field passthrough). */
function indexBlocks(items: readonly Json[]): Map<string, JsonObject> {
  const index = new Map<string, JsonObject>();
  const walk = (list: readonly Json[]): void => {
    for (const item of list) {
      if (!isJsonObject(item)) continue;
      const id = asString(item.id);
      if (id !== "") index.set(id, item);
      if (Array.isArray(item.children)) walk(item.children);
    }
  };
  walk(items);
  return index;
}

// ---------------------------------------------------------------------------
// One block
// ---------------------------------------------------------------------------

function normalizeBlock(
  raw: JsonObject,
  groupId: string | undefined,
  known: Map<string, JsonObject>,
  forcedType?: string,
): Block {
  const id = asString(raw.id) || newBlockId();
  const declared = forcedType ?? (asString(raw.type) || "paragraph");
  // A bare group (the one with children never gets here) or an unknown type renders as a paragraph.
  const type = declared !== "group" && BLOCK_TYPES.has(declared) ? declared : "paragraph";

  const block: JsonObject = { id };
  const level = indentLevelOf(raw, type);
  if (level > 0) block.indent = level + 1;
  const blockColor = asString(raw.block_color).trim();
  if (blockColor !== "") block.block_color = blockColor;
  block.type = type;

  Object.assign(block, bodyOf(raw, type, id));
  if (groupId !== undefined && groupId !== "") block.group_id = groupId;
  passthroughUnknown(block, raw, known);
  return block;
}

/** The type-specific half of a block, exactly the keys the contract emits for it. */
function bodyOf(raw: JsonObject, type: string, id: string): JsonObject {
  switch (type) {
    case "heading":
      return { level: clamp(Math.trunc(asNumber(raw.level) ?? 1), 1, 4), ...textBody(type, raw) };
    case "numbered_list":
    case "alphabetic_list":
    case "roman_list":
      return { number: Math.trunc(asNumber(raw.number) ?? 1), ...textBody(type, raw) };
    case "todo": {
      const runs = runsOf(raw);
      return {
        checked: asBool(raw.checked) ?? asString(raw.text).startsWith("\u2714"),
        text: blockTextFromRuns(type, runs),
        runs,
      };
    }
    case "toggle": {
      const runs = runsOf(raw);
      return {
        expanded: asBool(raw.expanded) ?? !asString(raw.text).startsWith("\u25B6"),
        text: blockTextFromRuns(type, runs),
        runs,
      };
    }
    case "callout": {
      const runs = runsOf(raw);
      const calloutType = asString(raw.callout_type);
      return {
        callout_type: CALLOUT_TYPES.has(calloutType) ? calloutType : "NOTE",
        emoji: asString(raw.emoji) || DEFAULT_EMOJI,
        text: blockTextFromRuns(type, runs),
        runs,
      };
    }
    case "code": {
      const code = codeTextOf(raw);
      return {
        language: asString(raw.language) || DEFAULT_LANGUAGE,
        text: code,
        runs: [{ text: code }],
      };
    }
    case "math": {
      const latex = latexOf(raw);
      return {
        text: MATH_GLYPH,
        runs: [{ text: MATH_GLYPH, type: "math", latex, display: true }],
      };
    }
    case "divider":
      return { text: MATH_GLYPH, runs: [] };
    case "table": {
      const body: JsonObject = { text: "", runs: [] };
      const align = alignOf(raw);
      if (align.length > 0) body.align = align;
      body.rows = rowsOf(raw);
      return body;
    }
    case "embed": {
      const objectId = asString(raw.object_id) || asString(raw.text);
      return {
        object_id: objectId,
        view_mode: asString(raw.view_mode) || "card",
        text: objectId,
        runs: [],
      };
    }
    case "image": {
      const runs = runsOf(raw);
      return {
        asset_id: asString(raw.asset_id),
        width_percent: widthPercentOf(raw),
        text: blockTextFromRuns(type, runs),
        runs,
      };
    }
    case "audio": {
      const runs = runsOf(raw);
      return {
        asset_id: asString(raw.asset_id),
        duration_seconds: Math.trunc(asNumber(raw.duration_seconds) ?? 0),
        text: blockTextFromRuns(type, runs),
        runs,
      };
    }
    case "pdf": {
      const fileName = asString(raw.file_name) || DEFAULT_PDF_NAME;
      return {
        asset_id: asString(raw.asset_id),
        page_count: Math.max(1, Math.trunc(asNumber(raw.page_count) ?? 1)),
        last_read_page: Math.max(1, Math.trunc(asNumber(raw.last_read_page) ?? 1)),
        file_name: fileName,
        text: fileName,
        runs: [],
      };
    }
    case "bookmark": {
      const title = asString(raw.title);
      const body: JsonObject = {
        url: asString(raw.url),
        title,
        description: asString(raw.description),
        domain: asString(raw.domain),
      };
      for (const key of ["thumbnail_url", "favicon_url", "object_id"] as const) {
        const value = asString(raw[key]);
        if (value !== "") body[key] = value;
      }
      body.text = title || asString(raw.url);
      body.runs = [];
      return body;
    }
    case "canvas":
      return {
        canvas_data: isJsonObject(raw.canvas_data)
          ? (normalizeJson(raw.canvas_data) as JsonObject)
          : { id },
        text: CANVAS_TEXT,
        runs: [],
      };
    default:
      return textBody(type, raw);
  }
}

function textBody(type: string, raw: JsonObject): JsonObject {
  const runs = runsOf(raw);
  return { text: blockTextFromRuns(type, runs), runs };
}

/**
 * Normalized runs of a block. When the block carries no runs, the `text` shadow is used as a
 * single plain run with its legacy marker removed (`○ `, `✔ `, `▶ `, `▼ `).
 */
function runsOf(raw: JsonObject): Run[] {
  const rawRuns = Array.isArray(raw.runs) ? raw.runs : [];
  if (rawRuns.length > 0) return normalizeRuns(rawRuns);
  const plain = stripMarker(asString(raw.text));
  return plain === "" ? [] : [{ text: plain }];
}

function stripMarker(text: string): string {
  for (const marker of TEXT_MARKERS) {
    if (text.startsWith(marker)) return text.slice(marker.length);
  }
  return text;
}

/** The first run object of a block, the one that carries its atomic payload. */
function firstRun(raw: JsonObject): JsonObject | undefined {
  const runs = Array.isArray(raw.runs) ? raw.runs : [];
  for (const run of runs) if (isJsonObject(run)) return run;
  return undefined;
}

function codeTextOf(raw: JsonObject): string {
  const text = typeof raw.text === "string" ? raw.text : asString(firstRun(raw)?.text);
  // A line separator is a line break in code (`spec/text.md`: `\u2028` normalizes to `\n`).
  return text.replaceAll("\u2028", "\n");
}

function latexOf(raw: JsonObject): string {
  const latex = asString(firstRun(raw)?.latex);
  if (latex !== "") return latex;
  return asString(raw.text).replaceAll(MATH_GLYPH, "");
}

function rowsOf(raw: JsonObject): TableCell[][] {
  const declared = Array.isArray(raw.rows) ? raw.rows : [];
  if (declared.length === 0) return emptyRows();
  return declared.map((row) => (Array.isArray(row) ? row.map(cellOf) : emptyRow()));
}

function cellOf(cell: Json): TableCell {
  const value = isJsonObject(cell) ? cell.text : cell;
  if (typeof value === "string") return { text: value };
  if (typeof value === "number") return { text: String(value) };
  return { text: "" };
}

/** A table without rows starts as the empty 3×2 grid the editor creates (desktop parity). */
function emptyRows(): TableCell[][] {
  return [emptyRow(), emptyRow(), emptyRow()];
}

function emptyRow(): TableCell[] {
  return [{ text: "" }, { text: "" }];
}

function alignOf(raw: JsonObject): string[] {
  const declared = Array.isArray(raw.align) ? raw.align : [];
  const align: string[] = [];
  for (const value of declared) if (typeof value === "string") align.push(value);
  return align;
}

/** Width is a fraction in [0.25, 1] rounded to 4 decimals, so a `Float` never fakes an edit. */
function widthPercentOf(raw: JsonObject): number {
  const declared = asNumber(raw.width_percent) ?? 1;
  return Math.round(clamp(declared, 0.25, 1) * 10000) / 10000;
}

function indentLevelOf(raw: JsonObject, type: string): number {
  if (INDENTLESS_TYPES.has(type)) return 0;
  const declared = Math.trunc(asNumber(raw.indent) ?? 1);
  return clamp(declared - 1, 0, 6);
}

function asBool(value: Json | undefined): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function newBlockId(): string {
  return crypto.randomUUID();
}

/**
 * Copies the block fields this codec does not know (`spec/text.md` §Unknown fields): from the
 * matching received block by `id`, and from the incoming block itself when it still has them.
 */
function passthroughUnknown(
  block: JsonObject,
  raw: JsonObject,
  known: Map<string, JsonObject>,
): void {
  const received = known.get(asString(raw.id));
  for (const source of received !== undefined && received !== raw ? [received, raw] : [raw]) {
    for (const key of Object.keys(source)) {
      if (KNOWN_BLOCK_KEYS.has(key) || key in block) continue;
      block[key] = normalizeJson(source[key]);
    }
  }
}
