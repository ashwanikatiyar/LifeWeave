/** Decides what to load and draw for a view. Pure functions: no GPU, easily tested. */
import type { WindowData } from "@lifeweave/data";
import { hash01, lifeSpan, slotOf, windowsAlive, type AppConfig, type Mode, type RegionTable, type SceneSpec, type ViewState } from "@lifeweave/domain";
import type { FibreInstance } from "./layers/fibres.ts";
import type { TubeInstance } from "./layers/tubes.ts";

export interface LodPolicy {
  /** Pyramid level for a zoom, given the level in use (for hysteresis). */
  level(yearsPerScreen: number, current: number | null): number;
  /** 0 = whole countries, 1 = single generations. */
  detail(yearsPerScreen: number): number;
  samples(yearsPerScreen: number): number;
}

export class ScreenErrorLod implements LodPolicy {
  constructor(private readonly config: AppConfig, private readonly maxLevel: number) {}
  private stepAt(level: number) {
    return this.config.span.rootSpanYears / 2 ** level / this.config.span.samplesPerTile;
  }
  level(yps: number, current: number | null): number {
    const need = (yps * this.config.lod.windowMargin) / this.samples(yps);
    let l = 0;
    while (l < this.maxLevel && this.stepAt(l + 1) >= need) l++;
    // Going finer waits until the finer window has room to spare, so a hovering zoom never flips back and forth.
    if (current !== null && l === current + 1 && this.stepAt(l) < need * 1.18) return current;
    return l;
  }
  samples(yps: number): number {
    // Without generations there is far less to load per sample, so the wide views can be finely sampled.
    return this.detail(yps * 0.8) > 0 ? this.config.lod.windowSamples : this.config.lod.wideSamples;
  }
  detail(yps: number): number {
    const [far, near] = this.config.lod.bundleToStrandYears;
    const t = Math.min(1, Math.max(0, (Math.log(far) - Math.log(yps)) / (Math.log(far) - Math.log(near))));
    return t * t * (3 - 2 * t);
  }
}

export interface WindowPlan {
  level: number;
  start: number;
  samples: number;
  cohorts: boolean;
}

/** One coarse window over all of history. With it loaded, travelling at any speed needs nothing more. */
export function wholeHistory(config: AppConfig): WindowPlan {
  const { span, lod, rail } = config;
  const step = span.rootSpanYears / 2 ** rail.wideLevel / span.samplesPerTile;
  return { level: rail.wideLevel, start: span.rootEndYear - step * (lod.wideSamples - 1), samples: lod.wideSamples, cohorts: false };
}

/** The next window to load, or null if the one in hand still covers the view. */
export function planWindow(v: ViewState, paint: { metric: string; mode: Mode }, have: (WindowPlan & { metric: string; mode: Mode; step: number }) | null, lod: LodPolicy, config: AppConfig): WindowPlan | null {
  const level = lod.level(v.yearsPerScreen, have?.level ?? null);
  const step = config.span.rootSpanYears / 2 ** level / config.span.samplesPerTile;
  const samples = lod.samples(v.yearsPerScreen);
  const cohorts = level >= config.span.cohortMinLevel && lod.detail(v.yearsPerScreen * 0.8) > 0;
  if (have && have.level === level && have.samples === samples && have.metric === paint.metric && have.mode === paint.mode && (have.cohorts || !cohorts)) {
    const reach = v.yearsPerScreen * 0.62;
    const last = Math.min(v.focus + reach, config.span.lastYear);
    const first = Math.max(v.focus - reach, config.span.firstYear);
    if (first >= have.start && last <= have.start + have.step * (samples - 1)) return null;
  }
  return { level, start: (Math.round(v.focus / step) - samples / 2) * step, samples, cohorts };
}

const keptSet = (s: SceneSpec) => ({ cohorts: new Set(s.highlights.map((h) => `${h.region}:${h.window}`)), regions: new Set(s.regions) });

export function planBundles(w: WindowData, table: RegionTable, scene: SceneSpec): TubeInstance[] {
  const kept = keptSet(scene);
  const out: TubeInstance[] = [];
  for (let r = 0; r < table.size; r++) out.push({ rope: table.ropeOf[r], region: r, strandRow: -1, from: -1e6, to: 1e6, seed: hash01(r, 5), kept: kept.regions.has(r) ? 1 : 0 });
  return out;
}

interface Living {
  region: number;
  window: number;
  row: number;
  from: number;
  to: number;
  radius: number;
}

function living(w: WindowData, table: RegionTable, config: AppConfig): Living[] {
  const rule = config.span;
  const end = Math.min(w.start + w.step * (w.samples - 1), rule.lastYear);
  const [a, b] = windowsAlive({ start: Math.max(w.start, rule.firstYear), end }, rule);
  const out: Living[] = [];
  for (let k = a; k <= b; k++) {
    const life = lifeSpan(k, rule);
    const slot = slotOf(k, rule);
    // Thickest around the end of the birth window; look there and at the edges of what is loaded.
    const probe = [life.start + rule.cohortYears * 0.6, life.start + rule.cohortYears, life.start + rule.cohortYears * 2]
      .map((y) => Math.min(w.samples - 1, Math.max(0, Math.round((Math.min(y, rule.lastYear) - w.start) / w.step))));
    for (let r = 0; r < table.size; r++) {
      const row = r * rule.cohortSlots + slot;
      let radius = 0;
      for (const j of probe) radius = Math.max(radius, w.strands[(row * w.samples + j) * 4 + 2]);
      if (radius > 0) out.push({ region: r, window: k, row, from: life.start - w.start, to: life.end - w.start, radius });
    }
  }
  return out;
}

export function planStrands(w: WindowData, table: RegionTable, config: AppConfig, scene: SceneSpec, scale: number, px: number, cap: number): TubeInstance[] {
  const kept = keptSet(scene);
  return living(w, table, config)
    .filter((s) => (s.radius * scale) / px > config.lod.minStrandPx * 0.5)
    .sort((x, y) => y.radius - x.radius)
    .slice(0, cap)
    .map((s) => ({
      rope: table.ropeOf[s.region], region: s.region, strandRow: s.row, window: s.window, from: s.from, to: s.to, seed: hash01(s.region, s.window),
      kept: kept.regions.has(s.region) || kept.cohorts.has(`${s.region}:${s.window}`) ? 1 : 0,
    }));
}

export function planHighlights(w: WindowData, table: RegionTable, config: AppConfig, scene: SceneSpec): TubeInstance[] {
  const rule = config.span;
  return scene.highlights.map((h) => {
    const life = lifeSpan(h.window, rule);
    return {
      rope: table.ropeOf[h.region], region: h.region, strandRow: h.region * rule.cohortSlots + slotOf(h.window, rule),
      from: life.start - w.start, to: life.end - w.start, seed: 0.5, kept: 1,
    };
  });
}

/** Shares fibres out by thickness. Each fibre keeps its identity, so replanning never makes them jump. */
function spread(groups: { weight: number; make: (k: number) => FibreInstance }[], total: number): FibreInstance[] {
  const sum = groups.reduce((s, g) => s + g.weight, 0) || 1;
  const out: { order: number; f: FibreInstance }[] = [];
  for (const g of groups) {
    const n = Math.max(1, Math.round((g.weight / sum) * total));
    for (let k = 0; k < n; k++) out.push({ order: (k + 0.5) / n, f: g.make(k) });
  }
  return out.sort((a, b) => a.order - b.order).map((x) => x.f);
}

export function planRegionFibres(w: WindowData, table: RegionTable, scene: SceneSpec, total: number): FibreInstance[] {
  const kept = keptSet(scene);
  const groups = table.list.map((_, r) => {
    let sum = 0;
    for (let j = 0; j < w.samples; j += 8) sum += w.regions[(r * w.samples + j) * 4 + 2] / Math.max(w.cable[j], 1e-9);
    return {
      weight: sum ** 1.25,
      make: (k: number): FibreInstance => ({ rope: table.ropeOf[r], region: r, strandRow: -1, from: -1e6, to: 1e6, seed: hash01(r, k, 1), seed2: hash01(r, k, 2), kept: kept.regions.has(r) ? 1 : 0 }),
    };
  });
  return spread(groups, total);
}

export function planStrandFibres(w: WindowData, table: RegionTable, config: AppConfig, scene: SceneSpec, total: number): FibreInstance[] {
  const kept = keptSet(scene);
  const groups = living(w, table, config).map((s) => {
    const keep = kept.regions.has(s.region) || kept.cohorts.has(`${s.region}:${s.window}`) ? 1 : 0;
    return {
      weight: s.radius ** 1.25,
      make: (k: number): FibreInstance => ({ rope: table.ropeOf[s.region], region: s.region, strandRow: s.row, from: s.from, to: s.to, seed: hash01(s.region, s.window * 4096 + k, 1), seed2: hash01(s.region, s.window * 4096 + k, 2), kept: keep }),
    };
  });
  return spread(groups.sort((a, b) => b.weight - a.weight).slice(0, 4000), total);
}
