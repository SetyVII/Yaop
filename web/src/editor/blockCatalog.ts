// How block and object types read in the editor's menus: the `/` and turn-into commands,
// block icons, markdown hints and the orb of each object type.

import type { Orb } from '../components/Primitives';
import { type IconName } from '../components/Icon';
import type { Shape } from '../i18n';
import type { es } from '../i18n/es';
import type { ConvertOptions } from './blockops';

export interface Command {
  type: string;
  label: string;
  level?: number;
  options?: ConvertOptions;
}

/** The `/` menu, in the order of the design: text, headings, lists, then the blocks. */
export function slashCommands(t: Shape<typeof es>): Command[] {
  return [
    { type: 'paragraph', label: t.blocks.paragraph },
    { type: 'heading', label: t.blocks.heading1, level: 1 },
    { type: 'heading', label: t.blocks.heading2, level: 2 },
    { type: 'heading', label: t.blocks.heading3, level: 3 },
    { type: 'heading', label: t.blocks.heading4, level: 4 },
    { type: 'bullet_list', label: t.blocks.bullet_list },
    { type: 'numbered_list', label: t.blocks.numbered_list },
    { type: 'alphabetic_list', label: t.blocks.alphabetic_list },
    { type: 'roman_list', label: t.blocks.roman_list },
    { type: 'todo', label: t.blocks.todo },
    { type: 'toggle', label: t.blocks.toggle },
    { type: 'quote', label: t.blocks.quote },
    { type: 'callout', label: t.blocks.callout },
    { type: 'group', label: t.blocks.group },
    { type: 'code', label: t.blocks.code },
    { type: 'math', label: t.blocks.math },
    { type: 'divider', label: t.blocks.divider },
    { type: 'table', label: t.blocks.table },
    { type: 'image', label: t.blocks.image },
    { type: 'audio', label: t.blocks.recordAudio },
    { type: 'pdf', label: t.blocks.pdf },
    { type: 'bookmark', label: t.blocks.bookmark },
    { type: 'embed', label: t.blocks.embed },
    { type: 'canvas', label: t.blocks.canvas },
  ];
}

/** Commands of the "turn into" list, without the media cards. */
export function turnCommands(t: Shape<typeof es>, type: string): Command[] {
  return slashCommands(t).filter((command) => {
    if (!['paragraph', 'heading', 'bullet_list', 'numbered_list', 'alphabetic_list', 'roman_list', 'todo', 'toggle', 'quote', 'callout', 'code', 'math', 'divider'].includes(command.type)) {
      return false;
    }
    return command.type !== type;
  });
}

/** Lowercase without diacritics: "/codigo" finds "Código" (Spanish is typed without accents). */
export function fold(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '');
}

export function matches(label: string, type: string, query: string): boolean {
  const needle = fold(query.trim());
  if (needle === '') return true;
  return fold(label).includes(needle) || type.includes(needle);
}

export function blockIcon(type: string, level?: number): IconName {
  switch (type) {
    case 'heading':
      return level === 2 ? 'h2' : level === 3 ? 'h3' : level === 4 ? 'h4' : 'h1';
    case 'bullet_list':
    case 'alphabetic_list':
      return 'bullet';
    case 'numbered_list':
    case 'roman_list':
      return 'numbered';
    case 'todo':
      return 'todo';
    case 'toggle':
      return 'toggle';
    case 'quote':
      return 'quote';
    case 'callout':
      return 'callout';
    case 'group':
      return 'library';
    case 'code':
      return 'code';
    case 'math':
      return 'math';
    case 'divider':
      return 'divider';
    case 'table':
      return 'table';
    case 'image':
      return 'image';
    case 'audio':
      return 'audio';
    case 'pdf':
      return 'pdf';
    case 'bookmark':
      return 'web';
    case 'embed':
      return 'link';
    case 'canvas':
      return 'canvas';
    default:
      return 'paragraph';
  }
}

/** The Markdown shortcut that also creates the block (docs/keyboard.md), shown as a hint. */
export function markdownHint(type: string, level?: number): string {
  switch (type) {
    case 'heading':
      return '#'.repeat(level ?? 1);
    case 'bullet_list':
      return '-';
    case 'numbered_list':
      return '1.';
    case 'todo':
      return '[]';
    case 'quote':
      return '>';
    case 'code':
      return '```';
    case 'divider':
      return '---';
    case 'math':
      return '$$';
    default:
      return '';
  }
}

const ORB_OF_TYPE: Record<string, Parameters<typeof Orb>[0]['kind']> = {
  journal: 'journal',
  project: 'project',
  task: 'project',
  book: 'book',
  web: 'web',
  person: 'person',
  audio: 'audio',
  image: 'image',
  pdf: 'pdf',
  tag: 'tag',
};

export function orbOf(typeId: string) {
  return ORB_OF_TYPE[typeId] ?? 'note';
}
