// The editor page: the header (type chip, `#` row and title), the block list and the one place
// where the document is written.
//
// Every mutation ends in `ws.patch`, so the HLC, the sealing, the outbox and the indexes happen as
// in any other save. The page keeps three kinds of state and nothing else:
// - what is being typed, which lives in the DOM of the focused block (debounced here, ≤180 ms);
// - the open surfaces (menus, toolbar, preview) and where the caret has to go next;
// - the derived rows of the list, memoised per block so a save re-renders one row.
//
// Reading mode: when no block is focused the DOM of every block is rebuilt from its runs, so a page
// reload (unlock with the phrase and reopen) shows exactly what is stored.

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from 'react';
import type { Block } from '../core/model/doc';
import { MATH_GLYPH, type Run } from '../core/model/spans';
import { asString, type Json, type JsonObject } from '../core/model/wire';
import type { WireObject } from '../core/model/wireobject';
import { Orb, type OrbKind } from '../components/Primitives';
import { AssetImage } from '../components/AssetImage';
import { Icon, TypeChip } from '../components/Icon';
import { formatDay, isoWeek } from '../i18n';
import { localDate } from '../state/workspace';
import { assetIdOfObject, mediaAssetIdOfObject, uploadImageAsset } from '../state/assets';
import { useApp, useWorkspace } from '../state/app';
import {
  appendBlock,
  applyMarkdownWith,
  childIndices,
  convertBlock,
  duplicateBlock,
  editFields,
  freshId,
  idOf,
  indentBlock,
  appendAudioBlock,
  moveBlock,
  moveSubtree,
  hiddenChildCount,
  insertAfter,
  isTextBlock,
  levelOf,
  mergeBackward,
  removeBlock,
  splitBlockWith,
  visibleIndices,
  type BlocksResult,
  type ConvertOptions,
} from './blockops';
import { EditorContext, type BlockMenuState, type EditorApi, type InlineMenu, type PreviewState } from './context';
import { BlockRow, type GroupPosition } from './BlockRow';
import { startBlockDrag } from './blockDrag';
import {
  BlockActionsMenu,
  HeaderTag,
  HoverCard,
  InlineMenus,
  PasteUrlMenu,
  SelectionToolbar,
  TagPicker,
  type SelectionInfo,
} from './Menus';
import {
  applyMark as applyMarkToRuns,
  applyStyle as applyStyleToRuns,
  atomicRun,
  displayOf,
  displayTextOf,
  replaceRange,
  runsOf,
  sliceRuns,
} from './runs';
import {
  WEB_TYPE,
  bookmarkBlock,
  embedBlock,
  placeCard,
  type PasteUrlMode,
} from './weblink';
import { domText, nodesFromRuns, runsFromDom, selectionOffsets, setSelection } from './richText';
import { replayHeld, type HeldInput } from './typeahead';
import { extractClipboardImages, pastedImages, placeImageBlocks, splicePastedBlocks } from './paste';
import { UndoStack } from './undo';
import { ObjectMenu } from './ObjectMenu';
import { useBlockMode } from './useBlockMode';
import { groupRun, moveRun } from './blockselect';
import { BlockSelectionBar } from './BlockSelectionBar';
import { AppearanceButton, PropertyHeader } from './PropertyHeader';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { OutlineFloat } from './OutlineFloat';
import { ImageViewer } from './ImageViewer';
import { AudioHero } from './AudioHero';
import { WeblinkHero, WeblinkSplitPane } from './WeblinkHero';
import { CollectionView } from './CollectionView';
import { BoardView } from './WhiteboardCanvas';
import { VoiceNoteButton } from './VoiceNote';
import { enrichWebLink, ensureAndEnrichWebLink, shouldAutoEnrichWebLink } from '../state/linkpreview';
import './editor.css';

/** Debounce of a keystroke on its way to the vault (flushes immediately on Enter/Blur/Undo). */
const TYPING_DELAY = 450;
/** Longest a structural save may hold the keyboard before the held keys are let go (ms). */
const BUSY_LIMIT = 2000;

interface Caret {
  id: string;
  /** Display offset; `-1` focuses a block that holds no text (a table, a divider…). */
  start: number;
  end?: number;
  seq: number;
}

interface Row {
  block: Block;
  sig: string;
  group: GroupPosition;
  first: boolean;
  hidden: number;
}

interface PendingEdit {
  fields: JsonObject;
  timer: number;
}

const ORB_OF: Record<string, OrbKind> = {
  note: 'note',
  journal: 'journal',
  project: 'project',
  book: 'book',
  web: 'web',
  person: 'person',
  task: 'project',
  habit: 'journal',
  audio: 'audio',
  image: 'note',
  pdf: 'note',
  set: 'note',
  tag: 'tag',
  canvas: 'note',
};

export function EditorPage({ objectId }: { objectId: string }) {
  const app = useApp();
  const ws = useWorkspace();
  const { t, lang } = app;
  const appRef = useRef(app);
  useEffect(() => {
    appRef.current = app;
  }, [app]);

  const object = ws.get(objectId);
  const readOnly = object !== undefined && object.trashed_at !== '';
  const blocks = useMemo<Block[]>(() => readBlocks(object), [object]);
  const rows = useMemo<Row[]>(() => buildRows(blocks), [blocks]);
  // The page re-renders on every workspace change (saves, the outbox count, the saving flag).
  // Reusing the element of every unchanged row lets React skip it without even comparing props,
  // so a save costs one row, not the whole list.
  const rowCache = useRef(new Map<string, { row: Row; element: ReactElement }>());
  const rowElements = useMemo(() => {
    const previous = rowCache.current;
    const next = new Map<string, { row: Row; element: ReactElement }>();
    const elements = rows.map((row) => {
      const id = idOf(row.block);
      const cached = previous.get(id);
      const element =
        cached && sameRow(cached.row, row) ? (
          cached.element
        ) : (
          <BlockRow key={id} block={row.block} sig={row.sig} group={row.group} first={row.first} hidden={row.hidden} />
        );
      next.set(id, { row, element });
      return element;
    });
    rowCache.current = next;
    return elements;
  }, [rows]);

  const listRef = useRef<HTMLDivElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());
  const pendingRef = useRef(new Map<string, PendingEdit>());
  const undoRef = useRef(new UndoStack<Block[]>());
  const menuBlockRef = useRef<string | null>(null);
  const seqRef = useRef(0);
  const titleTimer = useRef<number | null>(null);
  const hoverTimer = useRef<number | null>(null);

  useEffect(() => {
    undoRef.current.clear();
  }, [objectId]);

  const [caret, setCaret] = useState<Caret | null>(null);
  const [menu, setMenu] = useState<InlineMenu | null>(null);
  const [blockMenu, setBlockMenu] = useState<BlockMenuState | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [selection, setSelectionInfo] = useState<SelectionInfo | null>(null);
  const [pasteMenu, setPasteMenu] = useState<PasteMenuState | null>(null);
  const [tagOpen, setTagOpen] = useState(false);
  const [coverOpen, setCoverOpen] = useState(false);
  const [wideLayout, setWideLayout] = useState(false);
  const [descOpen, setDescOpen] = useState(false);
  const [aliasesOpen, setAliasesOpen] = useState(false);
  const [imageNotesOpen, setImageNotesOpen] = useState(true);
  const [webSplitOpen, setWebSplitOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const liveBlocks = useCallback((): Block[] => readBlocks(ws.get(objectId)), [ws, objectId]);

  const focusRequest = useCallback((id: string, start: number, end?: number) => {
    seqRef.current += 1;
    setCaret({ id, start, end, seq: seqRef.current });
  }, []);

  const resync = useCallback(
    (includeFocused = false) => {
      const list = listRef.current;
      if (!list) return;
      const byId = new Map(liveBlocks().map((block) => [idOf(block), block]));
      for (const root of Array.from(list.querySelectorAll<HTMLElement>('[data-text-root]'))) {
        const id = root.dataset['textRoot'] ?? '';
        const block = byId.get(id);
        if (!block) continue;
        if (!includeFocused && root === document.activeElement) continue;
        const runs = runsOf(block);
        if (domText(root) === displayTextOf(runs)) continue;
        root.replaceChildren(...nodesFromRuns(runs));
      }
    },
    [liveBlocks],
  );

  const drainPending = useCallback((current: Block[]): Block[] => {
    if (pendingRef.current.size === 0) return current;
    let next = current;
    for (const [blockId, entry] of pendingRef.current) {
      window.clearTimeout(entry.timer);
      const index = next.findIndex((block) => idOf(block) === blockId);
      if (index >= 0) next = editFields(next, index, entry.fields).blocks;
    }
    pendingRef.current.clear();
    return next;
  }, []);

  /**
   * The single writer: drains what is pending, applies one pure operation to the live blocks and
   * saves through `ws.patch`. Operations are chained so two Enters never interleave.
   */
  const commit = useCallback(
    (
      change: (current: Block[]) => BlocksResult | null,
      options: { recordUndo?: boolean } = {},
    ): Promise<BlocksResult | null> => {
      const recordUndo = options.recordUndo ?? true;
      const task = queueRef.current.then(async () => {
        const before = liveBlocks();
        const current = drainPending(before);
        const result = change(current);
        if (!result) return null;
        // One step per real change: the typing that was still pending, then the operation itself.
        // An unchanged save (a flush with nothing new) leaves the stack alone.
        if (recordUndo && before.length > 0) {
          const beforeSig = JSON.stringify(before);
          const currentSig = current === before ? beforeSig : JSON.stringify(current);
          if (currentSig !== beforeSig) undoRef.current.push(before);
          if (JSON.stringify(result.blocks) !== currentSig) undoRef.current.push(current);
        }
        await ws.patch(objectId, (draft) => {
          draft.properties = { ...draft.properties, blocks: result.blocks };
        });
        return result;
      });
      queueRef.current = task.then(
        () => undefined,
        () => undefined,
      );
      return task.catch(() => {
        appRef.current.toast(appRef.current.t.toast.error);
        return null;
      });
    },
    [drainPending, liveBlocks, objectId, ws],
  );

  const applyResult = useCallback(
    (result: BlocksResult | null) => {
      resync();
      if (result?.focus) focusRequest(result.focus.id, result.focus.start, result.focus.end);
      if (pendingRef.current.size === 0) setSaving(false);
    },
    [focusRequest, resync],
  );

  // ── Type-ahead: keys typed while Enter, a merge or a conversion is still saving ──
  // `busy` counts structural edits whose caret has not landed yet; the keys typed meanwhile are
  // held and replayed where the caret lands (`typeahead.ts`).
  const busyRef = useRef(0);
  const busySinceRef = useRef(0);
  const landingRef = useRef(0);
  const heldRef = useRef<HeldInput[]>([]);

  const settle = useCallback((count: number) => {
    busyRef.current = Math.max(0, busyRef.current - count);
    if (busyRef.current > 0 || heldRef.current.length === 0) return;
    // After the caret is placed, before any other key event can arrive.
    queueMicrotask(() => replayHeld(heldRef.current, () => busyRef.current > 0));
  }, []);

  const isBusy = useCallback((): boolean => {
    // A save that never lands (an error path) must not swallow the keyboard.
    if (busyRef.current > 0 && performance.now() - busySinceRef.current > BUSY_LIMIT) {
      landingRef.current = 0;
      settle(busyRef.current);
    }
    return busyRef.current > 0;
  }, [settle]);

  /** Runs a structural edit whose caret move must come before the next keys typed. */
  const structural = useCallback(
    (change: (current: Block[]) => BlocksResult | null) => {
      busyRef.current += 1;
      busySinceRef.current = performance.now();
      void commit(change).then((result) => {
        resync();
        if (result?.focus) {
          landingRef.current += 1;
          focusRequest(result.focus.id, result.focus.start, result.focus.end);
        } else {
          settle(1);
        }
        if (pendingRef.current.size === 0) setSaving(false);
      });
    },
    [commit, focusRequest, resync, settle],
  );

  // The caret lands after the render that brought the new blocks.
  useLayoutEffect(() => {
    if (!caret) return;
    placeCaret(caret);
    const landed = landingRef.current;
    landingRef.current = 0;
    if (landed > 0) settle(landed);

    function placeCaret(target: Caret): void {
      const list = listRef.current;
      if (!list) return;
      const row = list.querySelector<HTMLElement>(`[data-block="${attr(target.id)}"]`);
      if (!row) return;
      const block = liveBlocks().find((candidate) => idOf(candidate) === target.id);
      const root = row.querySelector<HTMLElement>('[data-text-root]');
      if (root && block && target.start >= 0) {
        root.replaceChildren(...nodesFromRuns(runsOf(block)));
        root.focus({ preventScroll: true });
        setSelection(root, target.start, target.end ?? target.start);
      } else {
        row.focus({ preventScroll: true });
      }
      row.scrollIntoView({ block: 'nearest' });
    }
  }, [caret, liveBlocks, settle]);

  // Auto-enrich un-enriched Weblink objects (e.g. title is still bare host, no description/cover).
  useEffect(() => {
    if (!object || !shouldAutoEnrichWebLink(object)) return;
    const url = asString(object.properties['url']).trim();
    if (url !== '') void enrichWebLink(ws, object.id, url);
  }, [object, ws]);

  // An empty object always opens with a paragraph to write in (`docs/keyboard.md` §4.1).
  const seeded = useRef('');
  useEffect(() => {
    if (blocks.length > 0 || seeded.current === objectId) return;
    seeded.current = objectId;
    void commit(() => appendBlock([])).then(applyResult);
  }, [blocks.length, objectId, commit, applyResult]);

  // On open, an untitled note puts the caret in the title (`docs/keyboard.md` §4.1).
  useEffect(() => {
    if (!object) return;
    const empty = object.title === '' && blocks.length <= 1 && (blocks[0] === undefined || displayTextOf(runsOf(blocks[0])) === '');
    if (empty) titleRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [objectId]);

  const blockMode = useBlockMode({
    ws,
    objectId,
    readOnly,
    blocks,
    listRef,
    liveBlocks,
    commit,
    applyResult,
    focusRequest,
    clearUndo: () => undoRef.current.clear(),
    toast: (message) => appRef.current.toast(message),
    untitled: t.editor.untitled,
    messages: { moved: t.editor.blockMode.moved, copied: t.editor.blockMode.copied, error: t.toast.error },
    toMarkdown: blockToMarkdown,
    flushAll: () => void commit((current) => ({ blocks: current })),
  });
  // The api is memoised; block mode changes every render, so the api reaches it through a ref.
  const blockModeRef = useRef(blockMode);
  blockModeRef.current = blockMode;

  const api = useMemo<EditorApi>(() => {
    function schedule(blockId: string, fields: JsonObject): void {
      const entry = pendingRef.current.get(blockId);
      if (entry) {
        window.clearTimeout(entry.timer);
        entry.fields = { ...entry.fields, ...fields };
        entry.timer = window.setTimeout(() => flush(blockId), TYPING_DELAY);
      } else {
        const timer = window.setTimeout(() => flush(blockId), TYPING_DELAY);
        pendingRef.current.set(blockId, { fields, timer });
      }
      setSaving((prev) => (prev ? prev : true));
    }

    function flush(blockId: string): void {
      if (!pendingRef.current.has(blockId)) return;
      void commit((current) => ({ blocks: current })).then(() => {
        if (pendingRef.current.size === 0) setSaving(false);
      });
    }

    function readRuns(blockId: string): Run[] {
      const root = listRef.current?.querySelector<HTMLElement>(`[data-text-root="${attr(blockId)}"]`);
      if (root) return runsFromDom(root);
      const block = liveBlocks().find((candidate) => idOf(candidate) === blockId);
      return block ? runsOf(block) : [];
    }

    function indexOf(current: Block[], blockId: string): number {
      return current.findIndex((block) => idOf(block) === blockId);
    }

    function moveFocus(blockId: string, direction: -1 | 1): void {
      const current = liveBlocks();
      const visible = visibleIndices(current);
      const at = visible.findIndex((index) => {
        const block = current[index];
        return block !== undefined && idOf(block) === blockId;
      });
      if (at < 0) return;
      const target = visible[at + direction];
      if (target === undefined) return;
      const block = current[target];
      if (!block) return;
      if (isTextBlock(block)) {
        const length = displayTextOf(runsOf(block)).length;
        focusRequest(idOf(block), direction > 0 ? 0 : length);
      } else {
        focusRequest(idOf(block), -1);
      }
    }

    function sameMenu(prev: InlineMenu | null, next: InlineMenu | null): boolean {
      if (prev === null || next === null) return prev === next;
      return (
        prev.kind === next.kind &&
        prev.blockId === next.blockId &&
        prev.query === next.query &&
        prev.start === next.start
      );
    }

    function openMenu(next: InlineMenu | null): void {
      menuBlockRef.current = next?.blockId ?? null;
      setMenu((prev) => (sameMenu(prev, next) ? prev : next));
    }

    return {
      objectId,
      lang,
      t,
      readOnly,

      editRuns(blockId, runs) {
        schedule(blockId, { runs });
      },
      saveRuns(blockId, runs, start, end) {
        void commit((current) => {
          const index = indexOf(current, blockId);
          if (index < 0) return null;
          return editFields(current, index, { runs });
        }).then((result) => {
          resync();
          if (result) focusRequest(blockId, start, end);
        });
      },
      editFields(blockId, fields) {
        schedule(blockId, fields);
      },
      flush,
      readRuns,

      split(blockId, left, right) {
        structural((current) => {
          const index = indexOf(current, blockId);
          if (index < 0) return null;
          return splitBlockWith(current, index, left, right);
        });
      },
      mergeBack(blockId) {
        structural((current) => {
          const index = indexOf(current, blockId);
          if (index < 0) return null;
          return mergeBackward(current, index);
        });
      },
      indent(blockId, delta) {
        structural((current) => {
          const index = indexOf(current, blockId);
          if (index < 0) return null;
          return indentBlock(current, index, delta);
        });
      },
      convert(blockId, type, options, overrideRuns) {
        structural((current) => {
          const index = indexOf(current, blockId);
          if (index < 0) return null;
          const base = overrideRuns ? editFields(current, index, { runs: overrideRuns }).blocks : current;
          return convertBlock(base, index, type, options);
        });
      },
      markdown(blockId, point, runs) {
        structural((current) => {
          const index = indexOf(current, blockId);
          if (index < 0) return null;
          return applyMarkdownWith(current, index, point, runs);
        });
      },
      toggleField(blockId, key, value) {
        void commit((current) => {
          const index = indexOf(current, blockId);
          if (index < 0) return null;
          return editFields(current, index, { [key]: value });
        }).then(applyResult);
      },
      remove(blockId) {
        void commit((current) => {
          const index = indexOf(current, blockId);
          if (index < 0) return null;
          return removeBlock(current, index);
        }).then(applyResult);
      },
      duplicate(blockId) {
        void commit((current) => {
          const index = indexOf(current, blockId);
          if (index < 0) return null;
          return duplicateBlock(current, index);
        }).then(applyResult);
      },
      move(blockId, delta) {
        void commit((current) => {
          const index = indexOf(current, blockId);
          if (index < 0) return null;
          const result = moveBlock(current, index, delta);
          if (!result.focus) return null;
          const root = listRef.current?.querySelector<HTMLElement>(`[data-text-root="${attr(blockId)}"]`);
          const caret = root ? (selectionOffsets(root)?.start ?? 0) : -1;
          return { ...result, focus: { id: blockId, start: caret } };
        }).then(applyResult);
      },
      turnIntoObject(blockId, typeId = 'note') {
        if (readOnly) return;
        const block = liveBlocks().find((candidate) => idOf(candidate) === blockId);
        if (!block) return;
        // A grouped block reads as part of one block: the whole group becomes the object.
        const current = liveBlocks();
        const run = groupRun(current, indexOf(current, blockId));
        if (run) {
          void blockModeRef.current.moveTo({ kind: 'new', typeId }, new Set(current.slice(run.start, run.end).map(idOf)));
          return;
        }
        const title = displayTextOf(readRuns(blockId)).replace(/\s+/g, ' ').trim().slice(0, 80);
        void ws
          .create({ typeId, title })
          .then((created) =>
            commit((current) => {
              const index = indexOf(current, blockId);
              if (index < 0) return null;
              return placeCard(current, index, [], embedBlock(created.id, 'link'));
            }),
          )
          .then((result) => {
            applyResult(result);
            if (result) appRef.current.toast(t.editor.createdObject(title || t.editor.untitled));
          })
          .catch(() => appRef.current.toast(t.toast.error));
      },
      selectionToObject(blockId, start, end, typeId = 'note') {
        if (readOnly || end <= start) return;
        const runs = readRuns(blockId);
        const title = displayTextOf(runs).slice(start, end).replace(/\s+/g, ' ').trim();
        if (title === '') return;
        void ws
          .create({ typeId, title })
          .then((created) => {
            const mention = atomicRun('mention', created.id, created.title || title);
            this.saveRuns(blockId, replaceRange(runs, start, end, mention), start + displayOf(mention).length);
            appRef.current.toast(t.editor.createdObject(title));
          })
          .catch(() => appRef.current.toast(t.toast.error));
      },
      selectionLinkObject(blockId, start, end, targetId, targetTitle) {
        if (readOnly || end <= start) return;
        const runs = readRuns(blockId);
        const mention = atomicRun('mention', targetId, targetTitle);
        this.saveRuns(blockId, replaceRange(runs, start, end, mention), start + displayOf(mention).length);
      },
      selectionToMath(blockId, start, end) {
        if (readOnly || end <= start) return;
        const runs = readRuns(blockId);
        const latex = displayTextOf(runs).slice(start, end).trim();
        if (latex === '') return;
        const mathRun: Run = { text: MATH_GLYPH, type: 'math', latex };
        this.saveRuns(blockId, replaceRange(runs, start, end, mathRun), start + displayOf(mathRun).length);
      },
      copyMarkdown(blockId) {
        const block = liveBlocks().find((candidate) => idOf(candidate) === blockId);
        if (!block) return;
        const md = blockToMarkdown(block, readRuns(blockId));
        void navigator.clipboard?.writeText(md);
        appRef.current.toast(t.actions.copied);
      },
      toggleGroup(blockId) {
        if (readOnly) return;
        void commit((current) => {
          const index = indexOf(current, blockId);
          if (index < 0) return null;
          const blk = current[index];
          if (!blk) return null;
          const hasGroup = asString(blk['group_id']) !== '';
          return editFields(current, index, { group_id: hasGroup ? '' : freshId() });
        }).then(applyResult);
      },
      setEmbedViewMode(blockId, viewMode) {
        if (readOnly) return;
        void commit((current) => {
          const index = indexOf(current, blockId);
          if (index < 0) return null;
          return editFields(current, index, { view_mode: viewMode });
        }).then(applyResult);
      },
      embedToInline(blockId) {
        if (readOnly) return;
        void commit((current) => {
          const index = indexOf(current, blockId);
          if (index < 0) return null;
          const blk = current[index];
          if (!blk) return null;
          const targetId = asString(blk['object_id']);
          if (targetId === '') return null;
          const target = ws.get(targetId);
          const mention = atomicRun('mention', targetId, target?.title || t.editor.untitled);
          const next = [...current];
          next[index] = {
            id: blockId,
            type: 'paragraph',
            text: displayOf(mention),
            runs: [mention],
          } as Block;
          return { blocks: next, focus: { id: blockId, start: displayOf(mention).length } };
        }).then(applyResult);
      },
      trashReferencedObject(targetId) {
        if (readOnly || targetId === '') return;
        void ws.trash(targetId).then(() => appRef.current.toast(t.toast.saved));
      },
      insertAfter(blockId, type) {
        void commit((current) => {
          const index = indexOf(current, blockId);
          if (index < 0) return null;
          return insertAfter(current, index, type);
        }).then(applyResult);
      },
      appendBlock(type) {
        void commit((current) => appendBlock(current, type)).then(applyResult);
      },
      pasteUrl(blockId, start, end, url) {
        const rect = window.getSelection()?.getRangeAt(0).getBoundingClientRect();
        const root = listRef.current?.querySelector<HTMLElement>(`[data-text-root="${attr(blockId)}"]`);
        const box = rect && rect.height > 0 ? rect : root?.getBoundingClientRect();
        // Below the caret, or above it when the menu would run off the bottom of the window.
        const top = box ? box.top : 0;
        const bottom = box ? box.bottom : 0;
        const below = bottom + 6;
        const anchor = {
          x: Math.max(8, Math.min(box ? box.left : 0, window.innerWidth - PASTE_MENU_WIDTH - 8)),
          y: below + PASTE_MENU_HEIGHT > window.innerHeight ? Math.max(8, top - PASTE_MENU_HEIGHT - 6) : below,
        };
        const runs = replaceRange(readRuns(blockId), start, end, { text: url, href: url });
        this.saveRuns(blockId, runs, start + url.length);
        setPasteMenu({ blockId, start, end: start + url.length, url, anchor });
      },
      pasteImages(blockId, files) {
        if (readOnly || files.length === 0) return;
        void (async () => {
          const uploaded: string[] = [];
          for (const file of files) {
            const assetId = await uploadImageAsset(ws, file);
            uploaded.push(assetId);
          }
          if (uploaded.length === 0) return;
          const result = await commit((current) => {
            const index = blockId ? indexOf(current, blockId) : current.length - 1;
            return placeImageBlocks(current, index, uploaded);
          });
          applyResult(result);
          appRef.current.toast(t.toast.saved);
        })().catch(() => {
          appRef.current.toast(t.toast.error);
        });
      },
      addAudio(assetId, seconds) {
        if (readOnly) return;
        void commit((current) => appendAudioBlock(current, assetId, seconds)).then(applyResult);
      },
      pasteBlocks(blockId, start, end, pasted) {
        if (readOnly || pasted.length === 0) return;
        const currentRuns = readRuns(blockId);
        void commit((current) => {
          const index = indexOf(current, blockId);
          if (index < 0) return null;
          const synced = editFields(current, index, { runs: currentRuns }).blocks;
          return splicePastedBlocks(synced, index, start, end, pasted);
        }).then(applyResult);
      },
      dragBlock(blockId, event) {
        const list = listRef.current;
        if (!list || readOnly) return;
        const current = liveBlocks();
        const index = indexOf(current, blockId);
        if (index < 0) return;
        // The grip of a group's first member carries the whole group; the others move alone.
        const run = groupRun(current, index);
        const whole = run !== null && run.start === index;
        const ids = whole
          ? current.slice(run.start, run.end).map(idOf)
          : [blockId, ...childIndices(current, index).map((at) => idOf(current[at] as Block))];
        startBlockDrag({
          event,
          list,
          ids,
          level: levelOf(current[index] as Block),
          onDrop: ({ beforeId, level }) => {
            void commit((latest) => {
              const from = indexOf(latest, blockId);
              if (from < 0) return null;
              const to = beforeId === null ? latest.length : indexOf(latest, beforeId);
              if (to < 0) return null;
              const now = whole ? groupRun(latest, from) : null;
              return now ? moveRun(latest, now.start, now.end, to, level) : moveSubtree(latest, from, to, level);
            }).then(applyResult);
          },
        });
      },

      undo() {
        if (readOnly) return;
        const activeRoot = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const activeId = activeRoot?.dataset?.['textRoot'] ?? '';
        void commit(
          (current) => {
            const previous = undoRef.current.undo(current);
            if (!previous) return null;
            const target = previous.find((b) => idOf(b) === activeId) ?? previous[previous.length - 1];
            return {
              blocks: previous,
              focus: target && isTextBlock(target)
                ? { id: idOf(target), start: displayTextOf(runsOf(target)).length }
                : undefined,
            };
          },
          { recordUndo: false },
        ).then((result) => {
          resync(true);
          if (result?.focus) focusRequest(result.focus.id, result.focus.start, result.focus.end);
          if (pendingRef.current.size === 0) setSaving(false);
        });
      },
      redo() {
        if (readOnly) return;
        const activeRoot = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const activeId = activeRoot?.dataset?.['textRoot'] ?? '';
        void commit(
          (current) => {
            const next = undoRef.current.redo(current);
            if (!next) return null;
            const target = next.find((b) => idOf(b) === activeId) ?? next[next.length - 1];
            return {
              blocks: next,
              focus: target && isTextBlock(target)
                ? { id: idOf(target), start: displayTextOf(runsOf(target)).length }
                : undefined,
            };
          },
          { recordUndo: false },
        ).then((result) => {
          resync(true);
          if (result?.focus) focusRequest(result.focus.id, result.focus.start, result.focus.end);
          if (pendingRef.current.size === 0) setSaving(false);
        });
      },

      applyMark(blockId, start, end, mark) {
        const base = readRuns(blockId);
        void commit((current) => {
          const index = indexOf(current, blockId);
          if (index < 0) return null;
          return editFields(current, index, { runs: applyMarkToRuns(base, start, end, mark) });
        }).then(() => {
          resync();
          focusRequest(blockId, start, end);
        });
      },
      applyStyle(blockId, start, end, style) {
        const base = readRuns(blockId);
        void commit((current) => {
          const index = indexOf(current, blockId);
          if (index < 0) return null;
          return editFields(current, index, { runs: applyStyleToRuns(base, start, end, style) });
        }).then(() => {
          resync();
          focusRequest(blockId, start, end);
        });
      },
      focusBlock(blockId, start, end) {
        focusRequest(blockId, start, end);
      },
      moveFocus,
      selectGroup(blockId) {
        const current = liveBlocks();
        const run = groupRun(current, indexOf(current, blockId));
        if (!run) return;
        const visible = new Set(visibleIndices(current));
        const members = current.slice(run.start, run.end).filter((_, at) => visible.has(run.start + at)).map(idOf);
        const first = members[0];
        const last = members[members.length - 1];
        if (first !== undefined && last !== undefined) blockModeRef.current.selectRange(first, last);
      },
      selectBlocks(blockId, delta) {
        blockModeRef.current.enter(blockId, delta);
      },

      notify(message) {
        appRef.current.toast(message);
      },
      isBusy,
      hold(input) {
        heldRef.current.push(input);
      },
      isMenuOpen(blockId) {
        return menuBlockRef.current === blockId;
      },
      closeMenu() {
        openMenu(null);
      },
      openMenu,
      openBlockMenu(next) {
        setBlockMenu(next);
      },
      copyLink(blockId) {
        const url = `${window.location.origin}${window.location.pathname}#object=${encodeURIComponent(objectId)}&block=${encodeURIComponent(blockId)}`;
        void navigator.clipboard?.writeText(url);
        appRef.current.toast(t.actions.copied);
      },
      openObject(id) {
        appRef.current.openObject(id);
      },
      objectOf(id) {
        const found = ws.get(id);
        return found ? { title: found.title, typeId: found.type_id } : null;
      },
      blockOf(blockId) {
        return liveBlocks().find((block) => idOf(block) === blockId) ?? null;
      },
      typeLabel(typeId) {
        return ws.typeLabel(typeId, lang);
      },
      tagColor(name) {
        return ws.tagIndex().get(name)?.color ?? 'gray';
      },
    };
  }, [applyResult, commit, focusRequest, isBusy, lang, liveBlocks, objectId, readOnly, resync, structural, t, ws]);

  // Ctrl+V with nothing focused (after a click on an empty spot) lands on <body>, outside the
  // editor's own handlers: an image pasted then still goes into the open page.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (readOnly || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target && target !== document.body && target !== document.documentElement) return;
      // A modal (the new-image dialog) takes its own pastes.
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const images = pastedImages(event.clipboardData);
      if (images.length === 0) return;
      event.preventDefault();
      api.pasteImages(null, images);
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [api, readOnly]);

  // ── Selection toolbar ──────────────────────────────────────────────────────
  useEffect(() => {
    const onSelectionChange = () => {
      const list = listRef.current;
      const active = window.getSelection();
      if (!list || !active || active.rangeCount === 0 || active.isCollapsed) {
        setSelectionInfo(null);
        return;
      }
      const range = active.getRangeAt(0);
      const node = range.commonAncestorContainer;
      const element = node.nodeType === 1 ? (node as HTMLElement) : node.parentElement;
      const root = element?.closest<HTMLElement>('[data-text-root]') ?? null;
      if (!root || !list.contains(root)) {
        setSelectionInfo(null);
        return;
      }
      const offsets = selectionOffsets(root);
      if (!offsets || offsets.start === offsets.end) {
        setSelectionInfo(null);
        return;
      }
      const box = range.getBoundingClientRect();
      const blockId = root.dataset['textRoot'] ?? '';
      setSelectionInfo((prev) => {
        if (prev && prev.blockId === blockId && prev.start === offsets.start && prev.end === offsets.end) return prev;
        return {
          blockId,
          start: offsets.start,
          end: offsets.end,
          anchor: { x: box.left + box.width / 2, y: Math.max(8, box.top - 46) },
        };
      });
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
  }, []);

  // ── Reading mode: flush and repaint from the runs when the page loses focus ──
  useEffect(() => {
    const onHidden = () => {
      if (pendingRef.current.size > 0) {
        void commit((current) => ({ blocks: current })).then(() => setSaving(false));
      }
      if (titleTimer.current !== null) {
        window.clearTimeout(titleTimer.current);
        titleTimer.current = null;
        commitTitle();
      }
      resync();
    };
    window.addEventListener('blur', onHidden);
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      window.removeEventListener('blur', onHidden);
      document.removeEventListener('visibilitychange', onHidden);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commit, resync]);

  // ── Title ──────────────────────────────────────────────────────────────────
  const commitTitle = useCallback(() => {
    const el = titleRef.current;
    if (!el) return;
    const value = (el.textContent ?? '').replace(/\n+/g, ' ').trim();
    const current = ws.get(objectId)?.title ?? '';
    if (value === current) return;
    void ws.patch(objectId, (draft) => {
      draft.title = value;
    });
  }, [objectId, ws]);

  useLayoutEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    if (document.activeElement === el) return;
    const value = object?.title ?? '';
    if ((el.textContent ?? '') !== value) el.textContent = value;
  }, [object?.title]);

  useEffect(
    () => () => {
      if (titleTimer.current !== null) window.clearTimeout(titleTimer.current);
      if (hoverTimer.current !== null) window.clearTimeout(hoverTimer.current);
    },
    [],
  );

  // ── Inline menu picking ────────────────────────────────────────────────────
  const stripTrigger = (target: InlineMenu, run: Run | null): Run[] => {
    const runs = api.readRuns(target.blockId);
    const from = target.start;
    const to = target.start + target.query.length + 1;
    return replaceRange(runs, from, to, run);
  };

  const pickSlash = (target: InlineMenu, command: { type: string; level?: number }) => {
    const runs = stripTrigger(target, null);
    if (command.type === 'group') {
      api.saveRuns(target.blockId, runs, target.start);
      api.toggleGroup(target.blockId);
      api.closeMenu();
      return;
    }
    const options: ConvertOptions = {};
    if (command.level !== undefined) options.level = command.level;
    api.convert(target.blockId, command.type, options, runs);
    api.closeMenu();
  };

  const pickSlashCreateObject = (target: InlineMenu, typeId: string) => {
    const without = stripTrigger(target, null);
    api.closeMenu();
    void app.requestCreate(typeId, {
      onCreated: (created) => {
        const mode = typeId === WEB_TYPE ? 'wide' : 'link';
        void commit((current) => {
          const index = current.findIndex((candidate) => idOf(candidate) === target.blockId);
          if (index < 0) return null;
          return placeCard(current, index, without, embedBlock(created.id, mode));
        }).then(applyResult);
      },
    });
  };

  const insertAtomic = (target: InlineMenu, run: Run) => {
    const runs = stripTrigger(target, run);
    api.saveRuns(target.blockId, runs, target.start + displayOf(run).length);
    api.closeMenu();
  };

  const pickMention = (target: InlineMenu, targetId: string, title: string) => {
    const without = stripTrigger(target, null);
    // Capacities-style: `@Object` on an otherwise empty block inserts a standalone link block;
    // inside existing text it inserts an inline mention.
    if (displayTextOf(without).trim() === '') {
      api.closeMenu();
      const obj = ws.get(targetId);
      const mode = obj?.type_id === WEB_TYPE ? 'wide' : 'link';
      void commit((current) => {
        const index = current.findIndex((candidate) => idOf(candidate) === target.blockId);
        if (index < 0) return null;
        return placeCard(current, index, [], embedBlock(targetId, mode));
      }).then(applyResult);
      return;
    }
    insertAtomic(target, atomicRun('mention', targetId, title));
  };

  const pickAtType = (target: InlineMenu, slug: string) => {
    const token = `@${slug}/`;
    const runs = stripTrigger(target, { text: token });
    api.saveRuns(target.blockId, runs, target.start + token.length);
    api.openMenu({ ...target, query: `${slug}/` });
  };

  const pickDate = (target: InlineMenu, iso: string, hasTime = false) => {
    const run: Run = { text: iso, date: iso };
    if (hasTime || iso.includes('T')) run['has_time'] = true;
    insertAtomic(target, run);
  };

  const pickCreate = (target: InlineMenu, typeId: string, titleOverride?: string) => {
    const title = (titleOverride ?? target.query).trim();
    api.closeMenu();
    void app.requestCreate(typeId, {
      title,
      onCreated: (created) => {
        pickMention(target, created.id, created.title || t.editor.untitled);
      },
    });
  };

  // ── Paste a URL as… ────────────────────────────────────────────────────────
  const ensureWebLink = (url: string) => ensureAndEnrichWebLink(ws, url);

  const pickPaste = (state: PasteMenuState, mode: PasteUrlMode) => {
    setPasteMenu(null);
    if (mode === 'link') return;
    const runs = api.readRuns(state.blockId);
    // The text moved on since the paste (another edit, a remote merge): leave it alone.
    if (displayTextOf(sliceRuns(runs, state.start, state.end)) !== state.url) return;
    const without = replaceRange(runs, state.start, state.end, null);
    if (mode === 'remove') {
      api.saveRuns(state.blockId, without, state.start);
      return;
    }
    void ensureWebLink(state.url)
      .then((link) => {
        if (mode === 'mention') {
          const run = atomicRun('mention', link.id, link.title || state.url);
          api.saveRuns(state.blockId, replaceRange(runs, state.start, state.end, run), state.start + displayOf(run).length);
          return;
        }
        const card = mode === 'bookmark' ? bookmarkBlock(state.url, link.id) : embedBlock(link.id, mode);
        void commit((current) => {
          const index = current.findIndex((candidate) => idOf(candidate) === state.blockId);
          if (index < 0) return null;
          return placeCard(current, index, without, card);
        }).then(applyResult);
      })
      .catch(() => app.toast(t.toast.error));
  };

  // ── Hover preview ──────────────────────────────────────────────────────────
  const showPreview = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>(
      '[data-object-id],[data-tag-name],[data-date]',
    );
    if (hoverTimer.current !== null) window.clearTimeout(hoverTimer.current);
    if (!target) {
      // Leaving a mention for plain text hides the card; a short delay avoids flicker.
      hoverTimer.current = window.setTimeout(() => setPreview(null), 140);
      return;
    }
    const box = target.getBoundingClientRect();
    const anchor = { x: Math.min(box.left, window.innerWidth - 300), y: box.bottom + 8 };
    const objectIdAttr = target.getAttribute('data-object-id');
    const tagName = target.getAttribute('data-tag-name');
    const date = target.getAttribute('data-date');
    hoverTimer.current = window.setTimeout(() => {
      if (objectIdAttr !== null && objectIdAttr !== '') setPreview({ kind: 'mention', objectId: objectIdAttr, anchor });
      else if (tagName !== null && tagName !== '') setPreview({ kind: 'tag', name: tagName, anchor });
      else if (date !== null && date !== '') setPreview({ kind: 'date', date, anchor });
    }, 220);
  };

  const hidePreview = () => {
    if (hoverTimer.current !== null) window.clearTimeout(hoverTimer.current);
    setPreview(null);
  };

  const onListClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    const mention = target.closest<HTMLElement>('[data-object-id]');
    if (mention) {
      const id = mention.getAttribute('data-object-id');
      if (id !== null && id !== '') api.openObject(id);
      return;
    }
    const tag = target.closest<HTMLElement>('[data-tag-name]');
    if (tag) {
      const name = tag.getAttribute('data-tag-name');
      if (name !== null && name !== '') app.openView('tag', name);
      return;
    }
    const date = target.closest<HTMLElement>('[data-date]');
    if (date) {
      const iso = (date.getAttribute('data-date') ?? '').slice(0, 10);
      if (iso !== '') {
        void ws.ensureDaily(iso).then((daily) => {
          api.openObject(daily.id);
        });
      }
    }
  };

  if (!object) {
    return (
      <div className="editor-page">
        <div className="loading">{t.views.noResults}</div>
      </div>
    );
  }

  const tags = Array.isArray(object.properties['tags'])
    ? (object.properties['tags'] as Json[]).filter((tag): tag is string => typeof tag === 'string')
    : [];
  const tagIndex = ws.tagIndex();
  const firstId = rows[0] ? idOf(rows[0].block) : null;
  // A daily note keeps its ISO date as title (spec); the page shows it the way people read it.
  const journalDay =
    object.type_id === 'journal' && /^\d{4}-\d{2}-\d{2}$/.test(object.title) ? object.title : null;
  const isToday = journalDay !== null && journalDay === localDate(new Date());
  const coverAsset = object.type_id !== 'image' && object.type_id !== 'audio' ? assetIdOfObject(object) : '';
  const imageAsset = object.type_id === 'image' ? mediaAssetIdOfObject(object) : '';
  const audioAsset = object.type_id === 'audio' ? mediaAssetIdOfObject(object) : '';
  const isImageLightbox = object.type_id === 'image' && imageAsset !== '';
  const isWebObject = object.type_id === WEB_TYPE && asString(object.properties['url']).trim() !== '';
  const setCoverAsset = (assetId: string | null) => {
    void ws.patch(objectId, (draft) => {
      const nextProps = { ...draft.properties };
      if (assetId) nextProps['cover'] = { asset_id: assetId };
      else delete nextProps['cover'];
      draft.properties = nextProps;
    });
    setCoverOpen(false);
  };
  const uploadCover = async (file: File) => {
    try {
      const assetId = await uploadImageAsset(ws, file);
      setCoverAsset(assetId);
      app.toast(t.toast.saved);
    } catch {
      app.toast(t.toast.error);
    }
  };

  return (
    <EditorContext.Provider value={api}>
      <div
        className="editor-page"
        data-object={objectId}
        onPaste={(event) => {
          if (readOnly || event.defaultPrevented) return;
          const target = event.target as HTMLElement | null;
          if (target?.closest('input, textarea, .editor-title, [data-text-root]')) return;
          const images = pastedImages(event.clipboardData);
          if (images.length > 0) {
            event.preventDefault();
            api.pasteImages(null, images);
          }
        }}
        onDragOver={(event) => {
          if (readOnly) return;
          if (event.dataTransfer?.types.includes('Files')) {
            event.preventDefault();
          }
        }}
        onDrop={(event) => {
          if (readOnly) return;
          const images = extractClipboardImages(event.dataTransfer);
          if (images.length > 0) {
            event.preventDefault();
            api.pasteImages(null, images);
          }
        }}
        onKeyDown={(event) => {
          // A block already handled it (its own undo/redo): running it again would skip a step.
          if (event.defaultPrevented) return;
          if (blockMode.onKeyDown(event)) return;
          if ((event.metaKey || event.ctrlKey) && !event.altKey) {
            const k = event.key.toLowerCase();
            if (event.shiftKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
              const row = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-block]');
              const blockId = row?.dataset['block'];
              if (blockId && !readOnly) {
                event.preventDefault();
                api.move(blockId, event.key === 'ArrowUp' ? -1 : 1);
              }
              return;
            }
            if (k === 'g' && !event.shiftKey) {
              const row = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-block]');
              const blockId = row?.dataset['block'];
              if (blockId && !readOnly) {
                event.preventDefault();
                api.toggleGroup(blockId);
              }
              return;
            }
            if (k === 'z') {
              event.preventDefault();
              if (event.shiftKey) api.redo();
              else api.undo();
            } else if (k === 'y' && !event.shiftKey) {
              event.preventDefault();
              api.redo();
            }
          }
        }}
      >
        {readOnly ? (
          <div className="editor-banner">
            <span>{t.trash.title}</span>
            <button type="button" className="button" onClick={() => void ws.restore(objectId)}>
              {t.actions.restore}
            </button>
          </div>
        ) : null}

        <div
          className={`editor-stage${isImageLightbox ? ' is-image-stage' : ''}${isWebObject && webSplitOpen ? ' is-web-split' : ''}`}
        >
          {isImageLightbox ? (
            <ImageViewer
              object={object}
              assetId={imageAsset}
              notesOpen={imageNotesOpen}
              onToggleNotes={() => setImageNotesOpen((o) => !o)}
            />
          ) : null}

          {isWebObject && webSplitOpen ? (
            <WeblinkSplitPane object={object} onClose={() => setWebSplitOpen(false)} />
          ) : null}

          {!isImageLightbox || imageNotesOpen ? (
            <div className="editor-scroll">
              <div className={`editor-doc${wideLayout ? ' is-wide' : ''}`}>
            <header className="editor-head">
              <div className="editor-type">
                <TypeChip typeId={object.type_id} size={18} />
                {journalDay ? (
                  <span className="editor-kicker">
                    {isToday ? <span>{t.actions.today}</span> : null}
                    <span>{t.views.weekN(isoWeek(journalDay))}</span>
                    <span>{formatDay(journalDay, lang, { weekday: undefined, year: 'numeric' })}</span>
                  </span>
                ) : (
                  <span>{ws.typeLabel(object.type_id, lang)}</span>
                )}
                <span className="editor-status" data-saving={saving ? 'true' : 'false'}>
                  {saving ? <span className="saving-dot" /> : <Icon name="check" size={12} />}
                  {saving ? t.editor.saving : t.editor.saved}
                </span>
                {readOnly ? null : <VoiceNoteButton />}
                <AppearanceButton
                  object={object}
                  wideLayout={wideLayout}
                  onToggleWide={() => setWideLayout((w) => !w)}
                  onOpenCover={() => setCoverOpen((open) => !open)}
                  showDesc={descOpen || asString(object.properties['summary']) !== ''}
                  onToggleDesc={() => setDescOpen((d) => !d)}
                  showAliases={aliasesOpen || (Array.isArray(object.properties['aliases']) && object.properties['aliases'].length > 0)}
                  onToggleAliases={() => setAliasesOpen((a) => !a)}
                  readOnly={readOnly}
                />
                <OutlineFloat
                  object={object}
                  blocks={blocks}
                  onJumpBlock={(bid) => {
                    const row = listRef.current?.querySelector<HTMLElement>(`[data-block="${attr(bid)}"]`);
                    row?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    api.focusBlock(bid, 0);
                  }}
                />
                <ObjectMenu objectId={objectId} />
              </div>

              <div className="tag-row">
                {tags.map((name) => (
                  <HeaderTag
                    key={name}
                    name={name}
                    color={tagIndex.get(name)?.color ?? 'gray'}
                    onRemove={() => void ws.removeTag(objectId, name)}
                    onClick={() => app.openView('tag', name)}
                  />
                ))}
                <span className="tag-add-wrap">
                  <button type="button" className="tag-add" onClick={() => setTagOpen((open) => !open)}>
                    <Icon name="plus" size={12} /> {t.actions.addTag}
                  </button>
                  {tagOpen ? <TagPicker objectId={objectId} onClose={() => setTagOpen(false)} /> : null}
                </span>
                {!readOnly && object.type_id !== 'image' ? (
                  <span className="tag-add-wrap">
                    <button type="button" className="tag-add" onClick={() => setCoverOpen((open) => !open)}>
                      <Icon name="image" size={12} /> {coverAsset !== '' ? t.editor.changeCover : t.editor.addCover}
                    </button>
                    {coverOpen ? (
                      <div className="cover-picker" role="dialog" aria-label={t.editor.addCover}>
                        <label className="cover-picker-btn">
                          <Icon name="upload" size={13} />
                          <span>{t.editor.uploadImage}</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="sr-only"
                            onChange={(event) => {
                              const file = event.target.files?.[0];
                              event.target.value = '';
                              if (file) void uploadCover(file);
                            }}
                          />
                        </label>
                        {coverAsset !== '' ? (
                          <button type="button" className="cover-picker-btn is-danger" onClick={() => setCoverAsset(null)}>
                            <Icon name="trash" size={13} />
                            <span>{t.editor.removeCover}</span>
                          </button>
                        ) : null}
                        {ws.ofType('image').length > 0 ? (
                          <>
                            <div className="cover-picker-label">{t.editor.pickFromVault}</div>
                            <div className="cover-picker-grid">
                              {ws
                                .ofType('image')
                                .slice(0, 12)
                                .map((img) => {
                                  const aid = assetIdOfObject(img);
                                  if (aid === '') return null;
                                  return (
                                    <button
                                      key={img.id}
                                      type="button"
                                      className="cover-picker-thumb"
                                      title={img.title || t.blocks.image}
                                      onClick={() => setCoverAsset(aid)}
                                    >
                                      <AssetImage
                                        assetId={aid}
                                        alt={img.title || t.blocks.image}
                                        className="card-thumb"
                                        fallback={<Orb kind="image" size={24} />}
                                      />
                                    </button>
                                  );
                                })}
                            </div>
                          </>
                        ) : null}
                      </div>
                    ) : null}
                  </span>
                ) : null}
              </div>

              {coverAsset !== '' ? (
                <div className="editor-cover">
                  <AssetImage
                    assetId={coverAsset}
                    alt={object.title || t.editor.untitled}
                    className="editor-cover-img"
                    fallback={<Orb kind="image" size={44} />}
                  />
                </div>
              ) : null}

              {journalDay ? (
                <h1 className="editor-title editor-title-day">
                  {capitalize(formatDay(journalDay, lang, { month: 'long', weekday: 'long' }))}
                </h1>
              ) : null}
              <div className="editor-title-row">
                {asString(object.properties['icon']) !== '' ? (
                  <span className="editor-obj-icon" aria-hidden="true">
                    {asString(object.properties['icon'])}
                  </span>
                ) : null}
                <h1
                  hidden={journalDay !== null}
                  ref={titleRef}
                  className="editor-title"
                  contentEditable={!readOnly}
                  suppressContentEditableWarning
                  spellCheck
                  role="textbox"
                  aria-label={t.editor.untitled}
                  data-placeholder={t.editor.untitled}
                  onInput={() => {
                    if (titleTimer.current !== null) window.clearTimeout(titleTimer.current);
                    titleTimer.current = window.setTimeout(() => {
                      titleTimer.current = null;
                      commitTitle();
                    }, 220);
                  }}
                  onBlur={commitTitle}
                  onPaste={(event) => {
                    event.preventDefault();
                    // An image pasted while the caret is in the title goes into the page, not nowhere.
                    const images = pastedImages(event.clipboardData);
                    if (images.length > 0) {
                      api.pasteImages(null, images);
                      return;
                    }
                    const plain = event.clipboardData.getData('text/plain').replace(/\r?\n+/g, ' ');
                    if (plain !== '') document.execCommand('insertText', false, plain);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === 'ArrowDown') {
                      event.preventDefault();
                      commitTitle();
                      if (firstId) api.focusBlock(firstId, 0);
                      else api.appendBlock();
                    }
                    if (event.key === 'Escape') {
                      event.preventDefault();
                      const el = titleRef.current;
                      if (el && object) el.textContent = object.title;
                      el?.blur();
                    }
                  }}
                />
              </div>

              {descOpen || asString(object.properties['summary']) !== '' ? (
                <input
                  className="editor-summary-input"
                  disabled={readOnly}
                  placeholder={t.editor.descriptionPlaceholder}
                  defaultValue={asString(object.properties['summary'])}
                  onBlur={(event) => {
                    const val = event.target.value.trim();
                    void ws.patch(objectId, (draft) => {
                      const next = { ...draft.properties };
                      if (val === '') delete next['summary'];
                      else next['summary'] = val;
                      draft.properties = next;
                    });
                  }}
                />
              ) : null}

              {aliasesOpen || (Array.isArray(object.properties['aliases']) && object.properties['aliases'].length > 0) ? (
                <input
                  className="editor-aliases-input"
                  disabled={readOnly}
                  placeholder={t.editor.aliasesPlaceholder}
                  defaultValue={
                    Array.isArray(object.properties['aliases'])
                      ? object.properties['aliases'].filter((x): x is string => typeof x === 'string').join(', ')
                      : ''
                  }
                  onBlur={(event) => {
                    const list = event.target.value
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean);
                    void ws.patch(objectId, (draft) => {
                      const next = { ...draft.properties };
                      if (list.length === 0) delete next['aliases'];
                      else next['aliases'] = list;
                      draft.properties = next;
                    });
                  }}
                />
              ) : null}

              {isWebObject ? (
                <WeblinkHero
                  object={object}
                  splitOpen={webSplitOpen}
                  onToggleSplit={() => setWebSplitOpen((s) => !s)}
                />
              ) : null}

              {object.type_id === 'audio' && audioAsset !== '' ? (
                <AudioHero object={object} assetId={audioAsset} />
              ) : null}

              {!journalDay ? (
                <ErrorBoundary lang={lang} key={object.id}>
                  <PropertyHeader object={object} readOnly={readOnly} />
                </ErrorBoundary>
              ) : null}
            </header>

            {object.type_id === 'collection' ? <CollectionView object={object} readOnly={readOnly} /> : null}
            {object.type_id === 'whiteboard' ? <BoardView object={object} readOnly={readOnly} /> : null}

            <div
              className="block-list"
              ref={listRef}
              tabIndex={-1}
              data-block-mode={blockMode.active ? 'true' : undefined}
              onMouseDown={blockMode.onMouseDown}
              onMouseOver={showPreview}
              onMouseLeave={hidePreview}
              onClick={onListClick}
            >
              {rowElements}
              <button type="button" className="block-tail" onClick={() => api.appendBlock()} aria-label={t.editor.addBlock}>
                <Icon name="plus" size={14} />
              </button>
            </div>
              </div>
            </div>
          ) : null}
        </div>

        {menu ? (
          <InlineMenus
            menu={menu}
            onSlash={(command) => pickSlash(menu, command)}
            onSlashCreateObject={(typeId) => pickSlashCreateObject(menu, typeId)}
            onMention={(id, title) => pickMention(menu, id, title)}
            onPickType={(slug) => pickAtType(menu, slug)}
            onDate={(iso, hasTime) => pickDate(menu, iso, hasTime)}
            onTag={(name) => insertAtomic(menu, atomicRun('tag', name, name))}
            onCreate={(typeId, titleOverride) => pickCreate(menu, typeId, titleOverride)}
            onClose={() => api.closeMenu()}
          />
        ) : null}

        {blockMenu ? <BlockActionsMenu state={blockMenu} onClose={() => setBlockMenu(null)} /> : null}

        {pasteMenu ? (
          <PasteUrlMenu
            anchor={pasteMenu.anchor}
            onPick={(mode) => pickPaste(pasteMenu, mode)}
            onClose={() => setPasteMenu(null)}
          />
        ) : null}

        {selection ? <SelectionToolbar info={selection} onClose={() => setSelectionInfo(null)} /> : null}

        {blockMode.active ? (
          <BlockSelectionBar
            count={blockMode.ids.length}
            readOnly={readOnly}
            onCopy={() => void blockMode.copy(false)}
            onDuplicate={blockMode.duplicate}
            onGroup={blockMode.group}
            onMove={(target) => void blockMode.moveTo(target)}
            onDelete={blockMode.remove}
            onClear={blockMode.clear}
          />
        ) : null}

        {preview ? <HoverCard preview={preview} onClose={() => setPreview(null)} /> : null}
      </div>
    </EditorContext.Provider>
  );
}

// ── Helpers ─────────────────────────────────────────────────────────────────

/** Size of the paste menu (six 36 px rows plus padding), to keep it inside the window. */
const PASTE_MENU_WIDTH = 300;
const PASTE_MENU_HEIGHT = 236;

/** A URL just pasted as a link at [start, end) of a block, waiting for the menu's choice. */
interface PasteMenuState {
  blockId: string;
  start: number;
  end: number;
  url: string;
  anchor: { x: number; y: number };
}

/** Same props as `BlockRow`'s memo compares, so a cached element is exactly what it would keep. */
function sameRow(a: Row, b: Row): boolean {
  return a.sig === b.sig && a.group === b.group && a.first === b.first && a.hidden === b.hidden;
}

function readBlocks(object: WireObject | undefined): Block[] {
  const raw = object?.properties['blocks'];
  return Array.isArray(raw) ? (raw as Block[]) : [];
}

/** Visible rows with the signature memo uses and the position of each `group_id` run. */
function buildRows(blocks: Block[]): Row[] {
  const visible = visibleIndices(blocks);
  const rows: Row[] = [];
  for (let at = 0; at < visible.length; at += 1) {
    const index = visible[at];
    if (index === undefined) continue;
    const block = blocks[index];
    if (!block) continue;
    const groupId = asString(block['group_id']);
    let group: GroupPosition = 'none';
    if (groupId !== '') {
      const previous = at > 0 ? blocks[visible[at - 1] ?? -1] : undefined;
      const next = at + 1 < visible.length ? blocks[visible[at + 1] ?? -1] : undefined;
      const before = previous !== undefined && asString(previous['group_id']) === groupId;
      const after = next !== undefined && asString(next['group_id']) === groupId;
      group = before && after ? 'middle' : before ? 'end' : after ? 'start' : 'single';
    }
    rows.push({ block, sig: JSON.stringify(block), group, first: at === 0, hidden: hiddenChildCount(blocks, index) });
  }
  return rows;
}

/** Attribute selector fragment of an id (ids are hex and never carry quotes). */
function attr(id: string): string {
  return id.replace(/["\\]/g, '\\$&');
}


function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function blockToMarkdown(block: Block, runs: readonly Run[]): string {
  const inline = runs
    .map((run) => {
      if (asString(run.type) === 'math') return `$${asString(run.latex)}$`;
      if (asString(run.object_id) !== '') return `[[${asString(run.text).replace(/^@/, '')}]]`;
      if (run.tag_id !== undefined || run.tag_name !== undefined) return `#${asString(run.tag_name).replace(/^#/, '')}`;
      if (asString(run.date) !== '') return asString(run.date).replace('T', ' ');
      let out = asString(run.text);
      if (run.code) out = `\`${out}\``;
      if (run.bold) out = `**${out}**`;
      if (run.italic) out = `*${out}*`;
      if (run.strike) out = `~~${out}~~`;
      if (asString(run.href) !== '') out = `[${out}](${asString(run.href)})`;
      return out;
    })
    .join('');
  const indent = '  '.repeat(levelOf(block));
  const type = asString(block['type']);
  if (type === 'heading') return `${'#'.repeat(Math.min(4, Math.max(1, Number(block['level']) || 1)))} ${inline}`;
  if (type === 'bullet_list') return `${indent}- ${inline}`;
  if (type === 'numbered_list') return `${indent}${Number(block['number']) || 1}. ${inline}`;
  if (type === 'todo') return `${indent}- [${block['checked'] === true ? 'x' : ' '}] ${inline}`;
  if (type === 'quote' || type === 'callout') return `${indent}> ${inline}`;
  if (type === 'code') return `\`\`\`${asString(block['language'])}\n${inline}\n\`\`\``;
  if (type === 'divider') return '---';
  return `${indent}${inline}`;
}
