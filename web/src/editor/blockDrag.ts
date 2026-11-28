// Dragging blocks by their grip (⋮⋮), the way a block outliner does it:
//
//   - the block and its children lift as a translucent copy that follows the pointer, while the
//     originals stay in place, dimmed;
//   - a line between two blocks shows where they will land; moving the pointer right or left
//     nests or un-nests them, and the line starts at that depth;
//   - near the top or bottom of the scroller the page scrolls by itself;
//   - Escape cancels; a press without movement stays a click (the block menu).
//
// Only DOM bookkeeping lives here. The move itself is `moveSubtree` (pure, tested); the page
// gets one callback with what was dropped, before which block and at which level.

/** Width of one indent level (`.block-content` padding in editor.css). */
export const INDENT_PX = 22;
/** Pointer travel before a press becomes a drag. */
const DRAG_THRESHOLD = 4;
/** Height of the band at the scroller edges that scrolls while dragging. */
const EDGE_PX = 64;
const MAX_SCROLL_STEP = 18;

export interface BlockDrop {
  blockId: string;
  /** Block it lands before (`null`: the end of the document). */
  beforeId: string | null;
  level: number;
}

interface Target {
  beforeId: string | null;
  level: number;
}

/**
 * Starts tracking a press on a block's grip. `list` is the `.block-list`; `ids` are the dragged
 * block and its visible children, in order; `level` is the dragged block's current level.
 */
export function startBlockDrag(options: {
  event: PointerEvent;
  list: HTMLElement;
  ids: string[];
  level: number;
  onDrop: (drop: BlockDrop) => void;
}): void {
  const { event, list, ids, level, onDrop } = options;
  if (event.button !== 0 || ids.length === 0) return;
  const startX = event.clientX;
  const startY = event.clientY;
  const dragged = new Set(ids);
  const scroller = scrollParent(list);
  let pointerX = startX;
  let pointerY = startY;
  let active = false;
  let ghost: HTMLElement | null = null;
  let line: HTMLElement | null = null;
  let grabDX = 0;
  let grabDY = 0;
  let target: Target | null = null;
  let frame = 0;

  const rows = (): HTMLElement[] =>
    Array.from(list.querySelectorAll<HTMLElement>(':scope > [data-block]'));
  const draggedRows = (): HTMLElement[] => rows().filter((row) => dragged.has(row.dataset['block'] ?? ''));

  const begin = () => {
    active = true;
    const sources = draggedRows();
    const first = sources[0];
    if (!first) return;
    const box = first.getBoundingClientRect();
    grabDX = startX - box.left;
    grabDY = startY - box.top;
    ghost = document.createElement('div');
    ghost.className = 'block-drag-ghost';
    ghost.style.width = `${box.width}px`;
    for (const source of sources) {
      const copy = source.cloneNode(true) as HTMLElement;
      copy.removeAttribute('data-block');
      copy.querySelectorAll('[contenteditable]').forEach((node) => node.removeAttribute('contenteditable'));
      copy.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'));
      ghost.append(copy);
      source.classList.add('is-drag-source');
    }
    document.body.append(ghost);
    line = document.createElement('div');
    line.className = 'block-drop-line';
    line.setAttribute('aria-hidden', 'true');
    list.append(line);
    document.body.classList.add('is-dragging-block');
    window.getSelection()?.removeAllRanges();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    frame = requestAnimationFrame(tick);
  };

  const place = () => {
    if (!ghost || !line) return;
    ghost.style.transform = `translate(${pointerX - grabDX}px, ${pointerY - grabDY}px)`;
    target = locate();
    if (!target) {
      line.style.display = 'none';
      return;
    }
    const listBox = list.getBoundingClientRect();
    const anchor = target.beforeId === null ? null : rowOf(target.beforeId);
    const others = rows().filter((row) => !dragged.has(row.dataset['block'] ?? ''));
    const last = others[others.length - 1];
    const y = anchor
      ? anchor.getBoundingClientRect().top
      : last
        ? last.getBoundingClientRect().bottom
        : listBox.top;
    const body = (anchor ?? last ?? list).querySelector<HTMLElement>('.block-body');
    const bodyLeft = body ? body.getBoundingClientRect().left : listBox.left;
    line.style.display = 'block';
    line.style.top = `${y - listBox.top - 1}px`;
    line.style.left = `${bodyLeft - listBox.left + target.level * INDENT_PX}px`;
    line.style.right = '0px';
  };

  const rowOf = (id: string): HTMLElement | null =>
    rows().find((row) => row.dataset['block'] === id) ?? null;

  /** Which gap the pointer is over, and the level the horizontal travel asks for. */
  const locate = (): Target | null => {
    const others = rows().filter((row) => !dragged.has(row.dataset['block'] ?? ''));
    let beforeIndex = others.length;
    for (let at = 0; at < others.length; at += 1) {
      const box = (others[at] as HTMLElement).getBoundingClientRect();
      if (pointerY < box.top + box.height / 2) {
        beforeIndex = at;
        break;
      }
    }
    const above = others[beforeIndex - 1];
    const below = others[beforeIndex];
    // Dropping right where it already is, at the same depth, is no move: hide the line.
    const sources = draggedRows();
    const firstSource = sources[0];
    const lastSource = sources[sources.length - 1];
    const sameGap =
      firstSource !== undefined &&
      (above === undefined || above.nextElementSibling === firstSource) &&
      (below === undefined || lastSource?.nextElementSibling === below);
    const wanted = level + Math.round((pointerX - startX) / INDENT_PX);
    const maxLevel = above ? levelOfRow(above) + 1 : 0;
    const clamped = Math.max(0, Math.min(maxLevel, wanted));
    if (sameGap && clamped === level) return null;
    return { beforeId: below?.dataset['block'] ?? null, level: clamped };
  };

  const tick = () => {
    if (!active) return;
    const box = scroller.getBoundingClientRect();
    let step = 0;
    if (pointerY < box.top + EDGE_PX) step = -Math.ceil(((box.top + EDGE_PX - pointerY) / EDGE_PX) * MAX_SCROLL_STEP);
    else if (pointerY > box.bottom - EDGE_PX)
      step = Math.ceil(((pointerY - (box.bottom - EDGE_PX)) / EDGE_PX) * MAX_SCROLL_STEP);
    if (step !== 0) {
      scroller.scrollTop += step;
      place();
    }
    frame = requestAnimationFrame(tick);
  };

  const onMove = (move: PointerEvent) => {
    pointerX = move.clientX;
    pointerY = move.clientY;
    if (!active) {
      if (Math.hypot(pointerX - startX, pointerY - startY) < DRAG_THRESHOLD) return;
      begin();
    }
    move.preventDefault();
    place();
  };

  const finish = (drop: boolean) => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('keydown', onKey, true);
    if (!active) return;
    active = false;
    cancelAnimationFrame(frame);
    ghost?.remove();
    line?.remove();
    for (const row of list.querySelectorAll('.is-drag-source')) row.classList.remove('is-drag-source');
    document.body.classList.remove('is-dragging-block');
    // The release must not also click the grip (that would open the block menu).
    const swallow = (click: MouseEvent) => {
      click.stopPropagation();
      click.preventDefault();
    };
    window.addEventListener('click', swallow, { capture: true, once: true });
    window.setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
    const blockId = ids[0];
    if (drop && target && blockId !== undefined) onDrop({ blockId, beforeId: target.beforeId, level: target.level });
  };

  const onUp = () => finish(true);
  const onCancel = () => finish(false);
  const onKey = (key: KeyboardEvent) => {
    if (key.key !== 'Escape' || !active) return;
    key.preventDefault();
    key.stopPropagation();
    finish(false);
  };

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  window.addEventListener('keydown', onKey, true);
}

function levelOfRow(row: HTMLElement): number {
  const value = Number.parseInt(row.style.getPropertyValue('--level'), 10);
  return Number.isFinite(value) ? value : 0;
}

function scrollParent(node: HTMLElement): HTMLElement {
  for (let at: HTMLElement | null = node.parentElement; at; at = at.parentElement) {
    const overflow = getComputedStyle(at).overflowY;
    if ((overflow === 'auto' || overflow === 'scroll') && at.scrollHeight > at.clientHeight) return at;
  }
  return document.scrollingElement instanceof HTMLElement ? document.scrollingElement : document.body;
}
