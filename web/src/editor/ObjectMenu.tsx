// The `⋯` menu of the editor header, like desktop's object menu: pin, copy link, duplicate and
// move to trash. Moving to trash asks first and lists the objects that link here (desktop's
// trash popup), since those links stop pointing at a live object.

import { useState } from 'react';
import { Modal, Popover } from '../components/Primitives';
import { Icon, TypeChip } from '../components/Icon';
import { isFixedType } from '../core/merge/merge';
import { useApp, useWorkspace } from '../state/app';
import { anchorOf } from './Menus';

/** How many linking objects the trash dialog lists (desktop shows six). */
const BACKLINKS_SHOWN = 6;

export function ObjectMenu({ objectId }: { objectId: string }) {
  const app = useApp();
  const ws = useWorkspace();
  const { t } = app;
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);
  const [confirmTrash, setConfirmTrash] = useState(false);
  const object = ws.get(objectId);
  if (!object) return null;

  const pinned = object.properties['pinned'] === true;
  const isTemplate = object.properties['is_template'] === true;
  const close = () => setAnchor(null);

  return (
    <span className="editor-object-menu-wrap">
      <button
        type="button"
        className="icon-button editor-object-menu"
        aria-label={t.editor.objectMenu}
        title={t.editor.objectMenu}
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        // The popover closes on any outside mousedown; this button toggles it on click instead.
        onMouseDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          if (anchor) return close();
          const box = anchorOf(event.currentTarget);
          setAnchor({ x: Math.max(8, box.x - 220), y: box.y });
        }}
      >
        <Icon name="more" size={16} />
      </button>

      {anchor ? (
        <Popover anchor={anchor} onClose={close} width={250}>
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              close();
              void ws.togglePinned(objectId);
            }}
          >
            <Icon name={pinned ? 'unpin' : 'pinned'} size={15} />
            {pinned ? t.editor.unpin : t.editor.pin}
          </button>
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              close();
              const url = `${window.location.origin}${window.location.pathname}#object=${encodeURIComponent(objectId)}`;
              void navigator.clipboard?.writeText(url);
              app.toast(t.actions.copied);
            }}
          >
            <Icon name="link" size={15} />
            {t.editor.copyObjectLink}
          </button>
          <button
            type="button"
            className="menu-item"
            disabled={isFixedType(object.type_id)}
            onClick={() => {
              close();
              void ws.duplicate(objectId).then((copy) => {
                if (!copy) return;
                app.openObject(copy.id);
                app.toast(t.editor.objectDuplicated);
              });
            }}
          >
            <Icon name="copy" size={15} />
            {t.editor.duplicateObject}
          </button>
          <button
            type="button"
            className="menu-item"
            disabled={isFixedType(object.type_id)}
            onClick={() => {
              close();
              if (isTemplate) {
                void ws.patch(objectId, (obj) => {
                  delete obj.properties['is_template'];
                });
                app.toast(app.lang === 'es' ? 'Quitado de plantillas' : 'Removed from templates');
              } else {
                // Release 74: Save as template copies content & properties while leaving the original intact.
                void ws.duplicate(objectId).then(async (copy) => {
                  if (!copy) return;
                  await ws.patch(copy.id, (obj) => {
                    obj.properties['is_template'] = true;
                  });
                  app.toast(app.lang === 'es' ? 'Guardado como plantilla' : 'Saved as template');
                });
              }
            }}
          >
            <Icon name="spark" size={15} />
            {isTemplate
              ? app.lang === 'es'
                ? 'Quitar de plantillas'
                : 'Remove from templates'
              : app.lang === 'es'
                ? 'Guardar como plantilla'
                : 'Save as template'}
          </button>
          {object.trashed_at === '' ? (
            <>
              <div className="menu-separator" />
              <button
                type="button"
                className="menu-item is-danger"
                onClick={() => {
                  close();
                  setConfirmTrash(true);
                }}
              >
                <Icon name="trash" size={15} />
                {t.editor.moveToTrash}
              </button>
            </>
          ) : null}
        </Popover>
      ) : null}

      {confirmTrash ? <TrashDialog objectId={objectId} onClose={() => setConfirmTrash(false)} /> : null}
    </span>
  );
}

function TrashDialog({ objectId, onClose }: { objectId: string; onClose: () => void }) {
  const app = useApp();
  const ws = useWorkspace();
  const { t } = app;
  const title = ws.get(objectId)?.title || t.editor.untitled;
  const backlinks = ws
    .backlinks(objectId)
    .map((id) => ws.get(id))
    .filter((linked) => linked !== undefined && linked.trashed_at === '');

  return (
    <Modal
      title={backlinks.length > 0 ? t.editor.trashWarningTitle : t.editor.moveToTrash}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="button" data-variant="ghost" onClick={onClose}>
            {t.actions.cancel}
          </button>
          <button
            type="button"
            className="button"
            data-variant="danger"
            onClick={() => {
              onClose();
              void ws.trash(objectId).then(() => app.toast(t.toast.deleted));
            }}
          >
            {t.editor.moveToTrash}
          </button>
        </>
      }
    >
      <p className="trash-dialog-text">
        {backlinks.length > 0 ? t.editor.trashWarningBody(backlinks.length) : t.editor.trashConfirmBody(title)}
      </p>
      {backlinks.length > 0 ? (
        <ul className="trash-dialog-list">
          {backlinks.slice(0, BACKLINKS_SHOWN).map((linked) => (
            <li key={linked!.id}>
              <TypeChip typeId={linked!.type_id} size={16} />
              <span className="trash-dialog-title">{linked!.title || t.editor.untitled}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </Modal>
  );
}
