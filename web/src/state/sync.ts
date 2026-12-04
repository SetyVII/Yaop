// Sync wiring: the settings blob, the client and one round over the Workspace.
//
// The token is a server credential, not content, but it still never sits in the clear: it is
// sealed with the `ops` subkey and stored base64 in IndexedDB meta.

import { openEnvelope, sealEnvelope } from '../core/crypto/envelope';
import { wireId } from '../core/crypto/wireid';
import { SyncClient, SyncError } from '../core/sync/client';
import { syncOnce, base64, fromBase64, type SyncRound } from '../core/sync/engine';
import type { Json } from '../core/model/wire';
import { readWireObject, wireObjectJson, type WireObject } from '../core/model/wireobject';
import type { Workspace } from './workspace';

export interface SyncSettings {
  url: string;
  token: string;
}

const SETTINGS_WIRE_ID = 'web-settings';
const SETTINGS_AAD = 'ops';
const BOOTSTRAP_ID = 'bootstrap';

export async function loadSyncSettings(workspace: Workspace): Promise<SyncSettings> {
  const raw = await workspace.getMeta<string>('sync', '');
  if (raw === '') return { url: '', token: '' };
  try {
    const opened = openEnvelope(
      workspace.session.keys.ops,
      fromBase64(raw),
      SETTINGS_AAD,
      SETTINGS_WIRE_ID,
    );
    return JSON.parse(new TextDecoder().decode(opened.payload)) as SyncSettings;
  } catch {
    return { url: '', token: '' };
  }
}

export async function saveSyncSettings(workspace: Workspace, settings: SyncSettings): Promise<void> {
  const sealed = sealEnvelope(
    workspace.session.keys.ops,
    workspace.session.epoch,
    SETTINGS_AAD,
    SETTINGS_WIRE_ID,
    new TextEncoder().encode(JSON.stringify(settings)),
  );
  await workspace.setMeta('sync', base64(sealed));
}

export interface SyncOutcome extends SyncRound {
  at: number;
}

/** One full round. Returns null when no server is configured (offline-first). */
export async function syncWorkspace(workspace: Workspace): Promise<SyncOutcome | null> {
  const settings = await loadSyncSettings(workspace);
  if (settings.url === '' || settings.token === '') return null;
  const client = new SyncClient({ baseUrl: settings.url, token: settings.token });

  const round = await workspace.batch(() =>
    syncOnce({
      client,
      deviceId: workspace.deviceId,
      cursor: () => Number(workspace.syncCursor),
      setCursor: (seq) => {
        workspace.syncCursor = seq;
        void workspace.setMeta('cursor', seq);
      },
      serverVault: () => workspace.serverVault,
      setServerVault: (vault) => {
        workspace.serverVault = vault;
        void workspace.setMeta('server_vault', vault);
      },
      outbox: () => workspace.db.outbox(),
      dequeue: (wireIds) => workspace.db.dequeue(wireIds),
      apply: (op) => workspace.applyRemote(op),
      applyBootstrap: (blob, coveredSeq) => applyBootstrap(workspace, blob, coveredSeq),
      onNote: (note) => workspace.note(note),
    }),
  );
  return { ...round, at: Date.now() };
}

/**
 * A bootstrap snapshot carries full states, so they are inserted without merging (the old log
 * no longer matters); afterwards the normal pull continues from `covered_seq`.
 */
export async function applyBootstrap(
  workspace: Workspace,
  blob: string,
  coveredSeq: number,
): Promise<void> {
  const bootstrapWire = await wireId(workspace.session.keys.ids, BOOTSTRAP_ID);
  const opened = openEnvelope(
    workspace.session.keys.snapshots,
    fromBase64(blob),
    'snapshots',
    bootstrapWire,
  );
  const snapshot = JSON.parse(new TextDecoder().decode(opened.payload)) as {
    v?: number;
    objects?: Json[];
  };
  for (const raw of snapshot.objects ?? []) {
    const object = readWireObject(raw);
    if (object.id === '') continue;
    workspace.adopt(object as WireObject);
  }
  workspace.reindex();
  workspace.syncCursor = coveredSeq;
  await workspace.setMeta('cursor', coveredSeq);
  await workspace.persistAll();
}

/** Turns a client error into something the UI can show without a stack trace. */
export function describeSyncError(error: unknown): string {
  if (error instanceof SyncError) {
    switch (error.code) {
      case 'unauthorized':
        return 'El servidor rechazó el token de este dispositivo.';
      case 'protocol_mismatch':
        return 'El servidor habla otra versión del protocolo: actualiza servidor o app.';
      case 'rate_limited':
        return 'El servidor pide esperar (demasiadas peticiones). Reintentando…';
      case 'insufficient_storage':
        return 'El servidor se quedó sin espacio en disco: tus cambios siguen guardados aquí y se enviarán cuando haya espacio.';
      case 'network':
        return 'No se pudo alcanzar el servidor. Todo sigue funcionando en local.';
      case 'oplog_compacted':
        return 'El registro del servidor se compactó: se parte de la instantánea.';
      default:
        return error.message;
    }
  }
  return error instanceof Error ? error.message : String(error);
}

export { wireObjectJson };
