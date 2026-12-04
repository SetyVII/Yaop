// The app's brain: objects, types, local indexes and the encrypted store.
//
// One place per rule: save = stamp + derive links + seal + outbox; lock = zero the keys.
// Everything here is local-first: the network is optional and never needed to read.

import { HybridLogicalClock, compareHlc, hlcNodeFor } from '../core/merge/hlc';
import { stamp } from '../core/merge/stamp';
import { merge } from '../core/merge/merge';
import { deriveLinks, derivePropertyLinks, tagKey } from '../core/merge/blocks';
import { tagColorHex, tagColorName, tagDefaultColor } from '../core/model/tagcolor';
import { changeType, isFixedType } from '../core/merge/merge';
import { metaOf, readWireObject, wireObjectJson, type WireObject } from '../core/model/wireobject';
import { normalizeBlocks } from '../core/model/doc';
import { STANDARD_TYPES, mergeTypeDef, propertyKeys, readTypeDef, standardType, typeDefWire, type TypeDef } from '../core/model/typedef';
import { Json, JsonObject, canonicalJson, isJsonObject } from '../core/model/wire';
import { SearchIndex, type IndexedDoc } from '../core/search/fts';
import { VaultDb, type OutboxEntry, type StoredRecord } from '../core/storage/vaultdb';
import {
  closeVault,
  openRecord,
  sealRecord,
  vaultIdOf,
  type RecordKind,
  type VaultSession,
} from '../core/vault';
import type { RemoteOp } from '../core/sync/client';
import type { SyncNote } from '../core/sync/engine';
import { fromBase64 } from '../core/sync/engine';

export const RETENTION_DAYS = 30;
const DEFAULT_EPOCH = 1;

export interface TagBlockHit {
  objectId: string;
  blockId: string;
  text: string;
}

export interface TagEntry {
  name: string;
  color: string;
  parent: string;
  objects: Set<string>;
  blocks: TagBlockHit[];
}

export function newId(prefix: string): string {
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  let hex = '';
  for (const byte of bytes) hex += byte.toString(16).padStart(2, '0');
  return `${prefix}_${hex}`;
}

export function dailyId(date: string): string {
  return `daily-${date}`;
}

export const DAY_START_KEY = 'yaop.dayStartsAt';

export function readDayStartsAtHour(): number {
  try {
    const raw = Number(globalThis.localStorage?.getItem(DAY_START_KEY) ?? '0');
    return Number.isFinite(raw) ? Math.max(0, Math.min(6, Math.trunc(raw))) : 0;
  } catch {
    return 0;
  }
}

export function writeDayStartsAtHour(hour: number): void {
  const clamped = Math.max(0, Math.min(6, Math.trunc(hour)));
  try {
    globalThis.localStorage?.setItem(DAY_START_KEY, String(clamped));
  } catch {
    /* private mode */
  }
}

/** Logical journal date (`docs/product.md` §20): times before `startHour` count for the previous day. */
/** spec/object.md §Vault settings: a number truncated and clamped to 0–6, anything else 0. */
export function dayStartsAtOf(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(6, Math.trunc(value))) : 0;
}

export function localDate(now: Date, startHour: number = readDayStartsAtHour()): string {
  const shifted = startHour > 0 ? new Date(now.getTime() - startHour * 3_600_000) : now;
  const year = shifted.getFullYear();
  const month = String(shifted.getMonth() + 1).padStart(2, '0');
  const day = String(shifted.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isoNow(now = Date.now()): string {
  return new Date(now).toISOString();
}

export interface NewObjectInput {
  id?: string;
  typeId: string;
  title?: string;
  properties?: JsonObject;
}

export const VAULT_SETTINGS_ID = 'yaop-vault-settings';
export const VAULT_SETTINGS_TYPE = 'settings';

export class Workspace {
  readonly search = new SearchIndex();
  readonly objects = new Map<string, WireObject>();
  readonly types = new Map<string, TypeDef>();
  readonly clock: HybridLogicalClock;

  private readonly listeners = new Set<() => void>();
  /** One writer at a time: a save reads the previous state, so two must never interleave. */
  private saveChain: Promise<unknown> = Promise.resolve();
  private tagCache: Map<string, TagEntry> | null = null;
  private backlinkCache: Map<string, string[]> | null = null;
  private batchDepth = 0;
  private pendingEmit = false;

  /** Last seq applied from the server, persisted in meta (plain number, not content). */
  syncCursor = 0;
  /** Server vault fingerprint of the last handshake (detects a new/reset server). */
  serverVault = '';
  /** Last sync note, for the status bar. */
  lastNote: SyncNote | null = null;

  private constructor(
    readonly session: VaultSession,
    readonly db: VaultDb,
    readonly deviceId: string,
    node: string,
    private readonly nowMs: () => number,
  ) {
    this.clock = new HybridLogicalClock(node, nowMs);
  }

  static async open(options: {
    session: VaultSession;
    db: VaultDb;
    deviceId?: string;
    now?: () => number;
  }): Promise<Workspace> {
    const { session, db } = options;
    const now = options.now ?? (() => Date.now());
    const deviceId = options.deviceId ?? ((await db.getMeta<string>('device_id', '')) || newId('dev'));
    await db.setMeta('device_id', deviceId);
    const node = await hlcNodeFor(deviceId);
    const workspace = new Workspace(session, db, deviceId, node, now);

    for (const record of await db.allRecords()) {
      try {
        workspace.absorb(record);
      } catch {
        // A record from another epoch (or tampered) is skipped: failures are values.
      }
    }
    for (const object of workspace.objects.values()) workspace.clock.receive(object.hlc);
    workspace.syncCursor = Number(await db.getMeta<number>('cursor', 0)) || 0;
    workspace.serverVault = await db.getMeta<string>('server_vault', '');
    workspace.reindex();
    await workspace.applyRetention();
    return workspace;
  }

  // ── Reactivity ────────────────────────────────────────────────────────────────

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    if (this.batchDepth > 0) {
      this.pendingEmit = true;
      return;
    }
    for (const listener of this.listeners) listener();
  }

  /** Coalesces all `emit()` notifications during a bulk operation (e.g. sync pull) into one render. */
  async batch<T>(work: () => Promise<T>): Promise<T> {
    this.batchDepth += 1;
    try {
      return await work();
    } finally {
      this.batchDepth -= 1;
      if (this.batchDepth === 0 && this.pendingEmit) {
        this.pendingEmit = false;
        for (const listener of this.listeners) listener();
      }
    }
  }

  // ── Reads ─────────────────────────────────────────────────────────────────────

  get(id: string): WireObject | undefined {
    return this.objects.get(id);
  }

  all(): WireObject[] {
    return [...this.objects.values()].filter((o) => o.id !== VAULT_SETTINGS_ID);
  }

  /** Every stored object, the hidden vault settings included: what a backup must carry. */
  allForBackup(): WireObject[] {
    return [...this.objects.values()];
  }

  /** Synced E2EE vault preference: hour (0-6) when a new journal day starts. */
  getDayStartsAt(): number {
    const settings = this.objects.get(VAULT_SETTINGS_ID);
    // Until the settings object has synced, the last value this device saw.
    return settings ? dayStartsAtOf(settings.properties['day_starts_at']) : readDayStartsAtHour();
  }

  /** Saves `day_starts_at` inside a hidden E2EE synced object so all devices share it automatically. */
  async setDayStartsAt(hour: number): Promise<void> {
    const clamped = Math.max(0, Math.min(6, Math.trunc(hour)));
    writeDayStartsAtHour(clamped);
    const existing = this.objects.get(VAULT_SETTINGS_ID);
    const now = new Date().toISOString();
    if (existing) {
      await this.patch(VAULT_SETTINGS_ID, (obj) => {
        obj.properties['day_starts_at'] = clamped;
        obj.properties['is_template'] = true;
      });
      return;
    }
    const created: WireObject = {
      id: VAULT_SETTINGS_ID,
      type_id: VAULT_SETTINGS_TYPE,
      title: 'Vault Settings',
      title_runs: [],
      content: '',
      properties: {
        day_starts_at: clamped,
        is_template: true,
      },
      links: [],
      property_links: [],
      created_at: now,
      updated_at: now,
      trashed_at: '',
      schema_version: 1,
      hlc: '',
      field_hlc: {},
      block_hlc: {},
      block_anchor: {},
      deleted_blocks: {},
    };
    await this.save(created);
  }

  /** Objects of a type, trashed and templates excluded, newest first. */
  ofType(typeId: string): WireObject[] {
    return this.all()
      .filter((o) => o.type_id === typeId && o.trashed_at === '' && o.properties['is_template'] !== true)
      .sort((a, b) => compareHlc(b.hlc, a.hlc) || (a.id < b.id ? -1 : 1));
  }

  trashed(): WireObject[] {
    return this.all()
      .filter((o) => o.trashed_at !== '')
      .sort((a, b) => (a.trashed_at < b.trashed_at ? 1 : -1));
  }

  pinned(): WireObject[] {
    return this.ofTypeAll()
      .filter((o) => o.properties['pinned'] === true)
      .sort((a, b) => (a.title < b.title ? -1 : 1));
  }

  private ofTypeAll(): WireObject[] {
    return this.all().filter((o) => o.trashed_at === '' && o.properties['is_template'] !== true);
  }

  /** Standard type extended by the synced definition of the same id. */
  typeDef(id: string): TypeDef | undefined {
    return mergeTypeDef(standardType(id), this.types.get(id));
  }

  typeLabel(id: string, lang: 'es' | 'en'): string {
    const def = this.typeDef(id);
    return def ? (def.labels[lang] ?? def.labels.en ?? id) : id;
  }

  /** Custom types first (the ones the user made), then the standard ones. */
  customTypes(): TypeDef[] {
    return [...this.types.values()]
      .filter((def) => !standardType(def.id))
      .sort((a, b) => (a.id < b.id ? -1 : 1));
  }

  standardTypes(): TypeDef[] {
    return STANDARD_TYPES;
  }

  /** Objects of a type including user templates, for the type page counters. */
  countOfType(typeId: string): number {
    let count = 0;
    for (const object of this.objects.values()) {
      if (object.type_id === typeId && object.trashed_at === '') count += 1;
    }
    return count;
  }

  backlinks(id: string): string[] {
    if (!this.backlinkCache) {
      const map = new Map<string, string[]>();
      const addEdge = (fromId: string, targetId: string) => {
        if (targetId === '' || targetId === fromId) return;
        const list = map.get(targetId);
        if (list) {
          if (!list.includes(fromId)) list.push(fromId);
        } else {
          map.set(targetId, [fromId]);
        }
      };
      for (const object of this.ofTypeAll()) {
        for (const target of object.links) addEdge(object.id, target);
        for (const target of object.property_links) addEdge(object.id, target);
        for (const target of this.derivePropertyLinks(object)) addEdge(object.id, target);
      }
      for (const list of map.values()) list.sort();
      this.backlinkCache = map;
    }
    return this.backlinkCache.get(id) ?? [];
  }

  /** Object IDs referenced inside `properties` (e.g. Book.author, Book.recommended_by, or any object property). */
  derivePropertyLinks(object: WireObject): string[] {
    const out = new Set<string>();
    const skip = new Set(['blocks', 'tags', 'cover', 'pinned', 'is_template', 'icon', 'aliases', 'view', 'view_columns', 'query']);
    const check = (val: unknown) => {
      if (typeof val === 'string' && val !== '' && val !== object.id && this.objects.has(val)) {
        out.add(val);
      }
    };
    for (const [k, v] of Object.entries(object.properties)) {
      if (skip.has(k)) continue;
      if (typeof v === 'string') check(v);
      else if (Array.isArray(v)) {
        for (const item of v) check(item);
      }
    }
    return [...out].sort();
  }

  /**
   * Objects, block tags and colours of every real `#tag` in the vault.
   * Matches desktop (`workspace_objects.cpp::allTagsWithCounts`):
   * - Pass 1: register ONLY real Tag objects (`type_id === 'tag'`, not trashed/template).
   * - Pass 2: count non-trashed objects and block tag runs referencing those registered tags.
   * Never invents phantom tags from legacy `properties["tags"]` strings on web links.
   */
  tagIndex(): Map<string, TagEntry> {
    if (this.tagCache) return this.tagCache;
    const byKey = new Map<string, TagEntry>();
    for (const object of this.objects.values()) {
      if (object.type_id !== 'tag' || object.trashed_at !== '' || object.properties['is_template'] === true) {
        continue;
      }
      const clean = object.title.replace(/^#/, '').trim();
      if (clean === '') continue;
      const k = tagKey(clean);
      // spec/object.md §Tag colours: icon.color_hex, then the old web key, then the shared default.
      const icon = object.properties['icon'];
      const color =
        tagColorName(icon && typeof icon === 'object' && !Array.isArray(icon) ? (icon as JsonObject)['color_hex'] : undefined) ||
        tagColorName(object.properties['color']) ||
        tagDefaultColor(clean);
      const parent = typeof object.properties['parent'] === 'string' ? object.properties['parent'] : '';
      byKey.set(k, { name: clean, color, parent, objects: new Set(), blocks: [] });
    }

    for (const object of this.ofTypeAll()) {
      const tags = Array.isArray(object.properties['tags']) ? object.properties['tags'] : [];
      for (const tag of tags) {
        if (typeof tag !== 'string') continue;
        const clean = tag.replace(/^#/, '').trim();
        if (clean === '') continue;
        const found = byKey.get(tagKey(clean));
        if (found) found.objects.add(object.id);
      }
      const blocks = Array.isArray(object.properties['blocks'])
        ? (object.properties['blocks'] as JsonObject[])
        : [];
      for (const block of blocks) {
        const runs = Array.isArray(block['runs']) ? (block['runs'] as JsonObject[]) : [];
        for (const run of runs) {
          const name = typeof run['tag_name'] === 'string' ? run['tag_name'].replace(/^#/, '').trim() : '';
          if (name === '') continue;
          const hit = byKey.get(tagKey(name));
          if (!hit) continue;
          hit.objects.add(object.id);
          hit.blocks.push({
            objectId: object.id,
            blockId: String(block['id'] ?? ''),
            text: typeof run['text'] === 'string' ? run['text'] : `#${name}`,
          });
        }
      }
    }

    const map = new Map<string, TagEntry>();
    for (const entry of byKey.values()) map.set(entry.name, entry);
    this.tagCache = map;
    return map;
  }

  // ── Writes ────────────────────────────────────────────────────────────────────

  /** Creates the object in memory and saves it (stamped, sealed, queued). */
  async create(input: NewObjectInput): Promise<WireObject> {
    const now = this.nowMs();
    const id = input.id ?? newId(input.typeId);
    const properties: JsonObject = {
      blocks: [paragraph()],
      ...(input.properties ?? {}),
    };
    const object = readWireObject({
      id,
      type_id: input.typeId,
      title: input.title ?? '',
      properties,
      created_at: isoNow(now),
      updated_at: isoNow(now),
      schema_version: 1,
    });
    await this.save(object, { queue: true });
    return this.objects.get(id)!;
  }

  /** Ensures today's (or any day's) daily note exists without losing an edited one. */
  async ensureDaily(date: string): Promise<WireObject> {
    const existing = this.objects.get(dailyId(date));
    if (existing) {
      // Through `patch`: editing the live object in place would hide the change from the stamp.
      if (existing.trashed_at !== '') await this.restore(existing.id);
      return this.objects.get(dailyId(date))!;
    }
    return this.create({
      id: dailyId(date),
      typeId: 'journal',
      title: date,
      properties: { date },
    });
  }

  async patch(id: string, mutate: (object: WireObject) => void): Promise<WireObject | undefined> {
    return this.serialize(async () => {
      const current = this.objects.get(id);
      if (!current) return undefined;
      const draft = readWireObject(wireObjectJson(current));
      mutate(draft);
      return this.write(draft, { queue: true });
    });
  }

  /** Public save: queued behind any other write so it always sees the latest state. */
  async save(next: WireObject, options: { queue?: boolean } = {}): Promise<WireObject> {
    return this.serialize(() => this.write(next, options));
  }

  private serialize<T>(work: () => Promise<T>): Promise<T> {
    const run = this.saveChain.then(work, work);
    this.saveChain = run.catch(() => undefined);
    return run;
  }

  private async write(next: WireObject, options: { queue?: boolean } = {}): Promise<WireObject> {
    const previous = this.objects.get(next.id) ?? null;
    const nowStamp = this.clock.next();
    const meta = stamp(
      previous,
      next,
      previous ? metaOf(previous) : { hlc: '', field_hlc: {}, block_hlc: {}, deleted_blocks: {}, block_anchor: {} },
      nowStamp,
    );
    const changed = canonicalJson(meta as unknown as Json) !== canonicalJson((previous ? metaOf(previous) : null) as unknown as Json);
    const saved: WireObject = {
      ...next,
      hlc: changed || !previous ? nowStamp : (previous?.hlc ?? nowStamp),
      field_hlc: meta.field_hlc,
      block_hlc: meta.block_hlc,
      deleted_blocks: meta.deleted_blocks,
      block_anchor: meta.block_anchor,
      updated_at: changed || !previous ? isoNow(this.nowMs()) : next.updated_at,
    };
    const rawBlocks = saved.properties['blocks'];
    saved.properties = {
      ...saved.properties,
      blocks: normalizeBlocks(Array.isArray(rawBlocks) ? rawBlocks : []),
    };
    saved.links = deriveLinks(saved);
    saved.property_links = derivePropertyLinks(saved.id, saved.properties);
    this.objects.set(saved.id, saved);
    // Avoid rebuilding vault-wide backlink/tag caches on ordinary text edits.
    if (
      !previous ||
      previous.trashed_at !== saved.trashed_at ||
      previous.properties['is_template'] !== saved.properties['is_template'] ||
      !sameStringArray(previous.links, saved.links) ||
      !sameStringArray(previous.property_links, saved.property_links)
    ) {
      this.backlinkCache = null;
    }
    if (
      !previous ||
      saved.type_id === 'tag' ||
      previous.type_id === 'tag' ||
      previous.trashed_at !== saved.trashed_at ||
      previous.properties['is_template'] !== saved.properties['is_template'] ||
      canonicalJson(previous.properties['tags'] ?? null) !== canonicalJson(saved.properties['tags'] ?? null) ||
      hasBlockTagRuns(previous) ||
      hasBlockTagRuns(saved)
    ) {
      this.tagCache = null;
    }

    const record = await sealRecord(this.session, 'obj', saved.id, wireObjectJson(saved));
    await this.db.putRecord(toStored(record));
    if (options.queue !== false) await this.enqueue('obj', saved.id, record.wireId, record.blob);
    this.indexObject(saved);
    this.emit();
    return saved;
  }

  async trash(id: string): Promise<void> {
    await this.patch(id, (object) => {
      object.trashed_at = isoNow(this.nowMs());
    });
  }

  /**
   * A copy as a brand-new object, like desktop's `pkm::duplicateObject`: new id, new block and
   * group ids, not pinned, alive. Content, properties and references are kept. Fixed types
   * (media, journal, tag) are never duplicated.
   */
  async duplicate(id: string): Promise<WireObject | undefined> {
    const source = this.objects.get(id);
    if (!source || isFixedType(source.type_id)) return undefined;
    const properties = JSON.parse(JSON.stringify(source.properties)) as JsonObject;
    delete properties['pinned'];
    const blocks = properties['blocks'];
    if (Array.isArray(blocks)) {
      const groups = new Map<string, string>();
      properties['blocks'] = blocks.map((item) => {
        const block: JsonObject = { ...(item as JsonObject), id: crypto.randomUUID() };
        const group = typeof block['group_id'] === 'string' ? block['group_id'] : '';
        if (group !== '') {
          if (!groups.has(group)) groups.set(group, crypto.randomUUID());
          block['group_id'] = groups.get(group)!;
        }
        return block;
      });
    }
    return this.create({ typeId: source.type_id, title: source.title, properties });
  }

  /** Pins or unpins an object in the sidebar; unpinning removes the key, like desktop. */
  async togglePinned(id: string): Promise<void> {
    await this.patch(id, (object) => {
      const properties = { ...object.properties };
      if (properties['pinned'] === true) delete properties['pinned'];
      else properties['pinned'] = true;
      object.properties = properties;
    });
  }

  async restore(id: string): Promise<void> {
    await this.patch(id, (object) => {
      object.trashed_at = '';
    });
  }

  async purge(id: string): Promise<void> {
    await this.serialize(async () => {
      const record = await sealRecord(this.session, 'obj', id, {});
      await this.db.deleteRecord(record.wireId);
      await this.db.dequeue([record.wireId]);
      this.objects.delete(id);
      this.search.remove(id);
      this.markDirty();
      this.emit();
    });
  }

  async addTag(id: string, name: string): Promise<void> {
    const clean = name.replace(/^#/, '').trim();
    if (clean === '') return;
    await this.patch(id, (object) => {
      const tags = Array.isArray(object.properties['tags'])
        ? (object.properties['tags'] as Json[]).filter((tag): tag is string => typeof tag === 'string')
        : [];
      if (!tags.some((tag) => tagKey(tag) === tagKey(clean))) tags.push(clean);
      object.properties = { ...object.properties, tags };
    });
    await this.ensureTagObject(clean);
  }

  async removeTag(id: string, name: string): Promise<void> {
    await this.patch(id, (object) => {
      const tags = Array.isArray(object.properties['tags'])
        ? (object.properties['tags'] as Json[]).filter((tag): tag is string => typeof tag === 'string')
        : [];
      object.properties = { ...object.properties, tags: tags.filter((tag) => tagKey(tag) !== tagKey(name)) };
    });
  }

  private async ensureTagObject(name: string): Promise<void> {
    const id = tagKey(name);
    if (this.objects.has(id)) return;
    await this.create({ id, typeId: 'tag', title: name });
  }

  async setTagMeta(name: string, patch: { color?: string; parent?: string }): Promise<void> {
    const id = tagKey(name);
    if (!this.objects.has(id)) await this.create({ id, typeId: 'tag', title: name });
    await this.patch(id, (object) => {
      if (patch.color !== undefined) {
        // Stored where desktop and Android read it: the canonical hex in icon.color_hex.
        const properties = { ...object.properties };
        const icon = isJsonObject(properties['icon']) ? { ...(properties['icon'] as JsonObject) } : {};
        const hex = tagColorHex(patch.color === 'cyan' ? 'ice' : patch.color);
        if (hex === '') delete icon['color_hex'];
        else icon['color_hex'] = hex;
        if (Object.keys(icon).length === 0) delete properties['icon'];
        else properties['icon'] = icon;
        delete properties['color'];
        object.properties = properties;
      }
      if (patch.parent !== undefined) object.properties = { ...object.properties, parent: patch.parent };
    });
  }

  /** Renames a tag everywhere it appears (title, object tags, run tags). */
  async renameTag(from: string, to: string): Promise<void> {
    const clean = to.replace(/^#/, '').trim();
    const fromKey = tagKey(from);
    const toKey = tagKey(clean);
    for (const object of this.all()) {
      let touched = false;
      const tags = Array.isArray(object.properties['tags'])
        ? (object.properties['tags'] as Json[]).filter((tag): tag is string => typeof tag === 'string')
        : [];
      const nextTags = tags.filter((tag) => tagKey(tag) !== fromKey);
      if (nextTags.length !== tags.length) {
        if (!nextTags.some((tag) => tagKey(tag) === toKey)) nextTags.push(clean);
        touched = true;
      }
      const blocks = Array.isArray(object.properties['blocks'])
        ? (object.properties['blocks'] as JsonObject[])
        : [];
      const nextBlocks = blocks.map((block) => {
        const runs = Array.isArray(block['runs']) ? (block['runs'] as JsonObject[]) : [];
        const nextRuns = runs.map((run) => {
          if (typeof run['tag_name'] !== 'string' || tagKey(run['tag_name']) !== fromKey) return run;
          touched = true;
          return { ...run, text: `#${clean}`, tag_name: clean, tag_id: toKey };
        });
        return nextRuns === runs ? block : { ...block, runs: nextRuns };
      });
      const isRenamed = object.type_id === 'tag' && tagKey(object.title) === fromKey;
      if (isRenamed) touched = true;
      if (!touched) continue;
      const draft = readWireObject(wireObjectJson(object));
      draft.properties = { ...draft.properties, tags: nextTags, blocks: nextBlocks };
      if (isRenamed && fromKey === toKey) {
        draft.title = clean;
      } else if (isRenamed) {
        // A tag object is one per name: re-key it instead of renaming in place.
        const moved = readWireObject({ ...wireObjectJson(draft), id: toKey, title: clean });
        await this.save(moved, { queue: true });
        await this.purge(fromKey);
        continue;
      }
      await this.save(draft, { queue: true });
    }
    this.markDirty();
    this.emit();
  }

  async saveType(def: TypeDef): Promise<void> {
    this.types.set(def.id, def);
    const record = await sealRecord(this.session, 'type', def.id, typeDefWire(def) as unknown as Json);
    await this.db.putRecord(toStored(record));
    await this.enqueue('type', def.id, record.wireId, record.blob);
    this.emit();
  }

  async changeObjectType(id: string, to: string): Promise<void> {
    const object = this.objects.get(id);
    if (!object) return;
    const result = changeType(object.type_id, object.properties, to, propertyKeys(this.typeDef(to)));
    if (result.error) return;
    const draft = readWireObject({ ...wireObjectJson(object), type_id: result.typeId });
    draft.id = id;
    await this.save(draft, { queue: true });
  }

  // ── Sync plumbing (state/sync.ts drives the loop) ─────────────────────────────

  async enqueue(kind: RecordKind, realId: string, wireIdValue: string, blob: Uint8Array): Promise<void> {
    const entry: OutboxEntry = {
      wireId: wireIdValue,
      kind,
      keyEpoch: this.session.epoch,
      blob,
      updatedAt: this.nowMs(),
      opId: randomHex(16),
      deviceId: this.deviceId,
      queuedAt: this.nowMs(),
    };
    await this.db.enqueue(entry);
  }

  async outboxCount(): Promise<number> {
    return this.db.outboxCount();
  }

  async getMeta<T extends string | number | boolean | null>(key: string, fallback: T): Promise<T> {
    return this.db.getMeta(key, fallback);
  }

  async setMeta(key: string, value: string | number | boolean | null): Promise<void> {
    await this.db.setMeta(key, value);
  }

  /** Applies one remote op: decrypt, merge, store without re-stamping (spec/merge.md). */
  async applyRemote(op: RemoteOp): Promise<'applied' | 'skipped'> {
    if (op.key_epoch !== this.session.epoch) return 'skipped';
    if (op.kind === 'obj' || op.kind === 'asset_meta') {
      let payload: Json;
      try {
        payload = openRecord<Json>(this.session, 'obj', op.wire_id, fromBase64(op.blob));
      } catch {
        // Sealed for another key/epoch, or tampered: skip it, the pull goes on.
        return 'skipped';
      }
      const remote = readWireObject(payload);
      if (remote.id === '') return 'skipped';
      this.clock.receive(remote.hlc);
      // Merged inside the write queue: it must see whatever a local save just stored.
      await this.serialize(async () => {
        const local = this.objects.get(remote.id);
        const merged = local ? merge(local, remote) : remote;
        this.objects.set(merged.id, merged);
        this.markDirty();
        this.indexObject(merged);
        const record = await sealRecord(this.session, 'obj', merged.id, wireObjectJson(merged));
        await this.db.putRecord(toStored(record));
        this.emit();
      });
      return 'applied';
    }
    if (op.kind === 'type') {
      let payload: unknown;
      try {
        payload = openRecord<unknown>(this.session, 'type', op.wire_id, fromBase64(op.blob));
      } catch {
        return 'skipped';
      }
      const def = readTypeDef(payload);
      if (!def) return 'skipped';
      this.types.set(def.id, def);
      const record = await sealRecord(this.session, 'type', def.id, typeDefWire(def) as unknown as Json);
      await this.db.putRecord(toStored(record));
      this.emit();
      return 'applied';
    }
    return 'skipped';
  }

  private absorb(record: StoredRecord): void {
    if (record.kind === 'obj' || record.kind === 'asset_meta') {
      const payload = openRecord<Json>(this.session, 'obj', record.wireId, record.blob);
      const object = readWireObject(payload);
      if (object.id !== '') this.objects.set(object.id, object);
      return;
    }
    if (record.kind === 'type') {
      const payload = openRecord<unknown>(this.session, 'type', record.wireId, record.blob);
      const def = readTypeDef(payload);
      if (def) this.types.set(def.id, def);
    }
  }

  /** Drops objects whose 30 days are up (product §3.4); they emit no op. */
  async applyRetention(): Promise<void> {
    const cutoff = this.nowMs() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
    for (const object of [...this.objects.values()]) {
      if (object.trashed_at === '') continue;
      const when = Date.parse(object.trashed_at);
      if (!Number.isFinite(when) || when > cutoff) continue;
      const record = await sealRecord(this.session, 'obj', object.id, {});
      await this.db.deleteRecord(record.wireId);
      this.objects.delete(object.id);
      this.search.remove(object.id);
    }
    this.markDirty();
  }

  reindex(): void {
    this.search.build(
      [...this.objects.values()]
        .filter((object) => !(object.type_id === 'tag' && object.title === ''))
        .map(indexedDoc),
    );
  }

  private markDirty(): void {
    this.tagCache = null;
    this.backlinkCache = null;
  }

  /** One object into the in-memory index (per save; a rebuild is O(vault)). */
  private indexObject(object: WireObject): void {
    if (object.type_id === 'tag' && object.title === '') {
      this.search.remove(object.id);
      return;
    }
    this.search.upsert(indexedDoc(object));
  }

  /** Records a sync note for the status bar (never throws, never blocks a round). */
  note(note: SyncNote): void {
    this.lastNote = note;
    this.emit();
  }

  /** Inserts a bootstrap state as-is: full state, no merge, no outbox op. */
  adopt(object: WireObject): void {
    this.objects.set(object.id, object);
    this.markDirty();
    this.indexObject(object);
    this.clock.receive(object.hlc);
  }

  /** Writes every object currently in memory to the encrypted store (after a bootstrap). */
  async persistAll(): Promise<void> {
    const records: StoredRecord[] = [];
    for (const object of this.objects.values()) {
      const sealed = await sealRecord(this.session, 'obj', object.id, wireObjectJson(object));
      records.push(toStored(sealed));
    }
    await this.db.putRecords(records);
    this.emit();
  }

  vaultFingerprint(): string {
    return vaultIdOf(this.session);
  }

  /** Zeroes the VK and closes the store: locking or closing the tab calls this. */
  lock(): void {
    closeVault(this.session);
    this.db.close();
    this.objects.clear();
    this.types.clear();
    this.search.clear();
    this.listeners.clear();
  }
}

function toStored(record: { kind: RecordKind; wireId: string; keyEpoch: number; blob: Uint8Array; realId?: string }): StoredRecord {
  return {
    wireId: record.wireId,
    kind: record.kind,
    keyEpoch: record.keyEpoch,
    blob: record.blob,
    updatedAt: Date.now(),
  };
}

function randomHex(bytes: number): string {
  const buffer = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(buffer);
  let hex = '';
  for (const byte of buffer) hex += byte.toString(16).padStart(2, '0');
  return hex;
}

export function paragraph(): JsonObject {
  return { id: newId('b'), type: 'paragraph', text: '', runs: [] };
}

function indexedDoc(object: WireObject): IndexedDoc {
  const blocks = Array.isArray(object.properties['blocks'])
    ? (object.properties['blocks'] as JsonObject[])
    : [];
  return {
    id: object.id,
    title: object.title,
    typeId: object.type_id,
    tags: Array.isArray(object.properties['tags'])
      ? (object.properties['tags'] as Json[]).filter((tag): tag is string => typeof tag === 'string')
      : [],
    blocks: blocks.map((block) => ({
      id: String(block['id'] ?? ''),
      text: typeof block['text'] === 'string' ? block['text'] : textOfRuns(block),
    })),
    hidden: object.trashed_at !== '' || object.properties['is_template'] === true,
  };
}

function textOfRuns(block: JsonObject): string {
  const runs = Array.isArray(block['runs']) ? (block['runs'] as JsonObject[]) : [];
  return runs.map((run) => (typeof run['text'] === 'string' ? run['text'] : '')).join('');
}

function sameStringArray(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function hasBlockTagRuns(object: WireObject): boolean {
  const blocks = object.properties['blocks'];
  if (!Array.isArray(blocks)) return false;
  for (const block of blocks) {
    if (!block || typeof block !== 'object') continue;
    const runs = (block as JsonObject)['runs'];
    if (!Array.isArray(runs)) continue;
    for (const run of runs) {
      if (run && typeof run === 'object' && typeof (run as JsonObject)['tag_name'] === 'string') {
        return true;
      }
    }
  }
  return false;
}
