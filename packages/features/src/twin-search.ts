/** Finds a generation far away in time and place that lived like the visitor's. Pure, so it is tested directly. */
import type { HistoryTable } from "@lifeweave/data";
import { greatCircle, Quality, type RegionTable } from "@lifeweave/domain";

export interface TwinQuery {
  region: number;
  year: number;
  life: number;
  schooling: number | null;
}

export interface Twin {
  region: number;
  year: number;
  life: number;
  schooling: number | null;
  /** 0 = identical. */
  distance: number;
}

const sourced = (q: number) => q === Quality.Measured || q === Quality.Estimated;

export function findTwin(q: TwinQuery, h: HistoryTable, table: RegionTable): Twin | null {
  const n = h.years.length;
  const life = h.metrics.lifeExpectancy;
  const school = h.metrics.schooling;
  const me = table.at(q.region);
  const mySchooling = q.schooling !== null && Number.isFinite(q.schooling) ? q.schooling : null;
  if (!Number.isFinite(q.life)) return null;
  let best: { t: Twin; score: number } | null = null;
  for (const earlierOnly of [true, false]) {
    for (let r = 0; r < h.regions; r++) {
      if (r === q.region) continue;
      const them = table.at(r);
      const far = greatCircle(me.lat, me.lon, them.lat, them.lon) / Math.PI;
      for (let k = 0; k < n; k++) {
        const year = h.years[k];
        const gap = q.year - year;
        if (earlierOnly ? gap < 20 : Math.abs(gap) < 15) continue;
        const i = r * n + k;
        if (h.population[i] < 300000 || !Number.isFinite(life[i]) || !sourced(h.quality.lifeExpectancy[i])) continue;
        const dLife = Math.abs(life[i] - q.life) / 10;
        let d = dLife;
        let s: number | null = null;
        if (mySchooling !== null) {
          if (!Number.isFinite(school[i]) || !sourced(h.quality.schooling[i])) continue;
          s = school[i];
          d = Math.hypot(dLife, Math.abs(s - mySchooling) / 2);
        }
        if (d > 0.2) continue;
        // Closeness first; among near-equals, prefer the one furthest away in time and place.
        const score = d * 5 - Math.min(Math.abs(gap), 90) / 260 - far * 0.35;
        if (!best || score < best.score) best = { t: { region: r, year, life: life[i], schooling: s, distance: d }, score };
      }
    }
    if (best) return (best as { t: Twin }).t;
  }
  return null;
}
