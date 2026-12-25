/**
 * Cross-section layout. Countries start where they are on the map, then circles push apart until they
 * no longer overlap. Each keyframe starts from the one after it, so nothing jumps through time.
 */
import type { GeometryConfig } from "./config/schema.ts";
import { radiusFor } from "./helix.ts";
import type { RegionTable } from "./region.ts";

export interface Layout {
  years: Float64Array;
  /** [keyframe][region] x, z, radius */
  regions: Float32Array;
  /** [keyframe][rope] x, z, radius */
  ropes: Float32Array;
  /** [keyframe] radius of the whole cable */
  cable: Float32Array;
}

interface Disc {
  x: number;
  z: number;
  r: number;
}

function relax(discs: Disc[], iterations: number, gravity: number): void {
  const live = discs.filter((d) => d.r > 0);
  for (let it = 0; it < iterations; it++) {
    const pull = it < iterations * 0.6 ? gravity : 0; // gather first, then only push apart
    for (const d of live) {
      d.x *= 1 - pull;
      d.z *= 1 - pull;
    }
    for (let i = 0; i < live.length; i++) {
      const a = live[i];
      for (let j = i + 1; j < live.length; j++) {
        const b = live[j];
        const need = a.r + b.r;
        let dx = b.x - a.x;
        let dz = b.z - a.z;
        if (Math.abs(dx) >= need || Math.abs(dz) >= need) continue;
        let d = Math.hypot(dx, dz);
        if (d >= need) continue;
        if (d < 1e-9) {
          dx = Math.cos(i * 2.4);
          dz = Math.sin(i * 2.4);
          d = 1;
        }
        const push = (need - Math.hypot(b.x - a.x, b.z - a.z)) / d;
        const wa = (b.r * b.r) / (a.r * a.r + b.r * b.r); // the lighter one moves
        a.x -= dx * push * wa;
        a.z -= dz * push * wa;
        b.x += dx * push * (1 - wa);
        b.z += dz * push * (1 - wa);
      }
    }
  }
}

function recentre(discs: Disc[]): number {
  let m = 0;
  let cx = 0;
  let cz = 0;
  for (const d of discs) {
    m += d.r * d.r;
    cx += d.x * d.r * d.r;
    cz += d.z * d.r * d.r;
  }
  if (!m) return 0;
  let reach = 0;
  for (const d of discs) {
    d.x -= cx / m;
    d.z -= cz / m;
    if (d.r > 0) reach = Math.max(reach, Math.hypot(d.x, d.z) + d.r);
  }
  return reach;
}

/** Softens positions over time (Gaussian, in years) so strands bend rather than kink. Radii stay exact. */
function smoothKeys(a: Float32Array, stride: number, years: Float64Array, sigma: number): void {
  if (!sigma) return;
  const src = a.slice();
  const keys = years.length;
  for (let k = 0; k < keys; k++) {
    const gap = Math.max(k > 0 ? years[k] - years[k - 1] : 0, k < keys - 1 ? years[k + 1] - years[k] : 0);
    const s = Math.max(sigma, gap * 1.1);
    const near: [number, number][] = [];
    let sum = 0;
    for (let q = 0; q < keys; q++) {
      const d = (years[q] - years[k]) / s;
      if (Math.abs(d) > 3) continue;
      // Each keyframe speaks for the years around it, so uneven spacing leaves no crease.
      const covers = (years[Math.min(keys - 1, q + 1)] - years[Math.max(0, q - 1)]) / 2;
      const w = Math.exp(-0.5 * d * d) * covers;
      near.push([q, w]);
      sum += w;
    }
    for (let i = 0; i < stride; i++) {
      if (i % 3 === 2) continue;
      let v = 0;
      for (const [q, w] of near) v += src[q * stride + i] * w;
      a[k * stride + i] = v / sum;
    }
  }
}

/** population is region-major: [region][keyframe]. */
export function computeLayout(table: RegionTable, years: ArrayLike<number>, population: ArrayLike<number>, g: GeometryConfig): Layout {
  const K = years.length;
  const R = table.size;
  const P = table.ropes.length;
  const { iterations, gravity, ropeGap, smoothing } = g.packing;
  const out: Layout = { years: Float64Array.from(years), regions: new Float32Array(K * R * 3), ropes: new Float32Array(K * P * 3), cable: new Float32Array(K) };

  const members = table.ropes.map((_, p) => table.list.flatMap((_, i) => (table.ropeOf[i] === p ? [i] : [])));
  const now = (i: number) => radiusFor(population[i * K + K - 1], g);
  const discs: Disc[] = table.list.map(() => ({ x: 0, z: 0, r: 0 }));
  const ropes: Disc[] = members.map((ids, p) => {
    const lon = ids.reduce((s, i) => s + table.at(i).lon, 0) / ids.length;
    const lat = ids.reduce((s, i) => s + table.at(i).lat, 0) / ids.length;
    const spread = Math.sqrt(ids.reduce((s, i) => s + now(i) ** 2, 0));
    for (const i of ids) {
      const r = table.at(i);
      discs[i].x = (((r.lon - lon + 540) % 360) - 180) * 0.03 * spread;
      discs[i].z = (r.lat - lat) * 0.045 * spread;
    }
    const a = (p / members.length) * Math.PI * 2;
    return { x: Math.cos(a) * 1.4, z: Math.sin(a) * 1.4, r: 0 };
  });

  for (let k = K - 1; k >= 0; k--) {
    const first = k === K - 1;
    members.forEach((ids, p) => {
      const group = ids.map((i) => discs[i]);
      const before = ropes[p].r;
      let area = 0;
      for (const i of ids) {
        discs[i].r = radiusFor(population[i * K + k], g);
        area += discs[i].r ** 2;
      }
      const shrink = before > 0 && area > 0 ? Math.min(1, (Math.sqrt(area) * 1.12) / before) : 1;
      if (!first && shrink < 1) for (const d of group) (d.x *= shrink), (d.z *= shrink);
      relax(group, first ? iterations * 14 : iterations, gravity);
      ropes[p].r = recentre(group) * ropeGap;
    });
    relax(ropes, first ? 240 : iterations * 2, gravity);
    out.cable[k] = recentre(ropes);
    discs.forEach((d, i) => out.regions.set([d.x, d.z, d.r], (k * R + i) * 3));
    ropes.forEach((d, i) => out.ropes.set([d.x, d.z, d.r], (k * P + i) * 3));
  }
  smoothKeys(out.regions, R * 3, out.years, smoothing);
  smoothKeys(out.ropes, P * 3, out.years, smoothing);
  return out;
}

/** Fractional position of a year among uneven keyframes: [index, blend]. */
export function keyAt(years: ArrayLike<number>, year: number): [number, number] {
  let lo = 0;
  let hi = years.length - 1;
  if (year <= years[0]) return [0, 0];
  if (year >= years[hi]) return [hi - 1, 1];
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (years[mid] <= year) lo = mid;
    else hi = mid;
  }
  return [lo, (year - years[lo]) / (years[hi] - years[lo])];
}

export function lerpKeys(a: ArrayLike<number>, stride: number, offset: number, [k, f]: [number, number]): number {
  const p = k * stride + offset;
  return a[p] * (1 - f) + a[p + stride] * f;
}
