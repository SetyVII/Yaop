// Wire JSON helpers shared by merge and query.
//
// The contracts (`spec/merge.md`, `spec/query.md`) work on the object's wire JSON, not on an
// internal model. Go canonicalises through `encoding/json`; here the same rules are written by
// hand: object keys sorted, numbers normalised through float64, strings by code point.

export type Json = null | boolean | number | string | Json[] | JsonObject;
export interface JsonObject {
  [key: string]: Json;
}

/** Canonical JSON: sorted keys, numbers normalised (1.0 === 1), no whitespace. */
export function canonicalJson(v: Json | undefined): string {
  if (v === undefined) return 'null';
  const out: string[] = [];
  writeCanonical(v, out);
  return out.join('');
}

function writeCanonical(v: Json | undefined, out: string[]): void {
  if (v === null || v === undefined) {
    out.push('null');
    return;
  }
  switch (typeof v) {
    case 'boolean':
      out.push(v ? 'true' : 'false');
      return;
    case 'number': {
      if (!Number.isFinite(v)) {
        out.push('null');
        return;
      }
      // Go marshals through float64 and JS prints the shortest round-trippable form, which is
      // the same shape for every value the vault stores.
      out.push(JSON.stringify(v === 0 ? 0 : v));
      return;
    }
    case 'string':
      out.push(JSON.stringify(v));
      return;
    case 'object': {
      if (Array.isArray(v)) {
        out.push('[');
        for (let i = 0; i < v.length; i++) {
          if (i > 0) out.push(',');
          writeCanonical(v[i], out);
        }
        out.push(']');
        return;
      }
      const obj = v as JsonObject;
      const keys = Object.keys(obj).sort(compareCodePoints);
      out.push('{');
      let first = true;
      for (const k of keys) {
        const value = obj[k];
        if (value === undefined) continue;
        if (!first) out.push(',');
        first = false;
        out.push(JSON.stringify(k), ':');
        writeCanonical(value, out);
      }
      out.push('}');
      return;
    }
  }
}

/** Structural JSON equality: key order does not matter and 1 equals 1.0. */
export function jsonEqual(a: Json | undefined, b: Json | undefined): boolean {
  return canonicalJson(a) === canonicalJson(b);
}

/** Compare two strings by Unicode code point (not by UTF-16 unit). */
export function compareCodePoints(a: string, b: string): number {
  if (a === b) return 0;
  const ai = a[Symbol.iterator]();
  const bi = b[Symbol.iterator]();
  for (;;) {
    const x = ai.next();
    const y = bi.next();
    if (x.done && y.done) return 0;
    if (x.done) return -1;
    if (y.done) return 1;
    const xc = x.value.codePointAt(0)!;
    const yc = y.value.codePointAt(0)!;
    if (xc !== yc) return xc < yc ? -1 : 1;
  }
}

/**
 * Unicode simple lowercase, one code point at a time (Go `unicode.ToLower`, spec/query.md
 * §Text). A mapping that would expand to several code points keeps its first one.
 */
export function lowerSimple(s: string): string {
  let out = '';
  for (const ch of s) {
    const lower = ch.toLowerCase();
    out += lower.length === 0 ? ch : (Array.from(lower)[0] ?? ch);
  }
  return out;
}

/** Deep copy through JSON, like Go's `normalizeAny` (drops undefined fields). */
export function normalizeJson<T extends Json | undefined>(v: T): Json {
  if (v === undefined) return null;
  return JSON.parse(JSON.stringify(v)) as Json;
}

export function isJsonObject(v: Json | undefined): v is JsonObject {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function asString(v: Json | undefined): string {
  return typeof v === 'string' ? v : '';
}

export function asNumber(v: Json | undefined): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
