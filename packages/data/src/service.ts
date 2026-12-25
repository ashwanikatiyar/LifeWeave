/** Everything the app can ask of the data, independent of whether it runs in a worker. */
import { birthSpan, keyAt, lerpKeys, radiusFor, RegionTable, slotOf, strandInBundle, type AppConfig, type Offsets, type Year } from "@lifeweave/domain";
import { Assembler, type WindowData, type WindowRequest } from "./assemble.ts";
import type { Manifest } from "./manifest.ts";
import type { TileProvider } from "./provider.ts";
import { read, readCode, TileStore } from "./store.ts";

export interface Figure {
  value: number;
  quality: number;
}

export interface Inspection {
  region: number;
  year: Year;
  figures: Record<string, Figure>;
  /** The generation asked about, if any. */
  cohort?: { window: number; alive: number; female: number; quality: number; peak: number; peakYear: Year };
}

/** Region-level history at uneven keyframes, for searches and world sums. Arrays are [region][keyframe]. */
export interface HistoryTable {
  years: number[];
  regions: number;
  population: Float32Array;
  metrics: Record<string, Float32Array>;
  quality: Record<string, Float32Array>;
}

export interface Opened {
  manifest: Manifest;
  cable: { years: Float64Array; radius: Float32Array };
}

export class DataService {
  private constructor(private readonly store: TileStore, private readonly assembler: Assembler, private readonly config: AppConfig) {}

  static async open(provider: TileProvider, config: AppConfig): Promise<DataService> {
    const store = await TileStore.open(provider, config.budgets.tileCacheMB * 1e6);
    return new DataService(store, new Assembler(store, config), config);
  }

  opened(): Opened {
    return { manifest: this.store.manifest, cable: { years: this.assembler.layout.years, radius: this.assembler.layout.cable } };
  }

  /** Delivers at once from what is loaded, then again when finer tiles arrive. */
  async window(req: WindowRequest, deliver: (w: WindowData) => void, stale: () => boolean = () => false): Promise<void> {
    const end = req.start + this.store.stepAt(req.level) * (req.samples - 1);
    const now = this.assembler.build(req);
    deliver(now);
    if (now.complete) return;
    await this.store.ensure(req.level, req.start, end);
    if (!stale()) deliver({ ...this.assembler.build(req), complete: true });
  }

  async prefetch(level: number, from: Year, to: Year): Promise<void> {
    await this.store.ensure(level, from, to);
  }

  async inspect(region: number, year: Year, window?: number): Promise<Inspection> {
    const { store, config } = this;
    const max = store.manifest.maxLevel;
    const rule = config.span;
    const span = window === undefined ? { start: year, end: year } : birthSpan(window, rule);
    await store.ensure(max, Math.min(year, span.start), Math.max(year, span.end));
    const s = store.source(max, year);
    const pop = read(s.file.column("population"), region, s);
    const figures: Record<string, Figure> = {};
    for (const m of config.metrics) {
      const value = m.id === "population" ? pop || NaN : read(s.file.column(`metric:${m.id}`), region, s);
      figures[m.id] = { value, quality: Number.isFinite(value) ? readCode(s.file.column(`quality:${m.id}`), region, s) : 255 };
    }
    const out: Inspection = { region, year, figures };
    if (window !== undefined) {
      const row = region * rule.cohortSlots + slotOf(window, rule);
      const people = (y: number) => {
        const q = store.source(max, y);
        return read(q.file.column("population"), region, q) * read(q.file.column("cohort:share"), row, q);
      };
      let peak = 0;
      let peakYear = span.start;
      for (let y = span.start; y <= Math.min(rule.lastYear, span.end + 12); y++) {
        const p = people(y);
        if (p > peak) [peak, peakYear] = [p, y];
      }
      const inside = year >= span.start && year < span.start + rule.cohortYears * rule.cohortSlots;
      out.cohort = {
        window, peak, peakYear, alive: inside ? people(year) || 0 : 0,
        female: read(s.file.column("cohort:female"), row, s), quality: readCode(s.file.column("quality:cohort"), region, s),
      };
    }
    return out;
  }

  /** Where a strand sits in the cable's cross-section, so the camera can turn it to face the viewer. */
  async offsets(region: number, window: number | null, year: Year): Promise<Offsets> {
    const { store, config } = this;
    const { layout, table } = this.assembler;
    const key = keyAt(layout.years, year);
    const at = (a: Float32Array, stride: number, i: number): [number, number] => [lerpKeys(a, stride * 3, i * 3, key), lerpKeys(a, stride * 3, i * 3 + 1, key)];
    let strand: [number, number] = [0, 0];
    if (window !== null) {
      await store.ensure(store.manifest.maxLevel, year, year);
      const s = store.source(store.manifest.maxLevel, year);
      const slot = slotOf(window, config.span);
      const bundle = radiusFor(read(s.file.column("population"), region, s), config.geometry);
      const p = strandInBundle(slot, config.span.cohortSlots, read(s.file.column("cohort:share"), region * config.span.cohortSlots + slot, s) || 0, bundle, config.geometry);
      strand = [p.x, p.z];
    }
    return { rope: at(layout.ropes, table.ropes.length, table.ropeOf[region]), region: at(layout.regions, table.size, region), strand };
  }

  /** People alive in one generation, year by year. */
  async lifeCurve(region: number, window: number, metrics: string[]): Promise<{ years: number[]; alive: number[]; metrics: Record<string, number[]> }> {
    const { store, config } = this;
    const rule = config.span;
    const from = window * rule.cohortYears;
    const to = Math.min(rule.lastYear, from + rule.cohortYears * rule.cohortSlots - 1);
    await store.ensure(store.manifest.maxLevel, from, to);
    const row = region * rule.cohortSlots + slotOf(window, rule);
    const out = { years: [] as number[], alive: [] as number[], metrics: Object.fromEntries(metrics.map((m) => [m, [] as number[]])) };
    for (let y = from; y <= to; y++) {
      const s = store.source(store.manifest.maxLevel, y);
      out.years.push(y);
      out.alive.push(read(s.file.column("population"), region, s) * read(s.file.column("cohort:share"), row, s) || 0);
      for (const m of metrics) out.metrics[m].push(read(s.file.column(`metric:${m}`), region, s));
    }
    return out;
  }

  history(): HistoryTable {
    const f = this.store.overview;
    const ids = this.config.metrics.map((m) => m.id).filter((id) => id !== "population");
    return {
      years: f.header.years!, regions: f.header.regions, population: f.column("population")!.slice(),
      metrics: Object.fromEntries(ids.map((id) => [id, f.column(`metric:${id}`)!.slice()])),
      quality: Object.fromEntries(["population", ...ids].map((id) => [id, f.column(`quality:${id}`)!.slice()])),
    };
  }

  get table(): RegionTable {
    return this.assembler.table;
  }
}
