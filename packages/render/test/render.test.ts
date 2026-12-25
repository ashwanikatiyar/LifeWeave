import { defaultConfig } from "@lifeweave/domain/config";
import type { ViewState } from "@lifeweave/domain";
import { describe, expect, it } from "vitest";
import { ViewController } from "../src/controller.ts";
import { Governor } from "../src/governor.ts";
import { planWindow, ScreenErrorLod, wholeHistory } from "../src/planner.ts";

const el = { addEventListener() {}, removeEventListener() {}, clientHeight: 800, getBoundingClientRect: () => ({ top: 0, height: 800 }) } as unknown as HTMLElement;
const view = (o: Partial<ViewState> = {}): ViewState => ({ focus: 0, yearsPerScreen: 1000, rotation: 0, tilt: 0, phase: [0, 0, 0], ...o });
const lod = new ScreenErrorLod(defaultConfig, 7);

describe("flights", () => {
  it("land exactly on target with no twist left, whatever the frame rate", async () => {
    for (const dt of [7, 16.7, 50]) {
      const c = new ViewController(el, view({ focus: -4000, yearsPerScreen: 13000, phase: [1, -2, 0.4] }), defaultConfig);
      c.drifting = false;
      let landed = false;
      const p = c.fly({ focus: 1999, yearsPerScreen: 90, rotation: 2 }, 2500).then(() => (landed = true));
      for (let i = 0; i < 2600 / dt; i++) c.tick(dt);
      await p;
      expect(landed).toBe(true);
      expect(c.view.focus).toBeCloseTo(1999, 6);
      expect(c.view.yearsPerScreen).toBeCloseTo(90, 6);
      expect(c.view.phase).toEqual([0, 0, 0]);
      expect(Math.cos(c.view.rotation - 2)).toBeCloseTo(1, 9);
    }
  });
  it("move without a jump, right up to the landing", () => {
    const c = new ViewController(el, view({ focus: -4000, yearsPerScreen: 13000, phase: [1, -2, 0.4] }), defaultConfig);
    void c.fly({ focus: 1999, yearsPerScreen: 90, rotation: 2 }, 2500);
    let last = c.view;
    let worst = 0;
    for (let i = 0; i < 160; i++) {
      c.tick(16.7);
      for (let k = 0; k < 3; k++) {
        const d = c.view.phase[k] - last.phase[k];
        worst = Math.max(worst, Math.abs(Math.atan2(Math.sin(d), Math.cos(d))));
      }
      last = c.view;
    }
    expect(worst).toBeLessThan(0.7);
  });
  it("never leave history", () => {
    const c = new ViewController(el, view(), defaultConfig);
    void c.fly({ focus: 99999, yearsPerScreen: 0.001 }, 100);
    for (let i = 0; i < 20; i++) c.tick(16);
    expect(c.view.yearsPerScreen).toBeGreaterThanOrEqual(1);
    expect(c.view.focus).toBeLessThan(2030);
  });
});

describe("the time rail", () => {
  it("glides to where the thumb is, smoothly, and then lets go", () => {
    const c = new ViewController(el, view({ focus: 1999, yearsPerScreen: 150 }), defaultConfig);
    let last = 1999;
    let step = 0;
    for (let i = 0; i < 60; i++) {
      c.scrubTo(1999 - i * 100, 150 + i * 60);
      c.tick(16.7);
      expect(c.view.focus).toBeLessThanOrEqual(last);
      const s = (last - c.view.focus) / c.view.yearsPerScreen;
      if (i > 12) expect(Math.abs(s - step)).toBeLessThan(0.05); // no jerks
      step = s;
      last = c.view.focus;
    }
    c.endScrub();
    for (let i = 0; i < 90; i++) c.tick(16.7);
    expect(c.view.focus).toBeCloseTo(1999 - 5900, -1);
    expect(c.scrubbing).toBe(false);
  });
  it("needs one window for all of history", () => {
    const w = wholeHistory(defaultConfig);
    const step = 16384 / 2 ** w.level / 128;
    expect(w.start).toBeLessThanOrEqual(-9999);
    expect(w.start + step * (w.samples - 1)).toBeGreaterThanOrEqual(2023);
  });
});

describe("choosing detail", () => {
  it("always loads a window that covers the screen", () => {
    for (let yps = 1; yps < 13700; yps *= 1.13) {
      const p = planWindow(view({ focus: 1200, yearsPerScreen: yps }), { metric: "population", mode: "night" }, null, lod, defaultConfig)!;
      const step = 16384 / 2 ** p.level / 128;
      expect(p.start).toBeLessThanOrEqual(1200 - yps * 0.62);
      expect(p.start + step * (p.samples - 1)).toBeGreaterThanOrEqual(Math.min(2023, 1200 + yps * 0.62));
      expect(planWindow(view({ focus: 1200, yearsPerScreen: yps }), { metric: "population", mode: "night" }, { ...p, metric: "population", mode: "night", step }, lod, defaultConfig)).toBeNull();
    }
  });
  it("does not flip between levels when the zoom hovers on a boundary", () => {
    let level = lod.level(600, null);
    let flips = 0;
    for (let i = 0; i < 200; i++) {
      const next = lod.level(600 * (1 + 0.04 * Math.sin(i)), level);
      if (next !== level) flips++;
      level = next;
    }
    expect(flips).toBeLessThan(3);
  });
});

it("lowers quality when frames are slow and does not retry a tier that failed", () => {
  const seen: string[] = [];
  const g = new Governor(defaultConfig.budgets, "ultra", (t) => seen.push(t.id));
  for (let i = 0; i < 100; i++) g.frame(40);
  expect(seen[0]).toBe("high");
  for (let i = 0; i < 4000; i++) g.frame(9);
  expect(g.tier.id).toBe("high");
});
