// Voice notes, like desktop's mic on the page header: one press starts recording, the timer runs
// next to a discard button, and stop encrypts the take as an Audio object (`media_<assetId>`)
// and puts an audio block on the page.

import { useCallback, useState } from 'react';
import { Icon } from '../components/Icon';
import { useApp, useWorkspace } from '../state/app';
import { uploadBinaryAsset } from '../state/assets';
import { useEditor } from './context';
import { recordingExtension, useRecorder, type RecorderError } from './recorder';

/** `m:ss` of a running take. */
export function recordingClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}

/** Records a take and stores it; `onSaved` gets the new asset id and its length. */
export function useVoiceNote(onSaved: (assetId: string, seconds: number) => void) {
  const app = useApp();
  const ws = useWorkspace();
  const voice = app.t.editor.voice;
  const [saving, setSaving] = useState(false);

  const onError = useCallback(
    (error: RecorderError) => {
      app.toast(error === 'unsupported' ? voice.unsupported : error === 'denied' ? voice.denied : voice.noInput);
    },
    [app, voice],
  );
  const recorder = useRecorder(onError);

  const finish = async () => {
    const take = await recorder.stop();
    if (!take) return;
    setSaving(true);
    try {
      const now = new Date();
      const stamp = now.toISOString().slice(0, 16).replace(/[:T]/g, '-');
      const when = new Intl.DateTimeFormat(app.lang, { dateStyle: 'medium', timeStyle: 'short' }).format(now);
      const file = new File([take.blob], `voice-${stamp}.${recordingExtension(take.mime)}`, { type: take.mime });
      const assetId = await uploadBinaryAsset(ws, file, 'audio', {
        title: voice.title(when),
        properties: { duration_seconds: take.seconds },
      });
      onSaved(assetId, take.seconds);
      app.toast(voice.saved);
    } catch {
      app.toast(voice.failed);
    } finally {
      setSaving(false);
    }
  };

  return { recorder, saving, finish };
}

/** The mic of the editor header. */
export function VoiceNoteButton() {
  const api = useEditor();
  const voice = api.t.editor.voice;
  const { recorder, saving, finish } = useVoiceNote((assetId, seconds) => api.addAudio(assetId, seconds));

  return (
    <span className="voice-note">
      {recorder.recording ? (
        <>
          <span className="voice-dot" aria-hidden="true" />
          <span className="voice-clock mono" role="timer" aria-label={voice.recording}>
            {recordingClock(recorder.seconds)}
          </span>
          <button
            type="button"
            className="icon-button"
            aria-label={voice.discard}
            title={voice.discard}
            onClick={() => recorder.cancel()}
          >
            <Icon name="close" size={14} />
          </button>
        </>
      ) : null}
      <button
        type="button"
        className="icon-button voice-button"
        data-recording={recorder.recording ? 'true' : 'false'}
        aria-label={recorder.recording ? voice.stop : voice.record}
        title={saving ? voice.saving : recorder.recording ? voice.stop : voice.record}
        disabled={saving}
        onClick={() => (recorder.recording ? void finish() : void recorder.start())}
      >
        <Icon name={saving ? 'sync' : recorder.recording ? 'stop' : 'mic'} size={15} className={saving ? 'spin' : undefined} />
      </button>
    </span>
  );
}
