// Tag colours (`spec/object.md` §Tag colours): stored as the canonical hex of a palette name in
// `icon.color_hex`, read back as a palette name so each theme draws its own shade.

import { tagKey } from './spans';

export const TAG_PALETTE: ReadonlyArray<readonly [string, string]> = [
  ['blue', '#1D4ED8'], ['purple', '#6D28D9'], ['red', '#B91C1C'], ['green', '#15803D'],
  ['yellow', '#A16207'], ['orange', '#C2410C'], ['teal', '#0F766E'], ['pink', '#BE185D'],
  ['ice', '#0E7490'], ['gray', '#57534E'],
];

/** Canonical hex stored for a palette name ('' for an unknown name). */
export function tagColorHex(name: string): string {
  const key = name.trim().toLowerCase();
  return TAG_PALETTE.find(([n]) => n === key)?.[1] ?? '';
}

/** A stored value as a palette name; '' when it carries no colour. */
export function tagColorName(value: unknown): string {
  if (typeof value !== 'string') return '';
  const v = value.trim();
  if (tagColorHex(v) !== '') return v.toLowerCase();
  const hsl = hexHsl(v);
  if (!hsl) return '';
  const [h, s, l] = hsl;
  if (s < 0.18 || l > 0.97 || l < 0.05) return 'gray';
  let best = '';
  let bestD = Infinity;
  for (const [name, hex] of TAG_PALETTE.slice(0, -1)) {
    const ph = (hexHsl(hex) as [number, number, number])[0];
    let d = Math.abs(h - ph);
    d = Math.min(d, 360 - d);
    if (d < bestD) {
      best = name;
      bestD = d;
    }
  }
  return best;
}

/** Colour of a tag that has none: palette[sum of the UTF-8 bytes of its key mod 9]. */
export function tagDefaultColor(tagName: string): string {
  let sum = 0;
  for (const byte of new TextEncoder().encode(tagKey(tagName))) sum += byte;
  return (TAG_PALETTE[sum % 9] as readonly [string, string])[0];
}

function hexHsl(v: string): [number, number, number] | null {
  if (!/^#[0-9a-fA-F]{6}$/.test(v)) return null;
  const n = parseInt(v.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn;
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return [h, s, l];
}
