/** Each feature alone, against the real packs. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DataService, MemoryTileProvider, type DataSource } from "@lifeweave/data";
import { MetricRegistry, noForecast, Quality, RegionTable } from "@lifeweave/domain";
import { defaultConfig } from "@lifeweave/domain/config";
import { loadContent } from "@lifeweave/domain/content";
import { beforeAll, describe, expect, it } from "vitest";
import { compose, createAppStore, enabledFeatures, everBorn, findTwin, fragmentFor, isShowing, lifetimeEvents, openFragment, ownState, personRegion, personWindow, worldPopulation, type FeatureContext } from "../src/index.ts";
import { weave } from "../src/modules/family.tsx";

const dir = join(import.meta.dirname, "../../../data/packs/v1");
let ctx: FeatureContext;
beforeAll(async () => {
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  const svc = await DataService.open(new MemoryTileProvider(manifest, (f) => {
    const b = readFileSync(join(dir, f));
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  }), defaultConfig);
  const data = { inspect: svc.inspect.bind(svc), lifeCurve: svc.lifeCurve.bind(svc), offsets: svc.offsets.bind(svc) } as unknown as DataSource;
  ctx = {
    config: defaultConfig, manifest: svc.opened().manifest, regions: new RegionTable(manifest.regions), metrics: new MetricRegistry(defaultConfig.metrics), ...(await loadContent()),
    history: svc.history(), data, store: createAppStore("population"), features: enabledFeatures(defaultConfig), forecast: noForecast, options: (id) => defaultConfig.features.features[id] ?? {},
    platform: { save: null, share: null, copy: async () => true, link: (f) => `x#${f}` },
    cable: { view: () => ({ focus: -500, yearsPerScreen: 800, rotation: 0, tilt: 0, phase: [0, 0, 0] }) } as unknown as FeatureContext["cable"],
  };
});

it("switches features on and off from the config file alone", () => {
  const off = structuredClone(defaultConfig);
  off.features.features.twin.enabled = false;
  const ids = enabledFeatures(off).map((f) => f.id);
  expect(ids).not.toContain("twin");
  expect(ids).toContain("generation");
  expect(new Set(ids).size).toBe(ids.length);
});

it("finds the right generation: India 1999 is 1975-1999", async () => {
  const f = ctx.features.find((x) => x.id === "generation")!;
  const app = { ...ctx.store.getState(), person: { year: 1999, country: "IND" }, panel: "you" };
  expect(isShowing(f, app)).toBe(true);
  expect(f.scene!(app, ownState(app, f), ctx)!.highlights).toEqual([{ region: ctx.regions.index("IND"), window: 79 }]);
  const facts = await f.shareFacts!(app, ownState(app, f), ctx);
  expect(facts[0].value).toBe("577 million");
});

it("counts everyone ever born within the published table, always rising", () => {
  const b = defaultConfig.everBorn.benchmarks;
  for (const [y, n] of b.slice(0, -1)) expect(everBorn(y, b)).toBeCloseTo(n, 0);
  let last = 0;
  for (let y = 1900; y <= 2023; y++) {
    const n = everBorn(y, b);
    expect(n).toBeGreaterThan(last);
    last = n;
  }
});

it("sums the world as the UN does", () => {
  expect(worldPopulation(ctx.history, 2023) / 1e9).toBeCloseTo(8.09, 2);
  expect(worldPopulation(ctx.history, 1950) / 1e9).toBeCloseTo(2.49, 2);
});

describe("time twin", () => {
  it("returns a real, sourced, close and distant match", async () => {
    let found = 0;
    for (const c of ["IND", "BRA", "NGA", "CHN", "MEX", "EGY", "VNM"]) {
      for (const year of [1970, 1985, 1999]) {
        const region = ctx.regions.index(c);
        const i = await ctx.data.inspect(region, year);
        const t = findTwin({ region, year, life: i.figures.lifeExpectancy.value, schooling: i.figures.schooling.value }, ctx.history, ctx.regions);
        if (!t) continue;
        found++;
        expect(t.region).not.toBe(region);
        expect(Math.abs(year - t.year)).toBeGreaterThanOrEqual(15);
        expect(Math.abs(t.life - i.figures.lifeExpectancy.value)).toBeLessThanOrEqual(2.5);
        const k = ctx.history.years.indexOf(t.year);
        expect([Quality.Measured, Quality.Estimated]).toContain(ctx.history.quality.lifeExpectancy[t.region * ctx.history.years.length + k]);
      }
    }
    expect(found).toBeGreaterThan(12);
  });
});

it("fills a lifetime with at most one event a year, in order", () => {
  for (const country of ["IND", "NOR", "KEN"]) {
    const list = lifetimeEvents(ctx.events, { year: 1980, country }, 2023);
    expect(list.length).toBeGreaterThan(15);
    expect(new Set(list.map((e) => e.start)).size).toBe(list.length);
    expect(list.every((e, i) => e.start >= 1980 && (i === 0 || e.start > list[i - 1].start) && (e.global || e.regions.includes(country)))).toBe(true);
  }
});

describe("share links", () => {
  it("reopen a person, a family and a measurement exactly", () => {
    const own = { family: { relatives: [{ relation: "grandfather", year: 1938, country: "GBR", name: "Secret Name" }, { relation: "mother", year: 1968, country: "IND" }] } };
    const app = { ...ctx.store.getState(), person: { year: 1999, country: "IND" }, metric: "lifeExpectancy", intro: false, own };
    const s = fragmentFor(ctx, app);
    expect(s).toMatch(/^[A-Za-z0-9-]+$/);
    expect(s).not.toMatch(/secret/i);
    const back = openFragment(`#${s}`, ctx)!;
    expect(back.app.person).toEqual(app.person);
    expect(back.app.metric).toBe("lifeExpectancy");
    expect((back.app.own!.family as typeof own.family).relatives.map((r) => [r.relation, r.year, r.country])).toEqual([["grandfather", 1938, "GBR"], ["mother", 1968, "IND"]]);
  });
  it("reopen a place in time", () => {
    const s = fragmentFor(ctx, { ...ctx.store.getState(), intro: false });
    expect(openFragment(s, ctx)!.view).toEqual({ focus: -500, yearsPerScreen: 800 });
  });
  it("ignore nonsense", () => {
    for (const bad of ["#v1-me-2-1999-XXX", "#v1-me-2-3000-IND", "#v1-family-3-uncle-1950-IND", "#hello", "#v1-show-1-magic", "#v1-at-2-x-y"]) expect(() => openFragment(bad, ctx)).not.toThrow();
    expect(openFragment("#v1-me-2-1999-XXX", ctx)).toBeNull();
  });
});

it("weaves a family in birth order through every country", () => {
  const app = { ...ctx.store.getState(), person: { year: 1999, country: "IND" } };
  const w = weave(app, [{ relation: "mother", year: 1968, country: "IND" }, { relation: "grandmother", year: 1941, country: "KEN" }], ctx);
  expect(w.map((s) => s.year)).toEqual([1941, 1968, 1999]);
  expect(w[0].region).toBe(ctx.regions.index("KEN"));
  expect(w[2].label).toBe("You, 1999");
});

it("turns a life into playable notes", async () => {
  const region = personRegion({ year: 1985, country: "RWA" }, ctx);
  const c = await ctx.data.lifeCurve(region, personWindow(1985, ctx), ["lifeExpectancy", "schooling"]);
  const notes = compose({ years: c.years, alive: c.alive, life: c.metrics.lifeExpectancy, schooling: c.metrics.schooling }, 1985);
  expect(notes[0].year).toBe(1985);
  expect(notes.at(-1)!.year).toBe(2023);
  expect(notes.every((n) => n.pitch > 60 && n.pitch < 2500 && n.loud > 0 && n.loud <= 1 && Number.isFinite(n.bright))).toBe(true);
  const in94 = Math.min(...notes.filter((n) => Math.abs(n.year - 1994) <= 1).map((n) => n.pitch));
  expect(in94).toBeLessThan(notes.at(-1)!.pitch / 2); // the genocide year is audibly the lowest
});
