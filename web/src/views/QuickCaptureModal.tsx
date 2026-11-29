// Quick Capture overlay (Capacities Release 74 parity).
// Open with Alt+N (or the topbar lightning button) to capture a note into Today's Daily Note,
// a recent/pinned object, or a new object — or schedule a reminder/task without losing context.

import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal } from '../components/Primitives';
import { Icon, TypeChip } from '../components/Icon';
import { useApp, useWorkspace } from '../state/app';
import { localDate } from '../state/workspace';

type CaptureMode = 'note' | 'reminder';
type TargetMode = 'daily' | 'new' | 'object';

export function QuickCaptureModal() {
  const app = useApp();
  const ws = useWorkspace();
  const isEs = app.lang === 'es';

  const [mode, setMode] = useState<CaptureMode>('note');
  const [target, setTarget] = useState<TargetMode>('daily');
  const [targetObjectId, setTargetObjectId] = useState('');
  const [text, setText] = useState('');
  const [dueDate, setDueDate] = useState(() => localDate(new Date(), app.dayStartsAt));
  const [dueTime, setDueTime] = useState('');
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const recentObjects = useMemo(() => {
    return ws
      .all()
      .filter((o) => o.trashed_at === '' && o.properties['is_template'] !== true && o.type_id !== 'journal' && o.type_id !== 'tag')
      .sort((a, b) => {
        const pa = a.properties['pinned'] === true ? 1 : 0;
        const pb = b.properties['pinned'] === true ? 1 : 0;
        if (pa !== pb) return pb - pa;
        return a.updated_at < b.updated_at ? 1 : -1;
      })
      .slice(0, 12);
  }, [ws, app.version]);

  useEffect(() => {
    if (!app.quickCaptureOpen) return;
    setText('');
    setDueDate(localDate(new Date(), app.dayStartsAt));
    setDueTime('');
    setSaving(false);
    window.setTimeout(() => inputRef.current?.focus(), 20);
  }, [app.quickCaptureOpen, app.dayStartsAt]);

  if (!app.quickCaptureOpen) return null;

  const submit = async () => {
    const clean = text.trim();
    if (!clean || saving) return;
    setSaving(true);
    try {
      if (mode === 'reminder') {
        const due = dueDate ? (dueTime ? `${dueDate}T${dueTime}` : dueDate) : '';
        await ws.create({
          typeId: 'task',
          title: clean,
          properties: {
            status: 'todo',
            ...(due ? { due_date: due } : {}),
          },
        });
        app.toast(isEs ? 'Recordatorio guardado' : 'Reminder saved');
      } else if (target === 'daily') {
        const day = await ws.ensureDaily(localDate(new Date(), app.dayStartsAt));
        await ws.patch(day.id, (obj) => {
          const blocks = Array.isArray(obj.properties['blocks']) ? [...(obj.properties['blocks'] as unknown[])] : [];
          blocks.push({
            id: `b_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
            type: 'paragraph',
            text: clean,
            runs: [{ text: clean }],
          });
          obj.properties['blocks'] = blocks as never;
        });
        app.toast(isEs ? 'Añadido a la nota diaria de hoy' : "Added to today's daily note");
      } else if (target === 'object' && targetObjectId) {
        const existing = ws.get(targetObjectId);
        if (existing) {
          await ws.patch(existing.id, (obj) => {
            const blocks = Array.isArray(obj.properties['blocks']) ? [...(obj.properties['blocks'] as unknown[])] : [];
            blocks.push({
              id: `b_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
              type: 'paragraph',
              text: clean,
              runs: [{ text: clean }],
            });
            obj.properties['blocks'] = blocks as never;
          });
          app.toast(isEs ? `Añadido a «${existing.title || app.t.editor.untitled}»` : `Added to "${existing.title || app.t.editor.untitled}"`);
        }
      } else {
        const lines = clean.split('\n');
        const title = lines[0]?.trim() || clean;
        const bodyLines = lines.slice(1).filter((l) => l.trim() !== '');
        const blocks = bodyLines.map((line, i) => ({
          id: `b_${Date.now().toString(36)}_${i}`,
          type: 'paragraph',
          text: line,
          runs: [{ text: line }],
        }));
        await ws.create({
          typeId: 'note',
          title,
          properties: blocks.length > 0 ? { blocks: blocks as never } : undefined,
        });
        app.toast(isEs ? 'Nota rápida creada' : 'Quick note created');
      }
      app.setQuickCapture(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      onClose={() => app.setQuickCapture(false)}
      title={isEs ? 'Captura rápida' : 'Quick capture'}
    >
      <div className="qc-wrap">
        <div className="qc-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'note'}
            className={`qc-tab${mode === 'note' ? ' is-active' : ''}`}
            onClick={() => setMode('note')}
          >
            <Icon name="note" size={14} />
            {isEs ? 'Nota rápida' : 'Quick note'}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'reminder'}
            className={`qc-tab${mode === 'reminder' ? ' is-active' : ''}`}
            onClick={() => setMode('reminder')}
          >
            <Icon name="calendar" size={14} />
            {isEs ? 'Recordatorio / Tarea' : 'Reminder / Task'}
          </button>
        </div>

        <textarea
          ref={inputRef}
          className="qc-input"
          rows={4}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={
            mode === 'reminder'
              ? isEs
                ? '¿Qué quieres recordar?'
                : 'What do you want to be reminded about?'
              : isEs
                ? 'Escribe una idea, apunte o enlace… (Ctrl+Enter para guardar)'
                : 'Capture a thought, note, or link… (Ctrl+Enter to save)'
          }
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault();
              void submit();
            }
          }}
        />

        {mode === 'note' ? (
          <div className="qc-row">
            <span className="qc-label">{isEs ? 'Destino' : 'Send to'}</span>
            <div className="qc-pills">
              <button
                type="button"
                className={`qc-pill${target === 'daily' ? ' is-active' : ''}`}
                onClick={() => setTarget('daily')}
              >
                {isEs ? 'Nota diaria (hoy)' : 'Daily note (today)'}
              </button>
              <button
                type="button"
                className={`qc-pill${target === 'new' ? ' is-active' : ''}`}
                onClick={() => setTarget('new')}
              >
                {isEs ? 'Nueva nota' : 'New note'}
              </button>
              <button
                type="button"
                className={`qc-pill${target === 'object' ? ' is-active' : ''}`}
                onClick={() => {
                  setTarget('object');
                  if (!targetObjectId && recentObjects[0]) setTargetObjectId(recentObjects[0].id);
                }}
              >
                {isEs ? 'Objeto existente' : 'Existing object'}
              </button>
            </div>
          </div>
        ) : (
          <div className="qc-row">
            <span className="qc-label">{isEs ? 'Cuándo' : 'When'}</span>
            <div className="qc-date-inputs">
              <input
                type="date"
                className="qc-field"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
              <input
                type="time"
                className="qc-field"
                value={dueTime}
                onChange={(e) => setDueTime(e.target.value)}
              />
              {typeof Notification !== 'undefined' && Notification.permission === 'default' ? (
                <button
                  type="button"
                  className="qc-pill"
                  onClick={() => void Notification.requestPermission()}
                >
                  {isEs ? 'Activar avisos' : 'Enable alerts'}
                </button>
              ) : null}
            </div>
          </div>
        )}

        {mode === 'note' && target === 'object' ? (
          <div className="qc-object-list">
            {recentObjects.map((obj) => (
              <button
                key={obj.id}
                type="button"
                className={`qc-obj-row${targetObjectId === obj.id ? ' is-active' : ''}`}
                onClick={() => setTargetObjectId(obj.id)}
              >
                <TypeChip typeId={obj.type_id} size={16} />
                <span>{obj.title || app.t.editor.untitled}</span>
              </button>
            ))}
          </div>
        ) : null}

        <div className="qc-footer">
          <span className="qc-hint">Alt+N · Ctrl+Enter</span>
          <div className="qc-actions">
            <button type="button" className="button" onClick={() => app.setQuickCapture(false)}>
              {app.t.actions.cancel}
            </button>
            <button
              type="button"
              className="button is-primary"
              disabled={!text.trim() || saving}
              onClick={() => void submit()}
            >
              {isEs ? 'Guardar' : 'Save'}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
