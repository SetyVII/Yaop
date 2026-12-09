// The block actions menu (`⋮⋮`): turn into, color, view mode, duplicate, delete.

import { useMemo, useState } from 'react';
import { Popover } from '../components/Primitives';
import { Icon, TypeChip } from '../components/Icon';
import { STANDARD_PALETTE, typeLabel } from '../core/model/typedef';
import { asString } from '../core/model/wire';
import { useApp } from '../state/app';
import type { ConvertOptions } from './blockops';
import { isTextBlock, typeOf } from './blockops';
import { useEditor, type BlockMenuState } from './context';
import { inkOf, washOf } from './richText';
import { type EmbedViewMode } from './weblink';
import { blockIcon, turnCommands } from './blockCatalog';

// ── Block actions menu (`⋮⋮`) ───────────────────────────────────────────────

export function BlockActionsMenu({ state, onClose }: { state: BlockMenuState; onClose: () => void }) {
  const api = useEditor();
  const app = useApp();
  const ws = app.ws;
  const t = api.t;
  const [view, setView] = useState<'root' | 'turn' | 'color' | 'embedView' | 'toObject'>('root');
  const block = api.blockOf(state.blockId);
  const type = block ? typeOf(block) : 'paragraph';
  const isEmbed = type === 'embed' && block !== null && asString(block['object_id']) !== '';
  const embedObjectId = isEmbed ? asString(block['object_id']) : '';
  const currentViewMode = isEmbed ? asString(block['view_mode']) || 'link' : '';
  const grouped = block !== null && asString(block['group_id']) !== '';

  const objectTypes = useMemo(() => {
    if (!ws) return [];
    return [...ws.customTypes(), ...ws.standardTypes()].filter(
      (def) => def.id !== 'tag' && def.id !== 'set' && def.id !== 'image' && def.id !== 'audio' && def.id !== 'pdf' && def.id !== 'web',
    );
  }, [ws]);

  return (
    <div className="menu-host" data-menu-for={state.blockId}>
      <Popover anchor={state.anchor} onClose={onClose} width={250}>
        {view === 'root' ? (
          <div>
            {isEmbed ? (
              <button type="button" className="menu-item" onClick={() => setView('embedView')}>
                <Icon name="gallery" size={15} />
                {t.editor.blockView}
                <Icon name="chevron" size={14} className="shortcut-icon" />
              </button>
            ) : (
              <button type="button" className="menu-item" onClick={() => setView('turn')}>
                <Icon name="paragraph" size={15} />
                {t.editor.turnInto}
                <Icon name="chevron" size={14} className="shortcut-icon" />
              </button>
            )}
            <button type="button" className="menu-item" onClick={() => setView('color')}>
              <Icon name="color" size={15} />
              {t.editor.color}
              <Icon name="chevron" size={14} className="shortcut-icon" />
            </button>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                api.toggleGroup(state.blockId);
                onClose();
              }}
            >
              <Icon name="library" size={15} />
              {grouped ? t.editor.ungroupBlock : t.editor.groupBlock}
              <span className="menu-hint">Ctrl G</span>
            </button>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                onClose();
                if (grouped) api.selectGroup(state.blockId);
                else api.selectBlocks(state.blockId, 0);
              }}
            >
              <Icon name="checkCircle" size={15} />
              {grouped ? t.editor.blockMode.selectGroup : t.editor.blockMode.select}
              {grouped ? null : <span className="menu-hint">Esc</span>}
            </button>
            <div className="menu-separator" />
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                api.duplicate(state.blockId);
                onClose();
              }}
            >
              <Icon name="copy" size={15} />
              {t.editor.duplicateBlock}
            </button>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                api.copyLink(state.blockId);
                onClose();
              }}
            >
              <Icon name="link" size={15} />
              {t.editor.copyLink}
            </button>
            {block && isTextBlock(block) ? (
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  api.copyMarkdown(state.blockId);
                  onClose();
                }}
              >
                <Icon name="code" size={15} />
                {t.editor.copyMarkdown}
              </button>
            ) : null}
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                api.move(state.blockId, -1);
                onClose();
              }}
            >
              <Icon name="arrowUp" size={15} />
              {t.editor.moveUp}
              <span className="menu-hint">{'Ctrl ⇧ ↑'}</span>
            </button>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                api.move(state.blockId, 1);
                onClose();
              }}
            >
              <Icon name="arrowDown" size={15} />
              {t.editor.moveDown}
              <span className="menu-hint">{'Ctrl ⇧ ↓'}</span>
            </button>
            {block && isTextBlock(block) ? (
              <button type="button" className="menu-item" onClick={() => setView('toObject')}>
                <Icon name="turnIntoObject" size={15} />
                {t.editor.turnIntoObject}
                <Icon name="chevron" size={14} className="shortcut-icon" />
              </button>
            ) : null}
            <div className="menu-separator" />
            <button
              type="button"
              className="menu-item is-danger"
              onClick={() => {
                api.remove(state.blockId);
                onClose();
              }}
            >
              <Icon name="trash" size={15} />
              {isEmbed ? t.editor.removeFromNote : t.editor.deleteBlock}
            </button>
            {isEmbed && embedObjectId !== '' ? (
              <button
                type="button"
                className="menu-item is-danger"
                onClick={() => {
                  api.trashReferencedObject(embedObjectId);
                  onClose();
                }}
              >
                <Icon name="trash" size={15} />
                {t.editor.trashObject}
              </button>
            ) : null}
          </div>
        ) : null}

        {view === 'embedView' ? (
          <div>
            <button type="button" className="menu-item" onClick={() => setView('root')}>
              <Icon name="back" size={14} />
              {t.editor.blockView}
            </button>
            <div className="menu-separator" />
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                api.embedToInline(state.blockId);
                onClose();
              }}
            >
              <Icon name="link" size={15} />
              {t.editor.viewInline}
            </button>
            {(
              [
                ['link', t.editor.viewLink],
                ['compact', t.editor.viewCompact],
                ['wide', t.editor.viewWide],
              ] as const satisfies ReadonlyArray<readonly [EmbedViewMode, string]>
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                className="menu-item"
                onClick={() => {
                  api.setEmbedViewMode(state.blockId, mode);
                  onClose();
                }}
              >
                <Icon name={currentViewMode === mode ? 'check' : 'gallery'} size={15} />
                {label}
              </button>
            ))}
          </div>
        ) : null}

        {view === 'toObject' ? (
          <div>
            <button type="button" className="menu-item" onClick={() => setView('root')}>
              <Icon name="back" size={14} />
              {t.editor.turnIntoObject}
            </button>
            <div className="menu-separator" />
            {objectTypes.map((def) => (
              <button
                key={def.id}
                type="button"
                className="menu-item"
                onClick={() => {
                  api.turnIntoObject(state.blockId, def.id);
                  onClose();
                }}
              >
                <TypeChip typeId={def.id} size={18} />
                <span className="menu-title">{typeLabel(def, api.lang)}</span>
              </button>
            ))}
          </div>
        ) : null}

        {view === 'turn' ? (
          <div>
            <button type="button" className="menu-item" onClick={() => setView('root')}>
              <Icon name="back" size={14} />
              {t.editor.turnInto}
            </button>
            <div className="menu-separator" />
            {turnCommands(t, type).map((command) => (
              <button
                key={`${command.type}-${command.level ?? 0}`}
                type="button"
                className="menu-item"
                onClick={() => {
                  const options: ConvertOptions = {};
                  if (command.level !== undefined) options.level = command.level;
                  api.convert(state.blockId, command.type, options);
                  onClose();
                }}
              >
                <span className="menu-icon" aria-hidden="true">
                  <Icon name={blockIcon(command.type, command.level)} size={16} />
                </span>
                {command.label}
              </button>
            ))}
          </div>
        ) : null}

        {view === 'color' ? (
          <div>
            <button type="button" className="menu-item" onClick={() => setView('root')}>
              <Icon name="back" size={14} />
              {t.editor.color}
            </button>
            <div className="menu-separator" />
            <ColorGrid
              onPick={(name) => {
                api.editFields(state.blockId, { block_color: name });
                onClose();
              }}
            />
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                api.editFields(state.blockId, { block_color: '' });
                onClose();
              }}
            >
              {t.actions.remove}
            </button>
          </div>
        ) : null}
      </Popover>
    </div>
  );
}

function ColorGrid({ onPick }: { onPick: (name: string) => void }) {
  const api = useEditor();
  return (
    <div className="color-grid">
      {STANDARD_PALETTE.map((name) => (
        <button
          key={name}
          type="button"
          className="color-swatch"
          style={{ background: washOf(name), color: inkOf(name) }}
          aria-label={`${api.t.editor.color} ${name}`}
          title={name}
          onClick={() => onPick(name)}
        >
          A
        </button>
      ))}
      <button
        type="button"
        className="color-swatch color-swatch-plain"
        aria-label={`${api.t.editor.color} ${api.t.actions.remove}`}
        onClick={() => onPick('')}
      >
        A
      </button>
    </div>
  );
}
