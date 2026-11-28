// Lazy-loaded decrypted image from the encrypted asset store (spec/sync.md §Assets).
// Uses IntersectionObserver on a real layout box so galleries of hundreds of images only fetch
// and decrypt what is visible in the viewport.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { assetUrl } from '../state/assets';
import { useWorkspace } from '../state/app';

export function AssetImage({
  assetId,
  alt,
  className,
  fallback,
}: {
  assetId: string;
  alt: string;
  className?: string;
  fallback: ReactNode;
}) {
  const ws = useWorkspace();
  const hostRef = useRef<HTMLSpanElement | null>(null);
  const [visible, setVisible] = useState(false);
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    setSrc(null);
    const el = hostRef.current;
    if (!el || assetId === '') return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '300px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [assetId]);

  useEffect(() => {
    if (!visible || assetId === '') return;
    let alive = true;
    void assetUrl(ws, assetId).then((url) => {
      if (alive && url) setSrc(url);
    });
    return () => {
      alive = false;
    };
  }, [ws, assetId, visible]);

  return (
    <span
      ref={hostRef}
      style={{
        display: 'flex',
        width: '100%',
        height: '100%',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {src ? <img src={src} alt={alt} loading="lazy" decoding="async" className={className} /> : fallback}
    </span>
  );
}
