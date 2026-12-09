// The visible rows of the editor: which blocks show (collapsed toggles hide their children),
// the signature the row memo compares and where each block sits inside its `group_id` run.

import type { Block } from '../core/model/doc';
import { asString } from '../core/model/wire';
import type { WireObject } from '../core/model/wireobject';
import { hiddenChildCount, visibleIndices } from './blockops';
import type { GroupPosition } from './BlockRow';

export interface Row {
  block: Block;
  sig: string;
  group: GroupPosition;
  first: boolean;
  hidden: number;
}

/** Same props as `BlockRow`'s memo compares, so a cached element is exactly what it would keep. */
export function sameRow(a: Row, b: Row): boolean {
  return a.sig === b.sig && a.group === b.group && a.first === b.first && a.hidden === b.hidden;
}

export function readBlocks(object: WireObject | undefined): Block[] {
  const raw = object?.properties['blocks'];
  return Array.isArray(raw) ? (raw as Block[]) : [];
}

/** Visible rows with the signature memo uses and the position of each `group_id` run. */
export function buildRows(blocks: Block[]): Row[] {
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
