/** Finds strands in space on the CPU, from the same window and maths the shaders use. Drives picking and labels. */
import type { WindowData } from "@lifeweave/data";
import { slotOf, strandCentre, windowsAlive, yScale, type AppConfig, type RegionTable, type ViewState, type Year } from "@lifeweave/domain";

export interface Spot {
  x: number;
  y: number;
  z: number;
  /** Strand radius in world units. */
  r: number;
}

export interface Hit {
  region: number;
  window: number | null;
  year: Year;
}

export interface Projector {
  /** World to screen pixels, plus how many pixels a world unit covers there. */
  project(x: number, y: number, z: number): { x: number; y: number; scale: number };
}

export class Locator {
  private window: WindowData | null = null;
  /** Generations actually drawn; the thinnest can be left out, and must not be picked unseen. */
  private drawn: Set<string> | null = null;
  constructor(private readonly table: RegionTable, private readonly config: AppConfig) {}

  use(w: WindowData) {
    this.window = w;
  }

  onlyDrawn(list: readonly { region: number; window?: number }[]) {
    this.drawn = new Set(list.map((s) => `${s.region}:${s.window}`));
  }

  private read(a: Float32Array, row: number, x: number, c: number): number {
    const n = this.window!.samples;
    const i = Math.floor(x);
    const p = (row * n + i) * 4 + c;
    return a[p] + (a[p + 4] - a[p]) * (x - i);
  }

  /** Centre of a country, or of one of its generations, at a year. */
  spot(region: number, window: number | null, year: Year, v: ViewState, scale: number): Spot | null {
    const w = this.window;
    if (!w) return null;
    const x = Math.min(w.samples - 1.001, Math.max(0, (Math.min(year, this.config.span.lastYear + 0.999) - w.start) / w.step));
    const rope = this.table.ropeOf[region];
    const single = window !== null && w.hasCohorts;
    const row = single ? region * this.config.span.cohortSlots + slotOf(window, this.config.span) : 0;
    const [px, py, pz] = strandCentre(
      {
        rope: [this.read(w.ropes, rope, x, 0), this.read(w.ropes, rope, x, 1)],
        region: [this.read(w.regions, region, x, 0), this.read(w.regions, region, x, 1)],
        strand: single ? [this.read(w.strands, row, x, 0), this.read(w.strands, row, x, 1)] : [0, 0],
      },
      year, v, scale, this.config.geometry,
    );
    return { x: px, y: py, z: pz, r: (single ? this.read(w.strands, row, x, 2) : this.read(w.regions, region, x, 2)) * scale };
  }

  cableRadius(year: Year): number | null {
    const w = this.window;
    if (!w || year < w.start || year > w.start + w.step * (w.samples - 1)) return null;
    return this.read(w.cable.length ? expand(w) : w.cable, 0, Math.min(w.samples - 1.001, (year - w.start) / w.step), 0);
  }

  /** The frontmost strand under a screen point. */
  pick(sx: number, sy: number, v: ViewState, scale: number, camera: Projector, singles: boolean, slack = 5): Hit | null {
    if (!this.window) return null;
    const rule = this.config.span;
    const perYear = yScale(v, this.config.geometry);
    let best: (Hit & { z: number; miss: number }) | null = null;
    const yearAt = (y: number) => {
      // Screen height to year at the axis, by secant steps on the projection.
      const a = camera.project(0, 0, 0);
      const b = camera.project(0, 1, 0);
      return v.focus + (y - a.y) / (b.y - a.y) / perYear;
    };
    const guess = yearAt(sy);
    const tryStrand = (region: number, window: number | null) => {
      let year = guess;
      let s: Spot | null = null;
      let p = { x: 0, y: 0, scale: 1 };
      let side0 = 0;
      let front = 0;
      let gap = 0;
      for (let i = 0; i < 6; i++) {
        s = this.spot(region, window, year, v, scale);
        if (!s) return;
        // Aim at the near surface under the pointer, not the centre line hidden behind it.
        p = camera.project(s.x, s.y, s.z);
        for (let k = 0; k < 2; k++) {
          const side = Math.min(s.r, Math.max(-s.r, (sx - p.x) / p.scale + (k ? side0 : 0)));
          side0 = side;
          front = s.z + Math.sqrt(Math.max(0, s.r ** 2 - side ** 2));
          p = camera.project(s.x + side, s.y, front);
        }
        gap = Math.abs(p.x - sx);
        const miss = (sy - p.y) / p.scale;
        if (Math.abs(miss) < 1e-4) break;
        year -= miss / perYear;
      }
      if (!s || s.r <= 0 || year < rule.firstYear || year > rule.lastYear + 1) return;
      if (window !== null) {
        const [a, b] = windowsAlive({ start: year, end: year }, rule);
        if (window < a || window > b) return;
      }
      const miss = gap < 0.35 ? 0 : gap;
      if (miss > slack) return;
      if (!best || (miss === 0 && best.miss > 0) || (miss === 0 ? front > best.z : best.miss > 0 && miss < best.miss)) best = { region, window, year, z: front, miss };
    };
    const [a, b] = windowsAlive({ start: guess - 1, end: guess + 1 }, rule);
    for (let r = 0; r < this.table.size; r++) {
      if (!singles || !this.window.hasCohorts) tryStrand(r, null);
      else for (let k = a; k <= b; k++) if (!this.drawn || this.drawn.has(`${r}:${k}`)) tryStrand(r, k);
    }
    return best && { region: (best as Hit).region, window: (best as Hit).window, year: (best as Hit).year };
  }
}

const cache = new WeakMap<WindowData, Float32Array>();
/** The cable radius as four-wide rows, to share one reader. */
function expand(w: WindowData): Float32Array {
  let a = cache.get(w);
  if (!a) {
    a = new Float32Array(w.samples * 4);
    for (let i = 0; i < w.samples; i++) a[i * 4] = w.cable[i];
    cache.set(w, a);
  }
  return a;
}
