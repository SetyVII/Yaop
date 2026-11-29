// The bar of block mode (`docs/keyboard.md` §4.4): what can be done with the selected blocks.
// Same actions as the desktop `SelectionBar.qml`, plus "Move to…" (`docs/product.md` §4.4).

import { useState } from 'react';
import { Icon, type IconName } from '../components/Icon';
import { useEditor } from './context';
import { ObjectPicker } from './Menus';
import type { MoveTarget } from './useBlockMode';

export interface BlockSelectionBarProps {
  count: number;
  readOnly: boolean;
  onCopy: () => void;
  onDuplicate: () => void;
  onGroup: () => void;
  onMove: (target: MoveTarget) => void;
  onDelete: () => void;
  onClear: () => void;
}

export function BlockSelectionBar(props: BlockSelectionBarProps) {
  const api = useEditor();
  const t = api.t.editor.blockMode;
  const [picking, setPicking] = useState(false);

  const button = (icon: IconName, label: string, onClick: () => void, danger = false) => (
    <button type="button" className="block-select-button" data-danger={danger ? 'true' : undefined} onClick={onClick}>
      <Icon name={icon} size={14} />
      <span>{label}</span>
    </button>
  );

  return (
    <div className="block-select-bar" role="toolbar" aria-label={t.count(props.count)}>
      <span className="block-select-count">{t.count(props.count)}</span>
      <span className="sel-divider" aria-hidden="true" />
      {button('copy', t.copy, props.onCopy)}
      {!props.readOnly ? (
        <>
          {button('set', t.duplicate, props.onDuplicate)}
          {button('library', t.group, props.onGroup)}
          <span className="block-select-picker">
            {button('turnIntoObject', t.moveTo, () => setPicking(true))}
            {picking ? (
              <ObjectPicker
                exclude={api.objectId}
                create={{
                  label: t.newNote,
                  onCreate: () => {
                    setPicking(false);
                    props.onMove({ kind: 'new' });
                  },
                }}
                onPick={(id) => {
                  setPicking(false);
                  props.onMove({ kind: 'object', id });
                }}
                onClose={() => setPicking(false)}
              />
            ) : null}
          </span>
          {button('trash', t.delete, props.onDelete, true)}
        </>
      ) : null}
      <button type="button" className="block-select-close" aria-label={t.clear} title={t.clear} onClick={props.onClear}>
        <Icon name="close" size={14} />
      </button>
    </div>
  );
}
