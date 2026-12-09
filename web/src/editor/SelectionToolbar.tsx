// The dark toolbar over a text selection: marks, colors, link and mention.

import { useMemo, useState } from 'react';
import { Orb } from '../components/Primitives';
import { Icon, TypeChip } from '../components/Icon';
import { STANDARD_PALETTE, typeLabel } from '../core/model/typedef';
import { useApp } from '../state/app';
import { useEditor } from './context';
import { inkOf, washOf } from './richText';
import { fold, orbOf } from './blockCatalog';

// ── Selection toolbar ───────────────────────────────────────────────────────

export interface SelectionInfo {
  blockId: string;
  start: number;
  end: number;
  anchor: { x: number; y: number };
}

export function SelectionToolbar({ info, onClose }: { info: SelectionInfo; onClose: () => void }) {
  const api = useEditor();
  const app = useApp();
  const ws = app.ws;
  const t = api.t;
  const [panel, setPanel] = useState<'none' | 'color' | 'link' | 'toObject' | 'linkObject'>('none');
  const [href, setHref] = useState('https://');
  const [search, setSearch] = useState('');

  const objectTypes = useMemo(() => {
    if (!ws) return [];
    return [...ws.customTypes(), ...ws.standardTypes()].filter(
      (def) => def.id !== 'tag' && def.id !== 'set' && def.id !== 'image' && def.id !== 'audio' && def.id !== 'pdf' && def.id !== 'web',
    );
  }, [ws]);

  const matchingObjects = useMemo(() => {
    if (!ws || panel !== 'linkObject') return [];
    const needle = fold(search.trim());
    return ws
      .all()
      .filter((object) => {
        if (object.trashed_at !== '' || object.properties['is_template'] === true) return false;
        if (needle === '') return true;
        return fold(object.title).includes(needle);
      })
      .sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1))
      .slice(0, 8);
  }, [ws, panel, search]);

  const mark = (name: 'bold' | 'italic' | 'underline' | 'strike' | 'code' | 'highlight') => {
    api.applyMark(info.blockId, info.start, info.end, name);
    onClose();
  };

  const flipUp = info.anchor.y > window.innerHeight - 260;

  return (
    <div
      className="selection-toolbar anim-pop"
      data-flip={flipUp ? 'true' : undefined}
      style={{
        left: Math.max(210, Math.min(info.anchor.x, window.innerWidth - 210)),
        top: info.anchor.y,
      }}
      role="toolbar"
      aria-label={t.actions.edit}
      onMouseDown={(event) => {
        if ((event.target as HTMLElement).tagName !== 'INPUT') event.preventDefault();
      }}
    >
      <button type="button" className="sel-button" title={t.editor.selection.bold} aria-label={t.editor.selection.bold} onClick={() => mark('bold')}>
        <Icon name="bold" size={15} stroke={2.25} />
      </button>
      <button type="button" className="sel-button" title={t.editor.selection.italic} aria-label={t.editor.selection.italic} onClick={() => mark('italic')}>
        <Icon name="italic" size={15} />
      </button>
      <button type="button" className="sel-button" title={t.editor.selection.underline} aria-label={t.editor.selection.underline} onClick={() => mark('underline')}>
        <Icon name="underline" size={15} />
      </button>
      <button type="button" className="sel-button" title={t.editor.selection.strike} aria-label={t.editor.selection.strike} onClick={() => mark('strike')}>
        <Icon name="strike" size={15} />
      </button>
      <button type="button" className="sel-button" title={t.editor.selection.code} aria-label={t.editor.selection.code} onClick={() => mark('code')}>
        <Icon name="code" size={15} />
      </button>
      <button
        type="button"
        className="sel-button"
        title={t.editor.selection.math}
        aria-label={t.editor.selection.math}
        onClick={() => {
          api.selectionToMath(info.blockId, info.start, info.end);
          onClose();
        }}
      >
        <Icon name="math" size={15} />
      </button>
      <span className="sel-divider" aria-hidden="true" />
      <button
        type="button"
        className="sel-button"
        title={t.editor.selection.link}
        aria-label={t.editor.selection.link}
        onClick={() => setPanel(panel === 'link' ? 'none' : 'link')}
      >
        <Icon name="link" size={15} />
      </button>
      <button
        type="button"
        className="sel-button"
        title={t.editor.selection.color}
        aria-label={t.editor.selection.color}
        onClick={() => setPanel(panel === 'color' ? 'none' : 'color')}
      >
        <Icon name="color" size={15} />
      </button>
      <button
        type="button"
        className="sel-button"
        title={t.editor.selection.highlight}
        aria-label={t.editor.selection.highlight}
        onClick={() => mark('highlight')}
      >
        <Icon name="highlight" size={15} />
      </button>
      <span className="sel-divider" aria-hidden="true" />
      <button
        type="button"
        className="sel-button"
        title={t.editor.selection.linkObject}
        aria-label={t.editor.selection.linkObject}
        onClick={() => {
          setSearch('');
          setPanel(panel === 'linkObject' ? 'none' : 'linkObject');
        }}
      >
        @
      </button>
      <button
        type="button"
        className="sel-button sel-button-text"
        title={t.editor.selection.toObject}
        onClick={() => setPanel(panel === 'toObject' ? 'none' : 'toObject')}
      >
        {t.editor.selection.toObject}
      </button>
      {panel === 'color' ? (
        <div className="sel-panel sel-panel-colors">
          <div className="sel-panel-label">{t.editor.selection.color}</div>
          <div className="sel-swatch-row">
            {STANDARD_PALETTE.map((name) => (
              <button
                key={`fg-${name}`}
                type="button"
                className="color-swatch"
                style={{ background: 'transparent', color: inkOf(name), borderColor: 'var(--border)' }}
                aria-label={`${t.editor.selection.color} ${name}`}
                title={name}
                onClick={() => {
                  api.applyStyle(info.blockId, info.start, info.end, { text_color: name });
                  onClose();
                }}
              >
                A
              </button>
            ))}
            <button
              type="button"
              className="color-swatch color-swatch-plain"
              aria-label={`${t.editor.selection.color} ${t.actions.remove}`}
              onClick={() => {
                api.applyStyle(info.blockId, info.start, info.end, { text_color: '' });
                onClose();
              }}
            >
              ×
            </button>
          </div>
          <div className="sel-panel-label">{t.editor.selection.bgColor}</div>
          <div className="sel-swatch-row">
            {STANDARD_PALETTE.map((name) => (
              <button
                key={`bg-${name}`}
                type="button"
                className="color-swatch"
                style={{ background: washOf(name), color: inkOf(name) }}
                aria-label={`${t.editor.selection.bgColor} ${name}`}
                title={name}
                onClick={() => {
                  api.applyStyle(info.blockId, info.start, info.end, { bg_color: name });
                  onClose();
                }}
              >
                A
              </button>
            ))}
            <button
              type="button"
              className="color-swatch color-swatch-plain"
              aria-label={`${t.editor.selection.bgColor} ${t.actions.remove}`}
              onClick={() => {
                api.applyStyle(info.blockId, info.start, info.end, { bg_color: '' });
                onClose();
              }}
            >
              ×
            </button>
          </div>
        </div>
      ) : null}
      {panel === 'toObject' ? (
        <div className="sel-panel sel-panel-list">
          <div className="sel-panel-label">{t.editor.slashCreateObject}</div>
          {objectTypes.map((def) => (
            <button
              key={def.id}
              type="button"
              className="menu-item"
              onClick={() => {
                api.selectionToObject(info.blockId, info.start, info.end, def.id);
                onClose();
              }}
            >
              <TypeChip typeId={def.id} size={18} />
              <span className="menu-title">{typeLabel(def, api.lang)}</span>
            </button>
          ))}
        </div>
      ) : null}
      {panel === 'linkObject' ? (
        <div className="sel-panel sel-panel-list">
          <input
            className="sel-input"
            value={search}
            autoFocus
            placeholder={t.nav.searchPlaceholder}
            aria-label={t.editor.selection.linkObject}
            onChange={(event) => setSearch(event.target.value)}
          />
          {matchingObjects.length === 0 ? <div className="menu-empty">{t.views.noResults}</div> : null}
          {matchingObjects.map((obj) => (
            <button
              key={obj.id}
              type="button"
              className="menu-item"
              onClick={() => {
                api.selectionLinkObject(info.blockId, info.start, info.end, obj.id, obj.title || t.editor.untitled);
                onClose();
              }}
            >
              <Orb kind={orbOf(obj.type_id)} size={10} />
              <span className="menu-title">{obj.title || t.editor.untitled}</span>
              <span className="menu-hint">{ws?.typeLabel(obj.type_id, api.lang)}</span>
            </button>
          ))}
        </div>
      ) : null}
      {panel === 'link' ? (
        <div className="sel-panel sel-panel-link">
          <input
            className="sel-input"
            value={href}
            aria-label={t.editor.selection.link}
            placeholder={t.editor.selection.link}
            onChange={(event) => setHref(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              const clean = href.trim();
              if (clean !== '') api.applyStyle(info.blockId, info.start, info.end, { href: clean });
              onClose();
            }}
          />
          <button
            type="button"
            className="sel-button"
            aria-label={t.actions.insert}
            title={t.actions.insert}
            onClick={() => {
              const clean = href.trim();
              if (clean !== '') api.applyStyle(info.blockId, info.start, info.end, { href: clean });
              onClose();
            }}
          >
            ↵
          </button>
        </div>
      ) : null}
    </div>
  );
}
