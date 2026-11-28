// "Hoy": the daily note is created on demand, then the editor takes over (screen 01/29).

import { useEffect, useState } from 'react';
import { useApp, useWorkspace } from '../state/app';
import { Editor } from './Editor';
import { localDate } from '../state/workspace';

export function Today() {
  const app = useApp();
  const ws = useWorkspace();
  const date = localDate(new Date());
  const id = `daily-${date}`;
  const [ready, setReady] = useState(() => Boolean(ws.get(id)));

  useEffect(() => {
    let cancelled = false;
    if (ws.get(id)) {
      setReady(true);
      return;
    }
    setReady(false);
    void ws.ensureDaily(date).then(() => {
      if (!cancelled) setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [ws, id, date]);

  if (!ready) return <div className="loading">{app.t.app.syncing}</div>;
  return <Editor objectId={id} />;
}
