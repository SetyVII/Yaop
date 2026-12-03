// Generative test of whole vaults: three devices create many objects and edit them at random while
// their ops arrive late and in any order. Once every op is delivered, they must hold the same bytes.

import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import type { Block } from '../src/core/model/doc';
import { canonicalJson, type JsonObject } from '../src/core/model/wire';
import { readWireObject, wireObjectJson, type WireObject } from '../src/core/model/wireobject';
import type { RemoteOp } from '../src/core/sync/client';
import { base64 } from '../src/core/sync/engine';
import { VaultDb } from '../src/core/storage/vaultdb';
import { openVault, sealRecord, vaultIdOf } from '../src/core/vault';
import { appendBlock, duplicateBlock, indentBlock, mergeBackward, moveBlock, removeBlock, splitBlock, textOf, convertBlock, isTextBlock } from '../src/editor/blockops';
import { Workspace } from '../src/state/workspace';
import { seeded, type Rng } from './support/random';

const DEVICES = 3;
const START = 1_790_000_000_000;

async function fleet(seed: number) {
  const key = new Uint8Array(32).map((_, i) => (i * 31 + seed * 7 + 5) % 256);
  const clock = { ms: START };
  const devices: Workspace[] = [];
  for (let at = 0; at < DEVICES; at += 1) {
    const session = await openVault(key);
    const db = await VaultDb.open(`${vaultIdOf(session)}_${seed}_${at}`);
    devices.push(await Workspace.open({ session, db, deviceId: `dev_${seed}_${at}`, now: () => clock.ms }));
  }
  return { devices, clock, session: await openVault(key) };
}

/** What every device must agree on (local presentation fields aside, spec/merge.md §Merge 6). */
function converged(object: WireObject): string {
  const json = wireObjectJson(object) as JsonObject;
  delete json['updated_at'];
  delete json['raw_body'];
  return canonicalJson(json);
}

function blocksOf(object: WireObject): Block[] {
  return (object.properties['blocks'] as Block[] | undefined) ?? [];
}

function editBlocks(rng: Rng, blocks: Block[]): Block[] {
  if (blocks.length === 0) return appendBlock(blocks).blocks;
  const index = rng.int(blocks.length);
  const block = blocks[index] as Block;
  switch (rng.int(8)) {
    case 0: return appendBlock(blocks).blocks;
    case 1: return isTextBlock(block) ? splitBlock(blocks, index, rng.int(textOf(block).length + 1)).blocks : blocks;
    case 2: return isTextBlock(block) ? mergeBackward(blocks, index).blocks : blocks;
    case 3: return indentBlock(blocks, index, rng.chance(0.5) ? 1 : -1).blocks;
    case 4: return moveBlock(blocks, index, rng.chance(0.5) ? 1 : -1).blocks;
    case 5: return blocks.length > 12 ? removeBlock(blocks, index).blocks : duplicateBlock(blocks, index).blocks;
    case 6: return convertBlock(blocks, index, rng.pick(['paragraph', 'todo', 'heading', 'toggle', 'numbered_list', 'code'])).blocks;
    default: return blocks.map((item, at) => (at === index && isTextBlock(item) ? { ...item, text: `t${rng.int(999)}`, runs: [{ text: `t${rng.int(999)}` }] } : item));
  }
}

async function interact(rng: Rng, ws: Workspace, tick: number): Promise<void> {
  const alive = ws.all();
  const object = alive.length > 0 ? rng.pick(alive) : undefined;
  const op = object ? rng.int(14) : 0;
  if (op === 0 || !object) {
    if (alive.length < 40) await ws.create({ typeId: rng.pick(['note', 'task', 'book', 'person']), title: `obj ${tick}` });
  } else if (op <= 6) {
    await ws.patch(object.id, (draft) => {
      draft.properties = { ...draft.properties, blocks: editBlocks(rng, blocksOf(draft)) };
    });
  } else if (op === 7) {
    await ws.patch(object.id, (draft) => { draft.title = `title ${tick}`; });
  } else if (op === 8) {
    await ws.patch(object.id, (draft) => {
      const key = rng.pick(['status', 'due', 'rating']);
      const properties = { ...draft.properties };
      if (rng.chance(0.25)) delete properties[key];
      else properties[key] = rng.pick(['a', 'b', 7, true]);
      draft.properties = properties;
    });
  } else if (op === 9) {
    await ws.addTag(object.id, rng.pick(['casa', 'trabajo', 'ideas']));
  } else if (op === 10) {
    await ws.removeTag(object.id, rng.pick(['casa', 'trabajo', 'ideas']));
  } else if (op === 11) {
    if (object.trashed_at === '') await ws.trash(object.id);
    else await ws.restore(object.id);
  } else if (op === 12) {
    await ws.togglePinned(object.id);
  } else {
    await ws.ensureDaily(`2026-12-0${1 + rng.int(3)}`);
  }
}

describe('workspace: random devices converge', () => {
  for (let seed = 1; seed <= 12; seed += 1) {
    it(`seed ${seed}`, async () => {
      const rng = seeded(seed);
      const { devices, clock, session } = await fleet(seed);
      const inbox: RemoteOp[][] = devices.map(() => []);
      let seq = 0;
      const publish = async (from: number, known: Map<string, string>) => {
        for (const object of devices[from]!.all()) {
          const state = canonicalJson(wireObjectJson(object));
          if (known.get(object.id) === state) continue;
          known.set(object.id, state);
          const sealed = await sealRecord(session, 'obj', object.id, wireObjectJson(object));
          seq += 1;
          const op: RemoteOp = {
            seq, op_id: String(seq).padStart(32, '0'), device_id: `dev_${seed}_${from}`, kind: 'obj',
            wire_id: sealed.wireId, key_epoch: 1, blob: base64(sealed.blob), received_at: new Date(clock.ms).toISOString(),
          };
          inbox.forEach((box, to) => { if (to !== from) box.push(op); });
        }
      };
      const known = devices.map(() => new Map<string, string>());

      for (let tick = 0; tick < 120; tick += 1) {
        clock.ms += rng.int(1500);
        const at = rng.int(DEVICES);
        await interact(rng, devices[at]!, tick);
        if (rng.chance(0.3)) await publish(at, known[at]!);
        const to = rng.int(DEVICES);
        if (rng.chance(0.3) && inbox[to]!.length > 0) {
          const [op] = inbox[to]!.splice(rng.int(inbox[to]!.length), 1);
          await devices[to]!.applyRemote(op!);
        }
      }

      // Everyone comes online: full states travel until nobody has anything new.
      for (let round = 0; round < 6; round += 1) {
        for (let at = 0; at < DEVICES; at += 1) await publish(at, known[at]!);
        for (let to = 0; to < DEVICES; to += 1) {
          for (const op of inbox[to]!.splice(0)) await devices[to]!.applyRemote(op);
        }
      }

      const ids = devices.map((ws) => [...new Set([...ws.all(), ...ws.trashed()].map((object) => object.id))].sort());
      expect(ids[1], 'same objects').toEqual(ids[0]);
      expect(ids[2], 'same objects').toEqual(ids[0]);
      for (const id of ids[0]!) {
        const [first, ...others] = devices.map((ws) => converged(ws.get(id)!));
        for (const other of others) expect(other, `seed ${seed} object ${id}`).toBe(first);
        const blockIds = blocksOf(devices[0]!.get(id)!).map((block) => String(block['id']));
        expect(new Set(blockIds).size, `${id}: unique block ids`).toBe(blockIds.length);
      }

      // A round trip through the encrypted store gives every object back unchanged, and saving an
      // untouched object again is not an edit.
      const ws = devices[0]!;
      for (const object of ws.all().slice(0, 10)) {
        const copy = readWireObject(wireObjectJson(object));
        const saved = await ws.save(copy, { queue: false });
        expect(saved.hlc, `${object.id}: an idle save moves no clock`).toBe(object.hlc);
      }
      for (const device of devices) device.lock();
    }, 60_000);
  }
});
