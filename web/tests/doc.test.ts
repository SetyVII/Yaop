// `yaop-doc/1` codec (`spec/text.md`) against `spec/fixtures/doc/`.
//
// Every fixture is read from disk, not copied: the canonical `blocks` are the law, so normalizing
// the raw `input` (when the fixture has one) and normalizing the canonical blocks themselves must
// both reproduce them exactly, compared as canonical JSON.

import { describe, expect, it } from "vitest";
import blockRef from "../../spec/fixtures/doc/block_ref.json";
import canvasBookmark from "../../spec/fixtures/doc/canvas_bookmark.json";
import codeMathStructure from "../../spec/fixtures/doc/code_math_structure.json";
import colorArtifacts from "../../spec/fixtures/doc/color_artifacts.json";
import group from "../../spec/fixtures/doc/group.json";
import marksAndInline from "../../spec/fixtures/doc/marks_and_inline.json";
import media from "../../spec/fixtures/doc/media.json";
import mentionAndIndent from "../../spec/fixtures/doc/mention_and_indent.json";
import nestedLists from "../../spec/fixtures/doc/nested_lists.json";
import table from "../../spec/fixtures/doc/table.json";
import todoToggle from "../../spec/fixtures/doc/todo_toggle.json";
import { blockTextFromRuns, emptyBlock, normalizeBlocks } from "../src/core/model/doc";
import { MATH_GLYPH, normalizeRuns, runsToText } from "../src/core/model/spans";
import { canonicalJson, normalizeJson, type Json } from "../src/core/model/wire";

interface DocFixture {
  readonly name?: unknown;
  readonly blocks?: unknown;
  readonly input?: unknown;
}

const FIXTURES: Record<string, DocFixture> = {
  block_ref: blockRef,
  canvas_bookmark: canvasBookmark,
  code_math_structure: codeMathStructure,
  color_artifacts: colorArtifacts,
  group,
  marks_and_inline: marksAndInline,
  media,
  mention_and_indent: mentionAndIndent,
  nested_lists: nestedLists,
  table,
  todo_toggle: todoToggle,
};

function wireBlocks(value: unknown): readonly Json[] {
  if (!Array.isArray(value)) throw new Error("fixture without a blocks array");
  return value as readonly Json[];
}

/** Deep equality after canonical JSON, with one line per differing block. */
function expectBlocks(got: readonly Json[], want: readonly Json[], label: string): void {
  const gotCanon = got.map((block) => canonicalJson(block));
  const wantCanon = want.map((block) => canonicalJson(block));
  const failures: string[] = [];
  for (let i = 0; i < Math.max(gotCanon.length, wantCanon.length); i++) {
    if (gotCanon[i] === wantCanon[i]) continue;
    failures.push(
      `${label}[${i}]\n  want ${wantCanon[i] ?? "<missing>"}\n  got  ${gotCanon[i] ?? "<missing>"}`,
    );
  }
  expect(failures).toEqual([]);
}

describe("spec/fixtures/doc", () => {
  it("covers every document fixture", () => {
    expect(Object.keys(FIXTURES).sort()).toEqual([
      "block_ref",
      "canvas_bookmark",
      "code_math_structure",
      "color_artifacts",
      "group",
      "marks_and_inline",
      "media",
      "mention_and_indent",
      "nested_lists",
      "table",
      "todo_toggle",
    ]);
  });

  for (const [name, fixture] of Object.entries(FIXTURES)) {
    it(`${name}: normalizes the raw input to the canonical blocks`, () => {
      const want = wireBlocks(fixture.blocks);
      const source = fixture.input === undefined ? want : wireBlocks(fixture.input);
      expectBlocks(normalizeBlocks(source), want, name);
    });

    it(`${name}: re-exports the canonical blocks unchanged`, () => {
      const want = wireBlocks(fixture.blocks);
      expectBlocks(normalizeBlocks(want), want, `${name} (second pass)`);
    });
  }
});

describe("normalizeRuns", () => {
  it("merges adjacent text spans with the same marks", () => {
    expect(
      normalizeRuns([
        { text: "a" },
        { text: "b" },
        { text: "c", bold: true },
        { text: "d", bold: true },
        { text: "e" },
      ]),
    ).toEqual([{ text: "ab" }, { text: "cd", bold: true }, { text: "e" }]);
  });

  it("emits only the marks that are active", () => {
    expect(normalizeRuns([{ text: "x", bold: false, italic: true, underline: false }])).toEqual([
      { text: "x", italic: true },
    ]);
  });

  it("drops pure black and white in every notation", () => {
    const artifacts = ["#000000", "#000", "black", "white", "#ffffff", "#fff", "#FFF", "#000000ff"];
    for (const color of artifacts) {
      const runs = normalizeRuns([
        { text: "a", text_color: color },
        { text: "b", bg_color: color },
      ]);
      expect(runs).toEqual([{ text: "ab" }]);
    }
  });

  it("reads run colors as palette names", () => {
    expect(normalizeRuns([{ text: "a", text_color: " Blue ", bg_color: "#123456" }])).toEqual([
      { text: "a", text_color: "blue", bg_color: "blue" },
    ]);
  });

  it("keeps atomic spans in order and never merges them", () => {
    const runs = normalizeRuns([
      { text: "a" },
      { text: "b" },
      { text: "one", object_id: "o1" },
      { text: "two", object_id: "o1" },
      { text: "#t", tag_id: "tag-t", tag_name: "t" },
      { text: "2026-01-02", date: "2026-01-02" },
      { text: "x", type: "math", latex: "x" },
    ]);
    expect(runs).toHaveLength(6);
    expect(runs.map((run) => run.text)).toEqual([
      "ab",
      "one",
      "two",
      "#t",
      "2026-01-02",
      MATH_GLYPH,
    ]);
  });

  it("drops a mention href but keeps the block reference", () => {
    expect(normalizeRuns([{ text: "q", href: "lumen://object/o9" }])).toEqual([
      { text: "q", object_id: "o9" },
    ]);
    expect(normalizeRuns([{ text: "q", object_id: "o9", block_id: "b7" }])).toEqual([
      { text: "q", object_id: "o9", block_id: "b7" },
    ]);
  });

  it("skips empty text spans and entries that are not objects", () => {
    expect(normalizeRuns([{ text: "" }, "nope", null, { text: "a" }, { text: "" }])).toEqual([
      { text: "a" },
    ]);
  });

  it("derives a tag id from the name", () => {
    expect(normalizeRuns([{ text: "#Work Log", tag_name: "#Work Log" }])).toEqual([
      { text: "#Work Log", tag_id: "tag_work_log", tag_name: "Work Log" },
    ]);
  });

  it("writes the iso date as the text of a date span", () => {
    expect(normalizeRuns([{ text: "tomorrow", date: "2026-03-04", has_time: true }])).toEqual([
      { text: "2026-03-04", date: "2026-03-04", has_time: true },
    ]);
  });

  it("always writes the math glyph and only an active display flag", () => {
    expect(normalizeRuns([{ text: "pi", type: "math", latex: "\\pi", display: false }])).toEqual([
      { text: MATH_GLYPH, type: "math", latex: "\\pi" },
    ]);
  });
});

describe("runsToText", () => {
  it("writes @label, #name, the iso date and the formula glyph", () => {
    const runs = normalizeRuns([
      { text: "see " },
      { text: "Planes", object_id: "o1" },
      { text: " " },
      { text: "#viajes", tag_id: "tag-1", tag_name: "viajes" },
      { text: " " },
      { text: "2026-01-01", date: "2026-01-01" },
      { text: " " },
      { text: MATH_GLYPH, type: "math", latex: "x" },
    ]);
    expect(runsToText(runs)).toBe(`see @Planes #viajes 2026-01-01 ${MATH_GLYPH}`);
  });

  it("falls back to @mention and #tag for an empty label or name", () => {
    expect(runsToText(normalizeRuns([{ text: "@", object_id: "o1" }]))).toBe("@mention");
    expect(runsToText(normalizeRuns([{ text: "#", tag_id: "tag-x" }]))).toBe("#tag");
  });
});

describe("blockTextFromRuns", () => {
  it("concatenates the runs of a textual block", () => {
    expect(
      blockTextFromRuns(
        "paragraph",
        normalizeRuns([{ text: "a" }, { text: "b", bold: true }]),
      ),
    ).toBe("ab");
  });

  it("carries no todo or toggle marker: the shadow is the runs", () => {
    expect(blockTextFromRuns("todo", normalizeRuns([{ text: "una tarea" }]))).toBe("una tarea");
    expect(blockTextFromRuns("toggle", normalizeRuns([{ text: "un detalle" }]))).toBe(
      "un detalle",
    );
  });

  it("uses the constant shadow of math, divider, table and canvas", () => {
    expect(blockTextFromRuns("math", [])).toBe(MATH_GLYPH);
    expect(blockTextFromRuns("divider", [])).toBe(MATH_GLYPH);
    expect(blockTextFromRuns("table", [])).toBe("");
    expect(blockTextFromRuns("canvas", [])).toBe("Whiteboard Canvas");
  });
});

describe("emptyBlock", () => {
  it("builds a canonical empty paragraph", () => {
    const block = emptyBlock("paragraph");
    expect(block.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(block).toMatchObject({ type: "paragraph", text: "", runs: [] });
  });

  it("never emits indent, color or group for a fresh block", () => {
    const block = emptyBlock("paragraph");
    expect(Object.keys(block).sort()).toEqual(["id", "runs", "text", "type"]);
  });

  it("gives each type its usual defaults", () => {
    expect(emptyBlock("todo")).toMatchObject({ checked: false, text: "", runs: [] });
    expect(emptyBlock("toggle")).toMatchObject({ expanded: true });
    expect(emptyBlock("heading")).toMatchObject({ level: 1 });
    expect(emptyBlock("numbered_list")).toMatchObject({ number: 1 });
    expect(emptyBlock("callout")).toMatchObject({ callout_type: "NOTE", emoji: "\u{1F4A1}" });
    expect(emptyBlock("divider")).toMatchObject({ text: MATH_GLYPH, runs: [] });
    expect(emptyBlock("math").runs).toEqual([
      { text: MATH_GLYPH, type: "math", latex: "", display: true },
    ]);
  });

  it("emits code, table and canvas in their canonical empty shape", () => {
    expect(emptyBlock("code")).toMatchObject({
      language: "kotlin",
      text: "",
      runs: [{ text: "" }],
    });
    expect(emptyBlock("table").rows).toEqual([
      [{ text: "" }, { text: "" }],
      [{ text: "" }, { text: "" }],
      [{ text: "" }, { text: "" }],
    ]);
    const canvas = emptyBlock("canvas");
    expect(canvas.text).toBe("Whiteboard Canvas");
    expect(canvas.canvas_data).toEqual({ id: canvas.id });
  });

  it("maps a bare group and an unknown type to a paragraph", () => {
    expect(emptyBlock("group")).toMatchObject({ type: "paragraph" });
    expect(emptyBlock("sparkline")).toMatchObject({ type: "paragraph" });
  });
});

describe("normalizeBlocks", () => {
  it("omits indent at level 0 and clamps the wire range", () => {
    const blocks = normalizeBlocks([
      { id: "a", type: "paragraph", text: "x" },
      { id: "b", type: "paragraph", text: "x", indent: 0 },
      { id: "c", type: "paragraph", text: "x", indent: 2 },
      { id: "d", type: "paragraph", text: "x", indent: 3 },
      { id: "e", type: "paragraph", text: "x", indent: 99 },
    ]);
    expect(blocks.map((block) => block.indent)).toEqual([undefined, undefined, 2, 3, 7]);
  });

  it("keeps indent only on the blocks that can nest", () => {
    const blocks = normalizeBlocks([
      { id: "a", type: "code", text: "x", indent: 4 },
      { id: "b", type: "image", indent: 4 },
      { id: "c", type: "canvas", indent: 4 },
    ]);
    expect(blocks.map((block) => block.indent)).toEqual([undefined, undefined, 4]);
  });

  it("re-derives the text shadow from the runs", () => {
    const [block] = normalizeBlocks([
      { id: "a", type: "paragraph", text: "stale shadow", runs: [{ text: "real" }] },
    ]);
    expect(block?.text).toBe("real");
  });

  it("strips a legacy marker and reads the flag from it when the block has no runs", () => {
    const blocks = normalizeBlocks([
      { id: "t1", type: "todo", text: "\u25CB comprar pan" },
      { id: "t2", type: "todo", text: "\u2714 llamar" },
      { id: "g1", type: "toggle", text: "\u25B6 notas" },
      { id: "g2", type: "toggle", text: "\u25BC vista" },
      { id: "t3", type: "todo", text: "\u25CB otra", checked: true },
    ]);
    expect(blocks[0]).toMatchObject({ text: "comprar pan", runs: [{ text: "comprar pan" }] });
    expect(blocks.map((block) => block.checked)).toEqual([false, true, undefined, undefined, true]);
    expect(blocks.map((block) => block.expanded)).toEqual([
      undefined,
      undefined,
      false,
      true,
      undefined,
    ]);
    expect(blocks[1]?.text).toBe("llamar");
  });

  it("flattens a nested group into members carrying group_id", () => {
    const blocks = normalizeBlocks([
      {
        id: "g",
        type: "group",
        text: "",
        runs: [],
        children: [
          { id: "m1", type: "paragraph", text: "a" },
          { id: "m2", type: "paragraph", text: "b", indent: 2 },
        ],
      },
      { id: "out", type: "paragraph", text: "c" },
    ]);
    expect(blocks.map((block) => block.id)).toEqual(["m1", "m2", "out"]);
    expect(blocks.map((block) => block.group_id)).toEqual(["g", "g", undefined]);
    expect(blocks[1]?.indent).toBe(2);
  });

  it("flattens a group nested inside a group with its own id", () => {
    const blocks = normalizeBlocks([
      {
        id: "outer",
        type: "group",
        children: [
          { id: "first", type: "paragraph", text: "a" },
          {
            id: "inner",
            type: "group",
            children: [{ id: "second", type: "paragraph", text: "b" }],
          },
        ],
      },
    ]);
    expect(blocks.map((block) => block.id)).toEqual(["first", "second"]);
    expect(blocks.map((block) => block.group_id)).toEqual(["outer", "inner"]);
  });

  it("turns a group without children into a paragraph of that group", () => {
    const [block] = normalizeBlocks([{ id: "g2", type: "group", text: "solo" }]);
    expect(block).toMatchObject({ type: "paragraph", text: "solo", group_id: "g2" });
  });

  it("keeps the group_id of a flat block", () => {
    const [block] = normalizeBlocks([{ id: "a", type: "paragraph", text: "x", group_id: "g" }]);
    expect(block?.group_id).toBe("g");
  });

  it("keeps unknown block fields, also for an edited draft", () => {
    const received = [
      { id: "a", type: "paragraph", text: "x", runs: [{ text: "x" }], sentry: { n: 1 } },
    ];
    const draft = [{ id: "a", type: "paragraph", text: "edited", runs: [{ text: "edited" }] }];
    const [block] = normalizeBlocks(draft, received);
    expect(block?.sentry).toEqual({ n: 1 });
    expect(block?.text).toBe("edited");
  });

  it("never lets a passthrough field replace a known one", () => {
    const [block] = normalizeBlocks([
      { id: "a", type: "paragraph", text: "x", runs: [], indent: 2, level: 9, note: "n" },
    ]);
    expect(block).toMatchObject({ indent: 2, note: "n" });
    expect(block?.level).toBeUndefined();
  });

  it("rounds width_percent to 4 decimals and keeps it in range", () => {
    const blocks = normalizeBlocks([
      { id: "i1", type: "image", width_percent: 0.6666666666 },
      { id: "i2", type: "image", width_percent: 0 },
      { id: "i3", type: "image", width_percent: 5 },
    ]);
    expect(blocks.map((block) => block.width_percent)).toEqual([0.6667, 0.25, 1]);
  });

  it("normalizes table cells and starts an empty table as a 3×2 grid", () => {
    const blocks = normalizeBlocks([
      {
        id: "t",
        type: "table",
        align: ["left", 7, "right"],
        rows: [[{ text: "h" }, "v"], [{ text: 42 }]],
      },
      { id: "e", type: "table" },
    ]);
    expect(blocks[0]?.align).toEqual(["left", "right"]);
    expect(blocks[0]?.rows).toEqual([
      [{ text: "h" }, { text: "v" }],
      [{ text: "42" }],
    ]);
    expect(blocks[1]?.align).toBeUndefined();
    expect(blocks[1]?.rows).toHaveLength(3);
  });

  it("normalizes code line separators and the language", () => {
    const [block] = normalizeBlocks([{ id: "c", type: "code", text: "a\u2028b" }]);
    expect(block).toMatchObject({ language: "kotlin", text: "a\nb", runs: [{ text: "a\nb" }] });
  });

  it("takes the latex of a math block from its run, then from its text", () => {
    const blocks = normalizeBlocks([
      {
        id: "m1",
        type: "math",
        text: "ignored",
        runs: [{ text: MATH_GLYPH, type: "math", latex: "x^2" }],
      },
      { id: "m2", type: "math", text: `${MATH_GLYPH}y` },
    ]);
    expect(blocks[0]?.runs).toEqual([
      { text: MATH_GLYPH, type: "math", latex: "x^2", display: true },
    ]);
    expect(blocks[1]?.runs).toEqual([
      { text: MATH_GLYPH, type: "math", latex: "y", display: true },
    ]);
  });

  it("derives the embed target from object_id, then from the text", () => {
    const blocks = normalizeBlocks([
      { id: "e1", type: "embed", object_id: "o1" },
      { id: "e2", type: "embed", text: "o2" },
    ]);
    expect(blocks[0]).toMatchObject({ object_id: "o1", view_mode: "card", text: "o1", runs: [] });
    expect(blocks[1]).toMatchObject({ object_id: "o2", text: "o2" });
  });

  it("fills the pdf defaults and uses the file name as its text", () => {
    const [block] = normalizeBlocks([{ id: "p", type: "pdf" }]);
    expect(block).toMatchObject({
      file_name: "document.pdf",
      text: "document.pdf",
      page_count: 1,
      last_read_page: 1,
      runs: [],
    });
  });

  it("emits the optional bookmark fields only when they exist", () => {
    const blocks = normalizeBlocks([
      {
        id: "b1",
        type: "bookmark",
        url: "https://e.org",
        thumbnail_url: "https://e.org/t.png",
        object_id: "",
      },
      { id: "b2", type: "bookmark", url: "https://e.org", title: "T" },
    ]);
    expect(blocks[0]).toMatchObject({
      text: "https://e.org",
      thumbnail_url: "https://e.org/t.png",
    });
    expect(blocks[0]?.favicon_url).toBeUndefined();
    expect(blocks[0]?.object_id).toBeUndefined();
    expect(blocks[1]?.text).toBe("T");
  });

  it("maps an unknown block type to a paragraph", () => {
    const [block] = normalizeBlocks([{ id: "z", type: "sparkline", text: "x" }]);
    expect(block).toMatchObject({ type: "paragraph", text: "x" });
  });

  it("is idempotent", () => {
    const raw: Json[] = [
      { id: "a", type: "todo", text: "\u25CB tarea", indent: 3 },
      { id: "b", type: "group", children: [{ id: "c", type: "table", rows: [[{ text: "x" }]] }] },
      { id: "d", type: "image", width_percent: 0.3333333, runs: [{ text: "cap", bold: false }] },
    ];
    const once = normalizeBlocks(raw);
    expect(normalizeBlocks(once)).toEqual(once);
  });

  it("does not mutate the blocks it receives", () => {
    const raw: Json[] = [
      {
        id: "a",
        type: "paragraph",
        text: "x",
        runs: [{ text: "x", text_color: "#000" }, { text: "y" }],
        extra: { n: 1 },
      },
    ];
    const snapshot: Json = normalizeJson(raw);
    normalizeBlocks(raw);
    expect(raw).toEqual(snapshot);
  });
});
