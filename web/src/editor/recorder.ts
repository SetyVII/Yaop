// Microphone recording for voice notes, like desktop's AudioRecorder: start, stop (keep the take)
// or cancel (drop it). Uses the browser's MediaRecorder; the container is the first one the
// browser supports, Opus first (desktop records Opus too).

import { useCallback, useEffect, useRef, useState } from 'react';

/** Preferred containers, best first: Opus in WebM/Ogg (Chrome, Firefox), AAC in MP4 (Safari). */
export const RECORDING_TYPES = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm', 'audio/mp4'];

/** The first supported container, or `''` to let the browser choose. */
export function pickRecordingType(isSupported: (type: string) => boolean): string {
  return RECORDING_TYPES.find((type) => isSupported(type)) ?? '';
}

/** File extension of a recorded MIME type (`audio/webm;codecs=opus` → `webm`). */
export function recordingExtension(mime: string): string {
  const base = mime.split(';')[0]?.trim().toLowerCase() ?? '';
  if (base === 'audio/ogg') return 'ogg';
  if (base === 'audio/mp4' || base === 'audio/aac') return 'm4a';
  if (base === 'audio/mpeg') return 'mp3';
  return 'webm';
}

export type RecorderError = 'unsupported' | 'denied' | 'no_input';

export interface RecordedTake {
  blob: Blob;
  mime: string;
  seconds: number;
}

export interface Recorder {
  recording: boolean;
  seconds: number;
  start(): Promise<void>;
  /** Ends the take and hands it over; `null` when nothing was recorded. */
  stop(): Promise<RecordedTake | null>;
  cancel(): void;
}

/** One recording at a time; `onError` says why it could not start. */
export function useRecorder(onError: (error: RecorderError) => void): Recorder {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const media = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const startedAt = useRef(0);
  const timer = useRef<number | null>(null);

  const release = useCallback(() => {
    if (timer.current !== null) window.clearInterval(timer.current);
    timer.current = null;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    media.current = null;
    chunks.current = [];
    setRecording(false);
    setSeconds(0);
  }, []);

  const start = useCallback(async () => {
    if (media.current) return;
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      onError('unsupported');
      return;
    }
    let input: MediaStream;
    try {
      input = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      const name = error instanceof DOMException ? error.name : '';
      onError(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'no_input');
      return;
    }
    const type = pickRecordingType((candidate) => MediaRecorder.isTypeSupported(candidate));
    const recorder = type === '' ? new MediaRecorder(input) : new MediaRecorder(input, { mimeType: type });
    chunks.current = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.current.push(event.data);
    };
    stream.current = input;
    media.current = recorder;
    startedAt.current = Date.now();
    recorder.start(1000);
    setRecording(true);
    setSeconds(0);
    timer.current = window.setInterval(() => {
      setSeconds(Math.floor((Date.now() - startedAt.current) / 1000));
    }, 250);
  }, [onError]);

  const stop = useCallback(async (): Promise<RecordedTake | null> => {
    const recorder = media.current;
    if (!recorder) return null;
    const ended = new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
    });
    if (recorder.state !== 'inactive') recorder.stop();
    await ended;
    const mime = recorder.mimeType || 'audio/webm';
    const parts = chunks.current;
    const elapsed = Math.max(1, Math.round((Date.now() - startedAt.current) / 1000));
    release();
    if (parts.length === 0) return null;
    return { blob: new Blob(parts, { type: mime }), mime, seconds: elapsed };
  }, [release]);

  const cancel = useCallback(() => {
    const recorder = media.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.onstop = null;
      recorder.stop();
    }
    release();
  }, [release]);

  // Leaving the page (or another object) drops a take in progress, like desktop.
  useEffect(() => cancel, [cancel]);

  return { recording, seconds, start, stop, cancel };
}
