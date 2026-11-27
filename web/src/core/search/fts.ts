// Local full-text index (product §17.4, docs/web-plan.md Fase 2).
//
// Everything runs in the browser: the server never sees a word. The index is in memory, built
// while the vault unlocks and updated per save, so it costs one pass over the objects instead of
// a query per keystroke. Tokens are compared lowercased with the same simple mapping the query
// contract uses (`spec/query.md` §Text), and a search matches by prefix.

import { lowerSimple } from '../model/wire';

export interface IndexedBlock {
  id: string;
  text: string;
}

export interface IndexedDoc {
  id: string;
  title: string;
  typeId: string;
  blocks: IndexedBlock[];
  tags: string[];
  /** Trashed and template objects stay out of the results. */
  hidden?: boolean;
}

export interface BlockHit {
  objectId: string;
  blockId: string;
  text: string;
}

export interface SearchResult {
  objects: Array<{ id: string; score: number }>;
  blocks: BlockHit[];
}

const MIN_TOKEN = 2;
const MAX_TOKEN = 48;
const MAX_BLOCK_HITS = 40;

/** Words of a text: letters/digits, lowercased, without the one-letter noise. */
export function tokenize(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/[^\p{L}\p{N}]+/u)) {
    const token = lowerSimple(raw);
    if (token.length < MIN_TOKEN) continue;
    out.push(token.slice(0, MAX_TOKEN));
  }
  return out;
}

export class SearchIndex {
  private readonly postings = new Map<string, Set<string>>();
  private readonly docs = new Map<string, IndexedDoc>();
  private readonly objectTokens = new Map<string, Set<string>>();

  get size(): number {
    return this.docs.size;
  }

  build(docs: Iterable<IndexedDoc>): void {
    this.clear();
    for (const doc of docs) this.upsert(doc);
  }

  clear(): void {
    this.postings.clear();
    this.docs.clear();
    this.objectTokens.clear();
  }

  upsert(doc: IndexedDoc): void {
    this.remove(doc.id);
    this.docs.set(doc.id, doc);
    const tokens = new Set<string>();
    for (const token of tokenize(doc.title)) tokens.add(token);
    for (const tag of doc.tags) {
      for (const token of tokenize(tag)) tokens.add(token);
      const whole = lowerSimple(tag.trim());
      if (whole.length >= MIN_TOKEN) tokens.add(whole);
    }
    for (const block of doc.blocks) {
      for (const token of tokenize(block.text)) tokens.add(token);
    }
    this.objectTokens.set(doc.id, tokens);
    for (const token of tokens) {
      let bucket = this.postings.get(token);
      if (!bucket) {
        bucket = new Set();
        this.postings.set(token, bucket);
      }
      bucket.add(doc.id);
    }
  }

  remove(id: string): void {
    const existing = this.objectTokens.get(id);
    if (!existing) return;
    for (const token of existing) {
      const bucket = this.postings.get(token);
      if (!bucket) continue;
      bucket.delete(id);
      if (bucket.size === 0) this.postings.delete(token);
    }
    this.objectTokens.delete(id);
    this.docs.delete(id);
  }

  /** Prefix search over objects and blocks; deterministic order (score, then id). */
  search(query: string, limit = 40): SearchResult {
    const needle = lowerSimple(query.trim());
    if (needle === '') return { objects: [], blocks: [] };
    const words = tokenize(needle);
    const scores = new Map<string, number>();

    const candidates = (word: string): Set<string> => {
      const direct = this.postings.get(word);
      if (direct) return direct;
      const out = new Set<string>();
      for (const [token, ids] of this.postings) {
        if (!token.startsWith(word)) continue;
        for (const id of ids) out.add(id);
      }
      // Cache the expansion so repeated prefixes stay cheap.
      this.postings.set(word, out);
      return out;
    };

    for (const word of words) {
      for (const id of candidates(word)) {
        const doc = this.docs.get(id);
        if (!doc || doc.hidden) continue;
        const title = lowerSimple(doc.title);
        let score = 1;
        if (title === word) score += 8;
        else if (title.startsWith(word)) score += 5;
        else if (title.includes(word)) score += 3;
        if (doc.tags.some((tag) => lowerSimple(tag) === word)) score += 4;
        if (doc.id === query.trim()) score += 20;
        scores.set(id, (scores.get(id) ?? 0) + score);
      }
    }

    const objects = [...scores.entries()]
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .slice(0, limit)
      .map(([id, score]) => ({ id, score }));

    const blocks: BlockHit[] = [];
    if (objects.length > 0) {
      for (const { id } of objects) {
        const doc = this.docs.get(id);
        if (!doc) continue;
        for (const block of doc.blocks) {
          if (block.text === '') continue;
          const text = lowerSimple(block.text);
          if (!words.some((word) => text.includes(word))) continue;
          blocks.push({ objectId: id, blockId: block.id, text: block.text });
          if (blocks.length >= MAX_BLOCK_HITS) break;
        }
        if (blocks.length >= MAX_BLOCK_HITS) break;
      }
    }
    return { objects, blocks };
  }

  /** Blocks whose text contains an exact `#tag` (spec/text.md §Spans, tag runs). */
  blocksWithTag(tagName: string): BlockHit[] {
    const needle = lowerSimple(`#${tagName.replace(/^#/, '')}`);
    const out: BlockHit[] = [];
    for (const doc of this.docs.values()) {
      if (doc.hidden) continue;
      for (const block of doc.blocks) {
        if (lowerSimple(block.text).includes(needle)) {
          out.push({ objectId: doc.id, blockId: block.id, text: block.text });
        }
      }
    }
    return out;
  }

  doc(id: string): IndexedDoc | undefined {
    return this.docs.get(id);
  }

  ids(): string[] {
    return [...this.docs.keys()];
  }
}
