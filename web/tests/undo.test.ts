import { describe, expect, it } from 'vitest';
import { UndoStack } from '../src/editor/undo';

describe('UndoStack', () => {
  it('undoes and redoes snapshots and clears redo on new edits', () => {
    const stack = new UndoStack<string>(3);
    expect(stack.canUndo).toBe(false);
    expect(stack.canRedo).toBe(false);

    stack.push('v1');
    stack.push('v2');
    expect(stack.undo('v3')).toBe('v2');
    expect(stack.undo('v2')).toBe('v1');
    expect(stack.undo('v1')).toBeNull();

    expect(stack.redo('v1')).toBe('v2');
    stack.push('v2b');
    expect(stack.canRedo).toBe(false);
    expect(stack.redo('v2b')).toBeNull();
  });

  it('caps history at the configured limit', () => {
    const stack = new UndoStack<number>(2);
    stack.push(1);
    stack.push(2);
    stack.push(3);
    expect(stack.undo(4)).toBe(3);
    expect(stack.undo(3)).toBe(2);
    expect(stack.undo(2)).toBeNull();
  });
});
