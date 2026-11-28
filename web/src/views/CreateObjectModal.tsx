// Special creation modal for types that cannot exist empty:
// - Image: requires an image first (upload from computer, Ctrl+V paste, or image URL) before
//   creating the canonical `media_<assetId>` Image object.
// - Web link: requires a valid http(s) URL before creating the Web link object.
// - Audio / PDF: requires uploading a file first.

import { useCallback, useEffect, useState } from 'react';
import { Modal } from '../components/Primitives';
import { Icon, TypeChip } from '../components/Icon';
import { extractClipboardImages, normalizeWebUrl } from '../editor/paste';
import { useApp, useWorkspace, type SpecialCreateType } from '../state/app';
import { mediaIdOf, uploadBinaryAsset, uploadImageAsset, uploadImageFromUrl } from '../state/assets';
import { ensureAndEnrichWebLink } from '../state/linkpreview';
import type { WireObject } from '../core/model/wireobject';
import { recordingClock, useVoiceNote } from '../editor/VoiceNote';

export const SPECIAL_CREATE_TYPES = new Set<SpecialCreateType>(['image', 'web', 'audio', 'pdf']);

export function isSpecialCreateType(typeId: string): typeId is SpecialCreateType {
  return SPECIAL_CREATE_TYPES.has(typeId as SpecialCreateType);
}

export function CreateObjectModal() {
  const app = useApp();
  const ws = useWorkspace();
  const req = app.createModal;
  const cm = app.t.editor.createModal;

  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!req) return;
    setUrl(req.initialUrl ?? '');
    setBusy(false);
    setDragging(false);
    setError('');
  }, [req]);

  const finish = useCallback(
    (created: WireObject | undefined) => {
      if (!req || !created) return;
      app.closeCreateModal();
      if (req.onCreated) {
        req.onCreated(created);
      } else if (req.inNewTab) {
        app.openTab({ id: `object:${created.id}`, kind: 'object', target: created.id });
      } else {
        app.openObject(created.id);
      }
      app.toast(app.t.toast.saved);
    },
    [app, req],
  );

  const handleImageFiles = useCallback(
    async (files: File[]) => {
      if (busy || files.length === 0) return;
      setBusy(true);
      setError('');
      try {
        let lastAssetId = '';
        for (const file of files) {
          lastAssetId = await uploadImageAsset(ws, file);
        }
        if (lastAssetId !== '') finish(ws.get(mediaIdOf(lastAssetId)));
      } catch {
        setError(cm.imageError);
      } finally {
        setBusy(false);
      }
    },
    [busy, cm.imageError, finish, ws],
  );

  const handleBinaryFile = useCallback(
    async (file: File, typeId: 'audio' | 'pdf') => {
      if (busy) return;
      setBusy(true);
      setError('');
      try {
        const assetId = await uploadBinaryAsset(ws, file, typeId);
        finish(ws.get(mediaIdOf(assetId)));
      } catch {
        setError(cm.fileError);
      } finally {
        setBusy(false);
      }
    },
    [busy, cm.fileError, finish, ws],
  );

  const handleImageUrlSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const clean = normalizeWebUrl(url);
    if (!clean) {
      setError(cm.imageInvalidUrl);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const assetId = await uploadImageFromUrl(ws, clean);
      finish(ws.get(mediaIdOf(assetId)));
    } catch {
      setError(cm.imageError);
    } finally {
      setBusy(false);
    }
  };

  const handleWebSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const clean = normalizeWebUrl(url);
    if (!clean) {
      setError(cm.webInvalidUrl);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const created = await ensureAndEnrichWebLink(ws, clean);
      finish(created);
    } catch {
      setError(cm.webInvalidUrl);
    } finally {
      setBusy(false);
    }
  };

  // Ctrl+V anywhere while the Image creation modal is open immediately uploads the pasted image.
  useEffect(() => {
    if (!req || req.typeId !== 'image') return;
    const onPaste = (event: ClipboardEvent) => {
      const images = extractClipboardImages(event.clipboardData);
      if (images.length > 0) {
        event.preventDefault();
        void handleImageFiles(images);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [req, handleImageFiles]);

  // Audio can also be recorded right here instead of picking a file.
  const voice = useVoiceNote((assetId) => finish(ws.get(mediaIdOf(assetId))));
  const cancelTake = voice.recorder.cancel;
  useEffect(() => {
    if (!req || req.typeId !== 'audio') cancelTake();
  }, [req, cancelTake]);

  if (!req) return null;

  const titleText =
    req.typeId === 'image'
      ? cm.imageTitle
      : req.typeId === 'web'
        ? cm.webTitle
        : req.typeId === 'audio'
          ? cm.audioTitle
          : cm.pdfTitle;

  const validUrl = normalizeWebUrl(url) !== null;

  return (
    <Modal
      title={
        <span className="create-modal-title">
          <TypeChip typeId={req.typeId} size={22} />
          <span>{titleText}</span>
        </span>
      }
      onClose={app.closeCreateModal}
    >
      {req.typeId === 'image' ? (
        <div className="create-modal-body">
          <label
            className={`create-dropzone${dragging ? ' is-dragging' : ''}${busy ? ' is-busy' : ''}`}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              const images = extractClipboardImages(event.dataTransfer);
              if (images.length > 0) void handleImageFiles(images);
            }}
          >
            <Icon name="upload" size={24} />
            <span className="create-dropzone-main">{busy ? cm.uploading : cm.imageDrop}</span>
            <span className="create-dropzone-hint">{cm.imagePasteHint}</span>
            <input
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              disabled={busy}
              onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                event.target.value = '';
                if (files.length > 0) void handleImageFiles(files);
              }}
            />
          </label>

          <div className="create-divider">
            <span>{cm.or}</span>
          </div>

          <form className="create-url-form" onSubmit={(event) => void handleImageUrlSubmit(event)}>
            <label className="create-field-label" htmlFor="create-image-url">
              {cm.imageUrlLabel}
            </label>
            <div className="create-url-row">
              <input
                id="create-image-url"
                type="text"
                inputMode="url"
                className="input"
                value={url}
                placeholder={cm.imageUrlPlaceholder}
                disabled={busy}
                onChange={(event) => {
                  setUrl(event.target.value);
                  if (error) setError('');
                }}
              />
              <button type="submit" className="button" data-variant="primary" disabled={busy || !validUrl}>
                {busy ? cm.uploading : cm.imageCreate}
              </button>
            </div>
          </form>

          {error ? <p className="create-error" role="alert">{error}</p> : null}
        </div>
      ) : null}

      {req.typeId === 'web' ? (
        <form className="create-modal-body" onSubmit={(event) => void handleWebSubmit(event)}>
          <label className="create-field-label" htmlFor="create-web-url">
            {cm.webUrlLabel}
          </label>
          <input
            id="create-web-url"
            type="text"
            inputMode="url"
            className="input"
            value={url}
            placeholder={cm.webUrlPlaceholder}
            disabled={busy}
            autoFocus
            onChange={(event) => {
              setUrl(event.target.value);
              if (error) setError('');
            }}
          />
          <p className="create-hint">{cm.webUrlHint}</p>
          {error ? <p className="create-error" role="alert">{error}</p> : null}
          <div className="create-actions">
            <button type="button" className="button" onClick={app.closeCreateModal} disabled={busy}>
              {app.t.actions.cancel}
            </button>
            <button type="submit" className="button" data-variant="primary" disabled={busy || !validUrl}>
              {cm.webCreate}
            </button>
          </div>
        </form>
      ) : null}

      {req.typeId === 'audio' || req.typeId === 'pdf' ? (
        <div className="create-modal-body">
          <label
            className={`create-dropzone${dragging ? ' is-dragging' : ''}${busy ? ' is-busy' : ''}`}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              const file = event.dataTransfer.files?.[0];
              if (file) void handleBinaryFile(file, req.typeId as 'audio' | 'pdf');
            }}
          >
            <Icon name="upload" size={24} />
            <span className="create-dropzone-main">
              {busy ? cm.uploading : req.typeId === 'audio' ? cm.audioDrop : cm.pdfDrop}
            </span>
            <input
              type="file"
              accept={req.typeId === 'audio' ? 'audio/*' : 'application/pdf'}
              className="sr-only"
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) void handleBinaryFile(file, req.typeId as 'audio' | 'pdf');
              }}
            />
          </label>
          {req.typeId === 'audio' ? (
            <>
              <div className="create-divider">
                <span>{cm.or}</span>
              </div>
              <div className="create-actions create-record">
                {voice.recorder.recording ? (
                  <button type="button" className="button" data-variant="ghost" onClick={() => voice.recorder.cancel()}>
                    {app.t.editor.voice.discard}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="button"
                  data-variant={voice.recorder.recording ? 'danger' : 'primary'}
                  disabled={busy || voice.saving}
                  onClick={() => (voice.recorder.recording ? void voice.finish() : void voice.recorder.start())}
                >
                  <Icon name={voice.recorder.recording ? 'stop' : 'mic'} size={14} />
                  {voice.saving
                    ? app.t.editor.voice.saving
                    : voice.recorder.recording
                      ? `${app.t.editor.voice.stop} · ${recordingClock(voice.recorder.seconds)}`
                      : app.t.editor.voice.record}
                </button>
              </div>
            </>
          ) : null}
          {error ? <p className="create-error" role="alert">{error}</p> : null}
        </div>
      ) : null}
    </Modal>
  );
}
