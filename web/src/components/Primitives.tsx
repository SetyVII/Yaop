import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { Icon } from './Icon';
import { useT } from '../i18n';

/* Primitives of the ElevenLabs UI kit (docs/design/yaop-elevenlabs.figcraft, Página 2).
   Each one is the smallest thing that matches the design: no state, no data. */

export type OrbKind =
  | 'journal'
  | 'project'
  | 'book'
  | 'audio'
  | 'person'
  | 'web'
  | 'note'
  | 'tag'
  | 'task'
  | 'habit'
  | 'image'
  | 'pdf'
  | 'file'
  | 'set'
  | 'canvas';

const ORB_ALIAS: Partial<Record<OrbKind, OrbKind>> = {
  task: 'project',
  habit: 'journal',
  file: 'pdf',
  set: 'note',
  canvas: 'web',
};

/** The ElevenLabs signature orb: a pastel radial with a soft specular highlight. `live` makes it
 *  breathe (audio playing, sync running); it never moves under prefers-reduced-motion. */
export function Orb({
  kind = 'note',
  size = 28,
  label,
  live = false,
}: {
  kind?: OrbKind;
  size?: number;
  label?: string;
  live?: boolean;
}) {
  const key: OrbKind = ORB_ALIAS[kind] ?? kind;
  return (
    <span
      className={`orb orb-${key}${live ? ' is-live' : ''}${size <= 16 ? ' is-dot' : ''}`}
      style={{ width: size, height: size }}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  );
}

export function Pill({
  children,
  active = false,
  tone = 'neutral',
  as = 'span',
  className = '',
  ...rest
}: {
  children: ReactNode;
  active?: boolean;
  tone?: 'neutral' | 'ok' | 'danger' | 'floating';
  as?: 'span' | 'button';
  className?: string;
} & Record<string, unknown>) {
  const Tag = as as 'span';
  return (
    <Tag
      className={`pill pill-${tone}${active ? ' is-active' : ''} ${className}`.trim()}
      {...rest}
    >
      {children}
    </Tag>
  );
}

export function IconButton({
  children,
  label,
  onClick,
  size = 28,
  disabled,
  className = '',
}: {
  children: ReactNode;
  label: string;
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  size?: number;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={`icon-button ${className}`.trim()}
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      style={{ width: size, height: size }}
    >
      {children}
    </button>
  );
}

export function SplitButton({
  label,
  icon,
  onPrimary,
  onSecondary,
  secondaryLabel,
}: {
  label: string;
  icon?: ReactNode;
  onPrimary: () => void;
  onSecondary: (anchor: HTMLElement) => void;
  secondaryLabel: string;
}) {
  return (
    <span className="split-button">
      <button type="button" className="split-main" onClick={onPrimary}>
        {icon}
        {label}
      </button>
      <button
        type="button"
        className="split-caret"
        aria-label={secondaryLabel}
        title={secondaryLabel}
        onClick={(event) => onSecondary(event.currentTarget)}
      >
        <Icon name="caret" size={14} />
      </button>
    </span>
  );
}

export function TagPill({
  name,
  color = 'gray',
  onClick,
  active = false,
}: {
  name: string;
  color?: string;
  onClick?: () => void;
  active?: boolean;
}) {
  const value = `var(--pal-${color || 'gray'})`;
  const ink = `var(--pal-${color || 'gray'}-ink)`;
  return (
    <button
      type="button"
      className={`tag-pill${active ? ' is-active' : ''}`}
      style={{ background: value, color: ink }}
      onClick={onClick}
    >
      #{name}
    </button>
  );
}

/** Focus trap + Esc for dialogs. Returns the dialog element to attach. */
export function useDialog(onClose: () => void, active = true) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!active) return;
    const node = ref.current;
    const previous = document.activeElement as HTMLElement | null;
    const focusables = () =>
      Array.from(
        node?.querySelectorAll<HTMLElement>(
          'button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])',
        ) ?? [],
      ).filter((el) => !el.hasAttribute('disabled'));
    const first = focusables()[0];
    (first ?? node)?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !node) return;
      const list = focusables();
      if (list.length === 0) return;
      const start = list[0]!;
      const end = list[list.length - 1]!;
      if (event.shiftKey && document.activeElement === start) {
        event.preventDefault();
        end.focus();
      } else if (!event.shiftKey && document.activeElement === end) {
        event.preventDefault();
        start.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      previous?.focus?.();
    };
  }, [active, onClose]);
  return ref;
}

export function Modal({
  title,
  children,
  onClose,
  wide = false,
  footer,
}: {
  title: ReactNode;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
  footer?: ReactNode;
}) {
  const ref = useDialog(onClose);
  const t = useT();
  return (
    <div className="scrim anim-fade" onMouseDown={onClose}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
        tabIndex={-1}
        className={`modal anim-pop${wide ? ' modal-wide' : ''}`}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="modal-header">
          <h2>{title}</h2>
          <IconButton label={t.actions.close} onClick={onClose}>
            <Icon name="close" />
          </IconButton>
        </header>
        <div className="modal-body">{children}</div>
        {footer ? <footer className="modal-footer">{footer}</footer> : null}
      </div>
    </div>
  );
}

export function Popover({
  children,
  onClose,
  anchor,
  align = 'start',
  width,
}: {
  children: ReactNode;
  onClose: () => void;
  anchor?: { x: number; y: number } | null;
  align?: 'start' | 'end';
  width?: number;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number; flipped: boolean } | null>(null);

  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  useLayoutEffect(() => {
    if (!anchor) {
      setPos(null);
      return;
    }
    const el = ref.current;
    if (!el) return;
    const place = () => {
      const margin = 12;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const desiredLeft = align === 'end' ? anchor.x - w : anchor.x;
      const left = Math.max(margin, Math.min(desiredLeft, vw - w - margin));
      let top = anchor.y;
      let flipped = false;
      if (anchor.y + h + margin > vh) {
        const above = anchor.y - h - 8;
        if (above >= margin) {
          top = above;
          flipped = true;
        } else {
          top = Math.max(margin, vh - h - margin);
        }
      } else {
        top = Math.max(margin, anchor.y);
      }
      setPos((prev) =>
        prev && prev.left === left && prev.top === top && prev.flipped === flipped
          ? prev
          : { left, top, flipped },
      );
    };
    place();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
  }, [anchor, align]);

  const style: React.CSSProperties = anchor
    ? {
        position: 'fixed',
        left: pos ? pos.left : anchor.x,
        top: pos ? pos.top : anchor.y,
        transformOrigin: pos?.flipped ? 'bottom left' : 'top left',
      }
    : { position: 'absolute' };
  if (width) style.width = width;
  if (!anchor && align === 'end') style.right = 0;
  return (
    <div ref={ref} className="popover anim-pop" style={style} role="menu">
      {children}
    </div>
  );
}

export function Empty({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <Orb kind="note" size={44} label="" />
      <h3>{title}</h3>
      {hint ? <p>{hint}</p> : null}
      {action}
    </div>
  );
}

/** Segmented control (Galería | Lista | Tabla): the active pill slides between options. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  size = 'md',
}: {
  options: ReadonlyArray<{ value: T; label: ReactNode }>;
  value: T;
  onChange: (value: T) => void;
  label: string;
  size?: 'sm' | 'md';
}) {
  const group = useId();
  return (
    <div className={`segmented segmented-${size}`} role="radiogroup" aria-label={label}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            className={`segmented-option${active ? ' is-active' : ''}`}
            onClick={() => onChange(option.value)}
          >
            {active ? (
              <motion.span
                layoutId={`seg-${group}`}
                className="segmented-thumb"
                transition={{ type: 'spring', stiffness: 520, damping: 40, mass: 0.7 }}
              />
            ) : null}
            <span className="segmented-label">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Keyboard hint chip (⌘K, Esc, ↵). */
export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

function seeded(seed: string, count: number): number[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  const bars: number[] = [];
  for (let i = 0; i < count; i++) {
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    const noise = ((h >>> 0) % 1000) / 1000;
    const envelope = 0.55 + 0.45 * Math.sin((i / count) * Math.PI * 3 + seed.length);
    bars.push(0.18 + 0.82 * noise * envelope);
  }
  return bars;
}

/** ElevenLabs-style waveform: rounded bars, played part in ink, the rest muted. The shape comes
 *  from a seed (the object id) so a note always draws the same wave on every device. */
export function Waveform({
  seed,
  bars = 48,
  progress = 0,
  height = 32,
  playing = false,
  onSeek,
}: {
  seed: string;
  bars?: number;
  progress?: number;
  height?: number;
  playing?: boolean;
  onSeek?: (ratio: number) => void;
}) {
  const values = useMemo(() => seeded(seed, bars), [seed, bars]);
  const gap = 3;
  const width = bars * gap * 1.4;
  const barWidth = gap * 0.8;
  return (
    <svg
      className={`waveform${playing ? ' is-playing' : ''}${onSeek ? ' is-seekable' : ''}`}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      height={height}
      aria-hidden="true"
      onClick={
        onSeek
          ? (event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              onSeek(Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)));
            }
          : undefined
      }
    >
      {values.map((value, index) => {
        const h = Math.max(3, value * height);
        const played = index / bars < progress;
        return (
          <rect
            key={index}
            x={index * gap * 1.4}
            y={(height - h) / 2}
            width={barWidth}
            height={h}
            rx={barWidth / 2}
            className={played ? 'wave-bar is-played' : 'wave-bar'}
            style={{ animationDelay: `${(index % 12) * 60}ms` }}
          />
        );
      })}
    </svg>
  );
}
