// The editor's one state owner: the page builds this API once and every block uses it.
//
// Keeping the value stable is what makes the block list cheap: the rows are memoised, so a
// keystroke re-renders one block, not the thousand of the document. Every mutation goes through
// `ws.patch` in the page, never from a row.

import { createContext, useContext } from 'react';
import type { Shape } from '../i18n';
import type { Lang } from '../i18n';
import type { es } from '../i18n/es';
import type { Block } from '../core/model/doc';
import type { Run } from '../core/model/spans';
import type { JsonObject } from '../core/model/wire';
import type { Mark, RunStyle } from './runs';
import type { ConvertOptions, MarkdownPoint } from './blockops';
import type { EmbedViewMode } from './weblink';
import type { HeldInput } from './typeahead';

/** Where a floating menu grows from (viewport coordinates). */
export interface MenuAnchor {
  x: number;
  y: number;
}

/** A `/`, `@` or `#` menu opened by typing in a block. */
export interface InlineMenu {
  kind: 'slash' | 'at' | 'hash';
  blockId: string;
  /** What the user typed after the trigger character. */
  query: string;
  /** Display offset of the trigger character, so an insertion can replace it. */
  start: number;
  anchor: MenuAnchor;
}

/** The actions menu of a block (`⋮⋮`). */
export interface BlockMenuState {
  blockId: string;
  anchor: MenuAnchor;
}

/** The hover card of a mention, a tag or a date. */
export interface PreviewState {
  anchor: MenuAnchor;
  kind: 'mention' | 'tag' | 'date';
  objectId?: string;
  name?: string;
  date?: string;
}

export interface EditorApi {
  objectId: string;
  lang: Lang;
  t: Shape<typeof es>;
  readOnly: boolean;

  // ── Text of one block ───────────────────────────────────────────────────────
  /** Debounced write of the runs of a block (typing). */
  editRuns(blockId: string, runs: Run[]): void;
  /** Immediate write of the runs plus where the caret goes next. */
  saveRuns(blockId: string, runs: Run[], caret: number, caretEnd?: number): void;
  /** Debounced write of any other block field (code, language, table cells, latex…). */
  editFields(blockId: string, fields: JsonObject): void;
  /** Writes what is pending for a block now (blur, Enter). */
  flush(blockId: string): void;
  /** The freshest runs of a block: the DOM while it is focused, the stored ones otherwise. */
  readRuns(blockId: string): Run[];

  /** True while Enter, a merge, Tab or a conversion is saving and the caret has not landed yet. */
  isBusy(): boolean;
  /** Holds a key typed while busy; it is replayed where the caret lands. */
  hold(input: HeldInput): void;

  // ── Structure ───────────────────────────────────────────────────────────────
  split(blockId: string, left: Run[], right: Run[]): void;
  mergeBack(blockId: string): void;
  indent(blockId: string, delta: number): void;
  /** Converts a block; `runs` overrides its content in the same save (the `/` menu). */
  convert(blockId: string, type: string, options?: ConvertOptions, runs?: Run[]): void;
  markdown(blockId: string, point: MarkdownPoint, runs: Run[]): void;
  /** Replaces the runs and moves the caret like a structural edit: keys typed meanwhile wait. */
  rewriteRuns(blockId: string, runs: Run[], caret: number): void;
  toggleField(blockId: string, key: 'checked' | 'expanded', value: boolean): void;
  remove(blockId: string): void;
  duplicate(blockId: string): void;
  /** Ctrl+Shift+↑/↓: swaps the block (with its children) with its sibling. */
  move(blockId: string, delta: -1 | 1): void;
  /** Creates an object of `typeId` titled with the block's text and replaces the block with an embed of it. */
  turnIntoObject(blockId: string, typeId?: string): void;
  /** "+ Object": creates an object of `typeId` titled with the selection and replaces it with a mention. */
  selectionToObject(blockId: string, start: number, end: number, typeId?: string): void;
  /** "@ Link": replaces the selected text with an inline mention to an existing object. */
  selectionLinkObject(blockId: string, start: number, end: number, objectId: string, title: string): void;
  /** Wraps the selected text as an inline LaTeX math span (`type: "math"`). */
  selectionToMath(blockId: string, start: number, end: number): void;
  /** Copies the block (and its text) as Markdown to the clipboard. */
  copyMarkdown(blockId: string): void;
  /** Toggles `group_id` on a block (Ctrl+G). */
  toggleGroup(blockId: string): void;
  /** Changes the visual presentation of an `embed` block (`link` | `compact` | `wide` | `full`). */
  setEmbedViewMode(blockId: string, viewMode: EmbedViewMode): void;
  /** Converts an `embed` block into a paragraph with an inline mention of the same object. */
  embedToInline(blockId: string): void;
  /** Moves an object referenced by an embed block to trash (distinct from removing the block). */
  trashReferencedObject(objectId: string): void;
  insertAfter(blockId: string, type?: string): void;
  /** A single URL pasted over [start, end): it lands as a link and the paste menu opens. */
  pasteUrl(blockId: string, start: number, end: number, url: string): void;
  /** Image file(s) pasted or dropped into the editor: creates Image object(s) and image block(s). */
  pasteImages(blockId: string | null, files: File[]): void;
  /** A voice note just recorded: an audio block at the end of the page. */
  addAudio(assetId: string, seconds: number): void;
  /** Multi-line or Markdown blocks pasted over [start, end) of `blockId`. */
  pasteBlocks(blockId: string, start: number, end: number, blocks: Block[]): void;
  /** A press on the grip: becomes a drag of the block and its children once the pointer moves. */
  dragBlock(blockId: string, event: PointerEvent): void;
  appendBlock(type?: string): void;
  undo(): void;
  redo(): void;

  // ── Selection and caret ─────────────────────────────────────────────────────
  applyMark(blockId: string, start: number, end: number, mark: Mark): void;
  applyStyle(blockId: string, start: number, end: number, style: RunStyle): void;
  focusBlock(blockId: string, start: number, end?: number): void;
  moveFocus(blockId: string, direction: -1 | 1): void;
  /** Enters block mode on the block (0) or on it and its neighbour above/below (Shift+↑/↓ at an edge). */
  selectBlocks(blockId: string, delta: -1 | 0 | 1): void;
  /** Block mode over the whole `group_id` run of the block. */
  selectGroup(blockId: string): void;

  /** A short confirmation in the status toast (`t.actions.copied`). */
  notify(message: string): void;
  /** True while an inline menu is open for that block (Enter must not split then). */
  isMenuOpen(blockId: string): boolean;
  closeMenu(): void;

  // ── Menus, previews and navigation ─────────────────────────────────────────
  openMenu(menu: InlineMenu | null): void;
  openBlockMenu(menu: BlockMenuState | null): void;
  copyLink(blockId: string): void;
  openObject(objectId: string): void;
  objectOf(objectId: string): { title: string; typeId: string } | null;
  /** The live block of the document, or `null` when it is gone. */
  blockOf(blockId: string): Block | null;
  typeLabel(typeId: string): string;
  tagColor(name: string): string;
}

const EMPTY: EditorApi | null = null;

export const EditorContext = createContext<EditorApi | null>(EMPTY);

export function useEditor(): EditorApi {
  const api = useContext(EditorContext);
  if (!api) throw new Error('useEditor outside EditorPage');
  return api;
}
