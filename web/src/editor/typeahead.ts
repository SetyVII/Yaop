// Keys typed while a structural edit (Enter, merge, Tab, a conversion) is still saving. The caret
// only moves once the save lands, so without this the letters typed right after Enter would go
// into the old block (or vanish with it). They are held and replayed, in order, where the caret
// lands. Navigation keys are held too, or a Home typed in that gap would move the old caret.

export type HeldInput =
  | { kind: 'text'; data: string }
  | { kind: 'key'; key: HeldKey; shift: boolean };

export type HeldKey = 'Enter' | 'Backspace' | 'Delete' | 'Tab' | NavKey;
type NavKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Home' | 'End';

/** How the browser would move the caret for each navigation key (`Selection.modify`). */
const NAV: Record<NavKey, [direction: 'backward' | 'forward', granularity: 'character' | 'line' | 'lineboundary']> = {
  ArrowLeft: ['backward', 'character'],
  ArrowRight: ['forward', 'character'],
  ArrowUp: ['backward', 'line'],
  ArrowDown: ['forward', 'line'],
  Home: ['backward', 'lineboundary'],
  End: ['forward', 'lineboundary'],
};

const HELD_KEYS = new Set<string>(['Enter', 'Backspace', 'Delete', 'Tab', ...Object.keys(NAV)]);

export function isHeldKey(key: string): key is HeldKey {
  return HELD_KEYS.has(key);
}

/**
 * Replays held input into the focused block until the queue is empty or one of the replayed keys
 * starts another structural edit (`busy()`), which replays the rest when it lands in turn.
 */
export function replayHeld(queue: HeldInput[], busy: () => boolean): void {
  while (queue.length > 0 && !busy()) {
    const root = document.activeElement as HTMLElement | null;
    if (!root || !root.hasAttribute('data-text-root')) {
      queue.length = 0;
      return;
    }
    const item = queue.shift() as HeldInput;
    if (item.kind === 'text') {
      // Fires the native input event, so the block's own handler (markdown, menus, save) runs.
      document.execCommand('insertText', false, item.data);
      continue;
    }
    const event = new KeyboardEvent('keydown', { key: item.key, shiftKey: item.shift, bubbles: true, cancelable: true });
    root.dispatchEvent(event);
    if (event.defaultPrevented) continue;
    if (item.key === 'Backspace') document.execCommand('delete');
    else if (item.key === 'Delete') document.execCommand('forwardDelete');
    else if (item.key in NAV) {
      const [direction, granularity] = NAV[item.key as NavKey];
      window.getSelection()?.modify(item.shift ? 'extend' : 'move', direction, granularity);
    }
  }
}
