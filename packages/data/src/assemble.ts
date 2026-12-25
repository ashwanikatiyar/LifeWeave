/** Turns tiles into the arrays the GPU draws from: positions, radii and colours for a window of time. */
import {
  computeLayout, keyAt, lerpKeys, normalise, oklabToLinear, oklchToOklab, PlaceAndMeasure, Quality, radiusFor, regionColour, RegionTable, strandInBundle, themeFor,
  type AppConfig, type Layout, type MetricDescriptor, type Mode, type Vec3,
} from "@lifeweave/domain";
import { read, readCode, type Source, type TileStore } from "./store.ts";

export interface WindowRequest {
  level: number;
  /** Year of the first sample, and how many samples. The step follows from the level. */
  start: number;
  samples: number;
  metric: string;
  /** Which palette to colour with. */
  mode: Mode;
  cohorts: boolean;
}

/** Row-major RGBA float arrays, `samples` wide. */
export interface WindowData extends WindowRequest {
  step: number;
  /** False while finer tiles are still on their way; the same call will deliver again. */
  complete: boolean;
  hasCohorts: boolean;
  /** x, z, radius, whole cable's radius per rope */
  ropes: Float32Array;
  /** x, z, radius, share of certain data per region */
  regions: Float32Array;
  /** x, z, radius, - per region and slot */
  strands: Float32Array;
  /** linear r, g, b, certainty per region */
  colours: Float32Array;
  /** cable radius per sample */
  cable: Float32Array;
}

export class Assembler {
  readonly table: RegionTable;
  readonly layout: Layout;
  private readonly base: Vec3[];
  private readonly mapping: Record<Mode, PlaceAndMeasure>;
  private readonly metrics: Map<string, MetricDescriptor>;

  constructor(private readonly store: TileStore, private readonly config: AppConfig) {
    this.table = new RegionTable(store.manifest.regions);
    this.layout = computeLayout(this.table, store.overview.header.years!, store.overview.column("population")!, config.geometry);
    this.base = this.table.list.map((r) => regionColour(r, config.theme));
    this.mapping = { night: new PlaceAndMeasure(config.theme), day: new PlaceAndMeasure(themeFor(config.theme, "day")) };
    this.metrics = new Map(config.metrics.map((m) => [m.id, m]));
  }

  build(req: WindowRequest): WindowData {
    const { store, config, layout } = this;
    const S = req.samples;
    const R = this.table.size;
    const P = this.table.ropes.length;
    const slots = config.span.cohortSlots;
    const step = store.stepAt(req.level);
    const end = req.start + step * (S - 1);
    const metric = this.metrics.get(req.metric)!;
    const mapping = this.mapping[req.mode];

    const src: Source[] = [];
    const keys: [number, number][] = [];
    for (let j = 0; j < S; j++) {
      const y = req.start + j * step;
      src.push(store.source(req.level, y));
      keys.push(keyAt(layout.years, y));
    }
    const hasCohorts = req.cohorts && src.every((s) => s.file.has("cohort:share"));

    const out: WindowData = {
      ...req, step, hasCohorts, complete: store.isReady(req.level, req.start, end),
      ropes: new Float32Array(P * S * 4), regions: new Float32Array(R * S * 4),
      strands: new Float32Array(hasCohorts ? R * slots * S * 4 : 4), colours: new Float32Array(R * S * 4), cable: new Float32Array(S),
    };
    for (let j = 0; j < S; j++) {
      out.cable[j] = lerpKeys(layout.cable, 1, 0, keys[j]);
      for (let p = 0; p < P; p++) {
        const o = (p * S + j) * 4;
        for (let c = 0; c < 3; c++) out.ropes[o + c] = lerpKeys(layout.ropes, P * 3, p * 3 + c, keys[j]);
        out.ropes[o + 3] = out.cable[j];
      }
    }

    // Columns are looked up once per file, not once per sample.
    const col = (id: string) => {
      const seen = new Map<object, Float32Array | null>();
      return (s: Source) => {
        let c = seen.get(s.file);
        if (c === undefined) seen.set(s.file, (c = s.file.column(id)));
        return c;
      };
    };
    const population = col("population");
    const value = req.metric === "population" ? population : col(`metric:${req.metric}`);
    const quality = col(`quality:${req.metric}`);
    const share = col("cohort:share");
    const lab = new Float32Array(S * 3);
    const certain = new Float32Array(S);
    const reach = config.theme.smoothingSamples;

    for (let r = 0; r < R; r++) {
      for (let j = 0; j < S; j++) {
        const o = (r * S + j) * 4;
        const radius = radiusFor(read(population(src[j]), r, src[j]), config.geometry);
        out.regions[o] = lerpKeys(layout.regions, R * 3, r * 3, keys[j]);
        out.regions[o + 1] = lerpKeys(layout.regions, R * 3, r * 3 + 1, keys[j]);
        out.regions[o + 2] = radius;
        const v = read(value(src[j]), r, src[j]);
        const known = v > 0 || (v === 0 && req.metric !== "population");
        certain[j] = readCode(quality(src[j]), r, src[j]) === Quality.Measured ? 1 : 0;
        lab.set(oklchToOklab(mapping.oklch(this.base[r], known ? normalise(metric, v) : NaN, certain[j] === 1)), j * 3);
        if (!hasCohorts) continue;
        for (let s = 0; s < slots; s++) {
          const q = ((r * slots + s) * S + j) * 4;
          const k = strandInBundle(s, slots, read(share(src[j]), r * slots + s, src[j]), radius, config.geometry);
          out.strands[q] = k.x;
          out.strands[q + 1] = k.z;
          out.strands[q + 2] = k.r;
        }
      }
      for (let j = 0; j < S; j++) {
        const o = (r * S + j) * 4;
        // Blend neighbours in OKLab, so one noisy year cannot flash and data fades in where it begins.
        const mix: Vec3 = [0, 0, 0];
        let n = 0;
        for (let q = Math.max(0, j - reach); q <= Math.min(S - 1, j + reach); q++) {
          const w = reach + 1 - Math.abs(q - j);
          for (let c = 0; c < 3; c++) mix[c] += lab[q * 3 + c] * w;
          n += w;
        }
        for (let c = 0; c < 3; c++) mix[c] /= n;
        out.colours.set(oklabToLinear(mix).map((v) => Math.min(1, Math.max(0, v))), o);
        out.colours[o + 3] = certain[j];
      }
    }
    return out;
  }
}
