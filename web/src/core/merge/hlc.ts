// Hybrid logical clock, `spec/merge.md` §HLC.
//
// Format: `<13-digit wall>-<4 hex counter>-<8 hex node>`. `""` sorts before every stamp, and a
// stamp without a node sorts before one with a node at the same wall and counter.

export interface ParsedHlc {
  wall: number;
  counter: number;
  node: string;
}

export function parseHlc(h: string): ParsedHlc {
  const parts = h.trim().split('-');
  const wall = Number.parseInt(parts[0] ?? '', 10);
  const counter = Number.parseInt(parts[1] ?? '', 16);
  const node = parts.length >= 3 ? (parts[2] ?? '') : '';
  return {
    wall: Number.isFinite(wall) ? wall : 0,
    counter: Number.isFinite(counter) ? counter : 0,
    node,
  };
}

export function formatHlc(wall: number, counter: number, node: string): string {
  const w = String(Math.max(0, Math.trunc(wall))).padStart(13, '0');
  const c = Math.max(0, Math.trunc(counter)).toString(16).padStart(4, '0');
  return node === '' ? `${w}-${c}` : `${w}-${c}-${node}`;
}

/** Total order: wall, then counter, then node. `""` is the smallest stamp. */
export function compareHlc(a: string, b: string): number {
  if (a === b) return 0;
  if (a === '') return -1;
  if (b === '') return 1;
  const x = parseHlc(a);
  const y = parseHlc(b);
  if (x.wall !== y.wall) return x.wall < y.wall ? -1 : 1;
  if (x.counter !== y.counter) return x.counter < y.counter ? -1 : 1;
  if (x.node !== y.node) return x.node < y.node ? -1 : 1;
  return 0;
}

export function maxHlc(a: string, b: string): string {
  return compareHlc(a, b) >= 0 ? a : b;
}

/** 8 lowercase hex chars of SHA-256(device_id) — the node of a device. */
export async function hlcNodeFor(deviceId: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(deviceId));
  return bytesToHex(new Uint8Array(digest)).slice(0, 8);
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (const b of bytes) out += b.toString(16).padStart(2, '0');
  return out;
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * One device's clock. Every HLC seen from another device goes through `receive` so the next
 * stamp is greater than anything this device has seen.
 */
export class HybridLogicalClock {
  private wall = 0;
  private counter = 0;

  constructor(
    readonly node: string,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** A new stamp, strictly greater than any stamp seen or produced. */
  next(): string {
    const physical = Math.max(0, Math.trunc(this.now()));
    if (physical > this.wall) {
      this.wall = physical;
      this.counter = 0;
    } else {
      this.counter += 1;
      if (this.counter > 0xffff) {
        this.wall += 1;
        this.counter = 0;
      }
    }
    return formatHlc(this.wall, this.counter, this.node);
  }

  /** Absorb a remote stamp (pull, SSE). */
  receive(remote: string): void {
    if (remote === '') return;
    const r = parseHlc(remote);
    if (r.wall > this.wall) {
      this.wall = r.wall;
      this.counter = r.counter;
    } else if (r.wall === this.wall && r.counter > this.counter) {
      this.counter = r.counter;
    }
  }

  get current(): string {
    return formatHlc(this.wall, this.counter, this.node);
  }
}
