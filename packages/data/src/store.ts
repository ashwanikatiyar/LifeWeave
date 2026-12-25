/**
 * TileStore: fetches, decodes and keeps tiles, evicting the least recently used. The pyramid is sparse:
 * where a tile does not exist, its nearest ancestor already holds everything known about those years.
 */
import { keyAt } from "@lifeweave/domain";
import { decodeFile, type DecodedFile } from "./format.ts";
import type { Manifest } from "./manifest.ts";
import type { TileProvider } from "./provider.ts";

/** One output sample: which file to read, the left-hand sample in it, and how far towards the next. */
export interface Source {
  file: DecodedFile;
  i: number;
  f: number;
}

const key = (level: number, index: number, group: string) => `${level}/${index}/${group}`;

export class TileStore {
  private readonly files = new Map<string, string>();
  private readonly ready = new Map<string, DecodedFile>();
  private readonly pending = new Map<string, Promise<DecodedFile | null>>();

  constructor(
    private readonly provider: TileProvider,
    readonly manifest: Manifest,
    readonly overview: DecodedFile,
    private readonly maxBytes: number,
  ) {
    for (const t of manifest.tiles) this.files.set(key(t.l, t.i, t.g), t.f);
  }

  static async open(provider: TileProvider, maxBytes: number): Promise<TileStore> {
    const manifest = await provider.manifest();
    return new TileStore(provider, manifest, await decodeFile(await provider.file(manifest.overview)), maxBytes);
  }

  tileYears(level: number) {
    return this.manifest.span.rootSpanYears / 2 ** level;
  }
  stepAt(level: number) {
    return this.tileYears(level) / this.manifest.span.samplesPerTile;
  }
  private indexAt(level: number, year: number) {
    const s = this.manifest.span;
    return Math.min(2 ** level - 1, Math.max(0, Math.floor((year - (s.rootEndYear - s.rootSpanYears)) / this.tileYears(level))));
  }

  /** The finest existing tile at or above a level that covers a year. */
  private resolve(level: number, year: number, group: string): string | null {
    for (let l = level; l >= 0; l--) {
      const k = key(l, this.indexAt(l, year), group);
      if (this.files.has(k)) return k;
    }
    return null;
  }

  private load(k: string): Promise<DecodedFile | null> {
    const hit = this.ready.get(k);
    if (hit) {
      this.ready.delete(k); // move to the young end
      this.ready.set(k, hit);
      return Promise.resolve(hit);
    }
    let p = this.pending.get(k);
    if (!p) {
      p = this.provider
        .file(this.files.get(k)!)
        .then(decodeFile)
        .then((f) => {
          this.ready.set(k, f);
          this.evict();
          return f;
        })
        .catch((e) => {
          console.warn(`Tile ${k} could not be loaded; showing coarser data instead.`, e);
          return null;
        })
        .finally(() => this.pending.delete(k));
      this.pending.set(k, p);
    }
    return p;
  }

  private evict() {
    let total = 0;
    for (const f of this.ready.values()) total += f.bytes;
    for (const [k, f] of this.ready) {
      if (total <= this.maxBytes || this.ready.size <= 4) break;
      this.ready.delete(k);
      total -= f.bytes;
    }
  }

  private keysFor(level: number, from: number, to: number, group: string): string[] {
    const s = this.manifest.span;
    const lo = Math.max(from, s.firstYear);
    const hi = Math.min(to, s.lastYear);
    const out = new Set<string>();
    for (let y = lo; ; y = Math.min(hi, y + this.tileYears(level))) {
      const k = this.resolve(level, y, group);
      if (k) out.add(k);
      if (y >= hi) break;
    }
    return [...out];
  }

  isReady(level: number, from: number, to: number, group = "world") {
    return this.keysFor(level, from, to, group).every((k) => this.ready.has(k));
  }

  async ensure(level: number, from: number, to: number, group = "world"): Promise<void> {
    await Promise.all(this.keysFor(level, from, to, group).map((k) => this.load(k)));
  }

  /** The best data in memory for a year right now: finest loaded ancestor, else the overview. */
  source(level: number, year: number, group = "world"): Source {
    const y = Math.min(this.manifest.span.lastYear, Math.max(this.manifest.span.firstYear, year));
    for (let l = level; l >= 0; l--) {
      const f = this.ready.get(key(l, this.indexAt(l, y), group));
      if (!f) continue;
      const x = (y - f.header.start) / f.header.step;
      const i = Math.min(f.header.samples - 2, Math.floor(x));
      // Samples past the last data year are empty, so stop at the last real one.
      const end = (this.manifest.span.lastYear - f.header.start) / f.header.step;
      if (i + 1 > end) return { file: f, i: Math.max(0, Math.floor(end) - 1), f: 1 };
      const begin = (this.manifest.span.firstYear - f.header.start) / f.header.step;
      if (i < begin) return { file: f, i: Math.ceil(begin), f: 0 };
      return { file: f, i, f: x - i };
    }
    const [i, f] = keyAt(this.overview.header.years!, y);
    return { file: this.overview, i, f };
  }
}

/** Value of one row at a source position; NaN on either side of the gap means no value. */
export function read(column: Float32Array | null, row: number, s: Source): number {
  if (!column) return NaN;
  const p = row * s.file.header.samples + s.i;
  if (s.f === 0) return column[p];
  if (s.f === 1) return column[p + 1];
  return column[p] * (1 - s.f) + column[p + 1] * s.f;
}

/** Codes cannot be averaged, so take the nearer side. */
export const readCode = (column: Float32Array | null, row: number, s: Source) => (column ? column[row * s.file.header.samples + s.i + (s.f >= 0.5 ? 1 : 0)] : 255);
