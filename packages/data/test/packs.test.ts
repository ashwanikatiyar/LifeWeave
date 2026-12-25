/** Reads the real packs the way the app does and checks the numbers people will see. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { defaultConfig } from "@lifeweave/domain/config";
import { beforeAll, describe, expect, it } from "vitest";
import { DataService, decodeFile, FormatError, MemoryTileProvider, TextTileProvider, TileStore, type WindowData } from "../src/index.ts";

const dir = join(import.meta.dirname, "../../../data/packs/v1");
const bytes = (f: string) => {
  const b = readFileSync(join(dir, f));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
const provider = () => new MemoryTileProvider(manifest, bytes);
let svc: DataService;
beforeAll(async () => {
  svc = await DataService.open(provider(), defaultConfig);
});
const idx = (id: string) => svc.table.index(id);

describe("figures match their sources", () => {
  it("India 1999: UN 2024 population and life expectancy", async () => {
    const r = await svc.inspect(idx("IND"), 1999, Math.floor(1999 / 25));
    expect(r.figures.population.value / 1e6).toBeGreaterThan(1030);
    expect(r.figures.population.value / 1e6).toBeLessThan(1050);
    expect(r.figures.lifeExpectancy.value).toBeCloseTo(62.6, 0);
    expect(r.figures.population.quality).toBe(0);
    expect(r.cohort!.female).toBeGreaterThan(0.44);
    expect(r.cohort!.female).toBeLessThan(0.5);
    expect(r.cohort!.peak).toBeGreaterThan(500e6);
  });
  it("shows no life expectancy where no source has one", async () => {
    const r = await svc.inspect(idx("IND"), -3000);
    expect(r.figures.lifeExpectancy.value).toBeNaN();
    expect(r.figures.population.value).toBeGreaterThan(0);
    expect(r.figures.population.quality).not.toBe(0);
  });
});

describe("windows", () => {
  const get = async (start: number, level: number, cohorts = true) => {
    const got: WindowData[] = [];
    await svc.window({ level, start, samples: 128, metric: "lifeExpectancy", mode: "night", cohorts }, (w) => got.push(w));
    return got;
  };
  it("delivers coarse data first, then the full detail", async () => {
    const fresh = await DataService.open(provider(), defaultConfig);
    const got: WindowData[] = [];
    await fresh.window({ level: 7, start: 1900, samples: 124, metric: "population", mode: "night", cohorts: true }, (w) => got.push(w));
    expect(got.map((w) => w.complete)).toEqual([false, true]);
    expect(got[0].hasCohorts).toBe(false);
    expect(got[1].hasCohorts).toBe(true);
  });
  it("holds only finite numbers, everywhere from first year to last", async () => {
    for (const [start, level] of [[-14336, 0], [-9999, 4], [-500, 5], [1000, 6], [1890, 7], [1980, 7]] as const) {
      const w = (await get(start, level, level >= 4)).at(-1)!;
      for (const a of [w.ropes, w.regions, w.strands, w.colours, w.cable]) expect(a.every(Number.isFinite)).toBe(true);
    }
  });
  it("keeps strands inside their country's bundle", async () => {
    const w = (await get(1890, 7)).at(-1)!;
    const S = w.samples;
    for (let r = 0; r < svc.table.size; r++)
      for (let s = 0; s < 5; s++)
        for (let j = 0; j < S; j += 9) {
          const p = ((r * 5 + s) * S + j) * 4;
          const R = w.regions[(r * S + j) * 4 + 2];
          expect(Math.hypot(w.strands[p], w.strands[p + 1]) + w.strands[p + 2]).toBeLessThanOrEqual(R * 1.06 + 1e-6);
        }
  });
});

describe("damaged files", () => {
  it("are refused, not drawn", async () => {
    await expect(decodeFile(new ArrayBuffer(4))).rejects.toThrow(FormatError);
    await expect(decodeFile(new TextEncoder().encode("<html>not found</html>........").buffer as ArrayBuffer)).rejects.toThrow(FormatError);
    const cut = bytes(manifest.overview).slice(0, 5000);
    await expect(decodeFile(cut)).rejects.toThrow();
  });
  it("fall back to coarser data", async () => {
    const p = new MemoryTileProvider(manifest, (f) => {
      if (f.startsWith("L7")) throw new Error("gone");
      return bytes(f);
    });
    const s = await DataService.open(p, defaultConfig);
    const got: WindowData[] = [];
    await s.window({ level: 7, start: 1900, samples: 100, metric: "population", mode: "night", cohorts: false }, (w) => got.push(w));
    expect(got.at(-1)!.regions.every(Number.isFinite)).toBe(true);
  });
});

it("evicts old tiles when the cache is full", async () => {
  const store = await TileStore.open(provider(), 3e6);
  for (let y = -900; y < 2000; y += 120) await store.ensure(7, y, y + 100);
  expect(store.isReady(7, 1900, 1990)).toBe(true);
  expect(store.isReady(7, -900, -800)).toBe(false);
});

it("reads the text-encoded packs to the same numbers", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (async (u: string) => new Response(JSON.stringify({ a: Buffer.from(bytes(u.split("/").pop()!)).toString("base64") }))) as typeof fetch;
  try {
    const f = await decodeFile(await new TextTileProvider("http://x").file(`${manifest.overview}#a`));
    const g = await decodeFile(bytes(manifest.overview));
    expect(f.column("population")).toEqual(g.column("population"));
  } finally {
    globalThis.fetch = real;
  }
});
