// Dedicated Audio Player Hero for Audio objects (`type_id === 'audio'`), so audio objects
// recorded on Android/Desktop (`.m4a`, `.mp3`, `.webm`, `.ogg`, `.wav`) play directly with
// play/pause, seek scrubber, duration clock, and encrypted blob decryption.

import { useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { Orb, Waveform } from '../components/Primitives';
import { asNumber } from '../core/model/wire';
import type { WireObject } from '../core/model/wireobject';
import { useApp, useWorkspace } from '../state/app';
import { assetUrl } from '../state/assets';

function clock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function AudioHero({ object, assetId }: { object: WireObject; assetId: string }) {
  const app = useApp();
  const ws = useWorkspace();
  const { t } = app;

  const storedDuration = asNumber(object.properties['duration_seconds']) ?? asNumber(object.properties['duration']) ?? 0;
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(storedDuration);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setFailed(false);
    setSrc(null);
    setPlaying(false);
    setPosition(0);
    setDuration(storedDuration);
    void assetUrl(ws, assetId).then((url) => {
      if (!live) return;
      setLoading(false);
      if (!url) {
        setFailed(true);
        return;
      }
      setSrc(url);
    });
    return () => {
      live = false;
      audioRef.current?.pause();
    };
  }, [ws, assetId, storedDuration]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el || !src) return;
    if (playing) {
      el.pause();
    } else {
      void el.play().catch(() => {
        setFailed(true);
        app.toast(t.editor.voice.unavailable);
      });
    }
  };

  return (
    <div className="audio-hero">
      {src ? (
        <audio
          ref={audioRef}
          src={src}
          preload="metadata"
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) setDuration(d);
          }}
          onTimeUpdate={(e) => setPosition(e.currentTarget.currentTime)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => {
            setPlaying(false);
            setPosition(0);
          }}
          onError={() => setFailed(true)}
        />
      ) : null}

      <button
        type="button"
        className="play-button"
        disabled={loading || !src}
        aria-label={playing ? t.editor.pause : t.editor.play}
        title={playing ? t.editor.pause : t.editor.play}
        onClick={togglePlay}
      >
        <Icon
          name={loading ? 'sync' : playing ? 'pause' : 'play'}
          size={18}
          className={loading ? 'spin' : 'play-glyph'}
        />
      </button>

      <div className="audio-hero-main">
        <div className="audio-hero-top">
          <span className="type-pill">
            <Orb kind="audio" size={8} />
            {t.blocks.audio}
          </span>
          <span className="audio-time mono">
            {clock(position)} / {clock(duration)}
          </span>
        </div>

        {failed ? (
          <p className="muted audio-hero-err">{t.editor.mediaNotLocal}</p>
        ) : (
          <>
            <Waveform
              seed={object.id}
              bars={56}
              height={28}
              progress={duration > 0 ? Math.min(1, position / duration) : 0}
            />
            <input
              type="range"
              className="audio-scrubber"
              min={0}
              max={duration > 0 ? duration : 1}
              step={0.1}
              value={Math.min(position, duration > 0 ? duration : 1)}
              disabled={!src || duration <= 0}
              aria-label={t.blocks.audio}
              onChange={(e) => {
                const next = Number(e.target.value);
                setPosition(next);
                if (audioRef.current) audioRef.current.currentTime = next;
              }}
            />
          </>
        )}
      </div>
    </div>
  );
}
