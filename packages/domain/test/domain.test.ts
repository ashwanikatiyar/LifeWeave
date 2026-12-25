import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  birthSpan, computeLayout, decodeShare, encodeShare, formatPeople, formatSpan, formatYear, greatCircle, hash01, linearToOklab, oklabDistance, oklabToLinear, oklabToOklch,
  oklchToOklab, PlaceAndMeasure, radialScale, regionColour, RailScale, RegionTable, slotOf, strandCentre, themeFor, ticks, tokenYear, toTimePoint, toYear, travel, windowOf, windowsAlive, yearToken,
  type Region, type Vec3, type ViewState,
} from "../src/index.ts";
import { defaultConfig, parseConfig } from "../src/config/index.ts";

const g = defaultConfig.geometry;
const theme = defaultConfig.theme;
const rule = defaultConfig.span;
const regions = JSON.parse(readFileSync(join(import.meta.dirname, "../../../data/packs/v1/manifest.json"), "utf8")).regions as Region[];

describe("time", () => {
  it("counts days across the turn of the era", () => {
    expect(toTimePoint(1)).toBe(0);
    expect(toTimePoint(0)).toBe(-366); // 1 BCE was a leap year
    expect(toTimePoint(1970) - toTimePoint(1969, 12, 31)).toBe(1);
    expect(toTimePoint(1970)).toBe(719162);
  });
  it("round-trips 200,000 years", () => {
    for (const y of [-200000, -9999, -1, 0, 1, 1582, 2026]) expect(toYear(toTimePoint(y))).toBe(y);
    expect(toYear(toTimePoint(2000, 7, 2))).toBeCloseTo(2000.5, 2);
  });
  it("names years", () => {
    expect(formatYear(0)).toBe("1 BCE");
    expect(formatYear(-9999)).toBe("10,000 BCE");
    expect(formatYear(79, "long")).toBe("79 CE");
    expect(formatSpan(-499, -448)).toBe("500–449 BCE");
    expect(formatSpan(1346, 1353)).toBe("1346–1353");
  });
  it("puts ruler ticks on round BCE years", () => {
    const t = ticks({ start: -9999, end: 2023 }).map((y) => formatYear(y));
    expect(t).toContain("10,000 BCE");
    expect(t).toContain("2000");
    expect(t.every((x) => /00/.test(x))).toBe(true);
  });
});

describe("generations", () => {
  it("finds the birth window and never shares a slot with a living generation", () => {
    expect(birthSpan(windowOf(1999, rule), rule)).toEqual({ start: 1975, end: 2000 });
    expect(birthSpan(windowOf(-1, rule), rule)).toEqual({ start: -25, end: 0 });
    for (let y = -9999; y < 2024; y += 7) {
      const alive = new Set<number>();
      for (let b = y - 99; b <= y; b++) alive.add(windowOf(b, rule));
      expect(new Set([...alive].map((w) => slotOf(w, rule))).size).toBe(alive.size);
    }
  });
  it("lists the windows alive in a span", () => {
    const [a, b] = windowsAlive({ start: 1900, end: 2000 }, rule);
    expect(birthSpan(a, rule).start).toBe(1800);
    expect(birthSpan(b, rule).start).toBe(2000);
  });
});

describe("colour", () => {
  it("converts there and back", () => {
    for (const c of [[0.8, 0.12, 160], [0.3, 0.02, 20], [0.7, 0.1, 300]] as Vec3[]) {
      const back = oklabToOklch(linearToOklab(oklabToLinear(oklchToOklab(c))));
      c.forEach((v, i) => expect(back[i]).toBeCloseTo(v, 3));
    }
  });
  const table = new RegionTable(regions);
  it("lets neighbours blend rather than clash", () => {
    const lab = (r: Region) => oklchToOklab(regionColour(r, theme));
    let worst = { d: 0, pair: "" };
    for (const r of table.list) {
      for (const n of r.neighbours) {
        const o = table.index(n);
        if (o < 0 || table.at(o).rope !== r.rope) continue;
        if (greatCircle(r.lat, r.lon, table.at(o).lat, table.at(o).lon) * 6371 > 2000) continue; // giants such as China have far-off centres
        const d = oklabDistance(lab(r), lab(table.at(o)));
        if (d > worst.d) worst = { d, pair: `${r.id}-${n}` };
      }
    }
    expect(worst.d, worst.pair).toBeLessThan(0.12);
  });
  it("stays luminous, never neon, and lightness always carries the measurement", () => {
    const map = new PlaceAndMeasure(theme);
    for (const r of table.list) {
      const base = regionColour(r, theme);
      let last = 0;
      for (let t = 0; t <= 1; t += 0.1) {
        const [l, c] = map.oklch(base, t, true);
        expect(c).toBeLessThanOrEqual(theme.maxChroma);
        expect(l).toBeGreaterThan(last);
        last = l;
      }
    }
  });
});

it("day mode: more is deeper, every strand stands clear of the paper", () => {
  const day = themeFor(theme, "day");
  const map = new PlaceAndMeasure(day);
  const paper = oklchToOklab(day.background.top);
  for (const r of new RegionTable(regions).list) {
    const base = regionColour(r, day);
    let last = 1;
    for (let t = 0; t <= 1; t += 0.1) {
      const c = map.oklch(base, t, true);
      expect(c[0]).toBeLessThan(last);
      last = c[0];
      expect(c[1]).toBeLessThanOrEqual(day.maxChroma);
      expect(oklabDistance(oklchToOklab(c), paper)).toBeGreaterThan(0.15);
    }
  }
  expect(themeFor(theme, "night")).toBe(theme);
});

describe("the time rail", () => {
  const s = new RailScale(rule, defaultConfig.rail);
  it("maps every year to one place and back", () => {
    let last = -1;
    for (let y = -9999; y <= 2023; y += 13) {
      expect(s.at(y)).toBeGreaterThan(last);
      last = s.at(y);
      expect(s.year(last)).toBeCloseTo(y, 4);
    }
    expect([s.at(-9999), s.at(2023)]).toEqual([0, 1]);
  });
  it("gives recent centuries the room they need", () => {
    expect(1 - s.at(1900)).toBeGreaterThan(0.12); // 1% of the years, over 12% of the rail
    expect(s.at(1) ).toBeLessThan(0.5);
  });
  it("moves the cable by the same share of the screen wherever the thumb is", () => {
    for (const y of [-8000, -500, 1200, 1850, 2000]) {
      const years = s.year(s.at(y) + 0.002) - y;
      expect(years / s.zoom(y) / 0.002).toBeCloseTo(1 / defaultConfig.rail.screenShare, 0);
    }
  });
  it("slows down as the pointer slides away", () => expect([0, 100, 400].map((d) => s.speed(d))).toEqual([1, 0.25, 0.06]));
});

describe("cable shape", () => {
  const view: ViewState = { focus: 1500, yearsPerScreen: 400, rotation: 0.3, tilt: 0, phase: [0, 0, 0] };
  const o = { rope: [1, 0.2], region: [0.3, -0.1], strand: [0.05, 0.02] } as const;
  it("keeps every coil where it was while travelling", () => {
    const later = travel(view, 37, g);
    for (const y of [1400, 1500, 1622]) {
      const a = strandCentre(o, y, view, 1, g);
      const b = strandCentre(o, y, later, 1, g);
      expect(b[0]).toBeCloseTo(a[0], 6);
      expect(b[2]).toBeCloseTo(a[2], 6);
      expect(a[1] - b[1]).toBeCloseTo((37 * g.viewHeight) / 400, 6);
    }
  });
  it("shows true widening zoomed out, and a legible width zoomed in", () => {
    const far = { ...view, yearsPerScreen: 12000 };
    expect(radialScale(far, 0.02, 1, g)).toBeCloseTo(radialScale(far, 0.9, 1, g), 9);
    const near = { ...view, yearsPerScreen: 100 };
    expect(radialScale(near, 0.02, 1, g) * 0.02).toBeCloseTo(g.closeRadius, 6);
  });
  it("packs countries with little overlap", () => {
    const table = new RegionTable(regions);
    const pop = new Float32Array(regions.length * 3);
    regions.forEach((_, i) => {
      const p = 10 ** (4 + hash01(i) * 5);
      pop.set([p / 900, p / 20, p], i * 3);
    });
    const l = computeLayout(table, [0, 1000, 2000], pop, { ...g, packing: { ...g.packing, smoothing: 0 } });
    const R = regions.length;
    let overlap = 0;
    let area = 0;
    for (let i = 0; i < R; i++) {
      const [x, z, r] = l.regions.slice((2 * R + i) * 3, (2 * R + i) * 3 + 3);
      area += r * r;
      for (let j = i + 1; j < R; j++) {
        if (table.ropeOf[i] !== table.ropeOf[j]) continue;
        const [x2, z2, r2] = l.regions.slice((2 * R + j) * 3, (2 * R + j) * 3 + 3);
        const gap = r + r2 - Math.hypot(x - x2, z - z2);
        if (gap > 0) overlap += Math.min(gap, r, r2) ** 2;
      }
    }
    expect(overlap / area).toBeLessThan(0.05);
  });
});

describe("share links", () => {
  const parts = [{ key: "me", tokens: ["1999", "IND"] }, { key: "family", tokens: ["father", "1968", "IND"] }];
  it("round-trip using only letters, digits and hyphens", () => {
    const s = encodeShare(parts);
    expect(s).toMatch(/^[A-Za-z0-9-]+$/);
    expect(decodeShare(`#${s}`)).toEqual(parts);
    for (const y of [-9999, -1, 0, 1999]) expect(tokenYear(yearToken(y))).toBe(y);
  });
  it("survive damage", () => {
    for (const bad of ["", "#", "#v9-me-1", "#v1-me", "#v1-me-999-1", "#v1--", "#%00", `#v1-${"a-".repeat(3000)}`]) expect(Array.isArray(decodeShare(bad))).toBe(true);
    expect(decodeShare("#v1-me-2-1999-IND-family-3-father")).toEqual([parts[0]]);
  });
});

it("finds countries however people type them", () => {
  const t = new RegionTable(regions);
  expect(t.search("ind")[0].id).toBe("IND");
  expect(t.search("cote")[0].id).toBe("CIV");
  expect(t.search("USA")[0].id).toBe("USA");
  expect(t.search("korea").map((r) => r.id)).toContain("KOR");
  expect(t.under("world/europe").length).toBeGreaterThan(40);
});

it("words large numbers", () => {
  expect(formatPeople(8.089e9)).toBe("8.09 billion");
  expect(formatPeople(23.24e6)).toBe("23.2 million");
  expect(formatPeople(14737)).toBe("14,700");
});

it("rejects a bad config and names the key", () => {
  expect(() => parseConfig({ ...defaultConfig, geometry: { ...g, gamma: 9 } })).toThrow(/geometry\.gamma/);
  expect(() => parseConfig({ ...defaultConfig, metrics: [] })).toThrow(/metrics/);
});

/** Shared with the future Swift port: the same inputs must give the same positions there. */
it("matches the recorded test vectors", () => {
  const cases = [
    { focus: 1500, yearsPerScreen: 400, rotation: 0.3, tilt: 0, phase: [0, 0, 0] },
    { focus: -4000, yearsPerScreen: 9000, rotation: -2.1, tilt: 0.2, phase: [0.4, 1.1, -0.7] },
    { focus: 1999, yearsPerScreen: 3, rotation: 6, tilt: 0, phase: [2, -3, 1] },
  ].flatMap((view) => [-0.4, 0, 0.37].map((d) => {
    const v = view as unknown as ViewState;
    const year = v.focus + d * v.yearsPerScreen;
    const offsets = { rope: [1.1, -0.4], region: [0.31, 0.12], strand: [-0.06, 0.02] } as const;
    return { view, year, offsets, scale: 0.9, centre: strandCentre(offsets, year, v, 0.9, g) };
  }));
  const file = join(import.meta.dirname, "vectors.json");
  if (!existsSync(file)) writeFileSync(file, `${JSON.stringify({ twist: g.twist, viewHeight: g.viewHeight, cases }, null, 1)}\n`);
  const saved = JSON.parse(readFileSync(file, "utf8"));
  cases.forEach((c, i) => c.centre.forEach((x, k) => expect(x).toBeCloseTo(saved.cases[i].centre[k], 9)));
});

it("bends strands smoothly where keyframe spacing changes", () => {
  const table = new RegionTable(regions);
  const years = [...Array.from({ length: 40 }, (_, i) => 1700 + i * 5), ...Array.from({ length: 60 }, (_, i) => 1900 + i)];
  const pop = new Float32Array(regions.length * years.length);
  regions.forEach((_, i) => years.forEach((y, k) => (pop[i * years.length + k] = 10 ** (4 + hash01(i) * 4) * Math.exp((y - 1700) * 0.006 * (1 + hash01(i, 2))))));
  const l = computeLayout(table, years, pop, g);
  // Speed of every rope, in stored units per year, must not jump from one step to the next.
  const P = table.ropes.length;
  const speed = (k: number, p: number) => Math.hypot(...[0, 1].map((c) => (l.ropes[((k + 1) * P + p) * 3 + c] - l.ropes[(k * P + p) * 3 + c]) / (years[k + 1] - years[k])));
  for (let p = 0; p < P; p++) for (let k = 30; k < 60; k++) expect(Math.abs(speed(k + 1, p) - speed(k, p)), `rope ${p} at ${years[k]}`).toBeLessThan(0.004 * l.cable[k]);
});
