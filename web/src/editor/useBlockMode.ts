// Block mode of the editor page (`docs/keyboard.md` §4.2–4.4): whole blocks selected, no caret.
//
// The selection is an anchor and a cursor row; the rows in between are highlighted through a
// `data-selected` attribute so the memoised rows never re-render for it. Every change goes through
// the page's single writer (`commit`); "Move to…" writes the target object first and the source
// second, so a failed second write never loses blocks.

import { useCallback, useEffect, useMemo, useState, type KeyboardEvent, type MouseEvent, type RefObject } from 'react';
import type { Block } from '../core/model/doc';
import type { Run } from '../core/model/spans';
import type { Workspace } from '../state/workspace';
import { appendBlock, editFields, idOf, isTextBlock, renumber, visibleIndices, type BlocksResult } from './blockops';
import { appendMoved, duplicateSelected, rangeIds, removeSelected, stepRow, takeBlocks, toggleGroupSelected } from './blockselect';
import { atomicRun, displayTextOf, runsOf } from './runs';

export interface BlockSelection {
  anchor: string;
  cursor: string;
}

export interface BlockModeDeps {
  ws: Workspace;
  objectId: string;
  readOnly: boolean;
  blocks: Block[];
  listRef: RefObject<HTMLDivElement | null>;
  liveBlocks: () => Block[];
  commit: (change: (current: Block[]) => BlocksResult | null) => Promise<BlocksResult | null>;
  applyResult: (result: BlocksResult | null) => void;
  focusRequest: (id: string, start: number, end?: number) => void;
  clearUndo: () => void;
  toast: (message: string) => void;
  untitled: string;
  messages: { moved: (n: number, title: string) => string; copied: (n: number) => string; error: string };
  toMarkdown: (block: Block, runs: readonly Run[]) => string;
  /** Saves what is still being typed (the debounced edit of the focused block). */
  flushAll: () => void;
}

export type MoveTarget = { kind: 'object'; id: string } | { kind: 'new'; typeId?: string };

export function useBlockMode(deps: BlockModeDeps) {
  const { ws, objectId, readOnly, blocks, listRef, liveBlocks, commit, applyResult, focusRequest } = deps;
  const [sel, setSel] = useState<BlockSelection | null>(null);

  // A new object starts with no selection.
  useEffect(() => setSel(null), [objectId]);

  const ids = useMemo(() => (sel ? rangeIds(blocks, sel.anchor, sel.cursor) : []), [blocks, sel]);
  const selected = useMemo(() => new Set(ids), [ids]);

  // A selected block that disappeared (deleted elsewhere, synced away) ends block mode.
  useEffect(() => {
    if (sel && ids.length === 0) setSel(null);
  }, [sel, ids.length]);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    for (const row of Array.from(list.querySelectorAll<HTMLElement>('[data-block]'))) {
      const on = selected.has(row.dataset['block'] ?? '');
      if (on) row.setAttribute('data-selected', 'true');
      else row.removeAttribute('data-selected');
    }
  });

  const focusList = useCallback(() => {
    const active = document.activeElement as HTMLElement | null;
    if (active && listRef.current?.contains(active)) active.blur();
    window.getSelection()?.removeAllRanges();
    listRef.current?.focus({ preventScroll: true });
  }, [listRef]);

  const scrollTo = useCallback(
    (id: string) => {
      listRef.current?.querySelector<HTMLElement>(`[data-block="${id}"]`)?.scrollIntoView({ block: 'nearest' });
    },
    [listRef],
  );

  const select = useCallback(
    (next: BlockSelection | null) => {
      setSel(next);
      if (next) {
        focusList();
        scrollTo(next.cursor);
      }
    },
    [focusList, scrollTo],
  );

  /** Esc (delta 0) or Shift+↑/↓ at a text edge. */
  const enter = useCallback(
    (blockId: string, delta: -1 | 0 | 1) => {
      deps.flushAll();
      select({ anchor: blockId, cursor: delta === 0 ? blockId : stepRow(liveBlocks(), blockId, delta) });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [liveBlocks, select],
  );

  const clear = useCallback(() => setSel(null), []);

  /** Block mode over a known range (the "Select group" menu entry). */
  const selectRange = useCallback(
    (anchor: string, cursor: string) => {
      deps.flushAll();
      select({ anchor, cursor });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [select],
  );

  /** Leaves block mode with the caret at the end of the cursor block (Enter). */
  const edit = useCallback(() => {
    if (!sel) return;
    const block = liveBlocks().find((candidate) => idOf(candidate) === sel.cursor);
    setSel(null);
    if (!block) return;
    focusRequest(sel.cursor, isTextBlock(block) ? displayTextOf(runsOf(block)).length : -1);
  }, [focusRequest, liveBlocks, sel]);

  const remove = useCallback(() => {
    if (readOnly || selected.size === 0) return;
    const chosen = new Set(selected);
    void commit((current) => removeSelected(current, chosen)).then((result) => {
      applyResult(result ? { blocks: result.blocks } : null);
      // Block mode stays, on the block above what was deleted.
      if (result?.focus) select({ anchor: result.focus.id, cursor: result.focus.id });
      else setSel(null);
    });
  }, [applyResult, commit, readOnly, select, selected]);

  const copy = useCallback(
    async (cut: boolean) => {
      const chosen = liveBlocks().filter((block) => selected.has(idOf(block)));
      if (chosen.length === 0) return;
      const text = chosen.map((block) => deps.toMarkdown(block, runsOf(block))).join('\n');
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        deps.toast(deps.messages.error);
        return;
      }
      if (cut) remove();
      else deps.toast(deps.messages.copied(chosen.length));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [liveBlocks, remove, selected],
  );

  const duplicate = useCallback(() => {
    if (readOnly || selected.size === 0) return;
    const chosen = new Set(selected);
    void commit((current) => duplicateSelected(current, chosen)).then(applyResult);
  }, [applyResult, commit, readOnly, selected]);

  const group = useCallback(() => {
    if (readOnly || selected.size === 0) return;
    const chosen = new Set(selected);
    void commit((current) => toggleGroupSelected(current, chosen)).then(applyResult);
  }, [applyResult, commit, readOnly, selected]);

  /** Moves `chosen` (default: the selection) to the end of an object or into a new note. */
  const moveTo = useCallback(
    async (target: MoveTarget, chosenIds?: ReadonlySet<string>) => {
      const chosen = new Set(chosenIds ?? selected);
      if (readOnly || chosen.size === 0) return;
      if (target.kind === 'object' && target.id === objectId) return;
      try {
        // Whatever is still being typed lands before the blocks are read.
        await commit((current) => ({ blocks: current }));
        const { moved } = takeBlocks(liveBlocks(), chosen);
        if (moved.length === 0) return;
        let targetId: string;
        let title: string;
        if (target.kind === 'new') {
          const texts = moved.map((block) => displayTextOf(runsOf(block)).replace(/\s+/g, ' ').trim());
          title = (texts.find((text) => text !== '') ?? '').slice(0, 80);
          const created = await ws.create({ typeId: target.typeId ?? 'note', title, properties: { blocks: moved } });
          targetId = created.id;
        } else {
          const existing = ws.get(target.id);
          if (!existing) return;
          targetId = existing.id;
          title = existing.title;
          await ws.patch(targetId, (draft) => {
            const raw = draft.properties['blocks'];
            draft.properties = { ...draft.properties, blocks: appendMoved(Array.isArray(raw) ? (raw as Block[]) : [], moved) };
          });
        }
        const result = await commit((current) => {
          const taken = takeBlocks(current, chosen);
          let kept = taken.kept;
          if (target.kind === 'new') {
            const seed = appendBlock([]).blocks;
            const link = editFields(seed, 0, { runs: [atomicRun('mention', targetId, title || deps.untitled)] }).blocks[0] as Block;
            kept = renumber([...kept.slice(0, taken.at), link, ...kept.slice(taken.at)]);
          } else if (kept.length === 0) {
            kept = appendBlock([]).blocks;
          }
          return { blocks: kept };
        });
        // The moved ids now live in the other object: an undo here would bring back copies.
        deps.clearUndo();
        applyResult(result);
        setSel(null);
        deps.toast(deps.messages.moved(moved.length, title || deps.untitled));
      } catch {
        deps.toast(deps.messages.error);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [applyResult, commit, liveBlocks, objectId, readOnly, selected, ws],
  );

  /** Keys while in block mode; true when the key was handled. */
  const onKeyDown = useCallback(
    (event: KeyboardEvent): boolean => {
      if (!sel) return false;
      // The "Move to…" search field types normally.
      if ((event.target as HTMLElement | null)?.closest('input, textarea')) return false;
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key;
      const current = liveBlocks();
      const rows = visibleIndices(current).map((index) => idOf(current[index] as Block));
      const handled = (fn: () => void) => {
        event.preventDefault();
        fn();
        return true;
      };
      if (key === 'Escape') return handled(clear);
      if (key === 'Enter') return handled(edit);
      if (key === 'Delete' || key === 'Backspace') return handled(remove);
      if (key === 'ArrowUp' || key === 'ArrowDown') {
        const next = stepRow(current, sel.cursor, key === 'ArrowUp' ? -1 : 1);
        return handled(() => select(event.shiftKey ? { anchor: sel.anchor, cursor: next } : { anchor: next, cursor: next }));
      }
      if ((key === 'Home' || key === 'End') && rows.length > 0) {
        const id = (key === 'Home' ? rows[0] : rows[rows.length - 1]) as string;
        return handled(() => select(event.shiftKey ? { anchor: sel.anchor, cursor: id } : { anchor: id, cursor: id }));
      }
      if (mod && !event.altKey) {
        const k = key.toLowerCase();
        if (k === 'a' && rows.length > 0) return handled(() => select({ anchor: rows[0] as string, cursor: rows[rows.length - 1] as string }));
        if (k === 'c') return handled(() => void copy(false));
        if (k === 'x') return handled(() => void copy(true));
        if (k === 'd') return handled(duplicate);
        if (k === 'g') return handled(group);
      }
      return false;
    },
    [clear, copy, duplicate, edit, group, liveBlocks, remove, sel, select],
  );

  /** Shift+click on another row extends from the focused block or the current selection. */
  const onMouseDown = useCallback(
    (event: MouseEvent) => {
      const row = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-block]');
      const id = row?.dataset['block'];
      if (event.shiftKey && id) {
        const focused = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-block]')?.dataset['block'];
        const anchor = sel?.anchor ?? focused;
        if (anchor && anchor !== id) {
          event.preventDefault();
          deps.flushAll();
          select({ anchor, cursor: id });
          return;
        }
      }
      if (sel && !(event.target as HTMLElement | null)?.closest('.block-select-bar')) setSel(null);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sel, select],
  );

  return { active: sel !== null, ids, selected, enter, selectRange, clear, copy, remove, duplicate, group, moveTo, onKeyDown, onMouseDown };
}
