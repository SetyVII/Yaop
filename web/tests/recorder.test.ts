// Voice notes: the container a browser records into and how a take is named and timed.

import { describe, expect, it } from 'vitest';
import { pickRecordingType, recordingExtension } from '../src/editor/recorder';
import { recordingClock } from '../src/editor/VoiceNote';

describe('pickRecordingType', () => {
  it('prefers Opus, like desktop', () => {
    expect(pickRecordingType(() => true)).toBe('audio/webm;codecs=opus');
  });

  it('falls back to MP4 on Safari', () => {
    expect(pickRecordingType((type) => type === 'audio/mp4')).toBe('audio/mp4');
  });

  it('lets the browser choose when it supports none of them', () => {
    expect(pickRecordingType(() => false)).toBe('');
  });
});

describe('recordingExtension', () => {
  it('maps containers to file extensions', () => {
    expect(recordingExtension('audio/webm;codecs=opus')).toBe('webm');
    expect(recordingExtension('audio/ogg;codecs=opus')).toBe('ogg');
    expect(recordingExtension('audio/mp4')).toBe('m4a');
  });
});

describe('recordingClock', () => {
  it('shows minutes and padded seconds', () => {
    expect(recordingClock(0)).toBe('0:00');
    expect(recordingClock(75.8)).toBe('1:15');
  });
});
