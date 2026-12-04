import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { VaultDb } from '../src/core/storage/vaultdb';
import { openVault, sealRecord, vaultIdOf } from '../src/core/vault';
import { Workspace, localDate } from '../src/state/workspace';
import { base64 } from '../src/core/sync/engine';
import { wireObjectJson, readWireObject } from '../src/core/model/wireobject';
import type { RemoteOp } from '../src/core/sync/client';

const DAY = 86_400_000;
let counter = 0;

async function workspace(options: { key?: Uint8Array; now?: () => number; deviceId?: string } = {}) {
  // One database per test: deleting an open IndexedDB connection hangs the hook.
  counter += 1;
  const key = options.key ?? new Uint8Array(32).map((_, i) => (i * 17 + counter * 13 + 3) % 256);
  const session = await openVault(key);
  const vaultId = vaultIdOf(session);
  const db = await VaultDb.open(vaultId);
  const ws = await Workspace.open({
    session,
    db,
    deviceId: options.deviceId ?? 'dev_test',
    now: options.now ?? (() => 1_790_000_000_000),
  });
  return { ws, session };
}

describe('workspace: save, stamps and merge', () => {
  it('stamps a new object and only the changed field on the next save', async () => {
    const { ws } = await workspace();
    const object = await ws.create({ typeId: 'note', title: 'Uno' });
    expect(object.hlc).not.toBe('');
    expect(object.field_hlc['title']).toBe(object.hlc);
    const firstTitleStamp = object.field_hlc['title'];
    const firstBlock = (object.properties['blocks'] as Array<{ id: string }>)[0]!;
    expect(object.block_anchor[firstBlock.id]).toEqual({ after: '', hlc: object.hlc });

    await ws.patch(object.id, (draft) => {
      draft.title = 'Dos';
    });
    const saved = ws.get(object.id)!;
    expect(saved.field_hlc['title']! > firstTitleStamp!).toBe(true);
    // type_id and order did not change: their stamps stay put.
    expect(saved.field_hlc['type_id']).toBe(object.field_hlc['type_id']);
    expect(saved.field_hlc['order']).toBe(object.field_hlc['order']);
    ws.lock();
  });

  it('keeps anchors after adding a block in the middle', async () => {
    const { ws } = await workspace();
    const object = await ws.create({ typeId: 'note', title: 'Anclas' });
    await ws.patch(object.id, (draft) => {
      draft.properties = {
        ...draft.properties,
        blocks: [
          { id: 'a', type: 'paragraph', text: 'A', runs: [{ text: 'A' }] },
          { id: 'b', type: 'paragraph', text: 'B', runs: [{ text: 'B' }] },
        ],
      };
    });
    await ws.patch(object.id, (draft) => {
      draft.properties = {
        ...draft.properties,
        blocks: [
          { id: 'a', type: 'paragraph', text: 'A', runs: [{ text: 'A' }] },
          { id: 'n', type: 'paragraph', text: 'N', runs: [{ text: 'N' }] },
          { id: 'b', type: 'paragraph', text: 'B', runs: [{ text: 'B' }] },
        ],
      };
    });
    const saved = ws.get(object.id)!;
    expect(saved.block_anchor['b']?.after).toBe('n');
    expect(saved.block_anchor['n']?.after).toBe('a');
    expect(saved.field_hlc['order']).not.toBeUndefined();
    ws.lock();
  });

  it('merges a remote op instead of overwriting local edits', async () => {
    const { ws, session } = await workspace();
    const object = await ws.create({ typeId: 'note', title: 'Local' });

    // Another device edited the title later (higher HLC) and knows nothing about the local one.
    const remote = readWireObject(wireObjectJson(object));
    remote.title = 'Remoto';
    remote.field_hlc = { ...remote.field_hlc, title: '9999999999999-0000-bbbbbbbb' };
    remote.hlc = '9999999999999-0000-bbbbbbbb';
    const sealed = await sealRecord(session, 'obj', object.id, wireObjectJson(remote));
    const op: RemoteOp = {
      seq: 1,
      op_id: 'a'.repeat(32),
      device_id: 'dev_other',
      kind: 'obj',
      wire_id: sealed.wireId,
      key_epoch: 1,
      blob: base64(sealed.blob),
      received_at: new Date().toISOString(),
    };
    await ws.applyRemote(op);
    expect(ws.get(object.id)?.title).toBe('Remoto');
    // The local clock absorbed the remote one, so the next local stamp wins.
    const next = await ws.patch(object.id, (draft) => {
      draft.title = 'Mío después';
    });
    expect(next?.title).toBe('Mío después');
    expect(next!.hlc > '9999999999999-0000-bbbbbbbb').toBe(true);
    ws.lock();
  });

  it('skips a remote op sealed for another epoch or another key', async () => {
    const { ws } = await workspace();
    const other = await workspace();
    const object = await other.ws.create({ typeId: 'note', title: 'Ajeno' });
    const sealed = await sealRecord(other.session, 'obj', object.id, { id: object.id, title: 'Ajeno' });
    const applied = await ws.applyRemote({
      seq: 2,
      op_id: 'b'.repeat(32),
      device_id: 'dev_other',
      kind: 'obj',
      wire_id: sealed.wireId,
      key_epoch: 1,
      blob: base64(sealed.blob),
      received_at: new Date().toISOString(),
    });
    // A blob sealed with another key (or a tampered one) is a failure that never breaks a pull.
    expect(applied).toBe('skipped');
    expect(ws.get(object.id)).toBeUndefined();
    ws.lock();
    other.ws.lock();
  });

  it('trash sets trashed_at with its own stamp and restore clears it', async () => {
    const { ws } = await workspace();
    const object = await ws.create({ typeId: 'note', title: 'Basura' });
    await ws.trash(object.id);
    const trashed = ws.get(object.id)!;
    expect(trashed.trashed_at).not.toBe('');
    expect(trashed.field_hlc['trashed_at']).toBeDefined();
    expect(ws.ofType('note')).toHaveLength(0);
    await ws.restore(object.id);
    expect(ws.get(object.id)?.trashed_at).toBe('');
    expect(ws.ofType('note')).toHaveLength(1);
    ws.lock();
  });

  it('opening a trashed daily note restores it with its own stamp', async () => {
    const { ws } = await workspace();
    const daily = await ws.ensureDaily('2026-12-02');
    await ws.trash(daily.id);
    const trashedStamp = ws.get(daily.id)!.field_hlc['trashed_at']!;
    const restored = await ws.ensureDaily('2026-12-02');
    expect(restored.trashed_at).toBe('');
    // Without a newer stamp the other devices would put it back in the trash.
    expect(restored.field_hlc['trashed_at']! > trashedStamp).toBe(true);
    ws.lock();
  });

  it('renaming a tag to the same key keeps its object', async () => {
    const { ws } = await workspace();
    const object = await ws.create({ typeId: 'note', title: 'Nota' });
    await ws.addTag(object.id, 'Casa');
    const before = ws.all().find((item) => item.type_id === 'tag')!;
    await ws.renameTag('Casa', 'casa');
    expect(ws.get(before.id)?.title).toBe('casa');
    expect(ws.get(object.id)?.properties['tags']).toEqual(['casa']);
    ws.lock();
  });

  it('renaming a tag leaves a tag object that is only tagged with it in place', async () => {
    const { ws } = await workspace();
    const object = await ws.create({ typeId: 'note', title: 'Nota' });
    await ws.addTag(object.id, 'hogar');
    await ws.addTag(object.id, 'cocina');
    const cocina = ws.all().find((item) => item.type_id === 'tag' && item.title === 'cocina')!;
    await ws.addTag(cocina.id, 'hogar');
    await ws.renameTag('hogar', 'casa');
    expect(ws.get(cocina.id)?.title).toBe('cocina');
    expect(ws.get(cocina.id)?.properties['tags']).toEqual(['casa']);
    expect(ws.all().filter((item) => item.type_id === 'tag').map((item) => item.title).sort()).toEqual(['casa', 'cocina']);
    ws.lock();
  });

  it('deletes objects 30 days after they were trashed, locally and without an op', async () => {
    let now = 1_790_000_000_000;
    const { ws } = await workspace({ now: () => now });
    const object = await ws.create({ typeId: 'note', title: 'Vieja' });
    await ws.trash(object.id);
    now += 31 * DAY;
    await ws.applyRetention();
    expect(ws.get(object.id)).toBeUndefined();
    ws.lock();
  });

  it('serialises concurrent saves: a title and a block edited together both survive', async () => {
    const { ws } = await workspace();
    const object = await ws.create({ typeId: 'note', title: 'Antes' });
    await Promise.all([
      ws.patch(object.id, (draft) => {
        draft.title = 'Título y cuerpo';
      }),
      ws.patch(object.id, (draft) => {
        draft.properties = {
          ...draft.properties,
          blocks: [{ id: 'c1', type: 'paragraph', text: 'cuerpo a la vez', runs: [{ text: 'cuerpo a la vez' }] }],
        };
      }),
    ]);
    const saved = ws.get(object.id)!;
    expect(saved.title).toBe('Título y cuerpo');
    expect(JSON.stringify(saved.properties['blocks'])).toContain('cuerpo a la vez');
    ws.lock();
  });

  it('today note is created once and reuses the edited one', async () => {
    const { ws } = await workspace();
    const date = localDate(new Date(1_790_000_000_000));
    const first = await ws.ensureDaily(date);
    await ws.patch(first.id, (draft) => {
      draft.title = 'Mi día';
    });
    const again = await ws.ensureDaily(date);
    expect(again.id).toBe(first.id);
    expect(again.title).toBe('Mi día');
    ws.lock();
  });
});

describe('workspace: indexes', () => {
  it('indexes title and block text and finds it by prefix', async () => {
    const { ws } = await workspace();
    const object = await ws.create({ typeId: 'note', title: 'Criptografía local' });
    await ws.patch(object.id, (draft) => {
      draft.properties = {
        ...draft.properties,
        blocks: [{ id: 'x', type: 'paragraph', text: 'el servidor no lee nada', runs: [] }],
      };
    });
    expect(ws.search.search('cripto').objects[0]?.id).toBe(object.id);
    expect(ws.search.search('servidor').blocks[0]?.text).toBe('el servidor no lee nada');
    ws.lock();
  });

  it('collects tags from properties and from runs, with their block hits, ignoring phantom tags', async () => {
    const { ws } = await workspace();
    const object = await ws.create({ typeId: 'note', title: 'Con etiquetas' });
    await ws.addTag(object.id, 'Local First');
    await ws.create({ id: 'tag_archivo', typeId: 'tag', title: 'archivo' });
    // Legacy/external web link with phantom Instagram/Facebook hashtags (no Tag object).
    await ws.create({
      typeId: 'web',
      title: 'Post',
      properties: { url: 'https://instagram.com/p/1', tags: ['princessfiona', '2000s'] },
    });
    await ws.patch(object.id, (draft) => {
      draft.properties = {
        ...draft.properties,
        blocks: [
          {
            id: 'b1',
            type: 'paragraph',
            text: 'una línea',
            runs: [
              { text: 'una línea ' },
              { text: '#archivo', tag_id: 'tag_archivo', tag_name: 'archivo' },
            ],
          },
        ],
      };
    });
    const tags = ws.tagIndex();
    expect(tags.get('Local First')?.objects.has(object.id)).toBe(true);
    expect(tags.get('archivo')?.blocks).toHaveLength(1);
    expect(tags.get('archivo')?.blocks[0]?.objectId).toBe(object.id);
    expect(tags.has('princessfiona')).toBe(false);
    expect(tags.has('2000s')).toBe(false);
    // addTag also materialises the tag object, one per name.
    expect([...ws.objects.values()].filter((o) => o.type_id === 'tag')).toHaveLength(2);
    ws.lock();
  });

  it('computes backlinks from mention runs', async () => {
    const { ws } = await workspace();
    const target = await ws.create({ typeId: 'note', title: 'Destino' });
    const source = await ws.create({ typeId: 'note', title: 'Origen' });
    await ws.patch(source.id, (draft) => {
      draft.properties = {
        ...draft.properties,
        blocks: [
          {
            id: 'm1',
            type: 'paragraph',
            text: '@Destino',
            runs: [{ text: 'Destino', object_id: target.id }],
          },
        ],
      };
    });
    expect(ws.backlinks(target.id)).toContain(source.id);

    const author = await ws.create({ typeId: 'person', title: 'Carlos Ruiz Zafón' });
    const book = await ws.create({ typeId: 'book', title: 'La sombra del Viento', properties: { author: [author.id] } });
    expect(book.property_links).toContain(author.id);
    expect(ws.backlinks(author.id)).toContain(book.id);
    ws.lock();
  });

  it('renames a tag everywhere: object tags, run tags and the tag object', async () => {
    const { ws } = await workspace();
    const object = await ws.create({ typeId: 'note', title: 'Etiquetada' });
    await ws.addTag(object.id, 'viejo');
    await ws.patch(object.id, (draft) => {
      draft.properties = {
        ...draft.properties,
        blocks: [{ id: 'b1', type: 'paragraph', text: 'x', runs: [{ text: '#viejo', tag_id: 'tag_viejo', tag_name: 'viejo' }] }],
      };
    });
    await ws.renameTag('viejo', 'nuevo');
    const tags = ws.tagIndex();
    expect(tags.has('viejo')).toBe(false);
    expect(tags.get('nuevo')?.objects.has(object.id)).toBe(true);
    expect(tags.get('nuevo')?.blocks).toHaveLength(1);
    expect(ws.get('tag_viejo')).toBeUndefined();
    expect(ws.get('tag_nuevo')?.title).toBe('nuevo');
    ws.lock();
  });
});

describe('workspace: duplicate and pin', () => {
  it('duplicates with new ids, a shared new group id, and without the pin', async () => {
    const { ws } = await workspace();
    const object = await ws.create({ typeId: 'note', title: 'Origen' });
    await ws.patch(object.id, (draft) => {
      draft.properties = {
        ...draft.properties,
        pinned: true,
        blocks: [
          { id: 'a', type: 'paragraph', text: 'A', runs: [{ text: 'A' }], group_id: 'g' },
          { id: 'b', type: 'paragraph', text: 'B', runs: [{ text: 'B' }], group_id: 'g' },
        ],
      };
    });
    const copy = (await ws.duplicate(object.id))!;
    expect(copy.id).not.toBe(object.id);
    expect(copy.title).toBe('Origen');
    expect(copy.properties['pinned']).toBeUndefined();
    const blocks = copy.properties['blocks'] as Array<{ id: string; group_id?: string; text: string }>;
    expect(blocks.map((b) => b.text)).toEqual(['A', 'B']);
    expect(blocks.map((b) => b.id)).not.toContain('a');
    expect(blocks[0]!.group_id).toBe(blocks[1]!.group_id);
    expect(blocks[0]!.group_id).not.toBe('g');
    ws.lock();
  });

  it('never duplicates a fixed type', async () => {
    const { ws } = await workspace();
    const tag = await ws.create({ typeId: 'tag', title: 'x' });
    expect(await ws.duplicate(tag.id)).toBeUndefined();
    ws.lock();
  });

  it('toggles the pin by adding and removing the key', async () => {
    const { ws } = await workspace();
    const object = await ws.create({ typeId: 'note', title: 'Fijar' });
    await ws.togglePinned(object.id);
    expect(ws.get(object.id)!.properties['pinned']).toBe(true);
    await ws.togglePinned(object.id);
    expect('pinned' in ws.get(object.id)!.properties).toBe(false);
    ws.lock();
  });
});

describe('workspace: tag colours travel as icon.color_hex', () => {
  it('stores the canonical hex and reads it back as the palette name', async () => {
    const { ws } = await workspace();
    const note = await ws.create({ typeId: 'note', title: 'Nota' });
    await ws.addTag(note.id, 'casa');
    await ws.setTagMeta('casa', { color: 'teal' });
    const tag = ws.all().find((item) => item.type_id === 'tag')!;
    expect(tag.properties['icon']).toEqual({ color_hex: '#0F766E' });
    expect(tag.properties['color']).toBeUndefined();
    expect(ws.tagIndex().get('casa')?.color).toBe('teal');
    ws.lock();
  });
});

describe('workspace: vault settings', () => {
  it('stay out of lists but go into backups', async () => {
    const { ws } = await workspace();
    await ws.setDayStartsAt(4);
    expect(ws.all().some((o) => o.id === 'yaop-vault-settings')).toBe(false);
    expect(ws.allForBackup().find((o) => o.id === 'yaop-vault-settings')?.properties['day_starts_at']).toBe(4);
    expect(ws.getDayStartsAt()).toBe(4);
    ws.lock();
  });
});
