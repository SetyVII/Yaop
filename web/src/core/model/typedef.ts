// Type definitions (`spec/types.md`, yaop-types/1).
//
// Standard types are NOT synced: every client builds them from fixtures/types/standard.json so a
// value written on one device means the same on the others. A synced type with the same id
// extends the standard one (standard properties first, then the extra keys and options).

import standard from '../../../../spec/fixtures/types/standard.json';

export type PropertyKind =
  | 'text'
  | 'number'
  | 'date'
  | 'select'
  | 'multi_select'
  | 'checkbox'
  | 'url'
  | 'object'
  | 'media';

export interface PropertyOption {
  id: string;
  labels: Record<string, string>;
  color: string;
}

export interface PropertyDef {
  key: string;
  labels: Record<string, string>;
  kind: PropertyKind;
  system?: boolean;
  /** Optional target object type id for `kind === 'object'` (e.g. `'person'`). */
  target_type?: string;
  options?: PropertyOption[];
}

export interface TypeDef {
  id: string;
  labels: Record<string, string>;
  properties: PropertyDef[];
}

export interface StandardTypes {
  version: number;
  palette: string[];
  types: TypeDef[];
}

export const STANDARD: StandardTypes = standard as unknown as StandardTypes;

export const STANDARD_TYPES: TypeDef[] = STANDARD.types;

export const STANDARD_PALETTE: string[] = STANDARD.palette;

/** Palette name (spec/types.md) → CSS custom property suffix in tokens.css. */
export function paletteName(color: string | undefined): string {
  const name = (color ?? '').trim().toLowerCase();
  if (name === 'ice') return 'cyan';
  return STANDARD_PALETTE.includes(name) ? name : 'gray';
}

export function typeLabel(def: TypeDef | undefined, lang: 'es' | 'en'): string {
  if (!def) return '';
  return def.labels[lang] ?? def.labels.en ?? def.id;
}

export function propertyLabel(def: PropertyDef, lang: 'es' | 'en'): string {
  return def.labels[lang] ?? def.labels.en ?? def.key;
}

export function standardType(id: string): TypeDef | undefined {
  return STANDARD_TYPES.find((type) => type.id === id);
}

/**
 * Spec/types.md rule 5: the standard definition first, then the synced properties whose key is
 * new. For a standard select, standard options come first and synced ones are appended.
 */
export function mergeTypeDef(standardDef: TypeDef | undefined, synced: TypeDef | undefined): TypeDef {
  const base: TypeDef = standardDef ?? { id: synced?.id ?? '', labels: synced?.labels ?? {}, properties: [] };
  if (!synced) return base;
  const keys = new Set(base.properties.map((p) => p.key));
  const extra = (synced.properties ?? []).filter((p) => !keys.has(p.key));
  const merged = (base.properties ?? []).map((property) => {
    const extraDef = (synced.properties ?? []).find((p) => p.key === property.key);
    if (!extraDef) return property;
    let next: PropertyDef = { ...property };
    if (extraDef.target_type !== undefined) next = { ...next, target_type: extraDef.target_type };
    if (extraDef.kind === 'object' && property.kind === 'text') next = { ...next, kind: 'object' };
    if (property.options) {
      const optionIds = new Set(property.options.map((o) => o.id));
      const options = [...property.options, ...(extraDef.options ?? []).filter((o) => !optionIds.has(o.id))];
      next = { ...next, options };
    }
    return next;
  });
  return {
    id: base.id,
    labels: { ...base.labels, ...synced.labels },
    properties: [...merged, ...extra],
  };
}

/** Property keys of a type, used by changeType (spec/schema.md). */
export function propertyKeys(def: TypeDef | undefined): string[] {
  return def?.properties.map((p) => p.key) ?? [];
}

/** A type definition is a wire object with an id, labels and properties; nothing else is kept. */
export function readTypeDef(value: unknown): TypeDef | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Record<string, unknown>;
  const id = typeof raw['id'] === 'string' ? raw['id'] : '';
  if (id === '') return null;
  const labels = (raw['labels'] as Record<string, string> | undefined) ?? { en: id };
  const properties = Array.isArray(raw['properties'])
    ? (raw['properties'] as PropertyDef[])
        .filter((p) => typeof p?.key === 'string' && typeof p?.kind === 'string')
        .map((p) => (p.options === undefined ? p : { ...p, options: readOptions(p.options) }))
    : [];
  return { id, labels, properties };
}

/**
 * Options arrive in several shapes: `{id, labels, color}` (spec), `{id, label, color}` (type op,
 * mobile) or a plain string (server defaults). Normalise to the spec shape; drop what has no id.
 */
export function readOptions(value: unknown): PropertyOption[] {
  if (!Array.isArray(value)) return [];
  const out: PropertyOption[] = [];
  for (const el of value as unknown[]) {
    if (typeof el === 'string') {
      if (el !== '') out.push({ id: el, labels: { en: el, es: el }, color: 'gray' });
      continue;
    }
    if (typeof el !== 'object' || el === null) continue;
    const o = el as Record<string, unknown>;
    const label = typeof o['label'] === 'string' ? o['label'] : '';
    const id = typeof o['id'] === 'string' && o['id'] !== '' ? o['id'] : label;
    if (id === '') continue;
    const rawLabels = typeof o['labels'] === 'object' && o['labels'] !== null ? (o['labels'] as Record<string, unknown>) : {};
    const labels: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawLabels)) if (typeof v === 'string') labels[k] = v;
    if (Object.keys(labels).length === 0) labels['en'] = label || id;
    out.push({ id, labels, color: typeof o['color'] === 'string' ? o['color'] : 'gray' });
  }
  return out;
}

export function emptyTypeDef(id: string, name: string): TypeDef {
  return { id, labels: { es: name, en: name }, properties: [] };
}
