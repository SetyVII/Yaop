// Inline spans (`runs`) of `spec/text.md` §Spans.
//
// The model IS the wire JSON: the web client stores, merges and syncs wire objects, so a span is
// a plain JSON object with a canonical key set. `normalizeRuns` is the single entry point:
// parse → canonical spans (only active marks, artifact colors dropped) → merge adjacent runs with
// the same marks. Parsing is idempotent, so a round trip through it reproduces the canonical
// fixture bytes (`spec/fixtures/doc/`).
//
// A normalized span is one of:
//   text     {text, bold?, italic?, underline?, strike?, code?, highlight?, href?,
//             text_color?, bg_color?} — only active marks, no artifact colors
//   mention  {text: label, object_id, block_id?} — no `href`
//   tag      {text: "#name", tag_id, tag_name}
//   date     {text: iso, date: iso, has_time?}
//   math     {text: "￼", type: "math", latex?, display?}

import { asString, isJsonObject, type Json, type JsonObject } from "./wire";

/** One normalized span (`spec/text.md` §Spans). */
export type Run = JsonObject;

/** Object replacement character: the visible text of a math span (`spec/text.md`). */
export const MATH_GLYPH = "\uFFFC";

/** `spec/text.md` §Spans: a legacy mention `href` points at the object it mentions. */
const OBJECT_LINK_PREFIX = "lumen://object/";

/** Marks that, with the colors and the link, decide whether two text spans are the same span. */
const STYLE_KEYS = [
  "bold",
  "italic",
  "underline",
  "strike",
  "code",
  "highlight",
  "href",
  "text_color",
  "bg_color",
] as const;

/**
 * Pure black and white are editor leftovers: they make text invisible in one of the two themes,
 * so every platform drops them on import (`spec/text.md` §Normalization 2).
 */
const ARTIFACT_COLORS = new Set(["#000000", "#000", "black", "#ffffff", "#fff", "white"]);

/**
 * A color that survives the round trip, or `undefined` when it must be dropped. Palette names
 * (`blue`, `red`, …) and any other color pass through untouched; black and white go away in every
 * notation: `#000`, `#000000`, `black`, `#fff`, `#ffffff`, `white`, and the alpha variants
 * (`#000000ff`, `#ffffffff`).
 */
export function normalizeColor(raw: Json | undefined): string | undefined {
  const color = asString(raw).trim();
  if (color === "") return undefined;
  const lower = color.toLowerCase();
  if (ARTIFACT_COLORS.has(lower)) return undefined;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(lower);
  if (hex !== null && isBlackOrWhite(hex[1] ?? "")) return undefined;
  return color;
}

function isBlackOrWhite(digits: string): boolean {
  // #rgb / #rgba expand by doubling each digit, so 3→6 and 4→8 characters.
  const expanded =
    digits.length === 3 || digits.length === 4 ? Array.from(digits, (d) => d + d).join("") : digits;
  const rgb = expanded.slice(0, 6);
  const alpha = expanded.slice(6);
  if (alpha !== "" && alpha !== "ff") return false;
  return rgb === "000000" || rgb === "ffffff";
}

/** Stable tag id derived from a name, like the desktop `tagKey` (`spec/text.md` §Spans). */
export function tagKey(name: string): string {
  const slug = name
    .trim()
    .replace(/^#/, "")
    .trim()
    .toLowerCase()
    .replace(/ /g, "_")
    .replace(/[^\p{L}\p{N}_]/gu, "");
  return `tag_${slug}`;
}

/**
 * Canonical spans from wire runs: artifact colors dropped, only active marks kept, adjacent text
 * runs with the same marks merged (`spec/text.md` §Normalization 2, 3 and 4). Atomic spans keep
 * their order and are never merged.
 */
export function normalizeRuns(raw: readonly Json[]): Run[] {
  const out: Run[] = [];
  for (const item of raw) {
    if (!isJsonObject(item)) continue;
    const run = parseRun(item);
    if (run === undefined) continue;
    if (!isPlainText(run)) {
      out.push(run);
      continue;
    }
    if (asString(run.text) === "") continue;
    const prev = out[out.length - 1];
    if (prev !== undefined && isPlainText(prev) && sameStyle(prev, run)) {
      prev.text = asString(prev.text) + asString(run.text);
      continue;
    }
    out.push(run);
  }
  return out;
}

function parseRun(raw: JsonObject): Run | undefined {
  if (asString(raw.type) === "math") {
    const run: Run = { text: MATH_GLYPH, type: "math" };
    const latex = asString(raw.latex);
    if (latex !== "") run.latex = latex;
    if (raw.display === true) run.display = true;
    return run;
  }

  // Atomic order mirrors the desktop and mobile parsers: mention, then tag, then date.
  const objectId = asString(raw.object_id);
  const href = asString(raw.href);
  const target =
    objectId !== ""
      ? objectId
      : href.startsWith(OBJECT_LINK_PREFIX)
        ? href.slice(OBJECT_LINK_PREFIX.length) || asString(raw.text)
        : "";
  if (target !== "") {
    const run: Run = { text: asString(raw.text) || target, object_id: target };
    const blockId = asString(raw.block_id);
    if (blockId !== "") run.block_id = blockId;
    return run;
  }

  const tagId = asString(raw.tag_id);
  const declaredName = asString(raw.tag_name).replace(/^#/, "");
  if (tagId !== "" || declaredName !== "") {
    const name = declaredName !== "" ? declaredName : asString(raw.text).replace(/^#/, "");
    return { text: `#${name}`, tag_id: tagId !== "" ? tagId : tagKey(name), tag_name: name };
  }

  const date = asString(raw.date);
  if (date !== "") {
    const run: Run = { text: date, date };
    if (raw.has_time === true) run.has_time = true;
    return run;
  }

  const run: Run = { text: asString(raw.text) };
  for (const key of ["bold", "italic", "underline", "strike", "code", "highlight"] as const) {
    if (raw[key] === true) run[key] = true;
  }
  if (href !== "") run.href = href;
  const textColor = normalizeColor(raw.text_color);
  if (textColor !== undefined) run.text_color = textColor;
  const bgColor = normalizeColor(raw.bg_color);
  if (bgColor !== undefined) run.bg_color = bgColor;
  return run;
}

function isPlainText(run: Run): boolean {
  return (
    run.object_id === undefined &&
    run.tag_id === undefined &&
    run.tag_name === undefined &&
    run.date === undefined &&
    run.type !== "math"
  );
}

function sameStyle(a: Run, b: Run): boolean {
  return STYLE_KEYS.every((key) => a[key] === b[key]);
}

/**
 * The plain-text shadow of normalized runs, identical on every platform (`spec/text.md`
 * §Normalization 1): a mention as `@label`, a tag as `#name`, a date as its iso date (no `@`) and
 * a formula as `￼`.
 */
export function runsToText(runs: readonly Run[]): string {
  let out = "";
  for (const run of runs) {
    const date = asString(run.date);
    if (date !== "") {
      out += date;
      continue;
    }
    if (run.tag_id !== undefined || run.tag_name !== undefined) {
      const name = asString(run.tag_name).replace(/^#/, "");
      out += name === "" ? "#tag" : `#${name}`;
      continue;
    }
    const objectId = asString(run.object_id);
    if (objectId !== "") {
      const label = asString(run.text).replace(/^@/, "").trim();
      out += `@${label === "" ? "mention" : label}`;
      continue;
    }
    out += asString(run.text);
  }
  return out;
}
