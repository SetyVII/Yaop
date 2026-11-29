// End-to-end against a real `yaop-server` (Phase 2 gate): the client pushes an encrypted op,
// a second client pulls it, merges and reads the same content. Skipped unless the environment
// points at a running server:
//
//   YAOP_TEST_SERVER_URL=http://127.0.0.1:8799 YAOP_TEST_SERVER_TOKEN=$(cat data-dir/bearer.token) \
//     pnpm vitest run tests/integration_server.test.ts
//
// Nothing here is mocked: the envelopes cross the network and the server never sees plaintext.

import 'fake-indexeddb/auto';
import { afterAll, describe, expect, it } from 'vitest';
import { deleteDatabase, VaultDb } from '../src/core/storage/vaultdb';
import { openVault, newVaultKey, vaultIdOf } from '../src/core/vault';
import { Workspace } from '../src/state/workspace';
import { saveSyncSettings, syncWorkspace } from '../src/state/sync';
import { enrollDevice, SyncClient } from '../src/core/sync/client';
import {
  answerLogin,
  approveLogin,
  awaitAnswer,
  awaitApproval,
  listLoginRequests,
  prepareLogin,
  putAccount,
  requestLogin,
} from '../src/views/loginflow';

const url = process.env.YAOP_TEST_SERVER_URL ?? '';
const token = process.env.YAOP_TEST_SERVER_TOKEN ?? '';
const enabled = url !== '' && token !== '';

const vaults: string[] = [];
const master = token;

afterAll(async () => {
  for (const id of vaults) await deleteDatabase(id).catch(() => undefined);
});

async function device(name: string, key: Uint8Array) {
  const session = await openVault(key);
  const vaultId = vaultIdOf(session);
  vaults.push(vaultId);
  const db = await VaultDb.open(vaultId);
  const ws = await Workspace.open({ session, db, deviceId: name });
  // The real flow: the setup QR's master token mints this device's own token, once.
  const enrolled = await enrollDevice({ baseUrl: url, masterToken: master, deviceId: name, name });
  await saveSyncSettings(ws, { url, token: enrolled.token });
  return ws;
}

describe.skipIf(!enabled)('real server (yaop-server)', () => {
  it('pushes a sealed object, pulls it on a second device and merges to the same content', async () => {
    const key = newVaultKey();
    const first = await device('dev_web_a', key);
    const object = await first.create({ typeId: 'note', title: 'Integración real' });
    await first.patch(object.id, (draft) => {
      draft.properties = {
        ...draft.properties,
        blocks: [{ id: 'b1', type: 'paragraph', text: 'cruzando el cable', runs: [{ text: 'cruzando el cable' }] }],
      };
    });
    const pushed = await syncWorkspace(first);
    expect(pushed?.pushed).toBeGreaterThan(0);

    const second = await device('dev_web_b', key);
    const pulled = await syncWorkspace(second);
    expect(pulled?.pulled).toBeGreaterThan(0);
    const merged = second.get(object.id);
    expect(merged?.title).toBe('Integración real');
    expect(JSON.stringify(merged?.properties['blocks'])).toContain('cruzando el cable');

    first.lock();
    second.lock();
  });

  it('get /v1/sync/status speaks version 1', async () => {
    const client = new SyncClient({ baseUrl: url, token });
    const status = await client.status();
    expect(status.protocol_version).toBe('1');
    expect(status.head_seq).toBeGreaterThanOrEqual(0);
  });

  it('signs in a new browser with username + password, approved by an enrolled device', async () => {
    const key = newVaultKey();
    const suffix = Math.random().toString(16).slice(2, 10);
    const a = await enrollDevice({ baseUrl: url, masterToken: master, deviceId: `dev_web_ap_${suffix}`, name: 'A' });
    const password = 'tribe-ozone-ladder-cousin-vivid-sauce';
    await putAccount(url, a.token, 'webtester', password, key);

    const start = await prepareLogin(url, 'WebTester', password);
    const pending = await requestLogin(start, 'Firefox · Linux');
    const requests = await listLoginRequests(url, a.token);
    const request = requests.find((r) => r.loginId === pending.loginId);
    expect(request?.name).toBe('Firefox · Linux');
    const answer = await answerLogin(url, a.token, request!);
    await approveLogin(url, a.token, answer, key, 1);

    const answered = await awaitAnswer(pending);
    expect(answered.code).toBe(answer.code);
    const approved = await awaitApproval(pending, answered.shared, async () => `dev_web_n_${suffix}`, 'Firefox · Linux');
    expect(approved.vk).toEqual(key);
    const status = await new SyncClient({ baseUrl: url, token: approved.token }).status();
    expect(status.device_id).toBe(`dev_web_n_${suffix}`);
  }, 30_000);
});
