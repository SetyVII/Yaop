// Markdown of blocks: copy as Markdown (the editor API's `toMarkdown`) and the Markdown export
// in Settings. The other direction,
// markdown pasted into blocks, is in `paste.ts`.

import type { Block } from '../core/model/doc';
import type { Run } from '../core/model/spans';
import { asString } from '../core/model/wire';
import { levelOf } from './blockops';
import { runsOf } from './runs';

export function blockToMarkdown(block: Block, runs: readonly Run[]): string {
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

/** Markdown body of one object: one paragraph per block with content, a blank line between. */
export function blocksToMarkdown(blocks: readonly Block[]): string[] {
  const lines: string[] = [];
  for (const block of blocks) {
    const markdown = blockToMarkdown(block, runsOf(block));
    if (markdown.trim() === '') continue;
    lines.push(markdown, '');
  }
  return lines;
}
