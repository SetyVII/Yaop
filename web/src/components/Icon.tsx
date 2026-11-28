// One icon vocabulary for the whole client: semantic names mapped to Lucide (the set ElevenLabs
// UI ships with). Views ask for "calendar" or "split", never for a glyph or a library name, so
// swapping a drawing touches this file only. Bundled, never fetched (product §18).

import {
  AlignLeft,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  AtSign,
  AudioLines,
  Bold,
  BookOpen,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Circle,
  CircleCheck,
  CircleDashed,
  Code,
  Columns2,
  Command,
  Copy,
  CornerDownLeft,
  Download,
  Ellipsis,
  ExternalLink,
  Eye,
  EyeOff,
  FilePlus2,
  FileText,
  Filter,
  Focus,
  FolderKanban,
  Globe,
  GripVertical,
  Hash,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Highlighter,
  History,
  Image,
  Inbox,
  Italic,
  KeyRound,
  Keyboard,
  Kanban,
  Languages,
  LayoutGrid,
  Library,
  Link2,
  List,
  ListOrdered,
  Lock,
  LogOut,
  Maximize2,
  Mic,
  Minus,
  Moon,
  Network,
  NotebookPen,
  Palette,
  PanelLeft,
  PanelRight,
  Pause,
  Pencil,
  Pin,
  PinOff,
  Play,
  Plus,
  QrCode,
  Quote,
  RefreshCw,
  Repeat2,
  Rows3,
  Search,
  Settings,
  ShieldCheck,
  Sigma,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Square,
  SquareCheckBig,
  StickyNote,
  Strikethrough,
  Sun,
  Table2,
  Tag,
  Trash2,
  Type,
  Underline,
  Upload,
  User,
  Waypoints,
  X,
  type LucideIcon,
} from 'lucide-react';

const ICONS = {
  // navigation
  today: Sun,
  calendar: CalendarDays,
  tasks: SquareCheckBig,
  habits: Repeat2,
  inbox: Inbox,
  library: Library,
  pinned: Pin,
  sets: LayoutGrid,
  tags: Hash,
  graph: Network,
  canvas: Waypoints,
  trash: Trash2,
  settings: Settings,
  search: Search,
  lock: Lock,
  logout: LogOut,
  sun: Sun,
  moon: Moon,
  sidebar: PanelLeft,
  inspector: PanelRight,
  split: Columns2,
  back: ChevronLeft,
  forward: ChevronRight,
  arrowLeft: ArrowLeft,
  arrowRight: ArrowRight,
  arrowUp: ArrowUp,
  arrowDown: ArrowDown,
  unpin: PinOff,
  turnIntoObject: FilePlus2,
  open: ArrowUpRight,
  external: ExternalLink,
  expand: Maximize2,
  focus: Focus,
  history: History,
  command: Command,
  enter: CornerDownLeft,
  vaultSwitch: ChevronsUpDown,
  // actions
  plus: Plus,
  close: X,
  check: Check,
  checkCircle: CircleCheck,
  more: Ellipsis,
  caret: ChevronDown,
  chevron: ChevronRight,
  grip: GripVertical,
  copy: Copy,
  edit: Pencil,
  filter: Filter,
  sort: ArrowUpDown,
  options: SlidersHorizontal,
  view: Eye,
  eyeOff: EyeOff,
  sync: RefreshCw,
  download: Download,
  upload: Upload,
  spark: Sparkles,
  // blocks
  paragraph: Type,
  h1: Heading1,
  h2: Heading2,
  h3: Heading3,
  h4: Heading4,
  bullet: List,
  numbered: ListOrdered,
  todo: Square,
  toggle: ChevronRight,
  quote: Quote,
  callout: StickyNote,
  code: Code,
  math: Sigma,
  divider: Minus,
  table: Table2,
  kanban: Kanban,
  list: Rows3,
  gallery: LayoutGrid,
  bold: Bold,
  italic: Italic,
  underline: Underline,
  strike: Strikethrough,
  highlight: Highlighter,
  color: Palette,
  link: Link2,
  inlineText: AlignLeft,
  mention: AtSign,
  play: Play,
  pause: Pause,
  // object kinds
  note: NotebookPen,
  journal: CalendarDays,
  project: FolderKanban,
  book: BookOpen,
  web: Globe,
  person: User,
  task: SquareCheckBig,
  habit: Repeat2,
  image: Image,
  audio: AudioLines,
  pdf: FileText,
  file: FileText,
  set: LayoutGrid,
  tag: Tag,
  mic: Mic,
  stop: Square,
  // security & devices
  shield: ShieldCheck,
  key: KeyRound,
  qr: QrCode,
  device: Smartphone,
  keyboard: Keyboard,
  language: Languages,
  circle: Circle,
  dashed: CircleDashed,
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof ICONS;

export function Icon({
  name,
  size = 16,
  stroke = 1.75,
  className,
  label,
}: {
  name: IconName;
  size?: number;
  stroke?: number;
  className?: string;
  label?: string;
}) {
  const Drawing = ICONS[name];
  return (
    <Drawing
      size={size}
      strokeWidth={stroke}
      absoluteStrokeWidth={false}
      className={className ? `icon ${className}` : 'icon'}
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? 'img' : undefined}
      focusable="false"
    />
  );
}

/** The YAOP mark: a black rounded tile holding a white rounded square (design, row 1). */
export function YaopMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="yaop-mark">
      <rect width="32" height="32" rx="9" fill="var(--cta-bg)" />
      <rect x="10" y="10" width="12" height="12" rx="3.2" fill="var(--cta-fg)" />
    </svg>
  );
}

const TYPE_ICON: Record<string, IconName> = {
  note: 'note',
  journal: 'journal',
  project: 'project',
  book: 'book',
  web: 'web',
  person: 'person',
  task: 'task',
  habit: 'habit',
  image: 'image',
  audio: 'audio',
  pdf: 'pdf',
  file: 'file',
  set: 'set',
  collection: 'set',
  tag: 'tag',
  canvas: 'canvas',
  whiteboard: 'canvas',
};

const TYPE_TONE: Record<string, string> = {
  note: 'note',
  journal: 'journal',
  project: 'project',
  book: 'book',
  web: 'web',
  person: 'person',
  task: 'task',
  habit: 'habit',
  image: 'image',
  audio: 'audio',
  pdf: 'pdf',
  file: 'pdf',
  set: 'set',
  collection: 'set',
  tag: 'tag',
  canvas: 'canvas',
  whiteboard: 'canvas',
};

export function typeIconName(typeId: string | undefined): IconName {
  return (typeId && TYPE_ICON[typeId]) || 'note';
}

export function typeTone(typeId: string | undefined): string {
  return (typeId && TYPE_TONE[typeId]) || 'note';
}

/** ElevenLabs-style tinted squircle holding the object type's SVG icon. */
export function TypeChip({
  typeId,
  size = 20,
}: {
  typeId: string | undefined;
  size?: number;
}) {
  const tone = typeTone(typeId);
  const iconSize = Math.max(10, Math.round(size * 0.6));
  const radius = Math.max(4, Math.round(size * 0.3));
  return (
    <span
      className={`type-chip type-chip-${tone}`}
      style={{ width: size, height: size, borderRadius: radius }}
      aria-hidden="true"
    >
      <Icon name={typeIconName(typeId)} size={iconSize} stroke={2} />
    </span>
  );
}
