import { useEffect, useRef, type ReactNode } from 'react';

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

export function Orb({
  kind = 'note',
  size = 28,
  label,
}: {
  kind?: OrbKind;
  size?: number;
  label?: string;
}) {
  const key: OrbKind = kind === 'tag' ? 'note' : kind === 'task' ? 'project' : kind === 'habit' ? 'journal' : kind === 'image' || kind === 'pdf' || kind === 'file' || kind === 'set' || kind === 'canvas' ? 'note' : kind;
  return (
    <span
      className={`orb orb-${key}`}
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
  onPrimary,
  onSecondary,
  secondaryLabel,
}: {
  label: string;
  onPrimary: () => void;
  onSecondary: (anchor: HTMLElement) => void;
  secondaryLabel: string;
}) {
  return (
    <span className="split-button">
      <button type="button" className="split-main" onClick={onPrimary}>
        {label}
      </button>
      <button
        type="button"
        className="split-caret"
        aria-label={secondaryLabel}
        title={secondaryLabel}
        onClick={(event) => onSecondary(event.currentTarget)}
      >
        ▾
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
          <IconButton label="Cerrar" onClick={onClose}>
            ×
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
  const style: React.CSSProperties = anchor
    ? { position: 'fixed', left: anchor.x, top: anchor.y }
    : { position: 'absolute' };
  if (width) style.width = width;
  if (align === 'end') style.right = 0;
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
