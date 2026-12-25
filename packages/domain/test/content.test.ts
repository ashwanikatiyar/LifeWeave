import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadContent } from "../src/config/content.ts";
import type { Region } from "../src/index.ts";

const regions = JSON.parse(readFileSync(join(import.meta.dirname, "../../../data/packs/v1/manifest.json"), "utf8")).regions as Region[];
const { events, journeys } = await loadContent();
const ids = new Set(events.map((e) => e.id));

describe("content", () => {
  it("has unique, dated, placed events", () => {
    expect(ids.size).toBe(events.length);
    const known = new Set(regions.map((r) => r.id));
    for (const e of events) {
      for (const r of e.regions) expect(known.has(r), `${e.id}: ${r}`).toBe(true);
      expect(e.end ?? e.start).toBeGreaterThanOrEqual(e.start);
      expect(e.summary.length, e.id).toBeLessThan(200);
      for (const l of e.links) expect(ids.has(l)).toBe(true);
    }
  });
  it("covers every continent and gives every living visitor something each decade", () => {
    const rope = new Map(regions.map((r) => [r.id, r.rope]));
    const share: Record<string, number> = {};
    for (const e of events) for (const r of new Set(e.regions.map((x) => rope.get(x)!))) share[r] = (share[r] ?? 0) + 1;
    for (const r of new Set(rope.values())) expect(share[r], r).toBeGreaterThanOrEqual(5);
    for (let d = 1920; d < 2020; d += 10) expect(events.filter((e) => e.global && e.start >= d && e.start < d + 10).length, String(d)).toBeGreaterThanOrEqual(3);
  });
  it("sends journeys only to events that exist", () => {
    expect(journeys).toHaveLength(5);
    for (const j of journeys) {
      for (const s of j.steps) for (const e of s.events) expect(ids.has(e), `${j.id}: ${e}`).toBe(true);
      const total = j.steps.reduce((n, s) => n + s.seconds, 0);
      expect(total).toBeGreaterThan(40);
      expect(total).toBeLessThan(75);
    }
  });
});
